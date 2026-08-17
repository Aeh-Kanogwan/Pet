-- =====================================================================
-- 0005 — Owner Diary (ไดอารี่ส่วนตัว; private เท่านั้น)
-- อ้างอิง: docs/features/SPEC-diary.md §3
-- ไม่มีคอลัมน์ visibility — บังคับ owner-only ด้วย WHERE user_id = ? ทุก query
-- =====================================================================

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------
-- diary_entries — บันทึกไดอารี่ (เห็นได้เฉพาะเจ้าของ)
-- ---------------------------------------------------------------------
CREATE TABLE diary_entries (
  id         TEXT PRIMARY KEY,                  -- uid('diary_')
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pet_id     TEXT REFERENCES pets(id) ON DELETE SET NULL, -- optional; ลบสัตว์แล้วเก็บบันทึกไว้
  title      TEXT,                              -- <=200
  body       TEXT NOT NULL,                     -- <=10000
  mood       TEXT CHECK (mood IN ('happy','normal','sad','worried','sick','excited')),
  tags       TEXT,                              -- JSON array of string เช่น ["อาบน้ำ","ป่วย"]
  entry_date TEXT NOT NULL,                     -- YYYY-MM-DD (แยกจาก created_at)
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_diary_user     ON diary_entries(user_id, entry_date DESC);
CREATE INDEX idx_diary_user_pet ON diary_entries(user_id, pet_id);
CREATE INDEX idx_diary_cursor   ON diary_entries(user_id, created_at DESC, id DESC);

-- ---------------------------------------------------------------------
-- diary_media — รูปในบันทึก (เก็บ R2 object key เท่านั้น; private)
-- ---------------------------------------------------------------------
CREATE TABLE diary_media (
  id         TEXT PRIMARY KEY,                  -- uid('dmed_')
  entry_id   TEXT NOT NULL REFERENCES diary_entries(id) ON DELETE CASCADE,
  r2_key     TEXT NOT NULL,                     -- diary/{entryId}/{uid('img_')}
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_dmed_entry ON diary_media(entry_id, sort_order);
