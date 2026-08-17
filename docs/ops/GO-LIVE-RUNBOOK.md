# GO-LIVE RUNBOOK — Infra/Ops สำหรับฟีเจอร์ Ads / Diary / Social

Pet Health Passport & Emergency Hub — Cloudflare Workers + D1 + R2 + Queues
เวอร์ชัน: 0.1 · วันที่: 2026-08-17 · branch: `feat/go-live-gates`

Runbook นี้บอก **วิธีตั้งค่า infrastructure/ops** ให้ผ่าน go-live gate ที่ Legal กำหนด
(`docs/legal/features-guardrails.md` v0.2 + `features-legal-risk-register.md` v0.2)
คู่กับ `backend/SECURITY-CHECKLIST.md` (§11) และ `backend/DEPLOY.md`

> สัญลักษณ์ **[รอเจ้านาย]** = ต้องใช้สิทธิ์เจ้าของบัญชี Cloudflare / ตัดสินใจเรื่องแผน-งบ ทำแทนไม่ได้
> สัญลักษณ์ **[ต้อง backend]** = ต้องแก้โค้ดใน `backend/src/**` (ทีม backend) — runbook นี้ระบุว่า "ต้องมี" แต่แก้โค้ดไม่ได้ในงานนี้
>
> ⚠️ ทุกข้อ map กับ gate ท้ายไฟล์ (§7) — อย่าเปิดฟีเจอร์จนกว่า gate ของฟีเจอร์นั้นจะเขียว

---

## บริบทที่ต้องรู้ก่อน (สถาปัตยกรรมปัจจุบัน)

- Worker ชื่อ `pet-health-api` (`backend/wrangler.toml`) รันบน `*.workers.dev` (ยังไม่มี custom domain/zone)
- Public endpoint ใหม่ (auth optional): `GET /ads`, `/ads/categories`, `/ads/:id`, `/feed`, `/stories`, `/media/*`
- R2 bucket เดียว `pet-health-media` เก็บทุกอย่าง (vaccines/diary/ads/posts/stories) แยกด้วย prefix ของ key
- Media เสิร์ฟผ่าน Worker `/media/*` เท่านั้น (R2 ต้องปิด public) — เช็คสิทธิ์รายคีย์ใน `src/routes/media.ts`
- Cron 4 ตัวใน `wrangler.toml`: vaccine reminder / clinic refresh / expire ads / cleanup stories

---

## §1 — เก็บ Log จราจรคอมพิวเตอร์ ตาม พ.ร.บ.คอมพ์ ม.26 (≥90 วัน, ขยายถึง 2 ปี)

**Gate:** G-LOG90 / F3-01 (ยืนยันแล้ว V2) — **[GO-LIVE GATE ก่อนเปิด Social]**
กฎหมายบังคับ: เก็บ **log จราจรคอมพิวเตอร์ไม่น้อยกว่า 90 วัน**; พนักงานเจ้าหน้าที่สั่งให้เก็บเกิน 90 วัน **แต่ไม่เกิน 2 ปี** เป็นกรณีพิเศษได้ → ระบบต้อง **ขยาย retention ได้ถึง 2 ปี** เมื่อถูกสั่ง

### 1.1 "Log จราจร" (ม.26) ต่างจาก `audit_log` ของแอปอย่างไร

| ชั้น | เก็บอะไร | ใครทำ | ครอบ gate ไหน |
|---|---|---|---|
| **Traffic log (ม.26)** — Cloudflare Logpush → R2 | ต่อ HTTP request: **timestamp, client IP, method, path, status, user-agent, ray id** | ตั้งที่ Cloudflare (runbook นี้) | G-LOG90 / F3-01 |
| **App audit log** — ตาราง D1 (เช่น admin เข้าถึง diary, moderation action, consent record) | เหตุการณ์ระดับ business/PDPA | ทีม backend | G-ACL / F2-04, G-NTD, G-CONSENT-* |

