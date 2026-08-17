// Vaccine tracker: upload+OCR (สร้าง record แบบ unverified) -> user ยืนยัน -> list
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { Env, AppVariables } from '../types';
import { uid } from '../lib/crypto';
import { requireAuth } from '../lib/auth';
import { runVaccineOcr } from '../lib/ocr';
import { readJson } from '../lib/validate';
import { stripImageMetadata } from '../lib/exif';

type Ctx = Context<{ Bindings: Env; Variables: AppVariables }>;

// mount ที่ root ('/') จึง "ไม่" ใช้ use('*') (wildcard จะ leak ไป route อื่น) — ใส่ requireAuth ราย route แทน
const vaccines = new Hono<{ Bindings: Env; Variables: AppVariables }>();

async function ownPet(c: Ctx, petId: string): Promise<boolean> {
  const row = await c.env.DB.prepare(`SELECT user_id FROM pets WHERE id = ?`)
    .bind(petId).first<{ user_id: string }>();
  return !!row && row.user_id === c.get('userId');
}

// POST /pets/:petId/vaccines/scan — อัปโหลดรูปสมุดวัคซีน -> R2 -> OCR
// รับ multipart/form-data (field: image) คืน record ที่ verified=0 ให้ผู้ใช้ตรวจ
vaccines.post('/pets/:petId/vaccines/scan', requireAuth, async (c) => {
  const petId = c.req.param('petId')!;
  if (!(await ownPet(c, petId))) return c.json({ error: 'not_found' }, 404);

  const form = await c.req.formData();
  const file = form.get('image');
  if (!(file instanceof File)) return c.json({ error: 'image_required' }, 400);

  const bytes = await file.arrayBuffer();
  // GATE G-EXIF: strip metadata ก่อนเก็บ R2 (pixels ไม่เปลี่ยน จึงใช้กับ OCR ได้เหมือนเดิม)
  const clean = stripImageMetadata(bytes, file.type);
  const key = `vaccines/${petId}/${uid('img_')}`;
  await c.env.MEDIA.put(key, clean, { httpMetadata: { contentType: file.type } });

  let ocr;
  try {
    ocr = await runVaccineOcr(c.env, bytes, file.type || 'image/jpeg');
  } catch (e) {
    return c.json({ error: 'ocr_failed', message: String(e), image_url: key }, 502);
  }

  // สร้าง record แบบ verified=0 ต่อรายการที่สกัดได้ (Human-in-the-loop)
  const created: unknown[] = [];
  const stmts = ocr.vaccines.map((v) => {
    const id = uid('v_');
    created.push({ id, ...v, verified: 0 });
    return c.env.DB.prepare(
      `INSERT INTO vaccine_records
         (id, pet_id, vaccine_name, dose_date, next_due_date, vet_name, lot_number, source, image_url, ocr_raw_json, verified)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'ocr', ?, ?, 0)`,
    ).bind(
      id, petId, v.vaccine_name, v.dose_date ?? null, v.next_due_date ?? null,
      v.vet_name ?? null, v.lot_number ?? null, key, JSON.stringify(ocr.raw),
    );
  });
  if (stmts.length) await c.env.DB.batch(stmts);

  return c.json({ ok: true, image_url: key, extracted: created, needs_confirmation: true });
});

// GET /pets/:petId/vaccines — ประวัติวัคซีน (verified=1) หรือ ?pending=1
vaccines.get('/pets/:petId/vaccines', requireAuth, async (c) => {
  const petId = c.req.param('petId')!;
  if (!(await ownPet(c, petId))) return c.json({ error: 'not_found' }, 404);
  const pending = c.req.query('pending') === '1';
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM vaccine_records WHERE pet_id = ? AND verified = ? ORDER BY dose_date DESC`,
  ).bind(petId, pending ? 0 : 1).all();
  return c.json({ vaccines: results });
});

// POST /pets/:petId/vaccines — เพิ่มรายการเอง (manual, verified ทันที)
vaccines.post('/pets/:petId/vaccines', requireAuth, async (c) => {
  const petId = c.req.param('petId')!;
  if (!(await ownPet(c, petId))) return c.json({ error: 'not_found' }, 404);
  const [b, err] = await readJson<Record<string, unknown>>(c);
  if (err) return err;
  if (!b.vaccine_name) return c.json({ error: 'vaccine_name_required' }, 400);
  const id = uid('v_');
  await c.env.DB.prepare(
    `INSERT INTO vaccine_records (id, pet_id, vaccine_name, dose_date, next_due_date, vet_name, lot_number, source, verified)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'manual', 1)`,
  ).bind(id, petId, b.vaccine_name, b.dose_date ?? null, b.next_due_date ?? null, b.vet_name ?? null, b.lot_number ?? null).run();
  const rec = await c.env.DB.prepare(`SELECT * FROM vaccine_records WHERE id = ?`).bind(id).first();
  return c.json({ vaccine: rec }, 201);
});

// PATCH /vaccines/:id/confirm — ผู้ใช้ตรวจแก้แล้วยืนยัน (verified=1)
vaccines.patch('/vaccines/:id/confirm', requireAuth, async (c) => {
  const id = c.req.param('id');
  // ตรวจสิทธิ์ผ่าน join pets
  const rec = await c.env.DB.prepare(
    `SELECT v.id FROM vaccine_records v JOIN pets p ON p.id = v.pet_id
     WHERE v.id = ? AND p.user_id = ?`,
  ).bind(id, c.get('userId')).first();
  if (!rec) return c.json({ error: 'not_found' }, 404);

  const b = await c.req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
  const fields = ['vaccine_name', 'dose_date', 'next_due_date', 'vet_name', 'lot_number'];
  const sets: string[] = ['verified = 1'];
  const vals: unknown[] = [];
  for (const f of fields) {
    if (f in b) { sets.push(`${f} = ?`); vals.push(b[f]); }
  }
  vals.push(id);
  await c.env.DB.prepare(`UPDATE vaccine_records SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();
  const updated = await c.env.DB.prepare(`SELECT * FROM vaccine_records WHERE id = ?`).bind(id).first();
  return c.json({ vaccine: updated });
});

// DELETE /vaccines/:id
vaccines.delete('/vaccines/:id', requireAuth, async (c) => {
  const id = c.req.param('id');
  const rec = await c.env.DB.prepare(
    `SELECT v.id FROM vaccine_records v JOIN pets p ON p.id = v.pet_id
     WHERE v.id = ? AND p.user_id = ?`,
  ).bind(id, c.get('userId')).first();
  if (!rec) return c.json({ error: 'not_found' }, 404);
  await c.env.DB.prepare(`DELETE FROM vaccine_records WHERE id = ?`).bind(id).run();
  return c.json({ ok: true });
});

export default vaccines;
