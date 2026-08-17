# SECURITY-CHECKLIST.md — ก่อน Go-live (Pet Health Backend)

ตรวจให้ครบก่อนเปิดใช้จริง แต่ละข้อมี **ระดับความรุนแรง** และ **วิธีตรวจ/แก้**
รายการที่ทำเครื่องหมาย **[GO-LIVE GATE]** = ห้ามเปิด production จนกว่าจะผ่าน

---

## 1) Secrets ไม่รั่ว

- [x] **`.dev.vars` ถูก git-ignore แล้ว** — ยืนยันด้วย `git check-ignore backend/.dev.vars` → คืน path (ignored)
      และ `git ls-files backend/.dev.vars` → ว่าง (ไม่ถูก track) ✅ ตรวจแล้วผ่าน
- [x] `.dev.vars.example` commit ได้ (ไม่มีค่าจริง) — ใช้เป็นแม่แบบเท่านั้น
- [ ] **[GO-LIVE GATE]** ไม่มี secret ค่าจริงหลุดในโค้ด/README/commit history
      - ตรวจ: `git log -p -- backend/.dev.vars` ต้องไม่พบ commit ใด และ grep หา key ที่ขึ้นต้น `AIza`, `sk-`, JWT ค่าจริง
      - ถ้าเคยหลุด: หมุน (rotate) secret นั้นทันที
- [ ] Production secrets ตั้งผ่าน `wrangler secret put` เท่านั้น ไม่ hardcode และไม่อยู่ใน `wrangler.toml [vars]`
- **ความรุนแรงหากพลาด: Critical** (secret หลุด = ยึดระบบได้)

## 2) JWT_SECRET แข็งแรง

- [ ] **[GO-LIVE GATE]** `JWT_SECRET` บน production เป็นค่าสุ่ม >= 32 ไบต์ ไม่ใช่ `dev-only-secret-change-me-in-prod`
      - สร้าง: `openssl rand -base64 48`
      - ระบบใช้ HS256 (`src/lib/crypto.ts`) — secret อ่อน = ปลอม JWT เข้าเป็นผู้ใช้ใดก็ได้
- [ ] JWT อายุ 30 วัน (default) — ยอมรับได้สำหรับ MVP; พิจารณา refresh/revoke ในเฟสถัดไป
- **ความรุนแรง: Critical**

## 3) ADMIN_TOKEN สุ่ม

- [ ] **[GO-LIVE GATE]** `ADMIN_TOKEN` เป็นค่าสุ่ม ไม่ใช่ `dev-admin-token`
      - สร้าง: `openssl rand -base64 32`
      - ป้องกัน `POST /admin/clinics/refresh` (ตรวจผ่าน header `X-Admin-Token`)
      - ถ้าไม่ตั้ง endpoint จะตอบ 403 เสมอ (ปลอดภัยโดย default แต่เรียก manual refresh ไม่ได้)
- **ความรุนแรง: High** (ถ้าค่าเดา/หลุด = สั่ง refresh ผลาญโควตา Google ได้)

## 4) CORS / ALLOWED_ORIGINS

- [ ] **[GO-LIVE GATE]** ตั้ง `ALLOWED_ORIGINS` (comma-separated) ใน `wrangler.toml [vars]` เป็น origin จริงของ frontend/แอดมิน
- [ ] **CORS ไม่เปิดกว้าง** — โค้ดปัจจุบัน `src/index.ts` ใช้ `app.use('*', cors())` = อนุญาตทุก origin (`*`)
      - **ต้องแก้ให้อ่าน `ALLOWED_ORIGINS`** ก่อน go-live (backend-dev กำลังทำ)
      - ตรวจหลังแก้: `curl -H "Origin: https://evil.example" -i $BASE/health` ต้อง **ไม่** ได้ `Access-Control-Allow-Origin: *` และไม่สะท้อน origin แปลกปลอม
- **ความรุนแรง: High** (CORS เปิดกว้าง + JWT ใน header = เปิดช่องให้เว็บภายนอกเรียก API แทนผู้ใช้)

## 5) Rate-limit OTP

- [ ] **[GO-LIVE GATE]** เปิด rate-limit ที่ `POST /auth/otp/request` และ `/auth/otp/verify` (backend-dev กำลัง harden)
      - ปัจจุบัน `src/routes/auth.ts` ยังไม่มี rate-limit → เสี่ยง OTP flooding (ค่า SMS พุ่ง) และ brute-force รหัส 6 หลัก
      - ต้องมี: จำกัดจำนวน request ต่อเบอร์/ต่อ IP ต่อช่วงเวลา + จำกัดจำนวนครั้ง verify ที่ผิดต่อ OTP
