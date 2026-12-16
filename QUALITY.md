# Quản lý Chất lượng Mã nguồn & Nợ Kỹ thuật — EduHub

Tài liệu này mô tả quy ước mã nguồn (Coding Convention), quy trình phân tích tĩnh, kiểm soát bảo mật và danh mục nợ kỹ thuật (Technical Debt) của dự án **EduHub**.

---

## 1. Quy ước mã nguồn (Coding Convention)

### 1.1. Backend (`backend/`)
- **Nền tảng & Module:** NestJS 12, TypeScript 6 dạng ES Modules (`"type": "module"`). Mọi đường dẫn import tương đối dùng hậu tố `.js`.
- **Tổ chức theo miền nghiệp vụ:** Mỗi nghiệp vụ đặt trong một thư mục riêng dưới `backend/src/modules/<module>/` (`controller`, `service`, `dto/`, `*.spec.ts`). Thành phần dùng chung (guard, decorator, filter, interceptor, Redis, queue, observability) đặt tại `backend/src/common/`.
- **Xác thực & Phân quyền:**
  - Mọi route mặc định yêu cầu đăng nhập qua `JwtAuthGuard`; route công khai phải khai báo tường minh `@Public()` và được kiểm chứng bằng ảnh chụp trong `backend/test/permission-matrix.e2e-spec.ts`.
  - Phân quyền vai trò qua `RolesGuard` + `@Roles(...)`; quyền tài nguyên khóa học qua `CourseMemberGuard` / `CourseOwnerGuard`; thao tác ghi của quản trị viên yêu cầu `@AdminWritable()`.
- **Kiểm tra đầu vào & CSDL:**
  - Mọi body/query/param đều đi qua DTO với `class-validator` và `ValidationPipe` (`whitelist: true`).
  - Mọi thay đổi lược đồ CSDL thực hiện qua `backend/prisma/schema.prisma` và migration (`npx prisma migrate dev`), tuyệt đối không sửa tay `src/generated/prisma/`.
- **Kiểm tra tĩnh & định dạng:** `oxlint` (`npm run lint`), `tsc --noEmit --incremental false`, `prettier`.

### 1.2. Frontend (`frontend/`)
- **Nền tảng:** Next.js 16 (App Router, `proxy.ts`), React 19, TypeScript 5, Tailwind CSS 4.
- **Tổ chức giao diện:** Phân tách theo vai trò tại `frontend/app/{admin,teacher,student}/`; thành phần tái sử dụng đặt tại `frontend/components/ui/`; toàn bộ lệnh gọi API trình duyệt đi qua `frontend/lib/api/http-client.ts` và TanStack Query.
- **Đồng bộ kiểu API:** Không tự định nghĩa lại kiểu request trùng với backend — dùng kiểu sinh tự động tại `frontend/lib/types/api.generated.ts` (`npm run openapi:export` → `npm run api:types`).
- **Đa ngôn ngữ & Trợ năng:** Không hardcode chuỗi hiển thị, khai báo đồng bộ trong `frontend/lib/i18n/vi.json` và `en.json`. Tuân thủ `eslint-plugin-jsx-a11y` và kiểm thử WCAG 2.1 AA bằng `@axe-core/playwright`.
- **Kiểm tra tĩnh:** `eslint` (`npm run lint`), `npx next typegen && npm run typecheck`, kiểm tra ngân sách JS từng route (`node scripts/check-bundle-budget.mjs`, mặc định ≤ 600 kB gzip).

### 1.3. Quy ước Git & Review
- **Định dạng commit:** Conventional Commits (`feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`).
- **Nhánh & Pull Request:** Phát triển trên nhánh tính năng / `develop`, hợp nhất vào `main` qua Pull Request có review giữa các thành viên và chỉ merge khi toàn bộ cổng CI xanh.
- **Pre-commit hook:** `.githooks/pre-commit` tự chạy `oxlint`/`eslint` và `tsc --noEmit` trên các tệp đã stage trước khi tạo commit.

---

## 2. Phân tích tĩnh, Trùng lặp mã & Quét bảo mật

Các cổng kiểm soát tự động chạy trên mỗi Pull Request và mỗi lần push vào `main` / `develop` ([`.github/workflows/ci-cd.yml`](.github/workflows/ci-cd.yml)):

