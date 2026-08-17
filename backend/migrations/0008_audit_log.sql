-- =====================================================================
-- 0008 — Audit / traffic log (พ.ร.บ.คอมพิวเตอร์ ม.26 — GATE G-LOG90)
-- เก็บ log จราจรคอมพิวเตอร์ >= 90 วัน (บังคับตามกฎหมาย);
-- รองรับคำสั่งเจ้าหน้าที่ให้เก็บถึง 2 ปี (เพดานสูงสุด ม.26)
-- cleanup job ลบเฉพาะที่ ts เกิน 2 ปีเท่านั้น — ห้ามลบก่อน 90 วัน
--
-- ออกแบบให้กันการแก้ไข/ลบราย record จากโค้ดปกติ (append-only ในทางปฏิบัติ):
--   * ไม่มี FK ON DELETE ไปยัง users (คง record ไว้แม้ผู้ใช้ถูกลบ — เพื่อ retention ตามกฎหมาย)
--   * user_id/ip/target_* เป็น nullable (บาง event เกิดก่อน login หรือเป็น admin action)
-- =====================================================================

PRAGMA foreign_keys = ON;

CREATE TABLE audit_log (
  id          TEXT PRIMARY KEY,                      -- uid('audit_')
  ts          TEXT NOT NULL DEFAULT (datetime('now')), -- เวลา event (UTC ISO8601)
  user_id     TEXT,                                  -- ผู้กระทำ (NULL = ก่อน login / admin)
  ip          TEXT,                                  -- client IP (CF-Connecting-IP)
  action      TEXT NOT NULL,                         -- เช่น auth.login, post.create, content.report, admin.takedown
  target_type TEXT,                                  -- ad_listing|post|post_comment|story|diary|user|...
  target_id   TEXT,
  meta_json   TEXT                                   -- รายละเอียดเพิ่มเติม (JSON) — เลี่ยงเก็บ PII เกินจำเป็น
);

CREATE INDEX idx_audit_ts     ON audit_log(ts);
CREATE INDEX idx_audit_user   ON audit_log(user_id, ts);
CREATE INDEX idx_audit_action ON audit_log(action, ts);
CREATE INDEX idx_audit_target ON audit_log(target_type, target_id);
