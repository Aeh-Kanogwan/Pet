// Input validation helpers — safe JSON body parsing + shared validators
// ใช้ manual validation (ไม่พึ่ง zod) ให้เข้ากับสไตล์เดิมของโค้ด

import type { Context } from 'hono';

/**
 * อ่าน JSON body แบบปลอดภัย — ถ้า body ว่าง/เพี้ยน/ไม่ใช่ object จะไม่ throw
 * แต่คืน Response 400 { error: 'invalid_json' } ให้ handler return ต่อได้ทันที
 *
 * การใช้งาน:
 *   const [b, err] = await readJson<Record<string, unknown>>(c);
 *   if (err) return err;
 */
export async function readJson<T = Record<string, unknown>>(
  c: Context<any>,
): Promise<[T, null] | [null, Response]> {
  try {
    const data = await c.req.json();
    // กันกรณี "null" / array / primitive — handler ทุกตัวคาดหวัง object
    if (data === null || typeof data !== 'object' || Array.isArray(data)) {
      return [null, c.json({ error: 'invalid_json' }, 400)];
    }
    return [data as T, null];
  } catch {
    return [null, c.json({ error: 'invalid_json' }, 400)];
  }
}

/** ตรวจว่า lat/lng เป็นตัวเลขจริงและอยู่ในช่วงพิกัดโลกที่ถูกต้อง */
export function isValidLatLng(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/** น้ำหนัก (กก.) ต้องเป็นบวกและอยู่ในช่วงที่สมเหตุสมผล */
export function isValidWeightKg(w: unknown): boolean {
  const n = Number(w);
  return Number.isFinite(n) && n > 0 && n <= 200;
}

/**
 * ชนิดเลือดที่ถูกต้องต่อชนิดสัตว์ — fallback ใช้ตอน DB ยังไม่พร้อม/ทดสอบ
 * ค่าจริงดึงจาก blood_types table ผ่าน /master/blood-types
 */
export const BLOOD_TYPES: Record<string, string[]> = {
  dog: ['DEA 1.1+', 'DEA 1.1-', 'DEA 1.2', 'DEA 3', 'DEA 4', 'DEA 5', 'DEA 7'],
  cat: ['A', 'B', 'AB'],
};

/** ดึง blood type codes จาก DB — ใช้ใน route ที่ต้องการ validate แบบ real-time */
export async function getBloodTypeCodes(db: D1Database, species: string): Promise<string[]> {
  const { results } = await db
    .prepare(`SELECT code FROM blood_types WHERE species = ? ORDER BY sort_order`)
    .bind(species)
    .all<{ code: string }>();
  // fallback เป็น constant ถ้า table ยังว่าง (เช่น ก่อน migrate)
  return results.length ? results.map((r) => r.code) : (BLOOD_TYPES[species] ?? []);
}

/** รัศมี SOS/donor ที่อนุญาต */
export const ALLOWED_RADIUS_KM = [5, 10, 15, 20];

// ---------------------------------------------------------------------
// ค่า enum ที่ใช้ร่วมข้ามฟีเจอร์ใหม่ (Ads / Diary / Social) — ดู SPEC-overview §2.3/§2.4
// ---------------------------------------------------------------------
/** ระดับการมองเห็นของเนื้อหา social */
export const VISIBILITY = ['public', 'friends', 'private'] as const;
/** สถานะ moderation (hook สำหรับ Legal ต่อยอด) */
export const MODERATION_STATUS = ['visible', 'pending', 'hidden', 'removed'] as const;
/** สถานะประกาศขาย */
export const AD_STATUS = ['active', 'expired', 'sold', 'hidden'] as const;
/** อารมณ์ของบันทึกไดอารี่ */
export const DIARY_MOODS = ['happy', 'normal', 'sad', 'worried', 'sick', 'excited'] as const;
/** เหตุผลการรายงานเนื้อหา (Legal ปรับเพิ่มได้ภายหลัง) */
export const REPORT_REASONS = ['spam', 'scam', 'prohibited_item', 'offensive', 'other'] as const;

/** ชนิด/ขนาดไฟล์รูปที่อนุญาตสำหรับ media upload (ดู SPEC-overview §2.2) */
export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB

/**
 * ตรวจไฟล์รูปที่อัปโหลด — คืน error code ถ้าไม่ผ่าน, null ถ้าผ่าน
 * ใช้ร่วมทุก endpoint อัปโหลดรูป (ads/diary/posts/stories)
 */
export function validateImageFile(file: File): string | null {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) return 'unsupported_media_type';
  if (file.size > MAX_IMAGE_BYTES) return 'file_too_large';
  return null;
}

/**
 * เปรียบเทียบสตริงแบบ constant-time เพื่อกัน timing attack (เช่น admin token)
 * หมายเหตุ: ความยาวที่ต่างกันจะรู้ได้ (limitation มาตรฐาน) แต่ค่าเนื้อในไม่รั่ว
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  if (ba.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ba.length; i++) diff |= ba[i] ^ bb[i];
  return diff === 0;
}
