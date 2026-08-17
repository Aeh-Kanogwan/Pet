-- =====================================================================
-- Pet Health Passport & Emergency Hub — D1 (SQLite) initial schema
-- MVP: Auth/Profile, Pets, Vaccine Tracker (OCR), SOS Blood Matchmaking, Clinic Map
-- อ้างอิง: docs/SRS.md, docs/Architecture.md
-- =====================================================================

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------
-- USERS — เจ้าของสัตว์เลี้ยง (Pet Parent)
-- login ด้วย phone (SMS OTP) หรือ social (apple/google)
-- ---------------------------------------------------------------------
CREATE TABLE users (
  id            TEXT PRIMARY KEY,                 -- uuid
  phone         TEXT UNIQUE,                      -- E.164 เช่น +66812345678
  email         TEXT UNIQUE,
  display_name  TEXT,
  auth_provider TEXT NOT NULL DEFAULT 'phone'     -- phone | apple | google
                CHECK (auth_provider IN ('phone','apple','google')),
  provider_uid  TEXT,                             -- subject id จาก social provider
  -- ตำแหน่งล่าสุดของเจ้าของ (ใช้คำนวณรัศมี SOS) — PDPA: เข้ารหัส/จำกัดการเข้าถึง
  last_lat      REAL,
  last_lng      REAL,
  last_loc_at   TEXT,                             -- ISO8601
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ---------------------------------------------------------------------
-- OTP CODES — เก็บโค้ด OTP ชั่วคราวสำหรับ phone login
-- ---------------------------------------------------------------------
CREATE TABLE otp_codes (
  id          TEXT PRIMARY KEY,
  phone       TEXT NOT NULL,
  code_hash   TEXT NOT NULL,                      -- เก็บ hash ไม่เก็บ plaintext
  expires_at  TEXT NOT NULL,
  consumed    INTEGER NOT NULL DEFAULT 0,         -- 0/1
  attempts    INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_otp_phone ON otp_codes(phone);

-- ---------------------------------------------------------------------
-- PETS — โปรไฟล์สัตว์เลี้ยง (1 user มีได้หลายตัว)
-- ---------------------------------------------------------------------
CREATE TABLE pets (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  species      TEXT NOT NULL CHECK (species IN ('dog','cat')),
  breed        TEXT,
  sex          TEXT CHECK (sex IN ('male','female','unknown')) DEFAULT 'unknown',
  birth_date   TEXT,                              -- YYYY-MM-DD (คำนวณอายุ)
  weight_kg    REAL,
  -- กรุ๊ปเลือด: dog = DEA 1.1+/1.1-/1.2/3/4/5/7 ; cat = A/B/AB ; NULL = ยังไม่ทราบ
  blood_type   TEXT,
  allergies    TEXT,                              -- ประวัติแพ้ยา (free text)
  photo_url    TEXT,                              -- R2 object key/url
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_pets_user ON pets(user_id);
CREATE INDEX idx_pets_species_blood ON pets(species, blood_type);

-- ---------------------------------------------------------------------
-- VACCINE RECORDS — สมุดวัคซีนดิจิทัล (มาจาก OCR หรือกรอกเอง)
-- Human-in-the-loop: verified=0 จนกว่าผู้ใช้จะยืนยัน
-- ---------------------------------------------------------------------
CREATE TABLE vaccine_records (
  id            TEXT PRIMARY KEY,
  pet_id        TEXT NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
  vaccine_name  TEXT NOT NULL,                    -- เช่น Rabies, DHPP, Bordetella
  dose_date     TEXT,                             -- วันที่ฉีด YYYY-MM-DD
  next_due_date TEXT,                             -- วันกำหนดฉีดครั้งถัดไป
  lot_number    TEXT,
  vet_name      TEXT,
  source        TEXT NOT NULL DEFAULT 'manual'    -- ocr | manual
                CHECK (source IN ('ocr','manual')),
  image_url     TEXT,                             -- ภาพต้นฉบับใน R2
  ocr_raw_json  TEXT,                             -- ผลดิบจาก AI Vision (audit)
  verified      INTEGER NOT NULL DEFAULT 0,       -- 0=รอผู้ใช้ยืนยัน, 1=ยืนยันแล้ว
  reminder_sent INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_vax_pet ON vaccine_records(pet_id);
CREATE INDEX idx_vax_due ON vaccine_records(next_due_date) WHERE next_due_date IS NOT NULL;

-- ---------------------------------------------------------------------
-- DONOR PROFILES — การลงทะเบียนเป็นผู้บริจาคเลือด (ต่อสัตว์เลี้ยง 1 ตัว)
-- ---------------------------------------------------------------------
CREATE TABLE donor_profiles (
  pet_id             TEXT PRIMARY KEY REFERENCES pets(id) ON DELETE CASCADE,
  is_donor           INTEGER NOT NULL DEFAULT 0,
  eligible           INTEGER NOT NULL DEFAULT 0,  -- ผ่าน checklist คุณสมบัติ
  eligibility_json   TEXT,                        -- เก็บผล checklist (อายุ/น้ำหนัก/ยา)
  radius_km          INTEGER NOT NULL DEFAULT 15  -- รัศมีที่ยินดีให้บริการ (5/10/20)
                     CHECK (radius_km IN (5,10,15,20)),
  last_donation_date TEXT,                        -- เว้นระยะระหว่างบริจาค
  available          INTEGER NOT NULL DEFAULT 1,  -- toggle พร้อม/ไม่พร้อม
  updated_at         TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ---------------------------------------------------------------------
-- SOS REQUESTS — คำขอเลือดฉุกเฉิน
-- ---------------------------------------------------------------------
CREATE TABLE sos_requests (
  id                TEXT PRIMARY KEY,
  requester_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  patient_pet_id    TEXT REFERENCES pets(id) ON DELETE SET NULL,  -- สัตว์ที่ต้องการเลือด (อาจเป็นของเจ้าของเอง)
  species           TEXT NOT NULL CHECK (species IN ('dog','cat')),
  blood_type_needed TEXT NOT NULL,
  clinic_lat        REAL NOT NULL,                -- พิกัดโรงพยาบาลที่สัตว์อยู่
  clinic_lng        REAL NOT NULL,
  clinic_name       TEXT,
  note              TEXT,
  status            TEXT NOT NULL DEFAULT 'searching'   -- searching | matched | fulfilled | cancelled | expired
                    CHECK (status IN ('searching','matched','fulfilled','cancelled','expired')),
  matches_count     INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at        TEXT
);
CREATE INDEX idx_sos_status ON sos_requests(status);
CREATE INDEX idx_sos_requester ON sos_requests(requester_id);

-- ---------------------------------------------------------------------
-- SOS MATCHES — ผลการจับคู่ (broadcast ไปหาผู้บริจาคที่ตรงเงื่อนไข)
-- ---------------------------------------------------------------------
CREATE TABLE sos_matches (
  id            TEXT PRIMARY KEY,
  request_id    TEXT NOT NULL REFERENCES sos_requests(id) ON DELETE CASCADE,
  donor_pet_id  TEXT NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
  donor_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  distance_km   REAL NOT NULL,
  notified_at   TEXT,
  response      TEXT NOT NULL DEFAULT 'pending'   -- pending | accepted | declined
                CHECK (response IN ('pending','accepted','declined')),
  responded_at  TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (request_id, donor_pet_id)
);
CREATE INDEX idx_match_request ON sos_matches(request_id);
CREATE INDEX idx_match_donor_user ON sos_matches(donor_user_id);

-- ---------------------------------------------------------------------
-- DEVICE TOKENS — สำหรับ Push Notification (FCM/APNs)
-- ---------------------------------------------------------------------
CREATE TABLE device_tokens (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token      TEXT NOT NULL,
  platform   TEXT NOT NULL CHECK (platform IN ('ios','android','web')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, token)
);
CREATE INDEX idx_token_user ON device_tokens(user_id);

-- ---------------------------------------------------------------------
-- CLINICS — โรงพยาบาล/คลินิกสัตว์ (seed จาก Google Places + community)
-- ---------------------------------------------------------------------
CREATE TABLE clinics (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  lat             REAL NOT NULL,
  lng             REAL NOT NULL,
  address         TEXT,
  phone           TEXT,
  is_24h          INTEGER NOT NULL DEFAULT 0,
  google_place_id TEXT UNIQUE,
  rating          REAL,
  source          TEXT NOT NULL DEFAULT 'google'  -- google | community | manual
                  CHECK (source IN ('google','community','manual')),
  verified        INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_clinics_geo ON clinics(lat, lng);
CREATE INDEX idx_clinics_24h ON clinics(is_24h);
