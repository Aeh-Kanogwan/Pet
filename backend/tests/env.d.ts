// Type augmentation สำหรับ cloudflare:test — ให้ env มี bindings ที่เราใช้ใน test
import type { D1Migration } from '@cloudflare/vitest-pool-workers';

declare module 'cloudflare:test' {
  interface ProvidedEnv {
    DB: D1Database;
    MEDIA: R2Bucket;
    SOS_QUEUE: Queue;
    JWT_SECRET: string;
    ENVIRONMENT: string;
    SOS_RADIUS_KM: string;
    ADMIN_TOKEN: string;
    TEST_MIGRATIONS: D1Migration[];
  }
}
