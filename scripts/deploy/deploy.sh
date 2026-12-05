#!/usr/bin/env bash
# ==============================================================================
# Triển khai EduHub trên máy chủ chạy PM2 (không Docker) — chỉ làm phần thật sự thay đổi.
#
# CI checkout đúng commit đã qua kiểm thử rồi gọi:   bash scripts/deploy/deploy.sh [--full]
#
# - So commit hiện tại với commit triển khai thành công lần trước ($RUN_DIR/DEPLOYED_SHA):
#     backend/package*.json → npm ci      backend/prisma/** → prisma generate + migrate deploy
#     backend/** khác       → build backend
#     frontend/package*.json → npm ci     frontend/** khác  → build frontend
#     scripts/deploy/**     → áp lại cấu hình PM2
#   File chỉ phục vụ kiểm thử / tài liệu (spec, e2e, *.md, Dockerfile…) không kích hoạt build.
# - Build vào thư mục tạm, xong mới tráo vào chỗ đang chạy → web vẫn phục vụ bản cũ trong lúc build.
# - Sau khi khởi động lại, kiểm tra /ready (backend) và trang chủ (frontend); lỗi → tự quay lại bản trước.
#   Migration đã áp không được hoàn tác — viết migration theo hướng tương thích ngược.
# - --full: bỏ qua so sánh, làm lại toàn bộ (lần đầu hoặc khi nghi ngờ trạng thái máy chủ).
# ==============================================================================
set -Eeuo pipefail

APP_DIR="${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
RUN_DIR="${RUN_DIR:-/opt/eduhub-run}"
STATE_FILE="$RUN_DIR/DEPLOYED_SHA"
LOG_DIR="$RUN_DIR/logs"
ECOSYSTEM="$APP_DIR/scripts/deploy/ecosystem.config.cjs"
export APP_DIR RUN_DIR

FULL=0
for arg in "$@"; do
  case "$arg" in
    --full) FULL=1 ;;
    *) echo "Tham số không hợp lệ: $arg (chỉ hỗ trợ --full)" >&2; exit 2 ;;
  esac
done

mkdir -p "$RUN_DIR" "$LOG_DIR"

# Một lượt triển khai tại một thời điểm
exec 9>"$RUN_DIR/deploy.lock"
if ! flock -n 9; then
  echo "Đang có một lượt triển khai khác chạy — dừng." >&2
  exit 75
fi

LOG_FILE="$LOG_DIR/deploy-$(date +%Y%m%d-%H%M%S).log"
exec > >(tee -a "$LOG_FILE") 2>&1
{ ls -1t "$LOG_DIR"/deploy-*.log 2>/dev/null || true; } | tail -n +21 | xargs -r rm -f # giữ 20 nhật ký gần nhất

log() { printf '\n[%s] %s\n' "$(date +%H:%M:%S)" "$*"; }
die() { log "❌ $*"; exit 1; }
trap 'log "❌ Lỗi ở dòng $LINENO: $BASH_COMMAND"' ERR

wait_http() { # wait_http <url> — chờ tối đa ~60 giây cho tới khi trả 200
  local code
  for _ in $(seq 1 30); do
    code="$(curl -s -o /dev/null -w '%{http_code}' -m 5 "$1" || true)"
    [[ "$code" == "200" ]] && return 0
    sleep 2
  done
  return 1
}

cd "$APP_DIR"
NEW_SHA="$(git rev-parse HEAD)"
OLD_SHA="$(cat "$STATE_FILE" 2>/dev/null || true)"

if [[ $FULL -eq 0 && -n "$OLD_SHA" ]] && git cat-file -e "${OLD_SHA}^{commit}" 2>/dev/null; then
  if [[ "$OLD_SHA" == "$NEW_SHA" ]]; then
    log "Commit ${NEW_SHA:0:7} đã được triển khai — không có gì để làm."
    exit 0
  fi
  CHANGED="$(git diff --name-only "$OLD_SHA" "$NEW_SHA")"
