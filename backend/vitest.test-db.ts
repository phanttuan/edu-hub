import 'dotenv/config';

/**
 * Cơ sở dữ liệu dành riêng cho kiểm thử (CS-64).
 * Nhiều file kiểm thử dọn dữ liệu bằng deleteMany → tuyệt đối không được chạy trên cơ sở dữ liệu phát triển.
 * - Ưu tiên TEST_DATABASE_URL; không có thì lấy DATABASE_URL và thêm hậu tố `_test` vào tên cơ sở dữ liệu
 *   (classroom_hub → classroom_hub_test). Trong CI, DATABASE_URL đã trỏ sẵn vào cơ sở dữ liệu `_test`.
 * - Tên cơ sở dữ liệu không kết thúc bằng `_test` → dừng ngay, không chạy kiểm thử nào.
 * Tạo cơ sở dữ liệu kiểm thử lần đầu: `npm run test:db:prepare`.
 */
const DEFAULT_FALLBACK_TEST_DB_URL = 'postgresql://postgres:postgres@localhost:5432/classroom_hub_test';

export function resolveTestDatabaseUrl(options: { allowFallback?: boolean } = {}): string {
  const raw =
    process.env.TEST_DATABASE_URL ||
    process.env.DATABASE_URL ||
    (options.allowFallback ? DEFAULT_FALLBACK_TEST_DB_URL : undefined);
  if (!raw) {
    throw new Error('Chưa cấu hình TEST_DATABASE_URL hoặc DATABASE_URL cho kiểm thử');
  }
  const url = new URL(raw);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('Cơ sở dữ liệu kiểm thử phải dùng URL PostgreSQL.');
  }
  let dbName = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!process.env.TEST_DATABASE_URL && !dbName.endsWith('_test')) {
    dbName = `${dbName}_test`;
    url.pathname = `/${dbName}`;
  }
  if (!dbName.endsWith('_test')) {
    throw new Error(
      `Từ chối chạy kiểm thử trên cơ sở dữ liệu "${dbName}": tên phải kết thúc bằng "_test" để không xóa nhầm dữ liệu thật`,
    );
  }
  return url.toString();
}
