<#
.SYNOPSIS
  CAELUS OS — Zero-Internet Offline MCP Database Bootstrap (`mcp/mcp_config.json`)
.DESCRIPTION
  Deterministically materializes and verifies `./data/caelus_core.duckdb` and `./data/audit_ledger.db`
  (plus `./data/caelus_kuzu_ontology.json` and MCP local vaults) strictly offline (`CAELUS_AIRGAP_STRICT=1`)
  from `schemas/duckdb_core_ddl.sql` and `schemas/kuzu_maritime_ontology.cypher` via the bundled
  `caelus_hybrid_db` / `caelus_daemon` Rust engine (zero external network or CLI binary dependencies).
#>
[CmdletBinding()]
param(
    [string]$DataDir = "./data",
    [string]$McpConfigPath = "./mcp/mcp_config.json"
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot
try {
    $env:CAELUS_AIRGAP_STRICT = "1"
    Write-Host "=== CAELUS OS OFFLINE MCP BOOTSTRAP (CAELUS_AIRGAP_STRICT=1) ===" -ForegroundColor Cyan

    # 1. Verify required schema & MCP config files exist
    $requiredFiles = @(
        "schemas/duckdb_core_ddl.sql",
        "schemas/kuzu_ontology.cypher",
        "schemas/ipc_contract.json",
        $McpConfigPath
    )
    foreach ($rel in $requiredFiles) {
        if (-not (Test-Path $rel)) {
            throw "[FAIL] Missing required schema or MCP configuration file: $rel"
        }
        $hash = (Get-FileHash -Path $rel -Algorithm SHA256).Hash.ToLowerInvariant()
        Write-Host "[OK] Verified schema/config: $rel (sha256=$hash)" -ForegroundColor Green
    }

    # 2. Parse mcp/mcp_config.json and enforce zero-internet offline_policy
    $mcpConfig = Get-Content -Path $McpConfigPath -Raw | ConvertFrom-Json
    if ($mcpConfig.offline_policy.allow_external_network_mcp -ne $false) {
        throw "[FAIL] mcp_config.json offline_policy.allow_external_network_mcp must be false!"
    }

    $duckdbRelPath = "./data/caelus_core.duckdb"
    $sqliteRelPath = "./data/audit_ledger.db"

    $duckArgs = $mcpConfig.mcpServers.'duckdb-local'.args
    for ($i = 0; $i -lt $duckArgs.Count; $i++) {
        if ($duckArgs[$i] -eq "--db-path" -and ($i + 1) -lt $duckArgs.Count) {
            $duckdbRelPath = $duckArgs[$i + 1]
        }
    }
    $sqliteArgs = $mcpConfig.mcpServers.'sqlite-audit-ledger'.args
    for ($i = 0; $i -lt $sqliteArgs.Count; $i++) {
        if ($sqliteArgs[$i] -eq "--db-path" -and ($i + 1) -lt $sqliteArgs.Count) {
            $sqliteRelPath = $sqliteArgs[$i + 1]
        }
    }

    # 3. Prepare offline data & MCP connector directories
    $dirsToEnsure = @(
        $DataDir,
        (Join-Path $DataDir "offline_cache"),
        (Join-Path $DataDir "atlas_mmap"),
        (Join-Path $DataDir "anytype_vault"),
        (Join-Path $DataDir "workspace_local/drive"),
        (Join-Path $DataDir "workspace_local/keep"),
        (Join-Path $DataDir "workspace_local/calendar"),
        (Join-Path $DataDir "workspace_local/gmail_drafts"),
        (Join-Path $DataDir "github_pr_drafts"),
        (Join-Path $DataDir "parquet_cold"),
        (Join-Path $DataDir "parquet_snapshots")
    )
    foreach ($d in $dirsToEnsure) {
        if (-not (Test-Path $d)) {
            New-Item -ItemType Directory -Path $d -Force | Out-Null
        }
    }

    # 4. Materialize caelus_core.duckdb & audit_ledger.db offline via bundled Rust HybridMaritimeKernel
    $env:CAELUS_DATA_DIR = (Resolve-Path $DataDir).Path
    $duckDllDirs = Get-ChildItem -Path (Join-Path $repoRoot "target") -Filter "duckdb.dll" -Recurse -ErrorAction SilentlyContinue |
        ForEach-Object { $_.DirectoryName } | Select-Object -Unique
    if ($duckDllDirs) {
        $env:PATH = (($duckDllDirs -join ";") + ";" + $env:PATH)
    }
    $releaseBin = Join-Path $repoRoot "target/release/caelus_daemon.exe"
    $debugBin   = Join-Path $repoRoot "target/debug/caelus_daemon.exe"

    if (Test-Path $releaseBin) {
        Write-Host "[RUN] Materializing schemas via $releaseBin --verify-invariants ..." -ForegroundColor Cyan
        $invOut = & $releaseBin --verify-invariants
        if ($LASTEXITCODE -ne 0) {
            throw "[FAIL] caelus_daemon (release) --verify-invariants exited with code $LASTEXITCODE"
        }
    } elseif (Test-Path $debugBin) {
        Write-Host "[RUN] Materializing schemas via $debugBin --verify-invariants ..." -ForegroundColor Cyan
        $invOut = & $debugBin --verify-invariants
        if ($LASTEXITCODE -ne 0) {
            throw "[FAIL] caelus_daemon (debug) --verify-invariants exited with code $LASTEXITCODE"
        }
    } else {
        Write-Host "[RUN] Materializing schemas via cargo run --offline -p caelus_daemon -- --verify-invariants ..." -ForegroundColor Cyan
        $invOut = & cargo run --offline -p caelus_daemon -- --verify-invariants
        if ($LASTEXITCODE -ne 0) {
            throw "[FAIL] cargo run -p caelus_daemon -- --verify-invariants exited with code $LASTEXITCODE"
        }
    }

    # 5. Verify materialized DuckDB & SQLite files expected by mcp/mcp_config.json
    foreach ($dbFile in @($duckdbRelPath, $sqliteRelPath)) {
        if (-not (Test-Path $dbFile)) {
            throw "[FAIL] Expected MCP database file was not materialized: $dbFile"
        }
        $item = Get-Item $dbFile
        if ($item.Length -le 0) {
            throw "[FAIL] Materialized MCP database file is empty (0 bytes): $dbFile"
        }
        $dbHash = (Get-FileHash -Path $dbFile -Algorithm SHA256).Hash.ToLowerInvariant()
        Write-Host "[OK] Materialized $dbFile ($($item.Length) bytes, sha256=$dbHash)" -ForegroundColor Green
    }

    # Verify SQLite header magic ("SQLite format 3") on audit_ledger.db
    $sqliteBytes = [System.IO.File]::ReadAllBytes((Resolve-Path $sqliteRelPath).Path)
    if ($sqliteBytes.Length -lt 16) {
        throw "[FAIL] $sqliteRelPath header shorter than 16 bytes"
    }
    $sqliteMagic = [System.Text.Encoding]::ASCII.GetString($sqliteBytes, 0, 15)
    if ($sqliteMagic -ne "SQLite format 3") {
        throw "[FAIL] $sqliteRelPath does not carry valid SQLite 3 header (found '$sqliteMagic')"
    }
    Write-Host "[OK] Verified SQLite 3 magic header on $sqliteRelPath" -ForegroundColor Green

    $summary = [ordered]@{
        ok                  = $true
        airgap_strict       = $true
        mcp_config          = $McpConfigPath
        duckdb_path         = $duckdbRelPath
        duckdb_bytes        = (Get-Item $duckdbRelPath).Length
        sqlite_audit_path   = $sqliteRelPath
        sqlite_audit_bytes  = (Get-Item $sqliteRelPath).Length
        kuzu_ontology_path  = (Join-Path $DataDir "caelus_kuzu_ontology.json")
    }
    $summary | ConvertTo-Json -Depth 4 | Write-Host
    Write-Host "=== OFFLINE MCP BOOTSTRAP COMPLETE ===" -ForegroundColor Green
} finally {
    Pop-Location
}
