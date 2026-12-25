# Native App (Desktop & Android): progress ledger

Programme: finish the native CAELUS application (station screen, bridge window & native notifications, signed updates & distribution, Android). One item = one branch from latest `main` = one small PR; the owner reviews and merges every PR. Read this file first in every session.

Status: `todo`, `in progress`, `PR #n`, `merged`, `blocked: reason`.

## Items

| Item | What | Status | PR |
|---|---|---|---|
| C0 | Ground: verified facts, reproduced S1–S7 & A2, open-PR check, dependency audit, this ledger | merged | #232 |
| C1.1 | Station forwarder library (`crates/caelus_station`): fix S1–S7, USB serial (`serialport`), >=10 s flush | merged | #249 |
| C1.2 | In-app station engine (`apps/desktop/src-tauri`): sealed device-keystore identity, signed-in registration, `/api/v1/desktop/station/*` (measured NSIS `24,575,622` bytes) | merged | #392 |
| C1.3 | Station screen (`İstasyonum` in `CaelusNetworkPanel.tsx` behind `native_station`), shared `_aivdm.ts`, heard-ships publisher in `src/network/` | merged | #390 |
| C1.4 | Stay on: system tray, single-instance, optional autostart, sleep/network recovery, 1-page Turkish guide | merged | #394 |
| C2.1 | Bridge Night Mode native pin & full-screen hook (`src/platform/` + `BridgeNightModeView.tsx` behind `native_bridge`) | merged | #389 |
| C2.2 | Separate dark `bridge` window with minimal capability, live telemetry forwarding, 60 s staleness indicator, monitor memory | merged | #394 |
| C2.3 | Scoped alert source `GET /api/v1/desktop/alerts` + A2 fix (`watch.ts` & `morning-brief.ts`) with two-company isolation test | merged | #393 |
| C2.4 | Rust background notifications (`native_alerts`), offline certificate reminders (`browserCertificateStore.ts` mirror), A1 simulation guard | merged | #394 |
| C3.1 | Release workflow (`desktop-release.yml` on `desktop-v*`), draft GitHub Release, fixed `desktop-stable` `latest.json` | merged | #393 |
| C3.2 | Signing key Turkish guide & public key in `tauri.conf.json` (stop point until owner adds GitHub secrets) | blocked: awaiting owner minisign keypair & TAURI_SIGNING_PRIVATE_KEY secret (`docs/desktop-signing-and-install.md`) | #393, #394 |
| C3.3 | In-app signed updater (startup + daily check, queue/store flush before Windows install, MSI/`.deb` link fallback; measured Windows NSIS `24,791,652` bytes < `25,000,000` bytes) | merged | #394 |
| C3.4 | Honest first-install download page (SmartScreen + SHA-256 verification) & Windows signing options comparison | merged | #393 |
| C4.1 | Android debug APK build & proof (`Paket V` `feat/android-c4-1-c4-5-build-and-release`): `caelus_vault`/SQLite/CRDT on `arm64-v8a`, Z3 WebView check, MapLibre/3D twin FPS/memory/size, session persistence | in progress (`Paket V`: `feat/android-c4-1-c4-5-build-and-release`; awaiting physical Android phone verification of Z3/MapLibre FPS & memory) | Paket V |
| C4.2 | Android app (`gen/android` in `Paket V`), notch/keyboard/back/one-hand layout & desktop-only control omission (`Paket W` `feat/android-c4-2-c4-4-mobile-ui-and-ledgers`) | in progress (`Paket V` & `Paket W`: `feat/android-c4-2-c4-4-mobile-ui-and-ledgers`) | Paket V, Paket W |
| C4.3 | Android scheduled certificate notifications & real periodic alert delay measurement (`Paket W` `feat/android-c4-2-c4-4-mobile-ui-and-ledgers`) | in progress (`Paket W`: `feat/android-c4-2-c4-4-mobile-ui-and-ledgers`; awaiting physical Android phone Doze delay measurement) | Paket W |
| C4.4 | Android UDP-only station while open (USB serial receivers omitted and explicitly marked out of scope; `Paket V` & `Paket W` `feat/android-c4-2-c4-4-mobile-ui-and-ledgers`) | in progress (`Paket V` & `Paket W`: `feat/android-c4-2-c4-4-mobile-ui-and-ledgers`) | Paket V, Paket W |
| C4.5 | Android signed APK release, PR APK build job, owner signing guide (`docs/android-signing-and-install.md`), and January 2027 Google developer verification options (`Paket V` `feat/android-c4-1-c4-5-build-and-release`) | blocked: `Paket V` (`feat/android-c4-1-c4-5-build-and-release`) ready; awaiting owner Android release keystore secrets (`docs/android-signing-and-install.md`) | Paket V |