> **สำคัญ:** Logpush ครอบ "ใครเข้ามาเมื่อไรจาก IP ไหน" (หน้าที่ ม.26 โดยตรง)
> ส่วน audit_log ระดับแอปครอบ "ใครทำอะไรกับข้อมูล" (หน้าที่ PDPA ม.37) — **คนละหน้าที่ ต้องมีทั้งคู่** อย่าใช้อันเดียวแทนอีกอัน

### 1.2 ⚠️ ข้อจำกัดตามแผน Cloudflare — ต้องเลือกทางก่อน [รอเจ้านาย]

การจับ **client IP + timestamp** (หัวใจของ ม.26) ขึ้นกับ dataset ของ Logpush:

- **ทาง A (แนะนำถ้ามี Enterprise/custom domain): `http_requests` dataset (zone-level)**
  - จับ `ClientIP`, `EdgeStartTimestamp`, `ClientRequestMethod`, `ClientRequestURI`, `EdgeResponseStatus`, `ClientRequestUserAgent`, `RayID` ให้อัตโนมัติ **ไม่ต้องแก้โค้ด**
  - **ต้องมี Cloudflare zone (custom domain) + แผน Enterprise** — `http_requests` เป็น Enterprise-only และต้องผูกโดเมนจริง (ออกจาก `*.workers.dev`)
- **ทาง B (Workers Paid ทำได้เลย): `workers_trace_events` dataset**
  - ได้ฟิลด์ `Event, EventTimestampMs, Outcome, Exceptions, Logs, ScriptName` — **ไม่การันตีมี client IP** เว้นแต่ Worker `console.log` ค่า `CF-Connecting-IP` เอง
  - → **[ต้อง backend]** เพิ่ม middleware log บรรทัดเดียวต่อ request: `ip=CF-Connecting-IP, ts, method, path, status, ua, ray` ลง console แล้วให้ Logpush เก็บ field `Logs`
  - ราคา ~$0.05 / ล้าน request ที่ถูกส่งออก (หลัง filter/sampling)

> **การตัดสินใจของเจ้านาย:** เลือก A (ผูกโดเมน+Enterprise, ไม่แตะโค้ด) หรือ B (Workers Paid + backend เพิ่ม log IP)
> **ห้าม sampling < 100%** สำหรับ log ที่ใช้อ้าง ม.26 (ต้องครบทุก request) — sampling ได้เฉพาะ log อื่นที่ไม่ใช่หลักฐานตามกฎหมาย

### 1.3 เปิด Logpush ที่ตัว Worker

เสนอแก้ `backend/wrangler.toml` (เพิ่มบรรทัดเดียว — **[ต้อง backend commit]**, งานนี้ไม่แก้ไฟล์ตรง):

```toml
# เพิ่มที่ระดับ top-level ของ wrangler.toml
logpush = true
```

> ผลของ `logpush = true`: script จะถูก Workers Logpush job ของ account เก็บอัตโนมัติ (ทาง B)
> ต้อง **สร้าง Logpush job ก่อน** จึงจะมีปลายทางรับ log

### 1.4 สร้าง R2 bucket แยกสำหรับ log (อย่าปนกับ media)

```bash
# bucket เก็บ log โดยเฉพาะ — แยก lifecycle/permission จาก media
npx wrangler r2 bucket create pet-health-logs
```

> เก็บ log แยก bucket เพื่อ (1) ตั้ง retention ยาว (≥90 วัน–2 ปี) ต่างจาก media
> (2) จำกัดสิทธิ์เข้าถึงเฉพาะผู้รับผิดชอบตามกฎหมาย (3) ป้องกัน lifecycle ของ media ไปลบ log

### 1.5 สร้าง Logpush job → R2 (ทาง B: workers_trace_events) [รอเจ้านาย — ต้องใช้ API token + R2 credential]

สร้าง R2 API token (Access Key ID + Secret) จาก dashboard: R2 > Manage R2 API Tokens > สิทธิ์ **Object Read & Write** เฉพาะ bucket `pet-health-logs`

