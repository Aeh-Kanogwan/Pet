// SOS blood request: สร้างคำขอ -> enqueue matchmaking (async) -> ดูผล -> ผู้บริจาคตอบรับ
import { Hono } from 'hono';
import type { Env, AppVariables } from '../types';
import { uid } from '../lib/crypto';
import { requireAuth } from '../lib/auth';
import { readJson, isValidLatLng, getBloodTypeCodes } from '../lib/validate';

const sos = new Hono<{ Bindings: Env; Variables: AppVariables }>();
sos.use('*', requireAuth);

// POST /sos — เปิดคำขอเลือดฉุกเฉิน (FR 3.1-3.4)
// ตอบกลับทันที แล้วผลัก payload เข้า Queue ให้ consumer ทำ matchmaking (NFR 1.2)
sos.post('/', async (c) => {
  const [b, err] = await readJson<Record<string, any>>(c);
  if (err) return err;
  const species = String(b.species || '');
  const bloodType = String(b.blood_type_needed || '');
  const lat = Number(b.clinic_lat);
  const lng = Number(b.clinic_lng);
  if (!['dog', 'cat'].includes(species)) return c.json({ error: 'invalid_species' }, 400);
  if (!bloodType) return c.json({ error: 'blood_type_required' }, 400);
  const validBT = await getBloodTypeCodes(c.env.DB, species);
  if (!validBT.includes(bloodType)) {
    return c.json({ error: 'invalid_blood_type', valid: validBT }, 400);
  }
  if (!isValidLatLng(lat, lng)) return c.json({ error: 'invalid_coords' }, 400);

  const radiusKm = Number(c.env.SOS_RADIUS_KM) || 15;
  const id = uid('sos_');
  const expiresAt = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString(); // หมดอายุใน 6 ชม.

  await c.env.DB.prepare(
    `INSERT INTO sos_requests
       (id, requester_id, patient_pet_id, species, blood_type_needed, clinic_lat, clinic_lng, clinic_name, note, status, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'searching', ?)`,
  ).bind(
    id, c.get('userId'), b.patient_pet_id ?? null, species, bloodType,
    lat, lng, b.clinic_name ?? null, b.note ?? null, expiresAt,
  ).run();

  // enqueue — กัน API timeout ตอน high concurrency (Cloudflare Queues)
  await c.env.SOS_QUEUE.send({ requestId: id, species: species as 'dog' | 'cat', bloodType, lat, lng, radiusKm });

  return c.json({ ok: true, request_id: id, status: 'searching', message: 'กำลังค้นหาผู้บริจาคใกล้เคียง...' }, 202);
});

// GET /sos/:id — สถานะคำขอ + ผลการจับคู่ (polling ระหว่างรอ)
sos.get('/:id', async (c) => {
  const id = c.req.param('id');
  const req = await c.env.DB.prepare(
    `SELECT * FROM sos_requests WHERE id = ? AND requester_id = ?`,
  ).bind(id, c.get('userId')).first();
  if (!req) return c.json({ error: 'not_found' }, 404);
  const { results: matches } = await c.env.DB.prepare(
    `SELECT m.id, m.distance_km, m.response, m.notified_at, p.name AS donor_pet_name, u.display_name AS donor_name
     FROM sos_matches m JOIN pets p ON p.id = m.donor_pet_id JOIN users u ON u.id = m.donor_user_id
     WHERE m.request_id = ? ORDER BY m.distance_km ASC`,
  ).bind(id).all();
  return c.json({ request: req, matches });
});

// GET /sos — คำขอที่ฉันเปิดไว้
sos.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM sos_requests WHERE requester_id = ? ORDER BY created_at DESC LIMIT 20`,
  ).bind(c.get('userId')).all();
  return c.json({ requests: results });
});

// GET /sos/inbox/alerts — คำขอที่ส่งมาถึงฉัน (ฐานะผู้บริจาค) ที่ยัง pending
sos.get('/inbox/alerts', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT m.id AS match_id, m.distance_km, m.response, m.notified_at,
            s.id AS request_id, s.blood_type_needed, s.species, s.clinic_name, s.status,
            p.name AS my_donor_pet
     FROM sos_matches m
     JOIN sos_requests s ON s.id = m.request_id
     JOIN pets p ON p.id = m.donor_pet_id
     WHERE m.donor_user_id = ? AND m.response = 'pending' AND s.status IN ('searching','matched')
     ORDER BY m.notified_at DESC`,
  ).bind(c.get('userId')).all();
  return c.json({ alerts: results });
});

// POST /sos/match/:matchId/respond — ผู้บริจาคตอบรับ/ปฏิเสธ
sos.post('/match/:matchId/respond', async (c) => {
  const matchId = c.req.param('matchId');
  const [body, err] = await readJson<{ response?: string }>(c);
  if (err) return err;
  const { response } = body;
  if (!['accepted', 'declined'].includes(response || '')) return c.json({ error: 'invalid_response' }, 400);

  const m = await c.env.DB.prepare(
    `SELECT id, request_id FROM sos_matches WHERE id = ? AND donor_user_id = ?`,
  ).bind(matchId, c.get('userId')).first<{ id: string; request_id: string }>();
  if (!m) return c.json({ error: 'not_found' }, 404);

  await c.env.DB.prepare(
    `UPDATE sos_matches SET response = ?, responded_at = datetime('now') WHERE id = ?`,
  ).bind(response, matchId).run();

  return c.json({ ok: true, response });
});

// POST /sos/:id/cancel — ผู้ขอปิดคำขอ (เจอผู้บริจาคแล้ว/ยกเลิก)
sos.post('/:id/cancel', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json<{ status?: string }>().catch(() => ({} as { status?: string }));
  const status = body.status === 'fulfilled' ? 'fulfilled' : 'cancelled';
  const res = await c.env.DB.prepare(
    `UPDATE sos_requests SET status = ? WHERE id = ? AND requester_id = ?`,
  ).bind(status, id, c.get('userId')).run();
  if (!res.meta.changes) return c.json({ error: 'not_found' }, 404);
  return c.json({ ok: true, status });
});

export default sos;
