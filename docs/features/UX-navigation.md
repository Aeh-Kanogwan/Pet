# UX — Navigation (ข้อเสนอปรับ Navigation รวม)

เอกสารนี้เป็นตัวคุมภาพรวมของ 3 ฟีเจอร์ใหม่ (Marketplace, Diary, Social Feed)
ให้เข้ากับโครงเดิมโดยไม่ทำลาย mission หลัก (Health Passport + Emergency Hub)

อ้างอิงกลไกจริง: `go(tab)` ใน `app.js` สลับ `.screen` ด้วย id `screen-<tab>`
และไฮไลต์ `.nav-item[data-nav=<tab>]` — ของใหม่ทุกจอต้องตั้ง id/`data-tab`/`data-nav` ให้ตรงแพตเทิร์นนี้

---

## 1. ปัญหา
Bottom nav ปัจจุบันเต็ม 5 ช่องแล้ว:
`หน้าหลัก(home) · Passport · [SOS center] · แผนที่(map) · บริจาค(donor)`

ฟีเจอร์ใหม่เพิ่มปลายทางหลัก 3 อัน (market, feed, diary) — ใส่เพิ่มตรง ๆ ไม่ได้

## 2. หลักการตัดสินใจ
- **SOS ต้องอยู่กลางเสมอ** (ปุ่มแดงลอย) — mission-critical, ห้ามแตะ
- แยกฟีเจอร์ตามความถี่ใช้งานจริง:
  - **ใช้ทุกวัน (retention):** home, social feed, marketplace → ควรอยู่ bottom nav
  - **ฉุกเฉิน (นาน ๆ ครั้งแต่วิกฤต):** SOS (center), map → ต้องเข้าถึงเร็วเสมอ
  - **นาน ๆ ครั้ง / ตั้งค่าครั้งเดียว:** passport (โชว์ที่คลินิก), donor (setup ครั้งเดียว), diary
- ของที่ถูกถอดจาก bottom nav ต้องมี **ทางเข้าสำรองอย่างน้อย 2 จุด** (quick-grid หน้า home + More hub) ห้ามหาย

## 3. ข้อเสนอหลัก (Recommended) — Feed-forward 5 ช่อง + More hub

| ช่อง | data-nav | ไอคอน (แนว) | หมายเหตุ |
|---|---|---|---|
| หน้าหลัก | `home` | บ้าน (เดิม) | ไม่เปลี่ยน |
| ชุมชน | `feed` | หัวใจ/คน (ใหม่) | Social Feed — ปลายทาง retention หลัก |
| **SOS** | `sos` | หยดเลือด (center) | ไม่เปลี่ยน |
| ตลาด | `market` | ถุงช้อป/แท็กราคา (ใหม่) | Marketplace |
| เพิ่มเติม | `more` | จุดสามจุด/กริด (ใหม่) | เปิด **screen-more** (hub) |

**สิ่งที่ย้ายเข้า More hub (`screen-more`):** Passport, สมุดสุขภาพ, ไดอารี่, เป็นผู้บริจาค, คลินิกฉุกเฉิน(แผนที่), ตั้งค่า/โปรไฟล์, ธีมสว่าง-มืด

**เหตุผล:** home ยังมีปุ่ม SOS เด่นและ quick-grid (map/healthbook/donor/diary) → emergency ไม่หาย;
feed + market ได้พื้นที่ daily-use; passport/donor เป็น task นาน ๆ ครั้ง ย้ายเข้า More ได้โดยไม่กระทบ

> ทางเข้าเสริมที่ต้องคงไว้: pet-hero card บน home ยัง `go('passport')`; SOS flow และ quick-grid ยังลิงก์ map; quick-grid เพิ่มปุ่ม "ไดอารี่" และ "ตลาด"

## 4. ข้อเสนอสำรอง (Conservative) — คงของเดิม + More เดียวรวมของใหม่
ถ้าทีมกังวลว่าถอด passport/map/donor ออกจาก nav แรงเกินไป:

