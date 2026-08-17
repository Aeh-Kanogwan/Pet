# Pet Health Passport & Emergency Hub

Super App สำหรับเจ้าของสัตว์เลี้ยงในไทย — สมุดสุขภาพดิจิทัล + ระบบขอรับบริจาคเลือดฉุกเฉิน (SOS Blood Match) + แผนที่ รพ.สัตว์

> สถาปัตยกรรม Serverless บน Cloudflare (Workers / D1 / R2 / Queues) — low latency, high concurrency, bootstrapped cost

## โครงสร้าง Monorepo

```
Pet-Health/
├── docs/                 # เอกสารโครงการ (Roadmap, SRS, Architecture, Style Guide)
├── backend/              # Cloudflare Workers API (Hono + D1 + R2 + Queues)
│   ├── src/
│   │   ├── index.ts      # entry: HTTP + Queue consumer + Cron
│   │   ├── routes/       # auth, pets, vaccines, sos, clinics
│   │   └── lib/          # geo (haversine), crypto (JWT), ocr, push, matchmaking
│   ├── migrations/       # D1 schema (0001_init.sql)
│   ├── seed.sql          # ข้อมูล demo (คลินิก + ผู้บริจาคทดสอบ)
│   └── wrangler.toml
└── web-prototype/        # Prototype UI (HTML/CSS/JS) ตาม Organic CI Style Guide
    ├── index.html        # เปิดในเบราว์เซอร์ได้เลย
    └── artifact.html     # เวอร์ชันไฟล์เดียว (สำหรับ publish/แชร์)
```

## ฟีเจอร์ MVP (Phase 1)

| ฟีเจอร์ | สถานะ Backend | หมายเหตุ |
|---|---|---|
| Auth (Phone OTP + JWT) | ✅ | dev คืน `dev_code` ใน response; prod ต่อ SMS gateway |
| Pet Profile (หลายตัว/กรุ๊ปเลือด) | ✅ | validate กรุ๊ปเลือดตามชนิดสัตว์ |
| AI Vaccine OCR + Human-in-the-loop | ✅ | Gemini Vision (มี key) / stub (ไม่มี key) |
| SOS Blood Matchmaking | ✅ | async ผ่าน Queue + Haversine + push broadcast |
| Emergency Clinic Map | ✅ | nearby + filter 24 ชม. |
| Vaccine Reminder (Cron) | ✅ | แจ้งเตือนล่วงหน้า 7 วัน |
| Push Notification | 🟡 stub | ต่อ FCM ด้วย `FCM_SERVER_KEY` |

## เริ่มใช้งาน (Local)

```bash
cd backend
npm install
npm run db:migrate:local     # สร้างตาราง D1 (local)
npm run db:seed:local        # ใส่ข้อมูล demo
npm run dev                  # http://127.0.0.1:8787
```

ดูรายละเอียด API + การ deploy ที่ [`backend/README.md`](backend/README.md)

## Web Prototype

เปิด `web-prototype/index.html` ในเบราว์เซอร์ (8 หน้าจอ: Home, Add Pet, Passport, Vaccine OCR, SOS Request, SOS Alert, Clinic Map, Donor Setup)

## ⚠️ ก่อน Go-live (Compliance)

ระบบเก็บ **ข้อมูลพิกัดผู้ใช้ + ข้อมูลสุขภาพสัตว์** ต้องทำ **DPIA (PDPA)** ก่อนเปิดจริง —
โดยเฉพาะ location data, consent การเข้าร่วมระบบบริจาค, และการเก็บรักษา/ทำลายข้อมูล
(อ้างอิง NFR 3.2 ใน `docs/SRS.md`)