```bash
curl "https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/logpush/jobs" \
  --header 'Authorization: Bearer <CF_API_TOKEN_LOGS_EDIT>' \
  --header 'Content-Type: application/json' \
  --data '{
    "name": "pet-health-traffic-90d",
    "dataset": "workers_trace_events",
    "output_options": {
      "field_names": ["EventTimestampMs","Event","Outcome","ScriptName","Logs","Exceptions"],
      "timestamp_format": "rfc3339"
    },
    "destination_conf": "r2://pet-health-logs/traffic/{DATE}?account-id=<ACCOUNT_ID>&access-key-id=<R2_ACCESS_KEY_ID>&secret-access-key=<R2_SECRET_ACCESS_KEY>",
    "enabled": true
  }' | jq .
```

**ทาง A (Enterprise + custom domain) — ใช้ dataset `http_requests` ที่ระดับ zone แทน:**

```bash
curl "https://api.cloudflare.com/client/v4/zones/<ZONE_ID>/logpush/jobs" \
  --header 'Authorization: Bearer <CF_API_TOKEN_ZONE_LOGS>' \
  --header 'Content-Type: application/json' \
  --data '{
    "name": "pet-health-http-90d",
    "dataset": "http_requests",
    "output_options": {
      "field_names": ["EdgeStartTimestamp","ClientIP","ClientRequestMethod","ClientRequestHost","ClientRequestURI","EdgeResponseStatus","ClientRequestUserAgent","RayID"],
      "timestamp_format": "rfc3339"
    },
    "destination_conf": "r2://pet-health-logs/http/{DATE}?account-id=<ACCOUNT_ID>&access-key-id=<R2_ACCESS_KEY_ID>&secret-access-key=<R2_SECRET_ACCESS_KEY>",
    "enabled": true
  }' | jq .
```

ตรวจ job:
```bash
curl "https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/logpush/jobs" \
  --header 'Authorization: Bearer <CF_API_TOKEN>' | jq '.result[] | {id,name,dataset,enabled,last_complete,last_error}'
```

### 1.6 ตั้ง retention บน bucket log ด้วย R2 lifecycle (≥90 วัน; รองรับขยายถึง 2 ปี)

สร้างไฟล์ config (ไม่ commit — ใช้เป็น input ของ wrangler):

```json
{
  "rules": [
    {
      "id": "traffic-log-retention-90d",
      "enabled": true,
      "conditions": { "prefix": "" },
      "deleteObjectsTransition": { "condition": { "type": "Age", "maxAge": 7776000 } }
    }
  ]
}
```

> `maxAge` เป็นวินาที — **7776000 = 90 วัน** (ค่า minimum ตามกฎหมาย)
> ถ้าถูกเจ้าหน้าที่สั่งเก็บถึง 2 ปี ให้เปลี่ยนเป็น **63072000 (730 วัน)** แล้ว apply ใหม่

```bash
# apply lifecycle ทั้งชุดจากไฟล์
npx wrangler r2 bucket lifecycle set pet-health-logs --file ./r2-logs-lifecycle.json

# หรือเพิ่มทีละ rule แบบ interactive
npx wrangler r2 bucket lifecycle add pet-health-logs

# ตรวจ
npx wrangler r2 bucket lifecycle list pet-health-logs
```

Dashboard: R2 > `pet-health-logs` > Settings > Object Lifecycle Rules > Add rule > "Delete objects after 90 days"

> **หมายเหตุ:** R2 lifecycle ลบ object "typically within 24 hours" หลังครบอายุ — ยอมรับได้สำหรับ 90 วัน
> **⚠️ ความสมบูรณ์ของหลักฐาน (ม.26 ต้องกันแก้ไข):** R2 lifecycle เป็นแค่การลบตามอายุ ไม่ได้ทำ WORM/immutability
> เพื่อกันการแก้ไข ให้ (1) จำกัด R2 token ของ log ให้ **write-only** จาก Logpush + read เฉพาะผู้รับผิดชอบ,
> (2) พิจารณาเปิด **versioning/Object Lock** ถ้าต้องการหลักฐานเข้ม (ตรวจว่าบัญชีรองรับก่อน — ยังต้องยืนยัน syntax)

