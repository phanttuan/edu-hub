#!/usr/bin/env bash
# ==============================================================================
# Tạo cấu hình production cho máy chủ chạy trực tiếp (PM2, không Docker):
#   - backend/.env                     (bí mật của API — quyền 600)
#   - frontend/.env.production.local   (biến NEXT_PUBLIC_* nhúng vào bản build giao diện)
#
# Cách dùng (trên máy chủ):   bash backend/scripts/setup-production-env.sh
#
# - Hỏi từng giá trị; khóa bí mật được nhập ẩn, không in ra màn hình, không lưu vào lịch sử lệnh.
# - Tự sinh JWT_SECRET, JWT_REFRESH_SECRET, MAIL_PAYLOAD_SECRET, METRICS_TOKEN.
# - Bỏ trống một dịch vụ tùy chọn (Resend, Google, Cloudinary, Turnstile, AI) = tạm tắt tính năng đó.
# - PostgreSQL dùng dịch vụ ngoài (vd. Aiven) với TLS kiểm tra chứng chỉ: cần tệp CA ở backend/db-ca.pem.
# - File .env cũ (nếu có) được sao lưu thành .env.bak-<thời điểm> trước khi ghi đè.
# ==============================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BE="$ROOT/backend"
FE="$ROOT/frontend"
CA_FILE="$BE/db-ca.pem"

ask() { # ask "Câu hỏi" "mặc định"
  local value
  read -rp "$1${2:+ [$2]}: " value
  printf '%s' "${value:-${2:-}}"
}
ask_secret() { # nhập ẩn
  local value
  read -rsp "$1 (ẩn khi gõ, Enter để bỏ qua): " value
  echo >&2
  printf '%s' "$value"
}
rand_hex() { openssl rand -hex "$1"; }
die() { echo "❌ $*" >&2; exit 1; }

command -v openssl >/dev/null || die "Thiếu openssl: apt-get install -y openssl"

echo "== Cấu hình EduHub production =="
echo

# ----- Tên miền -----
DOMAIN="$(ask 'Tên miền gốc (không có https://)' 'eduhubs.app')"
[[ "$DOMAIN" =~ ^[a-z0-9.-]+\.[a-z]{2,}$ ]] || die "Tên miền không hợp lệ: $DOMAIN"
# Giao diện ở tên miền chính (www cũng được phép), API ở api.<tên-miền>
APP_URL="https://$DOMAIN"
API_ORIGIN="https://api.$DOMAIN"

# ----- Cơ sở dữ liệu -----
[[ -s "$CA_FILE" ]] && grep -q 'BEGIN CERTIFICATE' "$CA_FILE" \
  || die "Chưa có chứng chỉ CA của cơ sở dữ liệu tại $CA_FILE (tải 'CA certificate' trên trang Aiven rồi dán vào tệp này)."
