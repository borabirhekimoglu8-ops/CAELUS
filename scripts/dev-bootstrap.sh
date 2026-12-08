#!/usr/bin/env bash
# CAELUS OS — ThinkPad Tek-Komut Başlatıcı (Linux / macOS)
# Yerel Sync servisi (localhost:8787), gltfpack ve ön yüzü kontrol edip ayağa kaldırır.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

SYNC_PORT="${CAELUS_SYNC_PORT:-8787}"
UI_PORT="${CAELUS_UI_PORT:-5173}"
DRY_RUN=0
PREVIEW_ONLY=0

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --preview) PREVIEW_ONLY=1 ;;
  esac
done

echo "=========================================================="
echo "  CAELUS OS — ThinkPad Tek-Komut Başlatıcı (Linux/POSIX)"
echo "=========================================================="

echo "[1/5] Node.js: $(node -v)"

if [ ! -d "$REPO_ROOT/node_modules" ]; then
  echo "[2/5] Bağımlılıklar kuruluyor..."
  if [ "$DRY_RUN" -eq 0 ]; then
    npm install --legacy-peer-deps
  fi
else
  echo "[2/5] node_modules hazır."
fi

if [ -x "$REPO_ROOT/node_modules/.bin/gltfpack" ] || command -v gltfpack >/dev/null 2>&1; then
  echo "[3/5] gltfpack hazır."
else
  echo "[3/5] UYARI: gltfpack bulunamadı (npm install --legacy-peer-deps önerilir)."
fi

if [ -f "$REPO_ROOT/public/tiles/basemap.pmtiles" ]; then
  echo "[3/5] Çevrimdışı basemap.pmtiles hazır."
elif [ "$DRY_RUN" -eq 0 ]; then
  echo "[3/5] basemap.pmtiles üretiliyor (scripts/build-pmtiles-basemap.mjs)..."
  node "$REPO_ROOT/scripts/build-pmtiles-basemap.mjs"
else
  echo "[3/5] UYARI: public/tiles/basemap.pmtiles henüz oluşturulmamış (DryRun)."
fi

if curl -fsS --max-time 2 "http://127.0.0.1:${SYNC_PORT}/api/health" >/dev/null 2>&1; then
  echo "[4/5] Yerel caelus_daemon http://127.0.0.1:${SYNC_PORT} üzerinde aktif."
else
  DAEMON_BIN=""
  if [ -x "$REPO_ROOT/target/release/caelus_daemon" ]; then
    DAEMON_BIN="$REPO_ROOT/target/release/caelus_daemon"
  elif [ -x "$REPO_ROOT/target/debug/caelus_daemon" ]; then
    DAEMON_BIN="$REPO_ROOT/target/debug/caelus_daemon"
  fi

  if [ -n "$DAEMON_BIN" ] && [ "$DRY_RUN" -eq 0 ]; then
    echo "[4/5] Yerel caelus_daemon başlatılıyor (127.0.0.1:${SYNC_PORT})..."
    CAELUS_AIRGAP_STRICT=1 CAELUS_DAEMON_PORT="$SYNC_PORT" nohup "$DAEMON_BIN" >/tmp/caelus-daemon.log 2>&1 &
    sleep 1
  elif command -v cargo >/dev/null 2>&1 && [ "$DRY_RUN" -eq 0 ]; then
    echo "[4/5] caelus_daemon cargo üzerinden başlatılıyor (127.0.0.1:${SYNC_PORT})..."
    CAELUS_AIRGAP_STRICT=1 CAELUS_DAEMON_PORT="$SYNC_PORT" nohup cargo run -p caelus_daemon --release >/tmp/caelus-daemon.log 2>&1 &
    sleep 2
  else
    echo "[4/5] caelus_daemon çevrimdışı yerel tarayıcı modunda çalışacak (:${SYNC_PORT} beklemede)."
  fi
fi

if [ "$DRY_RUN" -eq 1 ]; then
  echo "[5/5] DryRun tamamlandı — sistem başlatılmaya hazır."
  exit 0
fi

if [ "$PREVIEW_ONLY" -eq 1 ]; then
  echo "[5/5] Üretim önizleme başlatılıyor -> http://127.0.0.1:4173"
  npm run preview
else
  echo "[5/5] Ön yüz başlatılıyor -> http://127.0.0.1:${UI_PORT}"
  npm run dev -- --port "$UI_PORT"
fi
