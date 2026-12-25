# One World: progress ledger

Programme: open CAELUS on one living world (planet → region → ship → future → evidence). One item = one branch = one PR; the owner reviews and merges every PR once every check is green (updated 23 Dec 2026; see [handoff-carbon.md](handoff-carbon.md)). Read this file first in every session.

Status: `todo`, `in progress`, `PR #n`, `merged`, `blocked: reason`.

## Items

| Item | What | Status |
|---|---|---|
| 0 | Facts, open PRs, red checks, function inventory, this ledger | merged (PR 217) |
| 1.1 | Spike in MapLibre v5 (not merged) | done: 59 fps average, slowest 5% 59 fps on the owner's Intel UHD 620 |
| 1.2 | Extract map creation and lifetime into `src/world/` | merged (PR 220) |
| 1.3 | Camera stops, URL, Back button | merged (PR 221) |
| 1.4 | `WorldTime` and the time lever | merged (PR 222) |
| 1.5 | Layer interface and quality ladder | merged (PR 226) |
| 1.6 | Planet-to-ship flight in the app behind `world_stage` (Phase 1 acceptance) | merged (PR 227; land fix PR 234) |
| 2.1 | Sea light from the model wave grid | merged (PR 235) |
| 2.2 | Wind streamlines from the model wind grid | merged (PR 237) |
| 2.3 | Real day, dusk and night | merged (PR 238) |
| 2.4 | Ships from the world contract, wakes, cell states, ship list | merged (PR 239) |
| 2.5 | The 24 chokepoints | merged (PR 242) |
| 2.6 | Active tropical cyclones | merged (PR 244) |
| 2.7 | Every port, searchable | merged (PR 246) |
| 2.8 | The opening sentence | merged (PR 248) |
| 2.x | Waves, wind and storms reach the world stage with `sea_layers` off | merged (PR 250) |
| 2.y | The sea light is one smooth image, not a circle per cell | merged (PR 254) |
| 2.z | The land as a satellite sees it, under the sea light and the ships | merged (PR 280, route PR 286) |
| 2.w | A port as it was measured, solid and at its own size, first Tauranga (owner, 22 Dec) | merged (PR 293) |
| 3.1 | Region: ships by state, counts with their time | merged (PR 253) |
| 3.4 | An unknown hull type is never drawn as ropax | merged (PR 251) |
| 3.2 | Ship: the hull fills the view; facts with trust dots; certificates and ship functions beside it | merged (PR 256) |
| 3.3 | Time lever for one ship: recorded past, measured future | merged (PR 257) |
| 4.1 | Port stop: ships around the port, harbour drawing where published | merged (PR 263) |
| 4.2 | Port sheet: requirements, agents, agency request, waiting ships, weather window | merged (PR 264) |
| 4.3 | Rotterdam, Singapore, Houston first, then any port | merged (PR 264) |
| 5.6 (part) | `world_stage` on for everyone at `#/world` (owner, 22 Dec) | merged (PR 266) |
| 5.1 | Slim menu (Filo, Sefer, Şirket), one emblem, one search, Ctrl+K | merged (PR 292) |
| 5.2 | First visit: "Hangi gemi senin?" by name, IMO or MMSI; unknown said plainly, manual path | merged (PR 301) |
| 5.3 | Phones: 44 px targets on a narrow screen | merged (PR 303) |
| 5.4–5.5 | Day and night, parity check, then the world as first screen | merged & live (PR 378 K6 parity & day/night audit; PR 382 Paket L `9263ddc5`: default `/` → `#/world` landing live on `caelusmaritime.dev` & `app.caelusmaritime.dev`, `#/home` direct app route, KV `world_stage: false` kill-switch) |
| 6.1, 6.2, 6.4 (core) | Port-call Notary: timeline model, two-sided laytime, record, seal and seal check in `src/domain/notary/`; no screen | merged (PR 270) |
| 6.4 (server) | `/api/v1/notary/*`: published keys, company-scoped seals; the signing key is created by the production build (`scripts/notary-ensure-key.mjs`) | merged (PR 274, PR 275, PR 276) |
| 6.3, 6.5, 6.6 | Port-call Notary: split view, verification page, PDF and JSON export | merged (PR 374; menu/Ctrl+K PR 380 Paket J; 14-locale parity PR 381 Paket K) |
| 7.1–7.6 (core) | Wait Killer: gate, speeds, contract check, Z3 rules, ledger in `src/domain/waitKiller/`; no screen | merged (PR 271) |
| 7.1–7.6 (screens) | Wait Killer on the world, ledger storage and company access | merged (PR 374; menu/Ctrl+K PR 380 Paket J; 14-locale parity PR 381 Paket K) |
| Design (living sea, owner 22 Dec) | Wave light to 15 m (PR 282); words without boxes and the phone layout (PR 287); day, dusk, night and bridge light (PR 288); horizon sea engine & CAELUS sea (PR 308, PR 311); unified Horizon frame default-on, legacy frame retired & N4 Part 2 14-locale Horizon rollout (PR 375); legacy fallback ship honesty cleanup (PR 379); K7 nav & 14-locale parity (PR 380, PR 381); Paket P honest `v7_edge` kernel lock & 10-port/Melbourne audit | merged |
| 8.1–8.4 | The screen that draws itself | merged (PR 376; menu/Ctrl+K PR 380 Paket J; 14-locale parity PR 381 Paket K) |
| 9.1–9.3 | Two sides, one room | merged (PR 376; menu/Ctrl+K PR 380 Paket J; 14-locale parity PR 381 Paket K) |
| 10 | Second eye from space | merged & live (PR 378, PR 380, PR 381, PR 382 Paket L `9263ddc5` — `sentinel1_ghost_lights: true` live on `caelusmaritime.dev` & `app.caelusmaritime.dev` after visual review of `#50408379305`/`s1-cfar-hand-check`; `"denizde parlak cisim"` / `"bright object at sea"`, exact UTC timestamp, coastal 10 m land-mask note & `null` false-alarm % until formal 50-sample tally; KV kill-switch intact) |
| K8 | Civilian AIS GNSS position-anomaly navigation safety warning | merged & live (PR 377, PR 382 Paket L `9263ddc5` — owner-approved `docs/roadmap/k8-gnss-civilian-design.md`, deterministic `S1/S2/S3` engine, keyless hourly pack & `/api/v1/world/gnss-safety`, `gnss_safety_warning: true` live on `caelusmaritime.dev` & `app.caelusmaritime.dev` following hourly probe `#51779372927`: 528 paired vessels, 0 false alarms, SHA-256 `d4126fae00f75552`; KV kill-switch intact) |
| – | Ships drawn from their own data only: photo model, AIS outline, or a mark (`src/naval/realShip`) | merged (PR 273) |

