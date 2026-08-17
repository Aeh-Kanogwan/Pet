// Vitest config using Cloudflare Workers pool (miniflare) — รัน test ใน workerd runtime จริง
// vitest 4 API: ใช้ plugin cloudflareTest() (แทน defineWorkersConfig เดิม)
// อ้าง wrangler.toml เป็น source of truth ของ bindings (D1/R2/Queues); isolated per-test storage เป็น default
import path from 'node:path';
import { defineConfig } from 'vitest/config';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-pool-workers';

export default defineConfig(async () => {
  // อ่าน migrations ทั้งหมดจาก ./migrations แล้ว inject เป็น binding
  // ให้ setup file (tests/apply-migrations.ts) apply เข้า D1 test ก่อนรัน test
  const migrations = await readD1Migrations(path.join(__dirname, 'migrations'));

  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.toml' },
        miniflare: {
          // vars/secrets สำหรับ test env (JWT_SECRET เป็น secret ไม่ได้อยู่ใน wrangler.toml)
          bindings: {
            TEST_MIGRATIONS: migrations,
            JWT_SECRET: 'test-secret-for-vitest',
            ENVIRONMENT: 'development',
            SOS_RADIUS_KM: '15',
            ADMIN_TOKEN: 'test-admin-token',
          },
        },
      }),
    ],
    test: {
      setupFiles: ['./tests/apply-migrations.ts'],
    },
  };
});
