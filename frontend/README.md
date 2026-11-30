# EduHub — Frontend (Next.js App Router)

Giao diện web của hệ thống quản lý học tập EduHub (Giáo viên, Học viên, Quản trị viên), xây dựng trên **Next.js 16 (App Router)**, **React 19**, **TypeScript** và **Tailwind CSS 4**. API backend nằm ở `../backend`.

## Biến môi trường

Sao chép `.env.example` sang `.env.local` khi chạy ở máy phát triển:

| Biến | Bắt buộc | Mô tả |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | Có | Địa chỉ gốc của API backend (ví dụ `http://localhost:5000/api/v1` ở máy phát triển hoặc `https://api.tenmien.vn/api/v1` ở production). |
| `NEXT_PUBLIC_SOCKET_URL` | Tùy chọn | Địa chỉ máy chủ Socket.IO cho thông báo thời gian thực; mặc định suy ra từ origin của `NEXT_PUBLIC_API_URL`. |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Khi bật Google Sign-In | Client ID OAuth 2.0 của Google (phải khớp với `GOOGLE_CLIENT_ID` phía backend). |
| `API_INTERNAL_URL` | Tùy chọn | URL nội bộ để Next server / proxy gọi thẳng sang backend trong mạng nội bộ Docker (ví dụ `http://backend:5000/api/v1`). |
| `COOKIE_DOMAIN` | Tùy chọn | Đặt cùng giá trị với backend (ví dụ `.tenmien.vn`) khi giao diện và API chạy trên hai subdomain khác nhau để `proxy.ts` đọc được cookie phiên. |

> **Lưu ý quan trọng khi triển khai (Production / Docker):**
> Các biến `NEXT_PUBLIC_*` và header bảo mật `Content-Security-Policy` trong `next.config.ts` được biên dịch tại thời điểm chạy `npm run build`. Hãy truyền đầy đủ `NEXT_PUBLIC_API_URL` (và `NEXT_PUBLIC_SOCKET_URL` nếu tách riêng) ngay ở bước **build** cũng như lúc chạy `npm run start`.

## Chạy ở máy phát triển

```bash
npm install
cp .env.example .env.local
npm run dev
```

Ứng dụng chạy mặc định tại `http://localhost:3000`.

## Kiểm tra mã nguồn & Build

```bash
npm run lint                 # Kiểm tra ESLint
npx next typegen             # Sinh kiểu route Next.js
npm run typecheck            # Kiểm tra kiểu TypeScript (tsc --noEmit)
npm run build                # Build bản production
npm run start                # Chạy máy chủ production sau khi build
```
