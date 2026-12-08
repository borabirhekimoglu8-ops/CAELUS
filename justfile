# CAELUS OS — CARBON Master Engineering Orchestrator
set shell := ["sh", "-cu"]
set windows-shell := ["powershell.exe", "-NoLogo", "-Command"]

default:
    @just --list

[windows]
preflight:
    ./scripts/caelus-preflight.ps1

[unix]
preflight:
    @command -v rustc >/dev/null && command -v cargo >/dev/null && command -v node >/dev/null
    npx tsx scripts/purge-bloat.ts --dry-run

purge-check:
    npx tsx scripts/purge-bloat.ts --dry-run

purge-apply:
    npx tsx scripts/purge-bloat.ts --apply

build-wasm:
    cargo build -p caelus_plugin_collector -p caelus_plugin_ingest -p caelus_plugin_glb_forge --target wasm32-wasip2 --release

build-daemon:
    cargo build -p caelus_daemon --release

build-mcp-connectors:
    cargo build -p caelus_mcp_connectors --release

[windows]
run-daemon:
    $env:CAELUS_AIRGAP_STRICT="1"; cargo run -p caelus_daemon --release

[unix]
run-daemon:
    CAELUS_AIRGAP_STRICT=1 cargo run -p caelus_daemon --release

[windows]
verify-health:
    Invoke-RestMethod -Uri "http://127.0.0.1:8787/api/health" | ConvertTo-Json -Depth 4

[unix]
verify-health:
    curl -fsS "http://127.0.0.1:8787/api/health"

audit-all: preflight build-wasm build-daemon build-mcp-connectors
