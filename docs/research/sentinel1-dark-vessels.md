# Sentinel-1 dark vessel candidates — feasibility (prompt 13, Track B)

Measured by GitHub Actions run 49787310939 (16 Dec 2026, ~11:36–11:40 UTC, `scripts/probe-research-bc.mjs`). Each number below is from that run; anything not measured says so.

## Recommendation

**Go for a keyless batch prototype. Not ready for the app yet.** Microsoft Planetary Computer gives Sentinel-1 GRD with no account and no key. What is still missing before anything ships is a detector run with a measured runtime and a hand-checked precision. Both need Python raster libraries (`numpy`, `rasterio`) in a batch job, which CLAUDE.md says to ask about first, and the hand check needs a person.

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

## Detector and AIS matching (not yet measured)

- Plan: a deterministic CA-CFAR on VV backscatter (sigma0), land masked, then match each detection to AIS positions within ±10 minutes and a distance gate. A detection with no AIS match is a **dark vessel candidate**, never a confirmed dark vessel.
- Per-scene runtime: **ölçülemedi**. It needs `numpy` and `rasterio` in the batch job, which is a new dependency.
- Precision on a hand-checked sample: **ölçülemedi**. It needs a person to label detections.
- AIS for matching: our live feeds give the present, not the satellite pass time. A keyless historical AIS source for the pass time (for example the Danish Maritime Authority daily files) was not probed in this run.

## Licences

- Sentinel-1 data: Copernicus free and open licence; credit "Contains modified Copernicus Sentinel data [year]".
- Planetary Computer: the data keeps its original licence; anonymous tokens are part of the public service.
- xView3-SAR (for an optional trained detector): licence **not checked in this run**. Check before using the dataset or any model trained on it.

## What it needs from the user

1. An OK to add `numpy` and `rasterio` to a separate batch job (not the app). Then I can measure runtime per scene window.
2. Someone to hand-check about 50 detections for the precision figure.
