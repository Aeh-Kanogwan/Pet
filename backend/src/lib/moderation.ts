// Content moderation helpers — notice-and-takedown + auto-hide + admin auth
// GATE G-NTD / G-MOD / G-RPT (features-guardrails §B; risk F3-01/F3-02/F3-08)
// SLA: ลบเนื้อหาผิดกฎหมายภายใน 24 ชม. (ประกาศกระทรวงดิจิทัลฯ 2562) — admin takedown ทำได้ทันที
import type { Context } from 'hono';
import type { Env, AppVariables } from '../types';
import { constantTimeEqual } from './validate';

type Ctx = Context<{ Bindings: Env; Variables: AppVariables }>;

/**
 * เกณฑ์ auto-hide: เมื่อ report_count ถึงค่านี้ ระบบซ่อนเนื้อหาอัตโนมัติ (visible -> hidden)
 * รอ moderator ตรวจสอบ (approve คืน visible หรือ takedown เป็น removed)
 * ตั้งไว้ 3 เป็นค่าอนุรักษ์นิยม — ปรับได้ภายหลังตามปริมาณ report จริง (P2)
 */
export const REPORT_AUTOHIDE_THRESHOLD = 3;

/** target_type (content_reports) -> ชื่อ physical table — allowlist กัน SQL injection */
export const MOD_TABLES = {
  ad_listing: 'ad_listings',
  post: 'posts',
  post_comment: 'post_comments',
  story: 'stories',
} as const;

export type ModTargetType = keyof typeof MOD_TABLES;

/** ตารางที่มีคอลัมน์ report_count (รองรับ auto-hide จากปุ่ม report) */
export type AutoHideTable = 'ad_listings' | 'posts';

/**
 * ซ่อนอัตโนมัติถ้า report ถึงเกณฑ์ — idempotent, แตะเฉพาะเนื้อหาที่ยัง 'visible'
 * (ไม่ยกเนื้อหาที่ moderator สั่ง removed/approve กลับมา)
 * @returns true ถ้าเพิ่งถูกซ่อนในครั้งนี้
 */
export async function applyAutoHide(
  db: D1Database,
  table: AutoHideTable,
  id: string,
): Promise<boolean> {
  const res = await db
    .prepare(
      `UPDATE ${table} SET moderation_status = 'hidden'
       WHERE id = ? AND moderation_status = 'visible' AND report_count >= ?`,
    )
    .bind(id, REPORT_AUTOHIDE_THRESHOLD)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

/**
 * ตรวจ X-Admin-Token (ADMIN_TOKEN + constantTimeEqual) — pattern เดียวกับ /admin/clinics/refresh
 * คืน Response 403 ถ้าไม่ผ่าน, null ถ้าผ่าน (ให้ handler return ต่อได้)
 */
export function requireAdmin(c: Ctx): Response | null {
  const provided = c.req.header('X-Admin-Token') || '';
  if (!c.env.ADMIN_TOKEN || !constantTimeEqual(provided, c.env.ADMIN_TOKEN)) {
    return c.json({ error: 'forbidden' }, 403);
  }
  return null;
}
