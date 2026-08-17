// Tests — lib/matchmaking.ts (processSosMatch)
// หมายเหตุ: matchmaking.ts export เฉพาะ processSosMatch ซึ่งพึ่ง D1 (ไม่ใช่ pure function)
// จึงทดสอบผ่าน pool-workers + D1 local จริง: seed ผู้บริจาคหลายเงื่อนไข แล้วยืนยันว่าจับคู่/คัดออกถูกต้อง
import { describe, it, expect, beforeEach } from 'vitest';
import { env } from 'cloudflare:test';
import { processSosMatch } from '../../src/lib/matchmaking';
import type { SosQueueMessage } from '../../src/types';

// ศูนย์กลางคำขอ (สุขุมวิท กทม.)
const REQ_LAT = 13.72;
const REQ_LNG = 100.58;

async function addUser(id: string, lat: number, lng: number) {
  await env.DB.prepare(
    `INSERT INTO users (id, phone, display_name, auth_provider, last_lat, last_lng)
     VALUES (?, ?, ?, 'phone', ?, ?)`,
  ).bind(id, `+66${id}`, id, lat, lng).run();
}

async function addPet(id: string, userId: string, species: string, blood: string, weight: number) {
  await env.DB.prepare(
    `INSERT INTO pets (id, user_id, name, species, blood_type, weight_kg)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).bind(id, userId, id, species, blood, weight).run();
}

async function addDonor(petId: string, isDonor: number, eligible: number, available: number, radius = 15) {
  await env.DB.prepare(
    `INSERT INTO donor_profiles (pet_id, is_donor, eligible, available, radius_km)
     VALUES (?, ?, ?, ?, ?)`,
  ).bind(petId, isDonor, eligible, available, radius).run();
}

async function addRequest(id: string, requesterId: string, species: string, blood: string) {
  await env.DB.prepare(
    `INSERT INTO sos_requests (id, requester_id, species, blood_type_needed, clinic_lat, clinic_lng, status)
     VALUES (?, ?, ?, ?, ?, ?, 'searching')`,
  ).bind(id, requesterId, species, blood, REQ_LAT, REQ_LNG).run();
}

async function matchedPetIds(requestId: string): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `SELECT donor_pet_id FROM sos_matches WHERE request_id = ? ORDER BY distance_km ASC`,
  ).bind(requestId).all<{ donor_pet_id: string }>();
  return results.map((r) => r.donor_pet_id);
}

const msg = (requestId: string): SosQueueMessage => ({
  requestId,
  species: 'dog',
  bloodType: 'DEA 1.1-',
  lat: REQ_LAT,
  lng: REQ_LNG,
  radiusKm: 15,
});

beforeEach(async () => {
  // isolatedStorage ให้ตารางว่างหลัง migration แต่ลบซ้ำกันเหตุ order ให้ชัวร์
  await env.DB.exec('DELETE FROM sos_matches');
  await env.DB.exec('DELETE FROM sos_requests');
  await env.DB.exec('DELETE FROM donor_profiles');
  await env.DB.exec('DELETE FROM pets');
  await env.DB.exec('DELETE FROM users');
});

describe('processSosMatch — จับคู่ผู้บริจาคที่ตรงเงื่อนไข', () => {
  it('จับคู่สุนัข กรุ๊ปตรง น้ำหนักผ่าน อยู่ในรัศมี และคัดผู้ที่ไม่ตรงออก', async () => {
    const requester = 'u_req';
    await addUser(requester, REQ_LAT, REQ_LNG);
    await addRequest('sos_1', requester, 'dog', 'DEA 1.1-');

    // MATCH: dog, DEA 1.1-, 30kg, ~1km
    await addUser('u_ok1', 13.727, 100.585);
    await addPet('p_ok1', 'u_ok1', 'dog', 'DEA 1.1-', 30);
    await addDonor('p_ok1', 1, 1, 1);

    // MATCH: dog, DEA 1.1-, 27kg, ~4.5km
    await addUser('u_ok2', 13.756, 100.61);
    await addPet('p_ok2', 'u_ok2', 'dog', 'DEA 1.1-', 27);
    await addDonor('p_ok2', 1, 1, 1);

    // EXCLUDE: กรุ๊ปเลือดผิด
    await addUser('u_blood', 13.725, 100.582);
    await addPet('p_blood', 'u_blood', 'dog', 'DEA 4', 30);
    await addDonor('p_blood', 1, 1, 1);

    // EXCLUDE: น้ำหนักต่ำกว่าเกณฑ์สุนัข (25kg)
    await addUser('u_light', 13.725, 100.582);
    await addPet('p_light', 'u_light', 'dog', 'DEA 1.1-', 20);
    await addDonor('p_light', 1, 1, 1);

    // EXCLUDE: ไกลเกิน 15km (นอก bounding box)
    await addUser('u_far', 13.95, 100.58);
    await addPet('p_far', 'u_far', 'dog', 'DEA 1.1-', 30);
    await addDonor('p_far', 1, 1, 1);

    // EXCLUDE: ไม่ eligible
    await addUser('u_inelig', 13.725, 100.582);
    await addPet('p_inelig', 'u_inelig', 'dog', 'DEA 1.1-', 30);
    await addDonor('p_inelig', 1, 0, 1);

    // EXCLUDE: ไม่ available
    await addUser('u_unavail', 13.725, 100.582);
    await addPet('p_unavail', 'u_unavail', 'dog', 'DEA 1.1-', 30);
    await addDonor('p_unavail', 1, 1, 0);

    // EXCLUDE: is_donor = 0
    await addUser('u_notdonor', 13.725, 100.582);
    await addPet('p_notdonor', 'u_notdonor', 'dog', 'DEA 1.1-', 30);
    await addDonor('p_notdonor', 0, 1, 1);

    // EXCLUDE: ชนิดผิด (แมว)
    await addUser('u_cat', 13.725, 100.582);
    await addPet('p_cat', 'u_cat', 'cat', 'DEA 1.1-', 30);
    await addDonor('p_cat', 1, 1, 1);

    const n = await processSosMatch(env, msg('sos_1'));

    expect(n).toBe(2);
    // เรียงตามระยะ: ok1 (~1km) ก่อน ok2 (~4.5km)
    expect(await matchedPetIds('sos_1')).toEqual(['p_ok1', 'p_ok2']);
  });

  it('คัดผู้บริจาคที่อยู่ในกรอบ bounding box แต่เกิน 15km จริง (Haversine stage 2)', async () => {
    const requester = 'u_req2';
    await addUser(requester, REQ_LAT, REQ_LNG);
    await addRequest('sos_2', requester, 'dog', 'DEA 1.1-');

    // อยู่มุมกรอบ box (ผ่าน SQL) แต่ระยะจริง > 15km -> ต้องถูกคัดออก stage 2
    await addUser('u_corner', 13.84, 100.71);
    await addPet('p_corner', 'u_corner', 'dog', 'DEA 1.1-', 30);
    await addDonor('p_corner', 1, 1, 1);

    const n = await processSosMatch(env, msg('sos_2'));
    expect(n).toBe(0);
    expect(await matchedPetIds('sos_2')).toEqual([]);
  });

  it('ไม่จับคู่ตัวเอง (ผู้ขอเป็นผู้บริจาคเองก็ถูกตัดด้วย subquery)', async () => {
    const requester = 'u_self';
    await addUser(requester, REQ_LAT, REQ_LNG);
    await addRequest('sos_3', requester, 'dog', 'DEA 1.1-');
    // สัตว์ของผู้ขอเองที่เข้าเกณฑ์ทุกอย่าง
    await addPet('p_self', requester, 'dog', 'DEA 1.1-', 30);
    await addDonor('p_self', 1, 1, 1);

    const n = await processSosMatch(env, msg('sos_3'));
    expect(n).toBe(0);
  });

  it('ไม่มีผู้บริจาค -> matches_count = 0 และ status ไม่เปลี่ยนเป็น matched', async () => {
    const requester = 'u_none';
    await addUser(requester, REQ_LAT, REQ_LNG);
    await addRequest('sos_4', requester, 'dog', 'DEA 1.1-');

    const n = await processSosMatch(env, msg('sos_4'));
    expect(n).toBe(0);
    const row = await env.DB.prepare(
      `SELECT status, matches_count FROM sos_requests WHERE id = ?`,
    ).bind('sos_4').first<{ status: string; matches_count: number }>();
    expect(row!.matches_count).toBe(0);
    expect(row!.status).toBe('searching');
  });

  it('เมื่อจับคู่สำเร็จ อัปเดต status = matched และ matches_count ถูกต้อง', async () => {
    const requester = 'u_req5';
    await addUser(requester, REQ_LAT, REQ_LNG);
    await addRequest('sos_5', requester, 'dog', 'DEA 1.1-');
    await addUser('u_m1', 13.723, 100.581);
    await addPet('p_m1', 'u_m1', 'dog', 'DEA 1.1-', 28);
    await addDonor('p_m1', 1, 1, 1);

    await processSosMatch(env, msg('sos_5'));
    const row = await env.DB.prepare(
      `SELECT status, matches_count FROM sos_requests WHERE id = ?`,
    ).bind('sos_5').first<{ status: string; matches_count: number }>();
    expect(row!.status).toBe('matched');
    expect(row!.matches_count).toBe(1);
  });

  it('แมว: เกณฑ์น้ำหนัก >= 4kg และกรุ๊ป A จับคู่ได้', async () => {
    const requester = 'u_catreq';
    await addUser(requester, REQ_LAT, REQ_LNG);
    await addRequest('sos_6', requester, 'cat', 'A');

    // MATCH: cat A 4.5kg ใกล้
    await addUser('u_cok', 13.724, 100.582);
    await addPet('p_cok', 'u_cok', 'cat', 'A', 4.5);
    await addDonor('p_cok', 1, 1, 1);
    // EXCLUDE: cat A แต่ 3kg (< 4)
    await addUser('u_clight', 13.724, 100.582);
    await addPet('p_clight', 'u_clight', 'cat', 'A', 3.0);
    await addDonor('p_clight', 1, 1, 1);

    const n = await processSosMatch(env, {
      requestId: 'sos_6', species: 'cat', bloodType: 'A', lat: REQ_LAT, lng: REQ_LNG, radiusKm: 15,
    });
    expect(n).toBe(1);
    expect(await matchedPetIds('sos_6')).toEqual(['p_cok']);
  });
});
