<#
.SYNOPSIS
  CAELUS OS ThinkPad Tek-Komut Başlatıcı (Windows PowerShell)
.DESCRIPTION
  Node.js, bağımlılıklar, gltfpack, yerel Sync servisi (localhost:8787) ve
  CAELUS OS ön yüzünü tek komutla denetleyip başlatır.
#>
param(
  [switch]$DryRun,
  [switch]$PreviewOnly,
  [int]$SyncPort = 8787,
  [int]$UiPort = 5173
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $RepoRoot

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  CAELUS OS — ThinkPad Tek-Komut Başlatıcı (Windows)" -ForegroundColor Yellow
Write-Host "==========================================================" -ForegroundColor Cyan

# 1. Node & npm kontrolü
$nodeVersion = & node -v
Write-Host "[1/5] Node.js sürümü: $nodeVersion" -ForegroundColor Green

# 2. node_modules kontrolü
if (-not (Test-Path (Join-Path $RepoRoot "node_modules"))) {
  Write-Host "[2/5] Bağımlılıklar kuruluyor (npm install --legacy-peer-deps)..." -ForegroundColor Yellow
  if (-not $DryRun) {
    npm install --legacy-peer-deps
  }
} else {
  Write-Host "[2/5] node_modules hazır." -ForegroundColor Green
}

# 3. gltfpack 3B sıkıştırma aracı kontrolü
$gltfpackLocal = Join-Path $RepoRoot "node_modules\.bin\gltfpack.cmd"
$gltfpackGlobal = Get-Command gltfpack -ErrorAction SilentlyContinue
if ((Test-Path $gltfpackLocal) -or $gltfpackGlobal) {
  Write-Host "[3/5] gltfpack kurulu ve hazır." -ForegroundColor Green
} else {
  Write-Host "[3/5] UYARI: gltfpack bulunamadı (npm install --legacy-peer-deps ile kurulur)." -ForegroundColor Yellow
}

# 4. Yerel Sync Servisi (localhost:8787) sağlık kontrolü / başlatma
$syncHealthy = $false
try {
  $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$SyncPort/health" -TimeoutSec 2 -UseBasicParsing -ErrorAction Stop
  if ($resp.StatusCode -lt 500) { $syncHealthy = $true }
} catch {
  $syncHealthy = $false
}

if ($syncHealthy) {
  Write-Host "[4/5] Yerel Sync servisi http://127.0.0.1:$SyncPort üzerinde aktif." -ForegroundColor Green
} else {
  $syncEntry = @(
    (Join-Path $RepoRoot "server\sync-server.mjs"),
    (Join-Path $RepoRoot "scripts\sync-server.mjs")
  ) | Where-Object { Test-Path $_ } | Select-Object -First 1

  if ($syncEntry -and -not $DryRun) {
    Write-Host "[4/5] Yerel Sync servisi başlatılıyor ($syncEntry -> :$SyncPort)..." -ForegroundColor Yellow
    Start-Process -FilePath "node" -ArgumentList @($syncEntry, "--port=$SyncPort") -WindowStyle Hidden
    Start-Sleep -Seconds 1
  } else {
    Write-Host "[4/5] Sync servisi çevrimdışı/yerel tarayıcı depolama modunda çalışacak (:$SyncPort beklemede)." -ForegroundColor DarkYellow
  }
}

# 5. Ön yüz başlatma
if ($DryRun) {
  Write-Host "[5/5] DryRun tamamlandı — sistem başlatılmaya hazır." -ForegroundColor Green
  exit 0
}

if ($PreviewOnly) {
  Write-Host "[5/5] Üretim önizleme sunucusu açılıyor -> http://127.0.0.1:4173" -ForegroundColor Cyan
  npm run preview
} else {
  Write-Host "[5/5] Geliştirme sunucusu açılıyor -> http://127.0.0.1:$UiPort" -ForegroundColor Cyan
  npm run dev -- --port $UiPort
}
