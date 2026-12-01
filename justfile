# CAELUS OS — CARBON Master Engineering Orchestrator
set shell := ["powershell.exe", "-NoLogo", "-Command"]

default:
    @just --list

preflight:
    ./scripts/caelus-preflight.ps1

purge-check:
    npx tsx scripts/purge-bloat.ts --dry-run

purge-apply:
    npx tsx scripts/purge-bloat.ts --apply

build-wasm:
    cargo build -p caelus_plugin_collector --target wasm32-wasip2 --release

build-daemon:
    cargo build -p caelus_daemon --release

run-daemon:
    $env:CAELUS_AIRGAP_STRICT="1"; cargo run -p caelus_daemon --release

verify-health:
    Invoke-RestMethod -Uri "http://127.0.0.1:8787/api/health" | ConvertTo-Json -Depth 4

audit-all: preflight build-wasm build-daemon
