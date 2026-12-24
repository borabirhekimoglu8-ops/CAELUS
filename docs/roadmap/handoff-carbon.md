# Gemini Carbon: handoff & progress ledger (Prompt 34)

Programme: finish the Ufuk horizon sea (`K1`), porthole emblem (`K2`), Kâhin on the sea (`K3`), world-to-sea descent (`K4`), the 32 work screens (`K5`), world parity (`K6`), the remaining One World phases 6–10 (`K7`), and the civilian GNSS interference warning (`K8`).

Rules:
- Read `CLAUDE.md`, `AGENTS.md`, `.agents/rules/*`, `docs/roadmap/world-progress.md`, and **this file** first in every session.
- One item = one branch from latest `origin/main` = one small PR. Do not start the next item until **every** check on the current PR is green and the owner has merged any PR it depends on.
- **The owner merges every PR** and is the only one who adds `visual-change-approved` after comparing `360×640`, `390×844`, and `1440×900` screenshots side by side with `c:/Users/Lenovo/Desktop/tasarim-paketi/goruntuler/`.
- Design reference package lives permanently outside the repository at `c:/Users/Lenovo/Desktop/tasarim-paketi/` (`TASARIM-NOTU.md`, `YAPIM-PLANI.md`, `site/`, `goruntuler/`). Always read it by that absolute path (inside `.worktrees/*`, `../tasarim-paketi` resolves to the wrong directory) and never commit it.
- Stay inside Carbon's file boundary: `src/sea/**`, `src/world/**`, `src/map/**`, `src/three/**`, `src/components/**`, `src/views/**`, `src/ui/**`, `src/App.tsx`, `src/domain/notary/**`, `src/domain/waitKiller/**`, `functions/api/v1/notary/**`, plus `docs/roadmap/handoff-carbon.md` and `docs/roadmap/world-progress.md` (and `tr`/`en`/`el`/`fr` locale strings for Carbon's own UI changes, refreshing `MANIFEST.sha256` whenever a manifest-tracked file changes). Do not touch Neon's worktree, branch, `docs/roadmap/handoff-neon.md`, `src/i18n/extra/**`, `src/views/PortEntry/kahin/lang/{es,de,ar,ru,zh,uk,pl,nb,it,hr}.ts`, port data builders, `functions/api/v1/sea-state*`, or rule sources.

Status values: `todo`, `in progress`, `PR #n`, `merged (PR #n)`, `blocked: reason`.

---

## 0. Current owner of this file

Since 24 Dec 2026 (owner: "gemini limit i tükendi kalan işleri devral devam et") Claude does Carbon's half; Neon's half is with Claude's global thread. When Claude's own limit runs out the work goes to the owner's Duet, so this ledger is updated with every step.

