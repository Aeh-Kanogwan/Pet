# SPEC — Social Feed (โพสต์ / ไลก์ / แชร์ / คอมเมนต์ / สตอรี่)

**Feature ID:** F-SOCIAL
**Author:** System Analyst · **Date:** 2026-08-17
**Related:** [SPEC-overview.md](./SPEC-overview.md)
**Migration:** `0006_social.sql`
**Route file (เฟสถัดไป):** `backend/src/routes/social.ts` (แนะนำแยกไฟล์ย่อย posts/stories/friends แล้ว mount รวม) — mount ที่ `app.route('/', socialRoutes)` (เพราะ path หลากหลาย: `/feed`, `/posts/*`, `/stories/*`, `/friends/*`) หรือ `app.route('/social', ...)` ถ้าต้องการ prefix เดียว

---

## 1. ภาพรวมและขอบเขต

โซเชียลฟีดสไตล์ Facebook สำหรับคนรักสัตว์ — โพสต์เรื่องราว/รูป, กดไลก์, คอมเมนต์, แชร์ (repost), และ "สตอรี่" ที่หมดอายุใน 24 ชม. มีระบบเพื่อน (friendships) เพื่อรองรับ visibility ระดับ `friends` และจัดไทม์ไลน์

### 1.1 ในขอบเขต MVP
- โพสต์: ข้อความ + media หลายไฟล์ (R2), ผูก pet ได้ (optional), visibility `public|friends|private`
- ไลก์/ยกเลิกไลก์ (unique ต่อ user), นับ `like_count`
- คอมเมนต์ (รวมใน MVP): ข้อความ, ตอบกลับ 1 ระดับ (`parent_comment_id`)
- แชร์/repost: สร้างโพสต์ใหม่ที่อ้าง `repost_of` + บันทึกเหตุการณ์ใน `post_shares`
- สตอรี่: media + caption, `expires_at = +24h`, นับผู้ชม (`story_views`)
- ระบบเพื่อน: ส่งคำขอ/ตอบรับ/ยกเลิก, ใช้กำหนดสิทธิ์เห็น `friends`
- Feed timeline: รวมโพสต์ที่ผู้เรียกมีสิทธิ์เห็น เรียงล่าสุด + pagination (cursor)
- report โพสต์ (เขียนลง `content_reports` กลาง)

### 1.2 นอกขอบเขต MVP (Future)
- อัลกอริทึมจัดอันดับ feed (ranking/EdgeRank) — MVP เรียงเวลาล้วน (reverse-chronological)
- คอมเมนต์ซ้อนหลายระดับ, ไลก์คอมเมนต์ (มี `like_count` เตรียมไว้แต่ยังไม่มี endpoint)
- Follow แบบทางเดียว (page/celebrity) — MVP ใช้ friendship สองทางเท่านั้น
- แท็กเพื่อน/สัตว์ในโพสต์, mention, hashtag feed
- Reaction หลายแบบ (love/haha…) — MVP มี like อย่างเดียว
- แจ้งเตือน real-time เมื่อมีไลก์/คอมเมนต์ (ต่อยอดกับ `push.ts`/`device_tokens` เดิม — future)
- Story reply/reaction, story highlights (เก็บถาวร)
- วิดีโอในโพสต์ (MVP รูปเท่านั้น; story รองรับวิดีโอสั้นได้ถ้าไฟล์ผ่านเกณฑ์)
- Auto content moderation / takedown (Legal + future)

---

## 2. User Stories

| ID | ในฐานะ | ฉันต้องการ | เพื่อ |
|---|---|---|---|
| SOC-1 | ผู้ใช้ | โพสต์เรื่องราว+รูปสัตว์เลี้ยง และเลือกว่าใครเห็นได้ | แบ่งปันตามระดับความเป็นส่วนตัว |
| SOC-2 | ผู้ใช้ | กดไลก์/ยกเลิกไลก์โพสต์ | แสดงความรู้สึก |
| SOC-3 | ผู้ใช้ | คอมเมนต์และตอบกลับคอมเมนต์ | พูดคุยใต้โพสต์ |
| SOC-4 | ผู้ใช้ | แชร์โพสต์ของคนอื่น (repost) | กระจายเรื่องราว |
| SOC-5 | ผู้ใช้ | ลงสตอรี่ที่หายไปใน 24 ชม. | แชร์ช่วงเวลาสั้น ๆ |
| SOC-6 | ผู้ใช้ | เห็นใครดูสตอรี่ของฉันบ้าง | รู้ผู้ชม |
| SOC-7 | ผู้ใช้ | ส่ง/ตอบรับคำขอเป็นเพื่อน | สร้างเครือข่าย + ปลดล็อกโพสต์ระดับ friends |
| SOC-8 | ผู้ใช้ | ดู feed รวมโพสต์ที่ฉันมีสิทธิ์เห็น เรียงล่าสุด | ติดตามความเคลื่อนไหว |
| SOC-9 | ผู้ใช้ | รายงานโพสต์ไม่เหมาะสม | ให้ทีมงาน (Legal) ตรวจสอบ |
| SOC-10 | ระบบ | ซ่อน/ลบสตอรี่ที่หมดอายุอัตโนมัติ | feed สตอรี่สดเสมอ |

