// Unit tests — lib/crypto.ts (Web Crypto ทำงานใน workerd runtime จริงผ่าน pool-workers)
import { describe, it, expect } from 'vitest';
import { uid, signJwt, verifyJwt, sha256Hex } from '../../src/lib/crypto';

const SECRET = 'test-secret-for-vitest';

describe('uid', () => {
  it('มี prefix ที่ระบุ', () => {
    expect(uid('u_').startsWith('u_')).toBe(true);
    expect(uid('sos_').startsWith('sos_')).toBe(true);
  });

  it('ไม่มี prefix ได้ (default = "")', () => {
    const id = uid();
    expect(typeof id).toBe('string');
    expect(id.length).toBeGreaterThan(0);
  });

  it('unique ทุกครั้ง', () => {
    const set = new Set(Array.from({ length: 100 }, () => uid('p_')));
    expect(set.size).toBe(100);
  });

  it('ส่วนหลัง prefix เป็น uuid v4 รูปแบบถูกต้อง', () => {
    const id = uid('x_').slice(2);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('sha256Hex', () => {
  it('ค่าคงที่สำหรับ input เดิม (deterministic)', async () => {
    const a = await sha256Hex('hello');
    const b = await sha256Hex('hello');
    expect(a).toBe(b);
  });

  it('ตรงกับค่า SHA-256 ที่รู้ของ "abc"', async () => {
    // SHA-256("abc") มาตรฐาน
    expect(await sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('input ต่างกัน -> hash ต่างกัน', async () => {
    expect(await sha256Hex('+66811111111:123456')).not.toBe(
      await sha256Hex('+66811111111:654321'),
    );
  });

  it('ความยาว 64 hex chars (256 bit)', async () => {
    const h = await sha256Hex('anything');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('signJwt / verifyJwt', () => {
  it('sign แล้ว verify ได้ payload กลับมา (sub ตรง)', async () => {
    const token = await signJwt('u_123', SECRET);
    const payload = await verifyJwt(token, SECRET);
    expect(payload).not.toBeNull();
    expect(payload!.sub).toBe('u_123');
    expect(payload!.exp).toBeGreaterThan(payload!.iat);
  });

  it('token มี 3 ส่วนคั่นด้วยจุด (header.body.sig)', async () => {
    const token = await signJwt('u_1', SECRET);
    expect(token.split('.').length).toBe(3);
  });

  it('verify ด้วย secret ผิด -> null', async () => {
    const token = await signJwt('u_123', SECRET);
    expect(await verifyJwt(token, 'wrong-secret')).toBeNull();
  });

  it('token ที่ถูกแก้ไข (tamper) -> null', async () => {
    const token = await signJwt('u_123', SECRET);
    const [h, , s] = token.split('.');
    // ปลอม payload เป็น sub อื่น
    const fakeBody = btoa(JSON.stringify({ sub: 'u_hacker', iat: 0, exp: 9999999999 }))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(await verifyJwt(`${h}.${fakeBody}.${s}`, SECRET)).toBeNull();
  });

  it('token หมดอายุ (ttl ติดลบ) -> null', async () => {
    const token = await signJwt('u_123', SECRET, -10);
    expect(await verifyJwt(token, SECRET)).toBeNull();
  });

  it('รูปแบบ token ผิด (ไม่ครบ 3 ส่วน) -> null', async () => {
    expect(await verifyJwt('not-a-jwt', SECRET)).toBeNull();
    expect(await verifyJwt('a.b', SECRET)).toBeNull();
  });

  it('รองรับ ttl กำหนดเอง (exp - iat ≈ ttl)', async () => {
    const token = await signJwt('u_1', SECRET, 3600);
    const p = await verifyJwt(token, SECRET);
    expect(p!.exp - p!.iat).toBe(3600);
  });
});
