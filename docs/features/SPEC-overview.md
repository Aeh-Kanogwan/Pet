# SPEC Overview — ฟีเจอร์ใหม่ 3 ตัว (Ads / Diary / Social)

**Project:** Pet Health Passport & Emergency Hub
**Doc:** RQM ภาพรวม (data model รวม + ลำดับ migration + dependency)
**Author:** System Analyst
**Date:** 2026-08-17
**Related:** [SPEC-ads.md](./SPEC-ads.md) · [SPEC-diary.md](./SPEC-diary.md) · [SPEC-social.md](./SPEC-social.md)
**อ้างอิงของเดิม:** `backend/migrations/0001_init.sql`, `backend/migrations/0002_master_data.sql`, `backend/src/routes/pets.ts`, `backend/src/routes/vaccines.ts`, `docs/SRS.md`, `docs/Architecture.md`

---

## 1. เป้าหมายและขอบเขตรวม

ต่อยอดจาก MVP เดิม (Auth/Profile, Vaccine, SOS, Clinic) โดยเพิ่ม 3 ฟีเจอร์ที่ทำให้แอปเป็น "Super App" ของเจ้าของสัตว์เลี้ยง:

1. **Pet Product Ads/Marketplace** — ประกาศขายสินค้าสัตว์เลี้ยง
2. **Owner Diary** — ไดอารี่ส่วนตัว (private เท่านั้น)
3. **Social Feed** — โพสต์/ไลก์/แชร์/คอมเมนต์ + สตอรี่ 24 ชม.

ทั้ง 3 ฟีเจอร์ยึดสถาปัตยกรรม Cloudflare เดิม (Workers + D1 + R2 + Queues + Cron) และธรรมเนียมโค้ดเดิมทุกข้อ (ดู §5)

---

## 2. ธรรมเนียมโค้ด/สัญญา API ที่ทุกฟีเจอร์ต้องยึด (สรุปจากของจริง)

| ประเด็น | ข้อกำหนด (อ้างจากโค้ดเดิม) |
|---|---|
| Auth | JWT Bearer ผ่าน `requireAuth` (`lib/auth.ts`), อ่าน `c.get('userId')` |
| สร้าง id | `uid('prefix_')` จาก `lib/crypto.ts` (คืน `prefix + crypto.randomUUID()`) |
| อ่าน body JSON | `const [b, err] = await readJson(c); if (err) return err;` (`lib/validate.ts`) |
| Response | `return c.json({...}, status)` — สร้าง 201, สำเร็จ 200 |
| Error shape | `c.json({ error: 'snake_case_code' }, 4xx)` เช่น `not_found`, `invalid_json`, `unauthorized` |
| Timestamp | เก็บเป็น `TEXT` ISO8601, default `datetime('now')` |
| Boolean | คอลัมน์ `INTEGER` 0/1 (ไม่มี BOOLEAN ใน SQLite) |
| Ownership check | pattern `ownPet()` — SELECT `user_id` แล้วเทียบกับ `c.get('userId')` |
| R2 upload | รับ `multipart/form-data` field `image`, `file instanceof File`, key = `folder/{ownerId}/{uid('img_')}`, `c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType: file.type } })`, เก็บ **key** ลง DB (ไม่เก็บ URL เต็ม) |
| Mount route | เพิ่มใน `src/index.ts` ด้วย `app.route('/prefix', routes)` |
| FK | `PRAGMA foreign_keys = ON;` + `ON DELETE CASCADE`/`SET NULL` |

### 2.1 มาตรฐาน Pagination (ของใหม่ — ยังไม่มีในโค้ดเดิม)
โค้ดเดิมยังไม่มี pagination ทุกฟีเจอร์ใหม่ที่เป็น list ให้ใช้ **cursor-based** แบบเดียวกัน เพื่อรองรับ feed ที่โตเร็วและกันปัญหา offset ช้า:

- Query params: `?limit=20&cursor=<opaque>` (limit default 20, max 50)
- Cursor = base64url ของ `"{created_at}|{id}"` (encode ด้วย `b64url` แบบเดียวกับใน `lib/crypto.ts` — แนะนำ export helper `encodeCursor/decodeCursor` ไว้ใน `lib/validate.ts` ตอน implement)
- Response: `{ items: [...], next_cursor: string | null }` — `next_cursor = null` เมื่อหมด
- SQL pattern: `WHERE (created_at, id) < (?, ?) ORDER BY created_at DESC, id DESC LIMIT ?+1` (อ่าน limit+1 แถวเพื่อรู้ว่ามีหน้าถัดไป)