---

## 3. Data Model (D1) — migration `0006_social.sql`

### 3.1 `posts`
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `id` | TEXT PK | `uid('post_')` |
| `author_user_id` | TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE | |
| `pet_id` | TEXT NULL REFERENCES pets(id) ON DELETE SET NULL | โพสต์ในนามสัตว์ (optional) |
| `body` | TEXT | ข้อความ (≤5000; อาจว่างได้ถ้ามี media หรือเป็น repost) |
| `visibility` | TEXT NOT NULL DEFAULT 'public' CHECK IN ('public','friends','private') | |
| `repost_of` | TEXT NULL REFERENCES posts(id) ON DELETE SET NULL | โพสต์ต้นทางที่แชร์ |
| `like_count` | INTEGER NOT NULL DEFAULT 0 | denormalized |
| `comment_count` | INTEGER NOT NULL DEFAULT 0 | denormalized |
| `share_count` | INTEGER NOT NULL DEFAULT 0 | denormalized |
| `moderation_status` | TEXT NOT NULL DEFAULT 'visible' CHECK IN ('visible','pending','hidden','removed') | hook Legal |
| `report_count` | INTEGER NOT NULL DEFAULT 0 | |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) | |
| `updated_at` | TEXT NOT NULL DEFAULT (datetime('now')) | |

```sql
CREATE INDEX idx_posts_author  ON posts(author_user_id, created_at DESC);
CREATE INDEX idx_posts_feed    ON posts(visibility, moderation_status, created_at DESC, id DESC);
CREATE INDEX idx_posts_repost  ON posts(repost_of) WHERE repost_of IS NOT NULL;
```

### 3.2 `post_media`
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `id` | TEXT PK | `uid('pmed_')` |
| `post_id` | TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE | |
| `r2_key` | TEXT NOT NULL | `posts/{postId}/{uid('img_')}` |
| `media_type` | TEXT NOT NULL DEFAULT 'image' CHECK IN ('image','video') | MVP รับ image; video = future |
| `sort_order` | INTEGER NOT NULL DEFAULT 0 | |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) | |

`CREATE INDEX idx_pmed_post ON post_media(post_id, sort_order);` — สูงสุด 10 ไฟล์/โพสต์

### 3.3 `post_likes`
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `id` | TEXT PK | `uid('like_')` |
| `post_id` | TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE | |
| `user_id` | TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE | |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) | |

`CREATE UNIQUE INDEX uq_like ON post_likes(post_id, user_id);` (1 คน 1 ไลก์)
`CREATE INDEX idx_like_post ON post_likes(post_id);`

### 3.4 `post_comments`
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `id` | TEXT PK | `uid('cmt_')` |
| `post_id` | TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE | |
| `author_user_id` | TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE | |
| `parent_comment_id` | TEXT NULL REFERENCES post_comments(id) ON DELETE CASCADE | ตอบกลับ (1 ระดับใน MVP) |
| `body` | TEXT NOT NULL | (≤2000) |
| `like_count` | INTEGER NOT NULL DEFAULT 0 | เตรียมไว้ (ยังไม่มี endpoint ไลก์คอมเมนต์) |
| `moderation_status` | TEXT NOT NULL DEFAULT 'visible' CHECK IN ('visible','pending','hidden','removed') | |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) | |

`CREATE INDEX idx_cmt_post ON post_comments(post_id, created_at);`