### 1.7 กัน retention ของ **audit_log ระดับแอป** (D1) — [ต้อง backend]

- `content_reports`, moderation action, admin-access-diary, consent record ต้องเก็บ ≥ อายุความ/ตามนโยบาย retention เดิม (`Data-Retention-Policy.md`)
- โดยเฉพาะ **บันทึก notice-and-takedown** (ใครแจ้ง/เมื่อไร/ปลดเมื่อไร) = หลักฐาน safe harbor ม.15 → เก็บยาว อย่าให้ cron ไปลบ

---

## §2 — WAF / Rate limiting ของ public endpoint ใหม่

**Gate:** SECURITY-CHECKLIST §11.6 — **[GO-LIVE GATE]** · กัน scraping/abuse/DDoS
เนื่องจากโค้ดยังไม่มี rate-limit และไม่มี KV binding → ใช้ **Cloudflare WAF Rate Limiting Rules** ที่ edge (ไม่ต้องแก้โค้ด)
ต้องมี **custom domain (zone)** จึงจะตั้ง WAF/Rate Limiting rules ได้ — `*.workers.dev` ตั้งไม่ได้ → นี่เป็นอีกเหตุผลให้ผูกโดเมนจริง [รอเจ้านาย]

### 2.1 Rate Limiting Rules ที่ควรตั้ง (Dashboard: Security > WAF > Rate limiting rules)

| Rule | Match (expression) | Threshold | Action | เหตุผล |
|---|---|---|---|---|
| ads-browse | `http.request.uri.path in {"/ads" "/ads/categories"} or starts_with(http.request.uri.path,"/ads/")` | 60 req / 1 min / IP | Managed Challenge → Block | กัน scrape ข้อมูลผู้ขาย |
| feed-stories | `http.request.uri.path in {"/feed" "/stories"}` | 60 req / 1 min / IP | Managed Challenge | กัน scrape UGC |
| media-hotlink | `starts_with(http.request.uri.path,"/media/")` | 120 req / 1 min / IP | Block | media proxy = อ่าน R2 ทุกครั้ง แพง |
| ad-detail-view | `starts_with(http.request.uri.path,"/ads/") and http.request.method eq "GET"` | 30 req / 1 min / IP | Block | `GET /ads/:id` ทำ `UPDATE view_count` ทุก hit → กันปั่นวิว/ผลาญ D1 write |
| auth-otp (มีอยู่แล้วเชิงโค้ด) | `starts_with(http.request.uri.path,"/auth/otp/")` | 5 req / 5 min / IP | Block | ซ้อนกับ rate-limit ระดับแอป (defense-in-depth) |

> ปรับ threshold ตาม traffic จริงหลังเปิด (เริ่มหลวมแล้วรัดเข้า) — ตั้ง `counting expression` ต่อ IP (`ip.src`)
> ระวัง endpoint ที่ client จริงเรียกถี่ (feed infinite scroll) อย่าตั้งต่ำเกินจนผู้ใช้โดน challenge

### 2.2 มาตรการ WAF พื้นฐานเพิ่ม

- เปิด **Managed Ruleset (WAF)** + **Bot Fight Mode** ที่ zone
- เปิด **DDoS protection** (default เปิดให้อยู่แล้วบน Cloudflare)
- ตั้ง **Security Level** = Medium ขึ้นไปสำหรับ path สาธารณะ
- พิจารณา **Cache Rules**: `GET /ads`, `/ads/categories` แคชสั้น ๆ (เช่น 30–60s) ที่ edge เพื่อลดโหลด D1 — **แต่ห้ามแคช `/media/*`** (เป็นข้อมูล private/ตาม visibility ดู §4.3)

