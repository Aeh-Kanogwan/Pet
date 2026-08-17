# Guardrails ที่ต้อง Implement — 3 ฟีเจอร์ใหม่
**Pet Health Passport & Emergency Hub — Marketplace/โฆษณา, ไดอารี่, Social Feed (UGC)**

- เวอร์ชัน: 0.3 (verify V7-V10: ปรับ G-NO-FACE/G-NTD ตามตัวบทลิขสิทธิ์ 2565 + นิยาม biometric 2026-08-17)
- วันที่จัดทำ: 2026-08-17
- คู่กับ: `features-legal-risk-register.md`
- ต่อยอดจาก: `DPIA-Checklist.md`, `PDPA-Gap-Analysis.md`, `Consent-and-Privacy-Notice-Draft.md`, `Data-Retention-Policy.md`

> ⚠️ **ข้อจำกัดความรับผิด:** รายการ guardrail นี้เป็นข้อเสนอเชิงความรู้ทั่วไปเพื่อลดความเสี่ยง **ไม่ใช่คำปรึกษากฎหมายผูกพัน** เอกสารกฎหมาย (ToS/Content Policy/notice-and-takedown flow) ต้องให้ **ทนายที่มีใบอนุญาตในประเทศไทย** ตรวจร่างจริงก่อนใช้ และ verify ประกาศลำดับรองฉบับล่าสุด
>
> **ความหมายป้ายกำกับ:**
> - **[GO-LIVE GATE]** = ต้องเสร็จและทำงานจริงก่อนเปิดฟีเจอร์ ห้ามยืดหยุ่น
> - **[GATE-PAY]** = บล็อกเฉพาะเมื่อจะเปิด "การชำระเงินในแอป" (เฟส 1 โฆษณาอย่างเดียวไม่ติด)
> - **P1** = ทำระยะสั้นหลังเปิด · **P2** = ปรับปรุงต่อเนื่อง

---

## หมวด A — เอกสาร/นโยบาย (Legal Documents)

| รหัส | Guardrail | ครอบฟีเจอร์ | รายละเอียดที่ต้อง implement | ระดับ |
|---|---|---|---|---|
| **G-TOS** | Terms of Service (ข้อกำหนดการใช้งาน) | 1,2,3 | ระบุบทบาทแพลตฟอร์มเป็น **"ตัวกลาง/พื้นที่โฆษณา" ไม่ใช่คู่สัญญาซื้อขาย**, ไม่รับประกันสินค้า/สรรพคุณ/เนื้อหา, ผู้ขาย/ผู้โพสต์รับผิดชอบเนื้อหาตนเอง (indemnity), กำหนดอายุขั้นต่ำ, ผู้ใช้กด accept + เก็บ log เวอร์ชัน/เวลา | **[GO-LIVE GATE]** |
| **G-CP** | Content Policy / Community Guidelines | 2,3 | ห้ามชัดเจน: หมิ่นประมาท, ทารุณสัตว์, ขายยาสัตว์/ยาอันตราย, สัตว์ป่าคุ้มครอง/สัตว์มีชีวิต, ของปลอม, ละเมิดลิขสิทธิ์, เนื้อหาผิด ม.14 | **[GO-LIVE GATE]** |
| **G-SP** | Seller Policy | 1 | บังคับกรอกข้อมูลผู้ขาย+สินค้า+ราคาตามประกาศ สคบ.; ห้ามคำโฆษณาสรรพคุณรักษาโรค; ต้องมีเลขทะเบียนอาหารสัตว์/อย. เมื่อเข้าข่าย; **การโฆษณาอาหารสัตว์ควบคุมเฉพาะต้องมีใบอนุญาตโฆษณาก่อน** (✅ กฎกระทรวง การโฆษณาอาหารสัตว์ฯ พ.ศ.2560) | **[GO-LIVE GATE]** |
| **G-DISC** | Disclaimer (โฆษณา + การแพทย์) | 1,2,3 | ทุกลิสต์: "ข้อมูลจากผู้ขาย แพลตฟอร์มไม่รับรองความถูกต้อง/สรรพคุณ" · ฟีด/ไดอารี่: "เนื้อหาไม่ใช่คำวินิจฉัยทางสัตวแพทย์ โปรดปรึกษาสัตวแพทย์" | **[GO-LIVE GATE]** |
| **G-PRIV** | อัปเดต Privacy Notice (ต่อจาก `Consent-and-Privacy-Notice-Draft.md`) | 1,2,3 | เพิ่ม: บทบาท controller ของ UGC, ad partner + cross-border ad platform, marketing/targeting, retention ของโพสต์ที่ลบ | **[GO-LIVE GATE]** |
| **G-ROPA** | อัปเดต RoPA (ทะเบียนกิจกรรมประมวลผล) | 1,2,3 | เพิ่ม 3 วัตถุประสงค์ใหม่ + role controller/processor ของแต่ละ partner | P1 |

