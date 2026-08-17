# SPEC — Pet Product Ads / Marketplace

**Feature ID:** F-ADS
**Author:** System Analyst · **Date:** 2026-08-17
**Related:** [SPEC-overview.md](./SPEC-overview.md)
**Migration:** `0004_ads.sql` (+ optional `0007_ads_seed.sql`)
**Route file (เฟสถัดไป):** `backend/src/routes/ads.ts` mount ที่ `app.route('/ads', adsRoutes)`

---

## 1. ภาพรวมและขอบเขต

ประกาศ/โฆษณาขายสินค้าสำหรับสัตว์เลี้ยง (อาหาร ของเล่น อุปกรณ์ กรง ยา ฯลฯ) แบบ classifieds (คล้ายกลุ่มซื้อขาย FB / Kaidee) — เจ้าของประกาศลงสินค้า มีรูป ราคา หมวดหมู่ สถานะ และผู้ใช้อื่นค้นหา/กรองได้

**MVP = ประกาศ + ค้นหา/กรอง + report** (ยังไม่มีระบบชำระเงิน/ตะกร้า/แชทในตัว — ติดต่อผ่านเบอร์/ช่องทางที่ผู้ขายระบุ)

### 1.1 ในขอบเขต MVP
- ลงประกาศพร้อมรูปหลายรูป (R2), หมวดหมู่, ราคา, สภาพสินค้า (ใหม่/มือสอง), ช่องทางติดต่อ
- สถานะ `active` / `expired` / `sold` / `hidden` + วันหมดอายุอัตโนมัติ (default 30 วัน)
- ค้นหาด้วยคำค้น + กรองตามหมวด/ช่วงราคา/สภาพ/พื้นที่ (จังหวัด) + เรียงล่าสุด/ราคา
- รายงานประกาศไม่เหมาะสม (เขียนลง `content_reports` กลาง)
- Pagination แบบ cursor (ดู overview §2.1)

### 1.2 นอกขอบเขต MVP (Future)
- ระบบชำระเงิน / escrow / ตะกร้า / order
- แชทในแอประหว่างผู้ซื้อ-ผู้ขาย (เฟสนี้ให้ผูกกับ Social/แยกภายหลัง)
- Boost/โปรโมทเสียเงิน, โฆษณาแบบ paid banner
- รีวิว/เรตติ้งผู้ขาย
- ค้นหาแบบ geo-radius (ตอนนี้กรองด้วย province string; ระบบมี lat/lng ของ user อยู่แล้วใน `users` สามารถต่อยอด Haversine เหมือน SOS ได้)
- Full-text search / typo tolerance (MVP ใช้ `LIKE` ก็พอ)
- Admin moderation dashboard (Legal + future)

---

## 2. User Stories

| ID | ในฐานะ | ฉันต้องการ | เพื่อ |
|---|---|---|---|
| ADS-1 | ผู้ขาย | ลงประกาศขายสินค้าพร้อมรูปหลายรูป ราคา และรายละเอียด | ให้คนซื้อเห็นและติดต่อได้ |
| ADS-2 | ผู้ขาย | เลือกหมวดหมู่สินค้า | ให้ประกาศไปอยู่ถูกที่และค้นเจอง่าย |
| ADS-3 | ผู้ขาย | แก้ไข/ลบ/ทำเครื่องหมาย "ขายแล้ว" ประกาศของตัวเอง | จัดการสถานะสินค้า |
| ADS-4 | ผู้ขาย | ต่ออายุประกาศที่ใกล้/หมดอายุ | ให้ประกาศกลับมา active |
| ADS-5 | ผู้ซื้อ | ค้นหาและกรองสินค้า (หมวด/ราคา/สภาพ/พื้นที่) | หาสินค้าที่ต้องการเร็ว |
| ADS-6 | ผู้ซื้อ | ดูรายละเอียดประกาศ + รูป + ช่องทางติดต่อผู้ขาย | ตัดสินใจและติดต่อซื้อ |
| ADS-7 | ผู้ใช้ทั่วไป | รายงานประกาศที่ผิด/หลอกลวง/ผิดกฎหมาย | ให้ทีมงานตรวจสอบ (Legal) |
| ADS-8 | ระบบ | ปิดประกาศที่หมดอายุอัตโนมัติ (cron) | ให้ feed สะอาด ไม่มีของค้าง |

