# SPEC — Owner Diary (ไดอารี่ส่วนตัวของเจ้าของ)

**Feature ID:** F-DIARY
**Author:** System Analyst · **Date:** 2026-08-17
**Related:** [SPEC-overview.md](./SPEC-overview.md)
**Migration:** `0005_diary.sql`
**Route file (เฟสถัดไป):** `backend/src/routes/diary.ts` mount ที่ `app.route('/diary', diaryRoutes)`

---

## 1. ภาพรวมและขอบเขต

พื้นที่บันทึกส่วนตัวของเจ้าของ ไว้จดเรื่องราวสัตว์เลี้ยง (พฤติกรรม อาการ ความทรงจำ) — **private เท่านั้น** ไม่มีการแชร์/เผยแพร่/ไลก์ ต่างจาก Social Feed โดยสิ้นเชิง

**หลักการความเป็นส่วนตัว:** ทุก entry เห็นได้เฉพาะเจ้าของ (owner-only) เสมอ ไม่มีคอลัมน์ `visibility` เพราะไม่มีทางเลือกอื่น — บังคับด้วย `WHERE user_id = c.get('userId')` ในทุก query (ไม่พึ่ง flag)

### 1.1 ในขอบเขต MVP
- สร้าง/อ่าน/แก้/ลบ entry: `title` + `body` (ข้อความ) + `entry_date` (วันที่ของบันทึก) + `mood` + `tags`
- ผูก entry กับ pet ตัวใดตัวหนึ่งได้ (optional) หรือเป็นบันทึกทั่วไป (ไม่ผูก pet)
- แนบรูปได้หลายรูป (R2, pattern เดิม)
- กรองตาม pet / ช่วงวันที่ / tag + pagination (cursor)

### 1.2 นอกขอบเขต MVP (Future)
- แชร์ entry ออกเป็นโพสต์ Social (ทำ "convert to post" ภายหลังได้ เพราะ schema ใกล้กัน)
- ค้นหา full-text ในเนื้อหา (MVP ใช้ `LIKE`)
- แนบวิดีโอ/เสียง
- เตือนความจำ/ย้อนความหลัง ("เมื่อ 1 ปีที่แล้ว")
- เข้ารหัสเนื้อหาระดับ field (ปัจจุบันพึ่ง encryption-at-rest ของ D1/R2 + access control ตาม PDPA — ดู NFR §7)

---

## 2. User Stories

| ID | ในฐานะ | ฉันต้องการ | เพื่อ |
|---|---|---|---|
| DIA-1 | เจ้าของ | จดบันทึกเรื่องสัตว์เลี้ยงพร้อมวันที่และอารมณ์ | เก็บความทรงจำ/ติดตามพฤติกรรม |
| DIA-2 | เจ้าของ | ผูกบันทึกกับสัตว์เลี้ยงตัวใดตัวหนึ่ง | แยกไทม์ไลน์ของแต่ละตัว |
| DIA-3 | เจ้าของ | แนบรูปในบันทึก | บันทึกภาพเหตุการณ์ |
| DIA-4 | เจ้าของ | ติด tag และเลือก mood | จัดหมวด/ค้นย้อนหลังได้ |
| DIA-5 | เจ้าของ | ดูรายการบันทึกย้อนหลัง กรองตามสัตว์/วันที่/tag | ทบทวนได้สะดวก |
| DIA-6 | เจ้าของ | แก้ไข/ลบบันทึก | แก้ข้อมูลผิด/ลบที่ไม่ต้องการ |
| DIA-7 | เจ้าของ | มั่นใจว่าไม่มีใครเห็นบันทึกของฉัน | ความเป็นส่วนตัว |

---

## 3. Data Model (D1) — migration `0005_diary.sql`

