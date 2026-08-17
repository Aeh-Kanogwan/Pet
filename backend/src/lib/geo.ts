// การคำนวณระยะทางเชิงภูมิศาสตร์ (Haversine) สำหรับ SOS matchmaking

const EARTH_RADIUS_KM = 6371;

const toRad = (deg: number) => (deg * Math.PI) / 180;

/** ระยะทางระหว่างสองพิกัด (กิโลเมตร) */
export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return EARTH_RADIUS_KM * 2 * Math.asin(Math.sqrt(a));
}

/**
 * bounding box คร่าว ๆ (กรองใน SQL ก่อน แล้วค่อยคำนวณ Haversine ให้แม่นยำ)
 * ลดจำนวนแถวที่ต้องคำนวณระยะจริง — สำคัญเมื่อ dataset ใหญ่
 */
export function boundingBox(lat: number, lng: number, radiusKm: number) {
  const latDelta = radiusKm / 111; // 1 องศา lat ≈ 111 km
  const lngDelta = radiusKm / (111 * Math.cos(toRad(lat)) || 1);
  return {
    minLat: lat - latDelta,
    maxLat: lat + latDelta,
    minLng: lng - lngDelta,
    maxLng: lng + lngDelta,
  };
}
