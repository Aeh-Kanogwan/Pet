// Social Feed — posts / likes / comments / shares / stories / friends
// ดู docs/features/SPEC-social.md
// mount ที่ '/' (path หลากหลาย: /feed, /posts/*, /stories/*, /friends/*, /comments/*)
// -> ใช้ requireAuth ราย route (ไม่ใช้ use('*') เพราะ wildcard จะ leak ไป route อื่นตอน mount ที่ '/')
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { Env, AppVariables } from '../types';
import { uid } from '../lib/crypto';
import { requireAuth } from '../lib/auth';
import { readJson, VISIBILITY, REPORT_REASONS, validateImageFile } from '../lib/validate';
import { parseLimit, encodeCursor, decodeCursor, paginate } from '../lib/pagination';
import { canView } from '../lib/social';
import { stripImageMetadata } from '../lib/exif';
import { applyAutoHide } from '../lib/moderation';
import { audit } from '../lib/audit';

// default visibility ของโพสต์ที่สร้างใหม่ = 'friends' (GATE G-VIS: ไม่ public โดยไม่ตั้งใจ)
// diary บังคับ private อยู่แล้ว (ไม่มีคอลัมน์ visibility); stories default 'friends' ในตัว insert
const DEFAULT_POST_VISIBILITY = 'friends';

type Ctx = Context<{ Bindings: Env; Variables: AppVariables }>;

const social = new Hono<{ Bindings: Env; Variables: AppVariables }>();
const A = requireAuth;

const MAX_MEDIA = 10;

type PostRow = {
  id: string; author_user_id: string; pet_id: string | null; body: string | null;
  visibility: string; repost_of: string | null; like_count: number; comment_count: number;
  share_count: number; moderation_status: string; created_at: string;
};

async function ownPet(c: Ctx, petId: string): Promise<boolean> {
  const row = await c.env.DB.prepare(`SELECT user_id FROM pets WHERE id = ?`)
    .bind(petId).first<{ user_id: string }>();
  return !!row && row.user_id === c.get('userId');
}

