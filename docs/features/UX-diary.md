# UX — Owner Diary (ไดอารี่เจ้าของ)

บันทึกไดอารี่ต่อสัตว์เลี้ยงแต่ละตัว (ข้อความ + รูป + อารมณ์/mood + วันที่)
ผูกกับ pet ตัวปัจจุบัน (เชื่อมจาก passport/home) — โทน warmth ใช้ `--brown` ได้มากกว่าฟีเจอร์อื่น

## Screen inventory (2 จอหลัก + 1 ออปชัน)
| id | data-tab | บทบาท |
|---|---|---|
| `screen-diary` | `diary` (ถ้าเข้า nav) หรือว่าง | timeline ไดอารี่ต่อสัตว์เลี้ยง |
| `screen-diary-write` | `` (เปิดจากปุ่ม +) | เขียน entry ใหม่ (ข้อความ+รูป+mood+วันที่) |
| `screen-diary-entry` *(ออปชัน)* | `` | ดู entry เดี่ยวแบบเต็ม (ถ้าไม่ทำ ให้ card ขยายในหน้า timeline แทน) |

> เข้าถึงจาก: quick-grid หน้า home, ปุ่มบน passport, และ More hub

---

## User Flow
```
[home quick-grid / passport / More] ──► screen-diary (timeline ของสัตว์ตัวที่เลือก)
   ├─ สลับสัตว์เลี้ยง (ถ้ามีหลายตัว) ──► pet switcher ด้านบน กรอง timeline
   ├─ แตะ entry ──► screen-diary-entry (หรือขยาย inline)
   └─ ปุ่ม + ──► screen-diary-write ──► [บันทึก] ──► toast + กลับ diary (entry ใหม่โผล่บนสุด)
```

---

## Wireframe