### 3.5 `post_shares` (เหตุการณ์แชร์ — แยกจาก repost post เพื่อ analytics/นับไม่ซ้ำ)
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `id` | TEXT PK | `uid('share_')` |
| `post_id` | TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE | โพสต์ต้นทางที่ถูกแชร์ |
| `user_id` | TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE | คนแชร์ |
| `repost_id` | TEXT NULL REFERENCES posts(id) ON DELETE SET NULL | โพสต์ใหม่ที่เกิดจากการแชร์ (ถ้ามี) |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) | |

`CREATE INDEX idx_share_post ON post_shares(post_id);`

### 3.6 `stories`
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `id` | TEXT PK | `uid('story_')` |
| `author_user_id` | TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE | |
| `pet_id` | TEXT NULL REFERENCES pets(id) ON DELETE SET NULL | |
| `r2_key` | TEXT NOT NULL | media หลักของสตอรี่ `stories/{storyId}/{uid('img_')}` |
| `media_type` | TEXT NOT NULL DEFAULT 'image' CHECK IN ('image','video') | |
| `caption` | TEXT | ข้อความประกอบ (≤500) |
| `visibility` | TEXT NOT NULL DEFAULT 'friends' CHECK IN ('public','friends','private') | default friends (สไตล์ story) |
| `view_count` | INTEGER NOT NULL DEFAULT 0 | denormalized |
| `moderation_status` | TEXT NOT NULL DEFAULT 'visible' CHECK IN ('visible','pending','hidden','removed') | |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) | |
| `expires_at` | TEXT NOT NULL | = `datetime('now','+24 hour')` ตอน insert |

```sql
CREATE INDEX idx_stories_active ON stories(author_user_id, expires_at);
CREATE INDEX idx_stories_expiry ON stories(expires_at);
```

### 3.7 `story_views`
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `id` | TEXT PK | `uid('sview_')` |
| `story_id` | TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE | |
| `viewer_user_id` | TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE | |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) | |

`CREATE UNIQUE INDEX uq_sview ON story_views(story_id, viewer_user_id);` (นับผู้ชมไม่ซ้ำ)

### 3.8 `friendships` (social graph สองทาง)
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `id` | TEXT PK | `uid('frnd_')` |
| `requester_id` | TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE | คนส่งคำขอ |
| `addressee_id` | TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE | คนรับคำขอ |
| `status` | TEXT NOT NULL DEFAULT 'pending' CHECK IN ('pending','accepted','blocked') | |
| `created_at` | TEXT NOT NULL DEFAULT (datetime('now')) | |
| `updated_at` | TEXT NOT NULL DEFAULT (datetime('now')) | |

```sql
CREATE UNIQUE INDEX uq_friendship ON friendships(requester_id, addressee_id);
CREATE INDEX idx_friend_addressee ON friendships(addressee_id, status);
CREATE INDEX idx_friend_requester ON friendships(requester_id, status);
```
> การเช็ค "เป็นเพื่อนกันไหม" = มีแถว `status='accepted'` ที่ (requester,addressee) เป็นคู่ใดคู่หนึ่งของสองคน (ตรวจสองทิศ). แนะนำ helper `areFriends(db, a, b)` ใน `lib/`.

---

## 4. Visibility & สิทธิ์การเห็น (กติกากลางของฟีเจอร์)

โพสต์/สตอรี่ `X` ผู้เรียก `U` เห็นได้เมื่อ (และ `moderation_status='visible'`):
- `visibility='public'` → ทุกคนเห็น
- `visibility='friends'` → `U` เป็นเจ้าของ **หรือ** `areFriends(owner, U)`
- `visibility='private'` → เฉพาะเจ้าของ
- เจ้าของเห็นของตัวเองทุกกรณี (รวม `hidden` แต่ `removed` = ซ่อนจากทุกคนรวมเจ้าของ ตาม Legal)

Feed timeline (`GET /feed`) รวมเฉพาะโพสต์ที่ผ่านกติกาข้างบน: โพสต์ `public` ทั้งหมด + โพสต์ `friends` ของเพื่อน + โพสต์ทุก visibility ของตัวเอง

---

## 5. API Endpoints (21 ตัว)

ทุกตัว `requireAuth` (feed/detail อาจเปิด public read ได้ในอนาคต; MVP บังคับ login เพื่อคำนวณสิทธิ์ friends)

