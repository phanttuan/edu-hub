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
| `.github/workflows/` | CI |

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

## Kiểm thử

Kiểm thử backend chạy trên cơ sở dữ liệu riêng có tên kết thúc bằng `_test` và từ chối chạy trên cơ sở dữ liệu khác:

```bash
cd backend
npm run test:db:prepare   # tạo + migrate cơ sở dữ liệu kiểm thử
npm test                  # unit + integration
npm run test:e2e          # đầu-cuối
```

Frontend: `npm run lint` và `npx next typegen && npx tsc --noEmit` trong `frontend/`.

## CI

Mỗi push lên `main` / `develop` và mỗi pull request chạy: lint, kiểm tra kiểu, kiểm thử unit / integration / e2e
của backend trên PostgreSQL, build backend và frontend, cùng báo cáo `npm audit` (chỉ thông tin, không chặn merge).

## Triển khai

Xem mục **Triển khai (production)** trong [backend/README.md](backend/README.md): biến môi trường,
`prisma migrate deploy`, tạo tài khoản quản trị bằng `npm run admin:create` (không chạy seed ở production),
`npm run start:prod`. Frontend build bằng `npm run build` và chạy `npm run start` với `NEXT_PUBLIC_API_URL`
trỏ tới API.

## Giấy phép

[MIT](LICENSE) © 2026 Nhóm 02 – EduHub
