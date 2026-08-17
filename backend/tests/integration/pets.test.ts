// Integration — Pets CRUD ย่อ ผ่าน worker จริง (SELF) + D1 local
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
  token = await login('+66900000001');
});

function authed(path: string, init: RequestInit = {}) {
  return SELF.fetch(`${BASE}${path}`, {
    ...init,
    headers: { ...(init.headers || {}), Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });
}

describe('Pets CRUD', () => {
  it('POST /pets สร้าง pet -> 201 + คืน pet', async () => {
    const res = await authed('/pets', {
      method: 'POST',
      body: JSON.stringify({ name: 'เจ้าด่าง', species: 'dog', blood_type: 'DEA 1.1-', weight_kg: 28 }),
    });
    expect(res.status).toBe(201);
    const body = await res.json<{ pet: { id: string; name: string; species: string } }>();
    expect(body.pet.id).toMatch(/^p_/);
    expect(body.pet.name).toBe('เจ้าด่าง');
    expect(body.pet.species).toBe('dog');
  });

  it('GET /pets list เจอ pet ที่สร้าง', async () => {
    const res = await authed('/pets');
    expect(res.status).toBe(200);
    const body = await res.json<{ pets: Array<{ name: string }> }>();
    expect(body.pets.length).toBeGreaterThanOrEqual(1);
    expect(body.pets.some((p) => p.name === 'เจ้าด่าง')).toBe(true);
  });

  it('GET /pets/:id คืนโปรไฟล์ + vaccines', async () => {
    const created = await (await authed('/pets', {
      method: 'POST',
      body: JSON.stringify({ name: 'มิว', species: 'cat', blood_type: 'A' }),
    })).json<{ pet: { id: string } }>();

    const res = await authed(`/pets/${created.pet.id}`);
    expect(res.status).toBe(200);
    const body = await res.json<{ pet: { id: string; name: string }; vaccines: unknown[] }>();
    expect(body.pet.id).toBe(created.pet.id);
    expect(body.pet.name).toBe('มิว');
    expect(Array.isArray(body.vaccines)).toBe(true);
  });

  it('POST /pets ไม่มีชื่อ -> 400 name_required', async () => {
    const res = await authed('/pets', { method: 'POST', body: JSON.stringify({ species: 'dog' }) });
    expect(res.status).toBe(400);
    expect((await res.json<{ error: string }>()).error).toBe('name_required');
  });

  it('POST /pets species ผิด -> 400 invalid_species', async () => {
    const res = await authed('/pets', { method: 'POST', body: JSON.stringify({ name: 'x', species: 'bird' }) });
    expect(res.status).toBe(400);
    expect((await res.json<{ error: string }>()).error).toBe('invalid_species');
  });

  it('POST /pets กรุ๊ปเลือดไม่ตรงชนิด -> 400 invalid_blood_type', async () => {
    const res = await authed('/pets', {
      method: 'POST', body: JSON.stringify({ name: 'x', species: 'cat', blood_type: 'DEA 1.1-' }),
    });
    expect(res.status).toBe(400);
    expect((await res.json<{ error: string }>()).error).toBe('invalid_blood_type');
  });

  it('POST /pets ไม่มี token -> 401', async () => {
    const res = await SELF.fetch(`${BASE}/pets`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'x', species: 'dog' }),
    });
    expect(res.status).toBe(401);
  });

  it('GET /pets/:id ของคนอื่น -> 404 (ownership guard)', async () => {
    const created = await (await authed('/pets', {
      method: 'POST', body: JSON.stringify({ name: 'ส่วนตัว', species: 'dog' }),
    })).json<{ pet: { id: string } }>();

    const otherToken = await login('+66900000002');
    const res = await SELF.fetch(`${BASE}/pets/${created.pet.id}`, {
      headers: { Authorization: `Bearer ${otherToken}` },
    });
    expect(res.status).toBe(404);
  });
});