---

## หมวด B — ความรับผิดตัวกลาง / Safe Harbor (พ.ร.บ.คอมพิวเตอร์)

| รหัส | Guardrail | ครอบฟีเจอร์ | รายละเอียด | ระดับ |
|---|---|---|---|---|
| **G-LOG90** | เก็บ log จราจรคอมพิวเตอร์ **≥ 90 วัน** (พ.ร.บ.คอมพ์ ม.26) | 3 | ✅ ยืนยันแล้ว: เก็บไม่น้อยกว่า 90 วัน + **ต้องรองรับคำสั่งเจ้าหน้าที่ให้เก็บถึง 2 ปี**; เก็บปลอดภัย ป้องกันแก้ไข — **หน้าที่ตามกฎหมายโดยตรง ไม่ใช่ทางเลือก** | **[GO-LIVE GATE]** |
| **G-NTD** | Notice-and-Takedown flow (พ.ร.บ.คอมพ์ ม.15 + ประกาศกระทรวงดิจิทัลฯ 2562; + **พ.ร.บ.ลิขสิทธิ์ (ฉบับ 5) 2565 ม.43/1-43/8**) | 1,2,3 | แบบฟอร์มแจ้ง, ผู้รับผิดชอบ, timestamp, บันทึกการดำเนินการ, **SLA ปลดเนื้อหาผิดกฎหมายภายใน 24 ชม. หลังได้รับแจ้ง** (✅ ประกาศ 2562 ตัดขั้นตอนโต้แย้ง); **สำหรับลิขสิทธิ์: ลบได้ทันทีเมื่อเจ้าของลิขสิทธิ์แจ้ง โดยไม่ต้องรอคำสั่งศาล** (✅ ฉบับ 2565) — ปฏิบัติครบ = safe harbor ทั้ง 2 กฎหมาย | **[GO-LIVE GATE]** |
| **G-RPT** | ปุ่ม Report ทุกโพสต์/คอมเมนต์/ลิสต์ + คิว moderator + SLA + **ช่องขอลบสำหรับ non-user** | 1,2,3 | หน้า public "report this content / request removal" ให้บุคคลที่สาม (ครอบ F3-14) | **[GO-LIVE GATE]** |
| **G-MOD** | Content Moderation (ทีม/เครื่องมือ + SLA) | 3 | คิวตรวจเนื้อหา real-time สำหรับทารุณสัตว์/หมิ่นประมาท/ผิดกฎหมาย | **[GO-LIVE GATE]** |
| **G-BL** | Keyword/Category Blocklist + review | 1,3 | บล็อก/ตรวจ: "ยา","รักษา","หาย 100%", ชื่อสัตว์ป่าคุ้มครอง, คำขายสัตว์มีชีวิต, กันหมวดอาหาร/ยาคน; **ห้ามลิสต์ยาสัตว์ที่ต้องมีใบอนุญาต + ห้ามซื้อขายสัตว์มีชีวิตในเฟสแรก** | **[GO-LIVE GATE]** |

---

## หมวด C — PDPA / ข้อมูลส่วนบุคคล (ต่อจากฐานเดิม)

