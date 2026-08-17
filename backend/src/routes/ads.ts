// Pet Product Ads / Marketplace — ประกาศขายสินค้า + ค้นหา/กรอง + report
// ดู docs/features/SPEC-ads.md ; pattern R2 upload จาก vaccines.ts, update จาก pets.ts
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { Env, AppVariables } from '../types';
import { uid } from '../lib/crypto';
import { requireAuth, getUserIdOptional } from '../lib/auth';
import { readJson, AD_STATUS, REPORT_REASONS, validateImageFile } from '../lib/validate';
import { parseLimit, encodeCursor, decodeCursor, paginate } from '../lib/pagination';
import { stripImageMetadata } from '../lib/exif';
import { applyAutoHide } from '../lib/moderation';
import { audit } from '../lib/audit';

type Ctx = Context<{ Bindings: Env; Variables: AppVariables }>;

const ads = new Hono<{ Bindings: Env; Variables: AppVariables }>();

const MAX_IMAGES = 8;

// helper: ยืนยันว่าประกาศเป็นของผู้ใช้ (คืน row หรือ null) — ownership guard แบบ pets.ownPet
async function ownListing(c: Ctx, id: string): Promise<{ id: string } | null> {
  const row = await c.env.DB.prepare(`SELECT id FROM ad_listings WHERE id = ? AND seller_user_id = ?`)
    .bind(id, c.get('userId')).first<{ id: string }>();
  return row ?? null;
}