// ประกอบ postCard พร้อม media + author + liked_by_me สำหรับหลายโพสต์ในครั้งเดียว
async function buildPostCards(c: Ctx, rows: PostRow[]): Promise<Record<string, unknown>[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => '?').join(',');
  const authorIds = [...new Set(rows.map((r) => r.author_user_id))];
  const ap = authorIds.map(() => '?').join(',');

  const [{ results: media }, { results: authors }, { results: myLikes }] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT post_id, r2_key, media_type, sort_order FROM post_media WHERE post_id IN (${placeholders}) ORDER BY sort_order, created_at`).bind(...ids),
    c.env.DB.prepare(`SELECT id, display_name FROM users WHERE id IN (${ap})`).bind(...authorIds),
    c.env.DB.prepare(`SELECT post_id FROM post_likes WHERE user_id = ? AND post_id IN (${placeholders})`).bind(c.get('userId'), ...ids),
  ]) as unknown as [
    { results: { post_id: string; r2_key: string; media_type: string }[] },
    { results: { id: string; display_name: string | null }[] },
    { results: { post_id: string }[] },
  ];

  const authorMap = new Map(authors.map((a) => [a.id, a.display_name]));
  const likedSet = new Set(myLikes.map((l) => l.post_id));
  const mediaMap = new Map<string, { r2_key: string; media_type: string }[]>();
  for (const m of media) {
    if (!mediaMap.has(m.post_id)) mediaMap.set(m.post_id, []);
    mediaMap.get(m.post_id)!.push({ r2_key: m.r2_key, media_type: m.media_type });
  }

  return rows.map((r) => ({
    id: r.id,
    author: { id: r.author_user_id, display_name: authorMap.get(r.author_user_id) ?? null },
    pet_id: r.pet_id,
    body: r.body,
    media: mediaMap.get(r.id) ?? [],
    like_count: r.like_count,
    comment_count: r.comment_count,
    share_count: r.share_count,
    liked_by_me: likedSet.has(r.id),
    repost_of: r.repost_of,
    visibility: r.visibility,
    created_at: r.created_at,
  }));
}

// ============================ POSTS ============================

// GET /feed — timeline รวมโพสต์ที่ผู้เรียกมีสิทธิ์เห็น (public + friends ของเพื่อน + ของตัวเองทุก visibility)
social.get('/feed', A, async (c) => {
  const me = c.get('userId');
  const limit = parseLimit(c.req.query('limit'));
  const friendSub = `SELECT CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
                     FROM friendships f WHERE f.status = 'accepted' AND (f.requester_id = ? OR f.addressee_id = ?)`;
  const where: string[] = [
    `p.moderation_status != 'removed'`,
    `(p.author_user_id = ?
      OR (p.moderation_status = 'visible' AND (
            p.visibility = 'public'
            OR (p.visibility = 'friends' AND p.author_user_id IN (${friendSub}))
      )))`,
  ];
  const binds: unknown[] = [me, me, me, me];
  const cur = decodeCursor(c.req.query('cursor'));
  if (cur) { where.push(`(p.created_at < ? OR (p.created_at = ? AND p.id < ?))`); binds.push(cur.sort, cur.sort, cur.id); }

  const rows = (await c.env.DB.prepare(
    `SELECT p.* FROM posts p WHERE ${where.join(' AND ')} ORDER BY p.created_at DESC, p.id DESC LIMIT ?`,
  ).bind(...binds, limit + 1).all<PostRow>()).results;

  const page = paginate(rows, limit, (r) => encodeCursor(r.created_at, r.id));
  const items = await buildPostCards(c, page.items);
  return c.json({ items, next_cursor: page.next_cursor });
});

// GET /posts/:id — รายละเอียด + media + (ถ้า repost) โพสต์ต้นทาง + liked_by_me
social.get('/posts/:id', A, async (c) => {
  const id = c.req.param('id')!;
  const post = await c.env.DB.prepare(`SELECT * FROM posts WHERE id = ?`).bind(id).first<PostRow>();
  if (!post) return c.json({ error: 'not_found' }, 404);
  if (!(await canView(c.env.DB, post, c.get('userId')))) return c.json({ error: 'not_found' }, 404);

  const cards = await buildPostCards(c, [post]);
  let origin: Record<string, unknown> | null = null;
  if (post.repost_of) {
    const op = await c.env.DB.prepare(`SELECT * FROM posts WHERE id = ?`).bind(post.repost_of).first<PostRow>();
    if (op && (await canView(c.env.DB, op, c.get('userId')))) origin = (await buildPostCards(c, [op]))[0];
  }
  const card = cards[0];
  return c.json({ post: card, media: card.media, origin, liked_by_me: card.liked_by_me });
});

// POST /posts — สร้างโพสต์
social.post('/posts', A, async (c) => {
  const [b, err] = await readJson<Record<string, unknown>>(c);
  if (err) return err;
  const visibility = b.visibility == null ? DEFAULT_POST_VISIBILITY : String(b.visibility);
  if (!VISIBILITY.includes(visibility as (typeof VISIBILITY)[number])) return c.json({ error: 'invalid_visibility' }, 400);
  if (b.pet_id != null && b.pet_id !== '' && !(await ownPet(c, String(b.pet_id)))) return c.json({ error: 'invalid_pet' }, 400);

  const id = uid('post_');
  await c.env.DB.prepare(
    `INSERT INTO posts (id, author_user_id, pet_id, body, visibility) VALUES (?, ?, ?, ?, ?)`,
  ).bind(id, c.get('userId'), b.pet_id ?? null, b.body ?? null, visibility).run();
  const post = await c.env.DB.prepare(`SELECT * FROM posts WHERE id = ?`).bind(id).first();
  await audit(c, 'post.create', { targetType: 'post', targetId: id, meta: { visibility } });
  return c.json({ post }, 201);
});

// PATCH /posts/:id — แก้ไข (เจ้าของ)
social.patch('/posts/:id', A, async (c) => {
  const id = c.req.param('id')!;
  const post = await c.env.DB.prepare(`SELECT author_user_id FROM posts WHERE id = ?`).bind(id).first<{ author_user_id: string }>();
  if (!post || post.author_user_id !== c.get('userId')) return c.json({ error: 'not_found' }, 404);
  const [b, err] = await readJson<Record<string, unknown>>(c);
  if (err) return err;
  if ('visibility' in b && !VISIBILITY.includes(String(b.visibility) as (typeof VISIBILITY)[number])) return c.json({ error: 'invalid_visibility' }, 400);
  if ('pet_id' in b && b.pet_id != null && b.pet_id !== '' && !(await ownPet(c, String(b.pet_id)))) return c.json({ error: 'invalid_pet' }, 400);

  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const f of ['body', 'visibility', 'pet_id']) {
    if (f in b) { sets.push(`${f} = ?`); vals.push(b[f]); }
  }
  if (!sets.length) return c.json({ error: 'no_fields' }, 400);
  sets.push(`updated_at = datetime('now')`);
  vals.push(id);
  await c.env.DB.prepare(`UPDATE posts SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();
  const updated = await c.env.DB.prepare(`SELECT * FROM posts WHERE id = ?`).bind(id).first();
  return c.json({ post: updated });
});

