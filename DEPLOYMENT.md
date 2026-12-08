# Triển khai EduHub

Tài liệu vận hành cho môi trường **staging** và **production**: kiến trúc, biến môi trường, quy trình phát hành,
sao lưu / khôi phục cơ sở dữ liệu, giám sát và mở rộng nhiều instance. Hướng dẫn chạy ở máy phát triển nằm trong
[README.md](README.md) và [backend/README.md](backend/README.md).

## Mục lục

1. [Kiến trúc](#1-kiến-trúc)
2. [Yêu cầu hạ tầng](#2-yêu-cầu-hạ-tầng)
3. [Biến môi trường](#3-biến-môi-trường)
4. [Chạy bằng Docker Compose](#4-chạy-bằng-docker-compose)
5. [Quy trình phát hành](#5-quy-trình-phát-hành)
6. [Sao lưu và khôi phục PostgreSQL](#6-sao-lưu-và-khôi-phục-postgresql)
7. [Giám sát](#7-giám-sát)
8. [Mở rộng nhiều instance](#8-mở-rộng-nhiều-instance)
9. [Tài liệu API (OpenAPI)](#9-tài-liệu-api-openapi)
10. [Danh sách kiểm tra trước khi mở cho người dùng](#10-danh-sách-kiểm-tra-trước-khi-mở-cho-người-dùng)
11. [Triển khai liên tục lên Azure VM bằng Docker Compose + GHCR](#11-triển-khai-liên-tục-lên-azure-vm-bằng-docker-compose--ghcr)

---

## 1. Kiến trúc

```
                         ┌──────────────────────────────┐
  Trình duyệt ──HTTPS──▶ │ Frontend — Next.js 16        │  SSR + tệp tĩnh, cổng 3000
  (học viên,             │ (image frontend)             │
   giáo viên,            └──────────────┬───────────────┘
   quản trị viên)                       │ trình duyệt gọi thẳng API (fetch + cookie HttpOnly,
        │                               │ Socket.IO /notifications cho thông báo thời gian thực)
        └──────────HTTPS / WSS──────────▼
                         ┌──────────────────────────────┐
                         │ API — NestJS 12 (image       │  /<API_PREFIX>/...  (mặc định /api/v1)
                         │ backend), cổng 5000          │  /health · /ready · /metrics (ngoài tiền tố)
                         │  ├─ REST + Socket.IO         │
                         │  ├─ @Cron (khóa Redis: mỗi   │
                         │  │   lượt chỉ một instance)  │
                         │  └─ Worker hàng đợi việc nền │  JOB_WORKER_ENABLED — có thể tách tiến trình riêng
                         └──┬──────┬──────┬──────┬──────┘
                            │      │      │      │
              ┌─────────────┘      │      │      └──────────────────────────┐
              ▼                    ▼      ▼                                 ▼
   ┌───────────────────┐  ┌────────────┐ ┌─────────────────────────┐  ┌─────────────────────┐
   │ PostgreSQL 16     │  │ Redis 7    │ │ Cloudinary (tệp, ảnh)   │  │ Gemini API (AI)     │
   │ dữ liệu + bảng    │  │ đệm, khóa, │ │ Resend (email OTP)      │  │ Sentry (lỗi 5xx)    │
   │ background_jobs   │  │ rate-limit,│ │ Google OAuth            │  │ Prometheus (chỉ số) │
   │ (hàng đợi)        │  │ Socket.IO  │ └─────────────────────────┘  └─────────────────────┘
   └───────────────────┘  └────────────┘
```

- **Frontend** không giữ trạng thái; mọi dữ liệu đi qua API. Địa chỉ API (`NEXT_PUBLIC_API_URL`) được **nhúng lúc build**.
- **API** không giữ trạng thái phiên trong bộ nhớ khi có Redis (thu hồi token, đếm giới hạn tần suất, đệm, khóa, phòng
  Socket.IO đều nằm trên Redis) → chạy được nhiều instance sau bộ cân bằng tải.
- **Hàng đợi việc nền** (AI dài, gửi thông báo / email, xuất tệp, chốt bài) dùng bảng `background_jobs` trong PostgreSQL —
  không cần dịch vụ hàng đợi riêng. Việc ghi nghiệp vụ và việc xếp hàng nằm cùng một giao dịch (outbox).
- **Tệp** tải thẳng từ trình duyệt lên Cloudinary bằng chữ ký do API cấp; tệp riêng tư chỉ xem qua URL có chữ ký, có hạn.

## 2. Yêu cầu hạ tầng

| Thành phần | Bắt buộc | Ghi chú |
|---|---|---|
| Node 24 (hoặc Docker) | Có | Image dùng `node:24-bookworm-slim`. |
| PostgreSQL 16 | Có | Cần extension `pg_trgm` (migration tự tạo; tài khoản migrate phải có quyền `CREATE EXTENSION` hoặc nhờ quản trị DB tạo trước). Bật sao lưu (mục 6). |
| Redis 7 | Từ 2 instance API trở lên | Một instance: tùy chọn (thiếu thì mọi thứ chạy trong bộ nhớ tiến trình). Dùng `noeviction` — khóa và bộ đếm không được bị xóa sớm. |
| Cloudinary | Có (nếu dùng tệp) | Gói Free giới hạn 10 MB / tệp tài liệu. |
| Resend | Có (đăng ký, quên mật khẩu) | Tên miền gửi phải được xác thực. |
| Google OAuth | Tùy chọn | Client ID backend và frontend phải trùng nhau. |
| Gemini API | Tùy chọn | Chỉ dùng project Free Tier, **không bật billing** (xem [backend/README.md](backend/README.md#ai)). |
| Sentry | Tùy chọn | Chỉ nhận lỗi 5xx kèm mã yêu cầu, không gửi dữ liệu cá nhân. |
| Prometheus | Tùy chọn | Đọc `GET /metrics` bằng `METRICS_TOKEN`. |
| Reverse proxy / bộ cân bằng tải | Có ở production | Kết thúc TLS, chuyển tiếp WebSocket (`Upgrade`), giới hạn kích thước body ≥ `UPLOAD_MAX_FILE_MB`. |

## 3. Biến môi trường

Nguồn chuẩn: [backend/.env.example](backend/.env.example) (kèm chú thích từng biến) và bộ kiểm tra lúc khởi động
`backend/src/config/env.validation.ts`, `backend/src/config/ai.config.ts` — sai kiểu thì API dừng ngay và nêu tên biến
(không in giá trị bí mật). Bí mật đặt qua trình quản lý bí mật của nền tảng (hoặc `backend/.env.docker` khi dùng
Compose), **không commit**.

### 3.1. Backend

**Đậm** = bắt buộc. "—" = để trống / dùng mặc định.

| Biến | Phát triển | Staging | Production | Ghi chú |
|---|---|---|---|---|
| `NODE_ENV` | `development` | `production` | `production` | Staging chạy đúng chế độ production (cookie Secure, ẩn Swagger, chặn seed). |
| `PORT` | `5000` | `5000` | `5000` | |
| `API_PREFIX` | `api/v1` | `api/v1` | `api/v1` | `/health`, `/ready`, `/metrics` luôn nằm ngoài tiền tố. |
| `CORS_ORIGINS` | `http://localhost:3000` | `https://staging.<miền>` | `https://<miền>` | Danh sách origin frontend, cách nhau dấu phẩy. Cũng dùng để chống CSRF. |
| `TRUST_PROXY` | `false` | — (tự bật) | — (tự bật) | Tự bật khi `NODE_ENV=production`; cần để rate-limit nhận đúng IP. |
| `COOKIE_DOMAIN` | — | `.staging.<miền>` nếu API khác subdomain | `.<miền>` nếu API khác subdomain | Bỏ trống khi frontend và API cùng host. |
| **`DATABASE_URL`** | DB cục bộ | DB staging | DB production | `?sslmode=require` với DB trên cloud. |
| `DB_SSL` | `false` | theo nhà cung cấp | theo nhà cung cấp | |
| `DB_POOL_MAX` / `DB_POOL_MIN` | `20` / `2` | `10` / `2` | `20` / `2` mỗi instance | Tổng `DB_POOL_MAX × số instance` phải nhỏ hơn `max_connections` của PostgreSQL. |
| `DB_STATEMENT_TIMEOUT_MS` / `DB_CONNECTION_TIMEOUT_MS` | `30000` / `10000` | như production | `30000` / `10000` | |
| `DB_SLOW_QUERY_MS` | — | `500` | `500` | Ghi cảnh báo truy vấn chậm (không ghi tham số). |
| `DB_LOGGING` | `false` | `false` | `false` | Chỉ bật khi gỡ lỗi. |
| **`JWT_SECRET`**, **`JWT_REFRESH_SECRET`** | chuỗi ngẫu nhiên ≥ 32 ký tự | khóa riêng của staging | khóa riêng, xoay vòng định kỳ | Hai khóa phải khác nhau; **không dùng chung giữa các môi trường**. |
| `JWT_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` | `15m` / `7d` | `15m` / `7d` | `15m` / `7d` | |
| `RESEND_API_KEY`, `EMAIL_FROM` | khóa thử | khóa staging | khóa production, tên miền đã xác thực | Thiếu khóa → không gửi được OTP. |
| `APP_LOGO_URL` | mặc định | mặc định | URL logo của trường | |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | client thử | client staging | client production | Origin được phép khai báo trong Google Cloud Console. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | tài khoản thử | tài khoản / thư mục riêng | tài khoản production | |
| `UPLOAD_MAX_FILE_MB` | `10` | `10` | theo gói Cloudinary | |
| `REDIS_URL` | — | `redis://…` | **bắt buộc khi ≥ 2 instance** | `rediss://` khi Redis trên cloud (TLS). |
| `REDIS_KEY_PREFIX` | `eduhub:` | `eduhub-staging:` | `eduhub:` | Bắt buộc khác nhau nếu staging và production dùng chung một Redis. |
| `JOB_WORKER_ENABLED` | — (bật) | — (bật) | `false` ở instance chỉ phục vụ API nếu tách worker | Xem mục 8. |
| `JOB_WORKER_QUEUES` | — | — | vd. `ai,export` cho worker chuyên | `ai,notify,mail,export,finalize,maintenance`; trống = tất cả. |
| `JOB_CONCURRENCY` | — | — | vd. `ai=2,export=1` | Số việc đồng thời mỗi hàng đợi trong một tiến trình. |
| `JOB_STALE_AFTER_MS` / `JOB_RETENTION_DAYS` | — | — | `600000` / `14` | Việc mất nhịp tim được trả lại hàng đợi; việc đã xong được dọn sau N ngày. |
| `LOG_LEVEL` | `debug` | `info` | `info` | |
| `LOG_FORMAT` | `pretty` | `json` | `json` | JSON một dòng cho hệ thống gom nhật ký. |
| `SENTRY_DSN` | — | DSN dự án staging | DSN dự án production | Trống = tắt. |
| `SENTRY_ENVIRONMENT` | — | `staging` | `production` | |
| `SENTRY_TRACES_SAMPLE_RATE` | — | `0` | `0`–`0.1` | |
| `METRICS_TOKEN` | — | chuỗi ngẫu nhiên ≥ 16 ký tự | chuỗi ngẫu nhiên ≥ 16 ký tự | Trống ở production → `/metrics` trả 404. |
| `SWAGGER_ENABLED` | — (bật) | `true` | — (tắt) | Bật giao diện `/<API_PREFIX>/docs` ở production chỉ khi thật cần. |
| `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`, `AI_FALLBACK_*`, `AI_*` | `disabled` hoặc `mock` | `gemini` (khóa Free Tier riêng) | `gemini` hoặc `disabled` | Chi tiết và giới hạn: [backend/README.md › AI](backend/README.md#ai). |

### 3.2. Frontend

Các biến `NEXT_PUBLIC_*` được nhúng vào mã trình duyệt **lúc build** (không phải bí mật). Đổi giá trị → build lại image.

| Biến | Phát triển | Staging | Production |
|---|---|---|---|
| `NEXT_PUBLIC_API_URL` | `http://localhost:5000/api/v1` | `https://api.staging.<miền>/api/v1` | `https://api.<miền>/api/v1` |
| `NEXT_PUBLIC_SOCKET_URL` | — (lấy origin của API) | — | — |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | client thử | client staging | client production |

## 4. Chạy bằng Docker Compose

Phù hợp cho staging trên một máy chủ hoặc chạy thử toàn hệ thống. File: [docker-compose.yml](docker-compose.yml).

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

Image:

| Image | Target | Nội dung |
|---|---|---|
| `backend/Dockerfile` | `runtime` (mặc định) | `dist/` + phụ thuộc production, chạy `node dist/main.js` bằng user `node`, `HEALTHCHECK` gọi `/health`. |
| | `tools` | Đủ phụ thuộc để chạy `prisma migrate deploy` (lệnh mặc định), `npm run admin:create`. |
| `frontend/Dockerfile` | `runtime` | Bản build Next.js, chạy bằng user `node`. Nếu `next.config.ts` bật `output: "standalone"` thì chạy `node server.js` (image nhỏ hơn), chưa bật thì chạy `next start`. |

> Không chạy `npm run seed` / `seed:demo` trên staging dùng dữ liệu thật hoặc production: seed tạo tài khoản mẫu với
> mật khẩu công khai (script tự từ chối khi `NODE_ENV=production`).

## 5. Quy trình phát hành

Mỗi lần phát hành:

1. **CI xanh** trên nhánh phát hành: lint, kiểu, unit + độ phủ, e2e (gồm ma trận quyền), đặc tả OpenAPI khớp mã,
   build, ngân sách gói JS, Playwright.
2. **Sao lưu** cơ sở dữ liệu ngay trước khi migrate (mục 6.1, bản "pre-release").
3. **Build image** backend và frontend, gắn thẻ theo commit (`eduhub-backend:<sha>`).
4. **Migrate — bước phát hành riêng, chạy MỘT lần:**
   ```bash
   docker run --rm --env-file backend/.env.production eduhub-backend:<sha>-tools   # target tools
   # hoặc trên máy có mã nguồn: cd backend && npx prisma migrate deploy --config prisma7.config.ts
   ```
   Không đặt `migrate deploy` trong lệnh khởi động API: nhiều instance khởi động cùng lúc sẽ tranh nhau migrate.
   Migration của dự án được viết theo hướng **mở rộng trước, thu hẹp sau** (thêm cột / bảng trước, bỏ cột cũ ở bản
   sau) để bản cũ vẫn chạy được trong lúc chuyển đổi.
5. **Triển khai cuốn chiếu** từng instance API: instance mới chỉ nhận lưu lượng khi `/ready` trả 200. API xử lý
   `SIGTERM` (đóng kết nối, chờ việc nền đang chạy) — đặt thời gian chờ dừng của nền tảng ≥ 30 giây.
6. **Triển khai frontend** (image build sẵn với `NEXT_PUBLIC_API_URL` đúng môi trường).
7. **Kiểm tra sau phát hành:** `/ready` 200 ở mọi instance; đăng nhập bằng tài khoản kiểm tra; Sentry không có lỗi mới;
   tỉ lệ 5xx trên `/metrics` không tăng.

**Quay lui:** triển khai lại image của bản trước. Migration đã áp **không** tự quay lui; nếu bản mới làm hỏng dữ liệu,
khôi phục từ bản sao lưu "pre-release" (mục 6.2) theo quyết định của người phụ trách.

## 6. Sao lưu và khôi phục PostgreSQL

### 6.1. Sao lưu

| Loại | Lịch | Giữ | Cách |
|---|---|---|---|
| Bản đầy đủ logic (`pg_dump -Fc`) | Hằng ngày 02:00 | 7 bản ngày + 4 bản tuần + 6 bản tháng | Lệnh bên dưới, lưu ra kho ngoài máy chủ DB (S3 / ổ khác vùng), mã hóa. |
| Trước phát hành | Mỗi lần migrate | Tới bản phát hành kế tiếp | Như trên, tên `pre-release-<sha>`. |
| PITR (WAL) | Liên tục | ≥ 7 ngày | Bật ở dịch vụ PostgreSQL có quản lý (RDS, Cloud SQL, Neon, Supabase…) nếu có. |

```bash
# Sao lưu (định dạng custom, nén, khôi phục chọn lọc được). Chạy từ máy có pg_dump cùng phiên bản chính với server.
pg_dump --format=custom --no-owner --no-privileges \
  --dbname="$DATABASE_URL" --file="eduhub-$(date +%Y%m%d-%H%M).dump"

# Với Docker Compose
docker compose --env-file backend/.env.docker exec -T postgres \
  pg_dump -U eduhub -d classroom_hub --format=custom --no-owner > "eduhub-$(date +%Y%m%d-%H%M).dump"
```

Tệp sao lưu chứa dữ liệu cá nhân của học viên và điểm số: mã hóa khi lưu, giới hạn người được tải về, xóa đúng hạn.
Tệp trên Cloudinary không nằm trong bản sao lưu này — dùng tính năng sao lưu của Cloudinary nếu cần.

### 6.2. Khôi phục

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
| `GET /ready` | DB trả lời `SELECT 1` và Redis trả lời `PING` (nếu cấu hình), mỗi phép tối đa 2 giây → 200, lỗi → 503. | Readiness probe — bộ cân bằng tải ngừng gửi yêu cầu tới instance lỗi. |
| `GET /metrics` | Chỉ số Prometheus: độ trễ / số yêu cầu HTTP theo route và mã trạng thái, việc nền theo hàng đợi, lời gọi AI theo kết quả, chỉ số tiến trình Node. | Prometheus scrape với `Authorization: Bearer $METRICS_TOKEN`. |
| Nhật ký (pino, JSON) | Mỗi yêu cầu một dòng: mã yêu cầu `X-Request-Id`, người dùng, route, mã trạng thái, thời gian xử lý. | Hệ thống gom nhật ký (Loki, CloudWatch, ELK…). Người dùng báo lỗi kèm mã yêu cầu → tra đúng dòng nhật ký. |
| Sentry | Lỗi 5xx kèm mã yêu cầu và id người dùng (không gửi nội dung yêu cầu). | Cảnh báo lỗi mới. |

Cảnh báo nên đặt (gợi ý):

- `/ready` lỗi liên tục > 2 phút ở bất kỳ instance nào.
- Tỉ lệ phản hồi 5xx > 1% trong 5 phút; p95 độ trễ API > 1 giây trong 10 phút.
- Việc nền thất bại tăng đột biến, hoặc việc `PENDING` tồn quá 10 phút (worker không chạy).
- Tỉ lệ lỗi AI (`AI_PROVIDER_UNAVAILABLE`, hết quota) tăng — thường do hết hạn mức Free Tier.
- Dung lượng đĩa PostgreSQL > 80%; bản sao lưu hằng ngày không xuất hiện.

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
- [ ] `JWT_SECRET`, `JWT_REFRESH_SECRET`, `METRICS_TOKEN` ngẫu nhiên, riêng cho từng môi trường, lưu trong trình quản lý bí mật.
- [ ] `REDIS_URL` đã cấu hình nếu chạy ≥ 2 instance; sticky session cho Socket.IO.
- [ ] Sao lưu hằng ngày chạy, đã diễn tập khôi phục ít nhất một lần.
- [ ] `/ready` gắn vào readiness probe; cảnh báo ở mục 7 đã bật.
- [ ] Tài khoản quản trị tạo bằng `npm run admin:create` (đổi mật khẩu ở lần đăng nhập đầu); không có dữ liệu seed.
- [ ] Khóa AI (nếu bật) thuộc project Free Tier không bật billing.
- [ ] Giao diện Swagger tắt (hoặc đặt sau xác thực của proxy) ở production.

---

## 11. Triển khai liên tục lên Azure VM bằng Docker Compose + GHCR

Dành cho máy ảo Linux (**Azure VM Ubuntu 24.04**, đề xuất `Standard_B2ls_v2` — 2 vCPU, 4 GB RAM, vùng `Southeast Asia`, ổ đĩa Standard SSD 30 GB). Toàn bộ hệ thống (**PostgreSQL 16 + Redis 7 + Backend + Frontend + Cloudflare Tunnel**) chạy bằng [docker-compose.prod.yml](docker-compose.prod.yml); image được build sẵn trên GitHub Actions và đẩy lên **GitHub Container Registry (`ghcr.io`)**, máy chủ chỉ việc `pull` và chạy.

### Luồng

```
push lên nhánh triển khai ─► CI (backend, frontend, audit, Playwright)
                          ─► build & push image (backend, tools, frontend) lên ghcr.io
                          ─► SSH vào Azure VM: pull → migrate → docker compose up -d
                          ─► Smoke test (https://api.eduhubs.app/ready & https://eduhubs.app/)
```

### Thiết lập một lần trên Azure VM

1. **Tạo VM trên Azure Portal:**
   - Image: **Ubuntu Server 24.04 LTS - x64 Gen2**, Region: **Southeast Asia**, Size: **Standard_B2ls_v2**, Disk: **Standard SSD 30 GB**.
   - Inbound port: chỉ cần mở **SSH (22)** (traffic web đi qua Cloudflare Tunnel).
2. **SSH vào VM và cài Docker:**
   ```bash
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker $USER
   # Đăng xuất rồi SSH lại để nhận nhóm docker
   sudo mkdir -p /opt/eduhub && sudo chown $USER:$USER /opt/eduhub
   ```
3. **Tạo 2 tệp cấu hình trong `/opt/eduhub`:**
   - `/opt/eduhub/.env.prod` (quyền `600`):
     ```env
     POSTGRES_USER=eduhub
     POSTGRES_PASSWORD=<mật-khẩu-postgres-mạnh>
     POSTGRES_DB=classroom_hub
     COOKIE_DOMAIN=.eduhubs.app
     CLOUDFLARED_TOKEN=<token-cloudflare-tunnel>
     ```
   - `/opt/eduhub/backend.env` (quyền `600`): sao chép từ `backend/.env.example` và điền các bí mật (`JWT_SECRET`, `JWT_REFRESH_SECRET`, `CORS_ORIGINS=https://eduhubs.app,https://www.eduhubs.app`, `COOKIE_DOMAIN=.eduhubs.app`, `RESEND_API_KEY`, `CLOUDINARY_*`, `GOOGLE_*`, `TURNSTILE_SECRET_KEY`, `AI_*`). Không cần điền `DATABASE_URL` / `REDIS_URL` vì `docker-compose.prod.yml` tự trỏ vào container `postgres` và `redis` nội bộ.
4. **Tạo khóa SSH riêng cho GitHub Actions:**
   ```bash
   ssh-keygen -t ed25519 -C github-deploy -f ~/.ssh/github_deploy -N ""
   cat ~/.ssh/github_deploy.pub >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys
   cat ~/.ssh/github_deploy        # dán vào secret DEPLOY_SSH_KEY
   ```
5. **Lấy dấu vân tay máy chủ** (chạy từ máy cá nhân): `ssh-keyscan <IP-AZURE-VM>` → dán vào secret `DEPLOY_KNOWN_HOSTS`.
6. **Cấu hình GitHub → Settings → Secrets and variables → Actions:**

   | Loại | Tên | Giá trị |
   |---|---|---|
   | Secret | `DEPLOY_HOST` | IP public của Azure VM |
   | Secret | `DEPLOY_USER` | `azureuser` (hoặc user SSH của VM) |
   | Secret | `DEPLOY_SSH_KEY` | Khóa bí mật ở bước 4 |
   | Secret | `DEPLOY_KNOWN_HOSTS` | Kết quả bước 5 |
   | Secret (tùy chọn) | `DEPLOY_PORT` | Mặc định `22` |
   | Variable (tùy chọn) | `DEPLOY_BRANCH` | Nhánh triển khai, mặc định `test/hosting` |
   | Variable (tùy chọn) | `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Google OAuth Client ID (nhúng lúc build frontend) |
   | Variable (tùy chọn) | `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Cloudflare Turnstile Site Key (nhúng lúc build frontend) |

7. **Tạo tài khoản quản trị đầu tiên** (sau lượt deploy đầu thành công):
   ```bash
   cd /opt/eduhub && set -a && source .deployed-images && set +a
   docker compose -f docker-compose.prod.yml --env-file .env.prod run --rm migrate npm run admin:create
   ```
8. **Đặt lịch sao lưu PostgreSQL hằng ngày** (`crontab -e` trên Azure VM, giữ 7 bản gần nhất):
   ```cron
   0 2 * * * mkdir -p /opt/eduhub/backups && docker compose -f /opt/eduhub/docker-compose.prod.yml --env-file /opt/eduhub/.env.prod exec -T postgres pg_dump -U eduhub -d classroom_hub --format=custom --no-owner > /opt/eduhub/backups/eduhub-$(date +\%Y\%m\%d).dump && find /opt/eduhub/backups -name 'eduhub-*.dump' -mtime +7 -delete
   ```