else
  FULL=1
  CHANGED=""
fi

# Bỏ các file chỉ phục vụ kiểm thử / tài liệu / Docker
RELEVANT="$(grep -Ev '\.(spec|e2e-spec)\.ts$|\.md$|^backend/(test|eval|scripts)/|^frontend/(e2e|scripts)/|(^|/)(Dockerfile|\.dockerignore|playwright\.config\.ts|vitest\.config[^/]*|openapi\.json)$' <<<"$CHANGED" || true)"
touched() { [[ $FULL -eq 1 ]] || grep -Eq "$1" <<<"$RELEVANT"; }

BE_DEPS=0 BE_PRISMA=0 BE_BUILD=0 FE_DEPS=0 FE_BUILD=0 PM2_CONFIG=0
touched '^backend/package(-lock)?\.json$' && BE_DEPS=1
touched '^backend/(prisma/|prisma7\.config\.ts$)' && BE_PRISMA=1
touched '^backend/' && BE_BUILD=1
touched '^frontend/package(-lock)?\.json$' && FE_DEPS=1
touched '^frontend/' && FE_BUILD=1
touched '^scripts/deploy/' && PM2_CONFIG=1

# Trạng thái máy chủ thiếu gì thì bù (lần đầu, hoặc thư mục bị xóa)
[[ -d backend/node_modules ]] || BE_DEPS=1
[[ -d frontend/node_modules ]] || FE_DEPS=1
[[ -f backend/dist/main.js ]] || BE_BUILD=1
[[ -f "$RUN_DIR/frontend/server.js" ]] || FE_BUILD=1
(( BE_DEPS )) && BE_BUILD=1
(( FE_DEPS )) && FE_BUILD=1
pm2 describe eduhub-frontend >/dev/null 2>&1 || PM2_CONFIG=1

log "Triển khai ${OLD_SHA:0:7}${OLD_SHA:+ → }${NEW_SHA:0:7} ($([[ $FULL -eq 1 ]] && echo 'toàn bộ' || echo 'theo thay đổi'))"
log "Kế hoạch: backend[deps=$BE_DEPS prisma=$BE_PRISMA build=$BE_BUILD] frontend[deps=$FE_DEPS build=$FE_BUILD] pm2-config=$PM2_CONFIG"
if (( !BE_BUILD && !BE_PRISMA && !FE_BUILD && !PM2_CONFIG )); then
  log "Không có thay đổi ảnh hưởng tới bản chạy (chỉ kiểm thử / tài liệu)."
  echo "$NEW_SHA" > "$STATE_FILE"
  exit 0
fi

[[ -f backend/.env ]] || die "Thiếu backend/.env — chạy backend/scripts/setup-production-env.sh trước."
redis-cli ping >/dev/null 2>&1 || { log "Bật Redis"; service redis-server start; }

BACKEND_SWAPPED=0 FRONTEND_SWAPPED=0

# ----- Backend: build vào backend/.release/dist rồi tráo vào dist -----
if (( BE_BUILD || BE_PRISMA )); then
  cd "$APP_DIR/backend"
  if (( BE_DEPS )); then
    log "Backend: cài thư viện (npm ci)"
    npm ci --no-audit --no-fund
  elif (( BE_PRISMA )); then
    log "Backend: prisma generate"
    npx prisma generate
  fi
  if (( BE_BUILD )); then
    log "Backend: build"
    rm -rf .release/dist
    npx nest build -p tsconfig.release.json
    [[ -f .release/dist/main.js ]] || die "Build backend không tạo ra main.js"
  fi
  if (( BE_PRISMA )); then
    log "Backend: áp migration"
    npx prisma migrate deploy --config prisma7.config.ts
  fi
  if (( BE_BUILD )); then
    rm -rf .release/dist.prev
    [[ -d dist ]] && mv dist .release/dist.prev
    mv .release/dist dist
    BACKEND_SWAPPED=1
  fi
fi