---

## 3. Data Model (D1) — migration `0004_ads.sql`

> ทุกตารางใช้ `PRAGMA foreign_keys = ON;` เหมือน 0001. Boolean = INTEGER 0/1. Timestamp = TEXT ISO8601.

### 3.1 `ad_categories` (master — ไม่ต้อง auth ก็อ่านได้)
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `id` | TEXT PK | `uid('cat_')` |
| `slug` | TEXT UNIQUE NOT NULL | เช่น `food`, `toys`, `equipment` |
| `name_th` | TEXT NOT NULL | ชื่อไทย |
| `name_en` | TEXT NOT NULL | ชื่ออังกฤษ |
| `parent_id` | TEXT NULL REFERENCES ad_categories(id) | รองรับหมวดย่อย (future; MVP ใช้ NULL) |
| `sort_order` | INTEGER NOT NULL DEFAULT 0 | |
| `is_active` | INTEGER NOT NULL DEFAULT 1 | |

### 3.2 `ad_listings` (ประกาศ)
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `id` | TEXT PK | `uid('ad_')` |
| `seller_user_id` | TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE | ผู้ลงประกาศ |
| `category_id` | TEXT NOT NULL REFERENCES ad_categories(id) | หมวด |
| `title` | TEXT NOT NULL | หัวข้อ (≤120) |
| `description` | TEXT | รายละเอียด (≤5000) |
| `price` | INTEGER NOT NULL | ราคา (**หน่วยสตางค์** เพื่อเลี่ยง float; แสดงผลหาร 100) |
| `currency` | TEXT NOT NULL DEFAULT 'THB' | |
| `condition` | TEXT NOT NULL DEFAULT 'used' CHECK IN ('new','used') | |
| `species_tag` | TEXT CHECK IN ('dog','cat','both') DEFAULT 'both' | สินค้าเหมาะกับสัตว์ชนิดใด (สอดคล้อง enum เดิม) |
| `province` | TEXT | พื้นที่ (กรอง MVP) |
| `contact_phone` | TEXT | ช่องทางติดต่อ (default ดึงจาก users.phone ได้) |
| `contact_line` | TEXT | LINE ID (option) |
| `status` | TEXT NOT NULL DEFAULT 'active' CHECK IN ('active','expired','sold','hidden') | สถานะที่เจ้าของ/ระบบคุม |
| `moderation_status` | TEXT NOT NULL DEFAULT 'visible' CHECK IN ('visible','pending','hidden','removed') | hook Legal (overview §2.4) |
| `view_count` | INTEGER NOT NULL DEFAULT 0 | |
| `report_count` | INTEGER NOT NULL DEFAULT 0 | denormalized จาก content_reports |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) | |
| `updated_at` | TEXT NOT NULL DEFAULT (datetime('now')) | |
| `expires_at` | TEXT NOT NULL | default = +30 วัน (คำนวณตอน insert) |

Index:
```sql
CREATE INDEX idx_ads_public   ON ad_listings(status, moderation_status, created_at DESC);
CREATE INDEX idx_ads_category ON ad_listings(category_id, status);
CREATE INDEX idx_ads_seller   ON ad_listings(seller_user_id);
CREATE INDEX idx_ads_expiry   ON ad_listings(expires_at) WHERE status = 'active';
CREATE INDEX idx_ads_price    ON ad_listings(price);
```

### 3.3 `ad_images` (รูปสินค้า — R2 key, pattern จาก vaccines.ts)
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `id` | TEXT PK | `uid('adimg_')` |
| `listing_id` | TEXT NOT NULL REFERENCES ad_listings(id) ON DELETE CASCADE | |
| `r2_key` | TEXT NOT NULL | key ใน R2 เช่น `ads/{listingId}/{uid('img_')}` |
| `sort_order` | INTEGER NOT NULL DEFAULT 0 | รูปแรก (sort 0) = ปก |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) | |

`CREATE INDEX idx_adimg_listing ON ad_images(listing_id, sort_order);`
กติกา: สูงสุด 8 รูป/ประกาศ (บังคับใน route)

