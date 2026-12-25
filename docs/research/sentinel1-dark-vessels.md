# Sentinel-1 dark vessel candidates — feasibility (prompt 13, Track B)

Access paths measured by GitHub Actions run 49787310939 (16 Dec 2026, `scripts/probe-research-bc.mjs`). The detector was measured by run 50408379305 (18 Dec 2026, 23:13 UTC, `scripts/research/s1_cfar.py`, workflow `research-s1-cfar.yml`), after the user OK'd numpy and rasterio for a separate batch job on 19 Dec 2026. Every number below comes from those runs; anything not measured says so.

## Recommendation

**Go for a daily batch layer, labelled "bright objects at sea", not "dark vessels" yet.** The keyless chain works end to end and is cheap: three straits took 12.6 s in total on a GitHub runner, reading 0.4 to 2.1 s per area from overviews. Against AIS at the pass time, the detector found 73% of the AIS ships in the Istanbul anchorage. Only 17% of its detections had an AIS ship next to them, but that is not a precision figure, because our AIS sample at the pass time is thin (see below). Before any "dark vessel" wording ships, a person must hand-check a sample of the unmatched detections in the quicklooks.

## Measured detector run (18 Dec 2026)

Method: newest IW GRD scene per area from Planetary Computer, VV only, read at 20 m from the COG overviews. Land is masked with Natural Earth 10 m plus a 555 m buffer. A two-parameter CA-CFAR runs with a 180 m guard, a 1 km background ring and a 6σ threshold. Objects of 2 to 400 pixels (20 m) are kept; single pixels are dropped as speckle. Positions use bilinear interpolation on the scene's 10 x 21 GCP grid.

| Area | Scene (UTC) | Sea area | Read | CFAR | Objects kept | Per 100 km² | Single pixels dropped |
|---|---|---|---|---|---|---|---|
| Dover Strait | 18 Dec 17:40 | 1262 km² | 2.1 s | 0.6 s | 113 | 9.0 | 576 |
| Istanbul, Marmara entrance | 18 Dec 15:58 | 896 km² | 0.4 s | 0.4 s | 381 | 42.5 | 167 |
| Singapore Strait | 8 Dec 11:24 | 1125 km² | 1.2 s | 0.6 s | 1217 | 108.2 | 410 |

- The scenes carry overviews at 2 to 64, so a 47 MB (full-resolution) window costs about 2 s.
- The newest Singapore scene was 10 days old: only 4 scenes in 14 days there, against 13 to 14 in Dover and Istanbul.
- Run total for all three areas, including the STAC search, token and land mask: 12.6 s.

## Check against AIS at the pass time (Istanbul only)

The sea twin batch keeps per-ship AIS fixes from its hourly runs in a private Actions cache. Its Bosphorus area covers the Istanbul window; the cache had 39,350 fixes. Dover is outside every sea twin area, and the Singapore scene is older than the cache's 2-day retention, so those two have no AIS check.

- **Used:** AIS fixes within 75 minutes of the pass. Stationary ships (at anchor, moored, or under 0.5 kn) are taken as reported, with a 500 m match radius. Moving ships are dead-reckoned only when their fix is within 15 minutes of the pass, with a 1 km radius.
- 370 ships had a fix near the pass. Of these:
  - 87 stationary and 3 moving ships were usable inside the window on open water;
  - 136 moving ships were skipped because their fix was too far from the pass;
  - 144 were outside the window or inside the land buffer (ports and quays).
- **Recall:** 66 of the 90 usable AIS ships had a detection within their radius (**73.3%**).
- **Detections next to an AIS ship:** 66 of 381 (17.3%). The other 315 are a mix of the 136 skipped moving ships, ships without a fix in the hour, small craft without AIS, and false alarms. This run cannot tell these apart, so **precision is still ölçülemedi**. A hand check of the unmatched objects in the `s1-cfar-hand-check` quicklooks is the next step.

## Keyless access paths (measured)

