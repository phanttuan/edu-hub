/**
 * Tạo (nếu chưa có) và cập nhật cấu trúc cơ sở dữ liệu kiểm thử `<tên>_test` (CS-64).
 * Chạy: npm run test:db:prepare
 */
import { execSync } from 'node:child_process';
import pg from 'pg';
import { resolveTestDatabaseUrl } from '../vitest.test-db.js';

const testUrl = resolveTestDatabaseUrl();
const dbName = decodeURIComponent(new URL(testUrl).pathname.replace(/^\//, ''));

const adminUrl = new URL(testUrl);
adminUrl.pathname = '/postgres';
const client = new pg.Client({ connectionString: adminUrl.toString() });
await client.connect();
try {
  const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
  if (exists.rowCount === 0) {
    // Tên đã được kiểm tra chỉ gồm ký tự hợp lệ của định danh ở bước dưới
    if (!/^[a-zA-Z0-9_]+$/.test(dbName)) throw new Error(`Tên cơ sở dữ liệu không hợp lệ: ${dbName}`);
    await client.query(`CREATE DATABASE "${dbName}"`);
    console.log(`Đã tạo cơ sở dữ liệu kiểm thử ${dbName}`);
  }
} finally {
  await client.end();
}

execSync('npx prisma migrate deploy', { stdio: 'inherit', env: { ...process.env, DATABASE_URL: testUrl } });
console.log(`Cơ sở dữ liệu kiểm thử ${dbName} đã sẵn sàng`);
