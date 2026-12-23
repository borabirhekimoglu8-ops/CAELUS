# CAELUS Continuous Integration & Branch Protection Guide

Every branch and pull request must end with **all checks green**. Pre-existing failures are never excused, and no test, job, or threshold may be skipped, weakened, or marked `continue-on-error`.

## Workflows & External Checks

### 1. `CAELUS OS Quality, Rust Kernel, Playwright CSP Gate & Dual-Domain Deploy`
- **File:** `.github/workflows/caelus-ci.yml`
- **Triggers:** `push` to `main`, `master`, `wave-*`; `pull_request` to `main`, `master`.
- **How it runs:** the checks run side by side. `caelus-full-verification` (check name `Rust Kernel, Clippy, Manifest, TypeScript, Vitest, Bench & Playwright CSP Gate`) is green only when **every** job below succeeded; a failed, cancelled or skipped job turns it red, and the deploy waits for it.
  - `static-checks` — items 1 and 7.
  - `rust-checks` — items 2–5.
  - `native-build` — proves items 2–4 again, builds item 6 and item 9, and hands the binaries and `dist/` to the next jobs.
  - `vitest` — item 8, with the binaries from `native-build`.
  - `e2e` (4 parts) — item 10. Playwright splits the tests between the parts, each part has its own runner and daemon, and still runs one test at a time. To add a part, extend the `shard` list.
- **A red part can be run again alone** (`Re-run failed jobs`), without repeating the green ones. A newer push to the same pull request stops the older run; runs on `main` are never stopped.
- **Rust cache:** only runs on `main` write it (`save-if`), pull requests read it. GitHub gives the repository 10 GB; before this, each pull request wrote 2–5 GB of its own and the shared cache was deleted within the hour, so most runs compiled every dependency again. The desktop workflow has no `main` push run, so a nightly run fills its cache.
- **What is checked:**
  1. `sha256sum -c MANIFEST.sha256` — verifies integrity of tracked source/artifact hashes.
  2. **Ada SPARK 2014 (`GNAT` + `GNATprove`)** — proves all 6 maritime safety gates (`0` unproved VCs, `CAELUS_REQUIRE_NATIVE_SPARK=1`).
  3. **Lean 4 (`lake build`)** — verifies zero `sorry` terms, builds `caelus_lean4_gate`, and runs `--self-test`.
  4. **Pinned Z3 5.4.1 (`SHA-256` check)** — downloads and verifies the static `libz3.a` linked by `z3-sys`.
  5. **Rust quality & tests** — `cargo fmt --all -- --check`, `cargo check --workspace`, `cargo clippy --workspace -- -D warnings`, WASI 0.2 plugin builds (`wasm32-wasip2`), `caelus_mcp_connectors` test suite, `cargo test --workspace` (`--test-threads=1`), and `cargo deny check licenses` (zero GPL/LGPL/AGPL).
  6. **Release daemon & signed SBOM** — builds `target/release/caelus_daemon` and `caelus_sbom_signer`, generates CycloneDX 1.5 SBOM signed with `libcrux-ed25519` + `ML-KEM-768`.
  7. **Frontend static gates** — static ban guard (no `BoxGeometry`/`CylinderGeometry`, no external cloud LLM URLs), brand assets verification, 4-language i18n parity (`tr-TR`, `en-US`, `el-GR`, `fr-FR`), zero-fake AST gate, `tsc --noEmit`, `oxlint src tests scripts`, and `knip`.
  8. **Vitest unit, integration & daemon suite** — runs full `npx vitest run` (including `tests/carbon/global-agencies-sof-v1.test.ts` against a real ephemeral `caelus_daemon`) plus `npm run test:bench`.
  9. **Production build & size guard** — `npm run build` plus `< 25 MiB` per static asset and `<= 250 KB` gzip entry-chunk check.
  10. **Live-daemon Playwright E2E gate** — starts `./target/release/caelus_daemon` on `127.0.0.1:8787`, waits up to 60 s for `/api/v1/core/v7/status`, and runs `npx playwright test --fully-parallel --shard=N/4` (`CAELUS_E2E_URL=http://127.0.0.1:4173`, `CAELUS_REQUIRE_LIVE_CARBON=1`) covering CSP/COOP/COEP headers, WebGL budget `<= 1`, WCAG AA contrast, zero-fake DOM, v6 visual proof, and v7 Living Mind BLIND-01..06.
- **Deploy job — `Dual-Domain Cloudflare Workers Deploy & Smoke Test (caelusmaritime.dev + app.caelusmaritime.dev)`** (runs on `push` to `main` only; skipped on PRs; expected duration **~1–2 min**):
  - Deploys `site/` (`deploy/cloudflare/wrangler.site.jsonc`) and `dist/` + `functions/` (`deploy/cloudflare/wrangler.app.jsonc`), then runs HTTP 200, security header (CSP/COOP/COEP), `evidence.json`, and `/api/health` smoke tests.

