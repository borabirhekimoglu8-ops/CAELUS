# Task 11 PR 3 (`new_menu`) — Canonical Ship / Port / Voyage Pages, Sefer Workspace, Trust Dot & Top-Center Çekirdek Bar

This document records the before → after function parity table, Trust Dot evidence specification, stale-data disclosure contract, and zero-neuron Çekirdek Bar intent matrix for **Task 11 PR 3** (`11-arayuz-devrimi.md` §3 PR 3, flag `new_menu`, rollback via `?flags=new_menu=0`).

## 1. Zero-Deletion Before → After Parity Matrix

| Legacy Surface / Action | Route / Test ID | New Location (`new_menu=true`) | Max Clicks | Hızlı git (`Ctrl+K`) |
|---|---|---|---|---|
| Fleet Studio & 3D OpenUSD Room | `fleet-studio-view` · `fleet-stage-card-*` · `fleet-studio-3d-room` | Preserved intact inside `Filo`, crowned by Canonical Ship Page card (`canonical-ship-page`) with thin flag-colour strip (`ship-flag-strip`), live AIS position + `TrustDot`, next port & ETA, live sea state, single SVG certificate ring (`ship-certificate-ring`), documents/logbook/readiness strip, and 1-click `"Start voyage"` (`ship-start-voyage-btn`) + `"3D Twin"` (`ship-focus-twin-btn`) — **0 extra WebGL canvases (`canvasCount <= 1`)** | 1 | Yes |
| Ports, Agencies & Authorities (`M31–M40`, `AgencySofHub`, `PortCallMarketplaceHub`) | `operational-view-ports-authorities` · `module-slot-ports_authorities` | Preserved intact inside `Sefer`, crowned by unified `SeferWorkspaceHeader` (`sefer-workspace-header`) defaulting to Canonical Port Page (`canonical-port-page`) with entry rules (`port-entry-req-card`), live + tomorrow weather (`port-weather-tomorrow-card`), verified agents (`port-agents-card`), traffic & strait chokepoint (`port-activity-card`), and NAVAREA warnings (`port-warnings-card`) | 1 | Yes |
| Manifests & Commercial (`M01–M10`, `CommercialAndClassDrawer`) | `operational-view-manifests-commercial` · `module-slot-manifests_commercial` | Preserved intact inside `Sefer`, crowned by `SeferWorkspaceHeader` defaulting to Canonical Voyage Page (`canonical-voyage-page`) showing route & ETA uncertainty band, origin/midpoint/destination sea-state summary, and real evaluated route costs | 1 | Yes |
| 5-Step Voyage Creation (`Sefer başlat`) | `sefer-baslat-wizard` · `sefer-tab-wizard` | Integrated into `SeferWorkspaceHeader` (accessible in 1 click from Ship Page `ship-start-voyage-btn`, `Sefer` tab bar `sefer-tab-wizard`, or top-center Çekirdek bar `"sefer başlat"`). 5 steps (`ship → port → cargo → documents → agent`) save a real voyage via `createVoyage` | 1 | Yes |
| Executive & Finance (`M21–M30`, `M45`) | `operational-view-executive-finance` | Preserved intact with top-right `"Çekirdek'e sor"` (`ask-core-context-btn`) context button | 1 | Yes |
| Straits, Market Watch, Local Vault & Bugün | `worldmonitor` · `market_watch` · `gbrain` · `bugun-role-home` | Preserved intact; every operational screen exposes `"Çekirdek'e sor"` (`ask-core-context-btn`) prefilling active ship IMO, port UN/LOCODE, and screen context into `CAELUS Çekirdek` | 1 | Yes |
| Top Telemetry Bar & Rail Search | `topbar-core-search-bar` · `caelus-core-search-bar` | Top-center Çekirdek bar mounted in `TopTelemetryBar` on wide viewports (`>= 1181px`, hiding cleanly `<= 1180px` for `0` overlap at `1024/768/650/390`), plus rail search; both route deterministically with `0` AI neurons before falling back to `CAELUS Çekirdek` | 0 | Yes |

## 2. Shared Trust Dot (`TrustDot`) & Stale-Data Disclosure

- **Three visual states paired with Okabe-Ito shapes** (inside sharp `0px` buttons for full color-blind legibility):
  - **Green (`circle`)**: Verified from an official/authoritative source (or `>= 2` agreeing sources) and fresh within the live window (`<= 30 min`).
  - **Amber (`diamond`)**: Estimate, single non-official source, or stale feed (`> 30 min`).
  - **Grey (`hollow square`)**: Unknown / no live data — never fabricated.
- **Click-to-inspect evidence chain (`trust-dot-evidence`)**: Displays source label & URL, observed UTC timestamp, calculation/collection method, and confidence percentage.
- **Stale-data disclosure (`stale-data-disclosure`)**: Any reading older than `30` minutes renders an explicit inline freshness disclosure (`"son veri HH:MM, N dk önce"` in TR / `"last data HH:MM, N min ago"` in EN) directly beside the indicator.

## 3. Zero-Neuron Top-Center Çekirdek Bar Routing (`coreQueryRouter.ts`)

| User Query Example | Deterministic Route (`costNeurons`) | Destination Surface |
|---|---|---|
| `"Pelican sertifika"`, `"9074729 certificate"` | `open_ship` (`0` neurons) | Canonical Ship Page (`canonical-ship-page`) in `Filo` |
| `"9074729 twin"` | `open_ship` (`0` neurons) | Canonical Ship Page + 3D Twin in `Filo` |
| `"Piraeus entry"`, `"Rotterdam giriş"` | `open_port` (`0` neurons) | Canonical Port Page (`canonical-port-page`) with `GRPIR` / `NLRTM` entry rules |
| `"Mersin hava yarın"`, `"Singapore weather"` | `open_port` (`0` neurons) | Canonical Port Page (`port-weather-tomorrow-card`) for `TRMER` / `SGSIN` |
| `"sefer başlat"`, `"Rotterdam -> Singapore"` | `open_sefer_wizard` (`0` neurons) | 5-step `Sefer başlat` wizard (`sefer-baslat-wizard`) |
| `"Bosphorus queue"`, `"Boğaz trafik"` | `open_straits` (`0` neurons) | Live Straits Traffic (`worldmonitor`) |
| Any open analytical question | `ask_core_context` (`deferred`) | Opens `CAELUS Çekirdek` prefilled with active screen, ship IMO, and port UN/LOCODE |