### Remaining owner-device & signing steps (Desktop & Android closeout)

- **Desktop (`C1.4`, `C2.2`, `C2.3`, `C2.4`, `C3.1`, `C3.3`, `C3.4` merged in `#393` & `#394`; measured Windows NSIS `24,791,652` bytes < `25,000,000` bytes):** Only `C3.2` remains blocked on the owner generating the minisign keypair and adding `TAURI_SIGNING_PRIVATE_KEY` (`docs/desktop-signing-and-install.md`).
- **Android (`Paket V` `feat/android-c4-1-c4-5-build-and-release` + `Paket W` `feat/android-c4-2-c4-4-mobile-ui-and-ledgers`):** Two remaining owner-device / signing steps before production release:
  1. Physical Android phone verification of Z3/MapLibre FPS, memory, and Android Doze periodic alert delay (`C4.1`, `C4.3`).
  2. Owner Android release keystore secrets configured per `docs/android-signing-and-install.md` (`C4.5`).

## C0 findings (22 December 2026, `main` `072d46a3`)

### Baseline facts verified

- **Desktop app (`apps/desktop/src-tauri`):** Tauri `2.13.1`, Rust `1.95.0`, isolated Cargo workspace (`[workspace]`). Single window (`main`) in `tauri.conf.json`. `capabilities/main.json` covers only `["main"]` and restricts HTTP to `https://app.caelusmaritime.dev/*`. Already implemented: encrypted local SQLite store (`local_store.rs`, `caelus-local.sqlite` sealed with `caelus_vault` ML-KEM-768 + X25519 device keystore), CRDT sync (`crdt_store.rs` + `caelus_pier_crdt`), offline CAELUS Core (`src/core/offlineCore.ts`), optional device model (`local_model.rs`, `apps/desktop/local-model/`, `local-model-runtime.json` currently has `"assets": {}`). App version comes from root `package.json` (`25.0.0`).
- **Measured CI installer sizes on `main` (`desktop.yml` run `50939891872`, 22 Dec 2026):**
  - Windows NSIS `CAELUS_25.0.0_x64-setup.exe`: **`23,241,150` bytes** (`1,758,850` bytes headroom below the `25,000,000` byte cap).
  - Windows MSI `CAELUS_25.0.0_x64_en-US.msi`: **`24,137,728` bytes** (reported only, uncapped).
  - Linux `.deb`: `24,173,946` bytes; Linux `.AppImage`: `102,476,280` bytes.
- **Bridge Night Mode:** `src/components/bridge/BridgeNightModeView.tsx` already accepts `isNativeDesktop`, `alwaysOnTop`, `onToggleAlwaysOnTop`, and `captainVoiceSlot`; `src/App.tsx:2706–2712` passes only `open`, `onClose`, `telemetry`, `onNavigateDomain`, and `captainVoiceSlot`. Night preferences live in `src/theme/bridgeNightMode.ts`.
- **Alerts & ship bell (`A1`):** Zero native or browser `Notification` API calls exist anywhere in `src/` or `apps/desktop/`. `src/App.tsx:1100–1108` feeds `shockScenario === 'meltem_surge' ? 2.2 : liveWeather.waveHeightMeters` into `scanProactiveWatchlistAlerts`, and `src/App.tsx:1433–1446` calls `playCriticalShipBell` (`src/domain/oceanIntro/shipBellAudio.ts`) on critical/high/halt watchlist alerts — confirming **A1** (simulated scenarios can currently trigger the ship bell and must never trigger native notifications).
- **Certificate storage path (for C2.4):** User-entered ship certificate dates are stored in `src/data/browserCertificateStore.ts` under `localStorage['caelus.ship-certificates.v1']` using `src/domain/portEntry/certificateTracker.ts`.
- **Releases & `releases/latest` callers:** The repository currently has three data releases (`sea-layers-latest`, `sea-twin-latest`, `weather-tiles-latest`). The **only** caller of `releases/latest` in the entire repository is `crates/caelus_station/src/lib.rs:380`.

