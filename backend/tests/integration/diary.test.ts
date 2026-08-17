// Integration — Owner Diary happy-path + owner-only guard ผ่าน worker จริง (SELF)
import { describe, it, expect, beforeAll } from 'vitest';
import { SELF } from 'cloudflare:test';

const BASE = 'https://test.local';

async function login(phone: string): Promise<string> {
  const otp = await (await SELF.fetch(`${BASE}/auth/otp/request`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone }),
  })).json<{ dev_code: string }>();
  const data = await (await SELF.fetch(`${BASE}/auth/otp/verify`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, code: otp.dev_code }),
  })).json<{ token: string }>();
  return data.token;
}

let token: string;
beforeAll(async () => {
  token = await login('+66930000001');
});

function authed(path: string, init: RequestInit = {}) {
  return SELF.fetch(`${BASE}${path}`, {
    ...init,
    headers: { ...(init.headers || {}), Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });
}

describe('Owner Diary', () => {
  it('POST /diary ด้วย body อย่างเดียว -> 201, entry_date = วันนี้', async () => {
    const res = await authed('/diary', { method: 'POST', body: JSON.stringify({ body: 'วันนี้เจ้าตูบกินข้าวเยอะมาก' }) });
    expect(res.status).toBe(201);
    const body = await res.json<{ entry: { id: string; entry_date: string; body: string } }>();
    expect(body.entry.id).toMatch(/^diary_/);
    expect(body.entry.entry_date).toBe(new Date().toISOString().slice(0, 10));
  });

  it('POST /diary ไม่มี body -> 400 body_required', async () => {
    const res = await authed('/diary', { method: 'POST', body: JSON.stringify({ title: 'ว่าง' }) });
    expect(res.status).toBe(400);
    expect((await res.json<{ error: string }>()).error).toBe('body_required');
  });

  it('POST /diary mood ผิด -> 400 invalid_mood; tags ไม่ใช่ array -> 400 invalid_tags', async () => {
    const r1 = await authed('/diary', { method: 'POST', body: JSON.stringify({ body: 'x', mood: 'angry' }) });
    expect((await r1.json<{ error: string }>()).error).toBe('invalid_mood');
    const r2 = await authed('/diary', { method: 'POST', body: JSON.stringify({ body: 'x', tags: 'notarray' }) });
    expect((await r2.json<{ error: string }>()).error).toBe('invalid_tags');
  });

  it('POST /diary pet_id ของคนอื่น -> 400 invalid_pet', async () => {
    const res = await authed('/diary', { method: 'POST', body: JSON.stringify({ body: 'x', pet_id: 'p_notmine' }) });
    expect(res.status).toBe(400);
    expect((await res.json<{ error: string }>()).error).toBe('invalid_pet');
  });

  it('GET /diary list เจอ entry + filter tag + pagination', async () => {
    await authed('/diary', { method: 'POST', body: JSON.stringify({ body: 'อาบน้ำ', tags: ['อาบน้ำ', 'สะอาด'], mood: 'happy' }) });
    const res = await authed('/diary?tag=' + encodeURIComponent('อาบน้ำ'));
    expect(res.status).toBe(200);
    const body = await res.json<{ items: Array<{ id: string; tags: string[]; body_excerpt: string }>; next_cursor: string | null }>();
    expect(body.items.length).toBeGreaterThanOrEqual(1);
    expect(body.items[0].tags).toContain('อาบน้ำ');
  });

  it('GET /diary?from&to กรองช่วง entry_date', async () => {
    await authed('/diary', { method: 'POST', body: JSON.stringify({ body: 'ย้อนหลัง', entry_date: '2020-01-15' }) });
    const res = await authed('/diary?from=2020-01-01&to=2020-01-31');
    const body = await res.json<{ items: Array<{ body_excerpt: string }> }>();
    expect(body.items.length).toBe(1);
    expect(body.items[0].body_excerpt).toBe('ย้อนหลัง');
  });

  it('GET /diary/:id ของคนอื่น -> 404 (owner-only)', async () => {
    const created = await (await authed('/diary', { method: 'POST', body: JSON.stringify({ body: 'ส่วนตัวมาก' }) })).json<{ entry: { id: string } }>();
    const other = await login('+66930000002');
    const res = await SELF.fetch(`${BASE}/diary/${created.entry.id}`, { headers: { Authorization: `Bearer ${other}` } });
    expect(res.status).toBe(404);
  });

  it('user B ไม่เห็น entry ของ user A ใน list', async () => {
    const other = await login('+66930000003');
    const res = await SELF.fetch(`${BASE}/diary`, { headers: { Authorization: `Bearer ${other}` } });
    const body = await res.json<{ items: unknown[] }>();
    expect(body.items.length).toBe(0);
  });

  it('PATCH /diary/:id แก้ไขได้ (owner)', async () => {
    const created = await (await authed('/diary', { method: 'POST', body: JSON.stringify({ body: 'ก่อนแก้' }) })).json<{ entry: { id: string } }>();
    const res = await authed(`/diary/${created.entry.id}`, { method: 'PATCH', body: JSON.stringify({ body: 'หลังแก้', mood: 'sad' }) });
    expect(res.status).toBe(200);
    const body = await res.json<{ entry: { body: string; mood: string } }>();
    expect(body.entry.body).toBe('หลังแก้');
    expect(body.entry.mood).toBe('sad');
  });

  it('DELETE /diary/:id ลบได้ (owner)', async () => {
    const created = await (await authed('/diary', { method: 'POST', body: JSON.stringify({ body: 'จะลบ' }) })).json<{ entry: { id: string } }>();
    const res = await authed(`/diary/${created.entry.id}`, { method: 'DELETE' });
    expect(res.status).toBe(200);
    const check = await authed(`/diary/${created.entry.id}`);
    expect(check.status).toBe(404);
  });

  it('POST /diary ไม่มี token -> 401', async () => {
    const res = await SELF.fetch(`${BASE}/diary`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body: 'x' }),
    });
    expect(res.status).toBe(401);
  });
});
