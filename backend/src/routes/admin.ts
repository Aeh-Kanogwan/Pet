// Admin moderation endpoints — notice-and-takedown queue + takedown/approve
// GATE G-NTD / G-MOD / G-RPT (features-guardrails §B) — ป้องกันด้วย X-Admin-Token
// SLA: ปลดเนื้อหาผิดกฎหมายภายใน 24 ชม. (ประกาศกระทรวงดิจิทัลฯ 2562) -> takedown = removed ทันที
//
// mount ที่ '/admin'. ใช้ requireAdmin ราย route (ไม่ใช้ use('*') กัน wildcard leak ตอน mount)
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { Env, AppVariables } from '../types';
import { requireAdmin, MOD_TABLES, type ModTargetType } from '../lib/moderation';
import { MODERATION_STATUS } from '../lib/validate';
import { readJson } from '../lib/validate';
import { parseLimit, encodeCursor, decodeCursor, paginate } from '../lib/pagination';
import { audit } from '../lib/audit';

type Ctx = Context<{ Bindings: Env; Variables: AppVariables }>;

const admin = new Hono<{ Bindings: Env; Variables: AppVariables }>();

const REPORT_STATUS = ['open', 'reviewing', 'actioned', 'dismissed'] as const;

function isModTarget(t: string): t is ModTargetType {
  return t in MOD_TABLES;
}

// ตั้ง moderation_status ของเนื้อหา (table เลือกจาก allowlist MOD_TABLES เท่านั้น)
async function setModerationStatus(
  c: Ctx,
  type: ModTargetType,
  id: string,
  status: (typeof MODERATION_STATUS)[number],
): Promise<boolean> {
  const table = MOD_TABLES[type];
  const hasUpdatedAt = table === 'ad_listings' || table === 'posts'; // stories/comments ไม่มี updated_at
  const setClause = hasUpdatedAt
    ? `moderation_status = ?, updated_at = datetime('now')`
    : `moderation_status = ?`;
  const res = await c.env.DB.prepare(`UPDATE ${table} SET ${setClause} WHERE id = ?`)
    .bind(status, id)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

// ปิด report ที่ค้างของ target นี้ (open/reviewing -> newStatus)
async function resolveReports(
  c: Ctx,
  type: ModTargetType,
  id: string,
  newStatus: 'actioned' | 'dismissed',
): Promise<void> {
  await c.env.DB.prepare(
    `UPDATE content_reports SET status = ?
     WHERE target_type = ? AND target_id = ? AND status IN ('open','reviewing')`,
  ).bind(newStatus, type, id).run();
}

// GET /admin/reports — คิว report (filter ?status= / ?target_type=) + cursor pagination
admin.get('/reports', async (c) => {
  const denied = requireAdmin(c);
  if (denied) return denied;

  const status = c.req.query('status');
  const targetType = c.req.query('target_type');
  const limit = parseLimit(c.req.query('limit'));

  const where: string[] = [];
  const binds: unknown[] = [];
  if (status && (REPORT_STATUS as readonly string[]).includes(status)) {
    where.push(`status = ?`); binds.push(status);
  }
  if (targetType && isModTarget(targetType)) {
    where.push(`target_type = ?`); binds.push(targetType);
  }
  const cur = decodeCursor(c.req.query('cursor'));
  if (cur) { where.push(`(created_at < ? OR (created_at = ? AND id < ?))`); binds.push(cur.sort, cur.sort, cur.id); }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = (await c.env.DB.prepare(
    `SELECT id, target_type, target_id, reporter_user_id, reason, detail, status, created_at
     FROM content_reports ${whereSql}
     ORDER BY created_at DESC, id DESC LIMIT ?`,
  ).bind(...binds, limit + 1).all<Record<string, unknown>>()).results;

  const page = paginate(rows, limit, (r) => encodeCursor(String(r.created_at), String(r.id)));
  return c.json({ items: page.items, next_cursor: page.next_cursor });
});

// POST /admin/content/:type/:id/takedown — ปลดเนื้อหา (removed) + ปิด report + audit
// SLA 24 ชม.: ใช้กับเนื้อหาผิดกฎหมาย (ทารุณสัตว์/หมิ่นประมาท/ผิด ม.14 ฯลฯ)
admin.post('/content/:type/:id/takedown', async (c) => {
  const denied = requireAdmin(c);
  if (denied) return denied;
  const type = c.req.param('type')!;
  const id = c.req.param('id')!;
  if (!isModTarget(type)) return c.json({ error: 'invalid_target_type' }, 400);

  const [b] = await readJson<{ reason?: string }>(c).catch(() => [{}, null] as [{ reason?: string }, null]);
  const ok = await setModerationStatus(c, type, id, 'removed');
  if (!ok) return c.json({ error: 'not_found' }, 404);
  await resolveReports(c, type, id, 'actioned');
  await audit(c, 'admin.takedown', {
    userId: null, targetType: type, targetId: id,
    meta: { reason: b?.reason ?? null },
  });
  // หมายเหตุ: ไม่ลบ R2 object ทันที — คงไว้เป็นหลักฐานตามคำสั่งเจ้าหน้าที่ (ม.26)
  // การเข้าถึงถูกตัดแล้วผ่าน media.ts (moderation_status='removed' -> canView=false). ดู TODO orphan cleanup
  return c.json({ ok: true, target: { type, id }, moderation_status: 'removed' });
});

// POST /admin/content/:type/:id/approve — คืนเนื้อหา (visible) + dismiss report + audit
admin.post('/content/:type/:id/approve', async (c) => {
  const denied = requireAdmin(c);
  if (denied) return denied;
  const type = c.req.param('type')!;
  const id = c.req.param('id')!;
  if (!isModTarget(type)) return c.json({ error: 'invalid_target_type' }, 400);

  const ok = await setModerationStatus(c, type, id, 'visible');
  if (!ok) return c.json({ error: 'not_found' }, 404);
  await resolveReports(c, type, id, 'dismissed');
  await audit(c, 'admin.approve', { userId: null, targetType: type, targetId: id });
  return c.json({ ok: true, target: { type, id }, moderation_status: 'visible' });
});

// PATCH /admin/content/:type/:id — เปลี่ยน moderation_status เป็นค่าใดก็ได้ (visible/pending/hidden/removed)
admin.patch('/content/:type/:id', async (c) => {
  const denied = requireAdmin(c);
  if (denied) return denied;
  const type = c.req.param('type')!;
  const id = c.req.param('id')!;
  if (!isModTarget(type)) return c.json({ error: 'invalid_target_type' }, 400);

  const [b, err] = await readJson<{ moderation_status?: string }>(c);
  if (err) return err;
  const status = String(b.moderation_status ?? '');
  if (!(MODERATION_STATUS as readonly string[]).includes(status)) {
    return c.json({ error: 'invalid_moderation_status' }, 400);
  }
  const ok = await setModerationStatus(c, type, id, status as (typeof MODERATION_STATUS)[number]);
  if (!ok) return c.json({ error: 'not_found' }, 404);
  await audit(c, 'admin.set_status', {
    userId: null, targetType: type, targetId: id, meta: { moderation_status: status },
  });
  return c.json({ ok: true, target: { type, id }, moderation_status: status });
});

export default admin;