// GET /ads/categories — public : หมวดหมู่ที่ active
ads.get('/categories', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT id, slug, name_th, name_en, sort_order FROM ad_categories
     WHERE is_active = 1 ORDER BY sort_order, name_th`,
  ).all();
  return c.json({ categories: results });
});

// GET /ads — public (auth optional) : ค้นหา/กรอง + pagination (cursor)
ads.get('/', async (c) => {
  const q = c.req.query('q');
  const category = c.req.query('category');
  const minPrice = c.req.query('min_price');
  const maxPrice = c.req.query('max_price');
  const condition = c.req.query('condition');
  const species = c.req.query('species');
  const province = c.req.query('province');
  const sort = c.req.query('sort') || 'recent';
  const limit = parseLimit(c.req.query('limit'));

  const where: string[] = [
    `l.status = 'active'`,
    `l.moderation_status = 'visible'`,
    `datetime(l.expires_at) > datetime('now')`,
  ];
  const binds: unknown[] = [];

  if (q) { where.push(`(l.title LIKE ? OR l.description LIKE ?)`); binds.push(`%${q}%`, `%${q}%`); }
  if (category) {
    // รับได้ทั้ง slug หรือ id
    where.push(`l.category_id = (SELECT id FROM ad_categories WHERE id = ? OR slug = ? LIMIT 1)`);
    binds.push(category, category);
  }
  if (minPrice !== undefined && minPrice !== '' && Number.isFinite(Number(minPrice))) {
    where.push(`l.price >= ?`); binds.push(Math.floor(Number(minPrice)));
  }
  if (maxPrice !== undefined && maxPrice !== '' && Number.isFinite(Number(maxPrice))) {
    where.push(`l.price <= ?`); binds.push(Math.floor(Number(maxPrice)));
  }
  if (condition === 'new' || condition === 'used') { where.push(`l.condition = ?`); binds.push(condition); }
  if (species === 'dog' || species === 'cat' || species === 'both') { where.push(`l.species_tag = ?`); binds.push(species); }
  if (province) { where.push(`l.province = ?`); binds.push(province); }

  // sort + cursor: recent => created_at DESC,id DESC ; price_asc/desc => price,id
  const cur = decodeCursor(c.req.query('cursor'));
  let orderBy: string;
  if (sort === 'price_asc') {
    orderBy = `l.price ASC, l.id ASC`;
    if (cur) { where.push(`(l.price > ? OR (l.price = ? AND l.id > ?))`); binds.push(Number(cur.sort), Number(cur.sort), cur.id); }
  } else if (sort === 'price_desc') {
    orderBy = `l.price DESC, l.id DESC`;
    if (cur) { where.push(`(l.price < ? OR (l.price = ? AND l.id < ?))`); binds.push(Number(cur.sort), Number(cur.sort), cur.id); }
  } else {
    orderBy = `l.created_at DESC, l.id DESC`;
    if (cur) { where.push(`(l.created_at < ? OR (l.created_at = ? AND l.id < ?))`); binds.push(cur.sort, cur.sort, cur.id); }
  }

  const rows = (await c.env.DB.prepare(
    `SELECT l.id, l.title, l.price, l.currency, l.condition, l.province, l.created_at,
            (SELECT r2_key FROM ad_images WHERE listing_id = l.id ORDER BY sort_order, created_at LIMIT 1) AS cover_image_key,
            u.id AS seller_id, u.display_name AS seller_display_name
     FROM ad_listings l JOIN users u ON u.id = l.seller_user_id
     WHERE ${where.join(' AND ')}
     ORDER BY ${orderBy} LIMIT ?`,
  ).bind(...binds, limit + 1).all<Record<string, unknown>>()).results;

  const page = paginate(rows, limit, (r) =>
    sort === 'recent' || (sort !== 'price_asc' && sort !== 'price_desc')
      ? encodeCursor(String(r.created_at), String(r.id))
      : encodeCursor(Number(r.price), String(r.id)),
  );
  const items = page.items.map((r) => ({
    id: r.id, title: r.title, price: r.price, currency: r.currency,
    condition: r.condition, province: r.province, cover_image_key: r.cover_image_key,
    seller: { id: r.seller_id, display_name: r.seller_display_name }, created_at: r.created_at,
  }));
  return c.json({ items, next_cursor: page.next_cursor });
});

// GET /ads/:id — public : รายละเอียดเต็ม + รูป + increment view_count
ads.get('/:id', async (c) => {
  const id = c.req.param('id')!;
  const viewerId = await getUserIdOptional(c);
  const ad = await c.env.DB.prepare(`SELECT * FROM ad_listings WHERE id = ?`).bind(id)
    .first<Record<string, unknown>>();
  if (!ad) return c.json({ error: 'not_found' }, 404);

  const isOwner = viewerId != null && viewerId === ad.seller_user_id;
  const publiclyVisible = ad.status === 'active' && ad.moderation_status === 'visible';
  if (!isOwner && !publiclyVisible) return c.json({ error: 'not_found' }, 404);

  await c.env.DB.prepare(`UPDATE ad_listings SET view_count = view_count + 1 WHERE id = ?`).bind(id).run();

  const { results: images } = await c.env.DB.prepare(
    `SELECT id, r2_key, sort_order FROM ad_images WHERE listing_id = ? ORDER BY sort_order, created_at`,
  ).bind(id).all();
  const seller = await c.env.DB.prepare(`SELECT id, display_name, phone FROM users WHERE id = ?`)
    .bind(ad.seller_user_id).first<{ id: string; display_name: string | null; phone: string | null }>();

  return c.json({
    ad: { ...ad, view_count: (Number(ad.view_count) || 0) + 1 },
    images,
    seller: seller
      ? { id: seller.id, display_name: seller.display_name, phone: ad.contact_phone ?? seller.phone }
      : null,
  });
});

// POST /ads — auth : สร้างประกาศ
ads.post('/', requireAuth, async (c) => {
  const [b, err] = await readJson<Record<string, unknown>>(c);
  if (err) return err;

  const title = String(b.title ?? '').trim();
  if (!title) return c.json({ error: 'title_required' }, 400);

  const priceNum = Number(b.price);
  if (!Number.isFinite(priceNum) || !Number.isInteger(priceNum) || priceNum < 0) {
    return c.json({ error: 'invalid_price' }, 400);
  }

  const categoryId = String(b.category_id ?? '');
  const cat = await c.env.DB.prepare(`SELECT id FROM ad_categories WHERE id = ? AND is_active = 1`)
    .bind(categoryId).first();
  if (!cat) return c.json({ error: 'invalid_category' }, 400);

  const condition = b.condition === 'new' ? 'new' : 'used';
  const speciesTag = ['dog', 'cat', 'both'].includes(String(b.species_tag)) ? String(b.species_tag) : 'both';

  const id = uid('ad_');
  await c.env.DB.prepare(
    `INSERT INTO ad_listings
       (id, seller_user_id, category_id, title, description, price, condition, species_tag,
        province, contact_phone, contact_line, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now','+30 day'))`,
  ).bind(
    id, c.get('userId'), categoryId, title, b.description ?? null, priceNum, condition, speciesTag,
    b.province ?? null, b.contact_phone ?? null, b.contact_line ?? null,
  ).run();

  const ad = await c.env.DB.prepare(`SELECT * FROM ad_listings WHERE id = ?`).bind(id).first();
  await audit(c, 'ad.create', { targetType: 'ad_listing', targetId: id });
  return c.json({ ad }, 201);
});