### 2.2 มาตรฐาน Media (R2) — ต่อยอดจาก vaccines.ts
- โฟลเดอร์ key: `ads/{listingId}/...`, `diary/{entryId}/...`, `posts/{postId}/...`, `stories/{storyId}/...`
- เก็บเฉพาะ **object key** ในตาราง `*_media` / คอลัมน์ media
- Endpoint อ่านรูปให้ client: เฟสถัดไปทำ `GET /media/:key` (signed URL หรือ proxy ผ่าน Worker) — **นอกขอบเขต spec นี้** แต่ทุก field ที่เก็บ key รองรับได้ทันที
- จำกัดขนาด/ชนิดไฟล์ (ต้อง validate ตอน implement): รูป `image/jpeg|png|webp` ≤ 5MB; วิดีโอสตอรี่ (future) `video/mp4` ≤ 30MB

### 2.3 มาตรฐาน Visibility
ค่า enum มาตรฐานที่ใช้ร่วม: `public` | `friends` | `private`
- **Diary** = `private` เท่านั้น (ไม่มีคอลัมน์ visibility — บังคับด้วย logic เจ้าของเท่านั้น)
- **Ads** = ต้อง `active` + ผ่าน moderation ถึงจะ public; เจ้าของเห็นของตัวเองทุกสถานะ
- **Social** = ใช้ครบ 3 ระดับ (`friends` อิงตาราง `friendships` ที่ `status='accepted'`)

### 2.4 Hook สำหรับ Content Moderation / Report (Legal กำหนดรายละเอียดภายหลัง)
เตรียมโครงกลางไว้ให้ทีม Legal เสียบ policy ทีหลัง โดย **ไม่ผูก business rule ตายตัวในเฟสนี้**:
- ตารางกลาง **`content_reports`** (สร้างใน migration 0004 — ใช้ร่วมทุกฟีเจอร์) แบบ polymorphic: `target_type` + `target_id`
- ทุกเนื้อหา user-generated ที่ public ได้ (ad_listings, posts, post_comments, stories) มีคอลัมน์ **`moderation_status`** enum `visible | pending | hidden | removed` default `visible` (สามารถเปลี่ยน default เป็น `pending` ได้ภายหลังถ้า Legal ต้องการ pre-moderation)
- Endpoint report ต่อฟีเจอร์: `POST /ads/:id/report`, `POST /posts/:id/report` (comments/stories ใช้ endpoint กลาง `POST /reports` เป็น future) — เพียงเขียนแถวลง `content_reports` ไม่ตัดสินผลอัตโนมัติ
- Admin review / auto-takedown = **future** (Legal + `lead-dev`)

---

## 3. Data Model รวม (ตาราง D1 ใหม่ทั้งหมด)

**รวม 14 ตารางใหม่** กระจายใน 3 migration (+1 seed ไม่บังคับ) ทุกตาราง FK ผูกกับ `users(id)` / `pets(id)` เดิมด้วย `ON DELETE CASCADE` (media/child) หรือ `SET NULL` (pet ที่ลบแล้วแต่ยังอยากเก็บโพสต์)

| # | ตาราง | Migration | ผูกกับเดิม | บทบาท |
|---|---|---|---|---|
| 1 | `ad_categories` | 0004 | — (master) | หมวดหมู่สินค้า |
| 2 | `ad_listings` | 0004 | `users` (seller) | ประกาศขาย |
| 3 | `ad_images` | 0004 | `ad_listings` | รูปสินค้า (R2 key) |
| 4 | `content_reports` | 0004 | `users` (reporter) | **ตารางกลาง** report ทุกฟีเจอร์ (polymorphic) |
| 5 | `diary_entries` | 0005 | `users`, `pets?` | บันทึกไดอารี่ (private) |
| 6 | `diary_media` | 0005 | `diary_entries` | รูปไดอารี่ (R2 key) |
| 7 | `posts` | 0006 | `users`, `pets?`, self (repost) | โพสต์ social |
| 8 | `post_media` | 0006 | `posts` | รูป/วิดีโอโพสต์ (R2 key) |
| 9 | `post_likes` | 0006 | `posts`, `users` | กดไลก์ (unique คู่) |
| 10 | `post_comments` | 0006 | `posts`, `users`, self (reply) | คอมเมนต์ |
| 11 | `post_shares` | 0006 | `posts`, `users` | เหตุการณ์แชร์ |
| 12 | `stories` | 0006 | `users`, `pets?` | สตอรี่หมดอายุ 24 ชม. |
| 13 | `story_views` | 0006 | `stories`, `users` | ผู้ชมสตอรี่ (unique คู่) |
| 14 | `friendships` | 0006 | `users` × 2 | เพื่อน (สำหรับ visibility=friends + feed) |

### 3.1 ER สรุป (ความสัมพันธ์หลัก)
```
users 1─* ad_listings 1─* ad_images
users 1─* diary_entries 1─* diary_media
pets  0─* diary_entries        (pet_id nullable, ON DELETE SET NULL)
users 1─* posts 1─* post_media
posts 1─* post_likes *─1 users
posts 1─* post_comments *─1 users   (parent_comment_id self-ref, nullable)
posts 1─* post_shares  *─1 users
posts 0─1 posts                      (repost_of self-ref, nullable)
users 1─* stories 1─* story_views *─1 users
users *─* users  via friendships
users 1─* content_reports            (target_type/target_id polymorphic → ทุกตารางเนื้อหา)
```

