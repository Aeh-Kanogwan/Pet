// Social graph + visibility helpers ที่ใช้ร่วมระหว่าง routes/social.ts และ routes/media.ts
// ดู SPEC-social §4 (กติกาการเห็น) และ §3.8 (friendships)

/** เนื้อหาที่มี visibility (posts / stories) — เฉพาะฟิลด์ที่ใช้ตัดสินสิทธิ์ */
export type VisibleContent = {
  visibility: string;
  moderation_status: string;
  author_user_id: string;
};

/**
 * เป็นเพื่อนกันไหม (status='accepted' คู่ใดคู่หนึ่งของสองทิศ)
 * a === b ถือว่า "ตัวเอง" -> true (เจ้าของเห็นของตัวเองเสมอ)
 */
export async function areFriends(db: D1Database, a: string, b: string): Promise<boolean> {
  if (a === b) return true;
  const row = await db
    .prepare(
      `SELECT 1 FROM friendships
       WHERE status = 'accepted'
         AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))
       LIMIT 1`,
    )
    .bind(a, b, b, a)
    .first();
  return !!row;
}

/**
 * ผู้เรียก (viewerId, อาจเป็น null ถ้าไม่ login) มีสิทธิ์เห็นเนื้อหานี้ไหม
 * กติกา (SPEC-social §4):
 *  - moderation_status='removed' -> ซ่อนจากทุกคนรวมเจ้าของ
 *  - เจ้าของเห็นของตัวเองทุกกรณี (ยกเว้น removed)
 *  - public -> ทุกคน
 *  - friends -> เจ้าของหรือเพื่อน (ต้อง login)
 *  - private -> เฉพาะเจ้าของ
 */
export async function canView(
  db: D1Database,
  content: VisibleContent,
  viewerId: string | null,
): Promise<boolean> {
  if (content.moderation_status === 'removed') return false;
  const isOwner = viewerId != null && viewerId === content.author_user_id;
  if (isOwner) return true;
  // ไม่ใช่เจ้าของ -> hidden/pending ก็ไม่เห็น (เฉพาะ visible)
  if (content.moderation_status !== 'visible') return false;
  if (content.visibility === 'public') return true;
  if (content.visibility === 'private') return false;
  // friends
  if (viewerId == null) return false;
  return areFriends(db, content.author_user_id, viewerId);
}
