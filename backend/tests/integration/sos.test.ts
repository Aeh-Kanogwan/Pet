// Integration — SOS create ผ่าน worker จริง (SELF)
// POST /sos ต้อง enqueue เข้า SOS_QUEUE (producer binding ใน miniflare) แล้วคืน 202 + request_id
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
  token = await login('+66910000001');
});

function authed(path: string, init: RequestInit = {}) {
  return SELF.fetch(`${BASE}${path}`, {
    ...init,
    headers: { ...(init.headers || {}), Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });
}

describe('SOS create', () => {
  it('POST /sos คืน 202 + request_id + status searching', async () => {
    const res = await authed('/sos', {
      method: 'POST',
      body: JSON.stringify({
        species: 'dog', blood_type_needed: 'DEA 1.1-',
        clinic_lat: 13.72, clinic_lng: 100.58, clinic_name: 'รพ.ทดสอบ',
      }),
    });
    expect(res.status).toBe(202);
    const body = await res.json<{ ok: boolean; request_id: string; status: string }>();
    expect(body.ok).toBe(true);
    expect(body.request_id).toMatch(/^sos_/);
    expect(body.status).toBe('searching');
  });

  it('คำขอที่สร้างปรากฏใน GET /sos', async () => {
    await authed('/sos', {
      method: 'POST',
      body: JSON.stringify({ species: 'cat', blood_type_needed: 'A', clinic_lat: 13.7, clinic_lng: 100.6 }),
    });
    const res = await authed('/sos');
    expect(res.status).toBe(200);
    const body = await res.json<{ requests: Array<{ id: string; status: string }> }>();
    expect(body.requests.length).toBeGreaterThanOrEqual(1);
  });

  it('GET /sos/:id คืน request + matches (array)', async () => {
    const created = await (await authed('/sos', {
      method: 'POST',
      body: JSON.stringify({ species: 'dog', blood_type_needed: 'DEA 4', clinic_lat: 13.72, clinic_lng: 100.58 }),
    })).json<{ request_id: string }>();

    const res = await authed(`/sos/${created.request_id}`);
    expect(res.status).toBe(200);
    const body = await res.json<{ request: { id: string }; matches: unknown[] }>();
    expect(body.request.id).toBe(created.request_id);
    expect(Array.isArray(body.matches)).toBe(true);
  });

  it('species ผิด -> 400 invalid_species', async () => {
    const res = await authed('/sos', {
      method: 'POST',
      body: JSON.stringify({ species: 'bird', blood_type_needed: 'A', clinic_lat: 13.72, clinic_lng: 100.58 }),
    });
    expect(res.status).toBe(400);
    expect((await res.json<{ error: string }>()).error).toBe('invalid_species');
  });

  it('ไม่มี blood_type_needed -> 400', async () => {
    const res = await authed('/sos', {
      method: 'POST',
      body: JSON.stringify({ species: 'dog', clinic_lat: 13.72, clinic_lng: 100.58 }),
    });
    expect(res.status).toBe(400);
    expect((await res.json<{ error: string }>()).error).toBe('blood_type_required');
  });

  it('พิกัดไม่ใช่ตัวเลข -> 400 invalid_coords', async () => {
    // ใช้กรุ๊ปเลือดที่ถูกต้องของสุนัข เพื่อให้ผ่าน validation อื่นแล้วไปชนที่ตรวจพิกัด
    const res = await authed('/sos', {
      method: 'POST',
      body: JSON.stringify({ species: 'dog', blood_type_needed: 'DEA 1.1-', clinic_lat: 'x', clinic_lng: 'y' }),
    });
    expect(res.status).toBe(400);
    expect((await res.json<{ error: string }>()).error).toBe('invalid_coords');
  });

  it('POST /sos ไม่มี token -> 401', async () => {
    const res = await SELF.fetch(`${BASE}/sos`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ species: 'dog', blood_type_needed: 'A', clinic_lat: 13.72, clinic_lng: 100.58 }),
    });
    expect(res.status).toBe(401);
  });

  it('POST /sos/:id/cancel เปลี่ยน status', async () => {
    const created = await (await authed('/sos', {
      method: 'POST',
      body: JSON.stringify({ species: 'dog', blood_type_needed: 'DEA 1.1-', clinic_lat: 13.72, clinic_lng: 100.58 }),
    })).json<{ request_id: string }>();

    const res = await authed(`/sos/${created.request_id}/cancel`, {
      method: 'POST', body: JSON.stringify({ status: 'fulfilled' }),
    });
    expect(res.status).toBe(200);
    expect((await res.json<{ status: string }>()).status).toBe('fulfilled');
  });
});
