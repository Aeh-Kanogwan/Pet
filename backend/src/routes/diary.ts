// Owner Diary — ไดอารี่ส่วนตัว (private เท่านั้น, owner-only ทุก query)
// ดู docs/features/SPEC-diary.md
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { Env, AppVariables } from '../types';
import { uid } from '../lib/crypto';
import { requireAuth } from '../lib/auth';
import { readJson, DIARY_MOODS, validateImageFile } from '../lib/validate';
import { parseLimit, encodeCursor, decodeCursor, paginate } from '../lib/pagination';
import { stripImageMetadata } from '../lib/exif';
import { audit } from '../lib/audit';

type Ctx = Context<{ Bindings: Env; Variables: AppVariables }>;

const diary = new Hono<{ Bindings: Env; Variables: AppVariables }>();
diary.use('*', requireAuth); // ทุก endpoint บังคับ login + owner-only

const MAX_MEDIA = 10;

async function ownPet(c: Ctx, petId: string): Promise<boolean> {
  const row = await c.env.DB.prepare(`SELECT user_id FROM pets WHERE id = ?`)
    .bind(petId).first<{ user_id: string }>();
  return !!row && row.user_id === c.get('userId');
}

// entry ต้องเป็นของผู้เรียก
async function ownEntry(c: Ctx, id: string): Promise<boolean> {
  const row = await c.env.DB.prepare(`SELECT user_id FROM diary_entries WHERE id = ?`)
    .bind(id).first<{ user_id: string }>();
  return !!row && row.user_id === c.get('userId');
}

// ตรวจ mood/tags/pet_id ที่ใช้ร่วม POST/PATCH — คืน error code หรือ null
async function validateEntryFields(c: Ctx, b: Record<string, unknown>): Promise<string | null> {
  if (b.mood != null && b.mood !== '' && !DIARY_MOODS.includes(String(b.mood) as (typeof DIARY_MOODS)[number])) {
    return 'invalid_mood';
  }
  if (b.tags != null) {
    if (!Array.isArray(b.tags) || !b.tags.every((t) => typeof t === 'string')) return 'invalid_tags';
  }
  if (b.pet_id != null && b.pet_id !== '') {
    if (!(await ownPet(c, String(b.pet_id)))) return 'invalid_pet';
  }
  return null;
}

// GET /diary — รายการบันทึกของฉัน (filter + pagination)
diary.get('/', async (c) => {
  const petId = c.req.query('pet_id');
  const tag = c.req.query('tag');
  const from = c.req.query('from');
  const to = c.req.query('to');
  const q = c.req.query('q');
  const limit = parseLimit(c.req.query('limit'));

  const where: string[] = [`e.user_id = ?`];
  const binds: unknown[] = [c.get('userId')];

  if (petId === 'none') where.push(`e.pet_id IS NULL`);
  else if (petId) { where.push(`e.pet_id = ?`); binds.push(petId); }
  if (tag) { where.push(`e.tags LIKE ?`); binds.push(`%"${tag}"%`); }
  if (from) { where.push(`e.entry_date >= ?`); binds.push(from); }
  if (to) { where.push(`e.entry_date <= ?`); binds.push(to); }
  if (q) { where.push(`(e.title LIKE ? OR e.body LIKE ?)`); binds.push(`%${q}%`, `%${q}%`); }

  const cur = decodeCursor(c.req.query('cursor'));
  if (cur) { where.push(`(e.created_at < ? OR (e.created_at = ? AND e.id < ?))`); binds.push(cur.sort, cur.sort, cur.id); }

  const rows = (await c.env.DB.prepare(
    `SELECT e.id, e.title, substr(e.body, 1, 200) AS body_excerpt, e.mood, e.tags,
            e.entry_date, e.pet_id, e.created_at,
            (SELECT r2_key FROM diary_media WHERE entry_id = e.id ORDER BY sort_order, created_at LIMIT 1) AS cover_image_key,
            (SELECT COUNT(*) FROM diary_media WHERE entry_id = e.id) AS media_count
     FROM diary_entries e
     WHERE ${where.join(' AND ')}
     ORDER BY e.created_at DESC, e.id DESC LIMIT ?`,
  ).bind(...binds, limit + 1).all<Record<string, unknown>>()).results;

  const page = paginate(rows, limit, (r) => encodeCursor(String(r.created_at), String(r.id)));
  const items = page.items.map((r) => ({
    ...r,
    tags: r.tags ? JSON.parse(String(r.tags)) : [],
  }));
  return c.json({ items, next_cursor: page.next_cursor });
});

// GET /diary/:id — รายละเอียดเต็ม + รูป (owner-only)
diary.get('/:id', async (c) => {
  const id = c.req.param('id');
  const entry = await c.env.DB.prepare(`SELECT * FROM diary_entries WHERE id = ? AND user_id = ?`)
    .bind(id, c.get('userId')).first<Record<string, unknown>>();
  if (!entry) return c.json({ error: 'not_found' }, 404);
  const { results: media } = await c.env.DB.prepare(
    `SELECT id, r2_key, sort_order FROM diary_media WHERE entry_id = ? ORDER BY sort_order, created_at`,
  ).bind(id).all();
  return c.json({ entry: { ...entry, tags: entry.tags ? JSON.parse(String(entry.tags)) : [] }, media });
});

