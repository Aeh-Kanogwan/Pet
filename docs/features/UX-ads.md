# UX — Pet Product Ads / Marketplace

ฟีเจอร์รวมประกาศสินค้าสัตว์ (ซื้อ-ขาย/ประกาศ) ให้เข้ากับ Organic CI เดิม
อ้างอิง token/คอมโพเนนต์จาก `styles.css` — ไม่สร้างสไตล์ใหม่ถ้าของเดิมใช้ได้

## Screen inventory (3 จอใหม่)
| id | data-tab / data-nav | บทบาท |
|---|---|---|
| `screen-market` | `market` | หน้ารวมประกาศ (grid + หมวด + ค้นหา/กรอง) |
| `screen-market-detail` | `` (ว่าง, เปิดจาก card) | รายละเอียดสินค้า |
| `screen-market-post` | `` (ว่าง, เปิดจากปุ่ม +) | ลงประกาศ (ฟอร์ม + อัปโหลดรูป) |

> overlay (ไม่นับเป็นจอ): `filter sheet` (bottom sheet reuse `.map-sheet` pattern)

---

## User Flow
```
[bottom nav: ตลาด] ──► screen-market
   ├─ แตะการ์ดสินค้า ──► screen-market-detail ──► [ติดต่อผู้ขาย]=chat/โทร (toast จำลอง)
   ├─ แตะชิปหมวด/ค้นหา ──► กรอง grid ในจอเดิม
   ├─ แตะ filter ──► filter sheet ──► ใช้ตัวกรอง ──► ปิด sheet
   └─ ปุ่ม + (ลอยมุมล่างขวา) ──► screen-market-post ──► [เผยแพร่] ──► toast + กลับ market
```
back เสมอกลับจุดก่อนหน้า (icon-btn chevron-left ซ้ายบน `page-head`)

---

## Wireframe

### 1) screen-market (รวมประกาศ)
โครง `.screen-scroll` + `.scroll-pad` ปิดท้าย
- **Header** (`.page-head`): `page-title` = "ตลาดสัตว์เลี้ยง" + `icon-btn` ขวา (ไอคอนถุง/รายการที่ถูกใจ)
- **Search bar**: reuse `.map-search` (การ์ดขาว radius 15, ไอคอนแว่นขยาย, placeholder "ค้นหาอาหาร ของเล่น อุปกรณ์…")
- **แถบหมวดหมู่** (แนวนอนเลื่อนได้): reuse `.map-filters` + `.filter-chip`
  - ชิป: ทั้งหมด · อาหาร · ของเล่น · อุปกรณ์ · กรูมมิ่ง · สุขภาพ · อื่น ๆ
  - active = `.filter-chip.active` (พื้น `--green`, ตัวขาว)
- **แถวสรุป** (ออปชัน): reuse `.result-summary` — "พบ 128 รายการ" (`.result-count` เขียว)
- **Grid สินค้า** 2 คอลัมน์: `.market-grid` (grid-template-columns:1fr 1fr; gap 11px) — เทียบ `.quick-grid`
  - การ์ด `.market-card` (bg `--card`, border `--line`, radius `--radius`, `--shadow-soft`):
    - รูปสินค้า `.market-thumb` (อัตราส่วน 1:1, radius 16 บน, bg `--green-soft` เป็น placeholder emoji เช่น 🦴🧸)
    - `badge` "ใหม่"/"ลดราคา" มุมซ้ายบนของรูป (reuse `.status-pill` เขียว/แดง)
    - เนื้อ: ชื่อสินค้า (font-weight 800, 2 บรรทัด clamp), **ราคา** `.price` (สี `--green-dk`, weight 900), แถวล่าง `.market-meta` = 📍ระยะทาง + ⭐เรตติ้ง (`--ink-soft`, 11.5px)
- **FAB ลงประกาศ**: `.fab` ปุ่มกลมลอยมุมล่างขวา (เหนือ bottom nav ~72px) พื้น `--green`, ไอคอน +, `--shadow` — onclick เปิด `screen-market-post`

**States**
- loading: skeleton การ์ด (บล็อกสีเทา `--line` + shimmer) 6 ใบ
- empty (กรองแล้วไม่พบ): ไอคอน 🔍 + "ไม่พบสินค้าที่ตรงกับตัวกรอง" + ปุ่ม `.btn-outline` "ล้างตัวกรอง"
- error โหลดไม่ได้: การ์ดกลาง + ปุ่ม "ลองใหม่" (`.btn-outline`)

### filter sheet (overlay)
reuse `.map-sheet` (radius-lg บน, `.sheet-handle`)
- ช่วงราคา (min/max `.field` แบบ two-col), หมวด (chip-row), ระยะทาง (`.radius-chip` 5/10/20 กม. reuse), สภาพสินค้า (มือ1/มือ2 = `.type-chip`), เรียงลำดับ (ล่าสุด/ราคาต่ำ-สูง)
- ปุ่มล่าง: `.btn-ghost` "รีเซ็ต" + `.btn-primary` "ดูผลลัพธ์ (N)"