| รหัส | Guardrail | ครอบฟีเจอร์ | รายละเอียด | ระดับ |
|---|---|---|---|---|
| **G-EXIF** | EXIF/metadata stripping อัตโนมัติตอน upload | 3 | Worker ลบ GPS/geotag/device metadata ก่อนเก็บ R2 — **บังคับ ไม่ให้ opt-out** (ครอบ F3-10) | **[GO-LIVE GATE]** |
| **G-CONSENT-IMG** | Consent/คำเตือนตอนอัปโหลดรูปคน | 3 | checkbox "รูปนี้มีบุคคลอื่น/คุณได้รับความยินยอมแล้ว" + ข้อความรับผิดชอบ (ครอบ F3-09/F3-15) | **[GO-LIVE GATE]** |
| **G-NO-FACE** | ปิด face recognition / auto face-tag | 3 | **มาตรการหลักที่กันไม่ให้เข้าข้อมูลอ่อนไหว ม.26**: ภาพใบหน้าดิบไม่ถือ biometric จนกว่าจะทำ template/จดจำใบหน้า → ไม่ทำ face recognition = ไม่ต้องหาฐาน ม.26. แนะนำ **ไม่ทำเลยในเฟสแรก** (ภาพยังเป็นข้อมูลส่วนบุคคลทั่วไปที่คุมด้วย G-CONSENT-IMG/G-EXIF) | **[GO-LIVE GATE]** |
| **G-AGE** | Age-gate + flow consent ผู้ปกครอง (ม.20) | 2,3 | เก็บ/ยืนยันอายุตอนสมัคร; ต่ำกว่าเกณฑ์ → flow consent ผู้ปกครอง; จำกัดโพสต์สาธารณะสำหรับผู้เยาว์ | **[GO-LIVE GATE]** |
| **G-VIS** | Default visibility = private / จำกัด (ไม่ public) | 2,3 | ไดอารี่ default = private (เฉพาะเจ้าของ) hard-coded; โพสต์ฟีด default = friends/limited; เปลี่ยนเป็น share ต้องกดยืนยัน + คำเตือน | **[GO-LIVE GATE]** |
| **G-DEL-CASCADE** | สิทธิลบครอบ re-share/สตอรี่/cache/CDN | 3 | ออกแบบ data model ให้ share อ้าง **reference** ไม่ copy; ลบต้นโพสต์ → cascade ลบสำเนา (ครอบ F3-13) | **[GO-LIVE GATE]** |
| **G-ENC** | Encryption at rest (ไดอารี่/UGC) | 2,3 | เข้ารหัส R2/D1 + แยก key (สอดคล้อง NFR + ฐานเดิม) | **[GO-LIVE GATE]** |
| **G-ACL** | Access control + audit log (จำกัด admin) | 2,3 | admin เข้าไดอารี่ไม่ได้ default; ถ้าต้องเข้า (support) → log + มีเหตุ | **[GO-LIVE GATE]** |
| **G-DSAR-UGC** | ขยาย DSAR endpoints เดิมให้ครอบ UGC + non-user | 1,2,3 | export/delete ครอบโพสต์/คอมเมนต์/ไดอารี่/รูป R2; รองรับคำขอลบจาก non-user | P1 |
| **G-COOKIE** | Cookie/Tag consent gate ที่ edge | 1 | บล็อกโหลด ad/analytics SDK จนกว่าจะยินยอม; แยก necessary vs marketing (ครอบ F1-10) | **[GO-LIVE GATE]** (เมื่อเปิดโฆษณา) |
| **G-CONSENT-ADS** | Consent record แยกสำหรับโฆษณา | 1 | เพิ่ม purpose: `marketing_personalization`, `ad_targeting`, `share_to_partners` แต่ละอันถอนอิสระ, **default = off**, ถอนง่ายเท่า opt-in; ส่งเฉพาะ segment aggregate/pseudonymize | **[GO-LIVE GATE]** (เมื่อเปิดโฆษณา personalization) |
| **G-DPA-ADS** | DPA/data-sharing agreement กับ ad/marketplace partner | 1 | ระบุ role (controller/processor) + cross-border ม.28/29 ในทะเบียน RoPA | **[GO-LIVE GATE]** (เมื่อเปิดแชร์ข้อมูล) |
| **G-TAG** | Tag ต้องให้ผู้ถูก tag ยืนยัน/ถอด tag ได้ | 3 | (ครอบ F3-16) | P1 |
| **G-DPIA-UGC** | DPIA เพิ่มเฉพาะ UGC + Ads (profiling) | 1,3 | ต่อจาก `DPIA-Checklist.md` เดิม — เข้าเกณฑ์ high-risk (จำนวนมาก/biometric/ผู้เยาว์) | **[GO-LIVE GATE]** |

---

## หมวด D — การเงิน (เฉพาะเมื่อจะเปิด Payment ในแอป — เฟส 1 ไม่ติด)

