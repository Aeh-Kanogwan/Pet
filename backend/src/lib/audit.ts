// Audit / traffic log helper — พ.ร.บ.คอมพิวเตอร์ ม.26 (GATE G-LOG90)
// เก็บ log จราจรคอมพิวเตอร์ >= 90 วัน (บังคับตามกฎหมาย), ขยายได้ถึง 2 ปีตามคำสั่งเจ้าหน้าที่
// ตาราง audit_log (migration 0008). cleanup job ลบเฉพาะที่เกิน 2 ปี (เพดาน ม.26) — ห้ามลบก่อน 90 วัน
//
// หมายเหตุ infra (devsecops): log ระดับ edge/HTTP (Logpush -> R2/ที่เก็บกันแก้ไข) เป็นคนละชั้น
// กับ audit_log นี้ (application-level events). ทั้งสองชั้นรวมกันจึงครบตาม ม.26 — ดู TODO
import type { Context } from 'hono';
import type { Env, AppVariables } from '../types';
import { uid } from './crypto';

type Ctx = Context<{ Bindings: Env; Variables: AppVariables }>;

/** ดึง client IP จาก header ของ Cloudflare (fallback X-Forwarded-For) */
export function clientIp(c: Ctx): string | null {
  const cf = c.req.header('CF-Connecting-IP');
  if (cf) return cf;
  const xff = c.req.header('X-Forwarded-For');
  if (xff) return xff.split(',')[0]?.trim() || null;
  return null;
}

export type AuditOpts = {
  userId?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  meta?: Record<string, unknown> | null;
};

/**
 * บันทึก event สำคัญลง audit_log — ห้ามให้ความล้มเหลวของ audit ทำ request หลักพัง
 * (ครอบ try/catch + log error) เพราะเป็น side-channel ไม่ใช่ core response
 *
 * ใช้ IP จาก header; userId ดึงจาก context ถ้าไม่ระบุ (อาจ null สำหรับ event ก่อน login)
 */
export async function audit(c: Ctx, action: string, opts: AuditOpts = {}): Promise<void> {
  try {
    const userId = opts.userId !== undefined ? opts.userId : (c.get('userId') ?? null);
    await c.env.DB.prepare(
      `INSERT INTO audit_log (id, user_id, ip, action, target_type, target_id, meta_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        uid('audit_'),
        userId ?? null,
        clientIp(c),
        action,
        opts.targetType ?? null,
        opts.targetId ?? null,
        opts.meta != null ? JSON.stringify(opts.meta) : null,
      )
      .run();
  } catch (e) {
    console.error('[audit] failed to record', action, e);
  }
}