// DELETE /posts/:id — ลบ (เจ้าของ) + media R2 (CASCADE ลบ likes/comments/shares/media rows)
social.delete('/posts/:id', A, async (c) => {
  const id = c.req.param('id')!;
  const post = await c.env.DB.prepare(`SELECT author_user_id FROM posts WHERE id = ?`).bind(id).first<{ author_user_id: string }>();
  if (!post || post.author_user_id !== c.get('userId')) return c.json({ error: 'not_found' }, 404);
  const { results: media } = await c.env.DB.prepare(`SELECT r2_key FROM post_media WHERE post_id = ?`).bind(id).all<{ r2_key: string }>();
  for (const m of media) await c.env.MEDIA.delete(m.r2_key);
  await c.env.DB.prepare(`DELETE FROM posts WHERE id = ?`).bind(id).run();
  return c.json({ ok: true });
});

// POST /posts/:id/media — อัปโหลดรูป (multipart, เจ้าของ)
social.post('/posts/:id/media', A, async (c) => {
  const id = c.req.param('id')!;
  const post = await c.env.DB.prepare(`SELECT author_user_id FROM posts WHERE id = ?`).bind(id).first<{ author_user_id: string }>();
  if (!post || post.author_user_id !== c.get('userId')) return c.json({ error: 'not_found' }, 404);

  const count = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM post_media WHERE post_id = ?`).bind(id).first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_MEDIA) return c.json({ error: 'too_many_media' }, 400);

  const form = await c.req.formData();
  const file = form.get('image');
  if (!(file instanceof File)) return c.json({ error: 'image_required' }, 400);
  const bad = validateImageFile(file);
  if (bad) return c.json({ error: bad }, 400);

  const key = `posts/${id}/${uid('img_')}`;
  const clean = stripImageMetadata(await file.arrayBuffer(), file.type); // GATE G-EXIF
  await c.env.MEDIA.put(key, clean, { httpMetadata: { contentType: file.type } });
  const mediaId = uid('pmed_');
  const sortOrder = count?.n ?? 0;
  await c.env.DB.prepare(
    `INSERT INTO post_media (id, post_id, r2_key, media_type, sort_order) VALUES (?, ?, ?, 'image', ?)`,
  ).bind(mediaId, id, key, sortOrder).run();
  return c.json({ media: { id: mediaId, r2_key: key, media_type: 'image', sort_order: sortOrder } }, 201);
});

// helper: ดึงโพสต์ที่ผู้เรียกมีสิทธิ์เห็น (สำหรับ like/comment/share/report) หรือ null
async function viewablePost(c: Ctx, id: string): Promise<PostRow | null> {
  const post = await c.env.DB.prepare(`SELECT * FROM posts WHERE id = ?`).bind(id).first<PostRow>();
  if (!post) return null;
  return (await canView(c.env.DB, post, c.get('userId'))) ? post : null;
}

// POST /posts/:id/like — กดไลก์ (idempotent ด้วย unique index)
social.post('/posts/:id/like', A, async (c) => {
  const id = c.req.param('id')!;
  if (!(await viewablePost(c, id))) return c.json({ error: 'not_found' }, 404);
  await c.env.DB.prepare(
    `INSERT INTO post_likes (id, post_id, user_id) VALUES (?, ?, ?) ON CONFLICT(post_id, user_id) DO NOTHING`,
  ).bind(uid('like_'), id, c.get('userId')).run();
  await c.env.DB.prepare(`UPDATE posts SET like_count = (SELECT COUNT(*) FROM post_likes WHERE post_id = ?) WHERE id = ?`).bind(id, id).run();
  const p = await c.env.DB.prepare(`SELECT like_count FROM posts WHERE id = ?`).bind(id).first<{ like_count: number }>();
  return c.json({ ok: true, like_count: p?.like_count ?? 0 });
});

// DELETE /posts/:id/like — ยกเลิกไลก์
social.delete('/posts/:id/like', A, async (c) => {
  const id = c.req.param('id')!;
  const exists = await c.env.DB.prepare(`SELECT id FROM posts WHERE id = ?`).bind(id).first();
  if (!exists) return c.json({ error: 'not_found' }, 404);
  await c.env.DB.prepare(`DELETE FROM post_likes WHERE post_id = ? AND user_id = ?`).bind(id, c.get('userId')).run();
  await c.env.DB.prepare(`UPDATE posts SET like_count = (SELECT COUNT(*) FROM post_likes WHERE post_id = ?) WHERE id = ?`).bind(id, id).run();
  const p = await c.env.DB.prepare(`SELECT like_count FROM posts WHERE id = ?`).bind(id).first<{ like_count: number }>();
  return c.json({ ok: true, like_count: p?.like_count ?? 0 });
});

// POST /posts/:id/share — แชร์/repost (สร้างโพสต์ใหม่ repost_of + บันทึก post_shares)
social.post('/posts/:id/share', A, async (c) => {
  const id = c.req.param('id')!;
  if (!(await viewablePost(c, id))) return c.json({ error: 'not_found' }, 404);
  const [b, err] = await readJson<Record<string, unknown>>(c);
  if (err) return err;
  const visibility = b.visibility == null ? DEFAULT_POST_VISIBILITY : String(b.visibility);
  if (!VISIBILITY.includes(visibility as (typeof VISIBILITY)[number])) return c.json({ error: 'invalid_visibility' }, 400);

  const repostId = uid('post_');
  await c.env.DB.batch([
    c.env.DB.prepare(`INSERT INTO posts (id, author_user_id, body, visibility, repost_of) VALUES (?, ?, ?, ?, ?)`)
      .bind(repostId, c.get('userId'), b.body ?? null, visibility, id),
    c.env.DB.prepare(`INSERT INTO post_shares (id, post_id, user_id, repost_id) VALUES (?, ?, ?, ?)`)
      .bind(uid('share_'), id, c.get('userId'), repostId),
    c.env.DB.prepare(`UPDATE posts SET share_count = (SELECT COUNT(*) FROM post_shares WHERE post_id = ?) WHERE id = ?`).bind(id, id),
  ]);
  const repost = await c.env.DB.prepare(`SELECT * FROM posts WHERE id = ?`).bind(repostId).first();
  const origin = await c.env.DB.prepare(`SELECT share_count FROM posts WHERE id = ?`).bind(id).first<{ share_count: number }>();
  return c.json({ post: repost, share_count: origin?.share_count ?? 0 }, 201);
});

// GET /posts/:id/comments — คอมเมนต์ + pagination
social.get('/posts/:id/comments', A, async (c) => {
  const id = c.req.param('id')!;
  if (!(await viewablePost(c, id))) return c.json({ error: 'not_found' }, 404);
  const limit = parseLimit(c.req.query('limit'));
  // ตัด hidden/removed ออกจาก public list (GATE G-MOD) — เจ้าของคอมเมนต์ยังเห็นของตัวเอง (ยกเว้น removed)
  const where: string[] = [
    `c2.post_id = ?`,
    `(c2.moderation_status = 'visible' OR (c2.author_user_id = ? AND c2.moderation_status != 'removed'))`,
  ];
  const binds: unknown[] = [id, c.get('userId')];
  const cur = decodeCursor(c.req.query('cursor'));
  if (cur) { where.push(`(c2.created_at < ? OR (c2.created_at = ? AND c2.id < ?))`); binds.push(cur.sort, cur.sort, cur.id); }

  const rows = (await c.env.DB.prepare(
    `SELECT c2.id, c2.post_id, c2.parent_comment_id, c2.body, c2.like_count, c2.created_at,
            u.id AS author_id, u.display_name AS author_display_name
     FROM post_comments c2 JOIN users u ON u.id = c2.author_user_id
     WHERE ${where.join(' AND ')} ORDER BY c2.created_at DESC, c2.id DESC LIMIT ?`,
  ).bind(...binds, limit + 1).all<Record<string, unknown>>()).results;

  const page = paginate(rows, limit, (r) => encodeCursor(String(r.created_at), String(r.id)));
  const items = page.items.map((r) => ({
    id: r.id, post_id: r.post_id, parent_comment_id: r.parent_comment_id, body: r.body,
    like_count: r.like_count, created_at: r.created_at,
    author: { id: r.author_id, display_name: r.author_display_name },
  }));
  return c.json({ items, next_cursor: page.next_cursor });
});

// POST /posts/:id/comments — เพิ่มคอมเมนต์/ตอบกลับ
social.post('/posts/:id/comments', A, async (c) => {
  const id = c.req.param('id')!;
  if (!(await viewablePost(c, id))) return c.json({ error: 'not_found' }, 404);
  const [b, err] = await readJson<Record<string, unknown>>(c);
  if (err) return err;
  const body = String(b.body ?? '').trim();
  if (!body) return c.json({ error: 'body_required' }, 400);

  let parentId: string | null = null;
  if (b.parent_comment_id != null && b.parent_comment_id !== '') {
    const parent = await c.env.DB.prepare(`SELECT id FROM post_comments WHERE id = ? AND post_id = ?`)
      .bind(String(b.parent_comment_id), id).first();
    if (!parent) return c.json({ error: 'not_found' }, 404);
    parentId = String(b.parent_comment_id);
  }

  const cmtId = uid('cmt_');
  await c.env.DB.batch([
    c.env.DB.prepare(`INSERT INTO post_comments (id, post_id, author_user_id, parent_comment_id, body) VALUES (?, ?, ?, ?, ?)`)
      .bind(cmtId, id, c.get('userId'), parentId, body),
    c.env.DB.prepare(`UPDATE posts SET comment_count = (SELECT COUNT(*) FROM post_comments WHERE post_id = ?) WHERE id = ?`).bind(id, id),
  ]);
  const comment = await c.env.DB.prepare(`SELECT * FROM post_comments WHERE id = ?`).bind(cmtId).first();
  const p = await c.env.DB.prepare(`SELECT comment_count FROM posts WHERE id = ?`).bind(id).first<{ comment_count: number }>();
  await audit(c, 'comment.create', { targetType: 'post_comment', targetId: cmtId, meta: { post_id: id } });
  return c.json({ comment, comment_count: p?.comment_count ?? 0 }, 201);
});

// DELETE /comments/:id — ลบคอมเมนต์ (เจ้าของคอมเมนต์ หรือเจ้าของโพสต์)
social.delete('/comments/:id', A, async (c) => {
  const id = c.req.param('id')!;
  const cmt = await c.env.DB.prepare(
    `SELECT c2.id, c2.post_id, c2.author_user_id, p.author_user_id AS post_author
     FROM post_comments c2 JOIN posts p ON p.id = c2.post_id WHERE c2.id = ?`,
  ).bind(id).first<{ id: string; post_id: string; author_user_id: string; post_author: string }>();
  if (!cmt) return c.json({ error: 'not_found' }, 404);
  const me = c.get('userId');
  if (cmt.author_user_id !== me && cmt.post_author !== me) return c.json({ error: 'forbidden' }, 403);

  await c.env.DB.prepare(`DELETE FROM post_comments WHERE id = ?`).bind(id).run(); // ลูก CASCADE
  await c.env.DB.prepare(`UPDATE posts SET comment_count = (SELECT COUNT(*) FROM post_comments WHERE post_id = ?) WHERE id = ?`)
    .bind(cmt.post_id, cmt.post_id).run();
  return c.json({ ok: true });
});

// POST /posts/:id/report — รายงานโพสต์ (content_reports กลาง)
social.post('/posts/:id/report', A, async (c) => {
  const id = c.req.param('id')!;
  const [b, err] = await readJson<Record<string, unknown>>(c);
  if (err) return err;
  const reason = String(b.reason ?? '');
  if (!REPORT_REASONS.includes(reason as (typeof REPORT_REASONS)[number])) return c.json({ error: 'invalid_reason' }, 400);
  const post = await c.env.DB.prepare(`SELECT author_user_id FROM posts WHERE id = ?`).bind(id).first<{ author_user_id: string }>();
  if (!post) return c.json({ error: 'not_found' }, 404);
  if (post.author_user_id === c.get('userId')) return c.json({ error: 'cannot_report_own' }, 400);
  const dup = await c.env.DB.prepare(
    `SELECT id FROM content_reports WHERE target_type = 'post' AND target_id = ? AND reporter_user_id = ?`,
  ).bind(id, c.get('userId')).first();
  if (dup) return c.json({ error: 'already_reported' }, 409);
  await c.env.DB.batch([
    c.env.DB.prepare(`INSERT INTO content_reports (id, target_type, target_id, reporter_user_id, reason, detail) VALUES (?, 'post', ?, ?, ?, ?)`)
      .bind(uid('rpt_'), id, c.get('userId'), reason, b.detail ?? null),
    c.env.DB.prepare(`UPDATE posts SET report_count = report_count + 1 WHERE id = ?`).bind(id),
  ]);
  // auto-hide เมื่อ report ถึงเกณฑ์ (GATE G-MOD) — visible -> hidden รอ moderator
  const autoHidden = await applyAutoHide(c.env.DB, 'posts', id);
  await audit(c, 'content.report', { targetType: 'post', targetId: id, meta: { reason, auto_hidden: autoHidden } });
  return c.json({ ok: true, auto_hidden: autoHidden }, 201);
});

// ============================ STORIES ============================

// GET /stories — สตอรี่ที่ยังไม่หมดอายุ + มีสิทธิ์เห็น (group เป็น trays ตามผู้โพสต์)
social.get('/stories', A, async (c) => {
  const me = c.get('userId');
  const friendSub = `SELECT CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
                     FROM friendships f WHERE f.status = 'accepted' AND (f.requester_id = ? OR f.addressee_id = ?)`;
  const rows = (await c.env.DB.prepare(
    `SELECT s.id, s.author_user_id, s.r2_key, s.media_type, s.caption, s.created_at, s.expires_at,
            u.display_name AS author_display_name,
            EXISTS(SELECT 1 FROM story_views v WHERE v.story_id = s.id AND v.viewer_user_id = ?) AS viewed_by_me
     FROM stories s JOIN users u ON u.id = s.author_user_id
     WHERE datetime(s.expires_at) > datetime('now') AND s.moderation_status != 'removed'
       AND (s.author_user_id = ?
            OR (s.moderation_status = 'visible' AND (
                  s.visibility = 'public'
                  OR (s.visibility = 'friends' AND s.author_user_id IN (${friendSub})))))
     ORDER BY s.author_user_id, s.created_at ASC`,
  ).bind(me, me, me, me, me).all<Record<string, unknown>>()).results;

  const trays: { author: { id: string; display_name: unknown }; stories: Record<string, unknown>[] }[] = [];
  const byAuthor = new Map<string, number>();
  for (const s of rows) {
    const aid = String(s.author_user_id);
    if (!byAuthor.has(aid)) {
      byAuthor.set(aid, trays.length);
      trays.push({ author: { id: aid, display_name: s.author_display_name }, stories: [] });
    }
    trays[byAuthor.get(aid)!].stories.push({
      id: s.id, r2_key: s.r2_key, media_type: s.media_type, caption: s.caption,
      created_at: s.created_at, viewed_by_me: !!Number(s.viewed_by_me),
    });
  }
  return c.json({ trays });
});

// POST /stories — ลงสตอรี่ (multipart: image + caption?/pet_id?/visibility?), expires +24h
social.post('/stories', A, async (c) => {
  const form = await c.req.formData();
  const file = form.get('image');
  if (!(file instanceof File)) return c.json({ error: 'image_required' }, 400);
  const bad = validateImageFile(file);
  if (bad) return c.json({ error: bad }, 400);

  const visibility = form.get('visibility') ? String(form.get('visibility')) : 'friends';
  if (!VISIBILITY.includes(visibility as (typeof VISIBILITY)[number])) return c.json({ error: 'invalid_visibility' }, 400);
  const petId = form.get('pet_id') ? String(form.get('pet_id')) : null;
  if (petId && !(await ownPet(c, petId))) return c.json({ error: 'invalid_pet' }, 400);
  const caption = form.get('caption') ? String(form.get('caption')) : null;

  const id = uid('story_');
  const key = `stories/${id}/${uid('img_')}`;
  const clean = stripImageMetadata(await file.arrayBuffer(), file.type); // GATE G-EXIF
  await c.env.MEDIA.put(key, clean, { httpMetadata: { contentType: file.type } });
  await c.env.DB.prepare(
    `INSERT INTO stories (id, author_user_id, pet_id, r2_key, media_type, caption, visibility, expires_at)
     VALUES (?, ?, ?, ?, 'image', ?, ?, datetime('now','+24 hour'))`,
  ).bind(id, c.get('userId'), petId, key, caption, visibility).run();
  const story = await c.env.DB.prepare(`SELECT * FROM stories WHERE id = ?`).bind(id).first();
  await audit(c, 'story.create', { targetType: 'story', targetId: id, meta: { visibility } });
  return c.json({ story }, 201);
});

// DELETE /stories/:id — ลบสตอรี่ (เจ้าของ) + R2
social.delete('/stories/:id', A, async (c) => {
  const id = c.req.param('id')!;
  const story = await c.env.DB.prepare(`SELECT r2_key, author_user_id FROM stories WHERE id = ?`)
    .bind(id).first<{ r2_key: string; author_user_id: string }>();
  if (!story || story.author_user_id !== c.get('userId')) return c.json({ error: 'not_found' }, 404);
  await c.env.MEDIA.delete(story.r2_key);
  await c.env.DB.prepare(`DELETE FROM stories WHERE id = ?`).bind(id).run(); // story_views CASCADE
  return c.json({ ok: true });
});

// POST /stories/:id/view — บันทึกการรับชม (idempotent) — ต้องมีสิทธิ์เห็น + ยังไม่หมดอายุ
social.post('/stories/:id/view', A, async (c) => {
  const id = c.req.param('id')!;
  const story = await c.env.DB.prepare(`SELECT * FROM stories WHERE id = ?`).bind(id)
    .first<{ id: string; author_user_id: string; visibility: string; moderation_status: string; expires_at: string }>();
  if (!story) return c.json({ error: 'not_found' }, 404);
  if (new Date(story.expires_at) <= new Date()) return c.json({ error: 'story_expired' }, 404);
  if (!(await canView(c.env.DB, story, c.get('userId')))) return c.json({ error: 'not_found' }, 404);

  await c.env.DB.prepare(
    `INSERT INTO story_views (id, story_id, viewer_user_id) VALUES (?, ?, ?) ON CONFLICT(story_id, viewer_user_id) DO NOTHING`,
  ).bind(uid('sview_'), id, c.get('userId')).run();
  await c.env.DB.prepare(`UPDATE stories SET view_count = (SELECT COUNT(*) FROM story_views WHERE story_id = ?) WHERE id = ?`).bind(id, id).run();
  return c.json({ ok: true });
});

// ============================ FRIENDS ============================

// GET /friends — เพื่อน (accepted) หรือคำขอค้าง (?status=pending)
social.get('/friends', A, async (c) => {
  const me = c.get('userId');
  const status = c.req.query('status') === 'pending' ? 'pending' : 'accepted';
  const rows = (await c.env.DB.prepare(
    `SELECT f.requester_id, f.addressee_id, f.status,
            ur.display_name AS requester_name, ua.display_name AS addressee_name
     FROM friendships f
     JOIN users ur ON ur.id = f.requester_id
     JOIN users ua ON ua.id = f.addressee_id
     WHERE f.status = ? AND (f.requester_id = ? OR f.addressee_id = ?)
     ORDER BY f.updated_at DESC`,
  ).bind(status, me, me).all<{ requester_id: string; addressee_id: string; status: string; requester_name: string | null; addressee_name: string | null }>()).results;

  const items = rows.map((f) => {
    const isRequester = f.requester_id === me;
    const otherId = isRequester ? f.addressee_id : f.requester_id;
    const otherName = isRequester ? f.addressee_name : f.requester_name;
    return {
      user: { id: otherId, display_name: otherName },
      status: f.status,
      direction: f.status === 'accepted' ? 'friend' : isRequester ? 'outgoing' : 'incoming',
    };
  });
  return c.json({ items });
});

// POST /friends/:userId/request — ส่งคำขอเป็นเพื่อน (ถ้าอีกฝ่ายเคยส่งมา -> auto accepted)
social.post('/friends/:userId/request', A, async (c) => {
  const me = c.get('userId');
  const other = c.req.param('userId');
  if (other === me) return c.json({ error: 'cannot_friend_self' }, 400);
  const target = await c.env.DB.prepare(`SELECT id FROM users WHERE id = ?`).bind(other).first();
  if (!target) return c.json({ error: 'not_found' }, 404);

  // ถ้าอีกฝ่ายเคยส่งคำขอมาแล้ว (pending) -> ยอมรับทันที (mutual)
  const reverse = await c.env.DB.prepare(
    `SELECT id, status FROM friendships WHERE requester_id = ? AND addressee_id = ?`,
  ).bind(other, me).first<{ id: string; status: string }>();
  if (reverse) {
    if (reverse.status === 'pending') {
      await c.env.DB.prepare(`UPDATE friendships SET status = 'accepted', updated_at = datetime('now') WHERE id = ?`).bind(reverse.id).run();
    }
    const f = await c.env.DB.prepare(`SELECT * FROM friendships WHERE id = ?`).bind(reverse.id).first();
    return c.json({ friendship: f }, 201);
  }

  // มีของเราอยู่แล้ว -> คืนของเดิม (unique กันซ้ำ)
  const existing = await c.env.DB.prepare(
    `SELECT * FROM friendships WHERE requester_id = ? AND addressee_id = ?`,
  ).bind(me, other).first();
  if (existing) return c.json({ friendship: existing }, 201);

  const id = uid('frnd_');
  await c.env.DB.prepare(
    `INSERT INTO friendships (id, requester_id, addressee_id, status) VALUES (?, ?, ?, 'pending')`,
  ).bind(id, me, other).run();
  const f = await c.env.DB.prepare(`SELECT * FROM friendships WHERE id = ?`).bind(id).first();
  return c.json({ friendship: f }, 201);
});

// PATCH /friends/:userId — ตอบรับ/ปฏิเสธ/บล็อก คำขอที่ส่งมาถึงฉัน
social.patch('/friends/:userId', A, async (c) => {
  const me = c.get('userId');
  const other = c.req.param('userId');
  const [b, err] = await readJson<{ action?: string }>(c);
  if (err) return err;
  const action = b.action;
  if (!['accept', 'decline', 'block'].includes(action || '')) return c.json({ error: 'invalid_action' }, 400);

  const f = await c.env.DB.prepare(
    `SELECT id FROM friendships WHERE requester_id = ? AND addressee_id = ?`,
  ).bind(other, me).first<{ id: string }>();
  if (!f) return c.json({ error: 'not_found' }, 404);

  if (action === 'decline') {
    await c.env.DB.prepare(`DELETE FROM friendships WHERE id = ?`).bind(f.id).run();
    return c.json({ ok: true });
  }
  const newStatus = action === 'accept' ? 'accepted' : 'blocked';
  await c.env.DB.prepare(`UPDATE friendships SET status = ?, updated_at = datetime('now') WHERE id = ?`).bind(newStatus, f.id).run();
  const updated = await c.env.DB.prepare(`SELECT * FROM friendships WHERE id = ?`).bind(f.id).first();
  return c.json({ friendship: updated });
});

// DELETE /friends/:userId — ยกเลิกเพื่อน/ถอนคำขอ (ทั้งสองทิศ)
social.delete('/friends/:userId', A, async (c) => {
  const me = c.get('userId');
  const other = c.req.param('userId');
  await c.env.DB.prepare(
    `DELETE FROM friendships WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`,
  ).bind(me, other, other, me).run();
  return c.json({ ok: true });
});

export default social;