### Posts (13)
| # | Method / Path | หน้าที่ | Body / Query | Res |
|---|---|---|---|---|
| 1 | `GET /feed` | timeline รวมที่มีสิทธิ์เห็น | `?limit&cursor` | `{ items:[postCard], next_cursor }` |
| 2 | `GET /posts/:id` | รายละเอียดโพสต์ + media + (ถ้า repost) โพสต์ต้นทาง | — | `{ post, media, origin?, liked_by_me }` / 404 |
| 3 | `POST /posts` | สร้างโพสต์ | `{ body?, pet_id?, visibility? }` (ต้องมี body หรือค่อยอัปโหลด media) | `{ post }` 201 |
| 4 | `PATCH /posts/:id` | แก้ไข (เจ้าของ) | `{ body?, visibility?, pet_id? }` | `{ post }` / 404 |
| 5 | `DELETE /posts/:id` | ลบ (เจ้าของ) + media R2 | — | `{ ok:true }` / 404 |
| 6 | `POST /posts/:id/media` | อัปโหลดรูป (multipart, เจ้าของ) | field `image` | `{ media }` 201 |
| 7 | `POST /posts/:id/like` | กดไลก์ | — | `{ ok:true, like_count }` |
| 8 | `DELETE /posts/:id/like` | ยกเลิกไลก์ | — | `{ ok:true, like_count }` |
| 9 | `POST /posts/:id/share` | แชร์/repost | `{ body?, visibility? }` | `{ post: <repost>, share_count }` 201 |
| 10 | `GET /posts/:id/comments` | คอมเมนต์ (+pagination) | `?limit&cursor` | `{ items:[comment], next_cursor }` |
| 11 | `POST /posts/:id/comments` | เพิ่มคอมเมนต์/ตอบกลับ | `{ body, parent_comment_id? }` | `{ comment, comment_count }` 201 |
| 12 | `DELETE /comments/:id` | ลบคอมเมนต์ (เจ้าของคอมเมนต์ หรือเจ้าของโพสต์) | — | `{ ok:true }` / 404 |
| 13 | `POST /posts/:id/report` | รายงานโพสต์ | `{ reason, detail? }` | `{ ok:true }` 201 |

**postCard fields:** `{ id, author:{id,display_name}, pet_id, body, media:[{r2_key,media_type}], like_count, comment_count, share_count, liked_by_me, repost_of, visibility, created_at }`

### Stories (4)
| # | Method / Path | หน้าที่ | Body / Query | Res |
|---|---|---|---|---|
| 14 | `GET /stories` | สตอรี่ที่ยังไม่หมดอายุและมีสิทธิ์เห็น (group ตามผู้โพสต์) | — | `{ trays:[{ author, stories:[{id,r2_key,caption,created_at,viewed_by_me}] }] }` |
| 15 | `POST /stories` | ลงสตอรี่ (multipart: field `image` + fields `caption?`,`pet_id?`,`visibility?`) | multipart | `{ story }` 201 (`expires_at=+24h`) |
| 16 | `DELETE /stories/:id` | ลบสตอรี่ (เจ้าของ) + R2 | — | `{ ok:true }` / 404 |
| 17 | `POST /stories/:id/view` | บันทึกการรับชม (idempotent ด้วย unique) | — | `{ ok:true }` (ต้องมีสิทธิ์เห็นสตอรี่นั้น) |

> `POST /stories` รวมการอัปโหลด media + สร้างแถวในคำขอเดียว (สตอรี่ = 1 media) ต่างจากโพสต์ที่แยก create → upload

### Friends (4)
| # | Method / Path | หน้าที่ | Res |
|---|---|---|---|
| 18 | `GET /friends` | รายชื่อเพื่อน (`accepted`) + คำขอค้าง (`?status=pending`) | `{ items:[{ user, status, direction }] }` |
| 19 | `POST /friends/:userId/request` | ส่งคำขอเป็นเพื่อน (insert `pending`; ถ้าอีกฝ่ายเคยส่งมา → auto `accepted`) | `{ friendship }` 201 |
| 20 | `PATCH /friends/:userId` | ตอบรับ/ปฏิเสธ/บล็อก `{ action: 'accept'|'decline'|'block' }` | `{ friendship }` |
| 21 | `DELETE /friends/:userId` | ยกเลิกเพื่อน/ถอนคำขอ | `{ ok:true }` |

**Error codes ที่ใช้ร่วม:** `not_found`, `invalid_json`, `body_required`, `invalid_visibility`, `invalid_pet`, `already_liked`(หรือ idempotent), `cannot_report_own`, `already_reported`, `image_required`, `too_many_media`, `unsupported_media_type`, `story_expired`, `forbidden`, `cannot_friend_self`

