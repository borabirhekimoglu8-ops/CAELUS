# Task 11 PR 5 (`ocean_intro`) — Deep-Ocean Intro, Living Logo, Approved Covers, Ocean Studio & Map Life

This document records the before -> after function parity table, sacred emblem integrity hashes, Çekirdek event bridge notes, and Intel UHD 620 / reduced-motion degradation matrix for **Task 11 PR 5** (`11-arayuz-devrimi.md` §3 PR 5, §5–6, feature flag `ocean_intro`, rollback via `?flags=ocean_intro=0` or `localStorage['caelus_flag_ocean_intro']='0'`).

## 1. Zero-Deletion Before -> After Function Parity Matrix

| Legacy Surface / Capability | Route / Test ID | New Behavior (`ocean_intro=true`) | Rollback (`ocean_intro=0`) | Max Clicks |
|---|---|---|---|---|
| App first open (`/` / `/#/passage`) | `ocean-intro-overlay` · `ocean-intro-skip-btn` | 2.05 s full-screen deep-ocean scene (light shafts, surface ripples, marine snow, turquoise bioluminescence, breathing dark centre, vignette, untouched sacred `/brand/caelus-logo.svg` with soft glow), then shrinks into `rail-sacred-logo` and dissolves into the map. Once per session (`sessionStorage`), immediately skippable, static under `prefers-reduced-motion`, 0 `<canvas>` added. | Disabled; opens straight to Home | 0–1 |
| Sacred menu & topbar emblem | `rail-sacred-logo-halo` · `header-sacred-logo-halo` · `rail-sacred-logo` | Byte-identical `/brand/caelus-logo.svg` wrapped in an external halo listening to `core:thinking` (rising sapphire-gold glow), `core:answering` (calm pulse), and `core:idle`. **Note on Prompt 19:** Prompt 19 has not merged yet, so `core:thinking`, `core:answering`, and `core:idle` CustomEvents are emitted directly at the Çekirdek client boundary (`src/voice/dualBrainAssistant.ts`, `src/components/home/BugunRoleHome.tsx`, `src/App.tsx`) ready for seamless Prompt 19 adoption. | Slow calm breathing halo only (`idle`) | 1 (returns to Bugün) |
| Straits & Sea Watch (`/worldmonitor`) | `living-cover-bosphorus` · `straits-view` | Approved Bosphorus night cover (`/brand/kapak-bogaz.jpg`, untouched photo, twinkling city lights, 3 travelling bridge pulses + water reflections, horizon mist, slow push-in, breathing vignette, sharp `0px` frame, 0 DOM `<canvas>`) sits cleanly above all existing `straits-chip-*`, `straits-map-frame`, trend, weather, and vessel table controls. | Legacy Straits header unchanged | 1 |
| Fleet Studio (`/fleet`) & 3D Room | `living-cover-fleet-studio` · `studio-ocean-backdrop` · `fleet-studio-3d-room` | Approved Fleet Studio cover (`/brand/kapak-fleet-studio.jpg`, untouched photo, flowing water lines, sun glints, slow gold light sweep, push-in, vignette, `0px` frame, 0 DOM `<canvas>`) + deep-ocean 3D studio backdrop (`createOceanStudioBackdropTexture` + subtle SVG depth overlay) + ships rise smoothly out of ocean depth in sync with the cinematic camera entry (`hullRiseTweenRef`, skipped under `prefers-reduced-motion`). All 4 stage cards, cutaway anatomy, OpenUSD `.usda`/`.usdz`, and Canonical Ship Page remain 100% intact. | Legacy void stage & Fleet Studio layout | 1 |
| Async workspace & drawer loading | `ocean-skeleton-before-1s` · `ocean-delayed-loader` | Crisp `SkeletonCard` placeholders for fast loads (`<= 1000 ms`), promoting to the compact deep-ocean loading scene ONLY when a load persists beyond 1 s (`> 1000 ms`). | Immediate skeleton/loading panel | 0 (auto) |
| MapLibre v5 Passage Stage | `map-ocean-life-hud` · `map-wind-flow-svg` · `map-sky-sea-atmosphere` | Glowing fading 24 h ship trails from real AIS fixes (`0` invented ships when offline), 1 status ring per ship icon (`green` / `amber` / `red`, colour-blind Okabe-Ito aware), real sky/sea atmosphere by ship local solar time, storm clouds/rain ONLY when real wind `>= 22 kn` or wave `>= 2.0 m`, Open-Meteo wind streamlines, wave-height sway readout, flowing turquoise route pulse, and smooth `TelemetryNumber` transitions. All MapLibre v5 controls (`globe`/`mercator`, TSS, presets, AIS inspector) preserved identically. | Legacy MapLibre v5 stage | 1 |
| 3D Port Approach Scene | `map-port-approach-btn` · `port-approach-doc-countdown` | Tilts MapLibre v5 camera to 3D (`pitch: 58`, `zoom: 13.4`) near destination port (auto-triggers at `>= 85%` progress or on button click); renders Berth, Pilot Station, and Anchorage markers + side Pre-Arrival Document Countdown card backed by `/api/v1/port-entry/requirements` and `TrustDot`. | Button hidden (`ocean_intro=0`) | 1 |
| Settings -> Critical Alert Ship Bell | `settings-ship-bell-toggle` | Pure Web Audio API short bronze ship-bell sound (`0.62 s`), strictly for critical/high/halt alerts only (deduped per alert ID), persisted in `localStorage['caelus_a11y_ship_bell_v1']` (opt-in toggle inside Settings tray; 64 px top bar width untouched). | Settings tray unchanged | 2 (`Settings` -> `Alert Bell`) |

## 2. Sacred Emblem & Approved Owner Assets (`public/brand/brand_manifest.json`)

- `public/brand/caelus-logo.svg` — **UNTOUCHED & BYTE-IDENTICAL** (`SHA-256: fa306955bd197c650ff1a8714579b8866f62b961c21b9998db68f629b378c416`)
- `public/brand/logo-okyanus-sahnesi.html` — owner-approved ocean scene reference (SHA-256 sealed in `brand_manifest.json`)
- `public/brand/kapaklar.html` — owner-approved living covers reference (SHA-256 sealed in `brand_manifest.json`)
- `public/brand/kapak-bogaz.jpg` — untouched Bosphorus night photograph (SHA-256 sealed in `brand_manifest.json`)
- `public/brand/kapak-fleet-studio.jpg` — untouched Fleet Studio ferry/tugboat photograph (SHA-256 sealed in `brand_manifest.json`)

## 3. Adaptive Performance Tiers (Intel UHD 620 & Reduced Motion)

| Tier | Trigger | Marine Snow & Biolum | Water Lines | Cover Twinkles | Bridge Reflections | rAF Loop |
|---|---|---|---|---|---|---|
| `full` | Discrete GPU, standard motion | 72 | 22 | 90 | 14 | 60 fps |
| `balanced` | Integrated GPU (Intel UHD 620 / Iris Xe) or rolling frame avg `> 28 ms` | 32 | 11 | 42 | 8 | 30 fps throttled |
| `static` | `prefers-reduced-motion: reduce` or persistent frame drop | 24 (frozen) | 8 (frozen) | 0 | 0 | Disabled (`0` rAF) |
