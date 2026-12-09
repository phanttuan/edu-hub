# Triển khai và vận hành EduHub

Tài liệu dành cho người **triển khai và vận hành** EduHub ở môi trường **staging** và **production**: kiến trúc, biến môi trường,
quy trình phát hành, sao lưu / khôi phục, giám sát, mở rộng và quy trình CD lên Azure VM.
Hướng dẫn chạy trên máy phát triển nằm trong [README.md](README.md) và [backend/README.md](backend/README.md).

**Production hiện tại**

| Hạng mục | Giá trị |
|---|---|
| Giao diện | `https://eduhubs.app` (kèm `www.eduhubs.app`) |
| API | `https://api.eduhubs.app/api/v1` · kiểm tra sức khỏe `https://api.eduhubs.app/ready` |
| Máy chủ | Azure VM Ubuntu 24.04, thư mục ứng dụng `/opt/eduhub` |
| Chạy bằng | Docker Compose ([docker-compose.prod.yml](docker-compose.prod.yml)), image trên GitHub Container Registry |
| Truy cập công khai | Cloudflare Tunnel — máy chủ không mở cổng web, chỉ mở SSH |
| Phát hành | Tự động khi push lên nhánh triển khai (mặc định `main`) qua [ci-cd.yml](.github/workflows/ci-cd.yml) |

## Mục lục