### 3.1 `diary_entries`
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `id` | TEXT PK | `uid('diary_')` |
| `user_id` | TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE | เจ้าของ (เดียวที่เห็นได้) |
| `pet_id` | TEXT NULL REFERENCES pets(id) ON DELETE SET NULL | ผูกสัตว์ (optional; ลบสัตว์แล้วเก็บบันทึกไว้) |
| `title` | TEXT | หัวข้อ (≤200, optional) |
| `body` | TEXT NOT NULL | เนื้อหา (≤10000) |
| `mood` | TEXT NULL CHECK IN ('happy','normal','sad','worried','sick','excited') | อารมณ์ (nullable) |
| `tags` | TEXT NULL | JSON array ของสตริง เช่น `["อาบน้ำ","ป่วย"]` (MVP เก็บ JSON; future แยกตาราง normalize) |
| `entry_date` | TEXT NOT NULL | วันที่ของบันทึก `YYYY-MM-DD` (แยกจาก created_at — ย้อนหลังได้) |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) | |
| `updated_at` | TEXT NOT NULL DEFAULT (datetime('now')) | |

```sql
CREATE INDEX idx_diary_user      ON diary_entries(user_id, entry_date DESC);
CREATE INDEX idx_diary_user_pet  ON diary_entries(user_id, pet_id);
CREATE INDEX idx_diary_cursor    ON diary_entries(user_id, created_at DESC, id DESC);
```

> หมายเหตุ tags: MVP ใช้ JSON column + กรองด้วย `tags LIKE '%"ค่า"%'` (พอสำหรับ scale ส่วนตัว). ถ้าต้องการ analytics ข้าม user ในอนาคต ค่อยเพิ่มตาราง `diary_tags`/`diary_entry_tags` (future).

### 3.2 `diary_media` (R2 key — pattern จาก vaccines.ts / ad_images)
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `id` | TEXT PK | `uid('dmed_')` |
| `entry_id` | TEXT NOT NULL REFERENCES diary_entries(id) ON DELETE CASCADE | |
| `r2_key` | TEXT NOT NULL | key เช่น `diary/{entryId}/{uid('img_')}` |
| `sort_order` | INTEGER NOT NULL DEFAULT 0 | |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) | |

`CREATE INDEX idx_dmed_entry ON diary_media(entry_id, sort_order);`
กติกา: สูงสุด 10 รูป/entry

> **PDPA/ความเป็นส่วนตัวของ media:** object ใน R2 ต้องไม่เป็น public. endpoint อ่านรูป (`GET /media/:key` เฟสถัดไป) ต้องเช็ค ownership ของ entry ก่อนเสมอ (ไม่มี URL เดาได้)

---

## 4. API Endpoints (7 ตัว) — ทุกตัว `requireAuth` และบังคับ owner-only

### 4.1 `GET /diary` — รายการบันทึกของฉัน (filter + pagination)
- **Query:** `pet_id` (กรองตามสัตว์; `none` = เฉพาะที่ไม่ผูกสัตว์), `tag`, `from`/`to` (`YYYY-MM-DD` ช่วง entry_date), `q` (LIKE ใน title/body), `limit`, `cursor`
- บังคับ `WHERE user_id = userId`
- **Res 200:** `{ items: [{ id, title, body_excerpt, mood, tags, entry_date, pet_id, cover_image_key, media_count, created_at }], next_cursor }`

### 4.2 `GET /diary/:id` — รายละเอียดเต็ม + รูป
- ตรวจ owner (`user_id === userId`) ไม่งั้น 404
- **Res 200:** `{ entry: {...}, media: [{ id, r2_key, sort_order }] }`
- **Res 404:** `{ error: 'not_found' }`

### 4.3 `POST /diary` — สร้างบันทึก
- **Body:** `{ body, title?, pet_id?, mood?, tags?, entry_date? }`
- Validate: `body` required; ถ้าส่ง `pet_id` ต้องเป็นสัตว์ของ user (reuse pattern `ownPet`); `mood` ต้องอยู่ใน enum; `entry_date` default = วันนี้; `tags` ต้องเป็น array of string
- id = `uid('diary_')`, `user_id = userId`
- **Res 201:** `{ entry }`
- **Err:** `body_required`, `invalid_pet`, `invalid_mood`, `invalid_tags`, `invalid_json`

