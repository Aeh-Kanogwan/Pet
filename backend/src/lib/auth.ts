// Auth middleware สำหรับ Hono — ตรวจ Bearer token แล้วเซ็ต userId ใน context

import type { Context, Next } from 'hono';
import type { Env, AppVariables } from '../types';
import { verifyJwt } from './crypto';

export async function requireAuth(
  c: Context<{ Bindings: Env; Variables: AppVariables }>,
  next: Next,
) {
  const header = c.req.header('Authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return c.json({ error: 'unauthorized', message: 'ต้องมี Bearer token' }, 401);

  const payload = await verifyJwt(token, c.env.JWT_SECRET);
  if (!payload) return c.json({ error: 'unauthorized', message: 'token ไม่ถูกต้องหรือหมดอายุ' }, 401);

  c.set('userId', payload.sub);
  await next();
}

/**
 * อ่าน userId จาก Bearer token แบบ optional — ไม่บังคับ login
 * ใช้กับ endpoint ที่ public อ่านได้ แต่ต้องรู้ว่าผู้เรียกเป็นใครถ้ามี token
 * (เช่น GET /ads เห็นของตัวเองทุกสถานะ, GET /media/:key เช็คสิทธิ์เฉพาะ private/friends)
 * คืน userId ถ้า token ถูกต้อง, ไม่งั้นคืน null (ไม่ throw / ไม่ 401)
 */
export async function getUserIdOptional(
  c: Context<{ Bindings: Env; Variables: AppVariables }>,
): Promise<string | null> {
  const header = c.req.header('Authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return null;
  const payload = await verifyJwt(token, c.env.JWT_SECRET);
  return payload ? payload.sub : null;
}
