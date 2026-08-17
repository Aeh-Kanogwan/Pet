// Emergency clinic map: คลินิก/รพ.สัตว์ ใกล้เคียง + filter 24 ชม.
import { Hono } from 'hono';
import type { Env, AppVariables } from '../types';
import { haversineKm, boundingBox } from '../lib/geo';
import { isValidLatLng } from '../lib/validate';

const clinics = new Hono<{ Bindings: Env; Variables: AppVariables }>();

// GET /clinics/nearby?lat=&lng=&radius=&open24=1
clinics.get('/nearby', async (c) => {
  const lat = Number(c.req.query('lat'));
  const lng = Number(c.req.query('lng'));
  let radius = Number(c.req.query('radius') || 20);
  const only24 = c.req.query('open24') === '1';
  if (Number.isNaN(lat) || Number.isNaN(lng)) return c.json({ error: 'lat_lng_required' }, 400);
  if (!isValidLatLng(lat, lng)) return c.json({ error: 'invalid_coords' }, 400);
  // จำกัดรัศมีให้อยู่ในช่วงสมเหตุสมผล (กันค่าติดลบ/ใหญ่เกินจนดึงทั้งฐาน)
  if (!Number.isFinite(radius) || radius <= 0) radius = 20;
  if (radius > 50) radius = 50;

  const box = boundingBox(lat, lng, radius);
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM clinics
     WHERE lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?
       ${only24 ? 'AND is_24h = 1' : ''}`,
  ).bind(box.minLat, box.maxLat, box.minLng, box.maxLng).all<any>();

  const nearby = results
    .map((cl) => ({ ...cl, distance_km: Math.round(haversineKm(lat, lng, cl.lat, cl.lng) * 10) / 10 }))
    .filter((cl) => cl.distance_km <= radius)
    .sort((a, b) => a.distance_km - b.distance_km);

  return c.json({ clinics: nearby });
});

// GET /clinics — ทั้งหมด (สำหรับ dev/map เต็ม)
clinics.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT * FROM clinics ORDER BY name`).all();
  return c.json({ clinics: results });
});

export default clinics;
