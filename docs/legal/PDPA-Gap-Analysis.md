# PDPA Gap Analysis — Pet Health Passport & Emergency Hub
**ช่องว่างการปฏิบัติตาม PDPA เทียบกับระบบปัจจุบัน (MVP Phase 1)**

- เวอร์ชัน: 0.1 (ร่างตั้งต้น)
- วันที่: 2026-07-22
- อ้างอิงระบบจริง: `backend/migrations/0001_init.sql`, `docs/SRS.md`, `docs/Architecture.md`

> ⚠️ **ข้อจำกัด:** วิเคราะห์เชิงความรู้ทั่วไปตาม PDPA (พ.ร.บ.คุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562) **ไม่ใช่คำปรึกษากฎหมายผูกพัน** ต้องให้ทนาย/DPO ตรวจ และ verify ประกาศ PDPC ล่าสุดก่อน go-live

---

## วิธีอ่านตาราง
- **สถานะ:** 🟢 มีแล้ว/ออกแบบดี · 🟡 มีบางส่วน/ต้องเสริม · 🔴 ยังไม่มี/เป็น blocker
- **Priority:** P0 = go-live blocker, P1 = ควรทำก่อน/ระยะสั้น, P2 = ปรับปรุงต่อเนื่อง

---

## 1. ตารางช่องว่างหลัก

