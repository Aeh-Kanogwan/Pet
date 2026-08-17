// Unit tests — lib/geo.ts (pure functions, เสถียร ไม่โดน hardening กระทบ)
import { describe, it, expect } from 'vitest';
import { haversineKm, boundingBox } from '../../src/lib/geo';

describe('haversineKm', () => {
  it('จุดเดียวกัน = 0 km', () => {
    expect(haversineKm(13.72, 100.58, 13.72, 100.58)).toBe(0);
  });

  it('จุดใกล้กันมาก ~0 (ต่างกันเล็กน้อย)', () => {
    const d = haversineKm(13.72, 100.58, 13.7201, 100.5801);
    expect(d).toBeGreaterThan(0);
    expect(d).toBeLessThan(0.05); // < 50 เมตร
  });

  it('1 องศา latitude ≈ 111.19 km (คำนวณมือได้)', () => {
    // ระยะตามเส้น meridian: R * (1 deg in rad) = 6371 * pi/180 ≈ 111.19 km
    const d = haversineKm(0, 0, 1, 0);
    expect(d).toBeCloseTo(111.19, 1);
  });

  it('1 องศา longitude ที่เส้นศูนย์สูตร ≈ 111.19 km', () => {
    const d = haversineKm(0, 0, 0, 1);
    expect(d).toBeCloseTo(111.19, 1);
  });

  it('ระยะที่รู้คำตอบ: กรุงเทพฯ -> เชียงใหม่ ≈ 580 km (±15)', () => {
    // BKK (13.7563, 100.5018) -> CNX (18.7883, 98.9853)
    const d = haversineKm(13.7563, 100.5018, 18.7883, 98.9853);
    expect(d).toBeGreaterThan(565);
    expect(d).toBeLessThan(595);
  });

  it('สมมาตร: d(A,B) === d(B,A)', () => {
    const ab = haversineKm(13.72, 100.58, 13.85, 100.5);
    const ba = haversineKm(13.85, 100.5, 13.72, 100.58);
    expect(ab).toBeCloseTo(ba, 10);
  });

  it('longitude 1 องศาที่ละติจูดสูงกว่า สั้นกว่าที่เส้นศูนย์สูตร', () => {
    const atEquator = haversineKm(0, 0, 0, 1);
    const atBkk = haversineKm(13.72, 100, 13.72, 101);
    expect(atBkk).toBeLessThan(atEquator);
  });
});

describe('boundingBox', () => {
  it('ครอบจุดศูนย์กลางเสมอ (min < center < max)', () => {
    const box = boundingBox(13.72, 100.58, 15);
    expect(box.minLat).toBeLessThan(13.72);
    expect(box.maxLat).toBeGreaterThan(13.72);
    expect(box.minLng).toBeLessThan(100.58);
    expect(box.maxLng).toBeGreaterThan(100.58);
  });

  it('latDelta = radiusKm / 111', () => {
    const r = 15;
    const box = boundingBox(13.72, 100.58, r);
    expect(box.maxLat - 13.72).toBeCloseTo(r / 111, 6);
    expect(13.72 - box.minLat).toBeCloseTo(r / 111, 6);
  });

  it('lngDelta กว้างกว่า latDelta เมื่ออยู่นอกเส้นศูนย์สูตร (หาร cos(lat))', () => {
    const box = boundingBox(13.72, 100.58, 15);
    const latDelta = box.maxLat - 13.72;
    const lngDelta = box.maxLng - 100.58;
    expect(lngDelta).toBeGreaterThan(latDelta);
  });

  it('รัศมีใหญ่กว่า -> box ใหญ่กว่า', () => {
    const small = boundingBox(13.72, 100.58, 5);
    const big = boundingBox(13.72, 100.58, 20);
    expect(big.maxLat - big.minLat).toBeGreaterThan(small.maxLat - small.minLat);
  });

  it('bounding box ครอบคลุมจุดที่อยู่ในรัศมีจริง (haversine)', () => {
    const lat = 13.72;
    const lng = 100.58;
    const r = 15;
    const box = boundingBox(lat, lng, r);
    // จุดที่อยู่ ~4 km ทางเหนือ-ออก ต้องอยู่ใน box
    const near = { lat: 13.756, lng: 100.61 };
    expect(haversineKm(lat, lng, near.lat, near.lng)).toBeLessThan(r);
    expect(near.lat).toBeGreaterThanOrEqual(box.minLat);
    expect(near.lat).toBeLessThanOrEqual(box.maxLat);
    expect(near.lng).toBeGreaterThanOrEqual(box.minLng);
    expect(near.lng).toBeLessThanOrEqual(box.maxLng);
  });
});
