// Setup file — apply D1 migrations เข้า test database ก่อนรันทุก test
// migrations ถูกอ่านและ inject เป็น binding TEST_MIGRATIONS ใน vitest.config.ts
import { applyD1Migrations, env } from 'cloudflare:test';

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
