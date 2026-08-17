// Cloudflare bindings + shared types

export type Env = {
  DB: D1Database;
  MEDIA: R2Bucket;
  SOS_QUEUE: Queue<SosQueueMessage>;
  // vars / secrets
  ENVIRONMENT: string;
  SOS_RADIUS_KM: string;
  // comma-separated allowlist ของ origin สำหรับ CORS ตอน production (dev เปิดกว้าง)
  ALLOWED_ORIGINS?: string;
  JWT_SECRET: string;
  AI_VISION_API_KEY?: string;
  FCM_SERVER_KEY?: string;
  GOOGLE_MAPS_API_KEY?: string;
  ADMIN_TOKEN?: string;
};

// payload ที่ push เข้า Cloudflare Queue เพื่อทำ matchmaking แบบ async
export type SosQueueMessage = {
  requestId: string;
  species: 'dog' | 'cat';
  bloodType: string;
  lat: number;
  lng: number;
  radiusKm: number;
};

// context variables (ผู้ใช้ที่ผ่าน auth แล้ว)
export type AppVariables = {
  userId: string;
};

export type BloodTypeDog =
  | 'DEA 1.1+' | 'DEA 1.1-' | 'DEA 1.2' | 'DEA 3' | 'DEA 4' | 'DEA 5' | 'DEA 7';
export type BloodTypeCat = 'A' | 'B' | 'AB';
