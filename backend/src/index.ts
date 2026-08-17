// Pet Health Passport & Emergency Hub — Cloudflare Workers entry
// HTTP API (Hono) + Queue consumer (SOS matchmaking) + Cron (vaccine reminders)
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import type { Env, AppVariables, SosQueueMessage } from './types';
import { processSosMatch } from './lib/matchmaking';
import { pushToUser } from './lib/push';
import { refreshClinics, SEARCH_AREAS } from './lib/clinicIngest';
import { constantTimeEqual } from './lib/validate';

import authRoutes from './routes/auth';
import petsRoutes from './routes/pets';
import vaccineRoutes from './routes/vaccines';
import sosRoutes from './routes/sos';
import clinicRoutes from './routes/clinics';
import masterRoutes from './routes/master';
import adsRoutes from './routes/ads';
import diaryRoutes from './routes/diary';
import socialRoutes from './routes/social';
import mediaRoutes from './routes/media';
import adminRoutes from './routes/admin';

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

app.use('*', logger());

// ---- ตรวจ config ความปลอดภัยครั้งแรกที่มี request (Workers ไม่มี boot hook แยก) ----
let secretChecked = false;
app.use('*', async (c, next) => {
  if (!secretChecked) {
    secretChecked = true;
    const s = c.env.JWT_SECRET;
    if (c.env.ENVIRONMENT === 'production' && (!s || s.length < 16)) {
      console.error('[security] JWT_SECRET ยังไม่ได้ตั้งค่าที่แข็งแรงใน production — ตั้งด้วย `wrangler secret put JWT_SECRET` (อย่างน้อย 16 ตัวอักษร)');
    }
    if (c.env.ENVIRONMENT === 'production' && !c.env.ALLOWED_ORIGINS) {
      console.error('[security] ALLOWED_ORIGINS ว่างใน production — CORS จะปฏิเสธทุก browser origin จนกว่าจะตั้งค่า');
    }
  }
  await next();
});

// ---- Security headers พื้นฐานสำหรับทุก response ----
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'no-referrer');
});

// ---- CORS: dev เปิดกว้าง, production จำกัดตาม ALLOWED_ORIGINS ----
app.use('*', cors({
  origin: (origin, c) => {
    const env = c.env as Env;
    if (env.ENVIRONMENT !== 'production') return origin || '*';
    const allow = (env.ALLOWED_ORIGINS || '')
      .split(',').map((s) => s.trim()).filter(Boolean);
    return allow.includes(origin) ? origin : null;
  },
}));

app.get('/', (c) => c.json({ name: 'Pet Health Passport & Emergency Hub API', status: 'ok', version: '0.1.0' }));
app.get('/health', (c) => c.json({ ok: true, env: c.env.ENVIRONMENT }));

// Routes
app.route('/auth', authRoutes);
app.route('/pets', petsRoutes);
app.route('/', vaccineRoutes);   // /pets/:petId/vaccines* และ /vaccines/:id*
app.route('/sos', sosRoutes);
app.route('/clinics', clinicRoutes);
app.route('/master', masterRoutes);
app.route('/ads', adsRoutes);
app.route('/diary', diaryRoutes);
app.route('/media', mediaRoutes); // GET /media/:key (access-controlled R2 proxy)
app.route('/', socialRoutes);     // /feed, /posts/*, /stories/*, /friends/*, /comments/*
app.route('/admin', adminRoutes); // /admin/reports, /admin/content/* (X-Admin-Token)

// ---- Admin: กดรีเฟรชคลินิกเอง (ป้องกันด้วย header X-Admin-Token = secret ADMIN_TOKEN) ----
app.post('/admin/clinics/refresh', async (c) => {
  const provided = c.req.header('X-Admin-Token') || '';
  if (!c.env.ADMIN_TOKEN || !constantTimeEqual(provided, c.env.ADMIN_TOKEN)) {
    return c.json({ error: 'forbidden' }, 403);
  }
  const result = await refreshClinics(c.env); // ดึงทุกพื้นที่ในครั้งเดียว
  return c.json({ ...result, total_areas_configured: SEARCH_AREAS.length });
});

app.notFound((c) => c.json({ error: 'not_found' }, 404));
app.onError((err, c) => {
  console.error('unhandled', err);
  return c.json({ error: 'internal_error', message: c.env.ENVIRONMENT === 'production' ? undefined : String(err) }, 500);
});