| รหัส | Guardrail | รายละเอียด | ระดับ |
|---|---|---|---|
| **G-PSP** | ใช้ PSP/gateway ที่มีใบอนุญาต ธปท. + settle **ตรงเข้าบัญชีผู้ขาย** | บริษัทไม่เป็นคู่สัญญาถือเงิน; ถ้าต้องการ escrow ใช้ escrow-as-a-service ของผู้มีใบอนุญาต | **[GATE-PAY]** |
| **G-NO-HOLD** | ห้ามเงินค่าสินค้าเข้าบัญชีบริษัทเป็นทางผ่าน + ห้ามสร้าง wallet/เครดิตเติมเงิน | จนกว่าประเมิน e-money/รับชำระแทนเสร็จ | **[GATE-PAY]** |
| **G-KYC** | KYC/KYB ผู้ขายเต็มรูปแบบก่อนรับเงิน + คัดกรองสินค้าต้องห้าม | ต่อยอด Marketplace Seller KYC เดิม; ต้องทำ DPIA ก่อน | **[GATE-PAY]** (KYC พื้นฐานเพื่อกัน scam = P1 แม้เฟส 1) |
| **G-AML** | AML/CDD program (sanction screening, บัญชีม้า pattern, STR) | เมื่อมี flow เงิน | **[GATE-PAY]** |
| **G-PAY-VERIFY** | ยืนยันโครงสร้างเงินไม่เข้าข่ายต้องขอใบอนุญาต ธปท. (ตรวจกับ ธปท./ทนาย) | ห้ามเปิด payment จนผ่าน | **[GATE-PAY]** |

---

## สรุปสิ่งที่ต้องมี "ก่อนเปิดแต่ละฟีเจอร์" (Go-Live Gate Checklist)

**ฟีเจอร์ 2 ไดอารี่ (เสี่ยงต่ำ — launch ได้ก่อน):**
- [ ] G-VIS (default private) · G-ENC · G-ACL · G-TOS · G-DISC

**ฟีเจอร์ 1 ลิสต์สินค้า/โฆษณา (จำกัดหมวด):**
- [ ] G-TOS · G-SP · G-DISC · G-BL (ห้ามยา/สรรพคุณ/สัตว์มีชีวิต) · G-RPT
- [ ] (ถ้าเปิด personalization) G-COOKIE · G-CONSENT-ADS · G-DPA-ADS
- [ ] (เฟส 1 ไม่แตะเงิน → ไม่ติด GATE-PAY)

**ฟีเจอร์ 3 Social Feed/UGC (เสี่ยงสูงสุด — เปิดหลังสุด):**
- [ ] G-LOG90 · G-NTD · G-RPT · G-MOD · G-BL · G-CP
- [ ] G-EXIF · G-CONSENT-IMG · G-NO-FACE · G-AGE · G-VIS · G-DEL-CASCADE
- [ ] G-ENC · G-ACL · G-DPIA-UGC

---

## ลำดับ Launch ที่แนะนำ (phased)
1. **ไดอารี่ส่วนตัว** (ความเสี่ยงต่ำสุด — anchor feature)
2. **ลิสต์สินค้าจำกัดหมวด** (อาหาร/อาหารเสริมมีทะเบียน + อุปกรณ์ — **ยังไม่แตะเงิน**)
3. **Social feed** พร้อม moderation เข้ม (จำกัดสตอรี่/แชร์ภายนอกช่วงแรก)
4. **[เฟส 2]** transaction (ผ่าน PSP) + หมวดยา — เมื่อ compliance ครบ

## ฟีเจอร์ที่ควรเลื่อน/จำกัดขอบเขต
- **ยาสัตว์/ยาอันตราย/วัตถุอันตราย** → เลื่อนออกจากเฟสแรก (ตัดความเสี่ยงอาญาหนักสุด)
- **ซื้อขายสัตว์มีชีวิต** → เลื่อน/ห้ามเฟสแรก (ปิดช่องสัตว์ป่าคุ้มครองเด็ดขาด)
- **Escrow/wallet เอง** → ไม่แนะนำ ใช้ PSP แทน
- **Face recognition/auto-tag** → ไม่ทำในเฟสแรก
- **Transaction ในแอป** → เฟส 2 พร้อมประเมินตลาดแบบตรง + ใบอนุญาต ธปท.

---

> เอกสารนี้เป็นความรู้ทั่วไป **ไม่ใช่คำปรึกษากฎหมายที่มีผลผูกพัน** โปรด **ตรวจสอบกับทนายความที่มีใบอนุญาตในประเทศไทย** ตรวจร่างเอกสารกฎหมายและ flow จริง และ verify ประกาศลำดับรองฉบับล่าสุดก่อน go-live
