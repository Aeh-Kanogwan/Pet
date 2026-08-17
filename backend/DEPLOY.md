# DEPLOY.md — Runbook ขึ้น Cloudflare (Pet Health Backend)

Runbook นี้ทำตามได้ทีละขั้นแบบ copy-paste ได้ สำหรับ deploy ครั้งแรก และ deploy รอบถัดไป
รันคำสั่งทั้งหมด "จากโฟลเดอร์ `backend/`" เว้นแต่ระบุเป็นอย่างอื่น

> สัญลักษณ์ **[รอเจ้านาย]** = ขั้นที่ต้องให้เจ้าของบัญชี/ผู้มีสิทธิ์ตัดสินใจทำหรืออนุมัติ ทำแทนไม่ได้
> ดูสรุป go-live gate ที่ท้ายไฟล์ และ `SECURITY-CHECKLIST.md` ก่อนเปิดใช้จริง

---

## 0) Prerequisites

- Node.js 20+ และ npm
- ติดตั้ง dependencies: `npm ci` (ในโฟลเดอร์ `backend/`)
- Cloudflare account ที่เปิดใช้ Workers (แผนที่รองรับ D1 + R2 + Queues) **[รอเจ้านาย]**
  - Queues ต้องใช้ Workers Paid plan — ตรวจแผนก่อน
- Login เข้า Cloudflare CLI **[รอเจ้านาย — ต้องใช้ credential ของบัญชีจริง]**

```bash
npx wrangler login
# ตรวจว่า login ถูก account
npx wrangler whoami
```

---

## 1) สร้าง Cloudflare resources (ทำครั้งแรกครั้งเดียว) [รอเจ้านาย]

### 1.1 D1 database

```bash
npx wrangler d1 create pet_health_db
```

คำสั่งนี้จะพิมพ์ `database_id` ออกมา — **นำค่านั้นไปใส่ใน `wrangler.toml`** แทน `REPLACE_WITH_D1_ID`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "pet_health_db"
database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"   # <-- ค่าที่ได้จากคำสั่งด้านบน
migrations_dir = "migrations"
```

> **[รอเจ้านาย]** การแก้ `wrangler.toml` ใส่ `database_id` ต้องทำโดยผู้ดูแล repo แล้ว commit
> (deploy จะ fail ถ้ายังเป็น `REPLACE_WITH_D1_ID`)

### 1.2 R2 bucket (เก็บรูปสมุดวัคซีน / โปรไฟล์)

```bash
npx wrangler r2 bucket create pet-health-media
```

### 1.3 Queues (SOS matchmaking + Dead Letter Queue)

```bash
npx wrangler queues create sos-matchmaking
npx wrangler queues create sos-matchmaking-dlq
```

> **DLQ จำเป็น** — `wrangler.toml` ตั้ง `dead_letter_queue = "sos-matchmaking-dlq"` ไว้
> ถ้าไม่สร้าง DLQ ก่อน deploy จะ error

---

## 2) ตั้ง Secrets บน production [รอเจ้านาย — ค่าจริงทั้งหมด]

Secret เหล่านี้ **ไม่ได้** มาจาก `.dev.vars` (ไฟล์นั้นใช้เฉพาะ local) ต้องตั้งด้วย `wrangler secret put`
แต่ละคำสั่งจะถามค่าแบบ interactive (พิมพ์แล้ว Enter — ค่าจะไม่ถูก echo)

```bash
# ---- บังคับ ----
npx wrangler secret put JWT_SECRET
#   ใส่ค่าสุ่มยาว >= 32 ไบต์ อย่าใช้ค่า dev
#   สร้าง: openssl rand -base64 48

npx wrangler secret put ADMIN_TOKEN
#   ใส่ค่าสุ่ม ใช้ป้องกัน POST /admin/clinics/refresh
#   สร้าง: openssl rand -base64 32

