# EduHub

Hệ thống quản lý học tập (LMS) cho giáo viên và học viên: khóa học, chủ đề, học liệu, bài tập, đề kiểm tra,
sổ điểm, lịch, thông báo thời gian thực, cùng các tính năng AI hỗ trợ giáo viên (đề xuất cấu trúc khóa học,
mục tiêu học tập, sinh câu hỏi, phân tích đề, tình hình học tập) — mọi kết quả AI đều chờ giáo viên duyệt.

| Thư mục | Nội dung |
|---|---|
| `backend/` | API NestJS 12 + Prisma 7 + PostgreSQL 16 — xem [backend/README.md](backend/README.md) |
| `frontend/` | Giao diện Next.js 16 (App Router, React) |
| `docs/` | Tài liệu rà soát và đề xuất nâng cấp |
| `scripts/` | Script dùng chung (tự đồng bộ phụ thuộc khi `package-lock.json` đổi) |
| `.github/` | CI/CD (`workflows/ci-cd.yml`), Dependabot |
| `.githooks/` | Kiểm tra trước khi commit (lint + kiểu trên phần thay đổi) |
| `docker-compose.yml`, `*/Dockerfile` | Chạy toàn hệ thống bằng Docker — xem [DEPLOYMENT.md](DEPLOYMENT.md) |

## Bắt đầu nhanh (máy phát triển)

Yêu cầu: Node 24, PostgreSQL 16. Redis là tùy chọn khi chạy một instance.

```bash
# Backend — http://localhost:5000/api/v1
cd backend
npm install
cp .env.example .env      # điền DATABASE_URL, JWT_SECRET, JWT_REFRESH_SECRET (tối thiểu 32 ký tự)…
npm run start:dev         # áp migration, sinh Prisma Client và khởi động API

# Frontend — http://localhost:3000
cd frontend
npm install
cp .env.example .env.local   # NEXT_PUBLIC_API_URL, NEXT_PUBLIC_GOOGLE_CLIENT_ID
npm run dev
```

Để nạp tài khoản và khóa học mẫu trên máy phát triển, chạy `npm run seed` trong thư mục backend.

Tài liệu API (Swagger) khi chạy ở máy phát triển: http://localhost:5000/api/v1/docs.

### Kiểm tra trước khi commit

`npm install` trong `backend/` hoặc `frontend/` tự bật hook `.githooks/pre-commit` (script `prepare` đặt
`git config core.hooksPath .githooks`; bỏ qua êm nếu không có git, vd. khi build Docker). Hook chỉ xét file đã stage:
`oxlint` + `tsc --noEmit` cho backend, `eslint` + `tsc --noEmit` cho frontend. Bật thủ công:
`git config core.hooksPath .githooks`. Bỏ qua một lần khi thật cần: `SKIP_PRECOMMIT=1 git commit …`.

## Kiểm thử

Kiểm thử backend chạy trên cơ sở dữ liệu riêng có tên kết thúc bằng `_test` và từ chối chạy trên cơ sở dữ liệu khác:

```bash
cd backend
npm run test:db:prepare   # tạo + migrate cơ sở dữ liệu kiểm thử
npm test                  # unit + integration
npm run test:e2e          # đầu-cuối
```

```bash
cd backend
npm run test:cov          # unit + integration kèm độ phủ (ngưỡng chống tụt trong vitest.config.ts)
```

`npm run test:e2e` gồm cả **ma trận quyền** (`backend/test/permission-matrix.e2e-spec.ts`): tự duyệt mọi route đã đăng
ký và khẳng định 401 khi không có token, 403 với vai trò không được phép; danh sách route công khai được so với ảnh
chụp đã duyệt — thêm route `@Public()` mới thì cập nhật ảnh chụp có chủ đích (`-u`).

Frontend (`frontend/`): `npm run lint`, `npx next typegen && npm run typecheck`, `npm test`.

Kiểu dữ liệu API sinh tự động: `npm run openapi:export` (backend) rồi `npm run api:types` (frontend) — xem
[DEPLOYMENT.md › Tài liệu API](DEPLOYMENT.md#9-tài-liệu-api-openapi).

## CI

Mỗi push lên `main` / `develop` và mỗi pull request chạy (`.github/workflows/ci-cd.yml`):

- **backend-check** — lint, kiểm tra kiểu, unit / integration kèm ngưỡng độ phủ, e2e (gồm ma trận quyền) trên
  PostgreSQL 16, kiểm tra `openapi.json` khớp mã nguồn, build.
- **frontend-check** — lint, kiểm tra kiểu, kiểm thử đơn vị, kiểm tra `lib/types/api.generated.ts` khớp đặc tả, build,
  ngân sách dung lượng JS từng route (`scripts/check-bundle-budget.mjs`).
- **dependency-audit** — `npm audit` phụ thuộc production: lỗ hổng mức critical chặn merge, mức thấp hơn chỉ báo cáo.
- **e2e-playwright** — dựng PostgreSQL, migrate + seed, chạy backend + frontend thật rồi chạy Playwright
  (`frontend/e2e/`; bỏ qua khi thư mục chưa có kiểm thử).

Dependabot (`.github/dependabot.yml`) mở pull request cập nhật phụ thuộc hằng tuần (gộp bản minor / patch).

## Triển khai

Xem **[DEPLOYMENT.md](DEPLOYMENT.md)**: kiến trúc, bảng biến môi trường theo dev / staging / production, Docker
Compose, quy trình phát hành (`prisma migrate deploy` là bước riêng trước khi bật bản mới), sao lưu và khôi phục
PostgreSQL, giám sát (`/health`, `/ready`, `/metrics`, Sentry), mở rộng nhiều instance. Tóm tắt: tạo tài khoản quản
trị bằng `npm run admin:create`, **không** chạy seed ở production.

## Giấy phép

[MIT](LICENSE) © 2026 Nhóm 02 – EduHub
