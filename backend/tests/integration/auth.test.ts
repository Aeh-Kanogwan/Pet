// Integration — Auth flow ผ่าน worker จริง (SELF) + D1 local
// request OTP (dev คืน dev_code) -> verify -> token -> GET /auth/me
import { describe, it, expect } from 'vitest';
import { SELF } from 'cloudflare:test';

const BASE = 'https://test.local';

async function requestOtp(phone: string) {
  const res = await SELF.fetch(`${BASE}/auth/otp/request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone }),
  });
  return res;
}

async function login(phone: string): Promise<{ token: string; userId: string }> {
  const otpRes = await requestOtp(phone);
  const otp = await otpRes.json<{ dev_code: string }>();
  const verifyRes = await SELF.fetch(`${BASE}/auth/otp/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, code: otp.dev_code }),
  });
  const data = await verifyRes.json<{ token: string; user_id: string }>();
  return { token: data.token, userId: data.user_id };
}

describe('Auth flow', () => {
  it('POST /auth/otp/request คืน dev_code ใน dev environment', async () => {
    const res = await requestOtp('+66811111111');
    expect(res.status).toBe(200);
    const body = await res.json<{ ok: boolean; dev_code?: string }>();
    expect(body.ok).toBe(true);
    expect(body.dev_code).toMatch(/^\d{6}$/);
  });

  it('เบอร์ไม่ถูกต้อง -> 400 invalid_phone', async () => {
    const res = await requestOtp('abc');
    expect(res.status).toBe(400);
    expect((await res.json<{ error: string }>()).error).toBe('invalid_phone');
  });

  it('verify ด้วย code ถูกต้อง -> token + user_id', async () => {
    const { token, userId } = await login('+66822222222');
    expect(token.split('.').length).toBe(3);
    expect(userId).toMatch(/^u_/);
  });

  it('verify ด้วย code ผิด -> 401 invalid_otp', async () => {
    await requestOtp('+66833333333');
    const res = await SELF.fetch(`${BASE}/auth/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '+66833333333', code: '000000' }),
    });
    expect(res.status).toBe(401);
    expect((await res.json<{ error: string }>()).error).toBe('invalid_otp');
  });

  it('GET /auth/me ด้วย token ผ่าน -> คืน user', async () => {
    const { token, userId } = await login('+66844444444');
    const res = await SELF.fetch(`${BASE}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    const body = await res.json<{ user: { id: string; phone: string } }>();
    expect(body.user.id).toBe(userId);
    expect(body.user.phone).toBe('+66844444444');
  });

  it('GET /auth/me ไม่มี token -> 401', async () => {
    const res = await SELF.fetch(`${BASE}/auth/me`);
    expect(res.status).toBe(401);
    expect((await res.json<{ error: string }>()).error).toBe('unauthorized');
  });

  it('GET /auth/me ด้วย token ปลอม -> 401', async () => {
    const res = await SELF.fetch(`${BASE}/auth/me`, {
      headers: { Authorization: 'Bearer garbage.token.here' },
    });
    expect(res.status).toBe(401);
  });

  it('OTP verify ซ้ำ (consumed แล้ว) -> 401', async () => {
    const phone = '+66855555555';
    const otp = await (await requestOtp(phone)).json<{ dev_code: string }>();
    const body = JSON.stringify({ phone, code: otp.dev_code });
    const first = await SELF.fetch(`${BASE}/auth/otp/verify`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
    });
    expect(first.status).toBe(200);
    const second = await SELF.fetch(`${BASE}/auth/otp/verify`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
    });
    expect(second.status).toBe(401);
  });
});