---

## 6. Counters & ความสอดคล้องข้อมูล
- `like_count`/`comment_count`/`share_count`/`view_count`/`report_count` เป็น denormalized — อัปเดตในทรานแซกชันเดียวกับ insert/delete แถวจริง (ใช้ `c.env.DB.batch([...])` เหมือน vaccines.ts)
- ไลก์/วิว ใช้ unique index กัน race → INSERT ... ON CONFLICT DO NOTHING แล้วค่อย recompute count จาก `SELECT COUNT(*)` (แม่นยำกว่าการ ++ ตรง ๆ เมื่อ concurrent) หรือ `+1` เมื่อ `changes()>0`

## 7. Cron / Background (เพิ่มใน `index.ts` → `scheduled()`)
- **สตอรี่หมดอายุ** (ทุกชั่วโมง เช่น `"0 * * * *"`):
  - MVP: `GET /stories` กรอง `expires_at > now` อยู่แล้ว → cron ทำหน้าที่ **cleanup** ลบแถว + R2 object ของสตอรี่ที่ `expires_at <= now` (กัน storage โต) และลบ `story_views` (CASCADE)
  - งานเบา ทำใน cron ตรง ๆ; ถ้าปริมาณมากค่อยย้ายเข้า Queue (ตาม Architecture §Queues)

---

## 8. Acceptance Criteria

1. สร้างโพสต์ `visibility='friends'` โดย user A → user B (ไม่ใช่เพื่อน) เรียก `GET /posts/:id` ได้ 404; หลัง B เป็นเพื่อน A แล้ว เรียกได้ 200
2. โพสต์ `public` ปรากฏใน `GET /feed` ของทุกคน; `private` ปรากฏเฉพาะ feed เจ้าของ
3. กดไลก์ซ้ำโพสต์เดิม → `like_count` ไม่เพิ่มเกิน 1 (unique) และ response คงที่ (idempotent); ยกเลิกไลก์แล้ว count ลดถูกต้อง
4. `liked_by_me=true` เมื่อผู้เรียกเคยไลก์โพสต์นั้น
5. เพิ่มคอมเมนต์ → `comment_count` เพิ่ม 1; ตอบกลับด้วย `parent_comment_id` ที่ถูกต้อง → ผูกกับคอมเมนต์แม่; ลบคอมเมนต์แม่ → คอมเมนต์ลูก CASCADE หาย
6. ลบคอมเมนต์ได้ทั้งเจ้าของคอมเมนต์และเจ้าของโพสต์; คนอื่นลบ → 404/forbidden
7. แชร์โพสต์ → เกิดโพสต์ใหม่ `repost_of=ต้นทาง`, `post_shares` มีแถว, `share_count` ต้นทางเพิ่ม 1; `GET /posts/:repostId` คืน `origin` = โพสต์ต้นทาง
8. `POST /stories` → `expires_at` ≈ now+24h; `GET /stories` แสดงสตอรี่นั้น; หลังเลย 24 ชม. (หรือหลัง cron) ไม่แสดงและถูกลบพร้อม R2
9. `POST /stories/:id/view` สองครั้งจาก user เดิม → `story_views` มีแถวเดียว, `view_count` = 1; ดูสตอรี่ที่ไม่มีสิทธิ์เห็น → 404/forbidden
10. `POST /friends/:B/request` โดย A → เกิด `pending`; ถ้าก่อนหน้านี้ B เคย request A อยู่แล้ว → กลายเป็น `accepted` ทันที (mutual)
11. ส่งคำขอเป็นเพื่อนตัวเอง → 400 `cannot_friend_self`; ส่งซ้ำ → ไม่เกิดแถวซ้ำ (unique)
12. report โพสต์คนอื่น → 201 + แถวใน `content_reports` (`target_type='post'`); report ตัวเอง → `cannot_report_own`; ซ้ำ → `already_reported`
13. `moderation_status='removed'` → หายจาก feed/detail ของทุกคนรวมเจ้าของ (hook Legal ใช้ได้)
14. feed/comments pagination: มากกว่า `limit` → มี `next_cursor`, ตามต่อได้ไม่ซ้ำ/ไม่ข้าม, เรียง `created_at DESC`
15. ลบโพสต์ → media R2 + `post_media`/`post_likes`/`post_comments`/`post_shares` หายหมด (CASCADE + cleanup R2)