---

## §3 — Secrets ใหม่ + ทบทวน ADMIN_TOKEN / JWT_SECRET

**Gate:** SECURITY-CHECKLIST §2, §3, §11.1

### 3.1 ทบทวน secret เดิม (ก่อนเปิดฟีเจอร์ใหม่)

- [ ] `JWT_SECRET` — สุ่ม ≥32 ไบต์ (`openssl rand -base64 48`) ไม่ใช่ค่า dev — Social เพิ่มพื้นที่โจมตี ปลอม JWT = สวมเป็นใครก็ได้
- [ ] `ADMIN_TOKEN` — สุ่ม (`openssl rand -base64 32`) — จะถูกใช้เพิ่มกับ moderation endpoint (ดู 3.2)

### 3.2 Secrets ที่ "อาจ" ต้องเพิ่มสำหรับฟีเจอร์ใหม่

> ขึ้นกับว่า backend เลือก implement อย่างไร — ตั้งด้วย `npx wrangler secret put <NAME>` (interactive, ไม่ echo)

| Secret | จำเป็นเมื่อ | หมายเหตุ |
|---|---|---|
| `MODERATION_ADMIN_TOKEN` (หรือใช้ `ADMIN_TOKEN` เดิม + role) | มีหน้า/endpoint moderator | แยก token ของ moderation ออกจาก clinic-refresh จะจำกัด blast radius ได้ดีกว่า — **[ต้อง backend]** ตัดสิน |
| `MODERATION_WEBHOOK_SECRET` | ถ้าต่อ external moderation/abuse-report webhook | ยืนยัน signature ของ inbound webhook |
| image processing key | **ไม่จำเป็น** — EXIF stripping ทำใน Worker ได้ (ไม่ต้อง external service) | ถ้าเลือกใช้ Cloudflare Images/external service ค่อยเพิ่ม key |
| `CF_API_TOKEN` (สำหรับ Logpush job) | ตอนสร้าง Logpush §1.5 | เป็น credential ตอน setup ไม่ใช่ runtime secret ของ Worker — เก็บใน password manager ไม่ใส่ใน Worker |

> **หลักการ:** ตั้ง secret ผ่าน `wrangler secret put` เท่านั้น ห้าม hardcode / ห้ามใส่ใน `[vars]` ของ `wrangler.toml`
> ตรวจ: `npx wrangler secret list`

---

## §4 — R2 lifecycle (media) + orphan cleanup

**Gate:** G-DEL-CASCADE / F3-13, Data-Retention-Policy

### 4.1 การลบปัจจุบันในโค้ด (สถานะ)

- `DELETE /ads/:id` และ `DELETE /ads/:id/images/:imageId` → ลบ R2 object ให้แล้ว ✅
- Cron `0 * * * *` → `cleanupExpiredStories` ลบ story หมดอายุ + R2 object ✅
- ⚠️ **ช่องโหว่ orphan ที่ต้องปิด — [ต้อง backend]:**
  - ลบ **post** / **diary entry** ครบหรือไม่ (ลบ R2 ของ `post_media` / `diary_media` ด้วย?) — ต้องยืนยันว่ามี cascade ลบ R2
  - **repost/share**: schema ใช้ `repost_of` (reference) — ดีสำหรับ G-DEL-CASCADE (ลบต้นทาง → repost อ้างถึงของที่หายไป) แต่ต้องเช็คว่า UI/handler กันการโชว์ repost ที่ต้นทาง `moderation_status='removed'`/ถูกลบ
  - อัปโหลดรูปแล้ว "ไม่ผูก" record (เช่น สร้าง ad ไม่สำเร็จหลัง put ไฟล์) = orphan

### 4.2 R2 lifecycle rule สำหรับ media (safety net กัน orphan)

ไฟล์ `r2-media-lifecycle.json`:

```json
{
  "rules": [
    {
      "id": "abort-incomplete-multipart",
      "enabled": true,
      "conditions": { "prefix": "" },
      "abortMultipartUploadsTransition": { "condition": { "type": "Age", "maxAge": 604800 } }
    },
    {
      "id": "tmp-uploads-cleanup",
      "enabled": true,
      "conditions": { "prefix": "tmp/" },
      "deleteObjectsTransition": { "condition": { "type": "Age", "maxAge": 86400 } }
    }
  ]
}
```

```bash
npx wrangler r2 bucket lifecycle set pet-health-media --file ./r2-media-lifecycle.json
npx wrangler r2 bucket lifecycle list pet-health-media
```

> `abort-incomplete-multipart` (7 วัน) กัน multipart ค้าง; ถ้า backend เขียน temp upload ลง prefix `tmp/` จะถูกกวาดใน 24 ชม.
> **สำคัญ:** อย่าตั้ง lifecycle "ลบ media ตามอายุ" แบบเหมารวม — media (รูปวัคซีน/ไดอารี่) ต้องอยู่ตราบที่ผู้ใช้ยังใช้งาน
> การลบ media เมื่อผู้ใช้ลบเนื้อหาต้องทำที่ **โค้ด** (cascade) ไม่ใช่ lifecycle by age

### 4.3 กัน CDN/edge cache เก็บ media private

- `/media/*` ตอบ `Cache-Control: private, max-age=3600` แล้ว ✅ (browser cache ส่วนตัวเท่านั้น)
- **ห้ามตั้ง Cache Rule ที่ edge ให้แคช `/media/*`** — จะทำให้ไฟล์ private ถูกแคชและอาจเสิร์ฟข้ามผู้ใช้/หลังถูก takedown
- ถ้าจะลด origin load ของ media สาธารณะ (ads) ให้ทำ path/prefix แยกที่แคชได้ **เฉพาะรูป ad ที่ public เท่านั้น** ไม่ใช่ `/media/*` รวม

### 4.4 R2 ไม่ public (ย้ำ)

```bash
# ตรวจว่า bucket ปิด public access
# Dashboard: R2 > pet-health-media > Settings > Public access = Disabled (ไม่มี r2.dev/custom domain แบบเปิด)
```

---

## §5 — Orphan cleanup (cron/สคริปต์ตรวจสอบ)

**[ต้อง backend]** สำหรับสคริปต์ที่แตะ D1↔R2 — runbook เสนอสิ่งที่ควรมี:

- Job ตรวจ **R2 object ที่ไม่มี record ใน D1** (orphan) และ **record ที่ชี้ R2 key ที่หายไป** (dangling) เป็นระยะ (สัปดาห์ละครั้ง)
  - list R2 keys ตาม prefix (`ads/`, `posts/`, `stories/`, `diary/`) เทียบกับ `ad_images.r2_key` / `post_media.r2_key` / `stories.r2_key` / `diary_media.r2_key`
- รายงานผลเข้า log + alert ถ้า orphan เกิน threshold (อาจแปลว่ามี bug ใน cascade delete)
- **อย่าลบอัตโนมัติทันที** — เก็บรายการให้คนตรวจก่อน (กันลบพลาดข้อมูลจริง)

---

## §6 — Monitoring / Alerts

**Gate:** ครอบ operational readiness + วัด SLA ของ takedown (G-NTD)

### 6.1 Cloudflare Notifications (Dashboard: Notifications) [รอเจ้านาย]

| Alert | เงื่อนไข | ทำไม |
|---|---|---|
| Worker error rate | 5xx / exceptions พุ่งเกิน baseline | จับ regression หลัง deploy ฟีเจอร์ใหม่ |
| Worker CPU / duration | เกิน limit บ่อย | media proxy / feed query หนัก |
| Logpush job failure | `last_error` ไม่ว่าง | **ถ้า Logpush ล้ม = ขาด log ม.26 = ผิดกฎหมาย** ต้องรู้ทันที |
| R2 storage / operations | โตผิดปกติ | จับ abuse upload / orphan |
| Rate limiting triggered | rule ยิงบ่อยผิดปกติ | จับ scraping/attack |