- [x] OTP เก็บเป็น hash (`sha256Hex(phone:code)`) ไม่เก็บ plaintext, มี expiry 5 นาที, ใช้ครั้งเดียว (`consumed`) ✅
- [ ] **[GO-LIVE GATE]** `ENVIRONMENT="production"` เพื่อปิด `dev_code` ใน OTP response (ไม่งั้น OTP หลุดใน response)
- **ความรุนแรง: High**

## 6) R2 ไม่ public

- [ ] **[GO-LIVE GATE]** bucket `pet-health-media` ไม่เปิด public access (ไม่ผูก public r2.dev URL / custom domain แบบเปิด)
      - เก็บรูปสมุดวัคซีน + (อนาคต) รูป KYC = ข้อมูลอ่อนไหว ต้องเสิร์ฟผ่าน Worker ที่ตรวจ auth เท่านั้น
      - ตรวจ: Cloudflare Dashboard > R2 > pet-health-media > Settings > Public access = Disabled
- **ความรุนแรง: High**

## 7) Error handling / information disclosure

- [x] `onError` ซ่อน error detail เมื่อ `ENVIRONMENT === 'production'` (`src/index.ts`) ✅ — ต้องคู่กับข้อ 5 (ตั้ง production จริง)
- [ ] ยืนยัน log (`wrangler tail`) ไม่พ่นข้อมูลส่วนบุคคล/secret ออกมา

## 8) Dependencies

- [ ] รัน `npm audit` (ในโฟลเดอร์ `backend/`) ตรวจช่องโหว่ dependency ก่อน deploy
- [x] ใช้ `npm ci` จาก `package-lock.json` ใน CI (reproducible) ✅
- [ ] ติดตาม advisory ของ `hono` / `wrangler` เป็นระยะ
- **ความรุนแรง: Medium**

## 9) CI/CD hardening

- [x] Deploy เป็น manual `workflow_dispatch` เท่านั้น (ไม่ auto-deploy) ✅
- [ ] ตั้ง GitHub repo secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
      - แนะนำ API token แบบ scoped สิทธิ์เท่าที่จำเป็น (Workers/D1/Queues/R2 Edit) ไม่ใช่ Global API Key
- [ ] (แนะนำ) เปิด required reviewer บน environment `production` ใน repo settings เพื่อ gate deploy อีกชั้น
- **ความรุนแรง: Medium**

## 10) PDPA / DPIA — [GO-LIVE GATE]

- [ ] **[GO-LIVE GATE]** ทำ DPIA ก่อน go-live — ระบบเก็บข้อมูลอ่อนไหวหลายชนิด:
      - **Location** ของเจ้าของ (`POST /pets/location`, ใช้จับคู่ SOS)
      - **Health data** ของสัตว์เลี้ยง (วัคซีน/กรุ๊ปเลือด — passport)
      - (อนาคต/อ้างอิงโปรเจกต์เครือ) **KYC** รูปบัตร/ใบหน้า → ถ้าเพิ่มเมื่อไรต้องเข้ารหัส + จำกัดการเข้าถึง
- [ ] มีฐานการประมวลผลที่ชอบด้วยกฎหมาย (consent) สำหรับ location + push notification
- [ ] มีนโยบายเก็บรักษา/ลบข้อมูล (retention) โดยเฉพาะ location และ OTP log
- [ ] แจ้ง privacy notice + วิธีใช้สิทธิเจ้าของข้อมูล (เข้าถึง/ลบ)
- **ความรุนแรง: Critical (ด้านกฎหมาย)** — โยงเป็นเงื่อนไข go-live เดียวกับที่ระบุใน DEPLOY.md ข้อ 7

---

## สรุป Go-live gates (ต้องผ่านทุกข้อก่อนเปิด production)

1. ไม่มี secret หลุดใน git history (ข้อ 1)
2. `JWT_SECRET` สุ่มแข็งแรง (ข้อ 2)
3. `ADMIN_TOKEN` สุ่ม (ข้อ 3)
4. `ALLOWED_ORIGINS` ตั้งจริง + CORS ไม่เป็น `*` (ข้อ 4)
5. Rate-limit OTP เปิด + `ENVIRONMENT=production` ปิด dev_code (ข้อ 5)
6. R2 ไม่ public (ข้อ 6)
7. DPIA/PDPA ผ่าน (ข้อ 10)
