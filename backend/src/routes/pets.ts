// Pet profile CRUD + donor profile + ตำแหน่งเจ้าของ
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { Env, AppVariables } from '../types';

type Ctx = Context<{ Bindings: Env; Variables: AppVariables }>;
import { uid } from '../lib/crypto';
import { requireAuth } from '../lib/auth';
import { readJson, isValidLatLng, isValidWeightKg, BLOOD_TYPES, ALLOWED_RADIUS_KM } from '../lib/validate';

const pets = new Hono<{ Bindings: Env; Variables: AppVariables }>();
pets.use('*', requireAuth);

const SPECIES = ['dog', 'cat'];

// GET /pets — รายการสัตว์เลี้ยงของผู้ใช้ (พร้อมสถานะผู้บริจาค)
pets.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT p.*, d.is_donor, d.eligible, d.radius_km, d.available
     FROM pets p LEFT JOIN donor_profiles d ON d.pet_id = p.id
     WHERE p.user_id = ? ORDER BY p.created_at DESC`,
  ).bind(c.get('userId')).all();
  return c.json({ pets: results });
});

// POST /pets — สร้างโปรไฟล์สัตว์เลี้ยง
pets.post('/', async (c) => {
  const [b, err] = await readJson<Record<string, unknown>>(c);
  if (err) return err;
  const name = String(b.name || '').trim();
  const species = String(b.species || '');
  if (!name) return c.json({ error: 'name_required' }, 400);
  if (!SPECIES.includes(species)) return c.json({ error: 'invalid_species' }, 400);

  const bloodType = b.blood_type ? String(b.blood_type) : null;
  if (bloodType && !BLOOD_TYPES[species].includes(bloodType)) {
    return c.json({ error: 'invalid_blood_type', valid: BLOOD_TYPES[species] }, 400);
  }

  let weightKg: number | null = null;
  if (b.weight_kg !== undefined && b.weight_kg !== null && b.weight_kg !== '') {
    if (!isValidWeightKg(b.weight_kg)) return c.json({ error: 'invalid_weight' }, 400);
    weightKg = Number(b.weight_kg);
  }

  const id = uid('p_');
  await c.env.DB.prepare(
    `INSERT INTO pets (id, user_id, name, species, breed, sex, birth_date, weight_kg, blood_type, allergies, photo_url)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    id, c.get('userId'), name, species,
    b.breed ?? null, b.sex ?? 'unknown', b.birth_date ?? null,
    weightKg, bloodType, b.allergies ?? null, b.photo_url ?? null,
  ).run();

  const pet = await c.env.DB.prepare(`SELECT * FROM pets WHERE id = ?`).bind(id).first();
  return c.json({ pet }, 201);
});

// helper: ยืนยันว่า pet เป็นของผู้ใช้
async function ownPet(c: Ctx, petId: string): Promise<boolean> {
  const row = await c.env.DB.prepare(`SELECT user_id FROM pets WHERE id = ?`)
    .bind(petId).first<{ user_id: string }>();
  return !!row && row.user_id === c.get('userId');
}

// GET /pets/:id — โปรไฟล์ + วัคซีน (Pet Passport)
pets.get('/:id', async (c) => {
  const id = c.req.param('id');
  if (!(await ownPet(c, id))) return c.json({ error: 'not_found' }, 404);
  const pet = await c.env.DB.prepare(
    `SELECT p.*, d.is_donor, d.eligible, d.radius_km, d.available
     FROM pets p LEFT JOIN donor_profiles d ON d.pet_id = p.id WHERE p.id = ?`,
  ).bind(id).first();
  const { results: vaccines } = await c.env.DB.prepare(
    `SELECT * FROM vaccine_records WHERE pet_id = ? AND verified = 1 ORDER BY dose_date DESC`,
  ).bind(id).all();
  return c.json({ pet, vaccines });
});

// PATCH /pets/:id — แก้ไขข้อมูล
pets.patch('/:id', async (c) => {
  const id = c.req.param('id');
  if (!(await ownPet(c, id))) return c.json({ error: 'not_found' }, 404);
  const [b, err] = await readJson<Record<string, unknown>>(c);
  if (err) return err;

  // validate ค่าที่สำคัญก่อนเขียน
  if ('weight_kg' in b && b.weight_kg !== null && b.weight_kg !== '') {
    if (!isValidWeightKg(b.weight_kg)) return c.json({ error: 'invalid_weight' }, 400);
  }
  if ('blood_type' in b && b.blood_type !== null && b.blood_type !== '') {
    const cur = await c.env.DB.prepare(`SELECT species FROM pets WHERE id = ?`)
      .bind(id).first<{ species: string }>();
    const valid = cur ? BLOOD_TYPES[cur.species] : undefined;
    if (!valid || !valid.includes(String(b.blood_type))) {
      return c.json({ error: 'invalid_blood_type', valid: valid ?? [] }, 400);
    }
  }

  const fields = ['name', 'breed', 'sex', 'birth_date', 'weight_kg', 'blood_type', 'allergies', 'photo_url'];
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const f of fields) {
    if (f in b) { sets.push(`${f} = ?`); vals.push(b[f]); }
  }
  if (!sets.length) return c.json({ error: 'no_fields' }, 400);
  sets.push(`updated_at = datetime('now')`);
  vals.push(id);
  await c.env.DB.prepare(`UPDATE pets SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();
  const pet = await c.env.DB.prepare(`SELECT * FROM pets WHERE id = ?`).bind(id).first();
  return c.json({ pet });
});

// PUT /pets/:id/donor — ตั้งค่าโปรไฟล์ผู้บริจาค (Donor Setup)
pets.put('/:id/donor', async (c) => {
  const id = c.req.param('id');
  if (!(await ownPet(c, id))) return c.json({ error: 'not_found' }, 404);
  const [b, err] = await readJson<Record<string, unknown>>(c);
  if (err) return err;
  const radius = Number(b.radius_km ?? 15);
  if (!ALLOWED_RADIUS_KM.includes(radius)) return c.json({ error: 'invalid_radius' }, 400);

  await c.env.DB.prepare(
    `INSERT INTO donor_profiles (pet_id, is_donor, eligible, eligibility_json, radius_km, available, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(pet_id) DO UPDATE SET
       is_donor=excluded.is_donor, eligible=excluded.eligible,
       eligibility_json=excluded.eligibility_json, radius_km=excluded.radius_km,
       available=excluded.available, updated_at=datetime('now')`,
  ).bind(
    id,
    b.is_donor ? 1 : 0,
    b.eligible ? 1 : 0,
    b.eligibility_json ? JSON.stringify(b.eligibility_json) : null,
    radius,
    b.available === false ? 0 : 1,
  ).run();
  const donor = await c.env.DB.prepare(`SELECT * FROM donor_profiles WHERE pet_id = ?`).bind(id).first();
  return c.json({ donor });
});

// POST /pets/location — อัปเดตพิกัดล่าสุดของเจ้าของ (ใช้คำนวณรัศมี SOS)
pets.post('/location', async (c) => {
  const [body, err] = await readJson<{ lat?: number; lng?: number }>(c);
  if (err) return err;
  const { lat, lng } = body;
  if (!isValidLatLng(lat, lng)) return c.json({ error: 'invalid_coords' }, 400);
  await c.env.DB.prepare(
    `UPDATE users SET last_lat = ?, last_lng = ?, last_loc_at = datetime('now') WHERE id = ?`,
  ).bind(lat, lng, c.get('userId')).run();
  return c.json({ ok: true });
});

export default pets;
