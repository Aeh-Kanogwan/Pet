// Auth routes: phone OTP login + social login + device token registration
import { Hono } from 'hono';
import type { Env, AppVariables } from '../types';
import { uid, sha256Hex, signJwt } from '../lib/crypto';
import { requireAuth } from '../lib/auth';
import { readJson } from '../lib/validate';
import { audit } from '../lib/audit';

const auth = new Hono<{ Bindings: Env; Variables: AppVariables }>();

// จำกัดจำนวนคำขอ OTP ต่อเบอร์: ไม่เกิน 3 ครั้งใน 15 นาที (กัน SMS bombing)
const OTP_REQUEST_LIMIT = 3;
const OTP_REQUEST_WINDOW_MIN = 15;
// จำนวนครั้งกรอกผิดสูงสุดก่อน lockout OTP นั้น
const OTP_MAX_ATTEMPTS = 5;

// POST /auth/otp/request — ขอรหัส OTP ทาง SMS
auth.post('/otp/request', async (c) => {
  const [body, err] = await readJson<{ phone?: string }>(c);
  if (err) return err;
  const { phone } = body;
  if (!phone || !/^\+?\d{9,15}$/.test(phone)) {
    return c.json({ error: 'invalid_phone', message: 'เบอร์โทรไม่ถูกต้อง' }, 400);
  }

  // rate-limit ต่อเบอร์: นับ otp_codes ที่ออกให้เบอร์นี้ในหน้าต่างเวลา
  const recent = await c.env.DB.prepare(
    `SELECT COUNT(*) AS n FROM otp_codes
     WHERE phone = ? AND created_at >= datetime('now', ?)`,
  ).bind(phone, `-${OTP_REQUEST_WINDOW_MIN} minutes`).first<{ n: number }>();
  if (recent && recent.n >= OTP_REQUEST_LIMIT) {
    return c.json({ error: 'too_many_requests', message: 'ขอรหัสบ่อยเกินไป กรุณารอสักครู่' }, 429);
  }

  // สร้างรหัส 6 หลัก (dev: ส่งกลับใน response; prod: ส่งผ่าน SMS gateway)
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const codeHash = await sha256Hex(`${phone}:${code}`);
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

  await c.env.DB.prepare(
    `INSERT INTO otp_codes (id, phone, code_hash, expires_at) VALUES (?, ?, ?, ?)`,
  ).bind(uid('otp_'), phone, codeHash, expiresAt).run();

  // TODO(prod): เรียก SMS gateway ที่นี่ แล้วอย่าคืน code กลับไป
  const devEcho = c.env.ENVIRONMENT !== 'production' ? { dev_code: code } : {};
  return c.json({ ok: true, message: 'ส่ง OTP แล้ว', ...devEcho });
});

// POST /auth/otp/verify — ยืนยัน OTP แล้วออก JWT (สร้าง user ถ้ายังไม่มี)
auth.post('/otp/verify', async (c) => {
  const [body, err] = await readJson<{ phone?: string; code?: string }>(c);
  if (err) return err;
  const { phone, code } = body;
  if (!phone || !code) return c.json({ error: 'missing_fields' }, 400);

  // ดึง OTP ล่าสุดของเบอร์นี้ (ยึด row ล่าสุดเพื่อ track attempts ได้แม้กรอกโค้ดผิด)
  const row = await c.env.DB.prepare(
    `SELECT id, code_hash, expires_at, consumed, attempts FROM otp_codes
     WHERE phone = ? ORDER BY created_at DESC LIMIT 1`,
  ).bind(phone).first<{ id: string; code_hash: string; expires_at: string; consumed: number; attempts: number }>();

  if (!row || row.consumed || new Date(row.expires_at) < new Date()) {
    return c.json({ error: 'invalid_otp', message: 'OTP ไม่ถูกต้องหรือหมดอายุ' }, 401);
  }
  // lockout เมื่อกรอกผิดเกินกำหนด (กัน brute force)
  if (row.attempts >= OTP_MAX_ATTEMPTS) {
    return c.json({ error: 'invalid_otp', message: 'กรอกรหัสผิดหลายครั้งเกินไป กรุณาขอรหัสใหม่' }, 401);
  }

  const codeHash = await sha256Hex(`${phone}:${code}`);
  if (row.code_hash !== codeHash) {
    await c.env.DB.prepare(`UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?`).bind(row.id).run();
    return c.json({ error: 'invalid_otp', message: 'OTP ไม่ถูกต้องหรือหมดอายุ' }, 401);
  }
  await c.env.DB.prepare(`UPDATE otp_codes SET consumed = 1 WHERE id = ?`).bind(row.id).run();

  // upsert user
  let user = await c.env.DB.prepare(`SELECT id FROM users WHERE phone = ?`)
    .bind(phone).first<{ id: string }>();
  let isNew = false;
  if (!user) {
    const id = uid('u_');
    await c.env.DB.prepare(
      `INSERT INTO users (id, phone, auth_provider) VALUES (?, ?, 'phone')`,
    ).bind(id, phone).run();
    user = { id };
    isNew = true;
  }

  const token = await signJwt(user.id, c.env.JWT_SECRET);
  // audit login (พ.ร.บ.คอมพ์ ม.26) — ไม่เก็บ code/plaintext, เก็บ method + สถานะ user ใหม่
  await audit(c, 'auth.login', { userId: user.id, targetType: 'user', targetId: user.id, meta: { method: 'phone', new_user: isNew } });
  return c.json({ ok: true, token, user_id: user.id });
});

// GET /auth/me — ข้อมูลผู้ใช้ปัจจุบัน
auth.get('/me', requireAuth, async (c) => {
  const user = await c.env.DB.prepare(
    `SELECT id, phone, email, display_name, auth_provider, created_at FROM users WHERE id = ?`,
  ).bind(c.get('userId')).first();
  return c.json({ user });
});

// POST /auth/device-token — ลงทะเบียน token สำหรับ push notification
auth.post('/device-token', requireAuth, async (c) => {
  const [body, err] = await readJson<{ token?: string; platform?: string }>(c);
  if (err) return err;
  const { token, platform } = body;
  if (!token || !['ios', 'android', 'web'].includes(platform || '')) {
    return c.json({ error: 'invalid_input' }, 400);
  }
  await c.env.DB.prepare(
    `INSERT INTO device_tokens (id, user_id, token, platform) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, token) DO NOTHING`,
  ).bind(uid('dt_'), c.get('userId'), token, platform).run();
  return c.json({ ok: true });
});

export default auth;