Phases 1 and 2 must be merged before Phase 3. Phases 6 to 10 are independent once Phase 5 is done.

## Phase 0 findings (21 December 2026, `main` 89b3b99, checked about 21:25 UTC)

### Facts checked

Still true: `MaritimeMapScene.tsx` is 3,908 lines; the map is created there and switches globe/mercator; `App.tsx` is 2,922 lines; `sea_layers` is off and `/api/v1/sea-layers/*` answers 404 `FEATURE_OFF`; port twins exist for NLRTM, SGSIN and USHOU; an unknown hull type still falls back to ropax (`src/contracts/ipcArrowContract.ts:502`).

Changed or added:
- `main` moved from 4466a18 to 89b3b99. PRs 200, 205, 207, 211, 213, 214 and 215 are merged.
- The Aegean and Marmara endpoint returned 386 ships.
- `/api/v1/traffic/chokepoints` answers with 24 chokepoints but `rate_limited: true` and no daily values: every thickness would be "bilinmiyor" today (prompt 32).
- `/api/v1/navwarnings` answers `ok: false` (prompt 32).
- `weather_selfhost` is on in code and live, but `wx.caelusmaritime.dev` does not resolve from GitHub Actions. It is missing from `docs/feature-flags.md`.
- The Ctrl+K quick action `open_trsef_grsmi` opens one fixed Turkey–Greece route. Phase 5 must keep it reachable without making it the default (red line 5).

### Open pull requests that touch `App.tsx`, `MaritimeMapScene.tsx`, `src/map/` or `src/three/`

None. The only other open PR (216) is docs only. Nothing has to be merged before Phase 1.

### Red checks on `main`

| Check | Cause | Whose |
|---|---|---|
| External source contracts (daily, failed 20 and 21 Dec) | `wx.caelusmaritime.dev` does not resolve (`ENOTFOUND`); Overpass gave no answer in 45 s on 21 Dec | Owner: is the self-hosted weather machine going to be set up? Overpass is an outside service |
| CAELUS Core answer check (25/26, 21 Dec) | "Pire limanına giriş için hangi belgeler gerekir?" took 32.7 s (limit 25 s) | Çekirdek, outside prompts 31 and 32. Not re-run: it spends the shared daily model quota |
| Main CI on 3814d92 | One Playwright test timed out: `tests/e2e/cpa-risk.spec.ts:133` (50 passed, 1 failed). The CI run on the commit before it passed | Looks intermittent; to be confirmed by the runs on later commits |

No threshold or test was changed.

## Decisions (owner)

- The self-hosted weather server will not be set up. The daily source check counts it as not set up (PR 219, merged).

## Function inventory

[world-function-inventory.md](world-function-inventory.md) and [world-testid-inventory.md](world-testid-inventory.md). This is the Phase 5 "nothing was deleted" list.
