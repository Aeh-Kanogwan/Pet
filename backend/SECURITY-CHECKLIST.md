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

## 11) ฟีเจอร์ใหม่ (Ads / Diary / Social) — Go-live gate ตาม Legal

> หมวดนี้ map ตรงกับ `docs/legal/features-guardrails.md` (v0.2) และ `features-legal-risk-register.md` (v0.2)
> รหัสในวงเล็บ เช่น (G-EXIF / F3-10) = guardrail + risk id ต้นทาง
> Runbook วิธีตั้งค่า infra (Logpush/WAF/R2 lifecycle/alert) อยู่ที่ `docs/ops/GO-LIVE-RUNBOOK.md`
>
> ⚠️ หลายข้อในหมวดนี้ต้องแก้ที่ **โค้ด backend** (นอกขอบเขตไฟล์นี้) — ทำเครื่องหมาย **[ต้อง backend]**
> ทีม DevSecOps ยืนยันได้แค่ว่า "ผ่าน/ไม่ผ่าน" เท่านั้น แก้เองไม่ได้ อย่าเปิดฟีเจอร์จนกว่าจะผ่านจริง

### 11.1 Content moderation + Notice-and-Takedown (SLA 24 ชม.)

- [ ] **[GO-LIVE GATE]** มีคิว moderation จริง + ผู้รับผิดชอบ + ช่องรับแจ้ง (G-MOD / G-NTD / F3-02)
      - ตาราง `content_reports` มีแล้ว (status: open/reviewing/actioned/dismissed) แต่ **ยังไม่มี endpoint/หน้าจอ moderator** และ **ไม่มี field บันทึกเวลารับแจ้ง→เวลาปลด** เพื่อวัด SLA — **[ต้อง backend]** เพิ่ม `received_at` / `actioned_at` + admin action route
      - ตรวจ: มีวิธี query "report ที่ค้างเกิน 24 ชม." ได้จริง (ดู alert ใน runbook §6)
- [ ] **[GO-LIVE GATE]** **SLA ปลดเนื้อหาผิดกฎหมายภายใน 24 ชม.** หลังได้รับแจ้ง (ประกาศ DES 2562 — F3-02 ยืนยันแล้ว V1)
      - ต้องมี "ทางลัดปลดเนื้อหา": set `moderation_status='removed'` แล้วเนื้อหาหายจาก `/feed`, `/ads`, `/stories`, `/media/*` ทันที
      - ตรวจ: media proxy (`src/routes/media.ts`) กันแล้วเมื่อ `moderation_status != 'visible'` ✅ (โค้ดปัจจุบันเช็คให้) — แต่ต้องมีคนกดปลดได้ภายใน SLA
- [ ] **[GO-LIVE GATE]** ช่อง "report / request removal" สำหรับ **non-user** (บุคคลที่สาม) (G-RPT / F3-14)
      - ปัจจุบัน `POST /ads/:id/report` และ report ใน social **ต้อง login (requireAuth)** → non-user แจ้งลบไม่ได้ — **[ต้อง backend]** เพิ่มช่องทางสาธารณะ (public form / อีเมล abuse@ ที่เข้าคิวเดียวกัน)
- **ความรุนแรง: Critical (กฎหมาย)** — ไม่มี NTD ครบ = หลุด safe harbor ม.15 แพลตฟอร์มรับผิดเท่าผู้โพสต์

### 11.2 EXIF / metadata stripping (บังคับ, ไม่ให้ opt-out)

- [ ] **[GO-LIVE GATE]** ลบ GPS/geotag/device metadata อัตโนมัติก่อนเก็บ R2 ทุก endpoint upload (G-EXIF / F3-10)
      - ครอบ: `POST /ads/:id/images`, `POST /posts/:id/media`, `POST /stories`, diary media, และรูปโปรไฟล์
      - **สถานะปัจจุบัน: ไม่พบโค้ด strip EXIF เลย** (grep `exif` = 0 ผล) → **[ต้อง backend]** — โค้ดตอนนี้ `MEDIA.put(await file.arrayBuffer())` เก็บไฟล์ดิบทั้ง metadata
      - ตรวจหลังแก้: อัปรูปที่มี GPS EXIF แล้วดึงกลับผ่าน `/media/<key>` → ต้องไม่มี GPS/geotag (ตรวจด้วย `exiftool`)
- **ความรุนแรง: High** — รั่วตำแหน่งบ้านผู้โพสต์/บุคคลที่สามโดยไม่รู้ตัว

### 11.3 Age-gate + consent ผู้ปกครอง (ม.20)

- [ ] **[GO-LIVE GATE]** เก็บ/ยืนยันอายุตอนสมัคร; ต่ำกว่าเกณฑ์ → flow consent ผู้ปกครอง; จำกัดโพสต์สาธารณะของผู้เยาว์ (G-AGE / F3-11)
      - **สถานะปัจจุบัน: schema `users` ไม่มี field อายุ/วันเกิด/consent ผู้ปกครอง** → **[ต้อง backend]**
      - ตรวจ: สมัคร + โพสต์ได้เฉพาะเมื่อผ่าน age-gate; บัญชีผู้เยาว์ถูกบังคับ visibility จำกัด
- **ความรุนแรง: High (กฎหมาย)** — ประมวลผลข้อมูลเด็กไม่มีฐาน

### 11.4 Default visibility

