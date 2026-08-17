# UX — Social Feed (ชุมชนสัตว์เลี้ยง แบบ FB/IG)

ฟีดโพสต์ + แถบสตอรี่ + เขียนโพสต์ + ดูสตอรี่เต็มจอ ให้เข้ากับ Organic CI
เป็นปลายทาง **retention หลัก** ตามข้อเสนอ nav (bottom nav ช่อง "ชุมชน" = `feed`)

## Screen inventory (3 จอใหม่)
| id | data-tab / data-nav | บทบาท |
|---|---|---|
| `screen-feed` | `feed` | ฟีดโพสต์ + แถบสตอรี่ด้านบน |
| `screen-feed-compose` | `` (เปิดจาก +) | เขียนโพสต์ (ข้อความ+รูป) |
| `screen-story` | `` (fullscreen) | ดูสตอรี่แบบเต็มจอ |

> overlay (ไม่นับเป็นจอ): `comment sheet` (bottom sheet reuse `.map-sheet`)
> ออปชันภายหลัง: `screen-post-detail` (โพสต์เดี่ยว + คอมเมนต์เต็มหน้า) — เริ่มด้วย comment sheet ก่อนได้

---

## User Flow
```
[bottom nav: ชุมชน] ──► screen-feed
   ├─ แตะวงสตอรี่ ──► screen-story (เต็มจอ, auto-progress, แตะซ้าย/ขวาเปลี่ยน) ──► ปิด/จบ กลับ feed
   ├─ แตะ "สตอรี่ของคุณ" (วงแรก +) ──► เลือกรูป ──► โพสต์สตอรี่ (จำลอง)
   ├─ ปุ่มไลก์ ──► toggle หัวใจ (optimistic)
   ├─ ปุ่มคอมเมนต์ ──► comment sheet
   ├─ ปุ่มแชร์ ──► toast
   └─ FAB + / แถบ composer ด้านบน ──► screen-feed-compose ──► [โพสต์] ──► toast + กลับ feed (โพสต์ใหม่บนสุด)
```

---

## Wireframe

### 1) screen-feed (ฟีด + สตอรี่)
โครง `.screen-scroll` + `.scroll-pad`
- **Header** (`.page-head` sticky-ish): `page-title` "ชุมชน" + `icon-btn` ขวา (แจ้งเตือน/ข้อความ, มี dot สีแดง `--danger` เมื่อมีใหม่)
- **Story strip** (บนสุด, เลื่อนแนวนอน) `.story-strip`:
  - ช่องแรก "สตอรี่ของคุณ" = avatar + วงมี **badge +** มุมล่างขวา (พื้น `--green`)
  - ช่องอื่น `.story-item`: `.story-ring` (วงแหวน gradient เขียว `linear-gradient(135deg,var(--green-tint),var(--green))` เทียบ `.avatar-ring`) ครอบ avatar สัตว์ + ชื่อย่อใต้วง
  - สตอรี่ที่ดูแล้ว → วงแหวนเป็นสีเทา `--line` (ไม่ gradient)
- **Composer เปิดโพสต์** (การ์ดบางบนฟีด) `.composer-bar`: avatar เจ้าของ + ช่อง "แชร์เรื่องราวของ <สัตว์>…" (คลิกทั้งแถบ → `screen-feed-compose`) + ไอคอนรูปภาพ
- **Feed posts** `.feed-list`: การ์ดโพสต์ `.feed-post` (bg `--card`, radius `--radius`, `--shadow-soft`, mb 14):
  - **Head** `.post-head`: `.avatar-ring`+avatar สัตว์/เจ้าของ + [ชื่อสัตว์ (strong) · ชื่อเจ้าของเล็ก] + เวลาโพสต์ (`--ink-soft`) + `icon-btn` "…" (เมนู) ขวา
  - **Text**: ข้อความโพสต์ (clamp 4 บรรทัด + "ดูเพิ่มเติม")
  - **Media** `.post-media`: รูป 1 รูปเต็มกว้าง (radius 16) หรือ grid 2–4 รูป; placeholder emoji บน `--green-soft`
  - **Stat row** `.post-stats`: "❤️ 24 · 💬 8 · ↗ แชร์ 2" (`--ink-soft`, 12px)
  - **Action row** `.post-actions` (3 ปุ่มเท่ากัน, เส้นคั่นบน `--line`): ไลก์ / คอมเมนต์ / แชร์
    - ปุ่ม `.post-btn`: ไอคอน + label; **liked state** = ไอคอนหัวใจ fill `--danger` + ตัวอักษร `--danger`
- **FAB +** (reuse `.fab`) → `screen-feed-compose`

**States**
- loading: skeleton 2 การ์ดโพสต์ + story strip เป็นวงเทา
- empty: "ยังไม่มีโพสต์ในชุมชน — เริ่มแชร์เรื่องราวแรก" + `.btn-primary`
- like/comment = optimistic update; error โพสต์ = toast แดง + คงข้อความไว้ให้ลองใหม่

