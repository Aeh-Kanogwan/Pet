// Integration — Moderation gates: auto-hide, public-query cutoff, admin takedown/approve, EXIF strip end-to-end
// GATE G-MOD / G-NTD / G-RPT / G-EXIF (features-guardrails §B/§C)
import { describe, it, expect, beforeAll } from 'vitest';
import { SELF } from 'cloudflare:test';

const BASE = 'https://test.local';
const ADMIN_TOKEN = 'test-admin-token'; // ตรงกับ vitest.config.ts

async function login(phone: string): Promise<{ token: string; userId: string }> {
  const otp = await (await SELF.fetch(`${BASE}/auth/otp/request`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone }),
  })).json<{ dev_code: string }>();
  const data = await (await SELF.fetch(`${BASE}/auth/otp/verify`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, code: otp.dev_code }),
  })).json<{ token: string; user_id: string }>();
  return { token: data.token, userId: data.user_id };
}

function req(token: string, path: string, init: RequestInit = {}) {
  return SELF.fetch(`${BASE}${path}`, {
    ...init,
    headers: { ...(init.headers || {}), Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });
}
function adminReq(path: string, init: RequestInit = {}, token = ADMIN_TOKEN) {
  return SELF.fetch(`${BASE}${path}`, {
    ...init,
    headers: { ...(init.headers || {}), 'X-Admin-Token': token, 'Content-Type': 'application/json' },
  });
}
async function createPost(author: string, visibility = 'public'): Promise<string> {
  const { post } = await (await req(author, '/posts', {
    method: 'POST', body: JSON.stringify({ body: 'เนื้อหาทดสอบ moderation', visibility }),
  })).json<{ post: { id: string } }>();
  return post.id;
}

let author: { token: string; userId: string };
let r1: { token: string; userId: string };
let r2: { token: string; userId: string };
let r3: { token: string; userId: string };
beforeAll(async () => {
  author = await login('+66950000001');
  r1 = await login('+66950000002');
  r2 = await login('+66950000003');
  r3 = await login('+66950000004');
});

describe('Auto-hide เมื่อ report ถึงเกณฑ์ (threshold=3)', () => {
  it('รายงานครบ 3 ราย -> โพสต์ถูกซ่อน (auto_hidden) และหลุดจาก public query; เจ้าของยังเห็น', async () => {
    const postId = await createPost(author.token, 'public');

    // ก่อนถูกซ่อน: r1 (ไม่ใช่เพื่อน) เห็นโพสต์ public ได้
    expect((await req(r1.token, `/posts/${postId}`)).status).toBe(200);

    const rep1 = await (await req(r1.token, `/posts/${postId}/report`, { method: 'POST', body: JSON.stringify({ reason: 'offensive' }) })).json<{ auto_hidden: boolean }>();
    const rep2 = await (await req(r2.token, `/posts/${postId}/report`, { method: 'POST', body: JSON.stringify({ reason: 'offensive' }) })).json<{ auto_hidden: boolean }>();
    const rep3 = await (await req(r3.token, `/posts/${postId}/report`, { method: 'POST', body: JSON.stringify({ reason: 'offensive' }) })).json<{ auto_hidden: boolean }>();
    expect(rep1.auto_hidden).toBe(false); // 1
    expect(rep2.auto_hidden).toBe(false); // 2
    expect(rep3.auto_hidden).toBe(true);  // 3 -> ถึงเกณฑ์

    // หลังถูกซ่อน: ผู้ใช้ทั่วไป -> 404 ; หายจาก feed
    expect((await req(r1.token, `/posts/${postId}`)).status).toBe(404);
    const feed = await (await req(r1.token, '/feed')).json<{ items: Array<{ id: string }> }>();
    expect(feed.items.some((p) => p.id === postId)).toBe(false);

    // เจ้าของยังเห็นของตัวเองได้ (hidden ไม่ใช่ removed)
    expect((await req(author.token, `/posts/${postId}`)).status).toBe(200);
  });
});

describe('Admin moderation (X-Admin-Token)', () => {
  it('GET /admin/reports — token ผิด/ไม่มี -> 403; token ถูก -> 200 + คิว report', async () => {
    expect((await adminReq('/admin/reports', {}, 'wrong-token')).status).toBe(403);
    expect((await SELF.fetch(`${BASE}/admin/reports`)).status).toBe(403);

    const ok = await adminReq('/admin/reports?status=open');
    expect(ok.status).toBe(200);
    const body = await ok.json<{ items: Array<{ id: string; target_type: string }> }>();
    expect(Array.isArray(body.items)).toBe(true);
  });

  it('takedown -> เนื้อหา removed (แม้เจ้าของก็เห็นไม่ได้) + report ถูกปิด', async () => {
    const postId = await createPost(author.token, 'public');
    await req(r1.token, `/posts/${postId}/report`, { method: 'POST', body: JSON.stringify({ reason: 'prohibited_item' }) });

    const td = await adminReq(`/admin/content/post/${postId}/takedown`, { method: 'POST', body: JSON.stringify({ reason: 'animal_cruelty' }) });
    expect(td.status).toBe(200);
    expect((await td.json<{ moderation_status: string }>()).moderation_status).toBe('removed');

    // removed -> ทุกคนเห็นไม่ได้ รวมเจ้าของ
    expect((await req(author.token, `/posts/${postId}`)).status).toBe(404);
    expect((await req(r1.token, `/posts/${postId}`)).status).toBe(404);

    // report ของ target นี้ถูกปิดเป็น actioned (ไม่อยู่ในคิว open แล้ว)
    const open = await (await adminReq('/admin/reports?status=open')).json<{ items: Array<{ target_id: string }> }>();
    expect(open.items.some((r) => r.target_id === postId)).toBe(false);
  });

  it('takedown target ไม่รู้จัก -> 404 ; type ผิด -> 400', async () => {
    expect((await adminReq('/admin/content/post/post_ไม่มีจริง/takedown', { method: 'POST' })).status).toBe(404);
    expect((await adminReq('/admin/content/bogus/xxx/takedown', { method: 'POST' })).status).toBe(400);
  });

  it('approve -> คืนโพสต์ที่ถูก auto-hide ให้ visible อีกครั้ง', async () => {
    const postId = await createPost(author.token, 'public');
    for (const u of [r1, r2, r3]) {
      await req(u.token, `/posts/${postId}/report`, { method: 'POST', body: JSON.stringify({ reason: 'spam' }) });
    }
    // ถูกซ่อนแล้ว -> r1 มองไม่เห็น
    expect((await req(r1.token, `/posts/${postId}`)).status).toBe(404);

    const ap = await adminReq(`/admin/content/post/${postId}/approve`, { method: 'POST' });
    expect(ap.status).toBe(200);
    expect((await ap.json<{ moderation_status: string }>()).moderation_status).toBe('visible');

    // กลับมาเห็น public ได้
    expect((await req(r1.token, `/posts/${postId}`)).status).toBe(200);
  });

  it('PATCH /admin/content/:type/:id — เปลี่ยน moderation_status ตรง ๆ (validate ค่า)', async () => {
    const postId = await createPost(author.token, 'public');
    const bad = await adminReq(`/admin/content/post/${postId}`, { method: 'PATCH', body: JSON.stringify({ moderation_status: 'nonsense' }) });
    expect(bad.status).toBe(400);
    const ok = await adminReq(`/admin/content/post/${postId}`, { method: 'PATCH', body: JSON.stringify({ moderation_status: 'hidden' }) });
    expect(ok.status).toBe(200);
    expect((await req(r1.token, `/posts/${postId}`)).status).toBe(404); // hidden -> ผู้อื่นไม่เห็น
  });

  it('takedown ad_listing -> หลุดจาก GET /ads public list', async () => {
    // สร้าง ad
    const cats = await (await SELF.fetch(`${BASE}/ads/categories`)).json<{ categories: Array<{ id: string; slug: string }> }>();
    const catId = cats.categories[0].id;
    const { ad } = await (await req(author.token, '/ads', {
      method: 'POST', body: JSON.stringify({ category_id: catId, title: 'สินค้าโดน takedown', price: 1000 }),
    })).json<{ ad: { id: string } }>();

    // อยู่ใน list ก่อน
    const before = await (await SELF.fetch(`${BASE}/ads?q=takedown`)).json<{ items: Array<{ id: string }> }>();
    expect(before.items.some((x) => x.id === ad.id)).toBe(true);

    await adminReq(`/admin/content/ad_listing/${ad.id}/takedown`, { method: 'POST' });

    const after = await (await SELF.fetch(`${BASE}/ads?q=takedown`)).json<{ items: Array<{ id: string }> }>();
    expect(after.items.some((x) => x.id === ad.id)).toBe(false);
    expect((await SELF.fetch(`${BASE}/ads/${ad.id}`)).status).toBe(404);
  });
});

describe('EXIF strip end-to-end (upload -> R2 -> media proxy)', () => {
  it('อัปโหลด JPEG ที่มี APP1(EXIF/GPS) -> อ่านกลับผ่าน /media แล้ว APP1 หายไป', async () => {
    const postId = await createPost(author.token, 'private');
    const jpeg = new Uint8Array([
      0xff, 0xd8,
      0xff, 0xe1, 0x00, 0x0c, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x47, 0x50, 0x53, 0x21, // APP1 "Exif\0\0GPS!"
      0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,
      0x12, 0x34, 0x56, 0x78,
      0xff, 0xd9,
    ]);
    const form = new FormData();
    form.set('image', new File([jpeg], 'geo.jpg', { type: 'image/jpeg' }));
    const up = await SELF.fetch(`${BASE}/posts/${postId}/media`, {
      method: 'POST', headers: { Authorization: `Bearer ${author.token}` }, body: form,
    });
    expect(up.status).toBe(201);
    const { media } = await up.json<{ media: { r2_key: string } }>();

    // เจ้าของอ่าน object กลับมา
    const got = await req(author.token, `/media/${media.r2_key}`);
    expect(got.status).toBe(200);
    const buf = new Uint8Array(await got.arrayBuffer());
    // APP1 marker (FF E1) และสตริง Exif ต้องไม่เหลือ
    const hasApp1 = (() => {
      for (let i = 0; i + 1 < buf.length; i++) if (buf[i] === 0xff && buf[i + 1] === 0xe1) return true;
      return false;
    })();
    expect(hasApp1).toBe(false);
    // แต่ scan data ยังอยู่ (ภาพไม่พัง)
    const hasScan = (() => {
      for (let i = 0; i + 3 < buf.length; i++) if (buf[i] === 0x12 && buf[i + 1] === 0x34 && buf[i + 2] === 0x56 && buf[i + 3] === 0x78) return true;
      return false;
    })();
    expect(hasScan).toBe(true);
  });
});