chmod 644 "$CA_FILE"
DB_URI="$(ask_secret 'Dán Service URI của PostgreSQL (postgres://...)')"
[[ "$DB_URI" =~ ^postgres(ql)?:// ]] || die "Service URI phải bắt đầu bằng postgres:// hoặc postgresql://"
# Bỏ tham số cũ (?sslmode=require) — pg hiểu 'require' là kiểm tra bằng CA hệ thống nên chứng chỉ riêng của Aiven bị từ chối
DATABASE_URL="${DB_URI%%\?*}?sslmode=verify-full&sslrootcert=$CA_FILE"

# ----- Email (Resend) -----
echo
RESEND_API_KEY="$(ask_secret 'RESEND_API_KEY (re_...)')"
EMAIL_FROM="$(ask 'Địa chỉ gửi email' "EduHub <no-reply@$DOMAIN>")"

# ----- Đăng nhập Google (tùy chọn) -----
echo
GOOGLE_CLIENT_ID="$(ask 'GOOGLE_CLIENT_ID (Enter để bỏ qua)' '')"
GOOGLE_CLIENT_SECRET=""
[[ -n "$GOOGLE_CLIENT_ID" ]] && GOOGLE_CLIENT_SECRET="$(ask_secret 'GOOGLE_CLIENT_SECRET')"

# ----- Cloudinary -----
echo
CLOUDINARY_CLOUD_NAME="$(ask 'CLOUDINARY_CLOUD_NAME (Enter để bỏ qua)' '')"
CLOUDINARY_API_KEY=""
CLOUDINARY_API_SECRET=""
if [[ -n "$CLOUDINARY_CLOUD_NAME" ]]; then
  CLOUDINARY_API_KEY="$(ask 'CLOUDINARY_API_KEY' '')"
  CLOUDINARY_API_SECRET="$(ask_secret 'CLOUDINARY_API_SECRET')"
fi

# ----- Cloudflare Turnstile (tùy chọn) -----
echo
TURNSTILE_SITE_KEY="$(ask 'Turnstile site key (Enter để bỏ qua)' '')"
TURNSTILE_SECRET_KEY=""
[[ -n "$TURNSTILE_SITE_KEY" ]] && TURNSTILE_SECRET_KEY="$(ask_secret 'Turnstile secret key')"

# ----- AI (tùy chọn) -----
echo
AI_API_KEY="$(ask_secret 'Khóa Gemini (AI_API_KEY)')"
AI_PROVIDER="disabled"
[[ -n "$AI_API_KEY" ]] && AI_PROVIDER="gemini"
GROQ_KEY="$(ask_secret 'Khóa Groq dự phòng (gsk_...)')"
AI_FALLBACK_PROVIDER=""
[[ -n "$GROQ_KEY" ]] && AI_FALLBACK_PROVIDER="openai-compatible"

# ----- Ghi backend/.env -----
if [[ -f "$BE/.env" ]]; then
  cp "$BE/.env" "$BE/.env.bak-$(date +%Y%m%d%H%M%S)"
  echo "Đã sao lưu backend/.env cũ."
fi
umask 077
cat > "$BE/.env" <<EOF
# Sinh bởi backend/scripts/setup-production-env.sh — KHÔNG commit, KHÔNG chia sẻ
# ----- Ứng dụng -----
NODE_ENV=production
PORT=5000
API_PREFIX=api/v1
CORS_ORIGINS=$APP_URL,https://www.$DOMAIN
TRUST_PROXY=true
COOKIE_DOMAIN=.$DOMAIN
SWAGGER_ENABLED=false

# ----- Cơ sở dữ liệu (PostgreSQL ngoài, TLS kiểm tra chứng chỉ bằng $CA_FILE) -----
DATABASE_URL='$DATABASE_URL'
DB_POOL_MAX=10
DB_POOL_MIN=1
DB_STATEMENT_TIMEOUT_MS=30000
DB_CONNECTION_TIMEOUT_MS=15000
DB_SLOW_QUERY_MS=500

# ----- Đăng nhập -----
JWT_SECRET=$(rand_hex 32)
JWT_REFRESH_SECRET=$(rand_hex 32)
JWT_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d
TURNSTILE_SECRET_KEY='$TURNSTILE_SECRET_KEY'

# ----- Email -----
RESEND_API_KEY='$RESEND_API_KEY'
EMAIL_FROM="$EMAIL_FROM"
APP_LOGO_URL=https://$DOMAIN/email/eduhub-logo.png
MAIL_PAYLOAD_SECRET=$(rand_hex 32)

# ----- Đăng nhập Google -----
GOOGLE_CLIENT_ID='$GOOGLE_CLIENT_ID'
GOOGLE_CLIENT_SECRET='$GOOGLE_CLIENT_SECRET'

# ----- Lưu trữ tệp -----
CLOUDINARY_CLOUD_NAME='$CLOUDINARY_CLOUD_NAME'
CLOUDINARY_API_KEY='$CLOUDINARY_API_KEY'
CLOUDINARY_API_SECRET='$CLOUDINARY_API_SECRET'
UPLOAD_MAX_FILE_MB=10

# ----- Redis (chạy cùng máy) -----
REDIS_URL=redis://127.0.0.1:6379
REDIS_KEY_PREFIX=eduhub:

# ----- Hàng đợi việc nền -----
JOB_WORKER_ENABLED=true
JOB_RETENTION_DAYS=14
AUDIT_LOG_RETENTION_DAYS=365

# ----- Vận hành -----
LOG_LEVEL=info
LOG_FORMAT=json
METRICS_TOKEN=$(rand_hex 24)

# ----- AI -----
AI_PROVIDER=$AI_PROVIDER
AI_API_KEY='$AI_API_KEY'
AI_MODEL=gemini-3.5-flash-lite
AI_FALLBACK_MODELS=
AI_TIMEOUT_MS=45000
AI_ATTEMPT_TIMEOUT_MS=15000
AI_MAX_RETRIES=1
AI_RATE_LIMIT=5
AI_RATE_TTL_MS=60000
AI_LOG_RETENTION_DAYS=180
AI_DAILY_QUOTA_TEACHER=100
AI_DAILY_QUOTA_ADMIN=0
AI_FALLBACK_PROVIDER=$AI_FALLBACK_PROVIDER
AI_FALLBACK_BASE_URL=https://api.groq.com/openai/v1
AI_FALLBACK_MODEL=openai/gpt-oss-120b
AI_FALLBACK_API_KEY='$GROQ_KEY'
AI_FALLBACK_JSON_MODE=json_schema
EOF
chmod 600 "$BE/.env"

# ----- Ghi frontend/.env.production.local (giá trị công khai, nhúng lúc build) -----
umask 022
cat > "$FE/.env.production.local" <<EOF
# Sinh bởi backend/scripts/setup-production-env.sh — đổi giá trị thì phải build lại frontend
NEXT_PUBLIC_API_URL=$API_ORIGIN/api/v1
NEXT_PUBLIC_SOCKET_URL=$API_ORIGIN
NEXT_PUBLIC_GOOGLE_CLIENT_ID=$GOOGLE_CLIENT_ID
NEXT_PUBLIC_TURNSTILE_SITE_KEY=$TURNSTILE_SITE_KEY
EOF

echo
echo "✅ Đã ghi backend/.env (quyền 600) và frontend/.env.production.local"
echo "   Giao diện: $APP_URL"
echo "   API:       $API_ORIGIN/api/v1"
DB_HOST="${DB_URI#*@}"; DB_HOST="${DB_HOST%%/*}"
echo "   Cơ sở dữ liệu: $DB_HOST (TLS verify-full)"
