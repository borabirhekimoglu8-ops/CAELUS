<#
.SYNOPSIS
  CAELUS OS Windows Preflight & Telemetry Gatekeeper (16 GB RAM Budget Enforcer)
#>
[CmdletBinding()]
param(
    [switch]$ApplyPurge,
    [int]$MaxDaemonRssMb = 140,
    [int]$MaxDaemonPrivateMb = 100
)

$ErrorActionPreference = "Stop"
Write-Host "=== CAELUS OS CARBON PREFLIGHT GATE ===" -ForegroundColor White

foreach ($cmd in @("rustc", "cargo", "node")) {
    if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
        throw "Required toolchain binary missing: $cmd"
    }
}
Write-Host "[OK] Rust, Cargo, and Node.js detected." -ForegroundColor Green

$targets = rustup target list --installed
if ($targets -notcontains "wasm32-wasip2") {
    Write-Host "[WARN] wasm32-wasip2 not installed. Run: rustup target add wasm32-wasip2" -ForegroundColor Yellow
} else {
    Write-Host "[OK] wasm32-wasip2 target ready." -ForegroundColor Green
}

try {
    $health = Invoke-RestMethod -Uri "http://127.0.0.1:8787/api/health" -TimeoutSec 2
    Write-Host "[OK] caelus_daemon ONLINE -> status=$($health.status) airgap=$($health.airgap_strict) records=$($health.verified_records)" -ForegroundColor Green

    $mcpBody = @{
        jsonrpc = "2.0"
        id      = 1
        method  = "tools/list"
        params  = @{}
    } | ConvertTo-Json -Depth 4

    $mcpHeaders = @{}
    $sessionToken = $env:CAELUS_SESSION_TOKEN
    if (-not $sessionToken -and (Test-Path "data/daemon_session.token")) {
        $sessionToken = (Get-Content "data/daemon_session.token" -Raw).Trim()
    }
    if ($sessionToken) {
        $mcpHeaders["Authorization"] = "Bearer $sessionToken"
    }

    $mcpResp = Invoke-RestMethod -Uri "http://127.0.0.1:8787/mcp" -Method Post -Headers $mcpHeaders -ContentType "application/json" -Body $mcpBody -TimeoutSec 2
    Write-Host "[OK] caelus_mcp JSON-RPC 2.0 tools=$($mcpResp.result.tools.Count)" -ForegroundColor Green
} catch {
    Write-Host "[INFO] caelus_daemon not currently running on 127.0.0.1:8787 (start via: just run-daemon)." -ForegroundColor Cyan
}

$proc = Get-Process -Name "caelus_daemon" -ErrorAction SilentlyContinue
if ($proc) {
    $rssMb = [math]::Round($proc.WorkingSet64 / 1MB, 2)
    $privMb = [math]::Round($proc.PrivateMemorySize64 / 1MB, 2)
    if ($rssMb -ge $MaxDaemonRssMb) {
        throw "[FAIL] caelus_daemon WorkingSet ($rssMb MiB) exceeds ceiling (< $MaxDaemonRssMb MiB)!"
    }
    if ($privMb -ge $MaxDaemonPrivateMb) {
        throw "[FAIL] caelus_daemon PrivateBytes ($privMb MiB) exceeds ceiling (< $MaxDaemonPrivateMb MiB)!"
    }
    Write-Host "[OK] caelus_daemon RAM within budget: WorkingSet=$rssMb/$MaxDaemonRssMb MiB, PrivateBytes=$privMb/$MaxDaemonPrivateMb MiB" -ForegroundColor Green
}

if (Test-Path "scripts/purge-bloat.ts") {
    $flag = if ($ApplyPurge) { "--apply" } else { "--dry-run" }
    npx tsx scripts/purge-bloat.ts $flag
}

Write-Host "=== PREFLIGHT COMPLETE ===" -ForegroundColor White
