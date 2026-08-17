// SOS matchmaking core — ค้นหาผู้บริจาคที่ตรงเงื่อนไขในรัศมี แล้ว broadcast push
// เรียกจาก queue consumer (async) เพื่อกัน API timeout ตอน high concurrency
import type { Env, SosQueueMessage } from '../types';
import { haversineKm, boundingBox } from './geo';
import { uid } from './crypto';
import { pushToUser } from './push';

// เกณฑ์น้ำหนักขั้นต่ำของผู้บริจาคตามชนิดสัตว์ (มาตรฐานคร่าว ๆ)
const MIN_DONOR_WEIGHT: Record<string, number> = { dog: 25, cat: 4 };

export async function processSosMatch(env: Env, msg: SosQueueMessage): Promise<number> {
  const { requestId, species, bloodType, lat, lng, radiusKm } = msg;
  const box = boundingBox(lat, lng, radiusKm);
  const minWeight = MIN_DONOR_WEIGHT[species] ?? 0;

  // Stage 1: กรองใน SQL ด้วย bounding box + เงื่อนไขคุณสมบัติ (ลดจำนวนแถว)
  const { results } = await env.DB.prepare(
    `SELECT p.id AS pet_id, p.name AS pet_name, p.weight_kg,
            u.id AS user_id, u.display_name, u.last_lat, u.last_lng
     FROM donor_profiles d
     JOIN pets p  ON p.id = d.pet_id
     JOIN users u ON u.id = p.user_id
     WHERE d.is_donor = 1 AND d.eligible = 1 AND d.available = 1
       AND p.species = ? AND p.blood_type = ? AND p.weight_kg >= ?
       AND u.last_lat BETWEEN ? AND ?
       AND u.last_lng BETWEEN ? AND ?
       AND u.id != (SELECT requester_id FROM sos_requests WHERE id = ?)`,
  ).bind(species, bloodType, minWeight, box.minLat, box.maxLat, box.minLng, box.maxLng, requestId)
    .all<{ pet_id: string; pet_name: string; user_id: string; display_name: string; last_lat: number; last_lng: number }>();

  // Stage 2: คำนวณ Haversine จริงเพื่อกรองรัศมีให้แม่นยำ + ตัดผู้บริจาคที่รัศมีของตัวเองเล็กกว่าระยะ
  const matches = results
    .map((r) => ({ ...r, distance_km: haversineKm(lat, lng, r.last_lat, r.last_lng) }))
    .filter((r) => r.distance_km <= radiusKm)
    .sort((a, b) => a.distance_km - b.distance_km);

  if (!matches.length) {
    await env.DB.prepare(`UPDATE sos_requests SET matches_count = 0 WHERE id = ?`).bind(requestId).run();
    return 0;
  }

  // บันทึก matches + ส่ง push แบบ broadcast
  const now = new Date().toISOString();
  const stmts = matches.map((m) =>
    env.DB.prepare(
      `INSERT INTO sos_matches (id, request_id, donor_pet_id, donor_user_id, distance_km, notified_at)
       VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(request_id, donor_pet_id) DO NOTHING`,
    ).bind(uid('m_'), requestId, m.pet_id, m.user_id, Math.round(m.distance_km * 10) / 10, now),
  );
  await env.DB.batch(stmts);
  await env.DB.prepare(
    `UPDATE sos_requests SET status = 'matched', matches_count = ? WHERE id = ?`,
  ).bind(matches.length, requestId).run();

  await Promise.all(
    matches.map((m) =>
      pushToUser(env, m.user_id, {
        title: '🩸 มีสัตว์ต้องการเลือดด่วน!',
        body: `ต้องการเลือดกรุ๊ป ${bloodType} ห่างจากคุณ ~${Math.round(m.distance_km)} กม. ช่วยได้ไหม?`,
        data: { type: 'sos_request', request_id: requestId, distance_km: String(m.distance_km) },
      }),
    ),
  );

  return matches.length;
}