| ช่อง | data-nav | หมายเหตุ |
|---|---|---|
| หน้าหลัก | `home` | เดิม |
| Passport | `passport` | เดิม |
| **SOS** | `sos` | center เดิม |
| แผนที่ | `map` | เดิม |
| เพิ่มเติม | `more` | **แทนที่ "บริจาค"** — hub รวม: ชุมชน(feed), ตลาด(market), ไดอารี่, เป็นผู้บริจาค |

ข้อเสีย: feed/market ถูกฝังหลัง More → engagement ต่ำกว่า เหมาะถ้ายัง prioritize emergency identity มากกว่าโซเชียล

**คำแนะนำ:** เริ่มด้วยข้อเสนอหลัก (Feed-forward) เพราะโจทย์คือ "Super App" ที่ต้องการ retention; วัด usage แล้วค่อยปรับ

## 5. screen-more (Hub ใหม่ — ใช้ร่วมทุกข้อเสนอ)
- โครง: ใช้ `.screen-scroll` + `.page-head` (`page-title` = "เพิ่มเติม")
- ส่วนบน: การ์ดโปรไฟล์เจ้าของ (reuse `.mini-passport` pattern: avatar + ชื่อ + จำนวนสัตว์เลี้ยง)
- Body: กลุ่มเมนูแบบ **list rows** ใช้ `.info-list` + `.info-row` เดิม หรือ `.quick`-style grid; แต่ละแถวมีไอคอนสี token + label + `.chev`
  - กลุ่ม "สัตว์เลี้ยงของฉัน": Passport, สมุดสุขภาพ, ไดอารี่
  - กลุ่ม "ฉุกเฉิน & ชุมชน": คลินิกฉุกเฉิน(map), เป็นผู้บริจาค, ชุมชน, ตลาด (เฉพาะอันที่ไม่ได้อยู่ bottom nav)
  - กลุ่ม "ทั่วไป": ตั้งค่า, ธีมสว่าง/มืด (ย้ายปุ่ม themeToggle มาที่นี่บน mobile), ช่วยเหลือ
- ไอคอนสี: ใช้ `--c` inline เหมือน `.quick-ic` (เขียว `#4A7856`, น้ำตาล `#A67C52`, แดง `#C0563B`)

## 6. Component ใหม่ระดับ nav
- `screen-more` (hub) + `.more-group` (section) + `.more-row` (หรือ reuse `.info-row`)
- ไอคอนใหม่ 3 ตัวใน bottom nav: feed(หัวใจ/คน), market(แท็กราคา/ถุง), more(กริดจุด) — stroke 2, viewBox 24 ตามชุดเดิม
- state active ใช้ `.nav-item.active { color:var(--green) }` เดิม ไม่ต้องเพิ่ม CSS

## 7. สรุป mapping token (ใช้ทั่วทุกฟีเจอร์ใหม่)
| ความหมาย | token |
|---|---|
| แอคชันหลัก/ยืนยัน/ราคา/ลิงก์ | `--green` / `--green-dk` |
| พื้นหลังเบา, badge สำเร็จ | `--green-soft` |
| หมวดรอง/แท็ก warmth (เช่น หมวดของเล่น, mood อบอุ่น) | `--brown` / `--brown-soft` |
| พื้นแอป / การ์ด | `--cream` / `--card` |
| ตัวอักษรหลัก/รอง | `--ink` / `--ink-soft` |
| เส้นขอบ/ตัวคั่น | `--line` |
| SOS / ด่วน / ปุ่มลบ / mood เศร้า | `--danger` |
| เตือน/ใกล้ครบ/mood กังวล | `--warn` |
| radius การ์ด | `--radius` (22) / `--radius-lg` (26) |
| เงา | `--shadow-soft` (การ์ดปกติ) / `--shadow` / `--shadow-pop` (modal/story) |
| ฟอนต์ | `--font` (Nunito Sans) |

> ทุกจอใหม่ต้องรองรับ dark mode อัตโนมัติเพราะใช้ token ล้วน — ห้าม hardcode `#fff`/`#000` ยกเว้นบน gradient เขียว/แดงที่ตัวอักษรเป็นขาวโดยตั้งใจ (ตาม pattern เดิม)