// POST /ads/:id/images — auth (เจ้าของ) : อัปโหลดรูป (multipart field 'image')
ads.post('/:id/images', requireAuth, async (c) => {
  const id = c.req.param('id')!;
  if (!(await ownListing(c, id))) return c.json({ error: 'not_found' }, 404);

  const count = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM ad_images WHERE listing_id = ?`)
    .bind(id).first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_IMAGES) return c.json({ error: 'too_many_images' }, 400);

  const form = await c.req.formData();
  const file = form.get('image');
  if (!(file instanceof File)) return c.json({ error: 'image_required' }, 400);
  const bad = validateImageFile(file);
  if (bad) return c.json({ error: bad }, 400);

  const key = `ads/${id}/${uid('img_')}`;
  const clean = stripImageMetadata(await file.arrayBuffer(), file.type); // GATE G-EXIF
  await c.env.MEDIA.put(key, clean, { httpMetadata: { contentType: file.type } });

  const imgId = uid('adimg_');
  const sortOrder = count?.n ?? 0;
  await c.env.DB.prepare(
    `INSERT INTO ad_images (id, listing_id, r2_key, sort_order) VALUES (?, ?, ?, ?)`,
  ).bind(imgId, id, key, sortOrder).run();

  return c.json({ image: { id: imgId, r2_key: key, sort_order: sortOrder } }, 201);
});

// PATCH /ads/:id — auth (เจ้าของ) : แก้ไข/เปลี่ยนสถานะ/ต่ออายุ
ads.patch('/:id', requireAuth, async (c) => {
  const id = c.req.param('id')!;
  if (!(await ownListing(c, id))) return c.json({ error: 'not_found' }, 404);
  const [b, err] = await readJson<Record<string, unknown>>(c);
  if (err) return err;

  if ('price' in b) {
    const p = Number(b.price);
    if (!Number.isFinite(p) || !Number.isInteger(p) || p < 0) return c.json({ error: 'invalid_price' }, 400);
  }
  if ('status' in b && !AD_STATUS.includes(String(b.status) as (typeof AD_STATUS)[number])) {
    return c.json({ error: 'invalid_status' }, 400);
  }
  if ('category_id' in b) {
    const cat = await c.env.DB.prepare(`SELECT id FROM ad_categories WHERE id = ? AND is_active = 1`)
      .bind(String(b.category_id)).first();
    if (!cat) return c.json({ error: 'invalid_category' }, 400);
  }

  const fields = ['title', 'description', 'price', 'condition', 'species_tag', 'province', 'contact_phone', 'contact_line', 'category_id', 'status'];
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const f of fields) {
    if (f in b) { sets.push(`${f} = ?`); vals.push(b[f]); }
  }
  // renew:true -> active + expires_at ใหม่ (ADS-4)
  if (b.renew === true) {
    sets.push(`status = 'active'`);
    sets.push(`expires_at = datetime('now','+30 day')`);
  }
  if (!sets.length) return c.json({ error: 'no_fields' }, 400);
  sets.push(`updated_at = datetime('now')`);
  vals.push(id);
  await c.env.DB.prepare(`UPDATE ad_listings SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();

  const ad = await c.env.DB.prepare(`SELECT * FROM ad_listings WHERE id = ?`).bind(id).first();
  return c.json({ ad });
});