---

## 4. ลำดับ Migration ใหม่ที่ควรเพิ่ม

รันต่อจาก 0003 ตามลำดับ (ต้องเรียงเพราะ `content_reports` ใน 0004 ถูกอ้างเชิง logic โดย 0005/0006 และ FK ทั้งหมดพึ่ง 0001):

| ไฟล์ | เนื้อหา | ต้องรันหลัง |
|---|---|---|
| `0004_ads.sql` | `ad_categories`, `ad_listings`, `ad_images`, `content_reports` (+index) | 0001 |
| `0005_diary.sql` | `diary_entries`, `diary_media` (+index) | 0001 |
| `0006_social.sql` | `posts`, `post_media`, `post_likes`, `post_comments`, `post_shares`, `stories`, `story_views`, `friendships` (+index) | 0001 |
| `0007_ads_seed.sql` *(ไม่บังคับ)* | seed `ad_categories` เริ่มต้น (อาหาร/ของเล่น/อุปกรณ์/กรง/ผ้าปู/ยา&อาหารเสริม/บริการ/อื่นๆ) | 0004 |

> หมายเหตุ: `content_reports` วางไว้ใน 0004 เพราะเป็นตารางกลาง — ถ้าจะทำ Ads ก่อนเป็นเฟสแรกก็ได้ตารางกลางมาพร้อม ทำให้ Diary/Social ที่ตามมาเสียบ report ได้ทันทีโดยไม่ต้องแก้ migration เก่า

---

## 5. Dependency ระหว่างฟีเจอร์ + ลำดับส่งมอบที่แนะนำ

```
0001/0002/0003 (มีอยู่แล้ว: users, pets, master)
        │
        ├── Ads (0004)      ← ไม่พึ่งฟีเจอร์ใหม่อื่น (ทำได้ก่อน) + ให้ content_reports กลาง
        │
        ├── Diary (0005)    ← พึ่ง users/pets เดิมเท่านั้น (independent, ทำขนานกับ Ads ได้)
        │
        └── Social (0006)   ← พึ่ง users/pets + ใช้ content_reports จาก 0004
                              friendships ต้องมาก่อน feed visibility=friends
```

**ลำดับที่แนะนำให้ `lead-dev` ทำ:**
1. **Ads (0004)** — ได้ `content_reports` กลางมาก่อน, ความเสี่ยงต่ำ, ตรวจ pattern R2 upload หลายรูป + pagination ได้ครบ (เป็น reference ให้ 2 ฟีเจอร์หลัง)
2. **Diary (0005)** — เล็กสุด, private อย่างเดียว, ไม่มี social graph (ทำขนานได้)
3. **Social (0006)** — ใหญ่/ซับซ้อนสุด (social graph, counters, cron ลบสตอรี่หมดอายุ), ทำท้ายสุด

**Cross-cutting ที่ต้องเพิ่มระดับระบบ (ทำครั้งเดียว ใช้ร่วม):**
- `lib/validate.ts`: เพิ่ม `encodeCursor/decodeCursor`, `VISIBILITY = ['public','friends','private']`, `MODERATION_STATUS`
- `lib/pagination.ts` (ใหม่ — ไม่บังคับ): helper query cursor แบบ reuse
- `src/index.ts`: เพิ่ม `app.route()` 3–4 ตัว (`/ads`, `/diary`, `/`(posts/feed/stories/friends) หรือ `/social`)
- **Cron ใหม่**: ลบ/ปิดสตอรี่หมดอายุ (Social) + ปิดประกาศ `expired` (Ads) — เพิ่ม cron expression ใน `scheduled()` ของ `index.ts` (ดูรายละเอียดในแต่ละ spec)

---

## 6. สรุปจำนวนต่อฟีเจอร์

| ฟีเจอร์ | ตาราง D1 ใหม่ | API endpoints ใหม่ | ไฟล์ route ใหม่ | Cron ใหม่ |
|---|---|---|---|---|
| Ads/Marketplace | 4 (รวม `content_reports` กลาง) | 9 | `routes/ads.ts` | 1 (ปิดประกาศหมดอายุ) |
| Owner Diary | 2 | 7 | `routes/diary.ts` | 0 |
| Social Feed | 8 | 21 | `routes/social.ts` (หรือแยก posts/stories/friends) | 1 (ลบสตอรี่หมดอายุ) |
| **รวม** | **14** | **37** | 3 | 2 |

รายละเอียดเต็ม (user stories, schema คอลัมน์, request/response, acceptance criteria, MVP vs future) อยู่ในไฟล์ SPEC ของแต่ละฟีเจอร์
