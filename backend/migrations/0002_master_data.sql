-- =====================================================================
-- Migration 0002: Master data tables
-- breeds, vaccines (+ schedule), blood_types
-- =====================================================================

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------
-- BLOOD_TYPES — ย้ายจาก hardcode ใน validate.ts มาเป็นตาราง
-- compatible_with: กรุ๊ปที่รับเลือดจากกรุ๊ปนี้ได้ (JSON array) — ใช้ SOS filter ในอนาคต
-- ---------------------------------------------------------------------
CREATE TABLE blood_types (
  id             TEXT PRIMARY KEY,
  species        TEXT NOT NULL CHECK (species IN ('dog','cat')),
  code           TEXT NOT NULL,       -- 'DEA 1.1+' / 'A' ฯลฯ
  display_name   TEXT NOT NULL,       -- ชื่อแสดงผล (ภาษาไทย+รหัส)
  compatible_with TEXT,              -- JSON array ของ code ที่รับได้
  notes          TEXT,
  sort_order     INTEGER NOT NULL DEFAULT 0,
  UNIQUE (species, code)
);

-- ---------------------------------------------------------------------
-- BREEDS — สายพันธุ์สัตว์เลี้ยง (หมา + แมว)
-- size_class: ใช้คำนวณเกณฑ์น้ำหนักผู้บริจาคอัตโนมัติ
-- ---------------------------------------------------------------------
CREATE TABLE breeds (
  id           TEXT PRIMARY KEY,
  species      TEXT NOT NULL CHECK (species IN ('dog','cat')),
  name_th      TEXT NOT NULL,       -- ชื่อภาษาไทย
  name_en      TEXT NOT NULL,       -- ชื่อภาษาอังกฤษ (มาตรฐาน)
  size_class   TEXT CHECK (size_class IN ('toy','small','medium','large','giant')),
  avg_weight_kg_min REAL,
  avg_weight_kg_max REAL,
  origin       TEXT,
  notes        TEXT,
  is_popular   INTEGER NOT NULL DEFAULT 0,  -- 1 = แสดงก่อนใน dropdown
  sort_order   INTEGER NOT NULL DEFAULT 0,
  UNIQUE (species, name_en)
);
CREATE INDEX idx_breeds_species ON breeds(species, is_popular DESC, sort_order);

-- ---------------------------------------------------------------------
-- VACCINES — วัคซีนมาตรฐาน + ตารางกระตุ้น
-- interval_* ใช้คำนวณ next_due_date อัตโนมัติตอน confirm OCR / กรอกเอง
-- ---------------------------------------------------------------------
CREATE TABLE vaccines (
  id                TEXT PRIMARY KEY,
  species           TEXT NOT NULL CHECK (species IN ('dog','cat','both')),
  name_th           TEXT NOT NULL,        -- ชื่อไทย
  name_en           TEXT NOT NULL,        -- ชื่ออังกฤษ (รหัสมาตรฐาน)
  aliases           TEXT,                 -- JSON array ชื่อย่อ/ชื่ออื่น (ช่วย OCR match)
  category          TEXT NOT NULL,        -- core | non-core | rabies
  description       TEXT,
  -- ระยะกระตุ้น (หน่วย: วัน) — NULL = ไม่มีกำหนดหรือขึ้นอยู่กับ protocol
  initial_series_doses   INTEGER,        -- จำนวนเข็มแรก (เช่น DHPP ลูกหมา = 3 เข็ม)
  initial_interval_days  INTEGER,        -- ห่างระหว่างเข็มในซีรีส์ (เช่น 28)
  booster_interval_days  INTEGER,        -- ระยะห่างระหว่างกระตุ้น (เช่น Rabies = 365)
  booster_interval_label TEXT,           -- ป้ายกำกับเพื่อแสดงผล (เช่น "ทุก 1 ปี")
  requires_vet_rx   INTEGER NOT NULL DEFAULT 0,
  notes             TEXT,
  is_active         INTEGER NOT NULL DEFAULT 1,
  sort_order        INTEGER NOT NULL DEFAULT 0,
  UNIQUE (species, name_en)
);
CREATE INDEX idx_vaccines_species ON vaccines(species, category, sort_order);