### 3.4 `content_reports` (ตารางกลาง — ใช้ร่วมทุกฟีเจอร์; Legal ต่อยอด)
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `id` | TEXT PK | `uid('rpt_')` |
| `target_type` | TEXT NOT NULL CHECK IN ('ad_listing','post','post_comment','story') | polymorphic |
| `target_id` | TEXT NOT NULL | id ของเนื้อหาที่ถูกรายงาน |
| `reporter_user_id` | TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE | |
| `reason` | TEXT NOT NULL | enum เบื้องต้น: `spam`,`scam`,`prohibited_item`,`offensive`,`other` (Legal ปรับได้) |
| `detail` | TEXT | ข้อความเพิ่มเติม |
| `status` | TEXT NOT NULL DEFAULT 'open' CHECK IN ('open','reviewing','actioned','dismissed') | Legal/admin ใช้ |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) | |

```sql
CREATE INDEX idx_reports_target ON content_reports(target_type, target_id);
CREATE INDEX idx_reports_status ON content_reports(status);
CREATE UNIQUE INDEX uq_report_once ON content_reports(target_type, target_id, reporter_user_id);
```
> unique = กัน 1 คน report ซ้ำ target เดิม

---

## 4. API Endpoints (9 ตัว)

รูปแบบตามธรรมเนียมเดิม: JWT Bearer (ยกเว้นระบุว่า public), body JSON ผ่าน `readJson`, error `{error:'code'}`.

### 4.1 `GET /ads/categories` — public
รายการหมวดหมู่ (`is_active=1`)
- **Res 200:** `{ categories: [{ id, slug, name_th, name_en, sort_order }] }`

### 4.2 `GET /ads` — public (auth optional) — ค้นหา/กรอง + pagination
- **Query:** `q` (คำค้น title/description LIKE), `category` (slug/id), `min_price`, `max_price` (สตางค์), `condition`, `species`, `province`, `sort` (`recent`|`price_asc`|`price_desc`, default `recent`), `limit`, `cursor`
- แสดงเฉพาะ `status='active' AND moderation_status='visible' AND expires_at > now`
- **Res 200:** `{ items: [{ id, title, price, currency, condition, province, cover_image_key, seller: { id, display_name }, created_at }], next_cursor }`

### 4.3 `GET /ads/:id` — public
รายละเอียดเต็ม + รูปทั้งหมด + increment `view_count`
- **Res 200:** `{ ad: {...ทุกคอลัมน์ที่เปิดเผยได้...}, images: [{ id, r2_key, sort_order }], seller: { id, display_name, phone? } }`
- **Res 404:** `{ error: 'not_found' }` (รวมกรณี hidden/removed/expired สำหรับคนที่ไม่ใช่เจ้าของ)

### 4.4 `POST /ads` — auth — สร้างประกาศ
- **Body:** `{ category_id, title, description?, price, condition?, species_tag?, province?, contact_phone?, contact_line? }`
- Validate: `title` required, `price` เป็น integer ≥ 0, `category_id` มีอยู่จริง+active
- ตั้ง `seller_user_id = userId`, `expires_at = datetime('now','+30 day')`, id = `uid('ad_')`
- **Res 201:** `{ ad }`
- **Err:** `title_required`, `invalid_price`, `invalid_category`, `invalid_json`

### 4.5 `POST /ads/:id/images` — auth (เจ้าของ) — อัปโหลดรูป (multipart)
- รับ `multipart/form-data` field `image` (pattern เดียวกับ `vaccines.ts`)
- ตรวจ ownership (`seller_user_id === userId`), ตรวจจำนวนรูป ≤ 8, ชนิด/ขนาดไฟล์
- key = `ads/{id}/{uid('img_')}`, `MEDIA.put(...)`, insert `ad_images`
- **Res 201:** `{ image: { id, r2_key, sort_order } }`
- **Err:** `not_found`(ไม่ใช่เจ้าของ), `image_required`, `too_many_images`, `unsupported_media_type`

