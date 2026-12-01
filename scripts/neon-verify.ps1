<#
.SYNOPSIS
  GEMINI NEON V6.1 — Synchronized Verification Gatekeeper (OfflineFirst / FullLive)
#>
[CmdletBinding()]
param(
    [ValidateSet("OfflineFirst", "FullLive")]
    [string]$Mode = "OfflineFirst",
    [int]$MaxGzipKb = 250
)

$ErrorActionPreference = "Stop"

function Invoke-Checked {
    param([string]$Label, [scriptblock]$Action)
    Write-Host "[NEON GATE] $Label" -ForegroundColor Cyan
    & $Action
    if ($LASTEXITCODE -ne 0) {
        throw "[NEON GATE FAILED] $Label exited with code $LASTEXITCODE"
    }
}

Write-Host "=== GEMINI NEON V6.1 VERIFICATION GATE (Mode: $Mode) ===" -ForegroundColor White

New-Item -ItemType Directory -Force -Path ".caelus_sync" | Out-Null

Invoke-Checked "oxlint" { npx oxlint --config .oxlintrc.json src/ }
Invoke-Checked "knip" { npx knip --config knip.json }
if (Test-Path "scripts/purge-bloat.ts") {
    Invoke-Checked "purge-bloat --dry-run" { npx tsx scripts/purge-bloat.ts --dry-run }
}
Invoke-Checked "tsc --noEmit" { npx tsc --noEmit }
Invoke-Checked "npm run build" { npm run build }

# Verify initial entry JS bundle gzip budget (<= MaxGzipKb KB)
$entryChunk = Get-ChildItem -Path "dist/assets" -Filter "index-*.js" | Sort-Object Length -Descending | Select-Object -First 1
if ($entryChunk) {
    $ms = New-Object System.IO.MemoryStream
    $gz = New-Object System.IO.Compression.GZipStream($ms, [System.IO.Compression.CompressionLevel]::Optimal, $true)
    $bytes = [System.IO.File]::ReadAllBytes($entryChunk.FullName)
    $gz.Write($bytes, 0, $bytes.Length)
    $gz.Dispose()
    $gzipKb = [Math]::Round($ms.Length / 1024, 2)
    $ms.Dispose()
    Write-Host "[NEON GATE] Initial entry chunk $($entryChunk.Name): $gzipKb KB gzip (budget <= $MaxGzipKb KB)" -ForegroundColor Cyan
    if ($gzipKb -gt $MaxGzipKb) {
        throw "[NEON GATE FAILED] Initial entry JS bundle $gzipKb KB gzip exceeds budget $MaxGzipKb KB!"
    }
}

if ($Mode -eq "FullLive") {
    $env:CAELUS_REQUIRE_LIVE_CARBON = "1"
} else {
    $env:CAELUS_REQUIRE_LIVE_CARBON = "0"
}

Invoke-Checked "Playwright Zero-Fake E2E" { npx playwright test tests/e2e/zero-fake-dom.spec.ts }

$phase = if ($Mode -eq "FullLive") { "LIVE_SYNC_VERIFIED" } else { "OFFLINE_BUILD_VERIFIED" }
$statusObj = @{
    agent = "GEMINI_NEON"
    phase = $phase
    daemonConnected = ($Mode -eq "FullLive")
    contractPath = "contracts/neon_carbon_bridge.ts"
    updatedAtUtc = (Get-Date).ToUniversalTime().ToString("o")
} | ConvertTo-Json -Depth 4

Set-Content -Path ".caelus_sync/neon.status.json" -Value $statusObj -Encoding UTF8
Write-Host "=== GEMINI NEON GATE PASSED ($phase) ===" -ForegroundColor Green