export default {
  fetch: app.fetch,

  // ---- Queue consumer: ประมวลผล SOS matchmaking แบบ async ----
  async queue(batch: MessageBatch<SosQueueMessage>, env: Env): Promise<void> {
    for (const msg of batch.messages) {
      try {
        const n = await processSosMatch(env, msg.body);
        console.log(`[sos] request ${msg.body.requestId} matched ${n} donor(s)`);
        msg.ack();
      } catch (e) {
        console.error('[sos] match failed', e);
        msg.retry();
      }
    }
  },

  // ---- Cron: แยกงานด้วย event.cron ----
  //   "0 1 * * *"  (08:00 ไทย) -> แจ้งเตือนวัคซีนใกล้ครบกำหนด
  //   "0 2 * * *"  (09:00 ไทย) -> ปิดประกาศขายที่หมดอายุ (Ads)
  //   "0 * * * *"  (ทุกชั่วโมง) -> ลบสตอรี่ที่หมดอายุ + R2 object (Social)
  //   "0 19 * * *" (02:00 ไทย) -> รีเฟรชข้อมูลคลินิกจาก Google Places (กวาดทุกโซนในรอบเดียว)
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    if (event.cron === '0 1 * * *') {
      ctx.waitUntil(sendVaccineReminders(env));
      ctx.waitUntil(cleanupAuditLog(env)); // purge audit_log ที่เกิน 2 ปี (เพดาน ม.26)
      return;
    }
    if (event.cron === '0 2 * * *') {
      ctx.waitUntil(expireAds(env));
      return;
    }
    if (event.cron === '0 * * * *') {
      ctx.waitUntil(cleanupExpiredStories(env));
      return;
    }
    ctx.waitUntil(refreshClinics(env).then((r) => console.log('[cron] clinics', r)));
  },
};

// ปิดประกาศขายที่หมดอายุ (SPEC-ads §5) — งานเบา ทำใน cron ตรง ๆ
async function expireAds(env: Env): Promise<void> {
  const res = await env.DB.prepare(
    `UPDATE ad_listings SET status = 'expired', updated_at = datetime('now')
     WHERE status = 'active' AND datetime(expires_at) <= datetime('now')`,
  ).run();
  console.log(`[cron] ads expired: ${res.meta.changes}`);
}

// ลบ audit_log ที่เก่ากว่า 2 ปี (พ.ร.บ.คอมพ์ ม.26: เพดานสูงสุด 2 ปี) — ห้ามลบก่อน 90 วัน
// ใช้ '-2 years' จึงไม่มีทางแตะ record ที่อายุ < 90 วัน
async function cleanupAuditLog(env: Env): Promise<void> {
  const res = await env.DB.prepare(
    `DELETE FROM audit_log WHERE ts < datetime('now','-2 years')`,
  ).run();
  console.log(`[cron] audit_log purged (>2y): ${res.meta.changes}`);
}

// ลบสตอรี่หมดอายุ + R2 object ที่ผูกอยู่ (SPEC-social §7) — story_views ลบตาม CASCADE
async function cleanupExpiredStories(env: Env): Promise<void> {
  const { results } = await env.DB.prepare(
    `SELECT id, r2_key FROM stories WHERE datetime(expires_at) <= datetime('now')`,
  ).all<{ id: string; r2_key: string }>();
  for (const s of results) {
    await env.MEDIA.delete(s.r2_key);
    await env.DB.prepare(`DELETE FROM stories WHERE id = ?`).bind(s.id).run();
  }
  console.log(`[cron] stories cleaned up: ${results.length}`);
}

// แจ้งเตือนวัคซีนที่จะครบกำหนดใน 7 วันข้างหน้า และยังไม่เคยเตือน
async function sendVaccineReminders(env: Env): Promise<void> {
  const { results } = await env.DB.prepare(
    `SELECT v.id, v.vaccine_name, v.next_due_date, p.name AS pet_name, u.id AS user_id
     FROM vaccine_records v
     JOIN pets p  ON p.id = v.pet_id
     JOIN users u ON u.id = p.user_id
     WHERE v.verified = 1 AND v.reminder_sent = 0 AND v.next_due_date IS NOT NULL
       AND date(v.next_due_date) <= date('now', '+7 day')
       AND date(v.next_due_date) >= date('now')`,
  ).all<{ id: string; vaccine_name: string; next_due_date: string; pet_name: string; user_id: string }>();

  for (const r of results) {
    await pushToUser(env, r.user_id, {
      title: '💉 เตือนวัคซีนใกล้ครบกำหนด',
      body: `${r.pet_name}: ${r.vaccine_name} ครบกำหนด ${r.next_due_date}`,
      data: { type: 'vaccine_reminder', vaccine_id: r.id },
    });
    await env.DB.prepare(`UPDATE vaccine_records SET reminder_sent = 1 WHERE id = ?`).bind(r.id).run();
  }
  console.log(`[cron] vaccine reminders sent: ${results.length}`);
}
