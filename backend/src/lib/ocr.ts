// AI Vision OCR สำหรับสมุดวัคซีน
// ใช้ Gemini/Cloud Vision จริงถ้ามี AI_VISION_API_KEY, ไม่งั้น fallback เป็น stub (dev)
import type { Env } from '../types';

export type OcrVaccine = {
  vaccine_name: string;
  dose_date: string | null;      // YYYY-MM-DD
  next_due_date: string | null;
  vet_name?: string | null;
  lot_number?: string | null;
};

export type OcrResult = { vaccines: OcrVaccine[]; raw: unknown };

const PROMPT = `You are an OCR assistant for pet vaccine record books (Thai/English).
Extract every vaccine entry. Return ONLY JSON:
{"vaccines":[{"vaccine_name":string,"dose_date":"YYYY-MM-DD"|null,"next_due_date":"YYYY-MM-DD"|null,"vet_name":string|null,"lot_number":string|null}]}
Convert Thai Buddhist years (พ.ศ.) to Gregorian (ค.ศ.) by subtracting 543.`;

/** เรียก Gemini Vision (REST) เพื่อสกัดข้อมูลวัคซีนจากภาพ */
export async function runVaccineOcr(
  env: Env,
  imageBytes: ArrayBuffer,
  mimeType: string,
): Promise<OcrResult> {
  if (!env.AI_VISION_API_KEY) {
    // ---- STUB: ใช้ตอน dev ที่ยังไม่ได้ตั้ง API key ----
    return {
      vaccines: [
        { vaccine_name: 'Rabies (พิษสุนัขบ้า)', dose_date: '2026-06-01', next_due_date: '2027-06-01', vet_name: null, lot_number: null },
        { vaccine_name: 'DHPP', dose_date: '2026-06-01', next_due_date: '2026-09-01', vet_name: null, lot_number: null },
      ],
      raw: { stub: true },
    };
  }

  const b64 = arrayBufferToBase64(imageBytes);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${env.AI_VISION_API_KEY}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: PROMPT }, { inline_data: { mime_type: mimeType, data: b64 } }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0 },
    }),
  });
  if (!res.ok) throw new Error(`OCR provider error ${res.status}`);
  const data = (await res.json()) as any;
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '{"vaccines":[]}';
  let parsed: { vaccines?: OcrVaccine[] };
  try { parsed = JSON.parse(text); } catch { parsed = { vaccines: [] }; }
  return { vaccines: parsed.vaccines ?? [], raw: data };
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}