### 1) screen-diary (timeline)
โครง `.screen-scroll` + `.scroll-pad`
- **Header** (`.page-head`): `page-title` "ไดอารี่" + `icon-btn` ขวา (ปฏิทิน/ฟิลเตอร์เดือน)
- **Pet switcher** (บนสุด, เลื่อนแนวนอน): reuse `.map-filters` + ชิปทรงกลม — avatar เล็ก + ชื่อสัตว์; active = วงแหวนเขียว (reuse `.avatar-ring`). ถ้ามีตัวเดียวแสดงเป็นการ์ดสรุปแทน (reuse `.mini-passport`)
- **แถบสรุปเดือน** (ออปชัน): `.result-summary` — "12 บันทึก · สิงหาคม 2569"
- **Timeline entries**: reuse โครง `.timeline` + `.tl-item` + เส้นแนวตั้ง `::before` เดิม
  - `.tl-marker` = **emoji อารมณ์** ของ entry แทนไอคอน (มี ring `--cream` เดิม); สีวงตาม mood (ดูตาราง mood)
  - `.tl-body` (`.card` + `.shadow-soft`):
    - `.tl-top`: วันที่ (strong) + `.status-pill` แสดง mood label (เช่น "มีความสุข")
    - ข้อความไดอารี่ (clamp 3 บรรทัดในลิสต์)
    - **แถบรูป** `.diary-photos` (ถ้ามี): thumb 1–3 รูปแนวนอน radius 12, เกินแสดง "+N"
    - meta ล่าง: 🕑 เวลา + tag (เช่น #อาบน้ำ #เที่ยว) `--ink-soft`
- **FAB +**: reuse `.fab` (จาก market) พื้น `--green`, ลอยมุมล่างขวา → `screen-diary-write`

**States**
- empty (ยังไม่มีบันทึก): ไอคอน 📔 + "เริ่มบันทึกความทรงจำแรกของ <ชื่อสัตว์>" + `.btn-primary` "เขียนบันทึกแรก"
- loading: skeleton `.tl-item` 3 อัน
- error: การ์ด + ปุ่ม "ลองใหม่"

### 2) screen-diary-write (เขียน entry)
โครง `.screen-scroll` + footer sticky (เทียบ `.ob-footer`)
- **Header**: `icon-btn` back (× หรือ chevron) + `page-title` "บันทึกใหม่"
- **Mood picker** (เด่นบนสุด) `.mood-picker`: แถว emoji 5 อารมณ์เลือกได้ 1 (reuse logic `pickOne`)
  - 😄 มีความสุข / 🙂 ปกติ / 😔 เศร้า / 😣 ป่วย-ไม่สบาย / 😴 เหนื่อย
  - ปุ่มแต่ละอัน `.mood-chip` (วงกลม/มน, active = border+bg ตาม mapping mood ด้านล่าง)
- **วันที่-เวลา**: `.field` type date (+ time ออปชัน) — default วันนี้; `.field-label` "วันที่"
- **ข้อความ**: `textarea.field` rows 6, placeholder "วันนี้ <ชื่อสัตว์> เป็นยังไงบ้าง…"
- **แนบรูป**: reuse `.upload-grid` + `.upload-tile` (จาก market spec) — สูงสุด 6 รูป
- **Tag** (ออปชัน): `.chip-row` เลือกหลายอันได้ (อาบน้ำ / เที่ยว / อาหาร / หาหมอ / เล่น) — multi-select (ต่างจาก pickOne)
- **Footer sticky**: `.btn-primary.full` "บันทึก" → ต้องมีอย่างน้อย mood หรือข้อความ → `toast('บันทึกไดอารี่แล้ว ✓')` → `go('diary')`

**States**: ปุ่มบันทึก disabled ถ้าว่างทั้งหมด; กำลังอัปโหลดรูป → tile แสดง spinner

### 3) screen-diary-entry (ออปชัน — ดูเต็ม)
- Header back + วันที่ + `icon-btn` เมนู (แก้ไข/ลบ)
- mood ใหญ่ + label, ข้อความเต็ม, แกลเลอรีรูปเต็มความกว้าง (เทียบ `.market-gallery`), tags
- ล่าง: `.btn-outline` "แก้ไข" + `icon-btn` ลบ (`--danger`)

---

## Component ใหม่
| class | อ้างอิง |
|---|---|
| `.mood-picker`, `.mood-chip` | ใช้ pattern `.type-chip`/`pickOne`; วงกลม emoji ใหญ่ |
| `.diary-photos` (thumb strip + "+N") | thumb radius 12 บน `--green-soft` |
| pet switcher chips | reuse `.map-filters` + `.avatar-ring` |
| `.fab`, `.upload-grid` | **reuse จาก UX-ads** (อย่านิยามซ้ำ) |
| timeline entry | reuse `.timeline`/`.tl-*` เดิม (แค่ marker เป็น emoji) |

## Mapping สี/สถานะ (mood → token)
| Mood | emoji | marker/chip color |
|---|---|---|
| มีความสุข | 😄 | `--green` / bg `--green-soft` |
| ปกติ | 🙂 | `--brown` / bg `--brown-soft` (โทนอบอุ่นเป็นกลาง) |
| เศร้า | 😔 | `--ink-soft` / bg `--line` |
| ป่วย/ไม่สบาย | 😣 | `--danger` / bg `--danger-soft` |
| เหนื่อย/ซึม | 😴 | `--warn` / bg `--warn-soft` |

- วันที่/เวลา/meta → `--ink-soft`; ปุ่มหลัก/บันทึก → `--green`; ปุ่มลบ → `--danger`
- radius การ์ด `--radius`; เงา `--shadow-soft`; ฟอนต์ `--font`
- โทนรวมของ diary เอนไป warmth (`--brown-soft` เป็นพื้น section header ได้) เพื่อแยกอารมณ์จากฟีเจอร์การแพทย์

## a11y / responsive
- mood chip ต้องมี text label ควบคู่ emoji (ไม่พึ่ง emoji อย่างเดียว) + `aria-pressed`
- date field ใช้ native `<input type=date>` เพื่อ a11y/keyboard
- timeline entry เป็น button/link มี aria-label "บันทึกวันที่ … อารมณ์ …"
- แตะเป้าหมาย ≥ 44px; รองรับ dark mode ผ่าน token อัตโนมัติ