// DELETE /ads/:id/images/:imageId — auth (เจ้าของ) : ลบรูป + R2 object
ads.delete('/:id/images/:imageId', requireAuth, async (c) => {
  const id = c.req.param('id')!;
  const imageId = c.req.param('imageId');
  const img = await c.env.DB.prepare(
    `SELECT ai.r2_key FROM ad_images ai JOIN ad_listings l ON l.id = ai.listing_id
     WHERE ai.id = ? AND ai.listing_id = ? AND l.seller_user_id = ?`,
  ).bind(imageId, id, c.get('userId')).first<{ r2_key: string }>();
  if (!img) return c.json({ error: 'not_found' }, 404);

  await c.env.MEDIA.delete(img.r2_key);
  await c.env.DB.prepare(`DELETE FROM ad_images WHERE id = ?`).bind(imageId).run();
  return c.json({ ok: true });
});

// DELETE /ads/:id — auth (เจ้าของ) : ลบประกาศ + R2 objects (กัน orphan)
ads.delete('/:id', requireAuth, async (c) => {
  const id = c.req.param('id')!;
  if (!(await ownListing(c, id))) return c.json({ error: 'not_found' }, 404);

  const { results: images } = await c.env.DB.prepare(`SELECT r2_key FROM ad_images WHERE listing_id = ?`)
    .bind(id).all<{ r2_key: string }>();
  for (const im of images) await c.env.MEDIA.delete(im.r2_key);

  await c.env.DB.prepare(`DELETE FROM ad_listings WHERE id = ?`).bind(id).run(); // ad_images CASCADE
  return c.json({ ok: true });
});

// POST /ads/:id/report — auth : รายงานประกาศ (เขียนลง content_reports กลาง)
ads.post('/:id/report', requireAuth, async (c) => {
  const id = c.req.param('id')!;
  const [b, err] = await readJson<Record<string, unknown>>(c);
  if (err) return err;
  const reason = String(b.reason ?? '');
  if (!REPORT_REASONS.includes(reason as (typeof REPORT_REASONS)[number])) {
    return c.json({ error: 'invalid_reason' }, 400);
  }
  const ad = await c.env.DB.prepare(`SELECT seller_user_id FROM ad_listings WHERE id = ?`)
    .bind(id).first<{ seller_user_id: string }>();
  if (!ad) return c.json({ error: 'not_found' }, 404);
  if (ad.seller_user_id === c.get('userId')) return c.json({ error: 'cannot_report_own' }, 400);

  const dup = await c.env.DB.prepare(
    `SELECT id FROM content_reports WHERE target_type = 'ad_listing' AND target_id = ? AND reporter_user_id = ?`,
  ).bind(id, c.get('userId')).first();
  if (dup) return c.json({ error: 'already_reported' }, 409);

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO content_reports (id, target_type, target_id, reporter_user_id, reason, detail)
       VALUES (?, 'ad_listing', ?, ?, ?, ?)`,
    ).bind(uid('rpt_'), id, c.get('userId'), reason, b.detail ?? null),
    c.env.DB.prepare(`UPDATE ad_listings SET report_count = report_count + 1 WHERE id = ?`).bind(id),
  ]);
  // auto-hide เมื่อ report ถึงเกณฑ์ (GATE G-MOD) — visible -> hidden รอ moderator
  const autoHidden = await applyAutoHide(c.env.DB, 'ad_listings', id);
  await audit(c, 'content.report', { targetType: 'ad_listing', targetId: id, meta: { reason, auto_hidden: autoHidden } });
  return c.json({ ok: true, auto_hidden: autoHidden }, 201);
});

export default ads;
