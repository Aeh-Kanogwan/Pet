# Software Requirements Specification (SRS)
**Project Name:** Pet Health Passport & Emergency Hub
**Document Version:** 1.0 (MVP Focus)
**Date:** 2026-07-21

---

## 1. Introduction
**1.1 Purpose**
เอกสารฉบับนี้ระบุความต้องการของระบบ (Requirements) สำหรับแอปพลิเคชัน "Pet Health Passport & Emergency Hub" ในเฟสเริ่มต้น (MVP) ซึ่งมีเป้าหมายเพื่อเป็นสมุดสุขภาพดิจิทัลสำหรับสัตว์เลี้ยง และระบบแจ้งเตือนขอรับบริจาคเลือดฉุกเฉิน (SOS)

**1.2 Scope**
ระบบในเฟสแรกจะประกอบด้วยแอปพลิเคชันบนมือถือ (iOS & Android) สำหรับเจ้าของสัตว์เลี้ยง และระบบหลังบ้าน (Backend) แบบ Serverless เพื่อจัดการข้อมูลโปรไฟล์สัตว์เลี้ยง, การทำ OCR สมุดวัคซีน, และระบบ Matchmaking จับคู่กรุ๊ปเลือดอิงตามตำแหน่งที่ตั้ง (Location-based)

---

## 2. Overall Description
**2.1 User Classes and Characteristics**
*   **Pet Parent (ผู้ใช้ทั่วไป):** เจ้าของสัตว์เลี้ยงที่ต้องการบันทึกประวัติสุขภาพ และอาจเป็นผู้ขอหรือผู้บริจาคเลือดเมื่อเกิดเหตุฉุกเฉิน

**2.2 Operating Environment**
*   **Client:** Mobile Application (Cross-platform: iOS 14.0+, Android 9.0+)
*   **Backend & DB:** Cloudflare Workers, Cloudflare D1, Cloudflare R2, Cloudflare Queues
*   **External APIs:** Google Maps API (Places), Vision API (OCR), Push Notification Service (FCM/APNs)

---

## 3. System Features (Functional Requirements)

### Feature 1: User Authentication & Profile
*   **FR 1.1:** ระบบต้องรองรับการลงทะเบียนและเข้าสู่ระบบด้วยเบอร์โทรศัพท์ (SMS OTP) หรือ Social Login (Apple/Google)
*   **FR 1.2:** ผู้ใช้สามารถสร้างโปรไฟล์สัตว์เลี้ยงได้หลายตัว (ชื่อ, สายพันธุ์, น้ำหนัก, อายุ, ประวัติแพ้ยา, รูปภาพ)
*   **FR 1.3:** ผู้ใช้ต้องระบุ "กรุ๊ปเลือด" ของสัตว์เลี้ยง (สามารถเว้นว่างได้หากไม่ทราบ แต่จะถูกกระตุ้นให้กรอกเมื่อต้องการเข้าร่วมระบบบริจาคเลือด)

### Feature 2: AI Vaccine Tracker (Smart Health Book)
*   **FR 2.1:** ผู้ใช้สามารถถ่ายรูปหน้าสมุดวัคซีน (กระดาษ) อัปโหลดเข้าระบบ
*   **FR 2.2:** ระบบต้องส่งภาพไปที่ AI OCR เพื่อสกัดข้อมูล (ชื่อวัคซีน, วันที่ฉีด, วันกำหนดฉีดครั้งถัดไป)
*   **FR 2.3:** ระบบต้องแสดงผลข้อมูลที่สกัดได้ให้ผู้ใช้ตรวจสอบและกดยืนยัน (Human-in-the-loop) ก่อนบันทึกลงฐานข้อมูล
*   **FR 2.4:** ระบบต้องสามารถสร้าง Push Notification แจ้งเตือนเมื่อใกล้ถึงวันกำหนดฉีดวัคซีนครั้งถัดไป

### Feature 3: Emergency SOS Blood Matchmaking
*   **FR 3.1:** ระบบต้องมีปุ่ม "SOS ขอเลือด" ที่เข้าถึงได้ง่ายจากหน้าแรก
*   **FR 3.2:** เมื่อกด SOS ผู้ใช้ต้องระบุชนิดสัตว์เลี้ยง, กรุ๊ปเลือดที่ต้องการ, และพิกัดโรงพยาบาลที่สัตว์เลี้ยงอยู่
*   **FR 3.3:** ระบบหลังบ้านต้องค้นหาสัตว์เลี้ยงในฐานข้อมูลที่มีกรุ๊ปเลือดตรงกัน น้ำหนักผ่านเกณฑ์ และเจ้าของอยู่ในรัศมี 15 กิโลเมตร
*   **FR 3.4:** ระบบต้องส่ง Push Notification ไปยังผู้ใช้ที่ตรงเงื่อนไข (Match) เพื่อขอความช่วยเหลือโดยทันที (Real-time Broadcast)

### Feature 4: Emergency Clinic Map
*   **FR 4.1:** ระบบต้องแสดงแผนที่พร้อมหมุดคลินิกและโรงพยาบาลสัตว์
*   **FR 4.2:** ระบบสามารถกรอง (Filter) เฉพาะโรงพยาบาลที่เปิด 24 ชั่วโมงได้
*   **FR 4.3:** ผู้ใช้สามารถกดปุ่มเพื่อโทรออกหรือนำทางไปยังพิกัดนั้นได้ทันที

---

## 4. Non-Functional Requirements

### 4.1 Performance & Concurrency
*   **NFR 1.1:** การตอบสนองของ API ทั่วไปต้องไม่เกิน 200ms
*   **NFR 1.2:** ระบบ SOS ต้องรองรับ High Concurrency ได้ โดยกระบวนการ Matchmaking และ Broadcast จะต้องทำงานผ่าน Message Queue (Cloudflare Queues) เพื่อป้องกัน API Timeout

### 4.2 Reliability & Availability
*   **NFR 2.1:** ระบบต้องมี Uptime 99.9% (อาศัยสถาปัตยกรรม Global Edge ของ Cloudflare)
*   **NFR 2.2:** ข้อมูลภาพถ่ายสมุดวัคซีนต้องถูกเก็บอย่างปลอดภัยบน Object Storage (R2)

### 4.3 Security & Privacy
*   **NFR 3.1:** การเรียกใช้งาน API ทั้งหมดต้องผ่าน HTTPS และมีการตรวจสอบ Token Auth
*   **NFR 3.2:** ข้อมูลพิกัดผู้ใช้และข้อมูลสัตว์เลี้ยงต้องได้รับการเข้ารหัส (Data in transit / Data at rest) และเป็นไปตามข้อกำหนด PDPA