| # | หัวข้อ PDPA | สิ่งที่พบในระบบปัจจุบัน | ช่องว่าง | สถานะ | Priority | ข้อเสนอเชิงเทคนิคให้ dev |
|---|---|---|---|---|---|---|
| G1 | **ความยินยอมก่อนเก็บ location/health/donor** (ม.19) | schema เก็บ `last_lat/last_lng`, `donor_profiles`, health ได้เลย ไม่มีตารางเก็บ consent | ไม่มีกลไกขอ/บันทึกความยินยอมแยกวัตถุประสงค์ | 🔴 | **P0** | เพิ่มตาราง `consents(user_id, purpose, version, granted_at, revoked_at, source)`; บังคับ consent gate ก่อนเปิดฟีเจอร์ location/donor |
| G2 | **เข้ารหัสพิกัด at-rest** (ม.37(1)) | comment ใน schema บอก "PDPA: เข้ารหัส/จำกัดการเข้าถึง" แต่ D1 เก็บ `last_lat/last_lng` เป็น REAL ธรรมดา | ยังไม่เห็นการเข้ารหัสระดับฟิลด์ | 🔴 | **P0** | application-level encryption สำหรับ lat/lng (เก็บ ciphertext) หรืออย่างน้อยจำกัดสิทธิ์ + แยก key; NFR 3.2 ระบุ at-rest ต้องทำจริง |
| G3 | **การเปิดเผยข้ามผู้ใช้ตอน SOS matching** (minimization ม.22) | `sos_matches` เก็บ `donor_user_id`, `distance_km`; flow broadcast หา donor แล้ว notify | เสี่ยงเปิดตัวตน/ระยะทางแม่นยำ/ช่องทางติดต่อของผู้บริจาคก่อนยินยอม | 🔴 | **P0** | เปิดเผยเป็น **bucket ระยะทาง** ไม่ใช่ค่าจริง; เผยตัวตน/ช่องทางติดต่อ **หลัง donor กด accept**; ตัดการเข้าถึงเมื่อปิดเคส |
| G4 | **Retention & auto-purge** (ม.37(3)) | ไม่มี field/กลไกกำหนดอายุ นอกจาก `otp_codes.expires_at`, `sos_requests.expires_at` | ไม่มี cron ลบ location เก่า/รูปดิบ/เคสปิด/OTP consumed | 🔴 | **P0** | Cron Worker + Cloudflare Queues ลบตาม `Data-Retention-Policy.md`; ดู G4 detail ข้อ 3 |
| G5 | **สิทธิเจ้าของข้อมูล DSAR** (ม.30–34) | มี `ON DELETE CASCADE` (ช่วยตอนลบ) แต่ไม่มี API/endpoint ให้ผู้ใช้ใช้สิทธิ | ไม่มีฟังก์ชัน เข้าถึง/แก้ไข/ลบ/พกพา/คัดค้าน/ถอนความยินยอม | 🔴 | **P0** | endpoints: `GET /me/export`, `DELETE /me`, `POST /consents/revoke`; ลบจริงต้องครอบ R2 objects ด้วย (cascade ครอบเฉพาะ D1) |
| G6 | **รูปวัคซีนดิบ + OCR ดิบ + ส่งออก Google** (minimization + โอนข้ามพรมแดน ม.28) | `vaccine_records.image_url` (R2), `ocr_raw_json` (D1); Architecture ส่งภาพไป External AI Vision | เก็บรูปดิบถาวร + json อาจมี PII เกินจำเป็น + ส่งออกต่างประเทศโดยไม่มีฐาน | 🟡 | **P1** | ลบรูปดิบหลัง verify (หรือ opt-in เก็บ); ตรวจ DPA Google (no-train, retention สั้น); mask PII ใน `ocr_raw_json` หรือไม่เก็บ |
| G7 | **แจ้งวัตถุประสงค์ / Privacy Notice** (ม.23) | ไม่มีเอกสารแจ้งเจ้าของข้อมูล | ยังไม่มี Privacy Notice ในแอป | 🔴 | **P0** | ใช้ร่าง `Consent-and-Privacy-Notice-Draft.md` ให้ทนายปรับ + แสดงตอน onboarding |
| G8 | **โอนข้อมูลข้ามพรมแดน** (ม.28/29) | Cloudflare (global edge), Google Vision, FCM/APNs | ไม่มีการระบุฐาน/มาตรการรองรับการโอน | 🟡 | **P1** | ระบุใน DPA + Privacy Notice; ตรวจว่าประเทศปลายทาง/มาตรการเพียงพอ |
| G9 | **สัญญาผู้ประมวลผล (DPA)** (ม.40 วรรคสาม) | ใช้ Cloudflare/Google/FCM/SMS gateway | ต้องมี DPA กับทุก processor | 🟡 | **P1** | รวบรวม/ลงนาม DPA ทุกราย; ทำ record ผู้ประมวลผล |
| G10 | **บันทึกรายการกิจกรรมประมวลผล (RoPA)** (ม.39) | ไม่มี | ยังไม่มี RoPA | 🟡 | **P1** | จัดทำ RoPA (ตารางข้อ 1 ของ DPIA เป็นจุดเริ่ม) |
| G11 | **แจ้งเหตุละเมิด (breach)** (ม.37(4)) | ไม่มีกระบวนการ | ไม่มี playbook แจ้ง PDPC ภายใน 72 ชม. | 🟡 | **P1** | เขียน incident response + template แจ้ง PDPC/เจ้าของข้อมูล |
| G12 | **OTP security** | เก็บ `code_hash` (🟢 ดี), มี `attempts`, `expires_at` | ยังไม่เห็น lockout/rate-limit/ลบหลัง consumed | 🟡 | **P1** | rate-limit ต่อ phone/IP, lockout เมื่อ attempts เกิน, ลบ row เมื่อ consumed/expired |
| G13 | **DPO** (ม.41) | ไม่ระบุ | ระบบติดตามตำแหน่งเป็นแกน → อาจต้องมี DPO | 🟡 | **P1** | ประเมินโดยทนาย; หากต้องมี ให้แต่งตั้ง + เผยช่องทางติดต่อ |
| G14 | **ข้อมูลผู้เยาว์** (ม.20) | ไม่มีการตรวจอายุผู้ใช้ | ถ้ามีผู้ใช้ < 20 ปี อาจต้องความยินยอมผู้ปกครอง | 🟡 | **P2** | กำหนดอายุขั้นต่ำใน ToS + age-gate |
| G15 | **Consent log / เวอร์ชัน notice** (accountability) | ไม่มี | พิสูจน์ไม่ได้ว่าใครยินยอมเวอร์ชันใดเมื่อใด | 🔴 | **P0** | เก็บ version + timestamp + purpose ในตาราง `consents` |

---

## 2. สรุปตามหมวดที่โจทย์ถาม

**มีการเข้ารหัส location หรือยัง?**
ยังไม่พบการเข้ารหัสระดับฟิลด์ (`last_lat/last_lng` เป็น REAL ธรรมดาใน D1). comment ใน schema เตือนไว้แต่ยังไม่ implement. NFR 3.2 ระบุว่าต้อง at-rest → **ต้องทำจริง (P0)**. Cloudflare มี encryption at-rest ระดับ storage แต่ **ไม่พอสำหรับพิกัดความเสี่ยงสูง** ควร application-level encryption + จำกัดสิทธิ์ query.

