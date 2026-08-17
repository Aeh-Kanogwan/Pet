// Master data API — breeds, vaccines, blood_types (public, no auth needed)
import { Hono } from 'hono';
import type { Env, AppVariables } from '../types';

const master = new Hono<{ Bindings: Env; Variables: AppVariables }>();

// GET /master/blood-types?species=dog|cat
master.get('/blood-types', async (c) => {
  const species = c.req.query('species');
  const q = species
    ? `SELECT * FROM blood_types WHERE species = ? ORDER BY sort_order`
    : `SELECT * FROM blood_types ORDER BY species, sort_order`;
  const { results } = species
    ? await c.env.DB.prepare(q).bind(species).all()
    : await c.env.DB.prepare(q).all();
  return c.json({ blood_types: results });
});

// GET /master/breeds?species=dog|cat&popular=1
master.get('/breeds', async (c) => {
  const species = c.req.query('species');
  const popular = c.req.query('popular') === '1';
  const conditions: string[] = [];
  const binds: unknown[] = [];

  if (species) { conditions.push('species = ?'); binds.push(species); }
  if (popular) { conditions.push('is_popular = 1'); }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM breeds ${where} ORDER BY is_popular DESC, sort_order`,
  ).bind(...binds).all();
  return c.json({ breeds: results });
});

// GET /master/vaccines?species=dog|cat|both&category=core|non-core|rabies
master.get('/vaccines', async (c) => {
  const species = c.req.query('species');
  const category = c.req.query('category');
  const conditions: string[] = ['is_active = 1'];
  const binds: unknown[] = [];

  if (species) {
    // species 'both' ใช้กับทั้งหมา+แมว, 'dog' ต้องได้ทั้ง dog และ both ฯลฯ
    conditions.push("(species = ? OR species = 'both')");
    binds.push(species === 'both' ? 'both' : species);
  }
  if (category) { conditions.push('category = ?'); binds.push(category); }

  const { results } = await c.env.DB.prepare(
    `SELECT * FROM vaccines WHERE ${conditions.join(' AND ')} ORDER BY category, sort_order`,
  ).bind(...binds).all();
  return c.json({ vaccines: results });
});

// GET /master/all?species=dog|cat — ดึงทั้งหมดในครั้งเดียว (ให้ client cache)
master.get('/all', async (c) => {
  const species = c.req.query('species');
  const [btRows, brRows, vRows] = await c.env.DB.batch([
    species
      ? c.env.DB.prepare(`SELECT * FROM blood_types WHERE species = ? ORDER BY sort_order`).bind(species)
      : c.env.DB.prepare(`SELECT * FROM blood_types ORDER BY species, sort_order`),
    species
      ? c.env.DB.prepare(`SELECT * FROM breeds WHERE species = ? ORDER BY is_popular DESC, sort_order`).bind(species)
      : c.env.DB.prepare(`SELECT * FROM breeds ORDER BY species, is_popular DESC, sort_order`),
    species && species !== 'both'
      ? c.env.DB.prepare(`SELECT * FROM vaccines WHERE (species = ? OR species = 'both') AND is_active = 1 ORDER BY category, sort_order`).bind(species)
      : c.env.DB.prepare(`SELECT * FROM vaccines WHERE is_active = 1 ORDER BY species, category, sort_order`),
  ]);
  return c.json({
    blood_types: btRows.results,
    breeds: brRows.results,
    vaccines: vRows.results,
  });
});

export default master;