| Now | Branch | State |
|---|---|---|
| Arabic home sea: position, source and date set apart (file 39, PR 2) | `claude/project-thread-nrsuev` | merged (PR #335) |
| `K1b` step 1, audit: `docs/roadmap/old-design-audit.md` | `claude/horizon-frame` | merged (PR #339) |
| `K1b` step 2, frame: top bar, four places, menu, search, settings sheet (`src/components/frame/`, `src/domain/navigation/workScreens.ts`) | `claude/horizon-frame` | merged (PR #339), on by default since the owner's yes of 24 Dec 2026 |
| `K1b` step 3 a–b, shipyard engine and its proof (`src/naval/shipyard/`) | `claude/shipyard` | merged (PR #341) |
| `K1b` step 3 c and f, the ship on the sea (`src/sea/ship/`) and its GLB file | `claude/ship-on-sea` | PR #342, checks green, waits for the owner's word to merge |
| `K1b` step 3 d, Fleet Studio screen and the line on the photo (`src/screens/fleet/`) | `claude/fleet-horizon` | merged (PR #346, #352), on by default |
| `K5`, made-up route on the globe removed | `claude/no-invented-route` | merged (PR #340) |
| `K5`, a wave or wind nobody measured no longer shows as zero in a watch alert | `claude/unknown-watch-weather` | in review |
| Port page contrast test waits for the colours to settle | `claude/port-light-settled` | PR #344 |

The owner chose on 24 Dec 2026 to open the new look to everyone (`claude/horizon-on`). The old bar, rail and tab bar stay one flag away (`horizon_frame`), with their own e2e tests in the old frame (`tests/e2e/oldFrame.ts`); a later PR removes them and moves those tests over. No branch with Carbon's unpushed work was found among the open PRs on 24 Dec 2026.

After that: `K1b` step 3 (Fleet Studio and the shipyard), then step 4 (ten leftover screens).

Next, in order: `K1b`, `K5`, `K6`, `K7`, `K8` (design note and the owner's yes first).

---

## 1. Queue (`K0`–`K8`)

| Item | Scope | Status | Notes |
|---|---|---|---|
| `K0` | Ground: fetch, read ledgers, list open PRs, run typecheck/lint/tests, write this ledger (no product code) | merged (PR #319) | Merged at `284ae966` |
| `K1` | Finish "the sea on screen is a real place" from `origin/claude/project-thread-nrsuev` (`f5c301be`) | merged (PR #321) | Merged at `2eb1324b` (1440/390/360 daylight contrast `>= 6.31`, `>= 14 px` typography, `0..360°` longitude & `0 m` enclosed-water guards, 14-locale support) |
| `K1b` | Leftovers of the old design (Prompt 36 addendum: `(1)` `docs/roadmap/old-design-audit.md`, `(2)` unified frame, `(3)` Fleet Studio & CAELUS Shipyard, `(4)` 10 leftover screens) | in progress: (1) and (2) merged, (3) screen merged (#342, #346), (4) see the next row. Left in (3): more photos (other side, bow, stern, sister ship), certificates, logbook and photo sections, İDO EGE's unsourced size, three more test ships, comparison with the old engine | Added by Prompt 36 (packages 4–6 unpacked at `c:/Users/Lenovo/Desktop/tasarim-paketi/`); owner directed `K3` immediately after merging `#323` |
| `K1b` (4) | The ten leftover screens as pages of the horizon design, at `#/work/<id>`, behind `horizon_frame` | in progress: `yazisma` (letters), `seyir` (deck log), `gunsonu` (end of day) and `kasa` (vault) merged (#347, #350, #351, #352), on by default since 24 Dec 2026; a new page is shown to the owner before it merges; `gosterge` (gauges) and `piyasa` (gazette, without the design's new freight calculator) in review, shown only with `horizon_next` until the owner has seen them; `gorunum` (settings) the same, on `claude/horizon-settings`; the old strip's "Z3 Gate: Ready" and its 18 MiB / 60 fps before anything is drawn were not measured, so the page leads to the verification screen and says unknown instead; `pazar` (port-call market) the same, on `claude/horizon-market`: the state and calls of the old hub moved to `usePortCallMarket.ts`, both screens use it; a stay left empty is no longer sent as 2 days, a port's figures are cleared when another port is typed, and a list that could not be read is not called empty; `sirketim` (company and team) the same, on `claude/horizon-company`: state and calls moved to `useCompanyWorkspace.ts`; a new company needs only its name, removing someone asks twice, words in four languages instead of two; `baslat` (starting a voyage) the same, on `claude/horizon-voyage-start`: ship, cargo and agent are kept with the voyage as a note (the old form dropped them), a draft stays on the device; so all ten are written, five of them approved | `src/screens/horizon/HorizonPage.tsx` is the page every redrawn screen stands on, `src/domain/navigation/workPage.ts` the list of redrawn ones. E-mail forwarding is the last tab of the market page; SOF stays in the agency screen until K5.08. The design's "Liman hafızası" is a new function and is not built. CI keeps pictures at 360, 390 and 1440 in the artifact `horizon-visual-proof-*` |
| `K5` (deck log) | The deck log signs only what is known | merged (#348) | Found while redrawing `seyir`: every signed row carried wind and waves from a sine formula (`computeDeterministicWeatherFallback`), the departure port or a fixed point as the ship's position, a key written in the code, and was gone after a reload. The same formula still feeds `liveWeather` in `src/App.tsx` (route wind, watchlist, assistant): to be replaced or shown as unknown, screen by screen in `K5` |
| `K5` (end of day) | The day against its plan is worked out only from figures the user types | merged (#351) | The old tab opens with a sample day (passengers, fuel, causes, tomorrow's actions) that reads as measured. The page `autonomous_wave2` fills nothing in and names no cause (`src/domain/dayEnd/variance.ts`). The sample stays in the old drawer until the flag's default changes. The free-route finder is still the old drawer |
| `K5` (vault) | The vault says what is true of its records | merged (#352) | The records lie in IndexedDB as plain text, and the sealing key and its ledger live in memory only, so a reload starts an empty chain (`src/corporate/gbrainPgliteStore.ts`). The page says so instead of the design's "Belge şifrelenmeden cihazınızdan çıkmaz". To do: encrypt the store and keep the ledger; reminders before an end date (design: 90, 60, 30 days) are a new function and not built |
| `K1c` | Fix 20-round-trip memory test slowdown in `tests/e2e/world-stage.spec.ts` (Prompt 36 addendum) | merged (PR #333) | Branch `fix/carbon-k1c-roundtrip-memory` (`PR #333`): defer invisible >z9 wave-raster PNG synthesis & cache 4 looks in `waves.ts`, return clear bitmap for unavailable tiles in `ground.ts`, memoize applied layer paint in `light.ts`; 5/5 consecutive green E2E runs verified |
| `K2` | Porthole emblem in top bar and opening (`CaelusBrandMark.tsx`, `OceanIntroOverlay.tsx`, `src/sea/`) | merged (PR #323) | Merged at `de15e3bf` (runtime crescent/gradient/tick extraction from byte-identical `public/brand/caelus-logo.svg`, brass porthole in top bar & horizon-rising opening, original flat SVG in print/reports, ECDIS day/dusk/night variants intact, 23 Dec 2026 dated exception recorded under `AGENTS.md` rule 7) |
| `K3` | Kâhin on the sea ("Planımı ne bozar?") from CAELUS and route screen | merged (PR #326, PR #331) | Merged at `00cc4466` (`PR #326`) + follow-up `4ebe1b3d` (`PR #331`: honest `null` arrival wave when ETA/speed is unknown, `callerWaveM` fallback removed); rules & bounds strictly in `public/rattle/kahin.elf` / `src/rattle/kahin.ts`, 14-locale `words.ts`, `KahinCard.tsx` preserved on port page, device voice only |
| `K4` | The descent: world screen sea tap lowers & tilts MapLibre camera into `src/sea` horizon at matching horizon height; rising reverses | merged (PR #330) | Merged at `6eb7024d` (`PR #330`): extends `src/world/ui/HeightScale.tsx` to `14 m` (no new control); live `waveHeightAt` & `windAt`; exact MapLibre-to-`HorizonSea` horizon match via `mapHorizonShare`; direct switch under `prefers-reduced-motion` |
| `K5` | Redesign the 32 work screens (1 screen, or 2–3 tightly linked screens, per PR) + remove invented Çeşme–Chios route in `src/App.tsx:2016–2025` | todo | Keep live sources, `0` deleted functions/`data-testid`s, before → after function parity table & `360`/`390`/`1440` side-by-side screenshots in every PR |
| `K5` (class, crew) | `class_fleet` and `crew_stcw` as pages, behind `horizon_next` | in review (`claude/horizon-modules`) | A module page (`src/screens/horizon/ModulePage.tsx`, `module.css`) shows the screens of an old drawer with every function kept; the open screen says its answer in the sky through `useFinding`. Screens that need no route use `useBaseCaelus` and open without one. The crew page is its own: the week is drawn by hand, past midnight too. Found: adding a post wrote made-up expiry dates one year ahead and 0 days at sea; now nothing is filled in, and the list stays on the device. A class fee showed 0 € without a ship |
| `K5` (emergency, port, suppliers) | `emergency_cards`, `operations_ports`, `port_dossier` and `suppliers_legal` as module pages, behind `horizon_next` | in review (`claude/horizon-modules-2`) | Nine of the ten screens open without a route; the diversion screen (`needsRoute`) asks for the ports first, because without them it worked from two ports out of the register. Found: the legal desk gave a ship the verdict "Temiz (CLEAR)" when no sanctions list was loaded or the pasted one could not be read; it now says it was not screened. The laytime desk still opens on an example, and the sky says so |
| `K5` (season, cash, investment, network) | `season_calendar`, `finance_cash`, `fleet_investment` and `network_strategy` as module pages, behind `horizon_next` | in review (`claude/horizon-modules-3`) | Their drawings are redrawn at the real width (`src/screens/horizon/Picture.tsx`), so words stay 15 px on a phone. Found: no register and no screen could give a ship its fuel, so every voyage cost in the live app was worked out with 0 € of fuel; the page now asks for speed, seats and fuel (`src/domain/fleet/ownShipFigures.ts`, kept on the device) and shows nothing before. The voyage autopsy opened with invented actuals (94 % of the passengers, 420 € of delay); it now follows the plan until someone writes. The six-channel income counted at least 180 seats for a smaller ship. The old drawers still show these screens without fuel. Still assumed and said so on the page: EUR/TRY 38 and EUR/USD 1.08 (a daily central bank rate would be better), prices of a new ship and hire, 420 000 € of yearly crew and insurance |
| `K5` (sales, scenarios, rivals) | `commercial_class`, `route_safety` and `agents_competitors` as module pages, behind `horizon_next` | in review (`claude/horizon-modules-4`) | The first screen of these modules was held by `src/App.tsx`; on the page it is `ChannelsScreen`, `SafetyScreen` and `RivalsScreen` (`renderMain`). The passenger and port-agent tools that hung under the old drawers are one button away, on their own screens (`acente` is still to be redrawn). Under-keel water is drawn to scale (`KeelPicture`); its depth is the port record, and the page says it does not replace a chart |
| `K5` (report, notebook) | `executive_report` and `notebook` as module pages, behind `horizon_next` | in review (`claude/horizon-modules-5`) | The report prints the white sheet itself. The ship's price was a hidden guess (3.2M € or 16.5M € by tonnage); the page shows it, says it is a guess and takes the owner's own quote. A line that loses money has no payback (it read 99 years). The board pack no longer prints the zeros of a calculation that never ran. Notes that ship with the app name no document, so the notebook marks them as unverified and shows no trust score; the old drawer still shows their scores. A decision that fails to save now says so. The deck logbook half of `defter` is still to do |
| `K5` (fuel, route options, compare) | `fuel_emissions`, `route_alternatives` and `compare` as work pages, behind `horizon_next` | in review (`claude/horizon-voyage-pages`) | The calculations moved out of the drawers into `useFuelEmissions`, `useRouteAlternatives`, `useClosureScenario` and `useCompare`, which the old drawers and the pages share. The drawings' styles moved to `picture.css`, so a page outside the module page can draw. The design compares two straits; the page keeps what the app has, two ships or two ports |
| `K5` (agencies) | `port_agents`, a new entry of the menu shown only with `horizon_next`: agencies of a port, their scorecard, the statement of facts | in review (`claude/horizon-agency`) | It was the lower half of `ports_authorities`; the port's own page (living sea) stays there, one button away. Times of a statement of facts are labelled UTC but were read in the clock of the device, three hours off in Türkiye; they are now read as UTC, on the old screen too. A list that could not be read no longer says that there are no agencies. The native tools of the slot (M31 to M40) are still to be redrawn |
| `K5` (weather) | Weather from a formula is no longer shown as weather | merged (#353) | `computeDeterministicWeatherFallback` (a sine of the position) fed the night bridge's wind and waves, a fixed 10 nm visibility, the watchlist's storm alerts and the comfort, berthing and visibility cards. These now show only what the user set, else "Hava verisi yok". Still on the formula: the route's wind and the four engines' input in `src/App.tsx`, and the wind drawn on the passage map. They need a named assumption or the real forecast, with Neon's wave data |
| `K6` | World parity: day/night check on every stop + row-by-row parity against `docs/roadmap/world-function-inventory.md`; opening on world screen only after owner phone speed check & yes | todo | Blocked on `K1`–`K5` completion and owner's real-phone speed measurement |
| `K7` | Remaining One World phases (`6.3`, `6.5`, `6.6`; `7.1–7.6` screens & storage; `8.1–8.4`; `9.1–9.3`; `10`) | todo | Details in Section 3 below |
| `K8` | Civilian AIS GNSS jamming/spoofing safety warning (from `docs/research/gnss-interference.md`) | blocked: after K1–K7 + owner design-note approval | Bring short design note and wait for owner's written yes before coding; strictly civilian safety warning |

---

## 2. Work Screens Ledger (`K5` — Neon Translation Gate)

Neon waits until a screen's line below is updated to `- screen <id>: redesign merged (PR #n)` before translating that screen (`N4`). Do not mark any screen as merged until its redesign PR is actually merged into `main`.

- screen filo: todo (K5.01 · Filo › Filo Stüdyosu · `#/fleet`, `src/views/FleetStudio/`)
- screen belge: in review (K5.02 · Filo › Klas, sertifika ve filo uyumu · `M06`, `src/screens/classFleet/`, `src/views/PortEntry/CertificateTracker.tsx`)
- screen vardiya: in review (K5.03 · Filo › Mürettebat ve dinlenme saatleri · `M09`, `src/screens/financeCrewSeason/`)
- screen gecit: todo (K5.04 · Filo › Boğazlar ve deniz izleme · `#/worldmonitor`, `#/straits`, `src/views/Straits/`, `src/components/WorldMonitorTab.tsx`)
- screen harita: todo (K5.05 · Filo › Harita ve deniz sahnesi · `#/world`, `#/passage`, `src/world/`, `src/map/MaritimeMapScene.tsx`)
- screen derinlik: in review (K5.06 · Sefer › Rota ve derinlik senaryoları · `M01`, `src/components/RouteSafetyOptimizationDrawer.tsx`, `src/components/BathymetryUkcProfileStrip.tsx`)
- screen acil: in review (K5.07 · Sefer › Acil durum kartları · `M13`, `src/screens/wave2Emergency/`, `src/engines/emergency/cards.ts` — 6 real cards only)
- screen acente: in review (K5.08 · Sefer › Liman, acente ve otoriteler · `M03`, `#/agencies`, `#/marketplace`, `#/inbox`, `src/components/agency/`, `src/views/PortEntry/`)
- screen rihtim: in review (K5.09 · Sefer › Liman operasyonu ve rıhtım · `M04`, `src/screens/operations/`)
- screen tedarik: in review (K5.10 · Sefer › Tedarikçi, otorite ve hukuk · `M07`, `src/screens/suppliersLegal/`)
- screen fal: in review (K5.11 · Sefer › Liman ziyareti dosyası FAL 1–7 · `M05`, `src/screens/operations/DossierScreen.tsx`)
- screen rota: todo (K5.12 · Sefer › Rota haritası · `src/components/PassageSimulatorShell.tsx`, `src/world/route/shipRoute.ts`, `src/world/ui/ShipRoute.tsx`)
- screen yakit: in review (K5.13 · Sefer › Yakıt ve emisyon · `fuel_emissions`, `src/components/routing/`)
- screen secenek: in review (K5.14 · Sefer › Rota seçenekleri · `route_alternatives`, `src/components/routing/RouteAlternativesDrawer.tsx`)
- screen karsilastir: in review (K5.15 · Sefer › Karşılaştır · `compare_mode`, `src/components/compare/CompareDrawer.tsx`)
- screen sezon: in review (K5.16 · Sefer › Sezon ve ek sefer · `M10`, `src/screens/financeCrewSeason/`)
- screen satis: in review (K5.17 · Şirket › Satış, fiyat ve altı kanal · `M02`, `src/screens/commercial/`)
- screen nakit: in review (K5.18 · Şirket › 52 haftalık nakit akışı · `M08`, `src/screens/financeCrewSeason/`, `src/screens/wave2FinanceRisk/`)
- screen yatirim: in review (K5.19 · Şirket › Filo yatırımı ve dönüşüm · `M11`, `src/screens/wave2FinanceStudio/`)
- screen ag: in review (K5.20 · Şirket › Hat ağı ve filo stratejisi · `M12`, `src/screens/wave2Strategy/`)
- screen kurul: in review (K5.21 · Şirket › Yönetici raporu ve kurul paketi · `M15`, `#/executive`, `src/screens/executive/BoardPackScreen.tsx`, `src/components/ExecutiveFeasibilityReportView.tsx`)
- screen piyasa: todo (K5.22 · Şirket › Piyasa ve navlun · `#/market`, `src/views/MarketWatch/MarketWatchView.tsx`)
- screen kasa: todo (K5.23 · Şirket › Belgeler ve kasa · `#/vault`, `src/components/GBrainCorporateTab.tsx`)
- screen defter: in review (K5.24 · Şirket / Sefer › Bilgi defteri ve güverte jurnali · `M14`, `src/components/KnowledgeNotebookDrawer.tsx`, `src/components/DeckLogbookDrawer.tsx`)
- screen veri: todo (K5.25 · CAELUS › Veri durumu · `data-status-btn`, source freshness & telemetry drawer)
- screen dogrulama: todo (K5.26 · CAELUS › Doğrulama ve yazılım envanteri · `src/components/security/SystemSecurityAuditPanel.tsx`; `v7_edge.ts` fixed lock hashes must say unverified / `"doğrulanmadı"`)
- screen gorunum: todo (K5.27 · Menü › Görünüm, ışık ve erişilebilirlik · `settings-theme`, `bridge-night-mode`, `regional-user-prefs`)
- screen disa: todo (K5.28 · Menü › Dışa aktar · `src/components/ui/ScreenExportMenu.tsx`, `src/screens/wave2Exports/`)
- screen saha: todo (K5.29 · CAELUS › Saha modu · `field-mode-btn`, glove-sized controls)
- screen sunum: todo (K5.30 · CAELUS › Üç dakikalık sunum · `src/components/GuidedDemoOverlay.tsx`)
- screen nasil: todo (K5.31 · CAELUS › Nasıl çalışır · `how-it-works-btn`, methodology & formulas sheet)
- screen tasarim: todo (K5.32 · CAELUS › Tasarım sistemi · `design-system-btn`)

---

## 3. Remaining One World Phases (`K7`)

| Phase | Already on `main` | Remaining for Carbon (`K7`) | Status |
|---|---|---|---|
| **6 · Port-call Notary** | `6.1`, `6.2`, `6.4` core in `src/domain/notary/{timeline,laytime,portClock,record,schema,seal,publishedKeys,api}.ts` (PR `#270`); `6.4` server in `functions/api/v1/notary/{router,_signer,[[path]]}.ts` + build-time signing key `scripts/notary-ensure-key.mjs` & published public key (PRs `#274`, `#275`, `#276`) | `6.3` split view (single line while clocks agree, parting at disagreement, gap as the single gold area); `6.5` accountless browser-only verification page (no file upload); `6.6` PDF & JSON export; on-screen legal/integrity limit statement; Windows fix for `tests/functions/notary-seals.test.ts:182` (`sh`/`/tmp`) | todo |
| **7 · Wait Killer** | `7.1–7.6` pure core in `src/domain/waitKiller/{gate,speedOptions,contract,safety,advice,ledger,index}.ts` + queue/accuracy inputs in `src/domain/seaTwin/` (PR `#271`) | World UI (honest queue-only state until gate passes in >=2 areas; never lower gate), red virtual-arrival contract warning & counterparty consent check, single-sentence decision + single gold button (drafts message, never auto-sends), immutable company-scoped savings ledger storage & API | todo |
| **8 · Self-drawing screen** | Approved domain components & tool results | `8.1` closed Zod layout schema; `8.2` tool-result-by-reference numbers only (hide layout on unresolved ref); `8.3` model-free resolution & shape cache for common questions; `8.4` pin/rename/remove (world + 2 scenarios + 1 decision); 30-question manual eval set (>=25 right screen, 0 unsourced numbers) | todo |
| **9 · Two sides, one room** | Marketplace foundation PRs `#202` and `#214` (both merged 21 Dec 2026) | `9.1` code-enforced private limits (never leaked to counterparty, prompt, logs, or browser — adversarial tests); `9.2` single-use expiring link copied by user (never sent outside automatically); `9.3` dual human confirmation of identical final text SHA-256 hash | todo |
| **10 · Second eye from space** | Research pipeline `scripts/research/s1_cfar*.py` & `docs/research/sentinel1-dark-vessels.md` | Ghost lights at image timestamp labelled `"denizde parlak cisim"` until human sample check & false-alarm rate are published (never `"dark ship"`), explicit non-live timestamp & no-image state; owner views checked sample before flag opens | todo |

---

## 4. `K0` Findings (`23 December 2026`, `origin/main` `d2d664ee`)

### 4.1 Prompt vs. repository discrepancies verified from code

1. **PR `#316` and PR `#317` (Prompt 34 `<repo_traps>`):** Both were merged into `origin/main` right before `K0` (`#316` `e61005bb` at `2026-12-23T13:42:00Z`; `#317` `d2d664ee` at `2026-12-23T13:45:33Z`). The freeze on `src/voice/dualBrainAssistant.ts`, `src/core/offlineCore.ts`, and `core-eval.yml` is lifted.
2. **Phase 6.4 server signing key (Prompt 34 `<phases_6_to_10>` 6.4 vs. `<queue>` K7):** The phase text says to find out where a server signing key would live and ask the owner before creating one, while `<queue>` K7 notes 6.4 server is already merged. Verified in code that `functions/api/v1/notary/_signer.ts`, `scripts/notary-ensure-key.mjs`, and `src/domain/notary/publishedKeys.ts` are **already merged and live** (`PR #274`, `PR #275`, `PR #276`). No new signing key will be created without owner instruction.
3. **Phase 9 prerequisites (`PR #202` and `PR #214`):** Both are already merged (`#202` on `2026-12-21T21:11:33Z`; `#214` on `2026-12-21T21:18:26Z`).
4. **Stale rows in `docs/roadmap/world-progress.md`:** Rows `2.w` (Tauranga measured port), `5.3` (44 px phone controls), and `7.1–7.6 (core)` (`src/domain/waitKiller/`) were still marked `in review` on `main`; verified merged in `PR #293`, `PR #303`, and `PR #271` respectively, alongside `PR #304` (speaking CAELUS from world), `PR #305` (Phase 5.5 operational modules in world search), `PR #307` (Back returns to world), `PR #308` (Ufuk horizon sea engine), and `PR #311` (CAELUS on the horizon sea). Updated in `docs/roadmap/world-progress.md` in `K0`.

### 4.2 Open pull requests & unmerged handoff branches (`2026-12-23T14:17Z`)

- **Open PRs (`1`):**
  - `PR #318` (`docs/neon-n0-ground` — `docs(roadmap): N0 ground ledger for 10 languages and global remainder`): touches only `docs/roadmap/handoff-neon.md` (`+101/-0`). Zero file overlap with Carbon.
- **Unmerged branches for Carbon:**
  - `origin/claude/project-thread-nrsuev` at `f5c301be` (parent `027bc930` / PR `#313`, no PR): `wip(caelus): the sea on screen is a real place (handed over, not reviewed)`. Touches 12 files (`src/App.tsx`, `src/components/caelus/CaelusSea.tsx`, `src/components/caelus/caelus-sea.css`, `src/i18n/locales/{el-GR,en-US,fr-FR,tr-TR}.ftl`, `src/sea/shaders.ts`, `src/sea/useSeaHere.ts`, `src/world/ui/CoreSea.tsx`, `src/world/ui/WorldStage.tsx`, `tests/sea-here.test.ts`; `+190/-14`). Neither `#316` nor `#317` touched these 12 files, so it rebases cleanly onto `d2d664ee`, while Neon's upcoming `N1` (`origin/claude/project-thread-oglrbg`) also touches `CaelusSea.tsx` and the 4 `.ftl` files.

### 4.3 Code traps & `K1` root cause verified in `origin/main` (`d2d664ee`)

- **`K1` daylight contrast failure (`4.39 < 4.5` at 1440 px, answered state, "Source" line) & `< 14 px` text in `f5c301be`:** In `src/components/caelus/caelus-sea.css:13, 41, 62`, `--k-quiet` is `#c4ced9`, and `.caelus-sea.is-day:has(.horizon-sea canvas) :is(.caelus-sea-head, [data-testid='home-ask-answer'])` switches only the sky header and answer block to dark ink (`#0a1f30` / `#1f394b`). `[data-testid='caelus-sea-source']` (`.caelus-sea-source`, inside `waterRef`) keeps light `--k-quiet: #c4ced9` right below the bright daylight horizon band (`settle()` places the horizon at the top of `waterRef`), dropping contrast to `4.39`. Additionally, `f5c301be` adds `.caelus-sea-from` with `font-size: 0.75rem` (`12 px`), which violates the `<visual_system>` `>= 14 px` floor and must be raised to `14 px` (`0.875rem`). Per `K1` rules, do **not** darken the horizon; keep water below the horizon and sky painted only down to the sky text, fixing contrast on the water-side text/gradient backing instead.
- **Fake integrity lock in `functions/api/v1/core/v7_edge.ts:122–129, 542–543, 1142–1143, 1554, 1579–1580`:** `KERNEL_LOCK` returns hardcoded SHA-256 strings and `immutable_kernel_intact: true`. Must be labelled `"doğrulanmadı"` (unverified) on UI surfaces until wired to a real check.
- **Emergency cards inventory in `src/engines/emergency/cards.ts:230–580`:** Only 6 cards exist (`sopep`, `sar`, `yangin`, `catma`, `kirlilik`, `lof`). Grounding (`karaya oturma`) and steering failure (`dümen arızası`) do **not** exist and must never be promised on any screen.
- **Invented route in `src/App.tsx:2016–2025`:** `onOpenOnGlobe` sets `TRCES`/`TRIST` → `GRJKL`/`GRPIR` whenever `!activeRoute`; remove in `K5` when touching `App.tsx`.
- **Sacred logo hash (`AGENTS.md` rule 7):** `public/brand/caelus-logo.svg` SHA-256 verified as `fa306955bd197c650ff1a8714579b8866f62b961c21b9998db68f629b378c416` in `MANIFEST.sha256` and `scripts/build-brand-assets.mjs --verify`.

### 4.4 CI status on `origin/main` (`d2d664ee`)

- **Primary CI (`caelus-ci.yml`, run `51347372372` on `d2d664ee`):** **Green (`completed/success`)** across all jobs: `Static checks`, `Rust checks (fmt, clippy, tests, cargo deny)`, `Build (daemon, signed SBOM, web app)`, `Vitest and benchmark`, `Playwright E2E (1..4)`, `caelus-full-verification`, and `Dual-Domain Cloudflare Workers Deploy & Smoke Test`.
- **Active scheduled & data workflows on `main`:** `desktop.yml` (`51221260189`), `navwarnings-build.yml` (`51330238544`), `port-twin-osm.yml` (`50912409555`), `rule-sources-build.yml` (`51287610526`), `sea-layers-build.yml` (`51332878478`), `sea-twin-hourly.yml` (`51347078142`), `ship3d-blender.yml` (`51348577212`), `ship3d-kaggle.yml` (`51347625830`), `source-contracts.yml` (`51244346602`), and `weather-fallback-tiles.yml` (`51343028867`) are all **green (`completed/success`)** on their latest `main` run.
- **`core-eval.yml` (`CAELUS Core answer check`):** Failed earlier today on `f8649080` (`51326008452`) when shared free daily Workers AI quota hit error `4006`; `PR #317` (`d2d664ee`) narrowed push triggers to `functions/api/v1/core/**` and `scripts/core-eval.mjs` plus the nightly `23:00 UTC` run so ordinary app pushes leave the daily allowance to live users.

### 4.5 Local checks executed in `.worktrees/carbon-k0-ground` (`Windows 11`, `Node v24.14.0`, `cargo`)

| Command | Result | Summary |
|---|---|---|
| `npm run typecheck` (`tsc --noEmit`) | **PASS (`exit 0`)** | 0 TypeScript errors |
| `npm run lint` (`oxlint src`) | **PASS (`exit 0`)** | 0 errors, 126 warnings across 786 files |
| `npx oxlint src tests scripts` | **PASS (`exit 0`)** | 0 errors, 565 warnings across 1,192 files |
| `npx knip` | **PASS (`exit 0`)** | 0 unused files/exports/dependencies |
| `npm run audit:i18n` | **PASS (`exit 0`)** | 4 JSON locales (1,055 keys) & 4 FTL locales (566 keys) at 100% parity |
| `npm run gate:zero-fake` | **PASS (`exit 0`)** | 782 source files AST-audited, 0 violations |
| `node scripts/build-brand-assets.mjs --verify` | **PASS (`exit 0`)** | 24 brand assets SHA-256 verified |
| `node scripts/build-d1-migrations.mjs --check` | **PASS (`exit 0`)** | D1 migrations bundle up to date |
| `MANIFEST.sha256` SHA-256 check | **PASS (`0 mismatches`)** | All manifest-listed files match SHA-256 |
| `cargo fmt --all -- --check` | **PASS (`exit 0`)** | Rust workspace formatting clean |
| `cargo deny check licenses` | **PASS (`exit 0`)** | `licenses ok` |
| `npm test` (`vitest run`, 305 files / 1,888 tests) | **300/305 files passed locally on Windows** (all 305 pass on Ubuntu CI `51347372372`) | 2 full-suite CPU-contention timeouts (`neon-default-english-zero-tr-leak.test.tsx`, `domain/notary/laytime.test.ts`) **passed (`12/12`)** when re-run without contention; remaining 3 Windows-local failures explained below |

**Root causes of the 3 Windows-local `vitest` failures (all green on Ubuntu CI `51347372372`):**
1. `tests/carbon/global-agencies-sof-v1.test.ts`: requires a compiled `caelus_daemon` binary (unpacked from `native-build` in CI); automatic `cargo build -p caelus_daemon` on this Windows machine fails in `z3-sys v0.14.2` (`HTTP 403` downloading prebuilt Z3 without `READ_ONLY_GITHUB_TOKEN`, and native `gnatprove`/`gprbuild`/`lake` are not installed on Windows).
2. `tests/functions/notary-seals.test.ts:182`: spawns POSIX `execFileSync('sh', ['-c', ...])` and writes to `/tmp/notary-key-test-...`, throwing `spawnSync sh ENOENT` in Windows PowerShell (to be made cross-platform with `node` + `os.tmpdir()` in `K7` Phase 6).
3. `tests/verificationGate.test.tsx:66`: `waitFor(..., { timeout: 6000 })` hits the 6 s ceiling on cold Windows NTFS Vite transform of lazy `StraitsTrafficView` + `maplibre-gl` (passes on Ubuntu CI).

### 4.6 Not verified locally in `K0`

- Local native Ada SPARK (`gnatprove` / `gprbuild`), Lean 4 (`lake build`), Z3-linked `caelus_daemon` build, and live-daemon Playwright E2E on Windows (`gnatprove`, `gprbuild`, and `lake` are absent on this host; verified green on `origin/main` `d2d664ee` in GitHub Actions run `51347372372` and executed by CI on the `K0` PR).
- Real phone frame rate, Safari, and iOS speech synthesis.
- `core:eval` was intentionally **not** run locally so zero shared daily Workers AI allowance was spent.