# ----- Frontend: build standalone, chép sang $RUN_DIR/frontend.next rồi tráo -----
if (( FE_BUILD )); then
  cd "$APP_DIR/frontend"
  [[ -f .env.production.local ]] || die "Thiếu frontend/.env.production.local — chạy backend/scripts/setup-production-env.sh trước."
  if (( FE_DEPS )); then
    log "Frontend: cài thư viện (npm ci)"
    npm ci --no-audit --no-fund
  fi
  log "Frontend: build"
  NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 TZ=Asia/Ho_Chi_Minh npm run build
  [[ -f .next/standalone/server.js ]] || die "Không thấy .next/standalone/server.js (next.config cần output: 'standalone')"
  STAGE="$RUN_DIR/frontend.next"
  rm -rf "$STAGE" && mkdir -p "$STAGE/.next"
  cp -R .next/standalone/. "$STAGE/"
  cp -R .next/static "$STAGE/.next/static"
  cp -R public "$STAGE/public"
  rm -rf "$RUN_DIR/frontend.prev"
  [[ -d "$RUN_DIR/frontend" ]] && mv "$RUN_DIR/frontend" "$RUN_DIR/frontend.prev"
  mv "$STAGE" "$RUN_DIR/frontend"
  FRONTEND_SWAPPED=1
fi

# ----- Khởi động lại đúng tiến trình bị ảnh hưởng -----
cd "$APP_DIR"
if (( PM2_CONFIG )); then
  log "PM2: áp cấu hình tiến trình"
  pm2 delete eduhub-backend eduhub-frontend cloudflared >/dev/null 2>&1 || true
  pm2 start "$ECOSYSTEM"
else
  if (( BACKEND_SWAPPED )); then log "PM2: khởi động lại backend"; pm2 reload "$ECOSYSTEM" --only eduhub-backend --update-env; fi
  if (( FRONTEND_SWAPPED )); then log "PM2: nạp lại frontend (lần lượt từng tiến trình)"; pm2 reload "$ECOSYSTEM" --only eduhub-frontend --update-env; fi
fi

# ----- Kiểm tra sức khỏe, lỗi thì quay lại bản trước -----
rollback() {
  log "↩️  Quay lại bản trước: $1"
  if [[ "$1" == backend && -d "$APP_DIR/backend/.release/dist.prev" ]]; then
    rm -rf "$APP_DIR/backend/.release/dist.failed"
    mv "$APP_DIR/backend/dist" "$APP_DIR/backend/.release/dist.failed"
    mv "$APP_DIR/backend/.release/dist.prev" "$APP_DIR/backend/dist"
    pm2 restart eduhub-backend --update-env
  elif [[ "$1" == frontend && -d "$RUN_DIR/frontend.prev" ]]; then
    rm -rf "$RUN_DIR/frontend.failed"
    mv "$RUN_DIR/frontend" "$RUN_DIR/frontend.failed"
    mv "$RUN_DIR/frontend.prev" "$RUN_DIR/frontend"
    pm2 reload eduhub-frontend --update-env
  fi
}

if (( BACKEND_SWAPPED || PM2_CONFIG )); then
  log "Kiểm tra backend (/ready)"
  if ! wait_http "http://127.0.0.1:5000/ready"; then
    pm2 logs eduhub-backend --lines 40 --nostream || true
    rollback backend
    die "Backend mới không khỏe — đã quay lại bản trước. Xem log phía trên."
  fi
fi
if (( FRONTEND_SWAPPED || PM2_CONFIG )); then
  log "Kiểm tra frontend"
  if ! wait_http "http://127.0.0.1:3000/"; then
    pm2 logs eduhub-frontend --lines 40 --nostream || true
    rollback frontend
    die "Frontend mới không khỏe — đã quay lại bản trước. Xem log phía trên."
  fi
fi

pm2 save >/dev/null
echo "$NEW_SHA" > "$STATE_FILE"
log "✅ Đã triển khai ${NEW_SHA:0:7}. Nhật ký: $LOG_FILE"
pm2 ls