| Path | Result | Keyless? |
|---|---|---|
| Planetary Computer STAC search, `sentinel-1-grd` | HTTP 200 in 135–713 ms | Yes |
| Planetary Computer anonymous SAS token (`/api/sas/v1/token/sentinel-1-grd`) | HTTP 200 in 388 ms, token valid about 8 h | Yes |
| VV GeoTIFF of S1D_IW_GRDH_1SDV_20261216T055821 with that token | HEAD 200, 633 MB; first 1 MiB range read 206 in 876 ms (about 1.1 MiB/s from a GitHub runner) | Yes |
| Same file without the token | HTTP 409 | — |
| Element 84 Earth Search `sentinel-1-grd` | Collection answers 200, but its assets are requester-pays on AWS | No (needs an AWS account that pays) |
| Copernicus Data Space STAC `/stac/collections/SENTINEL-1` | HTTP 404 at that path; downloads need a CDSE account in any case | No |

Coverage in the 14 days before the run (IW mode, VV+VH):

| Area | Scenes | Newest |
|---|---|---|
| Dover Strait | 20 | 2026-12-16 05:58 UTC |
| Bosphorus / Marmara | 14 | 2026-12-12 15:59 UTC |
| Singapore Strait | 5 | 2026-12-15 11:16 UTC |

So a strait sees a new scene every 1 to 3 days, not hourly. Dark-vessel output is a daily-ish picture, not live tracking.

## Data volume

One IW GRDH VV file is about 633 MB. At the measured 1.1 MiB/s for a single range read, a whole file would take about 10 minutes, so the job must read only the windows over the areas of interest (COG range reads), not whole scenes. Per-area window size and the read time for it were **not measured** (needs `rasterio`).

## Still not measured

- Precision: needs a person to label about 50 unmatched detections in the quicklooks.
- Recall for moving ships: only 3 moving ships had a fix close enough to the pass. A denser AIS record at the pass time, for example keeping every fix in the sea twin batch for the minutes around known passes, would fix this.
- Dover and Singapore against AIS: needs AIS kept for those areas around the pass.

## Licences

- Sentinel-1 data: Copernicus free and open licence; credit "Contains modified Copernicus Sentinel data [year]".
- Planetary Computer: the data keeps its original licence; anonymous tokens are part of the public service.
- xView3-SAR (for an optional trained detector): licence **not checked in this run**. Check before using the dataset or any model trained on it.

## Visual inspection of `s1-cfar-hand-check` quicklooks (25 Dec 2026)

Direct visual inspection of GitHub Actions run `50408379305` artifact `17274729804` (`s1-marmara_istanbul.png`, `s1-dover_strait.png`, `s1-singapore_strait.png`) showed:

- **Coastal land-mask leakage (main false-alarm source):** The Natural Earth `10m` land mask misses smaller islands and industrial port piers — notably Adalar, Pendik and Tuzla along the Marmara coast, and Jurong and Tuas piers in the Singapore Strait — causing frequent coastal CFAR false-alarm boxes near piers/shorelines.
- **SAR azimuth ambiguity (Marmara):** A vertical SAR azimuth ambiguity streak is visible in the Marmara scene, generating aligned false boxes along the azimuth track.
- **Offshore detections:** Offshore open-water detections in the Dover Strait and offshore Marmara are substantially cleaner.
- **Rollout decision (25 Dec 2026, Paket L):** Authorized by the owner to turn `sentinel1_ghost_lights` on by default while keeping the strictly non-accusatory label (`"denizde parlak cisim"` / `"bright object at sea"`), explicit `"Canlı takip değildir"` / `"Not live tracking"` notice, exact scene UTC timestamp, visible coastal `10m` land-mask caveat in `GhostLightPanel.tsx`, and `handCheckedFalseAlarmPct = null` (no fabricated precision number until a formal 50-sample hand tally or finer coastline mask replaces Natural Earth `10m`).

## Paket N Upgrade — OSM Coastline/Pier Mask, SAR Azimuth Ambiguity Filter, Daily Keyless Workflow & Edge Endpoint

Following the 25 Dec 2026 visual inspection above, the pipeline was upgraded end-to-end while keeping strictly non-accusatory wording (`"denizde parlak cisim"` / `"bright object at sea"`), zero API keys, permissive SPDX dependencies (`numpy`, `rasterio` only in batch), and `handCheckedFalseAlarmPct = null` (never fabricated):

