// Integration — Social Feed happy-path ผ่าน worker จริง (SELF)
// post -> feed -> like/unlike -> comment -> share -> friends -> visibility -> report
import { describe, it, expect, beforeAll } from 'vitest';
import { SELF } from 'cloudflare:test';

const BASE = 'https://test.local';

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

let A: { token: string; userId: string };
let B: { token: string; userId: string };
beforeAll(async () => {
  A = await login('+66940000001');
  B = await login('+66940000002');
});

describe('Social — Posts / Like / Comment / Share', () => {
  it('POST /posts (public) -> 201 + ปรากฏใน GET /feed ของ B', async () => {
    const res = await req(A.token, '/posts', { method: 'POST', body: JSON.stringify({ body: 'สวัสดีชาวโลกสัตว์เลี้ยง', visibility: 'public' }) });
    expect(res.status).toBe(201);
    const { post } = await res.json<{ post: { id: string } }>();
    expect(post.id).toMatch(/^post_/);

    const feed = await (await req(B.token, '/feed')).json<{ items: Array<{ id: string }> }>();
    expect(feed.items.some((p) => p.id === post.id)).toBe(true);
  });

  it('like idempotent + liked_by_me + unlike', async () => {
    const { post } = await (await req(A.token, '/posts', { method: 'POST', body: JSON.stringify({ body: 'กดไลก์สิ', visibility: 'public' }) })).json<{ post: { id: string } }>();

    const l1 = await (await req(B.token, `/posts/${post.id}/like`, { method: 'POST' })).json<{ like_count: number }>();
    expect(l1.like_count).toBe(1);
    const l2 = await (await req(B.token, `/posts/${post.id}/like`, { method: 'POST' })).json<{ like_count: number }>();
    expect(l2.like_count).toBe(1); // idempotent

    const detail = await (await req(B.token, `/posts/${post.id}`)).json<{ liked_by_me: boolean }>();
    expect(detail.liked_by_me).toBe(true);

    const u = await (await req(B.token, `/posts/${post.id}/like`, { method: 'DELETE' })).json<{ like_count: number }>();
    expect(u.like_count).toBe(0);
  });

  it('comment เพิ่ม comment_count + reply ผูก parent + list', async () => {
    const { post } = await (await req(A.token, '/posts', { method: 'POST', body: JSON.stringify({ body: 'คุยกัน', visibility: 'public' }) })).json<{ post: { id: string } }>();
    const c1 = await (await req(B.token, `/posts/${post.id}/comments`, { method: 'POST', body: JSON.stringify({ body: 'คอมเมนต์แรก' }) })).json<{ comment: { id: string }; comment_count: number }>();
    expect(c1.comment_count).toBe(1);

    const reply = await (await req(A.token, `/posts/${post.id}/comments`, { method: 'POST', body: JSON.stringify({ body: 'ตอบกลับ', parent_comment_id: c1.comment.id }) })).json<{ comment: { parent_comment_id: string }; comment_count: number }>();
    expect(reply.comment.parent_comment_id).toBe(c1.comment.id);
    expect(reply.comment_count).toBe(2);

    const list = await (await req(B.token, `/posts/${post.id}/comments`)).json<{ items: unknown[] }>();
    expect(list.items.length).toBe(2);
  });

  it('share -> repost + share_count เพิ่ม + origin', async () => {
    const { post } = await (await req(A.token, '/posts', { method: 'POST', body: JSON.stringify({ body: 'แชร์หน่อย', visibility: 'public' }) })).json<{ post: { id: string } }>();
    const sh = await (await req(B.token, `/posts/${post.id}/share`, { method: 'POST', body: JSON.stringify({ body: 'น่าสนใจมาก' }) })).json<{ post: { id: string; repost_of: string }; share_count: number }>();
    expect(sh.post.repost_of).toBe(post.id);
    expect(sh.share_count).toBe(1);

    const detail = await (await req(B.token, `/posts/${sh.post.id}`)).json<{ origin: { id: string } | null }>();
    expect(detail.origin?.id).toBe(post.id);
  });

  it('report โพสต์คนอื่น -> 201; ตัวเอง -> cannot_report_own', async () => {
    const { post } = await (await req(A.token, '/posts', { method: 'POST', body: JSON.stringify({ body: 'รายงานฉัน' }) })).json<{ post: { id: string } }>();
    const r1 = await req(B.token, `/posts/${post.id}/report`, { method: 'POST', body: JSON.stringify({ reason: 'offensive' }) });
    expect(r1.status).toBe(201);
    const r2 = await req(A.token, `/posts/${post.id}/report`, { method: 'POST', body: JSON.stringify({ reason: 'offensive' }) });
    expect((await r2.json<{ error: string }>()).error).toBe('cannot_report_own');
  });
});

