// Clinic ingestion — ดึง รพ./คลินิกสัตว์จาก Google Places API (v1) แล้ว upsert ลง D1
// เรียกจาก Cron (รายชั่วโมง) และ endpoint แอดมิน (manual)
// ต้องมี secret: GOOGLE_MAPS_API_KEY (ไม่มี = ข้าม ไม่ error)
import type { Env } from '../types';

// จุดศูนย์กลางที่จะกวาดหา (ครอบคลุมเมืองใหญ่) — เพิ่ม/แก้ได้ตามพื้นที่ให้บริการ
export const SEARCH_AREAS: { name: string; lat: number; lng: number }[] = [
  { name: 'กรุงเทพฯ-สุขุมวิท', lat: 13.7307, lng: 100.5698 },
  { name: 'กรุงเทพฯ-ลาดพร้าว', lat: 13.8160, lng: 100.5770 },
  { name: 'กรุงเทพฯ-บางนา', lat: 13.6680, lng: 100.6050 },
  { name: 'กรุงเทพฯ-ฝั่งธน', lat: 13.7250, lng: 100.4850 },
  { name: 'นนทบุรี', lat: 13.8590, lng: 100.5140 },
  { name: 'ปทุมธานี-รังสิต', lat: 13.9900, lng: 100.6170 },
  { name: 'สมุทรปราการ', lat: 13.5990, lng: 100.5998 },
  { name: 'เชียงใหม่', lat: 18.7883, lng: 98.9853 },
  { name: 'ขอนแก่น', lat: 16.4419, lng: 102.8360 },
  { name: 'ชลบุรี', lat: 13.3611, lng: 100.9847 },
  { name: 'ภูเก็ต', lat: 7.8804, lng: 98.3923 },
  { name: 'นครราชสีมา', lat: 14.9799, lng: 102.0978 },
];

const QUERIES = ['โรงพยาบาลสัตว์', 'คลินิกรักษาสัตว์'];
const SEARCH_RADIUS_M = 15000;

type PlaceResult = {
  id: string;
  displayName?: { text: string };
  location?: { latitude: number; longitude: number };
  formattedAddress?: string;
  nationalPhoneNumber?: string;
  rating?: number;
  regularOpeningHours?: { weekdayDescriptions?: string[]; periods?: { open?: any; close?: any }[] };
};

/** เดาว่าเปิด 24 ชม. จาก opening hours (best-effort) */
function is24h(hours?: PlaceResult['regularOpeningHours']): number {
  if (!hours) return 0;
  const desc = (hours.weekdayDescriptions || []).join(' ').toLowerCase();
  if (desc.includes('24 hours') || desc.includes('เปิดตลอด 24') || desc.includes('open 24')) return 1;
  // period ที่มี open แต่ไม่มี close = เปิดตลอด
  const alwaysOpen = (hours.periods || []).some((p) => p.open && !p.close);
  return alwaysOpen ? 1 : 0;
}

/** ดึง 1 พื้นที่ + 1 query จาก Places Text Search (v1) */
async function searchArea(env: Env, query: string, lat: number, lng: number): Promise<PlaceResult[]> {
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': env.GOOGLE_MAPS_API_KEY!,
      'X-Goog-FieldMask':
        'places.id,places.displayName,places.location,places.formattedAddress,places.nationalPhoneNumber,places.rating,places.regularOpeningHours',
    },
    body: JSON.stringify({
      textQuery: query,
      languageCode: 'th',
      regionCode: 'TH',
      locationBias: { circle: { center: { latitude: lat, longitude: lng }, radius: SEARCH_RADIUS_M } },
    }),
  });
  if (!res.ok) throw new Error(`Places API ${res.status}: ${await res.text()}`);
  const data = (await res.json()) as { places?: PlaceResult[] };
  return data.places || [];
}

/** upsert 1 clinic เข้า D1 (key = google_place_id) */
async function upsertClinic(env: Env, p: PlaceResult): Promise<boolean> {
  if (!p.location || !p.displayName?.text) return false;
  await env.DB.prepare(
    `INSERT INTO clinics (id, name, lat, lng, address, phone, is_24h, google_place_id, rating, source, verified)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'google', 1)
     ON CONFLICT(google_place_id) DO UPDATE SET
       name=excluded.name, lat=excluded.lat, lng=excluded.lng, address=excluded.address,
       phone=excluded.phone, is_24h=excluded.is_24h, rating=excluded.rating,
       source='google', verified=1`,
  ).bind(
    `clg_${p.id}`, p.displayName.text, p.location.latitude, p.location.longitude,
    p.formattedAddress ?? null, p.nationalPhoneNumber ?? null, is24h(p.regularOpeningHours),
    p.id, p.rating ?? null,
  ).run();
  return true;
}

/**
 * รีเฟรชข้อมูลคลินิก — กวาดทีละ batch เพื่อคุมโควตา/ค่าใช้จ่าย Google Places
 * batchIndex/batchTotal: cron รายชั่วโมงจะหมุนกวาดคนละพื้นที่ในแต่ละชั่วโมง
 */
export async function refreshClinics(
  env: Env,
  opts: { batchIndex?: number; batchTotal?: number } = {},
): Promise<{ ok: boolean; areas: string[]; upserted: number; skipped?: string }> {
  if (!env.GOOGLE_MAPS_API_KEY) {
    return { ok: false, areas: [], upserted: 0, skipped: 'no GOOGLE_MAPS_API_KEY (ใช้ seed แทน)' };
  }

  // เลือกพื้นที่สำหรับ batch นี้ (หมุนตามชั่วโมงเพื่อไม่ยิง Places ทุกพื้นที่พร้อมกัน)
  let areas = SEARCH_AREAS;
  if (opts.batchTotal && opts.batchTotal > 1) {
    const idx = (opts.batchIndex ?? 0) % opts.batchTotal;
    areas = SEARCH_AREAS.filter((_, i) => i % opts.batchTotal! === idx);
  }

  let upserted = 0;
  for (const area of areas) {
    for (const q of QUERIES) {
      try {
        const places = await searchArea(env, q, area.lat, area.lng);
        for (const p of places) {
          if (await upsertClinic(env, p)) upserted++;
        }
      } catch (e) {
        console.error(`[clinics] ${area.name}/${q} failed:`, e);
      }
    }
  }
  console.log(`[clinics] refreshed ${areas.length} area(s), upserted ${upserted}`);
  return { ok: true, areas: areas.map((a) => a.name), upserted };
}