1. **High-resolution OSM coastline, island & pier land mask (`scripts/research/s1_cfar_core.py`, `scripts/research/s1_cfar.py`):**
   - Queries keyless public EU Overpass mirrors (`overpass-api.de`, `lz4.overpass-api.de`, `overpass.private.coffee`) with polite `User-Agent`, short timeout (`25 s`), retry/mirror fallback, and ODbL attribution (`OpenStreetMap contributors`).
   - Fetches `natural=coastline`, `place~"^(island|islet)$"`, `man_made~"^(pier|breakwater|groyne|quay)$"`, `harbour=yes` (excluding open-water basins tagged `natural=water`/`water=*`), and coastal `landuse~"^(port|industrial)$"` within 250 m of the coastline.
   - Rasterizes the union of **Natural Earth `10m` land (+ 555 m buffer) ∪ OSM coastlines/islands/piers/breakwaters (+ configurable pier buffer, default 160 m via `S1_OSM_PIER_BUFFER_M`)** on a `0.0002°` (~22 m) grid aligned to the 20 m SAR pixel grid.
   - **Honest fallback:** If all Overpass mirrors time out or are unreachable, the run falls back cleanly to Natural Earth `10m` without crashing and records exact provenance: `"land_mask_source": "osm_overpass+ne_10m"` vs `"ne_10m_fallback"`, plus `"osm_feature_count": N`.
2. **Deterministic SAR azimuth-ambiguity streak suppression (`suppress_azimuth_ambiguities` in `scripts/research/s1_cfar_core.py`):**
   - Detects unnaturally collinear multi-detection azimuth streaks (`>= 4` faint aligned detections within a `±5 px` cross-track band, consecutive along-track spacing `<= 350 px`, azimuth tilt `<= 8°`, aligned with bright land/coastal scatterers along the range column).
   - Preserves isolated offshore detections and dominant bright vessel scatterers (`peak_dn >= 4x` streak median), and logs `azimuth_ambiguities_dropped: N` honestly in both `summary.json`, per-area GeoJSON, quicklook overlays (cyan boxes), and `sentinel1_ghost_lights.json`.
3. **Automated daily keyless workflow (`.github/workflows/research-s1-cfar.yml`):**
   - Runs daily on `cron: '15 4 * * *'` plus `workflow_dispatch`.
   - Emits the combined `out/sentinel1_ghost_lights.json` pack (with canonical SHA-256, `not_live_tracking: true`, `hand_checked_false_alarm_pct: null`, and strictly non-accusatory `"denizde parlak cisim"` / `"bright object at sea"` labels).
   - **Atomic publish safety:** Validates `status == "ok"` and `>= 1` valid area before uploading to the `sea-layers-latest` GitHub Release and mirroring to Cloudflare KV (`files:sea-layers-latest/sentinel1_ghost_lights.json`, skipped gracefully when Cloudflare secrets are absent). Failed runs never overwrite an existing valid pack.
4. **Live Cloudflare Edge endpoint (`GET /api/v1/sea-layers/sentinel1-ghost-lights`):**
   - Implemented in `functions/api/v1/sea-layers/sentinel1-ghost-lights.ts` and wired in `deploy/cloudflare/worker-app.ts`.
   - Enforces runtime feature flag `sentinel1_ghost_lights` (`404 FEATURE_OFF` when turned off via `?flags=-sentinel1_ghost_lights` or KV `flags:v1`).
   - Reads `sea-layers-latest/sentinel1_ghost_lights.json` via `withReleaseMirror` (KV mirror first, GitHub Release fallback) and validates every scene and detection against `parseGhostLightPack`.
   - Returns honest HTTP `200` `{ status: "no_image", reason: "NO_PUBLISHED_PACK", fetched_at_utc, data: { areas: [] } }` with zero invented detections whenever no valid pack is published yet.

## What it needs next

- Monitor the first scheduled daily run with the live OSM coastline/pier mask and azimuth suppression to measure the live coastal false-alarm reduction across Dover, Marmara/Istanbul, and Singapore.
- Complete a formal 50-sample human hand tally on post-Paket-N quicklooks before ever replacing `handCheckedFalseAlarmPct = null`.