### 6.2 Queue / DLQ

- ดู `sos-matchmaking` backlog + `sos-matchmaking-dlq` (Dashboard: Queues) — มีข้อความค้าง = consumer พัง
- ตั้ง alert เมื่อ DLQ มีข้อความ (ปัจจุบัน `max_retries=3` แล้วตกลง DLQ)

### 6.3 Takedown backlog — วัด SLA 24 ชม. (G-NTD / F3-02) — **[ต้อง backend]**

- ต้อง query ได้: `content_reports` ที่ `status='open'` และ **อายุเกิน 24 ชม.** → ต้อง alert ดัง
- ต้องมี field เวลารับแจ้ง (`received_at`) และเวลาปลด (`actioned_at`) เพื่อคำนวณ time-to-takedown เป็นหลักฐาน safe harbor
- แนะนำ dashboard/รายงานรายวัน: จำนวน report เข้า, ค้าง, ปลดทันเวลา/เกิน SLA

### 6.4 Log ต้องไม่รั่ว PII/secret

- ยืนยัน `wrangler tail` และ field ที่ push ไป Logpush **ไม่มี** JWT/OTP/secret/เนื้อหาข้อมูลอ่อนไหว
- ถ้าใช้ทาง B (log CF-Connecting-IP เอง) → log **เฉพาะ metadata** (IP/method/path/status) ไม่ log body/token

---

## §7 — Mapping: ทุกข้อ → gate ใน features-guardrails.md

| Runbook | Guardrail / Risk id | ระดับ | ครอบฟีเจอร์ |
|---|---|---|---|
| §1 Logpush→R2 (log ม.26 ≥90 วัน/ขยาย 2 ปี) | **G-LOG90** / F3-01 (V2 ✅) | **[GO-LIVE GATE]** | Social |
| §1.7 audit_log ระดับแอปเก็บยาว | G-ACL / F2-04, G-NTD | GATE/P1 | Diary/Social |
| §2 WAF rate limiting public endpoint | SECURITY-CHECKLIST §11.6 (กัน abuse/scrape) | **[GO-LIVE GATE]** | Ads/Social |
| §3 ทบทวน JWT_SECRET/ADMIN_TOKEN + secret ใหม่ | SECURITY-CHECKLIST §2,§3 | **[GO-LIVE GATE]** | ทั้งหมด |
| §4.1–4.2 R2 lifecycle + cascade delete media | **G-DEL-CASCADE** / F3-13 | **[GO-LIVE GATE]** | Social |
| §4.3 กัน CDN cache media private | **G-ACL** / F2-04, media access control | **[GO-LIVE GATE]** | Diary/Social |
| §4.4 R2 ไม่ public | SECURITY-CHECKLIST §6 | **[GO-LIVE GATE]** | ทั้งหมด |
| §5 orphan cleanup | Data-Retention-Policy | P1 | Ads/Social |
| §6.3 takedown backlog SLA 24 ชม. | **G-NTD** / F3-02 (V1 ✅) | **[GO-LIVE GATE]** | Ads/Social |
| §6.1 Logpush failure alert | สนับสนุน G-LOG90 | **[GO-LIVE GATE]** | Social |

**Gate ที่ต้องทำที่โค้ด (ไม่อยู่ใน runbook นี้ แต่ผูกกันแน่น — ดู SECURITY-CHECKLIST §11):**
G-EXIF (11.2), G-AGE (11.3), G-VIS posts default (11.4), moderation endpoint + non-user report (11.1)

---

## §8 — สรุปสิ่งที่ "เจ้านาย/ผู้มีสิทธิ์" ต้องทำเอง ก่อน go-live