### 2) screen-market-detail (รายละเอียด)
- **Header**: `icon-btn` back + `page-title` (ว่างหรือชื่อย่อ) + `icon-btn` แชร์/บันทึก ขวา
- **แกลเลอรีรูป**: `.market-gallery` เต็มความกว้าง อัตราส่วน 1:1 หรือ 4:3, มุมล่างมี dot indicator; placeholder emoji ใหญ่บน `--green-soft`→`--brown-soft` gradient (เทียบ `.ocr-frame`)
- **บล็อกราคา+ชื่อ**: ชื่อสินค้า (20px/900) + `.price` ใหญ่ (`--green-dk`) + `.status-pill` สภาพ/หมวด
- **การ์ดผู้ขาย** `.seller-card` (reuse layout `.mini-passport`): avatar + ชื่อร้าน/เจ้าของ + ⭐เรตติ้ง + badge "ยืนยันแล้ว" (reuse `.badge.verified` แต่บนพื้นขาว → ใช้ `.dr-badge`) + `.mini-link` "ดูร้าน"
- **รายละเอียด**: `.section-title` "รายละเอียดสินค้า" + ข้อความ; สเปกแบบ `.info-list`/`.info-row` (แบรนด์, ขนาด, เหมาะกับ: สุนัข/แมว, สภาพ)
- **ระยะทาง/ที่ตั้ง**: reuse `.loc-card` (ไอคอนพิน + ชื่อย่าน + `.mini-link` "ดูแผนที่")
- **Sticky action bar** (ล่าง, นอก scroll เหมือน `.sos-flow-footer`): `.btn-outline` "แชท" + `.btn-primary` "ติดต่อผู้ขาย" (ไอคอนโทร)

**States**: สินค้าถูกขายแล้ว → overlay จาง + `.status-pill.over` "ขายแล้ว" + ปิดปุ่มติดต่อ (disabled)

### 3) screen-market-post (ลงประกาศ)
โครง `.screen-scroll` + footer sticky
- **Header**: back + `page-title` "ลงประกาศขาย"
- **อัปโหลดรูป** `.upload-grid` (grid 3 คอลัมน์): ช่องแรก `.upload-tile` (border dashed `--line` reuse สไตล์ `.ghost-link`, ไอคอนกล้อง + "เพิ่มรูป 0/6"); รูปที่เพิ่มแล้วเป็น `.upload-thumb` มีปุ่ม × มุมขวาบน (สี `--danger`)
- **ฟอร์ม** (ใช้ `.field-label` + `.field` เดิมทุกช่อง):
  - ชื่อสินค้า (`.field` text)
  - หมวดหมู่ (`.select-wrap`+`select.field`)
  - ราคา (`.field` number, two-col คู่กับ "ต่อรองได้" checkbox-row)
  - สภาพ: `.chip-row` + `.type-chip` (ใหม่ / มือสอง)
  - เหมาะกับ: `.chip-row` (🐕 สุนัข / 🐈 แมว / ทั้งคู่) — reuse pattern จาก onboarding
  - รายละเอียด (`textarea.field` rows 4)
  - ที่ตั้ง/ย่าน (`.loc-card` reuse — ใช้ตำแหน่งปัจจุบัน + `.mini-link` "เปลี่ยน")
- **Footer sticky**: `.btn-primary.full` "เผยแพร่ประกาศ" → validate → `toast('เผยแพร่ประกาศแล้ว ✓')` → `go('market')`

**States**: validate error → `.field` border `--danger` + ข้อความเล็กใต้ช่อง (สี `--danger`); กำลังอัปโหลด → ปุ่ม disabled "กำลังเผยแพร่…"

---

## Component ใหม่ (ต้องเพิ่มใน CSS)
| class | อ้างอิง/เทียบเดิม |
|---|---|
| `.market-grid` | เทียบ `.quick-grid` (2 คอลัมน์) |
| `.market-card`, `.market-thumb`, `.price`, `.market-meta` | การ์ดใหม่ ใช้ token card/line/shadow-soft |
| `.fab` | ปุ่มกลมลอย — พื้น `--green`, `--shadow`, ไอคอน + |
| `.market-gallery` + dot indicator | เทียบ `.ocr-frame` gradient |
| `.seller-card` | reuse layout `.mini-passport` |
| `.upload-grid`, `.upload-tile`, `.upload-thumb` | tile ใช้ dashed border สไตล์ `.ghost-link` |
| filter sheet | reuse `.map-sheet` + `.sheet-handle` |

## Mapping สี/สถานะ
- ราคา, ปุ่มหลัก, badge ยืนยัน → `--green` / `--green-dk` / `--green-soft`
- หมวด "ลดราคา"/ปุ่มลบรูป/ขายแล้ว → `--danger` / `--danger-soft`
- badge "ใหม่" → `--green-soft`; แท็กหมวดอบอุ่น (กรูมมิ่ง/ของเล่น) เลือกใช้ `--brown-soft` ได้
- ระยะทาง/เรตติ้งรอง → `--ink-soft`; ดาว → `--warn` (`.star` เดิม)
- radius การ์ด `--radius`; รูป thumb 16px; เงา `--shadow-soft`

## a11y / responsive
- grid 2 คอลัมน์คงที่ในกรอบ 390px; การ์ดต้องมี `alt`/aria-label ชื่อสินค้า+ราคา
- FAB มี `aria-label="ลงประกาศขาย"`; ปุ่ม × ลบรูปมี aria-label
- ชิปหมวด/ฟิลเตอร์เป็น `role=tab`/button, สถานะ active สื่อด้วยสี + `aria-selected`
- แตะเป้าหมาย ≥ 44px; ราคาห้ามพึ่งสีอย่างเดียว (มี label "ราคา"/สัญลักษณ์ ฿)
