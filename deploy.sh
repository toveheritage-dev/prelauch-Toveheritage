#!/usr/bin/env bash
# =============================================================================
# Tove Heritage — Zero-Docker Hostinger Ubuntu VPS Deploy Script
# Usage on VPS: chmod +x deploy.sh && ./deploy.sh
# Optional overrides: APP_DIR=/var/www/tove-heritage BRANCH=main ./deploy.sh
# =============================================================================
set -euo pipefail

APP_DIR="${APP_DIR:-/var/www/tove-heritage}"
BRANCH="${BRANCH:-main}"
PM2_APP_NAME="tove-heritage-api"

echo "============================================================"
echo "[1/6] Pulling latest code from origin/${BRANCH} in ${APP_DIR}"
echo "============================================================"
cd "$APP_DIR"
mkdir -p logs
git fetch origin "$BRANCH"
git pull --ff-only origin "$BRANCH"

echo "============================================================"
echo "[2/6] Installing backend dependencies & generating Prisma client"
echo "============================================================"
cd "$APP_DIR/backend"
npm ci --no-audit --no-fund
npx prisma generate

echo "============================================================"
echo "[3/6] Applying production database migrations (DIRECT_URL)"
echo "============================================================"
npx prisma migrate deploy

echo "============================================================"
echo "[4/6] Compiling backend TypeScript -> /backend/dist"
echo "============================================================"
npm run build

echo "============================================================"
echo "[5/6] Reloading PM2 process (${PM2_APP_NAME})"
echo "============================================================"
cd "$APP_DIR"
if pm2 describe "$PM2_APP_NAME" >/dev/null 2>&1; then
  pm2 reload ecosystem.config.cjs --env production --update-env
else
  pm2 start ecosystem.config.cjs --env production
fi
pm2 save

echo "============================================================"
echo "[6/6] Building production frontend bundle -> /frontend/dist"
echo "============================================================"
cd "$APP_DIR/frontend"
npm ci --no-audit --no-fund
npm run build

echo "============================================================"
echo "Verifying backend local health endpoint..."
echo "============================================================"
sleep 2
curl -fsS http://127.0.0.1:5000/api/health
echo ""
echo "[DEPLOY COMPLETE] Tove Heritage production deployment succeeded."