### 2. `CAELUS Core answer check`
- **File:** `.github/workflows/core-eval.yml`
- **Triggers:** nightly at 23:00 UTC; `push` to `main` that changes `functions/api/v1/core/**` or `scripts/core-eval.mjs`; manual `workflow_dispatch` (with optional `url` input defaulting to `https://app.caelusmaritime.dev`).
- **What it gates:** runs `node scripts/core-eval.mjs` against the live CAELUS Core endpoint to validate tool-calling quality. It shares the Workers AI free daily allowance with live users.
- **Expected duration:** **~2–5 min**.

### 3. `Workers Builds: caelus` (Cloudflare Git Integration)
- **Config files:** `wrangler.jsonc`, `deploy/cloudflare/wrangler.app.jsonc`, `scripts/cf-workers-build.mjs`.
- **Triggers:** every push to `main` (production deploy via `npx wrangler deploy`) and every non-production / PR branch (preview deploy via `npm run build` + `npx wrangler preview`).
- **What it gates:** verifies the production SPA + Workers Functions bundle builds cleanly without Rust (`WORKERS_CI=1`) and deploys to an isolated Cloudflare Workers Preview backed by dedicated preview resources (`caelus-db-preview` D1, `caelus-ship-photos-preview` KV, preview rate-limit namespace `1002`, and Workers AI).
- **Expected duration:** **~1.5–3 min**.

### 4. `CAELUS Masaüstü (Tauri 2) Paketleri`
- **File:** `.github/workflows/desktop.yml`
- **Triggers:** `pull_request` to `main`, `master`; tags `v*`, `desktop-v*`; nightly on `main`; manual `workflow_dispatch`.
- **Jobs:**
  1. `web-dist` — Ada SPARK + pinned Z3 5.4.1 setup, `npm ci`, `npm run desktop:dist` (web build + signed SBOM + `dist-desktop/`), uploads `dist-desktop`.
  2. `desktop-rust-checks` — `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test` and `cargo deny check licenses bans sources advisories` for `apps/desktop/src-tauri` (its own Cargo workspace).
  3. `desktop-linux` — `tauri build --bundles deb,appimage` on Ubuntu 22.04, 20 s Xvfb launch check, package sizes in the job summary.
  4. `desktop-windows` — `tauri build --bundles nsis,msi`; fails if an installer is `>= 25,000,000` bytes.
  5. `desktop-macos`, `desktop-ios` — present, disabled (`if: false`) until an Apple Developer Program decision.
- **Artifacts:** installers are kept 7 days on PRs, 90 days on tags.

## Running Checks Locally

```bash
# 1. Manifest & static frontend checks (~30 s)
sha256sum -c MANIFEST.sha256
npm run audit:i18n
npm run gate:zero-fake
npm run typecheck
npx oxlint src tests scripts
npx knip

# 2. Rust formatting, lint, tests & release daemon (~2-6 min warm)
cargo fmt --all -- --check
cargo clippy --workspace -- -D warnings
cargo test --workspace --exclude caelus_verification --exclude caelus_plugin_collector --exclude caelus_plugin_ingest --exclude caelus_plugin_glb_forge -- --test-threads=1
cargo build --release -p caelus_daemon -p caelus_vault --bin caelus_daemon --bin caelus_sbom_signer

# 3. Vitest & benchmarks (~30-60 s; global-agencies-sof-v1 auto-builds caelus_daemon if missing)
npx vitest run
npm run test:bench

# 4. Production build & Cloudflare Preview simulation (~45-90 s)
WORKERS_CI=1 npm run build
WORKERS_CI=1 npx wrangler preview          # deploys an isolated preview URL (never touches production)
npx wrangler deploy --dry-run --config deploy/cloudflare/wrangler.app.jsonc

# 5. Live-daemon Playwright E2E (~1-2 min)
# Start ./target/release/caelus_daemon on 127.0.0.1:8787 first, then:
CAELUS_E2E_URL=http://127.0.0.1:4173 CAELUS_REQUIRE_LIVE_CARBON=1 npx playwright test
```

## Recommended Branch Protection Settings for `main`

Owner action (Settings -> Branches / Rulesets -> `main`):

- **Require a pull request before merging** (block direct pushes to `main`).
- **Require status checks to pass before merging** and **Require branches to be up to date before merging**.
- **Required status checks:**
  1. `Rust Kernel, Clippy, Manifest, TypeScript, Vitest, Bench & Playwright CSP Gate`
  2. `Workers Builds: caelus`
- **Do not** add `Dual-Domain Cloudflare Workers Deploy & Smoke Test (caelusmaritime.dev + app.caelusmaritime.dev)` as a required PR check because it only executes after merge on `push` to `main`.
- **Do not** allow bypassing required checks on PRs.
