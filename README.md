# EduHub — Hệ thống Quản lý Học tập (LMS) tích hợp Trợ lý AI

[![Node.js](https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![NestJS](https://img.shields.io/badge/NestJS-12-E0234E?logo=nestjs&logoColor=white)](https://nestjs.com/)
[![Prisma](https://img.shields.io/badge/Prisma-7-2D3748?logo=prisma&logoColor=white)](https://www.prisma.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](https://www.docker.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**EduHub** là nền tảng quản lý học tập (Learning Management System) toàn diện dành cho **Quản trị viên**, **Giáo viên** và **Học viên**, kết hợp hệ thống **Trợ lý AI theo mô hình Human-in-the-Loop** (mọi đề xuất của AI đều ở dạng bản nháp chờ giáo viên rà soát và phê duyệt trước khi áp dụng).

- **Sản phẩm trực tuyến:** [https://eduhubs.app](https://eduhubs.app)
- **Tài liệu triển khai & vận hành:** [DEPLOYMENT.md](DEPLOYMENT.md)
- **Tài liệu Backend chi tiết:** [backend/README.md](backend/README.md)

---

## Tính năng chính

### Giáo viên
- **Quản lý khóa học & học liệu:** Tổ chức khóa học theo chủ đề (module), bài học đa dạng (văn bản Tiptap/KaTeX, video, tệp đính kèm, tài liệu xem trước DOCX/PDF), kiểm soát hiển thị nội dung và mã tham gia lớp học.
- **Bài tập & Đề kiểm tra:** Giao bài tập có hạn nộp, chấm điểm kèm nhận xét; ngân hàng câu hỏi có phân trang/bộ lọc, soạn đề trắc nghiệm tự động chấm điểm, cài đặt thời lượng, hạn đóng đề và hiển thị đáp án.
- **Sổ điểm & Lịch giảng dạy:** Bảng điểm tổng hợp theo khóa học, lưu lịch sử thay đổi điểm, xuất báo cáo Excel; lịch sự kiện gắn trực tiếp với hạn bài tập và bài kiểm tra.
- **Trợ lý AI (Human-in-the-Loop):**
  - Đề xuất cấu trúc khóa học, mục tiêu học tập (Learning Objectives) và kế hoạch giảng dạy theo từng chủ đề.
  - Sinh câu hỏi trắc nghiệm nháp từ học liệu/mục tiêu học tập; phân tích chất lượng đề và gợi ý cải thiện từng câu.
  - Phân tích tình hình học tập của lớp và đề xuất hoạt động theo dõi (follow-up) cho học viên cần hỗ trợ.
  - Hỗ trợ nhà cung cấp chính (**Google Gemini**) kết hợp cơ chế tự động chuyển dự phòng (**Groq / OpenAI-compatible**), giới hạn tần suất và hạn mức theo ngày.

### Học viên
- Tham gia khóa học bằng mã lớp, theo dõi tiến độ học tập theo từng chủ đề và bài học.
- Nộp bài tập, làm bài kiểm tra trực tuyến có đếm ngược thời gian, xem kết quả và giải thích đáp án.
- Xem bảng điểm cá nhân, lịch học/hạn nộp và nhận thông báo thời gian thực qua WebSocket.

### Quản trị viên
- Quản lý người dùng (tìm kiếm, lọc, đổi vai trò có kiểm tra ràng buộc khóa học, khóa/mở tài khoản, cấp lại mật khẩu).
- Quản trị danh sách khóa học toàn hệ thống.
- **Nhật ký kiểm toán (Audit Logs):** Ghi nhận đầy đủ các thao tác quản trị quan trọng.
- **Giám sát sử dụng AI (`/admin/ai-usage`):** Theo dõi tổng lượt gọi, tỉ lệ thành công, độ trễ, mức tiêu thụ token và phân bố theo giáo viên/tính năng.

### Bảo mật & Độ tin cậy
- Xác thực JWT (Access/Refresh Token lưu cookie `HttpOnly`), đăng nhập Google OAuth 2.0, xác thực OTP qua email (Resend) và bảo vệ bằng **Cloudflare Turnstile**.
- Phân quyền RBAC chặt chẽ theo vai trò (`ADMIN`, `TEACHER`, `STUDENT`) và quyền sở hữu tài nguyên, được kiểm chứng tự động bởi bộ test ma trận phân quyền.
- Hàng đợi việc nền (gửi email, xử lý AI, xuất tệp, chốt bài tự động, dọn dẹp dữ liệu định kỳ) hỗ trợ chạy nhiều worker và mở rộng ngang bằng Redis.

---

## Kiến trúc hệ thống

```mermaid
flowchart LR
    U["Trình duyệt Người dùng"] -->|HTTPS| CF["Cloudflare Edge & Tunnel"]
    CF --> FE["Frontend<br/>Next.js 16 · App Router"]
    CF --> BE["Backend API & WebSocket<br/>NestJS 12 · Background Workers"]
    FE -. "SSR / Internal API" .-> BE
    BE --> PG[("PostgreSQL 16<br/>Prisma 7")]
    BE --> RD[("Redis 7<br/>Cache · Rate-limit · Socket Adapter")]
    BE --> EXT["Dịch vụ ngoài<br/>Gemini / Groq · Cloudinary · Resend · Turnstile"]
```

---

## Công nghệ sử dụng

| Tầng | Công nghệ chính |
|---|---|
| **Frontend** | Next.js 16 (App Router), React 19, TypeScript 5, Tailwind CSS 4, TanStack Query, Tiptap, KaTeX, Socket.IO Client |
| **Backend** | NestJS 12, TypeScript, Prisma 7 (`@prisma/adapter-pg`), Socket.IO, class-validator, Swagger/OpenAPI, ExcelJS |
| **Dữ liệu & Hạ tầng** | PostgreSQL 16, Redis 7, Docker & Docker Compose, Cloudflare Tunnel, GitHub Container Registry (GHCR), Azure VM |
| **AI & Tích hợp** | Google Gemini API (chính), Groq / OpenAI-compatible (dự phòng), Cloudinary (lưu trữ tệp), Resend (email OTP), Google OAuth, Cloudflare Turnstile |
| **Kiểm thử & Chất lượng** | Vitest (unit/integration/e2e + coverage), Playwright + `@axe-core/playwright` (E2E & trợ năng), Oxlint, ESLint, `openapi-typescript` |

---

## Cấu trúc dự án

| Đường dẫn | Vai trò |
|---|---|
| `backend/` | Mã nguồn API NestJS 12, schema & migrations Prisma 7, kiểm thử Vitest — xem [backend/README.md](backend/README.md) |
| `frontend/` | Ứng dụng Next.js 16 (App Router), giao diện theo vai trò, kiểm thử Vitest & Playwright E2E |
| `docker-compose.yml` | Khởi chạy toàn hệ thống bằng Docker cho môi trường phát triển |
| `docker-compose.prod.yml` | Cấu hình production cho Azure VM (PostgreSQL + Redis + Migrate + Backend + Frontend + Cloudflare Tunnel) |
| `.github/workflows/ci-cd.yml` | Pipeline CI/CD tự động: kiểm thử đa tầng, build/push GHCR, deploy SSH và smoke test |
| `.githooks/` | Pre-commit hook kiểm tra lint và kiểu dữ liệu trên các tệp đã stage |
| `scripts/` | Script hỗ trợ đồng bộ phụ thuộc khi `package-lock.json` thay đổi |
| `DEPLOYMENT.md` | Hướng dẫn chi tiết kiến trúc, biến môi trường, triển khai Azure VM, sao lưu và giám sát |

---

## Bắt đầu nhanh (Local Development)

### Yêu cầu
- **Node.js 24** và **npm**
- **PostgreSQL 16** (Redis 7 là tùy chọn khi chạy 1 instance cục bộ)

### Chạy trực tiếp trên máy

```bash
# 1. Backend — http://localhost:5000/api/v1 (Swagger: /api/v1/docs)
cd backend
npm install
cp .env.example .env          # điền DATABASE_URL, JWT_SECRET, JWT_REFRESH_SECRET (≥ 32 ký tự)...
npm run start:dev             # tự chạy migrate, sinh Prisma Client, nạp dữ liệu kiểm thử nếu CSDL trống rồi khởi động API

# 2. Frontend — http://localhost:3000
cd frontend
npm install
cp .env.example .env.local    # điền NEXT_PUBLIC_API_URL, NEXT_PUBLIC_GOOGLE_CLIENT_ID...
npm run dev
```

#### Dữ liệu kiểm thử (khuyên dùng)

CSDL **trống** (chưa có tài khoản nào) → `npm run start:dev` tự nạp bộ dữ liệu kiểm thử đầy đủ: 12 khóa học (~30 học viên / lớp),
~150 tài khoản, phủ mọi trạng thái (bài tập đã chấm / chờ chấm / quá hạn / nộp trễ / chưa mở / nháp / ẩn / thùng rác, đề nhiều lượt,
lượt đang làm dở, hạn riêng, khóa đã kết thúc / lưu trữ, tài khoản bị khóa / phải đổi mật khẩu…). Tắt bằng `SEED_AUTO=false` trong `backend/.env`.

```bash
cd backend
npm run seed:test         # tạo lại dữ liệu kiểm thử bất cứ lúc nào (chỉ đụng tới 12 khóa kiểm thử + tài khoản @eduhub.test)
npm run seed:test:excel   # xuất lại file Excel hướng dẫn kiểm thử từ dữ liệu đang có
```

Mật khẩu chung `Password123@`. Danh sách tài khoản, khóa học, trạng thái từng bài tập / đề và **59 kịch bản kiểm thử** nằm trong
`docs/test-data/EduHub-du-lieu-kiem-thu.xlsx` — file tự sinh sau mỗi lần seed trên máy bạn (không đưa lên git).
Mọi hạn chót tính theo lúc chạy seed → dữ liệu cũ vài ngày thì chạy lại `npm run seed:test`.

Bộ dữ liệu mẫu cũ (vẫn dùng cho kiểm thử Playwright trên CI): `npm run seed`, lớp demo AI: `npm run seed:demo`.

### Chạy bằng Docker Compose (local)

```bash
docker compose up --build
```

### Hook kiểm tra trước khi commit

`npm install` trong `backend/` hoặc `frontend/` tự kích hoạt `.githooks/pre-commit` (chạy `oxlint` + `tsc --noEmit` cho backend, `eslint` + `tsc --noEmit` cho frontend trên các tệp đã stage). Bật thủ công bằng `git config core.hooksPath .githooks`; bỏ qua một lần khi thật cần bằng `SKIP_PRECOMMIT=1 git commit …`.

---

## Kiểm thử & Đồng bộ hợp đồng API

### Backend (`backend/`)
Kiểm thử backend chỉ chạy trên cơ sở dữ liệu có tên kết thúc bằng `_test` để bảo vệ dữ liệu phát triển:

```bash
npm run test:db:prepare   # tạo và áp migration cho DB _test
npm test                  # unit + integration
npm run test:cov          # kiểm thử kèm độ phủ (ngưỡng chống tụt trong vitest.config.ts)
npm run test:e2e          # kiểm thử đầu-cuối (gồm ma trận phân quyền 401/403 toàn bộ route)
```

### Frontend (`frontend/`)

```bash
npm run lint                          # ESLint + jsx-a11y
npx next typegen && npm run typecheck # kiểm tra kiểu TypeScript
npm test                              # unit test (Vitest)
npm run test:e2e                      # E2E & kiểm tra trợ năng a11y (Playwright + axe-core)
```

### Đồng bộ OpenAPI ↔ TypeScript

Khi thay đổi DTO hoặc route API ở backend, sinh lại đặc tả và kiểu frontend để CI xác thực khớp 100%:

```bash
cd backend && npm run openapi:export
cd ../frontend && npm run api:types
```

---

## Quy trình CI/CD & Triển khai Production

Pipeline tại [.github/workflows/ci-cd.yml](.github/workflows/ci-cd.yml) tự động chạy qua 2 giai đoạn:

1. **Cổng chất lượng CI (4 job song song):**
   - `backend-check` — `oxlint`, `tsc`, `test:cov` (có ngưỡng độ phủ), `test:e2e` trên PostgreSQL 16, xác thực `openapi.json` khớp mã nguồn, `nest build`.
   - `frontend-check` — `eslint`, `typecheck`, `vitest`, xác thực `lib/types/api.generated.ts`, `next build`, kiểm tra ngân sách dung lượng JS theo route (`scripts/check-bundle-budget.mjs`).
   - `dependency-audit` — quét lỗ hổng `npm audit` (chặn mức `critical`).
   - `e2e-playwright` — dựng PostgreSQL, seed dữ liệu, khởi động backend + frontend thật và chạy toàn bộ suite Playwright + kiểm tra trợ năng (`axe-core`).
2. **Triển khai liên tục CD (Azure VM + Docker Compose + GHCR):**
   - Build và đẩy 3 Docker image gắn thẻ commit SHA lên `ghcr.io` (`classroom-hub-backend`, `classroom-hub-backend-tools`, `classroom-hub-frontend`) bằng Buildx cache.
   - Đồng bộ `docker-compose.prod.yml` lên Azure VM, pull image mới, chạy tách biệt bước `prisma migrate deploy`, khởi động tuần tự theo healthcheck (`postgres`/`redis` → `backend` → `frontend` → `cloudflared`).
   - Tự động chạy **smoke test** xác nhận `https://api.eduhubs.app/ready` và `https://eduhubs.app/` trả `HTTP 200`.

Xem hướng dẫn chi tiết dựng máy chủ, biến môi trường, tạo quản trị viên đầu tiên (`npm run admin:create`) và lịch sao lưu PostgreSQL hằng ngày tại **[DEPLOYMENT.md](DEPLOYMENT.md)**.

---

## Giấy phép

[MIT](LICENSE) © 2026 Nhóm 02 – EduHub