# ---- optional (ไม่ตั้งก็ deploy ได้ ระบบจะ fallback เป็น stub/ข้าม) ----
npx wrangler secret put AI_VISION_API_KEY     # ไม่ตั้ง = OCR ใช้ stub
npx wrangler secret put FCM_SERVER_KEY        # ไม่ตั้ง = push เป็น log stub
npx wrangler secret put GOOGLE_MAPS_API_KEY   # ไม่ตั้ง = cron รีเฟรชคลินิก "ข้าม" (ใช้ seed)
```

ตรวจรายการ secret ที่ตั้งแล้ว:

```bash
npx wrangler secret list
```

### ALLOWED_ORIGINS (เป็น var ไม่ใช่ secret)

`ALLOWED_ORIGINS` (comma-separated origins ของ frontend) ตั้งใน `wrangler.toml` ที่ `[vars]`
ไม่ใช่ผ่าน `wrangler secret put` ตัวอย่างสำหรับ production:

```toml
[vars]
ENVIRONMENT = "production"
SOS_RADIUS_KM = "15"
ALLOWED_ORIGINS = "https://app.pethealth.example.com,https://admin.pethealth.example.com"
```

> **[รอเจ้านาย]** ต้องยืนยัน origin จริงของ frontend/แอดมิน และเปลี่ยน `ENVIRONMENT` เป็น `"production"`
> (มีผลปิด `dev_code` ใน OTP response และซ่อน error detail)

---

## 3) Migrate schema ขึ้น remote D1

```bash
npm run db:migrate:remote
# เทียบเท่า: npx wrangler d1 migrations apply pet_health_db --remote
```

ตรวจว่าตารางถูกสร้าง:

```bash
npx wrangler d1 execute pet_health_db --remote \
  --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
```

---

## 4) Seed ข้อมูลตั้งต้นขึ้น remote

> **ห้ามแก้ไฟล์ seed** — ใช้ตามที่มี รันเมื่อพร้อมเท่านั้น

```bash
# ข้อมูล demo พื้นฐาน (ผู้ใช้ทดสอบ/สัตว์เลี้ยง/ผู้บริจาค)
npx wrangler d1 execute pet_health_db --remote --file=./seed.sql

# ข้อมูลคลินิกจริง (เมื่อพร้อม go-live)
npx wrangler d1 execute pet_health_db --remote --file=./seed_clinics_real.sql
```

> หมายเหตุ: ถ้าตั้ง `GOOGLE_MAPS_API_KEY` แล้ว cron/admin refresh จะ upsert ทับข้อมูลคลินิกจาก Google Places เพิ่มเติมให้เอง

---

## 5) Deploy

```bash
npm run deploy
# เทียบเท่า: npx wrangler deploy
```

หรือ deploy ผ่าน GitHub Actions (แนะนำหลังตั้ง repo secrets):
`Actions > Deploy (Cloudflare Workers) > Run workflow` แล้วพิมพ์ `deploy` ยืนยัน
(ต้องตั้ง repo secrets `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` ก่อน — ดู `.github/workflows/deploy.yml`)

จำ URL ที่ได้หลัง deploy (เช่น `https://pet-health-api.<subdomain>.workers.dev`) ไว้ใช้ smoke test

---

## 6) Smoke test หลัง deploy

แทน `$BASE` ด้วย URL ที่ได้จากขั้น 5

```bash
BASE="https://pet-health-api.<subdomain>.workers.dev"

# 6.1 root — คาดหวัง 200 + {"status":"ok"}
curl -i "$BASE/"

# 6.2 health — คาดหวัง 200 + {"ok":true,"env":"production"}
curl -i "$BASE/health"

# 6.3 OTP request — คาดหวัง 200 + {"ok":true}
#     บน production ต้อง "ไม่มี" field dev_code (ถ้ายังเห็น = ENVIRONMENT ยังไม่ใช่ production)
curl -i -X POST "$BASE/auth/otp/request" \
  -H "Content-Type: application/json" \
  -d '{"phone":"+66812345678"}'

# 6.4 (ถ้าตั้ง ADMIN_TOKEN) ทดสอบ admin guard — ไม่มี token ต้องได้ 403
curl -i -X POST "$BASE/admin/clinics/refresh"
```

Checklist ผ่าน smoke test:
- [ ] `/` และ `/health` ตอบ 200
- [ ] `/health` แสดง `env: "production"`
- [ ] OTP response **ไม่มี** `dev_code`
- [ ] `/admin/clinics/refresh` แบบไม่มี token ได้ 403