### 4.4 `PATCH /diary/:id` — แก้ไข (owner)
- **Body (partial):** `{ title, body, pet_id, mood, tags, entry_date }`
- Pattern update เหมือน `PATCH /pets/:id` (sets/vals เฉพาะที่ส่ง) + `updated_at=datetime('now')`
- Validate `pet_id`/`mood`/`tags` เหมือน POST
- **Res 200:** `{ entry }` / **404** ถ้าไม่ใช่เจ้าของ / `no_fields`

### 4.5 `POST /diary/:id/media` — อัปโหลดรูป (multipart, owner)
- pattern เดียวกับ `POST /ads/:id/images` / `vaccines scan`: field `image`, ตรวจ owner, ≤ 10 รูป, key = `diary/{id}/{uid('img_')}`, `MEDIA.put`
- **Res 201:** `{ media: { id, r2_key, sort_order } }`
- **Err:** `not_found`, `image_required`, `too_many_images`, `unsupported_media_type`

### 4.6 `DELETE /diary/:id/media/:mediaId` — ลบรูป (owner)
- ตรวจ owner ผ่าน join `diary_entries`, ลบ R2 object + แถว
- **Res 200:** `{ ok: true }` / **404**

### 4.7 `DELETE /diary/:id` — ลบบันทึก (owner)
- ลบ `diary_media` (CASCADE) + R2 objects ที่เกี่ยว + แถว
- **Res 200:** `{ ok: true }` / **404**

> ไม่มี endpoint report — Diary เป็น private ไม่มีเนื้อหาสาธารณะให้รายงาน

---

## 5. Acceptance Criteria

1. สร้าง entry ด้วย `body` อย่างเดียว → 201, `entry_date` = วันนี้, `user_id` = ผู้เรียก
2. สร้าง entry โดยไม่มี `body` → 400 `body_required`
3. ส่ง `pet_id` ที่เป็นสัตว์ของคนอื่น (หรือไม่มีจริง) → 400 `invalid_pet`
4. ส่ง `mood` นอก enum → 400 `invalid_mood`; ส่ง `tags` ที่ไม่ใช่ array → 400 `invalid_tags`
5. `GET /diary` คืนเฉพาะ entry ของผู้เรียก — user A ต้องไม่เห็น entry ของ user B **ไม่ว่ากรณีใด**
6. `GET /diary?pet_id=<id>` คืนเฉพาะ entry ที่ผูกกับสัตว์นั้น; `pet_id=none` คืนเฉพาะที่ไม่ผูกสัตว์
7. `GET /diary?from=2026-01-01&to=2026-01-31` คืนเฉพาะ entry ที่ `entry_date` อยู่ในช่วง
8. `GET /diary/:id` ของ entry คนอื่น → 404 (ไม่รั่วว่ามีอยู่)
9. อัปโหลดรูปที่ 11 ใน entry → 400 `too_many_images`
10. ลบ entry → รูปใน R2 + แถว `diary_media` หายทั้งหมด (ไม่มี orphan)
11. ลบสัตว์ (pets) ที่มี entry ผูกอยู่ → entry ยังอยู่แต่ `pet_id` กลายเป็น NULL (ON DELETE SET NULL)
12. pagination: มี entry มากกว่า `limit` → ได้ `next_cursor`; ตามด้วย cursor ได้ชุดถัดไปไม่ซ้ำ

---

## 6. NFR / PDPA เฉพาะฟีเจอร์
- เนื้อหาไดอารี่เป็น **ข้อมูลส่วนบุคคลที่ผู้ใช้คาดหวังความเป็นส่วนตัวสูงสุด** — ต้องไม่ปรากฏใน log, ไม่ส่งออก analytics, ไม่ให้ทีมงานเข้าถึงเว้นแต่มีเหตุตามกฎหมาย (ประสาน Legal สำหรับ DPIA เดียวกับที่โปรเจกต์ต้องทำก่อน go-live)
- Media ใน R2 ต้อง private + เข้าถึงผ่าน access-control endpoint เท่านั้น
- ลบบัญชี user → CASCADE ลบ entry + ต้องมี job ตามลบ R2 objects (ประสาน `lead-dev` เรื่อง orphan cleanup)