### 4.6 `PATCH /ads/:id` — auth (เจ้าของ) — แก้ไข/เปลี่ยนสถานะ/ต่ออายุ
- **Body (partial):** ฟิลด์ใดก็ได้ใน `{ title, description, price, condition, species_tag, province, contact_phone, contact_line, category_id, status, sort_order_images? }`
- พิเศษ: ส่ง `status:'sold'` = ปิดการขาย; ส่ง `renew:true` = ตั้ง `status='active'` + `expires_at=+30day` (ครอบคลุม ADS-4)
- Pattern update เหมือน `PATCH /pets/:id` (สร้าง `sets[]`/`vals[]` เฉพาะ field ที่ส่งมา)
- **Res 200:** `{ ad }`
- **Err:** `not_found`, `no_fields`, `invalid_price`, `invalid_status`

### 4.7 `DELETE /ads/:id/images/:imageId` — auth (เจ้าของ) — ลบรูป
- ตรวจ ownership ผ่าน join `ad_listings`, ลบ R2 object (`MEDIA.delete(key)`) + ลบแถว
- **Res 200:** `{ ok: true }` / **404** ถ้าไม่ใช่เจ้าของ

### 4.8 `DELETE /ads/:id` — auth (เจ้าของ) — ลบประกาศ
- ลบ `ad_images` (CASCADE) + ลบ R2 objects ที่เกี่ยว + ลบแถว
- **Res 200:** `{ ok: true }` / **404**

### 4.9 `POST /ads/:id/report` — auth — รายงานประกาศ
- **Body:** `{ reason, detail? }` — เขียนลง `content_reports` (`target_type='ad_listing'`), `report_count++`
- ห้าม report ประกาศตัวเอง; ห้าม report ซ้ำ (unique index → คืน `already_reported`)
- **Res 201:** `{ ok: true }`
- **Err:** `invalid_reason`, `cannot_report_own`, `already_reported`

---

## 5. Cron / Background (เพิ่มใน `index.ts` → `scheduled()`)
- **ปิดประกาศหมดอายุ** (รายวัน, เช่น `"0 2 * * *"`):
  `UPDATE ad_listings SET status='expired', updated_at=datetime('now') WHERE status='active' AND datetime(expires_at) <= datetime('now')`
- ไม่ต้องใช้ Queue (งานเบา) — ทำใน cron ตรง ๆ เหมือน `sendVaccineReminders`

---

## 6. Acceptance Criteria (ให้ `qa` ทดสอบได้)

1. ผู้ใช้ที่ login สร้างประกาศด้วย `title`+`price`+`category_id` ที่ถูกต้อง → ได้ 201 พร้อม `ad.id`, `status='active'`, `expires_at` = ~30 วันข้างหน้า
2. สร้างประกาศโดยไม่มี `title` → 400 `title_required`; `price` ติดลบ/ไม่ใช่ตัวเลข → 400 `invalid_price`
3. อัปโหลดรูปที่ 9 ในประกาศเดียว → 400 `too_many_images`; รูปแรกที่อัปโหลดมี `sort_order=0` และถูกใช้เป็น `cover_image_key` ใน `GET /ads`
4. `GET /ads?category=food&max_price=50000&sort=price_asc` คืนเฉพาะประกาศหมวด food ราคา ≤ 500 บาท เรียงราคาน้อย→มาก และไม่มีประกาศ `expired/hidden/sold`
5. `GET /ads` คืน `next_cursor` เมื่อมีมากกว่า `limit`; ส่ง cursor เดิมกลับมาได้ item ชุดถัดไปไม่ซ้ำ/ไม่ข้าม
6. เจ้าของ PATCH `renew:true` บนประกาศ `expired` → กลับเป็น `active` + `expires_at` ใหม่
7. คนที่ไม่ใช่เจ้าของ PATCH/DELETE ประกาศ → 404 `not_found` (ไม่รั่วว่ามีอยู่จริง)
8. `GET /ads/:id` เพิ่ม `view_count` ทีละ 1 ต่อการเรียก
9. report ประกาศคนอื่น → 201 และมีแถวใน `content_reports`; report ซ้ำ target เดิม → 4xx `already_reported`; report ประกาศตัวเอง → `cannot_report_own`
10. เมื่อ `expires_at` เลยปัจจุบัน หลัง cron รัน ประกาศเปลี่ยนเป็น `status='expired'` และหายจาก `GET /ads`
11. ลบประกาศ → รูปใน R2 และแถว `ad_images` หายทั้งหมด (ไม่มี orphan object)