// POST /diary — สร้างบันทึก
diary.post('/', async (c) => {
  const [b, err] = await readJson<Record<string, unknown>>(c);
  if (err) return err;
  const body = String(b.body ?? '').trim();
  if (!body) return c.json({ error: 'body_required' }, 400);
  const bad = await validateEntryFields(c, b);
  if (bad) return c.json({ error: bad }, 400);

  const id = uid('diary_');
  const tags = Array.isArray(b.tags) ? JSON.stringify(b.tags) : null;
  await c.env.DB.prepare(
    `INSERT INTO diary_entries (id, user_id, pet_id, title, body, mood, tags, entry_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, date('now')))`,
  ).bind(
    id, c.get('userId'), b.pet_id ?? null, b.title ?? null, body,
    b.mood ?? null, tags, b.entry_date ?? null,
  ).run();

  const entry = await c.env.DB.prepare(`SELECT * FROM diary_entries WHERE id = ?`).bind(id).first<Record<string, unknown>>();
  await audit(c, 'diary.create', { targetType: 'diary', targetId: id });
  return c.json({ entry: { ...entry, tags: entry!.tags ? JSON.parse(String(entry!.tags)) : [] } }, 201);
});

// PATCH /diary/:id — แก้ไข (owner)
diary.patch('/:id', async (c) => {
  const id = c.req.param('id');
  if (!(await ownEntry(c, id))) return c.json({ error: 'not_found' }, 404);
  const [b, err] = await readJson<Record<string, unknown>>(c);
  if (err) return err;
  const bad = await validateEntryFields(c, b);
  if (bad) return c.json({ error: bad }, 400);

  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const f of ['title', 'body', 'pet_id', 'mood', 'entry_date']) {
    if (f in b) { sets.push(`${f} = ?`); vals.push(b[f]); }
  }
  if ('tags' in b) { sets.push(`tags = ?`); vals.push(Array.isArray(b.tags) ? JSON.stringify(b.tags) : null); }
  if (!sets.length) return c.json({ error: 'no_fields' }, 400);
  sets.push(`updated_at = datetime('now')`);
  vals.push(id);
  await c.env.DB.prepare(`UPDATE diary_entries SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();

  const entry = await c.env.DB.prepare(`SELECT * FROM diary_entries WHERE id = ?`).bind(id).first<Record<string, unknown>>();
  return c.json({ entry: { ...entry, tags: entry!.tags ? JSON.parse(String(entry!.tags)) : [] } });
});

// POST /diary/:id/media — อัปโหลดรูป (multipart, owner)
diary.post('/:id/media', async (c) => {
  const id = c.req.param('id');
  if (!(await ownEntry(c, id))) return c.json({ error: 'not_found' }, 404);

  const count = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM diary_media WHERE entry_id = ?`)
    .bind(id).first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_MEDIA) return c.json({ error: 'too_many_images' }, 400);

  const form = await c.req.formData();
  const file = form.get('image');
  if (!(file instanceof File)) return c.json({ error: 'image_required' }, 400);
  const badFile = validateImageFile(file);
  if (badFile) return c.json({ error: badFile }, 400);

  const key = `diary/${id}/${uid('img_')}`;
  const clean = stripImageMetadata(await file.arrayBuffer(), file.type); // GATE G-EXIF
  await c.env.MEDIA.put(key, clean, { httpMetadata: { contentType: file.type } });

  const mediaId = uid('dmed_');
  const sortOrder = count?.n ?? 0;
  await c.env.DB.prepare(
    `INSERT INTO diary_media (id, entry_id, r2_key, sort_order) VALUES (?, ?, ?, ?)`,
  ).bind(mediaId, id, key, sortOrder).run();
  return c.json({ media: { id: mediaId, r2_key: key, sort_order: sortOrder } }, 201);
});

// DELETE /diary/:id/media/:mediaId — ลบรูป (owner)
diary.delete('/:id/media/:mediaId', async (c) => {
  const id = c.req.param('id');
  const mediaId = c.req.param('mediaId');
  const row = await c.env.DB.prepare(
    `SELECT m.r2_key FROM diary_media m JOIN diary_entries e ON e.id = m.entry_id
     WHERE m.id = ? AND m.entry_id = ? AND e.user_id = ?`,
  ).bind(mediaId, id, c.get('userId')).first<{ r2_key: string }>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  await c.env.MEDIA.delete(row.r2_key);
  await c.env.DB.prepare(`DELETE FROM diary_media WHERE id = ?`).bind(mediaId).run();
  return c.json({ ok: true });
});

// DELETE /diary/:id — ลบบันทึก (owner) + R2 objects
diary.delete('/:id', async (c) => {
  const id = c.req.param('id');
  if (!(await ownEntry(c, id))) return c.json({ error: 'not_found' }, 404);
  const { results: media } = await c.env.DB.prepare(`SELECT r2_key FROM diary_media WHERE entry_id = ?`)
    .bind(id).all<{ r2_key: string }>();
  for (const m of media) await c.env.MEDIA.delete(m.r2_key);
  await c.env.DB.prepare(`DELETE FROM diary_entries WHERE id = ?`).bind(id).run(); // diary_media CASCADE
  return c.json({ ok: true });
});

export default diary;