### Reproduced defects (`S1`–`S7` and `A2`)

All reproductions were executed against unmodified `origin/main` (`072d46a3`) using the compiled `caelus-station.exe` binary, real Worker handlers, and in-memory SQLite D1 (`tests/helpers/d1Sqlite.ts`), with 0 Workers AI neurons spent:

- **S1 (restarted station refused):** Run 1 of `caelus-station run --flush-ms 150 --once-batches 1` (without `--start-seq`, matching `deploy/station/caelus-station.service`) succeeded (`200 OK`, `seq: 1`). Run 2 without `--start-seq` restarted at `seq: 1`; `functions/api/v1/network/ingest.ts` rejected it with HTTP `409` `{"ok":false,"error":"REPLAY_DETECTED","reason":"NON_MONOTONIC_SEQ","last_seq":1}` and `caelus-station` exited `1`.
- **S2 (batches lost / process exits):**
  - *Timer flush:* Local HTTP server returned `503` on flush #1 (sentence A, MMSI `271077101`) and `200` on flush #2 (sentence B, MMSI `237991202`). Because `pending.drain(..take)` runs before HTTP send, flush #2 delivered only sentence B (`sentences.length === 1`); sentence A was permanently lost.
  - *Full batch:* With `--batch-max 2`, a single `503` on a full batch propagated `Err` from `post_ingest_gzip(...).await?` and terminated `caelus-station` immediately with exit code `1`.
- **S3 (rate limit at default `--flush-ms 5000`):** Anonymous station (`company_id = null`, limit `12` batches/min) sent 12 signed batches 5 s apart in one minute (all `200 OK`); a 13th batch in the same minute returned HTTP `429` `{"ok":false,"error":"STATION_RATE_LIMITED"}` with `Retry-After: 60`.
- **S4 (CLI registration gets no Pro):** `caelus-station register` sends no session cookie; `register.ts` returned `linked_company: false` (`company_id = null`). Even with `pro_unlocked = 1`, `GET /api/v1/network/my-stations` for the signed-in company user returned `signed_in: true`, `stations: []`, `company_pro_unlocked: false`.
- **S5 (plain-text key file):** `caelus-station keygen` wrote plain-text JSON containing a 64-hex unencrypted `"seed_hex"`, and `crates/caelus_station/src/lib.rs:318–323` applies `0o600` permissions only under `#[cfg(unix)]` (no Windows ACL hardening).
- **S6 (`check-update` hits `releases/latest`):** `gh api repos/borabirhekimoglu8-ops/CAELUS/releases/latest` returned `tag_name: "sea-layers-latest"` (a data release), which `check_github_release` compares against `"0.4.0"` and reports `update_available: true`. Additionally, unauthenticated `caelus-station check-update` hit GitHub REST API's 60 req/hr IP limit (`403 API rate limit exceeded`), confirming why fixed release-download URLs are needed instead of `api.github.com/.../releases/latest`.
- **S7 (`caelus_station` pulls Ada SPARK & Z3):** `cargo tree -p caelus_station` confirmed `caelus_station -> caelus_vault (default features) -> caelus_spark_gate` and `caelus_core -> z3 -> z3-sys`. Running `cargo check -p caelus_spark_gate` without GNAT panicked with exit `101` (`FAIL-CLOSED: Native GNAT Ada SPARK compiler not found`), blocking GNAT-free Windows runners and Android cross-builds.
- **A2 (cross-company alert leak):** With Company A (`IMO 9811000`) and Company B (`IMO 9700001`) in D1 and a gale `marine_weather` fact (`wave_height_m: 4.8`, `wind_kn: 38`) at `port:GRPIR`, `watchAgent.run(...)` emitted a `watch_alert` (`severity: "high"`) containing `affected_company_ships: ["9811000", "9700001"]`. Calling `GET /api/v1/core/morning-brief` both as Company B (`caelus_sid` cookie) and unauthenticated returned Company A's ship IMO `"9811000"` in `watch_alerts[0].payload.affected_company_ships`.

