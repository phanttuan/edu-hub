<div align="center">

# EduHub

### Hệ thống hỗ trợ giáo viên xây dựng, cung cấp và tổ chức đào tạo trực tuyến

Nền tảng quản lý học tập (LMS) cho **Giáo viên**, **Học viên** và **Quản trị viên**, tích hợp **Trợ lý AI theo mô hình Human-in-the-Loop**:
mọi kết quả AI tạo ra đều là bản nháp, chỉ được áp dụng sau khi giáo viên rà soát và duyệt.

[![Live](https://img.shields.io/badge/Live-eduhubs.app-0f6cbf?logo=googlechrome&logoColor=white)](https://eduhubs.app)
[![Node.js](https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![NestJS](https://img.shields.io/badge/NestJS-12-E0234E?logo=nestjs&logoColor=white)](https://nestjs.com/)
[![Prisma](https://img.shields.io/badge/Prisma-7-2D3748?logo=prisma&logoColor=white)](https://www.prisma.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)](https://redis.io/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](https://www.docker.com/)

[**Trang sản phẩm**](https://eduhubs.app) · [**Tài liệu triển khai**](DEPLOYMENT.md) · [**Chất lượng & Nợ kỹ thuật**](QUALITY.md) · [**Backend**](backend/README.md) · [**Frontend**](frontend/README.md)

</div>

---

## Thông tin đề tài

|  |  |
|---|---|
| **Học phần** | Tiểu luận chuyên ngành Công nghệ Phần mềm |
| **Tên đề tài** | Hệ thống hỗ trợ giáo viên xây dựng, cung cấp và tổ chức đào tạo trực tuyến |
| **Tên sản phẩm** | EduHub — [eduhubs.app](https://eduhubs.app) |

**Nhóm sinh viên thực hiện**

| MSSV | Họ và tên |
|:---:|---|
| 23110278 | Bùi Phúc Nhân |
| 23110355 | Phan Việt Tuấn |

---

## Mục lục

- [Giới thiệu](#giới-thiệu)
- [Tính năng chính](#tính-năng-chính)
- [Trợ lý AI (Human-in-the-Loop)](#trợ-lý-ai-human-in-the-loop)
- [Kiến trúc hệ thống](#kiến-trúc-hệ-thống)
- [Công nghệ sử dụng](#công-nghệ-sử-dụng)
- [Cấu trúc dự án](#cấu-trúc-dự-án)
- [Cài đặt và chạy dự án](#cài-đặt-và-chạy-dự-án)
- [Dữ liệu kiểm thử](#dữ-liệu-kiểm-thử)
- [Kiểm thử và chất lượng mã nguồn](#kiểm-thử-và-chất-lượng-mã-nguồn)
- [CI/CD và triển khai](#cicd-và-triển-khai)

---

## Giới thiệu

Giáo viên thường phải ghép nhiều công cụ rời rạc để dạy một lớp trực tuyến: nơi đăng tài liệu, nơi thu bài,
nơi làm đề kiểm tra, bảng tính để tổng hợp điểm, kênh nhắn tin để thông báo. **EduHub** gom toàn bộ quy trình đó
vào một hệ thống thống nhất:

> **Xây dựng** khóa học (chủ đề, học liệu, mục tiêu học tập) → **Cung cấp** nội dung, bài tập, đề kiểm tra cho học viên
> → **Tổ chức** đào tạo (lịch, hạn nộp, chấm điểm, sổ điểm, thông báo) → **Theo dõi** kết quả và phân tích tình hình học tập.

Trợ lý AI giúp giáo viên làm nhanh hơn những việc tốn công nhất: lên khung khóa học, đề xuất mục tiêu học tập,
soạn câu hỏi trắc nghiệm, phân tích đề và tình hình học tập. Quyền quyết định luôn thuộc về giáo viên.

---

## Tính năng chính

### Giáo viên

| Nhóm | Chức năng |
|---|---|
| **Khóa học** | Tạo khóa học có mã tham gia, bật/tắt cho phép tham gia; trạng thái *Đang mở / Đã kết thúc / Lưu trữ*; quản lý thành viên; **thùng rác** khôi phục nội dung đã xóa trong 30 ngày |
| **Học liệu** | Tổ chức theo chủ đề; 5 loại học liệu: *Trang nội dung, Tệp, Thư mục, Liên kết, Nhãn*; trình soạn thảo văn bản giàu định dạng (bảng, hình ảnh, video YouTube, danh sách việc…); xem trước tài liệu PDF, Word, Excel ngay trên trang; ẩn/hiện từng mục |
| **Bài tập** | Nộp bằng văn bản và/hoặc tệp; giờ mở, hạn nộp, cho phép nộp trễ đến hạn chót; **gia hạn riêng** cho từng học viên; chấm điểm kèm nhận xét; công bố điểm thủ công; tải toàn bộ bài nộp dạng `.zip` |
| **Đề kiểm tra** | Câu hỏi một hoặc nhiều đáp án; giới hạn thời gian, số lượt làm, cách tính điểm (*cao nhất / lần cuối / trung bình*); xáo trộn câu hỏi và đáp án; chế độ xem lại đáp án; **ngoại lệ riêng** (thêm lượt, thêm giờ, đổi hạn); chấm lại câu hỏi; **phân tích độ khó, độ phân biệt, phương án nhiễu** từng câu |
| **Ngân hàng câu hỏi** | Bộ câu hỏi theo chủ đề, lưu phiên bản, ngừng dùng/khôi phục câu hỏi, gắn câu hỏi với mục tiêu học tập |
| **Sổ điểm** | Trọng số bài tập/đề kiểm tra; tính theo *trung bình phần trăm* hoặc *tổng điểm*; tùy chọn tính bài thiếu là 0; lịch sử sửa điểm; xuất Excel |
| **Tổ chức lớp** | Lịch giảng dạy tự sinh hạn nộp và sự kiện; thông báo lớp học; hàng chờ *Cần chấm*; tổng quan công việc |

### Học viên

- Tham gia khóa học bằng mã lớp; theo dõi tiến độ hoàn thành theo chủ đề và từng học liệu.
- Nộp bài tập, xem nhận xét và điểm khi giáo viên công bố.
- Làm bài kiểm tra trực tuyến: **đồng hồ đồng bộ theo giờ máy chủ**, đánh dấu câu cần xem lại, tự lưu tạm câu trả lời phòng mất kết nối,
  **tự nộp khi hết giờ**; xem kết quả và đáp án theo cấu hình của giáo viên.
- Trang *Việc cần làm*, *Điểm số*, *Lịch học* và **thông báo thời gian thực**.

### Quản trị viên

- Quản lý người dùng: tạo tài khoản, đổi vai trò, **khóa/mở khóa kèm lý do**, cấp lại mật khẩu, buộc đăng xuất mọi thiết bị.
- Giám sát toàn bộ khóa học và đổi trạng thái khóa học.
- **Nhật ký quản trị (audit log)** cho các thao tác quan trọng.
- **Giám sát AI**: số lượt gọi, tỉ lệ thành công, độ trễ, lượng token, phân bố theo giáo viên và theo tính năng.

### Bảo mật và trải nghiệm

- Xác thực JWT (access + refresh token) trong **cookie `HttpOnly`**, refresh token lưu và thu hồi được; tùy chọn *Ghi nhớ đăng nhập*.
- Đăng nhập bằng **Google**; xác thực **OTP qua email** khi đăng ký và khi quên mật khẩu; chống bot bằng **Cloudflare Turnstile**.
- Giới hạn tần suất đăng nhập, **tạm khóa tăng dần** khi nhập sai nhiều lần; bắt buộc đổi mật khẩu với tài khoản được cấp.
- Phân quyền theo vai trò (`ADMIN`, `TEACHER`, `STUDENT`) **và** theo quyền sở hữu khóa học; Helmet, CORS, kiểm tra `Origin` chống CSRF.
- Giao diện **song ngữ Việt – Anh**, chuẩn SEO (sitemap, Open Graph, JSON-LD, `hreflang`), kiểm tra trợ năng WCAG 2.1 AA bằng axe-core.

---

## Trợ lý AI (Human-in-the-Loop)

| Tính năng | Giáo viên nhận được | Cách áp dụng |
|---|---|---|
| **Đề xuất cấu trúc khóa học** | Khung chủ đề và hoạt động từ thông tin môn học, mục tiêu và đề cương nhập vào | Xem trước, chỉnh sửa, rồi bấm *Áp dụng* |
| **Gợi ý mục tiêu học tập** | Mục tiêu học tập theo thang Bloom cho từng chủ đề | Giáo viên chọn và lưu |
| **Sinh câu hỏi trắc nghiệm** | Câu hỏi nháp sinh từ nội dung học liệu | Duyệt từng câu vào ngân hàng hoặc loại bỏ |
| **Phân tích đề và học tập** | Gợi ý cải thiện từng câu hỏi, diễn giải tình hình lớp theo kỹ năng, đề xuất hoạt động hỗ trợ học viên | Tham khảo, chủ động thực hiện |

- **Nhà cung cấp:** Google Gemini, có chuỗi mô hình dự phòng; thêm một nhà cung cấp dự phòng chuẩn OpenAI-compatible (ví dụ Groq).
- **Kiểm soát chi phí:** giới hạn tần suất theo người dùng và **hạn mức theo ngày**; mọi lượt gọi được ghi nhật ký để giám sát.
- **Bất đồng bộ:** các tác vụ AI chạy dưới dạng việc nền, tiến độ cập nhật thời gian thực qua WebSocket.
- **Đánh giá chất lượng:** bộ đánh giá AI tự động chạy hằng tuần ([ai-eval.yml](.github/workflows/ai-eval.yml)).

---

## Kiến trúc hệ thống

```mermaid
flowchart LR
    U["Trình duyệt"] -->|HTTPS| CF["Cloudflare<br/>Edge · Tunnel"]
    CF --> FE["Frontend<br/>Next.js 16 · App Router"]
    CF --> BE["Backend REST API + WebSocket<br/>NestJS 12"]
    FE -. "SSR gọi API nội bộ" .-> BE
    BE --> PG[("PostgreSQL 16<br/>Prisma 7 · hàng đợi việc nền")]
    BE --> RD[("Redis 7<br/>cache · rate-limit · Socket.IO adapter")]
    BE --> EXT["Dịch vụ ngoài<br/>Gemini / OpenAI-compatible · Cloudinary · Resend · Google · Turnstile"]
```

- **Backend dạng module** (NestJS): mỗi nghiệp vụ là một module riêng (khóa học, học liệu, bài tập, đề kiểm tra, sổ điểm, lịch, thông báo, AI…).
  REST API phiên bản `/api/v1`, tài liệu **Swagger/OpenAPI** tự sinh.
- **Hàng đợi việc nền trên PostgreSQL**: gửi email, tác vụ AI, đóng gói bài nộp, tự nộp bài kiểm tra hết giờ; kèm các tác vụ định kỳ dọn dữ liệu
  (thùng rác 30 ngày, nhật ký, tệp mồ côi). Có thể chạy nhiều worker song song.
- **Redis là tùy chọn**: khi có Redis, hệ thống mở rộng ngang được (chia sẻ rate-limit, khóa tác vụ định kỳ, Socket.IO adapter);
  khi chạy một máy cục bộ có thể bỏ qua.
- **Hợp đồng API thống nhất**: `openapi.json` sinh từ backend → kiểu TypeScript ở frontend; CI chặn mọi sai lệch giữa hai bên.
- **Giám sát vận hành**: endpoint `/health`, `/ready`, `/metrics` (Prometheus), log có cấu trúc (pino), Sentry.

---

## Công nghệ sử dụng

| Tầng | Công nghệ |
|---|---|
| **Frontend** | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, TanStack Query, Tiptap 3, KaTeX, Socket.IO Client, docx-preview, SheetJS |
| **Backend** | NestJS 12, TypeScript, Prisma 7 (`@prisma/adapter-pg`), Socket.IO, class-validator, Swagger/OpenAPI, ExcelJS, pino, Sentry |
| **Dữ liệu và hạ tầng** | PostgreSQL 16, Redis 7, Docker Compose, GitHub Actions, GitHub Container Registry, Azure VM, Cloudflare Tunnel |
| **Tích hợp** | Google Gemini · OpenAI-compatible (AI), Cloudinary (lưu trữ tệp), Resend (email), Google Sign-In, Cloudflare Turnstile |
| **Kiểm thử và chất lượng** | Vitest (unit, integration, e2e, độ phủ), Playwright + axe-core, Oxlint, ESLint + jsx-a11y, openapi-typescript |

---

## Cấu trúc dự án

```text
classroom-hub/
├── backend/                  # API NestJS 12
│   ├── src/modules/          #   các module nghiệp vụ (auth, course, assignment, quiz, gradebook, ai…)
│   ├── prisma/               #   schema, migrations, dữ liệu mẫu (seed-test/: bộ dữ liệu kiểm thử)
│   ├── scripts/              #   tạo quản trị viên, xuất OpenAPI, chuẩn bị CSDL kiểm thử
│   ├── test/                 #   kiểm thử đầu-cuối (e2e)
│   └── eval/                 #   bộ đánh giá chất lượng AI
├── frontend/                 # Ứng dụng Next.js 16
│   ├── app/                  #   trang theo vai trò: student/, teacher/, admin/ và trang công khai
│   ├── components/           #   thành phần giao diện dùng chung (ui, editor, resource…)
│   ├── lib/                  #   API client, i18n (vi/en), tiện ích, kiểu dữ liệu sinh từ OpenAPI
│   └── e2e/                  #   kiểm thử Playwright và trợ năng
├── .github/workflows/        # CI/CD (ci-cd.yml) và đánh giá AI hằng tuần (ai-eval.yml)
├── .githooks/                # pre-commit: lint + kiểm tra kiểu trên tệp đã stage
├── scripts/                  # đồng bộ phụ thuộc khi package-lock.json thay đổi
├── docker-compose.yml        # chạy đủ hệ thống trên một máy (thử nghiệm / staging)
├── docker-compose.prod.yml   # production trên Azure VM
├── QUALITY.md                # quy ước mã nguồn, phân tích tĩnh, quét secret và nợ kỹ thuật
└── DEPLOYMENT.md             # hướng dẫn triển khai, biến môi trường, sao lưu, giám sát
```

---

## Cài đặt và chạy dự án

### Yêu cầu

- **Node.js 24** và npm
- **PostgreSQL 16**
- Redis 7 *(tùy chọn khi chạy một máy)*

### Chạy trên máy cá nhân

```bash
# 1) Backend — http://localhost:5000/api/v1  (Swagger: http://localhost:5000/api/v1/docs)
cd backend
npm install
cp .env.example .env      # tối thiểu: DATABASE_URL, JWT_SECRET, JWT_REFRESH_SECRET (≥ 32 ký tự)
npm run start:dev         # tự migrate, sinh Prisma Client, nạp dữ liệu kiểm thử nếu CSDL trống, rồi khởi động API

# 2) Frontend — http://localhost:3000
cd frontend
npm install
cp .env.example .env.local   # NEXT_PUBLIC_API_URL, NEXT_PUBLIC_GOOGLE_CLIENT_ID…
npm run dev
```

Các dịch vụ ngoài (Gemini, Cloudinary, Resend, Google, Turnstile) đều **không bắt buộc** để chạy thử;
thiếu khóa nào thì tính năng tương ứng tạm tắt. Danh sách đầy đủ biến môi trường xem trong
[`backend/.env.example`](backend/.env.example) và [`frontend/.env.example`](frontend/.env.example).

### Chạy bằng Docker Compose

```bash
cp backend/.env.example backend/.env.docker            # điền POSTGRES_PASSWORD, JWT_SECRET, JWT_REFRESH_SECRET…
docker compose --env-file backend/.env.docker up -d --build
docker compose --env-file backend/.env.docker run --rm migrate npm run admin:create   # tạo quản trị viên đầu tiên
```

Thứ tự khởi động: `postgres`, `redis` → `migrate` (chạy một lần) → `backend` → `frontend`.

---

## Dữ liệu kiểm thử

Khi CSDL **trống**, `npm run start:dev` tự nạp bộ dữ liệu kiểm thử đầy đủ (tắt bằng `SEED_AUTO=false` trong `backend/.env`):

- **12 khóa học**, khoảng 30 học viên mỗi lớp, **hơn 150 tài khoản** `@eduhub.test`, mật khẩu chung `Password123@`.
- Phủ mọi trạng thái: bài tập đã chấm / chờ chấm / quá hạn / nộp trễ / chưa mở / nháp / ẩn / trong thùng rác; đề nhiều lượt,
  lượt đang làm dở, lượt hết giờ; gia hạn riêng; khóa học đã kết thúc / lưu trữ; tài khoản bị khóa / phải đổi mật khẩu…

```bash
cd backend
npm run seed:test          # tạo lại dữ liệu kiểm thử (chỉ đụng 12 khóa kiểm thử và tài khoản @eduhub.test)
npm run seed:test:excel    # xuất lại file Excel hướng dẫn kiểm thử
npm run seed:test:remove   # gỡ toàn bộ dữ liệu kiểm thử
```

Sau mỗi lần seed, file `docs/test-data/EduHub-du-lieu-kiem-thu.xlsx` được tạo trên máy (không đưa lên git), gồm danh sách tài khoản,
khóa học, trạng thái từng bài tập / đề và **59 kịch bản kiểm thử**. Hạn chót tính theo thời điểm seed, nên khi dữ liệu đã cũ
vài ngày, hãy chạy lại `npm run seed:test`.

> Bộ dữ liệu mẫu cũ vẫn được giữ cho kiểm thử Playwright trên CI: `npm run seed`; lớp demo AI: `npm run seed:demo`.

---

## Kiểm thử và chất lượng mã nguồn

**Backend** — chỉ chạy trên CSDL có tên kết thúc bằng `_test` để bảo vệ dữ liệu phát triển:

```bash
cd backend
npm run test:db:prepare   # tạo và migrate CSDL _test
npm test                  # unit + integration
npm run test:cov          # kèm độ phủ (có ngưỡng tối thiểu trong vitest.config.ts)
npm run test:e2e          # đầu-cuối, gồm ma trận phân quyền 401/403 cho toàn bộ route
```

**Frontend**

```bash
cd frontend
npm run lint                            # ESLint + jsx-a11y
npx next typegen && npm run typecheck   # kiểm tra kiểu TypeScript
npm test                                # unit test (Vitest)
npm run test:e2e                        # luồng người dùng + trợ năng (Playwright + axe-core)
```

**Đồng bộ hợp đồng API** — sau khi đổi DTO hoặc route ở backend:

```bash
cd backend  && npm run openapi:export   # sinh lại openapi.json
cd frontend && npm run api:types        # sinh lại lib/types/api.generated.ts
```

**Pre-commit hook** — `npm install` tự bật `.githooks/pre-commit`: chạy `oxlint` / `eslint` và `tsc --noEmit` trên các tệp đã stage.
Bỏ qua một lần khi thật cần: `SKIP_PRECOMMIT=1 git commit …`.

---

## CI/CD và triển khai

Pipeline [`ci-cd.yml`](.github/workflows/ci-cd.yml) chạy với mọi pull request và mỗi lần push lên `main` / `develop`:

| Giai đoạn | Job | Nội dung |
|---|---|---|
| **CI** | `backend-check` | Oxlint, `tsc`, kiểm thử kèm ngưỡng độ phủ, e2e trên PostgreSQL 16, kiểm tra `openapi.json` khớp mã nguồn, build |
|  | `frontend-check` | ESLint, typecheck, Vitest, kiểm tra kiểu API sinh tự động, build, **ngân sách dung lượng JS** theo route |
|  | `dependency-audit` | `npm audit`, chặn lỗ hổng mức *critical* |
|  | `secret-scan` | `gitleaks` quét lộ secret trên toàn bộ lịch sử Git, xuất artifact `gitleaks-report.json` |
|  | `e2e-playwright` | Dựng CSDL, chạy backend + frontend thật, chạy toàn bộ Playwright và kiểm tra trợ năng |
| **CD** | `deploy` | Build 3 image, đẩy lên **GHCR** (gắn thẻ commit SHA) → SSH vào **Azure VM** → `prisma migrate deploy` → khởi động lần lượt theo healthcheck → **smoke test** `api.eduhubs.app/ready` và `eduhubs.app` |

Môi trường production: Azure VM (Ubuntu) + Docker Compose; truy cập công khai qua **Cloudflare Tunnel** (máy chủ không mở cổng ứng dụng ra Internet);
sao lưu PostgreSQL tự động hằng ngày. Chi tiết dựng máy chủ, biến môi trường, tạo quản trị viên đầu tiên, sao lưu và khôi phục
xem tại **[DEPLOYMENT.md](DEPLOYMENT.md)**.

---

<div align="center">
<sub>Tiểu luận chuyên ngành Công nghệ Phần mềm · Bùi Phúc Nhân (23110278) · Phan Việt Tuấn (23110355)</sub>
</div>
