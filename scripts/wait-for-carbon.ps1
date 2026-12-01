<#
.SYNOPSIS
  Polls http://127.0.0.1:8787/api/health until the concurrent CARBON daemon is READY.
#>
[CmdletBinding()]
param(
    [int]$TimeoutSec = 300,
    [int]$IntervalSec = 3
)

$ErrorActionPreference = "SilentlyContinue"
$deadline = (Get-Date).AddSeconds($TimeoutSec)
Write-Host "[NEON SYNC] Waiting for concurrent CARBON daemon at http://127.0.0.1:8787/api/health (timeout: ${TimeoutSec}s)..." -ForegroundColor Cyan

while ((Get-Date) -lt $deadline) {
    try {
        $health = Invoke-RestMethod -Uri "http://127.0.0.1:8787/api/health" -TimeoutSec 2
        if ($health.status -eq "OK") {
            Write-Host "[NEON SYNC] CARBON ONLINE -> version=$($health.version) airgap=$($health.airgap_strict) records=$($health.verified_records)" -ForegroundColor Green
            exit 0
        }
    } catch {
        # Still building
    }
    Start-Sleep -Seconds $IntervalSec
}

Write-Error "[NEON SYNC] Timed out after ${TimeoutSec}s waiting for CARBON daemon."
exit 1
