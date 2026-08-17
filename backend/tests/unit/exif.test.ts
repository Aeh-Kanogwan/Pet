// Unit — EXIF/metadata stripping (GATE G-EXIF, ครอบ F3-10 กัน GPS/geotag รั่ว)
import { describe, it, expect } from 'vitest';
import { stripImageMetadata } from '../../src/lib/exif';

// หา subarray (needle) ใน haystack — คืน index หรือ -1
function indexOfBytes(hay: Uint8Array, needle: number[]): number {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}
const ascii = (s: string) => [...s].map((ch) => ch.charCodeAt(0));
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

describe('stripImageMetadata — JPEG', () => {
  // SOI + APP0(JFIF) + APP1(EXIF ที่มี "GPS!") + SOS + scan + EOI
  const jpeg = new Uint8Array([
    0xff, 0xd8,                                                                         // SOI
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, // APP0 JFIF (len 16)
    0xff, 0xe1, 0x00, 0x0c, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x47, 0x50, 0x53, 0x21, // APP1 "Exif\0\0GPS!" (len 12)
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,                         // SOS header (len 8)
    0x12, 0x34, 0x56, 0x78,                                                             // scan data
    0xff, 0xd9,                                                                         // EOI
  ]);

  it('ลบ APP1 (EXIF/GPS) segment ออกทั้งหมด', () => {
    const out = stripImageMetadata(jpeg, 'image/jpeg');
    // ไม่มี marker APP1 (FF E1) เหลืออยู่
    expect(indexOfBytes(out, [0xff, 0xe1])).toBe(-1);
    // ไม่มีสตริง "Exif" และ "GPS!" หลงเหลือ
    expect(indexOfBytes(out, ascii('Exif'))).toBe(-1);
    expect(indexOfBytes(out, ascii('GPS!'))).toBe(-1);
  });

  it('คง SOI, APP0(JFIF), scan data และ EOI ไว้ครบ (ภาพไม่พัง)', () => {
    const out = stripImageMetadata(jpeg, 'image/jpeg');
    expect(out[0]).toBe(0xff);
    expect(out[1]).toBe(0xd8);                          // SOI
    expect(indexOfBytes(out, [0xff, 0xe0])).toBe(2);    // APP0 ตามหลัง SOI ทันที
    expect(indexOfBytes(out, ascii('JFIF'))).toBeGreaterThan(0);
    expect(indexOfBytes(out, [0x12, 0x34, 0x56, 0x78])).toBeGreaterThan(0); // scan data
    expect(out[out.length - 2]).toBe(0xff);
    expect(out[out.length - 1]).toBe(0xd9);             // EOI
  });

  it('ผลลัพธ์สั้นลงเท่ากับขนาด APP1 ที่ถูกตัด (2 marker + 12)', () => {
    const out = stripImageMetadata(jpeg, 'image/jpeg');
    expect(out.length).toBe(jpeg.length - 14); // FF E1 + (len 12) = 14 ไบต์
  });
});

describe('stripImageMetadata — PNG', () => {
  const png = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,                                     // signature
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0xde, 0xad, 0xbe, 0xef, // IHDR (13 data + crc)
    0x00, 0x00, 0x00, 0x0b, 0x74, 0x45, 0x58, 0x74, 0x47, 0x50, 0x53, 0x3a, 0x31, 0x2e, 0x32, 0x33, 0x34, 0x35, 0x36, 0x11, 0x22, 0x33, 0x44, // tEXt "GPS:1.23456" (11 data + crc)
    0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,             // IEND
  ]);

  it('ลบ ancillary chunk tEXt (metadata) แต่คง IHDR/IEND', () => {
    const out = stripImageMetadata(png, 'image/png');
    expect(indexOfBytes(out, ascii('tEXt'))).toBe(-1);
    expect(indexOfBytes(out, ascii('GPS:1.23456'))).toBe(-1);
    expect(indexOfBytes(out, ascii('IHDR'))).toBeGreaterThan(0);
    expect(indexOfBytes(out, ascii('IEND'))).toBeGreaterThan(0);
    // signature คงอยู่
    expect(indexOfBytes(out, PNG_SIG)).toBe(0);
  });
});

describe('stripImageMetadata — ชนิดอื่น (passthrough ปลอดภัย)', () => {
  it('WebP/ไบต์ที่ไม่ใช่ JPEG/PNG -> คืนไบต์เดิมไม่เปลี่ยน', () => {
    const webp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, // RIFF....WEBP
      0x01, 0x02, 0x03, 0x04,
    ]);
    const out = stripImageMetadata(webp, 'image/webp');
    expect(Array.from(out)).toEqual(Array.from(webp));
  });

  it('ไบต์ว่าง/สั้นมาก -> ไม่ throw', () => {
    expect(() => stripImageMetadata(new Uint8Array([]), 'image/jpeg')).not.toThrow();
    expect(() => stripImageMetadata(new Uint8Array([0xff]), 'image/jpeg')).not.toThrow();
  });
});