| Hạng mục | Công cụ / Lệnh | Ngưỡng đạt chuẩn |
|---|---|---|
| Linting Backend | `oxlint src/ test/` | **0 lỗi** |
| Linting & Trợ năng Frontend | `eslint` + `eslint-plugin-jsx-a11y` | **0 lỗi** |
| Kiểm tra kiểu tĩnh | `tsc --noEmit` (backend & frontend) | **0 lỗi** |
| Đồng bộ hợp đồng API | `openapi:export` + `api:types` + `git diff --exit-code` | **0 sai lệch** |
| Quét lỗ hổng phụ thuộc | `npm audit --omit=dev` (backend & frontend) | **0 lỗ hổng Critical** |
| Quét lộ Secret / API Key | `gitleaks detect --source .` (toàn bộ lịch sử Git) | **0 secret lộ** (xuất artifact `gitleaks-report.json`) |
| Trùng lặp mã nguồn | Đo khối ≥ 10 dòng giống nhau trên 613 tệp `src/` + `frontend/` | **2,33%** (đạt ngưỡng ≤ 3%) |
| Ngân sách dung lượng JS | `frontend/scripts/check-bundle-budget.mjs` | **≤ 600 kB gzip/route** |

---

## 3. Danh mục Nợ Kỹ thuật (Technical Debt Register)

| Mã | Hạng mục nợ kỹ thuật | Mức độ | Tác động hiện tại | Kế hoạch xử lý |
|---|---|---|---|---|
| **TD-01** | Phần lớn endpoint API chưa khai báo lớp Response DTO tường minh trong Swagger/OpenAPI | Trung bình | `api.generated.ts` kiểm tra chặt request/param nhưng kiểu response nhiều chỗ vẫn phải định nghĩa tay ở `frontend/lib/types/` | Bổ sung dần Response DTO theo từng module ưu tiên (`auth`, `course`, `quiz`, `gradebook`) và chuyển dần frontend sang đọc hoàn toàn từ `api.generated.ts` |
| **TD-02** | Triển khai production trên 1 máy chủ Azure VM (Docker Compose) | Trung bình | Khi thay container `backend`/`frontend` có khoảng gián đoạn ngắn ~5–10 giây (chưa zero-downtime) | Kiến trúc app đã stateless + dùng Redis adapter; khi mở rộng quy mô chuyển sang Azure Container Apps / AKS với rolling update ≥ 2 replica |
| **TD-03** | Sao lưu PostgreSQL tự động (`pg_dump` hằng ngày) hiện lưu cục bộ trên ổ đĩa VM | Cao | Nếu hỏng ổ đĩa hoặc mất toàn bộ VM sẽ mất cả bản sao lưu gần nhất | Gắn thêm `rclone` ở cuối cron backup để đồng bộ bản nén `.sql.gz` sang Cloudflare R2 hoặc Azure Blob Storage khác vùng |
| **TD-04** | Worker nền (AI, gửi email, xuất `.zip`, dọn dữ liệu) chạy chung tiến trình với API | Thấp | Tải xuất file lớn hoặc nhiều tác vụ AI đồng thời chia sẻ CPU/RAM với luồng phục vụ HTTP | Hệ thống đã hỗ trợ sẵn cờ `JOB_WORKER_ENABLED` và `JOB_WORKER_QUEUES`; khi tải tăng tách service `worker` riêng trong `docker-compose.prod.yml` |
| **TD-05** | Ngưỡng chặn độ phủ toàn cục trong `backend/vitest.config.ts` vẫn đang cấu hình ở mức 60% lines (dù kết quả đo thực tế trên CI bằng `npm run test:cov` đã đạt 81,24% lines; statements 79,32%, functions 78,32%, branches 71,32%) | Trung bình | Nếu không nâng ngưỡng chặn tương xứng với độ phủ thực tế, các PR mới có thể làm tụt độ phủ mà cổng CI chưa cảnh báo kịp | Nâng `coverage.thresholds` trong `backend/vitest.config.ts` lên ≥ 70% toàn cục để khóa chặt chất lượng và chống tụt độ phủ |
| **TD-06** | Hạ tầng Azure VM và Cloudflare Tunnel đang dựng thủ công qua giao diện web | Thấp | Tốn thời gian dựng lại nếu cần tạo thêm môi trường Staging song song | Mã hóa hạ tầng bằng Terraform / Bicep để tái lập môi trường nhất quán chỉ bằng một lệnh |