- [ ] **[GO-LIVE GATE]** Diary default = private (owner-only) (G-VIS / F2-01)
      - ✅ **ผ่าน**: migration `0005_diary.sql` ไม่มีคอลัมน์ visibility เลย บังคับ `WHERE user_id = ?` ทุก query
- [ ] **[GO-LIVE GATE]** โพสต์ฟีด default = friends/limited (ไม่ public) (G-VIS / F3-12)
      - ❌ **ไม่ผ่านตอนนี้**: `0006_social.sql` ตั้ง `posts.visibility DEFAULT 'public'` และ `src/routes/social.ts` ตั้ง `visibility = b.visibility == null ? 'public'` → โพสต์ที่ไม่ระบุกลายเป็น **public ทันที** ขัดกับ G-VIS — **[ต้อง backend]** เปลี่ยน default เป็น `'friends'` (stories default `'friends'` ถูกแล้ว ✅)
      - ตรวจ: `POST /posts` โดยไม่ส่ง visibility → ต้องได้ค่าที่ **ไม่ใช่ public**
- **ความรุนแรง: High (กฎหมาย)** — เปิดเผยข้อมูลบุคคลที่สามโดยผู้ใช้ไม่ได้ตั้งใจ

### 11.5 Media access control (R2 ผ่าน Worker เท่านั้น)

- [ ] **[GO-LIVE GATE]** R2 `pet-health-media` ปิด public access — เสิร์ฟผ่าน `/media/*` ที่เช็คสิทธิ์เท่านั้น (ต่อจากข้อ 6 / G-ACL)
      - ✅ โค้ด `src/routes/media.ts` เช็ค ownership/visibility/moderation/expiry รายคีย์แล้ว (vaccines/diary = owner-only, ads/posts/stories = ตาม visibility)
      - ตรวจ: ขอ `/media/diary/<id>/..` โดยไม่มี token ต้องได้ 404; รูป ad ที่ `moderation_status='removed'` ต้องเข้าไม่ได้
      - ⚠️ media proxy ตอบ `Cache-Control: private` แล้ว — **ห้ามผูก R2 กับ public r2.dev / custom domain แบบเปิด** (ดู runbook §4 การกัน CDN cache ข้อมูล private)
- **ความรุนแรง: High**

### 11.6 Rate-limit / WAF ของ public endpoint ใหม่

- [ ] **[GO-LIVE GATE]** ตั้ง rate-limit ที่ edge สำหรับ endpoint สาธารณะ (auth optional) กัน scraping/abuse:
      `GET /ads`, `GET /ads/categories`, `GET /ads/:id`, `GET /feed`, `GET /stories`, `GET /media/*`
      - **สถานะปัจจุบัน: ไม่มี rate-limit ใด ๆ** (ไม่มี KV/binding, ไม่มีโค้ด) → ใช้ **Cloudflare WAF Rate Limiting Rules** ที่ edge (ตั้งใน dashboard ไม่ต้องแก้โค้ด — ดู runbook §2)
      - `GET /ads/:id` ยัง `UPDATE view_count` ทุกครั้ง = write ต่อ 1 request สาธารณะ → เสี่ยงถูกยิงถล่มปั่นวิว/ผลาญ D1 write ต้องมี rate-limit
      - ตรวจ: ยิงเกิน threshold แล้วได้ 429
- **ความรุนแรง: Medium-High** — scraping ข้อมูลผู้ขาย/ฟีด + abuse D1 write

---

## สรุป Go-live gates (ต้องผ่านทุกข้อก่อนเปิด production)

**ฐานเดิม (ทุกฟีเจอร์):**
1. ไม่มี secret หลุดใน git history (ข้อ 1)
2. `JWT_SECRET` สุ่มแข็งแรง (ข้อ 2)
3. `ADMIN_TOKEN` สุ่ม (ข้อ 3)
4. `ALLOWED_ORIGINS` ตั้งจริง + CORS ไม่เป็น `*` (ข้อ 4)
5. Rate-limit OTP เปิด + `ENVIRONMENT=production` ปิด dev_code (ข้อ 5)
6. R2 ไม่ public (ข้อ 6)
7. DPIA/PDPA ผ่าน (ข้อ 10)

**ฟีเจอร์ใหม่ Ads/Diary/Social (ข้อ 11 — เปิดเฉพาะฟีเจอร์ที่ผ่าน gate ของมัน):**
8. Moderation + Notice-and-Takedown SLA 24 ชม. + ช่อง non-user (11.1) — *Social/Ads*
9. EXIF stripping อัตโนมัติทุก upload (11.2) — *Social/Ads/Diary*
10. Age-gate + consent ผู้ปกครอง (11.3) — *Social*
11. Default visibility: diary=private ✅ / posts=friends ❌ ต้องแก้ (11.4)
12. Media access control ผ่าน Worker + R2 ไม่ public (11.5)
13. WAF rate-limit ของ public endpoint ใหม่ (11.6)
14. เก็บ log จราจร ม.26 ≥90 วัน (Logpush→R2) — ดู `docs/ops/GO-LIVE-RUNBOOK.md` §1 — *Social* **[GO-LIVE GATE]**

> ลำดับเปิดตาม Legal: **ไดอารี่ → Ads (จำกัดหมวด, ไม่แตะเงิน) → Social** (เสี่ยงสุด เปิดหลังสุดพร้อม moderation+log ครบ)
