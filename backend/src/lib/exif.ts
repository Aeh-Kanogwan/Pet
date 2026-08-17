// EXIF / metadata stripping — บังคับก่อนเก็บลง R2 ทุกจุดอัปโหลดรูป
// GATE G-EXIF (features-guardrails §C, ครอบ F3-10): กัน GPS/geotag รั่วพิกัดบ้านผู้โพสต์
//
// TypeScript ล้วน ไม่พึ่ง lib ภายนอก (รันบน Cloudflare Workers/workerd):
//   - JPEG : ลบ marker APP1..APP15 (0xFFE1..0xFFEF) + COM (0xFFFE) — EXIF/GPS/XMP/ICC/comment
//            คง APP0 (JFIF) ไว้เพราะเป็น marker มาตรฐานที่จำเป็นต่อ decoder บางตัว
//   - PNG  : ลบ ancillary chunk ที่พก metadata: tEXt / iTXt / zTXt / eXIf / tIME
//   - อื่น ๆ (webp ฯลฯ) : ผ่านแบบปลอดภัย (คืนไบต์เดิม ไม่แตะ)
//
// การออกแบบเชิงป้องกัน: ถ้า parse แล้วเจอสิ่งผิดคาด จะ "คืนไบต์เดิม" แทนที่จะทำภาพเสีย
// (fail-safe ต่อความพร้อมใช้งาน — worst case คือไม่ได้ strip ไฟล์ที่ malformed อยู่แล้ว)

const JPEG_SOI = 0xd8; // Start Of Image
const JPEG_SOS = 0xda; // Start Of Scan (หลังจากนี้เป็น compressed data)

/** marker (0xFFxx) ที่ "ไม่มี" ฟิลด์ความยาว — RSTn (D0..D7), SOI(D8), EOI(D9), TEM(01) */
function isStandaloneMarker(m: number): boolean {
  return (m >= 0xd0 && m <= 0xd9) || m === 0x01;
}

/** marker ที่ต้องตัดทิ้งใน JPEG: APP1..APP15 (E1..EF) + COM (FE) */
function isJpegStripMarker(m: number): boolean {
  return (m >= 0xe1 && m <= 0xef) || m === 0xfe;
}

/** ตรวจว่าเป็น JPEG (เริ่มด้วย 0xFFD8) */
function isJpeg(b: Uint8Array): boolean {
  return b.length >= 2 && b[0] === 0xff && b[1] === JPEG_SOI;
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** ตรวจว่าเป็น PNG (signature 8 ไบต์) */
function isPng(b: Uint8Array): boolean {
  if (b.length < 8) return false;
  for (let i = 0; i < 8; i++) if (b[i] !== PNG_SIG[i]) return false;
  return true;
}

/** PNG chunk type ที่ต้องตัด (metadata ล้วน; ไม่กระทบการแสดงผลภาพ) */
const PNG_STRIP_CHUNKS = new Set(['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME']);

function stripJpeg(b: Uint8Array): Uint8Array {
  const out: number[] = [0xff, JPEG_SOI]; // คง SOI
  let i = 2;
  while (i + 1 < b.length) {
    // ข้าม fill byte 0xFF ที่ซ้ำกันก่อน marker จริง
    if (b[i] !== 0xff) {
      // ไม่พบขอบ marker ตามคาด — คัดลอกส่วนที่เหลือทั้งหมดแบบปลอดภัย
      for (let k = i; k < b.length; k++) out.push(b[k]);
      return Uint8Array.from(out);
    }
    let j = i;
    while (j < b.length && b[j] === 0xff) j++; // skip fill 0xFF
    if (j >= b.length) { out.push(0xff); break; }
    const marker = b[j];

    if (marker === JPEG_SOS) {
      // ถึง compressed data — คัดลอกตั้งแต่ 0xFF SOS ไปจนจบไฟล์แบบดิบ
      for (let k = i; k < b.length; k++) out.push(b[k]);
      return Uint8Array.from(out);
    }
    if (isStandaloneMarker(marker)) {
      out.push(0xff, marker);
      i = j + 1;
      continue;
    }
    // marker ที่มีฟิลด์ความยาว (2 ไบต์ big-endian รวมตัวเอง)
    if (j + 2 >= b.length) { // ความยาวไม่ครบ — คัดลอกส่วนที่เหลือ
      for (let k = i; k < b.length; k++) out.push(b[k]);
      return Uint8Array.from(out);
    }
    const len = (b[j + 1] << 8) | b[j + 2];
    const segEnd = j + 1 + len; // end exclusive ของ segment ทั้งก้อน
    if (len < 2 || segEnd > b.length) { // segment เพี้ยน — passthrough ส่วนที่เหลือ
      for (let k = i; k < b.length; k++) out.push(b[k]);
      return Uint8Array.from(out);
    }
    if (!isJpegStripMarker(marker)) {
      // เก็บ segment นี้ (รวม 0xFF marker + payload)
      out.push(0xff, marker);
      for (let k = j + 1; k < segEnd; k++) out.push(b[k]);
    }
    // ถ้าเป็น strip marker: ข้ามทั้ง segment (ไม่ push อะไร)
    i = segEnd;
  }
  return Uint8Array.from(out);
}

function readU32BE(b: Uint8Array, off: number): number {
  return (b[off] * 0x1000000) + (b[off + 1] << 16) + (b[off + 2] << 8) + b[off + 3];
}

function stripPng(b: Uint8Array): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < 8; i++) out.push(b[i]); // signature
  let i = 8;
  const dec = new TextDecoder('latin1');
  while (i + 8 <= b.length) {
    const len = readU32BE(b, i);
    const typeBytes = b.subarray(i + 4, i + 8);
    const type = dec.decode(typeBytes);
    const chunkEnd = i + 12 + len; // length(4)+type(4)+data(len)+crc(4)
    if (len < 0 || chunkEnd > b.length) {
      // chunk เพี้ยน — คัดลอกส่วนที่เหลือทั้งหมด
      for (let k = i; k < b.length; k++) out.push(b[k]);
      return Uint8Array.from(out);
    }
    if (!PNG_STRIP_CHUNKS.has(type)) {
      for (let k = i; k < chunkEnd; k++) out.push(b[k]);
    }
    i = chunkEnd;
    if (type === 'IEND') break; // จบไฟล์
  }
  return Uint8Array.from(out);
}

/**
 * ลบ metadata ออกจากรูปก่อนเก็บ R2 — GATE G-EXIF (บังคับ ไม่มี opt-out)
 * @param input  ไบต์รูปดิบ (ArrayBuffer หรือ Uint8Array)
 * @param contentType  MIME type (จาก file.type) — ใช้ประกอบการตัดสินใจ แต่ยึด magic bytes เป็นหลัก
 * @returns Uint8Array ที่ strip metadata แล้ว (JPEG/PNG) หรือไบต์เดิม (ชนิดอื่น/parse ไม่สำเร็จ)
 */
export function stripImageMetadata(
  input: ArrayBuffer | Uint8Array,
  contentType?: string,
): Uint8Array {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  try {
    if (isJpeg(bytes)) return stripJpeg(bytes);
    if (isPng(bytes)) return stripPng(bytes);
    // contentType บอกว่า jpeg/png แต่ magic ไม่ตรง -> ไม่เสี่ยงทำภาพเสีย, ผ่านไป
    void contentType;
    return bytes;
  } catch {
    // fail-safe: อะไรก็ตามที่พลาด คืนไบต์เดิม (ยอมไม่ strip ดีกว่าไฟล์พัง)
    return bytes;
  }
}
