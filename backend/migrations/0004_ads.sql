-- =====================================================================
-- 0004 — Pet Product Ads / Marketplace + ตารางกลาง content_reports
-- อ้างอิง: docs/features/SPEC-ads.md §3, SPEC-overview §2.4/§3
-- Boolean = INTEGER 0/1, Timestamp = TEXT ISO8601, FK อ้าง users(id) เดิม
-- =====================================================================

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------
-- ad_categories — หมวดหมู่สินค้า (master; อ่านได้โดยไม่ต้อง auth)
-- ---------------------------------------------------------------------
CREATE TABLE ad_categories (
  id         TEXT PRIMARY KEY,                 -- uid('cat_')
  slug       TEXT UNIQUE NOT NULL,             -- food, toys, equipment, ...
  name_th    TEXT NOT NULL,
  name_en    TEXT NOT NULL,
  parent_id  TEXT REFERENCES ad_categories(id),-- หมวดย่อย (future; MVP = NULL)
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active  INTEGER NOT NULL DEFAULT 1
);

-- ---------------------------------------------------------------------
-- ad_listings — ประกาศขาย
-- ---------------------------------------------------------------------
CREATE TABLE ad_listings (
  id                TEXT PRIMARY KEY,           -- uid('ad_')
  seller_user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id       TEXT NOT NULL REFERENCES ad_categories(id),
  title             TEXT NOT NULL,              -- <=120
  description       TEXT,                       -- <=5000
  price             INTEGER NOT NULL,           -- หน่วยสตางค์ (แสดงผลหาร 100)
  currency          TEXT NOT NULL DEFAULT 'THB',
  condition         TEXT NOT NULL DEFAULT 'used' CHECK (condition IN ('new','used')),
  species_tag       TEXT DEFAULT 'both' CHECK (species_tag IN ('dog','cat','both')),
  province          TEXT,
  contact_phone     TEXT,
  contact_line      TEXT,
  status            TEXT NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active','expired','sold','hidden')),
  moderation_status TEXT NOT NULL DEFAULT 'visible'
                    CHECK (moderation_status IN ('visible','pending','hidden','removed')),
  view_count        INTEGER NOT NULL DEFAULT 0,
  report_count      INTEGER NOT NULL DEFAULT 0, -- denormalized จาก content_reports
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at        TEXT NOT NULL               -- default = +30 วัน (คำนวณตอน insert)
);
CREATE INDEX idx_ads_public   ON ad_listings(status, moderation_status, created_at DESC);
CREATE INDEX idx_ads_category ON ad_listings(category_id, status);
CREATE INDEX idx_ads_seller   ON ad_listings(seller_user_id);
CREATE INDEX idx_ads_expiry   ON ad_listings(expires_at) WHERE status = 'active';
CREATE INDEX idx_ads_price    ON ad_listings(price);

-- ---------------------------------------------------------------------
-- ad_images — รูปสินค้า (เก็บ R2 object key เท่านั้น)
-- ---------------------------------------------------------------------
CREATE TABLE ad_images (
  id         TEXT PRIMARY KEY,                  -- uid('adimg_')
  listing_id TEXT NOT NULL REFERENCES ad_listings(id) ON DELETE CASCADE,
  r2_key     TEXT NOT NULL,                     -- ads/{listingId}/{uid('img_')}
  sort_order INTEGER NOT NULL DEFAULT 0,        -- sort 0 = รูปปก
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_adimg_listing ON ad_images(listing_id, sort_order);

-- ---------------------------------------------------------------------
-- content_reports — ตารางกลาง report ทุกฟีเจอร์ (polymorphic; Legal ต่อยอด)
-- ---------------------------------------------------------------------
CREATE TABLE content_reports (
  id               TEXT PRIMARY KEY,            -- uid('rpt_')
  target_type      TEXT NOT NULL
                   CHECK (target_type IN ('ad_listing','post','post_comment','story')),
  target_id        TEXT NOT NULL,
  reporter_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason           TEXT NOT NULL,               -- spam|scam|prohibited_item|offensive|other
  detail           TEXT,
  status           TEXT NOT NULL DEFAULT 'open'
                   CHECK (status IN ('open','reviewing','actioned','dismissed')),
  created_at       TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_reports_target ON content_reports(target_type, target_id);
CREATE INDEX idx_reports_status ON content_reports(status);
-- กัน 1 คน report ซ้ำ target เดิม
CREATE UNIQUE INDEX uq_report_once ON content_reports(target_type, target_id, reporter_user_id);
