# EduHub — Frontend

Giao diện web của **EduHub** cho ba vai trò **Giáo viên**, **Học viên** và **Quản trị viên**, xây dựng bằng
**Next.js 16 (App Router)**, **React 19**, **TypeScript** và **Tailwind CSS 4**. API nằm ở [`../backend`](../backend/README.md);
tổng quan dự án xem [README gốc](../README.md), triển khai xem [DEPLOYMENT.md](../DEPLOYMENT.md).

## Mục lục

- [Công nghệ](#công-nghệ)
- [Chạy ở máy phát triển](#chạy-ở-máy-phát-triển)
- [Biến môi trường](#biến-môi-trường)
- [Cấu trúc thư mục](#cấu-trúc-thư-mục)
- [Trang theo vai trò](#trang-theo-vai-trò)
- [Điểm kỹ thuật chính](#điểm-kỹ-thuật-chính)
- [Kiểm tra mã nguồn và kiểm thử](#kiểm-tra-mã-nguồn-và-kiểm-thử)
- [Build và triển khai](#build-và-triển-khai)

## Công nghệ

| Nhóm | Thư viện |
|---|---|
| Nền tảng | Next.js 16.4 (App Router, `proxy.ts`), React 19.2, TypeScript 5 |
| Giao diện | Tailwind CSS 4, lucide-react, `@tanstack/react-virtual` (danh sách dài) |
| Dữ liệu | TanStack Query 5, Socket.IO Client 4, kiểu API sinh từ OpenAPI (`openapi-typescript`) |
| Nội dung | Tiptap 3 (soạn thảo), KaTeX + react-markdown (công thức), docx-preview và SheetJS (xem trước Word / Excel) |
| Kiểm thử | Vitest 4, Playwright, `@axe-core/playwright`, ESLint 9 + `eslint-plugin-jsx-a11y` |

## Chạy ở máy phát triển

Yêu cầu: **Node.js 24** và backend đang chạy ở `http://localhost:5000` (xem [backend/README.md](../backend/README.md)).

```bash
npm install
cp .env.example .env.local
npm run dev            # http://localhost:3000 — tự `npm install` lại khi package-lock.json thay đổi
```

Khi CSDL của backend trống, backend tự nạp bộ dữ liệu kiểm thử — đăng nhập thử bằng `gv1@eduhub.test` / `hv001@eduhub.test` /
`admin@eduhub.test`, mật khẩu `Password123@` (danh sách đầy đủ ở [README gốc › Dữ liệu kiểm thử](../README.md#dữ-liệu-kiểm-thử)).

## Biến môi trường

Các biến `NEXT_PUBLIC_*` được **nhúng vào mã trình duyệt lúc build**: đổi giá trị thì phải build lại.

| Biến | Bắt buộc | Lúc | Mô tả |
|---|---|---|---|
| `NEXT_PUBLIC_API_URL` | **Có** | build | Địa chỉ gốc của API, vd. `http://localhost:5000/api/v1`, production `https://api.eduhubs.app/api/v1`. |
| `NEXT_PUBLIC_SOCKET_URL` | Không | build | Máy chủ Socket.IO; mặc định lấy origin của `NEXT_PUBLIC_API_URL`. |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Khi dùng Google | build | Client ID Google, phải trùng `GOOGLE_CLIENT_ID` của backend. Trống = ẩn nút đăng nhập Google. |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Không | build | Site key Cloudflare Turnstile cho đăng nhập / đăng ký / quên mật khẩu. Trống = tắt. |
| `NEXT_PUBLIC_COOKIE_DOMAIN` | Không | build | Domain cookie chung khi frontend và API ở hai subdomain (vd. `.eduhubs.app`). |
| `COOKIE_DOMAIN` | Không | chạy | Như trên, đọc lúc chạy bởi `proxy.ts`; ưu tiên hơn `NEXT_PUBLIC_COOKIE_DOMAIN`. |
| `API_INTERNAL_URL` | Không | chạy | Địa chỉ API trong mạng nội bộ (vd. `http://backend:5000/api/v1` trong Docker) cho `proxy.ts` và SSR. |
| `PLAYWRIGHT_BASE_URL` | Không | kiểm thử | Địa chỉ giao diện cho Playwright, mặc định `http://localhost:3000`. |

Header `Content-Security-Policy` trong `next.config.ts` được tạo từ các địa chỉ trên **lúc build**, nên cần truyền đủ biến
ngay ở bước `npm run build`.

## Cấu trúc thư mục

```text
frontend/
├── app/                      # App Router
│   ├── page.tsx              #   trang giới thiệu công khai
│   ├── login · register · forgot-password · change-password · logout · terms · privacy · forbidden
│   ├── student/              #   khu học viên
│   ├── teacher/              #   khu giáo viên
│   ├── admin/                #   khu quản trị
│   ├── components/           #   thành phần theo nghiệp vụ: course-view, calendar, notifications, dashboard, home…
│   ├── sitemap.ts · robots.ts · manifest.ts
│   └── layout.tsx            #   layout gốc: metadata SEO, font, i18n, React Query, Toast
├── components/               # thành phần dùng chung: ui (Dialog, ConfirmDialog, Button…), editor, resource, content
├── lib/
│   ├── api/                  #   API client theo miền (course, assignment, quiz, gradebook…) trên http-client.ts
│   ├── i18n/                 #   từ điển vi.json / en.json, hook useI18n, đọc ngôn ngữ phía máy chủ
│   ├── query/                #   provider và khóa truy vấn TanStack Query
│   ├── jobs/ · notifications/ #  theo dõi việc nền (AI, xuất tệp) và kho thông báo thời gian thực
│   ├── types/                #   kiểu dữ liệu, gồm api.generated.ts (sinh từ OpenAPI — không sửa tay)
│   └── use-*.ts              #   hook dùng chung: tiêu đề tab, khóa cuộn, giữ tiêu điểm…
├── e2e/                      # kiểm thử Playwright và trợ năng
├── public/                   # favicon, ảnh Open Graph, logo email
├── scripts/                  # ngân sách dung lượng JS, sinh icon và ảnh Open Graph
└── proxy.ts                  # điều hướng theo vai trò, làm mới phiên, ngôn ngữ (thay middleware ở Next.js 16)
```

## Trang theo vai trò

| Khu vực | Trang |
|---|---|
| **Công khai** | Trang giới thiệu, đăng nhập (email / Google), đăng ký (OTP email), quên mật khẩu, điều khoản, chính sách quyền riêng tư |
| **Học viên** `/student` | Tổng quan · Khóa học (tham gia bằng mã) · Trang khóa học · Học liệu · Bài tập và nộp bài · Làm bài kiểm tra · Kết quả · Việc cần làm · Điểm số · Lịch học · Thông báo · Hồ sơ |
| **Giáo viên** `/teacher` | Tổng quan · Khóa học · Trang khóa học (Nội dung, Thành viên, Sổ điểm, Phân tích học tập, Thùng rác) · Soạn học liệu / bài tập / đề · Chấm bài · Xem lượt làm · Phân tích đề · Kế hoạch giảng dạy (AI) · Ngân hàng câu hỏi (sinh câu hỏi bằng AI) · Cần chấm · Lịch · Thông báo · Hồ sơ |
| **Quản trị** `/admin` | Tổng quan · Người dùng · Khóa học · Nhật ký quản trị · Giám sát AI |

`proxy.ts` đưa mỗi vai trò về đúng khu vực của mình, chuyển sang `/forbidden` khi truy cập sai khu vực và bắt buộc
`/change-password` với tài khoản phải đổi mật khẩu.

## Điểm kỹ thuật chính

- **Phiên đăng nhập:** access / refresh token nằm trong cookie `HttpOnly` do backend đặt; `proxy.ts` làm mới phiên ngay ở máy chủ
  Next trước khi trang được dựng, giao diện không bao giờ đọc token.
- **Dữ liệu:** TanStack Query quản lý bộ đệm và làm mới; kiểu request lấy từ `lib/types/api.generated.ts` để khớp backend.
- **Thời gian thực:** Socket.IO namespace `/notifications` — sự kiện `notification:new`, `notification:sync` cho chuông thông báo
  và `job:update` cho tiến độ tác vụ AI / xuất tệp.
- **Làm bài kiểm tra:** đồng hồ đồng bộ theo giờ máy chủ, sao lưu câu trả lời vào `localStorage`, cảnh báo khi rời trang.
- **Soạn thảo và xem tài liệu:** Tiptap tải theo nhu cầu (bảng, ảnh kèm tiến độ tải lên, YouTube, danh sách việc, màu chữ…);
  xem trước PDF, Word (docx-preview), Excel / CSV (SheetJS), ảnh, video ngay trong trang.
- **Song ngữ Việt – Anh:** ngôn ngữ lưu trong cookie `eduhub_locale` để máy chủ dựng đúng ngôn ngữ; trang công khai nhận thêm `?lang=en`.
- **SEO:** metadata đầy đủ cho trang công khai (canonical, `hreflang`, Open Graph, Twitter, JSON-LD), `sitemap.xml`, `robots.txt`;
  khu vực cần đăng nhập gắn `noindex`. Mỗi trang đặt tiêu đề tab riêng bằng `usePageTitle`.
- **Trợ năng:** quy tắc `jsx-a11y` khi lint; hộp thoại giữ tiêu điểm, đóng bằng Esc, khóa cuộn trang phía sau; kiểm tra WCAG 2.1 AA bằng axe-core.

## Kiểm tra mã nguồn và kiểm thử

```bash
npm run lint                            # ESLint + jsx-a11y
npx next typegen && npm run typecheck   # sinh kiểu route rồi kiểm tra TypeScript
npm test                                # unit test (Vitest)
npm run test:cov                        # unit test kèm độ phủ
npm run test:e2e                        # Playwright: luồng người dùng + trợ năng
```

**Playwright** không tự khởi động máy chủ: cần backend (dữ liệu từ `npm run seed` ở `../backend`) và frontend đang chạy,
hoặc đặt `PLAYWRIGHT_BASE_URL`. Bộ kiểm thử gồm luồng đăng nhập, học viên, giáo viên, quản trị và kiểm tra trợ năng.

**Đồng bộ kiểu API** sau khi backend đổi DTO / route:

```bash
cd ../backend && npm run openapi:export
cd ../frontend && npm run api:types      # sinh lại lib/types/api.generated.ts — CI chặn khi lệch
```

**Ngân sách dung lượng JS:** sau `npm run build`, `node scripts/check-bundle-budget.mjs` kiểm tra JS tải lần đầu (gzip) của từng route
(mặc định ≤ 600 kB, đổi bằng `BUNDLE_BUDGET_KB`); CI chạy bước này sau khi build.

Pre-commit hook (`../.githooks/pre-commit`, bật tự động khi `npm install`) chạy ESLint và `tsc` trên các tệp đã stage.

## Build và triển khai

```bash
npm run build      # cần đủ biến NEXT_PUBLIC_* ngay lúc build
npm run start      # chạy bản đã build ở cổng 3000
```

Image Docker (`Dockerfile`, target `runtime`) build Next.js ở chế độ `standalone`, chạy bằng user `node` và có `HEALTHCHECK`.
Các biến `NEXT_PUBLIC_*` truyền vào dạng *build-arg*. Trên production, pipeline CD build image này và đẩy lên GHCR — xem
[DEPLOYMENT.md](../DEPLOYMENT.md).

Sinh lại icon / ảnh Open Graph sau khi đổi logo: `node scripts/generate-icons.mjs`, `node scripts/generate-og-images.mjs`.
