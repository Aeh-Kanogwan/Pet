# Pet Health Backend (Cloudflare Workers)

API + SOS matchmaking + vaccine reminders — Hono + D1 + R2 + Queues

## Setup (Local)

```bash
npm install
npm run db:migrate:local     # apply migrations -> local D1
npm run db:seed:local        # demo data (คลินิก + ผู้บริจาค)
npm run dev                  # http://127.0.0.1:8787
npm run typecheck            # tsc --noEmit
```

`.dev.vars` เก็บ secret สำหรับ local (มี `JWT_SECRET` แล้ว) — ไม่ commit

## Deploy (Cloudflare)

```bash
# 1) สร้าง resources ครั้งแรก
wrangler d1 create pet_health_db          # นำ database_id ไปใส่ใน wrangler.toml
wrangler r2 bucket create pet-health-media
wrangler queues create sos-matchmaking
wrangler queues create sos-matchmaking-dlq

# 2) ตั้ง secrets (prod)
wrangler secret put JWT_SECRET
wrangler secret put AI_VISION_API_KEY     # Gemini/Vision (ไม่ตั้ง = ใช้ OCR stub)
wrangler secret put FCM_SERVER_KEY        # push จริง (ไม่ตั้ง = log stub)
wrangler secret put GOOGLE_MAPS_API_KEY

# 3) migrate + deploy
npm run db:migrate:remote
npm run deploy
```

Cron (vaccine reminder) — เพิ่ม trigger ใน `wrangler.toml` เมื่อพร้อม:
```toml
[triggers]
crons = ["0 1 * * *"]   # ทุกวัน 08:00 น. เวลาไทย (01:00 UTC)
```

## API Reference

Auth ใช้ header `Authorization: Bearer <JWT>` (ยกเว้น `/auth/*` และ `/clinics/*`)

### Auth
| Method | Path | คำอธิบาย |
|---|---|---|
| POST | `/auth/otp/request` | ขอ OTP (body: `{phone}`) — dev คืน `dev_code` |
| POST | `/auth/otp/verify` | ยืนยัน OTP → `{token, user_id}` (body: `{phone, code}`) |
| GET | `/auth/me` | ข้อมูลผู้ใช้ปัจจุบัน |
| POST | `/auth/device-token` | ลงทะเบียน push token (body: `{token, platform}`) |

### Pets
| Method | Path | คำอธิบาย |
|---|---|---|
| GET | `/pets` | รายการสัตว์เลี้ยง (+ สถานะผู้บริจาค) |
| POST | `/pets` | สร้างโปรไฟล์ (`name`, `species`, `blood_type`, …) |
| GET | `/pets/:id` | โปรไฟล์ + วัคซีนที่ยืนยันแล้ว (Passport) |
| PATCH | `/pets/:id` | แก้ไข |
| PUT | `/pets/:id/donor` | ตั้งค่าผู้บริจาค (`is_donor`, `eligible`, `radius_km`) |
| POST | `/pets/location` | อัปเดตพิกัดเจ้าของ (`lat`, `lng`) |

### Vaccines
| Method | Path | คำอธิบาย |
|---|---|---|
| POST | `/pets/:petId/vaccines/scan` | อัปโหลดรูป (multipart `image`) → OCR → record `verified=0` |
| GET | `/pets/:petId/vaccines` | ประวัติ (`?pending=1` = รอยืนยัน) |
| POST | `/pets/:petId/vaccines` | เพิ่มเอง (verified ทันที) |
| PATCH | `/vaccines/:id/confirm` | ยืนยัน/แก้ไข (Human-in-the-loop) → `verified=1` |
| DELETE | `/vaccines/:id` | ลบ |

### SOS Blood Match
| Method | Path | คำอธิบาย |
|---|---|---|
| POST | `/sos` | เปิดคำขอ → enqueue matchmaking (async) → `202` |
| GET | `/sos/:id` | สถานะ + รายชื่อ matches |
| GET | `/sos` | คำขอที่ฉันเปิด |
| GET | `/sos/inbox/alerts` | การแจ้งเตือนที่ส่งมาถึงฉัน (ฐานะผู้บริจาค) |
| POST | `/sos/match/:matchId/respond` | ตอบรับ/ปฏิเสธ (`{response: accepted\|declined}`) |
| POST | `/sos/:id/cancel` | ปิดคำขอ (`{status: fulfilled}` = สำเร็จ) |

### Clinics (public)
| Method | Path | คำอธิบาย |
|---|---|---|
| GET | `/clinics/nearby?lat=&lng=&radius=&open24=1` | คลินิกใกล้เคียง (เรียงตามระยะ) |
| GET | `/clinics` | ทั้งหมด |

## SOS Matchmaking Logic

1. `POST /sos` → บันทึกคำขอ (status `searching`) → push เข้า `SOS_QUEUE` → ตอบ `202` ทันที (กัน API timeout)
2. Queue consumer (`processSosMatch`):
   - Stage 1: กรองใน SQL ด้วย bounding box + เงื่อนไข (ชนิด/กรุ๊ปเลือด/น้ำหนักขั้นต่ำ/eligible/available)
   - Stage 2: คำนวณ Haversine จริง กรองรัศมี ≤ 15km เรียงตามระยะ
   - บันทึก `sos_matches` (status `matched`) + push broadcast ไปผู้บริจาค

## เกณฑ์ผู้บริจาค (ปรับได้ใน `lib/matchmaking.ts`)
- สุนัข: น้ำหนัก ≥ 25 kg | แมว: ≥ 4 kg
- ต้อง `is_donor=1 AND eligible=1 AND available=1` และกรุ๊ปเลือดตรง