### 2) screen-feed-compose (เขียนโพสต์)
โครง `.screen-scroll` + footer sticky
- **Header**: `icon-btn` ปิด (×) ซ้าย + `page-title` "สร้างโพสต์" + `.btn-primary` เล็ก "โพสต์" ขวาบน (แทน footer ได้ หรือมีทั้งคู่)
- **แถวผู้โพสต์**: avatar + ชื่อเจ้าของ + selector "โพสต์ในนาม <สัตว์>" (`.select-wrap` ถ้ามีหลายตัว) + ตัวเลือกความเป็นส่วนตัว (สาธารณะ/เพื่อน — `.type-chip`)
- **ข้อความ**: `textarea.field` ไร้ขอบ ขยายอัตโนมัติ rows 5, placeholder "เล่าเรื่องราวของวันนี้…"
- **แนบรูป**: reuse `.upload-grid` + `.upload-tile` (จาก UX-ads)
- **แถบเครื่องมือ** `.compose-tools`: ปุ่มไอคอน เพิ่มรูป / อีโมจิ / แท็กสถานที่ (reuse `.loc-card` เมื่อเลือก) / แท็กสัตว์เลี้ยง
- **Footer sticky**: `.btn-primary.full` "โพสต์" → validate (มีข้อความหรือรูป) → `toast('โพสต์แล้ว ✓')` → `go('feed')`

### 3) screen-story (ดูสตอรี่เต็มจอ)
เต็ม viewport (เทียบ `#screen-alert` ที่เป็น fullscreen ไม่มี scroll)
- พื้นหลังดำ/รูปเต็มจอ (object-fit cover); ตัวอักษรขาว
- **Progress bars** บนสุด `.story-progress`: หลายแท่งเท่าจำนวนสตอรี่ในชุด, แท่ง active วิ่งเต็ม (เทียบ `.ob-progress-fill` animation width) auto 5 วิ/สตอรี่
- **Head** (ทับบน): avatar เล็ก + ชื่อสัตว์ + เวลา (ขาว, เงา) + `icon-btn.light` ปิด (×) ขวาบน (reuse `.alert-close`/`.icon-btn.light`)
- **โซนแตะ**: ครึ่งซ้าย = ย้อน, ครึ่งขวา = ถัดไป, กดค้าง = หยุดชั่วคราว
- **ล่าง**: ช่องตอบกลับ `.story-reply` (input โปร่งขอบขาว) + ปุ่มหัวใจ react
- จบชุด/ปัดขึ้น → กลับ `screen-feed`

**States**: กำลังโหลดรูป → progress ค้าง + spinner; ไม่มีสตอรี่เหลือ → ปิดอัตโนมัติ

### comment sheet (overlay)
reuse `.map-sheet` (radius-lg บน, `.sheet-handle`, drag ปิดได้)
- หัว: "ความคิดเห็น (N)"
- ลิสต์คอมเมนต์ `.comment-row`: avatar เล็ก + ฟอง `.comment-bubble` (bg `--green-soft` หรือ `--cream`, radius 16) มีชื่อ+ข้อความ + เวลา/ไลก์เล็กใต้ฟอง
- ล่าง sticky: avatar + `.field` "เขียนความคิดเห็น…" + ปุ่มส่ง (`--green`)

---

## Component ใหม่
| class | อ้างอิง |
|---|---|
| `.story-strip`, `.story-item`, `.story-ring` | ring reuse gradient จาก `.avatar-ring` |
| `.composer-bar` | การ์ดบาง ใช้ `--card`/`--line` |
| `.feed-post`, `.post-head`, `.post-media`, `.post-stats`, `.post-actions`, `.post-btn` | การ์ดใหม่ ใช้ token card/line/shadow-soft |
| `screen-story` + `.story-progress` + `.story-reply` | fullscreen เทียบ `#screen-alert`; progress เทียบ `.ob-progress` |
| comment sheet + `.comment-row` + `.comment-bubble` | reuse `.map-sheet` |
| `.fab`, `.upload-grid` | **reuse จาก UX-ads** |

## Mapping สี/สถานะ
- ไลก์ (liked) → หัวใจ fill `--danger` + label `--danger`; ยังไม่ไลก์ → outline `--ink-soft`
- วงสตอรี่ยังไม่ดู → gradient `--green-tint`→`--green`; ดูแล้ว → `--line`
- badge + (โพสต์สตอรี่ของคุณ) / ปุ่มโพสต์/ส่ง → `--green`
- dot แจ้งเตือนใหม่ → `--danger`
- ฟองคอมเมนต์ → `--green-soft`/`--cream`; เวลา/สถิติ → `--ink-soft`
- radius การ์ด `--radius`, รูป 16px; เงา `--shadow-soft`; story overlay ใช้ `--shadow-pop`
- fullscreen story: ตัวอักษรขาว + เงา (พื้นรูป) — เป็นข้อยกเว้นที่ hardcode ขาวได้ ตาม pattern `#screen-alert`

## a11y / responsive
- ปุ่ม like/comment/share มี `aria-label` + `aria-pressed` (ไลก์); count อ่านออกเสียงได้
- story auto-progress ต้องหยุดได้ (กดค้าง) และมีปุ่มปิดชัดเจน (respects reduce-motion: ปิด/ลด animation)
- รูปทุกใบมี alt; วิดีโอ/สตอรี่ไม่ autoplay เสียง
- comment sheet ดักโฟกัส (focus trap) และปิดด้วยปุ่ม/ปัดลง/Esc
- แตะเป้าหมาย ≥ 44px; รองรับ dark mode ผ่าน token
