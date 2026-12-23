# What is left of the old design (K1b step 1)

Counted in the code on 24 December 2026, on `main` at `6c709a1d`. "Round" counts inline or stylesheet corner radii above zero, "small" counts text set below 14 px. Both are matches of a text search, so they show where the work is, not how many elements a person sees.

| Surface | Files | Round | Small | Goes with |
|---|---|---|---|---|
| Frame: top bar, side rail, phone tab bar, search | `hud/TopTelemetryBar.tsx`, `layout/PrimaryNavigationRail.tsx`, `navigation/MobileBottomTabBar.tsx`, `command/CommandPaletteOS.tsx` | 0 | 43 | K1b step 2: new frame written, behind `horizon_frame` |
| Fleet Studio and the ship studio | `views/FleetStudio/`, `three/ShipStudio360.tsx` | 32 | 141 | K1b step 3, K5.01 |
| Voyage start | `App.tsx` (`agencies` tab, `wizard`), `objects/SeferWorkspaceHeader.tsx` | 0 | 32 | K1b step 4 `baslat` |
| Vault and verification | `GBrainCorporateTab.tsx`, `security/` | 23 | 59 | K1b step 4 `kasa`, K5.23, K5.26 |
| Passage screen | `PassageSimulatorShell.tsx`, `hud/SpatialAssistantOverlay.tsx`, `CompactVesselSelector.tsx` | 31 | 46+ | K1b step 4 `seyir`, K5.12 |
| Correspondence | `CorrespondenceTranslatorDrawer.tsx` | 14 | 17 | K1b step 4 `yazisma` |
| Port-call marketplace | `marketplace/` | 0 | 54 | K1b step 4 `pazar` |
| Market watch | `views/MarketWatch/` | 0 | 27 | K1b step 4 `piyasa`, K5.22 |
| Bridge gauges | `modules/` | 4 | 36 | K1b step 4 `gosterge` |
| End of day | `AutonomousOpsWave2Drawer.tsx` | 19 | 49 | K1b step 4 `gunsonu` |
| Company and team | `views/FleetStudio/CompanyWorkspace.tsx` | 2 | 21 | K1b step 4 `sirketim` |
| Appearance settings | the second row of `TopTelemetryBar.tsx` | 0 | counted above | K1b step 4 `gorunum`, K5.27 |
| Agency, authorities, SOF | `components/agency/` | 0 | 91 | K5.08 |
| Straits and sea watch | `views/Straits/`, `WorldMonitorTab.tsx` | 0 | 61 | K5.04 |
| Home screen below the sea | `HomeHubScreen.tsx`, `home/` | 2 | 112 | with the frame's switch-over |
| Marketing studio | `ui/marketing/` | 50 | 78 | K5.28 |
| Living mind hub | `components/v7/V7LivingMindHub.tsx` | 0 | 111 | K5.26 (its lock hashes are fixed text and must read "doğrulanmadı") |

Also found:

- `src/data/worldPortGallery.ts:133` shows "GLOBAL MARITIME STAGE · 5 CONTINENTS" in capitals and English on the old home hero.
- Module codes (`M01` to `M50`) and headings in capitals are visible in the old search and rail. The new frame shows neither; the codes still find the screen.
- `onOpenOnGlobe` in `src/App.tsx` invents a Çeşme to Chios route when none is chosen. It goes with the Fleet Studio item.
- IBM Plex Sans, the design's typeface, is not in the app. It has to be self-hosted within the size budget.