1. [Kiến trúc](#1-kiến-trúc)
2. [Yêu cầu hạ tầng](#2-yêu-cầu-hạ-tầng)
3. [Biến môi trường](#3-biến-môi-trường)
4. [Chạy bằng Docker Compose (staging một máy)](#4-chạy-bằng-docker-compose-staging-một-máy)
5. [Quy trình phát hành](#5-quy-trình-phát-hành)
6. [Sao lưu và khôi phục PostgreSQL](#6-sao-lưu-và-khôi-phục-postgresql)
7. [Giám sát](#7-giám-sát)
8. [Mở rộng nhiều instance](#8-mở-rộng-nhiều-instance)
9. [Tài liệu API (OpenAPI)](#9-tài-liệu-api-openapi)
10. [Danh sách kiểm tra trước khi mở cho người dùng](#10-danh-sách-kiểm-tra-trước-khi-mở-cho-người-dùng)
11. [Triển khai liên tục lên Azure VM (Docker Compose + GHCR)](#11-triển-khai-liên-tục-lên-azure-vm-docker-compose--ghcr)
12. [Vận hành hằng ngày trên Azure VM](#12-vận-hành-hằng-ngày-trên-azure-vm)

---

## 1. Kiến trúc

```
                    HTTPS                          Azure VM (/opt/eduhub, Docker Compose)
  Trình duyệt ───────────────▶ Cloudflare  ═══ Tunnel ═══▶ cloudflared
  (học viên, giáo viên,        (TLS, DNS,                     │
   quản trị viên)               WebSocket)                    ├─▶ localhost:3000 ─ Frontend — Next.js 16 (SSR + tệp tĩnh)
                                                              │                      │ API_INTERNAL_URL (mạng nội bộ Docker)
                                                              │                      ▼
                                                              └─▶ localhost:5000 ─ API — NestJS 12
                                                                                    ├─ REST /api/v1 + Socket.IO /notifications
                                                                                    ├─ @Cron (khóa Redis: mỗi lượt chỉ một instance)
                                                                                    └─ Worker hàng đợi việc nền (JOB_WORKER_ENABLED)
                                                                                         │
                         ┌───────────────────────────┬───────────────────┬──────────────┴─────────────────────────┐
                         ▼                           ▼                   ▼                                        ▼
              PostgreSQL 16 (dữ liệu +     Redis 7 (đệm, khóa,   Cloudinary (tệp, ảnh)             Gemini / OpenAI-compatible (AI)
              bảng background_jobs)        rate-limit, Socket.IO) Resend (email OTP)                Sentry (lỗi 5xx) · Prometheus
                                                                  Google Sign-In · Turnstile
```

- **Frontend** không giữ trạng thái. Trình duyệt gọi thẳng API (fetch + cookie `HttpOnly`, Socket.IO cho thông báo thời gian thực);
  phần SSR và `proxy.ts` (làm mới phiên, điều hướng theo vai trò) gọi API qua mạng nội bộ `API_INTERNAL_URL`.
  Các biến `NEXT_PUBLIC_*` được **nhúng lúc build**.
- **API** không giữ trạng thái phiên trong bộ nhớ khi có Redis (thu hồi token, rate-limit, đệm, khóa, phòng Socket.IO đều nằm trên Redis)
  → chạy được nhiều instance sau bộ cân bằng tải.
- **Hàng đợi việc nền** (tác vụ AI, gửi thông báo / email, đóng gói bài nộp, tự nộp bài kiểm tra hết giờ, dọn dữ liệu) dùng bảng
  `background_jobs` trong PostgreSQL — không cần dịch vụ hàng đợi riêng. Việc ghi nghiệp vụ và việc xếp hàng nằm cùng một giao dịch (outbox).
- **Tệp** tải thẳng từ trình duyệt lên Cloudinary bằng chữ ký do API cấp; tệp riêng tư chỉ xem qua URL có chữ ký, có hạn.

## 2. Yêu cầu hạ tầng

| Thành phần | Bắt buộc | Ghi chú |
|---|---|---|
| Node 24 (hoặc Docker) | Có | Image dùng `node:24-bookworm-slim`. |
| PostgreSQL 16 | Có | Cần extension `pg_trgm` (migration tự tạo; tài khoản migrate phải có quyền `CREATE EXTENSION` hoặc nhờ quản trị DB tạo trước). Bật sao lưu (mục 6). |
| Redis 7 | Từ 2 instance API trở lên | Một instance: tùy chọn (thiếu thì mọi thứ chạy trong bộ nhớ tiến trình). Dùng `noeviction` — khóa và bộ đếm không được bị xóa sớm. |
| Cloudinary | Có (nếu dùng tệp) | Gói Free giới hạn 10 MB / tệp tài liệu. |
| Resend | Có (đăng ký, quên mật khẩu) | Tên miền gửi phải được xác thực. |
| Cloudflare Tunnel **hoặc** reverse proxy | Có ở production | Kết thúc TLS, chuyển tiếp WebSocket (`Upgrade`), giới hạn kích thước body ≥ `UPLOAD_MAX_FILE_MB`. Production hiện dùng Cloudflare Tunnel. |
| Cloudflare Turnstile | Tùy chọn | Chống bot ở đăng nhập, đăng ký, quên mật khẩu. Cần cặp *site key* (frontend) và *secret key* (backend). |
| Google Sign-In | Tùy chọn | Client ID backend và frontend phải trùng nhau. |
| Gemini API | Tùy chọn | Chỉ dùng project Free Tier, **không bật billing** (xem [backend/README.md › AI](backend/README.md#ai)). Có thể thêm nhà cung cấp dự phòng chuẩn OpenAI-compatible (vd. Groq). |
| Sentry | Tùy chọn | Chỉ nhận lỗi 5xx kèm mã yêu cầu, không gửi dữ liệu cá nhân. |
| Prometheus | Tùy chọn | Đọc `GET /metrics` bằng `METRICS_TOKEN`. |

## 3. Biến môi trường

Nguồn chuẩn: [backend/.env.example](backend/.env.example) (kèm chú thích từng biến) và bộ kiểm tra lúc khởi động
`backend/src/config/env.validation.ts`, `backend/src/config/ai.config.ts` — sai kiểu thì API dừng ngay và nêu tên biến
(không in giá trị bí mật). Bí mật đặt qua trình quản lý bí mật của nền tảng, `backend/.env.docker` (Compose) hoặc
`/opt/eduhub/backend.env` (Azure VM) — **không commit**.

### 3.1. Backend

**Đậm** = bắt buộc. "—" = để trống / dùng mặc định.

| Biến | Phát triển | Staging | Production | Ghi chú |
|---|---|---|---|---|
| `NODE_ENV` | `development` | `production` | `production` | Staging chạy đúng chế độ production (cookie Secure, ẩn Swagger, chặn seed). |
| `PORT` | `5000` | `5000` | `5000` | |
| `API_PREFIX` | `api/v1` | `api/v1` | `api/v1` | `/health`, `/ready`, `/metrics` luôn nằm ngoài tiền tố. |
| `CORS_ORIGINS` | `http://localhost:3000` | `https://staging.<miền>` | `https://eduhubs.app,https://www.eduhubs.app` | Danh sách origin frontend, cách nhau dấu phẩy. Cũng dùng để chống CSRF. |
| `TRUST_PROXY` | `false` | — (tự bật) | — (tự bật) | Tự bật khi `NODE_ENV=production`; cần để rate-limit nhận đúng IP. |
| `COOKIE_DOMAIN` | — | `.staging.<miền>` nếu API khác subdomain | `.eduhubs.app` | Bỏ trống khi frontend và API cùng host. |
| **`DATABASE_URL`** | DB cục bộ | DB staging | Compose tự đặt | `?sslmode=require` với DB trên cloud. Trên Azure VM, `docker-compose.prod.yml` tự trỏ vào container `postgres`. |
| `DB_SSL` | `false` | theo nhà cung cấp | theo nhà cung cấp | |
| `DB_POOL_MAX` / `DB_POOL_MIN` | `20` / `2` | `10` / `2` | `20` / `2` mỗi instance | Tổng `DB_POOL_MAX × số instance` phải nhỏ hơn `max_connections` của PostgreSQL. |
| `DB_STATEMENT_TIMEOUT_MS` / `DB_CONNECTION_TIMEOUT_MS` | `30000` / `10000` | như production | `30000` / `10000` | |
| `DB_SLOW_QUERY_MS` | — | `500` | `500` | Ghi cảnh báo truy vấn chậm (không ghi tham số). |
| `DB_LOGGING` | `false` | `false` | `false` | Chỉ bật khi gỡ lỗi. |
| `SEED_AUTO` | `true` | — | — | Máy phát triển: CSDL trống thì tự nạp dữ liệu kiểm thử. Không có tác dụng khi `NODE_ENV=production`. |
| **`JWT_SECRET`**, **`JWT_REFRESH_SECRET`** | chuỗi ngẫu nhiên ≥ 32 ký tự | khóa riêng của staging | khóa riêng, xoay vòng định kỳ | Hai khóa phải khác nhau; **không dùng chung giữa các môi trường**. |
| `JWT_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` | `15m` / `7d` | `15m` / `7d` | `15m` / `7d` | |
| `TURNSTILE_SECRET_KEY` | — (tắt) | khóa staging | khóa production | Trống = tắt kiểm tra chống bot. |
| `RESEND_API_KEY`, `EMAIL_FROM` | khóa thử | khóa staging | khóa production, tên miền đã xác thực | Thiếu khóa → không gửi được OTP. |
| `MAIL_PAYLOAD_SECRET` | — | chuỗi ≥ 32 ký tự | chuỗi ≥ 32 ký tự | Mã hóa OTP nằm trong hàng đợi email; trống = dùng `JWT_SECRET`. |
| `APP_LOGO_URL` | mặc định | mặc định | `https://eduhubs.app/email/eduhub-logo.png` | Logo trong email. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | client thử | client staging | client production | Origin được phép khai báo trong Google Cloud Console. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | tài khoản thử | tài khoản / thư mục riêng | tài khoản production | |
| `UPLOAD_MAX_FILE_MB` | `10` | `10` | theo gói Cloudinary | |
| `REDIS_URL` | — | `redis://…` | Compose tự đặt | **Bắt buộc khi ≥ 2 instance**. `rediss://` khi Redis trên cloud (TLS). |
| `REDIS_KEY_PREFIX` | `eduhub:` | `eduhub-staging:` | `eduhub:` | Bắt buộc khác nhau nếu staging và production dùng chung một Redis. |
| `JOB_WORKER_ENABLED` | — (bật) | — (bật) | `false` ở instance chỉ phục vụ API nếu tách worker | Xem mục 8. |
| `JOB_WORKER_QUEUES` | — | — | vd. `ai,export` cho worker chuyên | `ai,notify,mail,export,finalize,maintenance`; trống = tất cả. |
| `JOB_CONCURRENCY` | — | — | vd. `ai=2,export=1` | Số việc đồng thời mỗi hàng đợi trong một tiến trình. |
| `JOB_STALE_AFTER_MS` / `JOB_RETENTION_DAYS` | — | — | `600000` / `14` | Việc mất nhịp tim được trả lại hàng đợi; việc đã xong được dọn sau N ngày. |
| `AUDIT_LOG_RETENTION_DAYS` | `365` | `365` | `365` | Nhật ký quản trị cũ hơn N ngày được dọn định kỳ. |
| `LOG_LEVEL` | `debug` | `info` | `info` | |
| `LOG_FORMAT` | `pretty` | `json` | `json` | JSON một dòng cho hệ thống gom nhật ký. |
| `SENTRY_DSN` | — | DSN dự án staging | DSN dự án production | Trống = tắt. |
| `SENTRY_ENVIRONMENT` | — | `staging` | `production` | |
| `SENTRY_TRACES_SAMPLE_RATE` | — | `0` | `0`–`0.1` | |
| `METRICS_TOKEN` | — | chuỗi ngẫu nhiên ≥ 16 ký tự | chuỗi ngẫu nhiên ≥ 16 ký tự | Trống ở production → `/metrics` trả 404. |
| `SWAGGER_ENABLED` | — (bật) | `true` | — (tắt) | Bật giao diện `/<API_PREFIX>/docs` ở production chỉ khi thật cần. |
| `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`, `AI_FALLBACK_MODELS` | `disabled` hoặc `mock` | `gemini` (khóa Free Tier riêng) | `gemini` hoặc `disabled` | `mock` bị chặn ở production. `AI_FALLBACK_MODELS`: chuỗi mô hình Gemini dự phòng. |
| `AI_FALLBACK_PROVIDER`, `AI_FALLBACK_BASE_URL`, `AI_FALLBACK_MODEL`, `AI_FALLBACK_API_KEY` | — | tùy chọn | tùy chọn | Nhà cung cấp dự phòng chuẩn OpenAI-compatible (mặc định gợi ý Groq). |
| `AI_RATE_LIMIT`, `AI_DAILY_QUOTA_TEACHER`, `AI_DAILY_QUOTA_ADMIN`, `AI_LOG_RETENTION_DAYS` | `5` / `100` / `0` / `180` | như production | `5` / `100` / `0` / `180` | Số lượt / 60 giây mỗi người; hạn mức ngày (`0` = không giới hạn); số ngày giữ nhật ký AI. Chi tiết: [backend/README.md › AI](backend/README.md#ai). |

### 3.2. Frontend

Các biến `NEXT_PUBLIC_*` được nhúng vào mã trình duyệt **lúc build** (không phải bí mật) — đổi giá trị thì phải build lại image.
Trên CD, chúng được truyền làm *build-arg* từ GitHub Variables (mục 11).

| Biến | Lúc | Phát triển | Production | Ghi chú |
|---|---|---|---|---|
| `NEXT_PUBLIC_API_URL` | build | `http://localhost:5000/api/v1` | `https://api.eduhubs.app/api/v1` | |
| `NEXT_PUBLIC_SOCKET_URL` | build | — (lấy origin của API) | `https://api.eduhubs.app` | |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | build | client thử | client production | Trống = ẩn nút đăng nhập Google. |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | build | — (tắt) | site key production | Trống = ẩn widget Turnstile. |
| `NEXT_PUBLIC_COOKIE_DOMAIN` | build | — | `.eduhubs.app` | |
| `API_INTERNAL_URL` | chạy | — | `http://backend:5000/api/v1` | Địa chỉ API trong mạng nội bộ cho SSR và `proxy.ts`. Compose tự đặt. |
| `COOKIE_DOMAIN` | chạy | — | `.eduhubs.app` | Cho phép `proxy.ts` làm mới phiên khi frontend và API khác subdomain. Compose lấy từ `.env.prod`. |

## 4. Chạy bằng Docker Compose (staging một máy)

Phù hợp cho staging trên một máy chủ hoặc chạy thử toàn hệ thống. File: [docker-compose.yml](docker-compose.yml) — **build image tại chỗ**
(khác với production chỉ pull image có sẵn).

```bash
cp backend/.env.example backend/.env.docker
# Sửa backend/.env.docker: thêm POSTGRES_PASSWORD=<mật khẩu mạnh>, điền JWT_SECRET, JWT_REFRESH_SECRET,
# CORS_ORIGINS, Cloudinary, Resend… (DATABASE_URL / REDIS_URL được Compose ghi đè cho mạng nội bộ)

docker compose --env-file backend/.env.docker up -d --build
docker compose --env-file backend/.env.docker ps          # backend / frontend phải ở trạng thái healthy
docker compose --env-file backend/.env.docker run --rm migrate npm run admin:create   # quản trị viên đầu tiên
```

Thứ tự khởi động: `postgres` và `redis` khỏe → `migrate` chạy `prisma migrate deploy` rồi thoát → `backend` → `frontend`.
Biến dùng cho phần nội suy của Compose (đặt trong cùng file `--env-file`): `POSTGRES_PASSWORD` (bắt buộc),
`POSTGRES_USER`, `POSTGRES_DB`, `PUBLIC_API_URL`, `PUBLIC_SOCKET_URL`, `NEXT_PUBLIC_GOOGLE_CLIENT_ID`,
`BACKEND_PORT`, `FRONTEND_PORT`.

**Image**

| Dockerfile | Target | Nội dung |
|---|---|---|
| `backend/Dockerfile` | `runtime` (mặc định) | `dist/` + phụ thuộc production, chạy `node dist/main.js` bằng user `node`, `HEALTHCHECK` gọi `/health`. |
| | `tools` | Đủ mã nguồn và phụ thuộc để chạy `prisma migrate deploy` (lệnh mặc định), `npm run admin:create`, script bảo trì. |
| `frontend/Dockerfile` | `runtime` | Bản build Next.js chế độ `standalone` (`node server.js`), user `node`, `HEALTHCHECK` gọi `/`. |

> **Không chạy** `npm run seed` / `seed:demo` trên môi trường có dữ liệu thật: seed tạo tài khoản mẫu với mật khẩu công khai
> (script tự từ chối khi `NODE_ENV=production`). Riêng bộ dữ liệu kiểm thử `seed-test` chỉ chạy ở production khi có cờ tường minh — xem mục 12.4.

## 5. Quy trình phát hành

Trên production, các bước 1, 3, 4, 5, 7 do pipeline CD **tự động** thực hiện (mục 11). Mỗi lần phát hành:

1. **CI xanh** trên nhánh phát hành: lint, kiểu, unit + độ phủ, e2e (gồm ma trận quyền), đặc tả OpenAPI khớp mã,
   build, ngân sách dung lượng JS, Playwright.
2. **Sao lưu** cơ sở dữ liệu ngay trước khi phát hành bản có migration (mục 6.1, bản `pre-release`) — bước **thủ công**.
3. **Build image** backend (`runtime`, `tools`) và frontend, gắn thẻ theo commit SHA, đẩy lên GHCR.
4. **Migrate — bước riêng, chạy MỘT lần** bằng image `tools`, trước khi nâng cấp API:
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.prod run --rm migrate
   # hoặc trên máy có mã nguồn: cd backend && npx prisma migrate deploy --config prisma7.config.ts
   ```
   Không đặt `migrate deploy` trong lệnh khởi động API: nhiều instance khởi động cùng lúc sẽ tranh nhau migrate.
   Migration được viết theo hướng **mở rộng trước, thu hẹp sau** (thêm cột / bảng trước, bỏ cột cũ ở bản sau)
   để bản cũ vẫn chạy được trong lúc chuyển đổi.
5. **Nâng cấp API rồi frontend.** API xử lý `SIGTERM` (đóng kết nối, chờ việc nền đang chạy); Compose cho
   `stop_grace_period: 35s`. Khi chạy nhiều instance: triển khai cuốn chiếu, instance mới chỉ nhận lưu lượng khi `/ready` trả 200.
6. **Frontend** dùng image build sẵn với các biến `NEXT_PUBLIC_*` đúng môi trường.
7. **Kiểm tra sau phát hành:** `/ready` 200; trang chủ 200 (CD tự chạy smoke test); đăng nhập bằng tài khoản kiểm tra;
   Sentry không có lỗi mới; tỉ lệ 5xx trên `/metrics` không tăng.

**Quay lui:** chạy lại image của bản trước (mục 12.3). Migration đã áp **không** tự quay lui; nếu bản mới làm hỏng dữ liệu,
khôi phục từ bản sao lưu `pre-release` (mục 6.2) theo quyết định của người phụ trách.

## 6. Sao lưu và khôi phục PostgreSQL

### 6.1. Sao lưu

| Loại | Lịch | Giữ | Cách |
|---|---|---|---|
| Bản đầy đủ logic (`pg_dump -Fc`) | Hằng ngày 02:00 | Tối thiểu 7 bản ngày; khuyến nghị thêm 4 bản tuần + 6 bản tháng | Cron trên Azure VM (mục 11, bước 9). Khuyến nghị chép thêm ra kho ngoài máy chủ (Azure Blob / ổ khác vùng), mã hóa. |
| Trước phát hành | Mỗi lần có migration | Tới bản phát hành kế tiếp | Như trên, tên `pre-release-<sha>`. |
| PITR (WAL) | Liên tục | ≥ 7 ngày | Chỉ có khi dùng dịch vụ PostgreSQL có quản lý (Azure Database for PostgreSQL, RDS, Neon…). |

```bash
# Sao lưu (định dạng custom, nén, khôi phục chọn lọc được). Chạy từ máy có pg_dump cùng phiên bản chính với server.
pg_dump --format=custom --no-owner --no-privileges \
  --dbname="$DATABASE_URL" --file="eduhub-$(date +%Y%m%d-%H%M).dump"

# Trên Azure VM (Docker Compose production)
cd /opt/eduhub
docker compose -f docker-compose.prod.yml --env-file .env.prod exec -T postgres \
  pg_dump -U eduhub -d classroom_hub --format=custom --no-owner > "backups/pre-release-$(date +%Y%m%d-%H%M).dump"
```

Tệp sao lưu chứa dữ liệu cá nhân của học viên và điểm số: mã hóa khi lưu, giới hạn người được tải về, xóa đúng hạn.
Tệp trên Cloudinary **không** nằm trong bản sao lưu này — dùng tính năng sao lưu của Cloudinary nếu cần.

### 6.2. Khôi phục

**Cách an toàn (khôi phục vào cơ sở dữ liệu mới):**

```bash
# 1. Dừng các instance API và worker (tránh ghi chen trong lúc khôi phục)
# 2. Khôi phục vào cơ sở dữ liệu MỚI rồi chuyển DATABASE_URL — an toàn hơn ghi đè DB đang có
createdb --maintenance-db="$ADMIN_URL" classroom_hub_restore
pg_restore --no-owner --no-privileges --jobs=4 \
  --dbname="postgresql://<user>:<pass>@<host>:5432/classroom_hub_restore" eduhub-20261130-0200.dump
# 3. Kiểm tra cấu trúc khớp mã nguồn (không có migration nào "pending")
DATABASE_URL="postgresql://…/classroom_hub_restore" npx prisma migrate status --config prisma7.config.ts
# 4. Trỏ DATABASE_URL của API sang DB đã khôi phục, khởi động lại, kiểm tra /ready
```

**Trên Azure VM (ghi đè DB đang chạy — chỉ khi đã chắc chắn):**

```bash
cd /opt/eduhub && set -a && source .deployed-images && set +a
COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env.prod"
$COMPOSE stop backend frontend
$COMPOSE exec -T postgres pg_restore -U eduhub -d classroom_hub --clean --if-exists --no-owner < backups/<tệp>.dump
$COMPOSE up -d backend frontend
curl -s http://127.0.0.1:5000/ready
```

### 6.3. Diễn tập khôi phục (hằng tháng)

Bản sao lưu chưa từng được khôi phục thử thì chưa phải bản sao lưu. Mỗi tháng:

1. Khôi phục bản mới nhất vào một DB tạm (`classroom_hub_restore_check`).
2. `prisma migrate status` không báo lệch; đếm nhanh các bảng chính so với production
   (`SELECT count(*) FROM users / courses / submissions / grades`), chênh lệch chỉ do dữ liệu phát sinh sau giờ sao lưu.
3. Chạy API trỏ vào DB tạm, đăng nhập và mở một sổ điểm.
4. Ghi lại thời gian khôi phục (RTO) và thời điểm của bản sao lưu (RPO) vào nhật ký vận hành; xóa DB tạm.

## 7. Giám sát

| Điểm | Ý nghĩa | Dùng cho |
|---|---|---|
| `GET /health` | Tiến trình còn sống (luôn 200, không chạm DB). | Liveness probe, `HEALTHCHECK` của Docker. |
| `GET /ready` | DB trả lời `SELECT 1` và Redis trả lời `PING` (nếu cấu hình), mỗi phép tối đa 2 giây → 200, lỗi → 503. | Readiness probe; smoke test của CD. |
| `GET /metrics` | Chỉ số Prometheus: độ trễ / số yêu cầu HTTP theo route và mã trạng thái, việc nền theo hàng đợi, lời gọi AI theo kết quả, chỉ số tiến trình Node. | Prometheus scrape với `Authorization: Bearer $METRICS_TOKEN`. |
| Nhật ký (pino, JSON) | Mỗi yêu cầu một dòng: mã yêu cầu `X-Request-Id`, người dùng, route, mã trạng thái, thời gian xử lý. | Hệ thống gom nhật ký (Loki, CloudWatch, ELK…) hoặc `docker compose logs`. Người dùng báo lỗi kèm mã yêu cầu → tra đúng dòng nhật ký. |
| Sentry | Lỗi 5xx kèm mã yêu cầu và id người dùng (không gửi nội dung yêu cầu). | Cảnh báo lỗi mới. |
| `/admin/ai-usage` | Lượt gọi AI, tỉ lệ thành công, độ trễ, token theo giáo viên / tính năng. | Theo dõi chi phí và hạn mức AI. |
| Đánh giá AI hằng tuần | [ai-eval.yml](.github/workflows/ai-eval.yml) chạy bộ đánh giá chất lượng AI mỗi thứ Hai 02:00 (giờ Việt Nam). | Phát hiện chất lượng đầu ra AI bị giảm. |

Cảnh báo nên đặt (gợi ý):

- `/ready` lỗi liên tục > 2 phút ở bất kỳ instance nào.
- Tỉ lệ phản hồi 5xx > 1% trong 5 phút; p95 độ trễ API > 1 giây trong 10 phút.
- Việc nền thất bại tăng đột biến, hoặc việc `PENDING` tồn quá 10 phút (worker không chạy).
- Tỉ lệ lỗi AI (`AI_PROVIDER_UNAVAILABLE`, hết quota) tăng — thường do hết hạn mức Free Tier.
- Dung lượng đĩa VM / PostgreSQL > 80%; bản sao lưu hằng ngày không xuất hiện trong `/opt/eduhub/backups`.

## 8. Mở rộng nhiều instance

- **Redis là bắt buộc** khi có từ hai tiến trình backend trở lên. Thiếu Redis, mỗi instance giữ bộ đếm rate-limit,
  danh sách token đã thu hồi, bộ đệm, khóa chống bấm trùng và phòng Socket.IO riêng → đăng xuất không có hiệu lực ở
  instance khác, thông báo thời gian thực không tới người dùng đang nối vào instance khác.
- **Tác vụ định kỳ (`@Cron`)** chạy ở mọi instance nhưng được khóa bằng Redis (`RedisLockService.runExclusive`): mỗi lượt
  chỉ một instance thực sự chạy.
- **Worker hàng đợi** (`JOB_WORKER_ENABLED`): mặc định mỗi instance API vừa phục vụ API vừa xử lý việc nền — các worker
  nhận việc bằng `SELECT … FOR UPDATE SKIP LOCKED` nên chạy song song an toàn. Khi tải AI / xuất tệp lớn, tách thành:
  - instance API: `JOB_WORKER_ENABLED=false`;
  - instance worker (cùng image backend, không cần mở cổng ra ngoài): `JOB_WORKER_ENABLED=true`, có thể giới hạn
    `JOB_WORKER_QUEUES=ai,export` và `JOB_CONCURRENCY`.

  Worker phát tiến độ (`job:update`) qua Socket.IO Redis adapter nên người dùng ở instance API nào cũng nhận được.
- **Socket.IO** bắt đầu bằng long-polling rồi nâng lên WebSocket → bộ cân bằng tải cần **sticky session** (theo cookie
  hoặc IP) và cho phép `Upgrade: websocket`.
- **Kết nối DB:** tổng `DB_POOL_MAX` của mọi instance + worker phải nhỏ hơn `max_connections`; cân nhắc PgBouncer
  (chế độ session) khi số instance lớn.
- **Frontend** không giữ trạng thái — mở rộng tự do.

## 9. Tài liệu API (OpenAPI)

- Giao diện Swagger: `/<API_PREFIX>/docs` (mặc định `http://localhost:5000/api/v1/docs`), JSON: `/<API_PREFIX>/docs-json`.
  Bật ngoài production; production cần `SWAGGER_ENABLED=true`.
- Đặc tả được commit ở `backend/openapi.json` và sinh kiểu cho giao diện ở `frontend/lib/types/api.generated.ts`:
  ```bash
  cd backend && npm run openapi:export   # biên dịch kèm plugin @nestjs/swagger vào node_modules/.cache, không đụng dist/
  cd frontend && npm run api:types       # openapi-typescript
  ```
  CI báo lỗi khi hai tệp này lệch mã nguồn.
- **Phạm vi:** lược đồ sinh tự động từ DTO nên mô tả đầy đủ **dữ liệu gửi lên** (body, query, tham số đường dẫn).
  Phần lớn phản hồi chưa có lớp DTO nên **chưa được mô tả kiểu chi tiết** — kiểu phản hồi ở giao diện vẫn lấy từ
  `frontend/lib/types/<miền>.ts` cho tới khi từng endpoint có DTO phản hồi.

## 10. Danh sách kiểm tra trước khi mở cho người dùng

- [ ] `NODE_ENV=production`, HTTPS ở cả frontend và API, `CORS_ORIGINS` chỉ chứa tên miền thật.
- [ ] `JWT_SECRET`, `JWT_REFRESH_SECRET`, `METRICS_TOKEN` ngẫu nhiên, riêng cho từng môi trường; `backend.env` và `.env.prod` quyền `600`.
- [ ] VM chỉ mở cổng SSH; cổng 3000 / 5000 chỉ nghe trên `127.0.0.1` (đi qua Cloudflare Tunnel).
- [ ] `REDIS_URL` đã cấu hình nếu chạy ≥ 2 instance; sticky session cho Socket.IO.
- [ ] Sao lưu hằng ngày chạy, đã diễn tập khôi phục ít nhất một lần.
- [ ] `/ready` gắn vào readiness probe / giám sát; cảnh báo ở mục 7 đã bật.
- [ ] Tài khoản quản trị tạo bằng `npm run admin:create` (đổi mật khẩu ở lần đăng nhập đầu).
- [ ] Không còn dữ liệu seed hay dữ liệu kiểm thử (`@eduhub.test`) — xem mục 12.4.
- [ ] Khóa AI (nếu bật) thuộc project Free Tier không bật billing.
- [ ] Turnstile bật (đủ cả *site key* và *secret key*).
- [ ] Giao diện Swagger tắt (hoặc đặt sau xác thực của proxy) ở production.

---

## 11. Triển khai liên tục lên Azure VM (Docker Compose + GHCR)

Dành cho máy ảo Linux (**Azure VM Ubuntu 24.04**, đề xuất `Standard_B2ls_v2` — 2 vCPU, 4 GB RAM, vùng `Southeast Asia`,
ổ đĩa Standard SSD 30 GB). Toàn bộ hệ thống (**PostgreSQL 16 + Redis 7 + Backend + Frontend + Cloudflare Tunnel**) chạy bằng
[docker-compose.prod.yml](docker-compose.prod.yml); image được build sẵn trên GitHub Actions và đẩy lên
**GitHub Container Registry (`ghcr.io`)**, máy chủ chỉ việc `pull` và chạy.

### 11.1. Luồng

```
push lên nhánh triển khai (mặc định main) ─► CI: backend-check · frontend-check · dependency-audit · e2e-playwright
                                          ─► build & push 3 image lên ghcr.io, thẻ <commit-sha> và latest
                                               classroom-hub-backend · classroom-hub-backend-tools · classroom-hub-frontend
                                          ─► SSH vào Azure VM: chép docker-compose.prod.yml → pull
                                               → up postgres, redis → run migrate → up backend, frontend, cloudflared
                                               → ghi .deployed-images
                                          ─► Smoke test: https://api.eduhubs.app/ready và https://eduhubs.app/ (200, thử tối đa 8 lần)
```

- Job `deploy` chỉ chạy khi **push** hoặc **chạy tay** (`workflow_dispatch`) trên đúng nhánh `vars.DEPLOY_BRANCH` (mặc định `main`);
  pull request chỉ chạy CI.
- Thiếu một trong các secret `DEPLOY_HOST`, `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS` → bước triển khai được **bỏ qua** (có ghi chú), CI vẫn xanh.
- Mỗi lần chỉ một lượt triển khai (`concurrency: deploy-production`), lượt sau chờ lượt trước xong.

### 11.2. Thiết lập một lần

1. **Tạo VM trên Azure Portal:**
   - Image: **Ubuntu Server 24.04 LTS - x64 Gen2**, Region: **Southeast Asia**, Size: **Standard_B2ls_v2**, Disk: **Standard SSD 30 GB**.
   - Inbound port: chỉ mở **SSH (22)** — lưu lượng web đi qua Cloudflare Tunnel.
2. **SSH vào VM và cài Docker:**
   ```bash
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker $USER
   # Đăng xuất rồi SSH lại để nhận nhóm docker
   sudo mkdir -p /opt/eduhub && sudo chown $USER:$USER /opt/eduhub
   ```
3. **Tạo Cloudflare Tunnel** (Cloudflare Zero Trust → *Networks → Tunnels* → *Create a tunnel*, loại *Cloudflared*):
   - Lấy **token** của tunnel (dán vào `CLOUDFLARED_TOKEN` ở bước 4).
   - Khai báo *Public Hostname*: `eduhubs.app` và `www.eduhubs.app` → `http://localhost:3000`; `api.eduhubs.app` → `http://localhost:5000`.
     (Container `cloudflared` chạy `network_mode: host` nên trỏ thẳng được tới `localhost`.)
4. **Tạo 2 tệp cấu hình trong `/opt/eduhub`** (cả hai quyền `600`):
   - `/opt/eduhub/.env.prod` — biến cho phần nội suy của Compose:
     ```env
     POSTGRES_USER=eduhub
     POSTGRES_PASSWORD=<mật-khẩu-postgres-mạnh>
     POSTGRES_DB=classroom_hub
     COOKIE_DOMAIN=.eduhubs.app
     CLOUDFLARED_TOKEN=<token-cloudflare-tunnel>
     ```
   - `/opt/eduhub/backend.env` — biến của tiến trình backend: sao chép từ `backend/.env.example` rồi điền `JWT_SECRET`, `JWT_REFRESH_SECRET`,
     `CORS_ORIGINS=https://eduhubs.app,https://www.eduhubs.app`, `COOKIE_DOMAIN=.eduhubs.app`, `RESEND_API_KEY`, `EMAIL_FROM`,
     `CLOUDINARY_*`, `GOOGLE_*`, `TURNSTILE_SECRET_KEY`, `METRICS_TOKEN`, `AI_*`. Không cần `DATABASE_URL` / `REDIS_URL`:
     `docker-compose.prod.yml` tự trỏ vào container `postgres` và `redis` nội bộ.
5. **Tạo khóa SSH riêng cho GitHub Actions:**
   ```bash
   ssh-keygen -t ed25519 -C github-deploy -f ~/.ssh/github_deploy -N ""
   cat ~/.ssh/github_deploy.pub >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys
   cat ~/.ssh/github_deploy        # dán vào secret DEPLOY_SSH_KEY, sau đó có thể xóa tệp khóa bí mật khỏi VM
   ```
6. **Lấy dấu vân tay máy chủ** (chạy từ máy cá nhân): `ssh-keyscan <IP-AZURE-VM>` → dán vào secret `DEPLOY_KNOWN_HOSTS`.
7. **Cấu hình GitHub → Settings → Secrets and variables → Actions:**

   | Loại | Tên | Giá trị |
   |---|---|---|
   | Secret | `DEPLOY_HOST` | IP public của Azure VM |
   | Secret | `DEPLOY_SSH_KEY` | Khóa bí mật ở bước 5 |
   | Secret | `DEPLOY_KNOWN_HOSTS` | Kết quả bước 6 |
   | Secret (tùy chọn) | `DEPLOY_USER` | Mặc định `azureuser` |
   | Secret (tùy chọn) | `DEPLOY_PORT` | Mặc định `22` |
   | Variable (tùy chọn) | `DEPLOY_BRANCH` | Nhánh triển khai, mặc định `main` |
   | Variable (tùy chọn) | `DEPLOY_APP_DIR` | Thư mục ứng dụng trên VM, mặc định `/opt/eduhub` |
   | Variable (tùy chọn) | `NEXT_PUBLIC_API_URL` | Mặc định `https://api.eduhubs.app/api/v1` |
   | Variable (tùy chọn) | `NEXT_PUBLIC_SOCKET_URL` | Mặc định `https://api.eduhubs.app` |
   | Variable (tùy chọn) | `NEXT_PUBLIC_COOKIE_DOMAIN` | Mặc định `.eduhubs.app` |
   | Variable (tùy chọn) | `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Google Client ID (nhúng lúc build frontend) |
   | Variable (tùy chọn) | `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Cloudflare Turnstile site key (nhúng lúc build frontend) |

   Ghi image lên GHCR dùng `GITHUB_TOKEN` có sẵn (quyền `packages: write`) — không cần tạo token riêng.
8. **Triển khai lần đầu:** push lên nhánh triển khai (hoặc *Actions → CI/CD → Run workflow*). Sau khi xong, tạo **tài khoản quản trị đầu tiên**:
   ```bash
   cd /opt/eduhub && set -a && source .deployed-images && set +a
   docker compose -f docker-compose.prod.yml --env-file .env.prod run --rm \
     -e ADMIN_EMAIL='admin@eduhubs.app' -e ADMIN_PASSWORD='<mật-khẩu-tạm>' -e ADMIN_FULL_NAME='Quản trị hệ thống' \
     migrate npm run admin:create
   ```
   Tài khoản được tạo với cờ bắt buộc đổi mật khẩu ở lần đăng nhập đầu.
9. **Đặt lịch sao lưu PostgreSQL hằng ngày** (`crontab -e` trên Azure VM, giữ 7 bản gần nhất):
   ```cron
   0 2 * * * mkdir -p /opt/eduhub/backups && docker compose -f /opt/eduhub/docker-compose.prod.yml --env-file /opt/eduhub/.env.prod exec -T postgres pg_dump -U eduhub -d classroom_hub --format=custom --no-owner > /opt/eduhub/backups/eduhub-$(date +\%Y\%m\%d).dump && find /opt/eduhub/backups -name 'eduhub-*.dump' -mtime +7 -delete
   ```
   Giờ cron theo múi giờ của VM (mặc định UTC — tức 09:00 giờ Việt Nam). Muốn chạy đúng 02:00 giờ Việt Nam:
   `sudo timedatectl set-timezone Asia/Ho_Chi_Minh`.

## 12. Vận hành hằng ngày trên Azure VM

Mọi lệnh `docker compose` trên VM cần **nạp thẻ image đang chạy** trước (file `.env.prod` không chứa tên image):

```bash
cd /opt/eduhub && set -a && source .deployed-images && set +a
alias dc='docker compose -f docker-compose.prod.yml --env-file .env.prod'
```

### 12.1. Trạng thái và nhật ký

```bash
dc ps                                   # mọi dịch vụ phải "running" / "healthy"
dc logs -f --tail=200 backend           # nhật ký API (frontend, cloudflared, postgres tương tự)
curl -s http://127.0.0.1:5000/ready     # {"status":"ok",...}
df -h / && docker system df             # dung lượng đĩa
```

### 12.2. Khởi động lại / áp lại cấu hình

Sau khi sửa `backend.env` hoặc `.env.prod`:

```bash
dc up -d backend frontend cloudflared   # Compose tự tạo lại container có cấu hình thay đổi
```

### 12.3. Quay lui về bản trước

`.deployed-images` chỉ lưu thẻ của bản **đang chạy**. Lấy SHA của bản ổn định trước đó từ lịch sử *Actions* (hoặc `git log`), rồi:

```bash
SHA=<commit-sha-bản-trước>
OWNER=<github-owner-viết-thường>
cat > .deployed-images <<EOF
BACKEND_IMAGE=ghcr.io/$OWNER/classroom-hub-backend:$SHA
BACKEND_TOOLS_IMAGE=ghcr.io/$OWNER/classroom-hub-backend-tools:$SHA
FRONTEND_IMAGE=ghcr.io/$OWNER/classroom-hub-frontend:$SHA
EOF
set -a && source .deployed-images && set +a
dc up -d backend frontend
```

Nếu bản mới đã chạy migration làm thay đổi dữ liệu không tương thích, khôi phục bản sao lưu `pre-release` (mục 6.2).
Lượt push kế tiếp lên nhánh triển khai sẽ ghi đè `.deployed-images` bằng bản mới.

### 12.4. Dữ liệu kiểm thử cho buổi demo

Bộ dữ liệu `backend/prisma/seed-test` (12 khóa học, hơn 150 tài khoản `@eduhub.test`, mật khẩu chung công khai) **không bao giờ tự chạy**
ở production; chỉ nạp khi có cờ `--allow-production`. Seed chỉ đụng tới 12 khóa kiểm thử và tài khoản `@eduhub.test`, tự dừng nếu
mã khóa kiểm thử trùng khóa của tài khoản thật. Luôn **sao lưu trước** (mục 6.1).

```bash
mkdir -p /opt/eduhub/test-data && chmod 777 /opt/eduhub/test-data
# Nạp (hoặc làm mới) dữ liệu demo; file Excel hướng dẫn được ghi vào /opt/eduhub/test-data
dc run --rm -v /opt/eduhub/test-data:/docs/test-data migrate npx tsx prisma/seed-test/index.ts --allow-production

# Gỡ sau buổi demo
dc run --rm migrate npx tsx prisma/seed-test/index.ts --remove --allow-production
```

Image `tools` chứa sẵn thư mục `prisma/seed-test` kể từ bản phát hành có bộ dữ liệu này. Với image cũ hơn, chép thư mục
`backend/prisma/seed-test` lên VM rồi thêm `-v /opt/eduhub/seed-test:/app/prisma/seed-test:ro` vào các lệnh trên.

Hạn chót trong dữ liệu được tính theo thời điểm nạp → nên nạp lại 1–2 giờ trước buổi demo. Gỡ ngay sau khi dùng xong vì mật khẩu
của các tài khoản này công khai trong mã nguồn.

### 12.5. Cấp lại quyền quản trị (khi mất quyền truy cập quản trị viên)

```bash
dc run --rm -e ADMIN_EMAIL='<email>' -e ADMIN_PASSWORD='<mật-khẩu-tạm>' -e ADMIN_PROMOTE_EXISTING=true \
  migrate npm run admin:create
```

Với email chưa có tài khoản, script tạo quản trị viên mới. Với email đã có tài khoản, script chỉ xử lý khi có
`ADMIN_PROMOTE_EXISTING=true`: nâng lên quản trị viên, mở khóa, đặt mật khẩu tạm và ghi nhật ký quản trị.
Trong mọi trường hợp, lần đăng nhập đầu bắt buộc đổi mật khẩu.
