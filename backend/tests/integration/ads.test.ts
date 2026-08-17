// Integration — Ads/Marketplace happy-path ผ่าน worker จริง (SELF) + D1 local
// login -> categories -> create -> list -> detail -> report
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
let categoryId: string;
beforeAll(async () => {
  token = await login('+66920000001');
});

function authed(path: string, init: RequestInit = {}) {
  return SELF.fetch(`${BASE}${path}`, {
    ...init,
    headers: { ...(init.headers || {}), Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });
}

describe('Ads/Marketplace', () => {
  it('GET /ads/categories — public คืนหมวดหมู่ที่ seed ไว้', async () => {
    const res = await SELF.fetch(`${BASE}/ads/categories`);
    expect(res.status).toBe(200);
    const body = await res.json<{ categories: Array<{ id: string; slug: string }> }>();
    expect(body.categories.length).toBeGreaterThanOrEqual(8);
    categoryId = body.categories.find((c) => c.slug === 'food')!.id;
    expect(categoryId).toMatch(/^cat_/);
  });

  it('POST /ads สร้างประกาศ -> 201 + status active + expires_at ~30 วัน', async () => {
    const res = await authed('/ads', {
      method: 'POST',
      body: JSON.stringify({ category_id: categoryId, title: 'อาหารแมวเกรดพรีเมียม', price: 45000, condition: 'new', province: 'กรุงเทพมหานคร' }),
    });
    expect(res.status).toBe(201);
    const body = await res.json<{ ad: { id: string; status: string; expires_at: string; price: number } }>();
    expect(body.ad.id).toMatch(/^ad_/);
    expect(body.ad.status).toBe('active');
    expect(body.ad.price).toBe(45000);
    const days = (new Date(body.ad.expires_at).getTime() - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(28);
    expect(days).toBeLessThan(31);
  });

  it('POST /ads ไม่มี title -> 400 title_required', async () => {
    const res = await authed('/ads', { method: 'POST', body: JSON.stringify({ category_id: categoryId, price: 100 }) });
    expect(res.status).toBe(400);
    expect((await res.json<{ error: string }>()).error).toBe('title_required');
  });

  it('POST /ads price ติดลบ -> 400 invalid_price', async () => {
    const res = await authed('/ads', { method: 'POST', body: JSON.stringify({ category_id: categoryId, title: 'x', price: -5 }) });
    expect(res.status).toBe(400);
    expect((await res.json<{ error: string }>()).error).toBe('invalid_price');
  });

  it('POST /ads category ผิด -> 400 invalid_category', async () => {
    const res = await authed('/ads', { method: 'POST', body: JSON.stringify({ category_id: 'cat_nope', title: 'x', price: 100 }) });
    expect(res.status).toBe(400);
    expect((await res.json<{ error: string }>()).error).toBe('invalid_category');
  });

  it('GET /ads — public list เจอประกาศที่สร้าง + มี next_cursor เมื่อเกิน limit', async () => {
    // สร้างเพิ่มให้เกิน limit=2
    for (let i = 0; i < 3; i++) {
      await authed('/ads', { method: 'POST', body: JSON.stringify({ category_id: categoryId, title: `สินค้า ${i}`, price: 1000 + i }) });
    }
    const res = await SELF.fetch(`${BASE}/ads?limit=2`);
    expect(res.status).toBe(200);
    const body = await res.json<{ items: Array<{ id: string; seller: { id: string } }>; next_cursor: string | null }>();
    expect(body.items.length).toBe(2);
    expect(body.next_cursor).not.toBeNull();

    // ตาม cursor ต่อได้ ไม่ซ้ำ
    const res2 = await SELF.fetch(`${BASE}/ads?limit=2&cursor=${encodeURIComponent(body.next_cursor!)}`);
    const body2 = await res2.json<{ items: Array<{ id: string }> }>();
    const firstIds = new Set(body.items.map((i) => i.id));
    expect(body2.items.every((i) => !firstIds.has(i.id))).toBe(true);
  });

  it('GET /ads?sort=price_asc เรียงราคาน้อย->มาก', async () => {
    const res = await SELF.fetch(`${BASE}/ads?sort=price_asc&limit=50`);
    const body = await res.json<{ items: Array<{ price: number }> }>();
    const prices = body.items.map((i) => i.price);
    const sorted = [...prices].sort((a, b) => a - b);
    expect(prices).toEqual(sorted);
  });

  it('GET /ads/:id เพิ่ม view_count', async () => {
    const created = await (await authed('/ads', {
      method: 'POST', body: JSON.stringify({ category_id: categoryId, title: 'ดูวิว', price: 200 }),
    })).json<{ ad: { id: string } }>();
    const r1 = await (await SELF.fetch(`${BASE}/ads/${created.ad.id}`)).json<{ ad: { view_count: number } }>();
    expect(r1.ad.view_count).toBe(1);
    const r2 = await (await SELF.fetch(`${BASE}/ads/${created.ad.id}`)).json<{ ad: { view_count: number } }>();
    expect(r2.ad.view_count).toBe(2);
  });

  it('PATCH renew:true บนประกาศ expired -> active + expires ใหม่', async () => {
    const created = await (await authed('/ads', {
      method: 'POST', body: JSON.stringify({ category_id: categoryId, title: 'ต่ออายุ', price: 300 }),
    })).json<{ ad: { id: string } }>();
    await authed(`/ads/${created.ad.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'expired' }) });
    const res = await authed(`/ads/${created.ad.id}`, { method: 'PATCH', body: JSON.stringify({ renew: true }) });
    expect(res.status).toBe(200);
    expect((await res.json<{ ad: { status: string } }>()).ad.status).toBe('active');
  });

  it('คนอื่น PATCH ประกาศ -> 404 (ไม่รั่ว)', async () => {
    const created = await (await authed('/ads', {
      method: 'POST', body: JSON.stringify({ category_id: categoryId, title: 'ของฉัน', price: 500 }),
    })).json<{ ad: { id: string } }>();
    const other = await login('+66920000002');
    const res = await SELF.fetch(`${BASE}/ads/${created.ad.id}`, {
      method: 'PATCH', headers: { Authorization: `Bearer ${other}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'hijack' }),
    });
    expect(res.status).toBe(404);
  });

  it('report ประกาศคนอื่น -> 201; ซ้ำ -> already_reported; ของตัวเอง -> cannot_report_own', async () => {
    const created = await (await authed('/ads', {
      method: 'POST', body: JSON.stringify({ category_id: categoryId, title: 'รายงานได้', price: 600 }),
    })).json<{ ad: { id: string } }>();

    const reporter = await login('+66920000003');
    const rep = (path: string, init: RequestInit = {}) => SELF.fetch(`${BASE}${path}`, {
      ...init, headers: { Authorization: `Bearer ${reporter}`, 'Content-Type': 'application/json' },
    });

    const r1 = await rep(`/ads/${created.ad.id}/report`, { method: 'POST', body: JSON.stringify({ reason: 'scam' }) });
    expect(r1.status).toBe(201);
    const r2 = await rep(`/ads/${created.ad.id}/report`, { method: 'POST', body: JSON.stringify({ reason: 'scam' }) });
    expect((await r2.json<{ error: string }>()).error).toBe('already_reported');
    const r3 = await authed(`/ads/${created.ad.id}/report`, { method: 'POST', body: JSON.stringify({ reason: 'scam' }) });
    expect((await r3.json<{ error: string }>()).error).toBe('cannot_report_own');
  });

  it('POST /ads ไม่มี token -> 401', async () => {
    const res = await SELF.fetch(`${BASE}/ads`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category_id: categoryId, title: 'x', price: 1 }),
    });
    expect(res.status).toBe(401);
  });
});