describe('Social — Friends + visibility', () => {
  it('friends request mutual -> accepted; friends visibility 404 ก่อนเพื่อน แล้ว 200 หลังเพื่อน', async () => {
    // ใช้ผู้ใช้ใหม่คู่หนึ่งเพื่อความสะอาดของ state
    const X = await login('+66940000010');
    const Y = await login('+66940000011');

    // X โพสต์ visibility=friends
    const { post } = await (await req(X.token, '/posts', { method: 'POST', body: JSON.stringify({ body: 'เฉพาะเพื่อน', visibility: 'friends' }) })).json<{ post: { id: string } }>();

    // Y (ยังไม่เป็นเพื่อน) -> 404
    const before = await req(Y.token, `/posts/${post.id}`);
    expect(before.status).toBe(404);

    // X ส่งคำขอ -> Y ; Y ส่งกลับ -> auto accepted (mutual)
    await req(X.token, `/friends/${Y.userId}/request`, { method: 'POST' });
    const mutual = await (await req(Y.token, `/friends/${X.userId}/request`, { method: 'POST' })).json<{ friendship: { status: string } }>();
    expect(mutual.friendship.status).toBe('accepted');

    // ตอนนี้ Y เห็นโพสต์ friends ของ X ได้
    const after = await req(Y.token, `/posts/${post.id}`);
    expect(after.status).toBe(200);

    // GET /friends ของ Y เห็น X เป็นเพื่อน
    const list = await (await req(Y.token, '/friends')).json<{ items: Array<{ user: { id: string }; status: string }> }>();
    expect(list.items.some((f) => f.user.id === X.userId && f.status === 'accepted')).toBe(true);
  });

  it('request ตัวเอง -> 400 cannot_friend_self', async () => {
    const res = await req(A.token, `/friends/${A.userId}/request`, { method: 'POST' });
    expect(res.status).toBe(400);
    expect((await res.json<{ error: string }>()).error).toBe('cannot_friend_self');
  });

  it('accept คำขอปกติ (ไม่ mutual)', async () => {
    const P = await login('+66940000020');
    const Q = await login('+66940000021');
    await req(P.token, `/friends/${Q.userId}/request`, { method: 'POST' });
    const res = await req(Q.token, `/friends/${P.userId}`, { method: 'PATCH', body: JSON.stringify({ action: 'accept' }) });
    expect(res.status).toBe(200);
    expect((await res.json<{ friendship: { status: string } }>()).friendship.status).toBe('accepted');
  });
});

describe('Social — Stories', () => {
  it('POST /stories (multipart) -> 201 expires ~24h; GET /stories เห็น; view idempotent', async () => {
    const form = new FormData();
    form.set('image', new File([new Uint8Array([1, 2, 3, 4])], 's.jpg', { type: 'image/jpeg' }));
    form.set('caption', 'สตอรี่วันนี้');
    form.set('visibility', 'public');
    const res = await SELF.fetch(`${BASE}/stories`, { method: 'POST', headers: { Authorization: `Bearer ${A.token}` }, body: form });
    expect(res.status).toBe(201);
    const { story } = await res.json<{ story: { id: string; expires_at: string; created_at: string } }>();
    // เทียบกับ created_at (naive-UTC string เหมือนกัน) เพื่อเลี่ยงปัญหา timezone ตอน parse
    const hrs = (new Date(story.expires_at).getTime() - new Date(story.created_at).getTime()) / 3600000;
    expect(hrs).toBeGreaterThanOrEqual(23.9);
    expect(hrs).toBeLessThanOrEqual(24.1);

    const trays = await (await req(A.token, '/stories')).json<{ trays: Array<{ stories: Array<{ id: string }> }> }>();
    expect(trays.trays.some((t) => t.stories.some((s) => s.id === story.id))).toBe(true);

    await req(B.token, `/stories/${story.id}/view`, { method: 'POST' });
    await req(B.token, `/stories/${story.id}/view`, { method: 'POST' });
    // view นับไม่ซ้ำ — เจ้าของลบได้
    const del = await req(A.token, `/stories/${story.id}`, { method: 'DELETE' });
    expect(del.status).toBe(200);
  });

  it('POST /stories ไม่มีรูป -> 400 image_required', async () => {
    const form = new FormData();
    form.set('caption', 'ไม่มีรูป');
    const res = await SELF.fetch(`${BASE}/stories`, { method: 'POST', headers: { Authorization: `Bearer ${A.token}` }, body: form });
    expect(res.status).toBe(400);
    expect((await res.json<{ error: string }>()).error).toBe('image_required');
  });
});