| # | สิ่งที่ต้องตัดสิน/ทำ | ทำไม | บล็อกอะไร |
|---|---|---|---|
| 1 | **เลือกทาง log ม.26: A (custom domain + Enterprise, http_requests) หรือ B (Workers Paid + backend log IP, workers_trace_events)** | client IP ตาม dataset ต่างกันตามแผน | เปิด Social ไม่ได้ถ้ายังไม่มี log จราจร |
| 2 | **ผูก custom domain (zone) จริง** (ออกจาก workers.dev) | ต้องมี zone จึงตั้ง WAF/Rate Limiting rules + ใช้ http_requests ได้ | §2 rate-limit + (ทาง A) §1 log |
| 3 | สร้าง R2 bucket `pet-health-logs` + ตั้ง Logpush job + lifecycle 90 วัน | เก็บ log ม.26 | Social |
| 4 | สร้าง R2 API token (write) สำหรับ Logpush + CF_API_TOKEN สำหรับสร้าง job | credential setup | §1.5 |
| 5 | ตั้ง WAF Rate Limiting rules ตาม §2.1 | กัน scrape/abuse/ปั่นวิว | Ads/Social |
| 6 | ตั้ง/ทบทวน secrets: JWT_SECRET, ADMIN_TOKEN, (ถ้ามี) MODERATION_ADMIN_TOKEN | กันสวมสิทธิ์/ป้องกัน moderation endpoint | ทั้งหมด |
| 7 | ตั้ง R2 lifecycle media (abort multipart 7d, tmp/ 24h) + ยืนยัน bucket ไม่ public | กัน orphan + ข้อมูลรั่ว | Ads/Social |
| 8 | ตั้ง Cloudflare Notifications (error rate, Logpush failure, DLQ, rate-limit) | operational + จับ log ม.26 ล้ม | ทั้งหมด |
| 9 | ตัดสิน retention: 90 วัน (default) พร้อมสวิตช์ขยายเป็น 730 วัน เมื่อถูกสั่ง | ม.26 ขยายถึง 2 ปี | Social |

**ยังต้องรอทีม backend (นอกขอบเขตไฟล์เอกสาร) ก่อนเปิดฟีเจอร์:**
EXIF stripping (§11.2), age-gate (§11.3), posts default visibility เปลี่ยนจาก public→friends (§11.4),
moderation endpoint + received_at/actioned_at + ช่อง non-user report (§11.1, §6.3),
cascade delete R2 ของ post/diary + log CF-Connecting-IP (ถ้าเลือกทาง B §1.2)

---

> เอกสารนี้เป็น runbook ด้าน infra/ops **ไม่ใช่คำปรึกษากฎหมาย** — ระยะเวลา/หน้าที่ตามกฎหมาย (ม.26, ม.15, PDPA)
> อ้างอิงจาก `features-legal-risk-register.md` v0.2 ซึ่งระบุชัดว่าต้องให้ **ทนายมีใบอนุญาตในไทย** ตรวจก่อน go-live
> และ verify ประกาศลำดับรองฉบับล่าสุด syntax คำสั่ง Cloudflare อาจเปลี่ยน — ตรวจกับ docs ทางการก่อนรันจริง

### แหล่งอ้างอิง Cloudflare (เข้าถึง 2026-08-17)
- Workers Logpush (dataset, `logpush = true`, พรีคทีเรียม Workers Paid): https://developers.cloudflare.com/workers/observability/logs/logpush/
- Workers Trace Events Logpush GA (ราคา $0.05/ล้าน req): https://blog.cloudflare.com/workers-logpush-ga/
- HTTP requests dataset (ClientIP ฯลฯ, zone-level/Enterprise): https://developers.cloudflare.com/logs/logpush/logpush-job/datasets/zone/http_requests/
- R2 Object Lifecycles (`wrangler r2 bucket lifecycle add/set/list`): https://developers.cloudflare.com/r2/buckets/object-lifecycles/
- Wrangler configuration (`logpush`, routes/zone): https://developers.cloudflare.com/workers/wrangler/configuration/