**Retention ของ OTP / location / รูป OCR?**
- OTP: มี `expires_at` แต่ไม่มีการลบ row consumed/expired → ต้อง purge (ดูไฟล์ retention)
- location: **ไม่มี retention เลย** เก็บค่าล่าสุดค้างไว้ไม่จำกัด → P0
- รูป OCR ใน R2: ไม่มีการลบดิบหลัง verify → P1
- `ocr_raw_json`: เก็บถาวรใน D1 อาจมี PII → P1

**สิทธิเจ้าของข้อมูล (DSAR)?**
ยังไม่มี endpoint. `ON DELETE CASCADE` ช่วยลบ D1 ที่เชื่อมโยง แต่ **ไม่ลบ objects ใน R2** (รูปสัตว์/รูปวัคซีน) → ต้องเขียน logic ลบ R2 ประกอบ. ต้องมี export + revoke consent ด้วย. → P0

**การเปิดเผยตำแหน่งผู้บริจาคตอน match?**
เป็นความเสี่ยงสูงสุด. ต้อง minimization: bucket ระยะทาง, เผยตัวตนหลัง accept, ตัดการเข้าถึงเมื่อปิดเคส, ป้องกัน abuse (คำขอปลอมเพื่อดึงพิกัด). → P0

**การขอ consent ก่อนเก็บ location/health?**
ยังไม่มีเลย. ต้องมี consent gate + consent log แยกวัตถุประสงค์. → P0

---

## 3. รายละเอียดข้อเสนอเชิงเทคนิคสำคัญ (ให้ dev ทำต่อ)

> ทั้งหมดนี้เป็น **ข้อเสนอสำหรับทีม dev** ไม่ได้แก้โค้ดในงานนี้ (งานนี้ไม่แตะ backend/src, migrations, seed)

1. **ตาราง consent ใหม่** (migration รอบถัดไป):
   `consents(id, user_id, purpose ENUM[location|donor_sharing|ocr_processing|marketing], notice_version, granted INTEGER, granted_at, revoked_at, ip, ua)` — บังคับผ่าน middleware ก่อนเข้าถึงฟีเจอร์ที่ต้อง consent

2. **เข้ารหัสพิกัด**: เก็บ `last_lat/last_lng` เป็น ciphertext (AES-GCM ด้วย key ใน Workers Secret/KMS) หรืออย่างน้อยลดความละเอียด + จำกัดสิทธิ์อ่าน + audit

3. **Retention jobs** (Cron Trigger + Queue consumer):
   - ลบ `otp_codes` ที่ `consumed=1` หรือ `expires_at < now`
   - reset/ลบ `users.last_lat/last_lng/last_loc_at` ที่ `last_loc_at` เก่ากว่า TTL
   - ลบ R2 image ดิบของ `vaccine_records` ที่ `verified=1` เกิน TTL
   - ปิด/anonymize `sos_requests` + `sos_matches` หลังปิดเคสเกิน TTL

4. **SOS matching minimization**:
   - response payload ไป client ผู้ขอ = จำนวน match + bucket ระยะทาง เท่านั้น
   - ข้อมูลติดต่อผู้บริจาคเปิดหลัง `sos_matches.response='accepted'`
   - เพิ่ม rate-limit + ยืนยันตัวตนผู้ขอกัน abuse

5. **DSAR endpoints**: export (JSON รวมทุกตารางของ user), delete (D1 cascade + ไล่ลบ R2 keys จาก `pets.photo_url` และ `vaccine_records.image_url`), revoke consent (เขียน `revoked_at` + หยุดประมวลผลที่เกี่ยว)

6. **OCR pipeline**: ยืนยันกับ Google ว่า no-train + retention สั้น; พิจารณา mask PII ใน `ocr_raw_json` ก่อนเก็บ หรือเก็บเฉพาะ field ที่ parse แล้ว

---

## 4. ลำดับงานที่แนะนำก่อน go-live (roadmap สั้น)
1. **P0 ต้องเสร็จก่อน go-live:** G1, G2, G3, G4, G5, G7, G15
2. **P1 ทำคู่ขนาน/ระยะสั้น:** G6, G8, G9, G10, G11, G12, G13
3. **P2 ปรับปรุงต่อเนื่อง:** G14

> เอกสารนี้เป็นความรู้ทั่วไป ไม่ใช่คำปรึกษากฎหมายผูกพัน โปรดปรึกษาทนาย/DPO ที่มีใบอนุญาต และ verify ประกาศ PDPC ล่าสุดก่อนนำไปใช้จริง
