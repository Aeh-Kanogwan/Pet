// GET /media/:key — อ่านไฟล์จาก R2 แบบ access-controlled (proxy ผ่าน Worker)
// จำเป็นสำหรับ diary private + social friends (object ใน R2 ไม่ public)
// ดู SPEC-overview §2.2 + SPEC-diary §3.2 (PDPA: เช็ค ownership/visibility ทุกครั้ง)
//
// การเข้าถึงตาม prefix ของ key:
//   vaccines/{petId}/..  -> เจ้าของ pet เท่านั้น (ต้อง login)
//   diary/{entryId}/..   -> เจ้าของ entry เท่านั้น (ต้อง login)
//   ads/{listingId}/..   -> public ถ้าประกาศ active+visible, หรือเจ้าของ
//   posts/{postId}/..    -> ตาม visibility (public/friends/private)
//   stories/{storyId}/.. -> ตาม visibility + ยังไม่หมดอายุ
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { Env, AppVariables } from '../types';
import { getUserIdOptional } from '../lib/auth';
import { canView } from '../lib/social';

type Ctx = Context<{ Bindings: Env; Variables: AppVariables }>;

const media = new Hono<{ Bindings: Env; Variables: AppVariables }>();

// เช็คสิทธิ์อ่าน key — คืน true ถ้าอนุญาต
async function canReadKey(c: Ctx, key: string): Promise<boolean> {
  const parts = key.split('/');
  const kind = parts[0];
  const parentId = parts[1];
  if (!parentId) return false;
  const viewer = await getUserIdOptional(c);

  if (kind === 'vaccines') {
    if (!viewer) return false;
    const row = await c.env.DB.prepare(`SELECT user_id FROM pets WHERE id = ?`).bind(parentId).first<{ user_id: string }>();
    return !!row && row.user_id === viewer;
  }
  if (kind === 'diary') {
    if (!viewer) return false;
    const row = await c.env.DB.prepare(`SELECT user_id FROM diary_entries WHERE id = ?`).bind(parentId).first<{ user_id: string }>();
    return !!row && row.user_id === viewer;
  }
  if (kind === 'ads') {
    const ad = await c.env.DB.prepare(`SELECT seller_user_id, status, moderation_status FROM ad_listings WHERE id = ?`)
      .bind(parentId).first<{ seller_user_id: string; status: string; moderation_status: string }>();
    if (!ad) return false;
    if (viewer && viewer === ad.seller_user_id) return true;
    return ad.status === 'active' && ad.moderation_status === 'visible';
  }
  if (kind === 'posts') {
    const post = await c.env.DB.prepare(`SELECT author_user_id, visibility, moderation_status FROM posts WHERE id = ?`)
      .bind(parentId).first<{ author_user_id: string; visibility: string; moderation_status: string }>();
    if (!post) return false;
    return canView(c.env.DB, post, viewer);
  }
  if (kind === 'stories') {
    const story = await c.env.DB.prepare(`SELECT author_user_id, visibility, moderation_status, expires_at FROM stories WHERE id = ?`)
      .bind(parentId).first<{ author_user_id: string; visibility: string; moderation_status: string; expires_at: string }>();
    if (!story) return false;
    if (new Date(story.expires_at) <= new Date()) return false;
    return canView(c.env.DB, story, viewer);
  }
  return false;
}

// ครอบทุก path ใต้ /media/* (key มี '/' ได้)
media.get('/*', async (c) => {
  const key = decodeURIComponent(c.req.path.replace(/^\/media\//, ''));
  if (!key) return c.json({ error: 'not_found' }, 404);
  if (!(await canReadKey(c, key))) return c.json({ error: 'not_found' }, 404);

  const obj = await c.env.MEDIA.get(key);
  if (!obj) return c.json({ error: 'not_found' }, 404);

  const headers = new Headers();
  headers.set('Content-Type', obj.httpMetadata?.contentType || 'application/octet-stream');
  headers.set('Cache-Control', 'private, max-age=3600');
  headers.set('ETag', obj.httpEtag);
  return new Response(obj.body, { headers });
});

export default media;