---

## 7) Verify Cron & Queues

### Cron
- Cron 2 ตัวถูกตั้งใน `wrangler.toml`:
  - `0 1 * * *` (08:00 ไทย) → แจ้งเตือนวัคซีน
  - `0 19 * * *` (02:00 ไทย) → รีเฟรชคลินิกจาก Google Places
- ตรวจว่า trigger ถูก register หลัง deploy:
  - Cloudflare Dashboard > Workers & Pages > `pet-health-api` > Triggers > Cron Triggers
- ทดสอบ cron แบบ manual ตอน local (ไม่ต้องรอเวลาจริง):

```bash
# ยิง scheduled event ตาม cron ที่ระบุ
npx wrangler dev --test-scheduled
# แล้วเปิดอีก terminal:
curl "http://localhost:8787/__scheduled?cron=0+1+*+*+*"    # vaccine reminder
curl "http://localhost:8787/__scheduled?cron=0+19+*+*+*"   # clinic refresh
```

- ดู log ของ cron/queue บน production:

```bash
npx wrangler tail
```

### Queues
- ทดสอบ SOS flow: `POST /sos` ต้องตอบ `202` ทันที (งาน matchmaking วิ่งใน queue consumer)
- ดูสถานะคิว: Cloudflare Dashboard > Workers & Pages > Queues > `sos-matchmaking`
  - ตรวจ backlog / DLQ `sos-matchmaking-dlq` ว่ามีข้อความค้าง/ล้มเหลวหรือไม่
- ดู consumer log ผ่าน `npx wrangler tail` (มองหา `[sos] request ... matched N donor(s)`)

---

## 8) Rollback

หากพบปัญหาหลัง deploy:

```bash
# ดู version ที่ deploy ไป
npx wrangler deployments list

# rollback ไป version ก่อนหน้าแบบเร็ว
npx wrangler rollback
# หรือระบุ version id เจาะจง:
npx wrangler rollback --version-id <PREVIOUS_VERSION_ID>
```

ทางเลือก: redeploy จาก git commit ที่รู้ว่าดี (checkout commit นั้น แล้ว `npm run deploy`)

> ข้อควรระวัง: `rollback` ย้อน **โค้ด Worker** เท่านั้น ไม่ย้อน schema/data ของ D1
> ถ้ารอบนี้มี migration ที่ทำลาย backward-compat ให้เตรียม migration ย้อนกลับแยกต่างหาก
> (migrations ปัจจุบันเป็น additive — ดูใน `migrations/`)

---

## สรุป "ต้องรอเจ้านาย" (Go-live gates)

| # | เรื่อง | ทำไมต้องรอ |
|---|--------|-----------|
| 1 | Cloudflare account + `wrangler login` | ต้องใช้ credential จริง / แผนที่รองรับ Queues (Paid) |
| 2 | สร้าง resources (D1/R2/Queues/DLQ) | ผูกกับบัญชีจริง |
| 3 | ใส่ `database_id` ใน `wrangler.toml` | ค่าได้หลังสร้าง D1 — deploy fail ถ้ายังเป็น placeholder |
| 4 | ตั้ง secrets จริง (JWT_SECRET, ADMIN_TOKEN, ฯลฯ) | ค่าลับ ต้องสุ่มโดยผู้ดูแล ห้ามใช้ค่า dev |
| 5 | `ENVIRONMENT="production"` + `ALLOWED_ORIGINS` จริง | ปิด dev_code / ล็อก CORS ให้เฉพาะ frontend จริง |
| 6 | งบ Google Places (`GOOGLE_MAPS_API_KEY`) | มีค่าใช้จ่ายตามโควตา — ตัดสินใจก่อนเปิด cron รีเฟรช |
| 7 | DPIA / PDPA ก่อน go-live | เก็บข้อมูล location + health data (สัตว์เลี้ยง) + KYC — ต้องประเมินก่อนเปิดใช้จริง ดู `SECURITY-CHECKLIST.md` |
| 8 | ตั้ง GitHub repo secrets สำหรับ deploy.yml | `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` |