### Open pull requests check (22 December 2026)

8 open PRs checked (`#218`, `#223`, `#224`, `#227`, `#228`, `#229`, `#230`, `#231`):
- **Touching exclusively owned files:** none (`0`).
- **Touching shared / reference files:**
  - `PR #227` (`claude/project-thread-cy8q8h-stage`): `src/main.tsx`, `src/domain/flags/featureFlags.ts`, `docs/feature-flags.md`
  - `PR #231` (`claude/project-thread-xbupeb`): `deploy/cloudflare/worker-app.ts`
  - `PR #229` (`claude/sea-twin-state-artifact`): `docs/free-plan-limits.md`

### Cross-prompt handoff note (Prompt 31 — World screen)

In `C1.3`, locally decoded AIS vessels heard by the user's station will be published through a single small typed helper in `src/network/` so Prompt 31's World screen can render them on the map without Native App PRs editing `src/world/` or `src/map/`.

### Candidate dependencies audited for owner approval

Audited with `cargo-deny 0.20.2` against `deny.toml` on a scratch workspace mirroring `apps/desktop/src-tauri/Cargo.toml` + `Cargo.lock` (0 new npm packages; tray icon uses `tauri`'s built-in `tray-icon` feature, and `reqwest`, `tokio`, `flate2`, `windows-sys`, `url`, `time`, `semver`, `base64`, `dirs`, `tray-icon`, and `muda` are already in `apps/desktop/src-tauri/Cargo.lock`):

| Package (Rust crate) | Version | Licence | Est. `setup.exe` delta* | Needed for |
|---|---:|---|---:|---|
| `tauri-plugin-notification` | `2.8.1` | `Apache-2.0 OR MIT` | `+60–110 KB` | C2, C4: native alerts while closed & scheduled offline certificate reminders |
| `tauri-plugin-autostart` | `2.7.0` | `Apache-2.0 OR MIT` | `+20–45 KB` | C1, C2: optional start-on-login (off by default) |
| `tauri-plugin-single-instance` | `2.5.5` | `Apache-2.0 OR MIT` | `+20–45 KB` | C1, C2: single running app instance |
| `tauri-plugin-updater` | `2.14.1` | `Apache-2.0 OR MIT` | `+90–160 KB` | C3: minisign/Ed25519 signed updates |
| `serialport` | `4.10.1` | `MPL-2.0` (file-level copyleft; allowed in `deny.toml`) | `+35–75 KB` | C1: direct USB AIS serial receivers (disabled on Android) |

\*Exact Windows `setup.exe` byte deltas were **not measured** with `tauri build` in C0 (no product or `Cargo.toml` edits in C0); estimates reflect `Cargo.lock` overlap with `opt-level = "s"`, `lto = true`, `strip = true`, and NSIS LZMA compression. Total estimated delta (`~225–435 KB`) keeps `setup.exe` around `~23.5–23.7 MB` vs. the `25,000,000` byte CI limit, and exact bytes will be measured in `desktop-windows` CI on C1–C3.

**`cargo-deny` finding requiring owner sign-off on root `deny.toml`:** All 5 crates passed `licenses ok`, `bans ok`, `sources ok` with **0 security vulnerabilities** and **0 GPL/LGPL/AGPL** obligations (`serialport`'s transitive `unescaper` is dual-licensed `MIT OR GPL-3.0-only`, selecting `MIT`). On Linux, `tauri-plugin-single-instance 2.5.5` and `tauri-plugin-notification 2.8.1` still depend on `zbus 5.19.0`, whose helper sub-crates (`zvariant 5.15.1`, `zbus_names 4.3.5`, `zvariant_derive 5.15.1`) were recently merged into `zbus 6.0.0` and carry three non-vulnerability `unmaintained` notices (`RUSTSEC-2026-0370`, `RUSTSEC-2026-0371`, `RUSTSEC-2026-0372`). Adding those three entries to the existing `# Unmaintained (not vulnerability) notices` block in root `deny.toml` (outside our file boundary; owner approval requested in C0) yields `advisories ok, bans ok, licenses ok, sources ok`.
