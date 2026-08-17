// Cursor-based pagination helper (มาตรฐานกลางของฟีเจอร์ใหม่ — ดู SPEC-overview §2.1)
//
// รูปแบบ cursor = base64url ของ "{sortValue}|{id}" (เช่น "{created_at}|{id}")
// SQL pattern: อ่าน limit+1 แถวเพื่อรู้ว่ามีหน้าถัดไป แล้วสร้าง next_cursor จากแถวสุดท้าย
//   WHERE (created_at < ? OR (created_at = ? AND id < ?)) ORDER BY created_at DESC, id DESC LIMIT ?+1
// (ใช้รูปขยายแทน row-value tuple comparison เพื่อความเข้ากันได้ของ SQLite)

const LIMIT_DEFAULT = 20;
const LIMIT_MAX = 50;

// ---- base64url (เหมือน crypto.ts แต่ทำงานกับสตริง ASCII ของ cursor) ----
function b64urlEncode(s: string): string {
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(s: string): string {
  const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : '';
  return atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
}

/** จำกัด limit ให้อยู่ในช่วง 1..50 (default 20) */
export function parseLimit(raw?: string | null): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return LIMIT_DEFAULT;
  return Math.min(Math.floor(n), LIMIT_MAX);
}

/** สร้าง cursor แบบ opaque จากค่า sort (เช่น created_at หรือ price) + id */
export function encodeCursor(sortValue: string | number, id: string): string {
  return b64urlEncode(`${sortValue}|${id}`);
}

/**
 * ถอด cursor -> [sortValue, id] หรือ null ถ้า cursor เพี้ยน/ว่าง
 * (id อาจมี '|' ในทางทฤษฎีไม่ได้เพราะเป็น uuid; split ครั้งเดียวจึงปลอดภัย)
 */
export function decodeCursor(cursor?: string | null): { sort: string; id: string } | null {
  if (!cursor) return null;
  try {
    const raw = b64urlDecode(cursor);
    const idx = raw.indexOf('|');
    if (idx < 0) return null;
    return { sort: raw.slice(0, idx), id: raw.slice(idx + 1) };
  } catch {
    return null;
  }
}

/**
 * ตัดผลลัพธ์ (ที่ query มา limit+1 แถว) เป็นหนึ่งหน้า + next_cursor
 * makeCursor รับแถวสุดท้ายที่จะคืน แล้วสร้าง cursor สำหรับหน้าถัดไป
 */
export function paginate<T>(
  rows: T[],
  limit: number,
  makeCursor: (row: T) => string,
): { items: T[]; next_cursor: string | null } {
  if (rows.length > limit) {
    const items = rows.slice(0, limit);
    return { items, next_cursor: makeCursor(items[items.length - 1]) };
  }
  return { items: rows, next_cursor: null };
}
