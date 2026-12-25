"""Sentinel-1 bright-object-at-sea CFAR batch pipeline (Phase 10 / Paket N, keyless).

For each strait: fetches the newest IW GRD scene from Microsoft Planetary Computer (keyless
anonymous SAS token), reads only the area window from the VV COG at 20 m, masks land using the
union of Natural Earth 10 m (+555 m buffer) and keyless OSM Overpass coastlines, islands, islets,
piers, breakwaters, groynes, quays, harbours, and coastal port/industrial zones (+160 m default
buffer, with honest fallback to Natural Earth 10 m on Overpass outage), runs two-parameter CA-CFAR,
suppresses collinear SAR azimuth-ambiguity streaks, cross-checks pass-time AIS when cached, and
emits per-area GeoJSON + quicklook PNG plus the combined `out/sentinel1_ghost_lights.json` pack.

Every detection is strictly labelled "denizde parlak cisim" / "bright object at sea" — never a
confirmed vessel or an accusatory label.

Contains modified Copernicus Sentinel data 2026. Coastline/pier mask: OpenStreetMap contributors (ODbL).
"""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from s1_cfar_core import (  # noqa: E402
    COPERNICUS_SENTINEL_CREDIT,
    GHOST_LIGHT_LABEL_EN,
    GHOST_LIGHT_LABEL_TR,
    OSM_OVERPASS_MIRRORS,
    bilinear,
    build_combined_land_mask,
    build_ghost_lights_pack,
    build_overpass_coast_query,
    ca_cfar,
    eval_poly2,
    extract_osm_geometries,
    fit_poly2,
    gcp_grid,
    label,
    match_ais_indices,
    png_bytes,
    rasterize_geojson_polygons,
    suppress_azimuth_ambiguities,
)

STAC = "https://planetarycomputer.microsoft.com/api/stac/v1/search"
TOKEN = "https://planetarycomputer.microsoft.com/api/sas/v1/token/sentinel-1-grd"
NE = [
    "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_land.geojson",
    "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_minor_islands.geojson",
]

# south, west, north, east
AREAS = {
    "dover_strait": (50.85, 1.20, 51.20, 1.75),
    "marmara_istanbul": (40.75, 28.70, 41.00, 29.15),
    "singapore_strait": (1.10, 103.60, 1.35, 104.10),
}

DECIMATE = 2  # 10 m GRD pixels read as 20 m
GUARD = 9  # px at 20 m: 180 m
BACKGROUND = 49  # px at 20 m: about 1 km
K = 6.0  # standard deviations above the background ring
MIN_PX, MAX_PX = 2, 400
LAND_RES = 0.0002  # degrees (~22 m lat, aligned with the 20 m SAR grid)
NE_LAND_BUFFER_M = 555.0
OSM_PIER_BUFFER_M = float(os.environ.get("S1_OSM_PIER_BUFFER_M", "160"))
OSM_TIMEOUT_S = int(os.environ.get("S1_OSM_TIMEOUT_S", "25"))
AZIMUTH_MIN_STREAK = int(os.environ.get("S1_AZIMUTH_MIN_STREAK", "4"))
AZIMUTH_COL_TOL_PX = float(os.environ.get("S1_AZIMUTH_COL_TOL_PX", "5.0"))
AZIMUTH_MAX_GAP_PX = float(os.environ.get("S1_AZIMUTH_MAX_GAP_PX", "350.0"))
UA = {"User-Agent": "CAELUS-Maritime-Research/1.0 (+https://github.com/borabirhekimoglu8-ops/CAELUS)"}
AIS_WINDOW_MIN = 75  # AIS fixes this close to the pass time are used
MOVING_MAX_DT_MIN = 15  # moving ships are dead-reckoned only over this short a gap
RADIUS_STATIONARY_M = 500.0
RADIUS_MOVING_M = 1000.0


def load_ais_state() -> list[dict]:
    """Per-ship fixes from the sea twin batch (Actions cache, never published). Empty if absent."""
    import gzip

    p = os.environ.get("SEA_TWIN_STATE", "")
    if not p or not Path(p).exists():
        return []
    st = json.loads(gzip.decompress(Path(p).read_bytes()))
    return st.get("origins", [])


def ais_reference(origins: list[dict], box: tuple, scene_ms: float, on_sea) -> tuple[list, dict]:
    """AIS ships expected in the window at the pass time: stationary ones as reported, moving ones
    dead-reckoned when their fix is within MOVING_MAX_DT_MIN of the pass."""
    s, w, n, e = box
    best: dict[str, dict] = {}
    for o in origins:
        if not (s - 0.05 <= o["lat"] <= n + 0.05 and w - 0.05 <= o["lon"] <= e + 0.05):
            continue
        dt = abs(o["tMs"] - scene_ms)
        if dt > AIS_WINDOW_MIN * 60_000:
            continue
        if o["mmsi"] not in best or dt < abs(best[o["mmsi"]]["tMs"] - scene_ms):
            best[o["mmsi"]] = o
    ref, counts = [], {
        "ais_ships_near_pass": len(best),
        "ais_stationary": 0,
        "ais_moving_used": 0,
        "ais_moving_skipped_time_gap": 0,
        "ais_outside_or_on_land": 0,
    }
    for o in best.values():
        sog = o.get("sogKn")
        stationary = o.get("navStatus") in (1, 5) or sog is None or sog < 0.5
        lat, lon = o["lat"], o["lon"]
        if stationary:
            rad = RADIUS_STATIONARY_M
        else:
            dt_h = (scene_ms - o["tMs"]) / 3_600_000
            if abs(dt_h) * 60 > MOVING_MAX_DT_MIN or o.get("cogDeg") is None:
                counts["ais_moving_skipped_time_gap"] += 1
                continue
            dist_nm = sog * dt_h
            lat += dist_nm / 60 * np.cos(np.deg2rad(o["cogDeg"]))
            lon += dist_nm / 60 * np.sin(np.deg2rad(o["cogDeg"])) / np.cos(np.deg2rad(lat))
            rad = RADIUS_MOVING_M
        if not (s <= lat <= n and w <= lon <= e) or not on_sea(lat, lon):
            counts["ais_outside_or_on_land"] += 1
            continue
        counts["ais_stationary" if stationary else "ais_moving_used"] += 1
        ref.append((lat, lon, rad))
    return ref, counts


def http_json(url: str, body: dict | None = None, timeout: int = 60) -> dict:
    data = json.dumps(body).encode() if body is not None else None
    headers = dict(UA)
    if data:
        headers["Content-Type"] = "application/json"
    with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=headers), timeout=timeout) as r:
        return json.loads(r.read())


def fetch_osm_coast_features(
    box: tuple[float, float, float, float],
    *,
    mirrors: tuple[str, ...] = OSM_OVERPASS_MIRRORS,
    timeout_s: int = OSM_TIMEOUT_S,
    retries_per_mirror: int = 1,
    retry_delay_s: float = 1.5,
    urlopen_fn=None,
) -> tuple[dict | None, dict]:
    """Keyless Overpass coastline/island/pier/breakwater fetcher with polite UA, short timeout,
    and mirror fallback. Returns `(geoms_or_none, diagnostics)` and never raises."""
    if os.environ.get("S1_DISABLE_OSM") == "1":
        return None, {"osm_mirror": None, "osm_ms": 0, "osm_error": "disabled_by_env"}

    t0 = time.perf_counter()
    opener = urlopen_fn or urllib.request.urlopen
    query = build_overpass_coast_query(box, timeout_s=timeout_s)
    form_body = urllib.parse.urlencode({"data": query}).encode("utf-8")
    headers = {
        **UA,
        "Content-Type": "application/x-www-form-urlencoded; charset=utf-8",
        "Accept": "application/json",
    }

    last_err = "no mirrors configured"
    for mirror in mirrors:
        attempts = max(1, 1 + int(retries_per_mirror))
        for attempt in range(attempts):
            try:
                req = urllib.request.Request(mirror, data=form_body, headers=headers, method="POST")
                with opener(req, timeout=timeout_s) as resp:
                    payload = json.loads(resp.read())
                if isinstance(payload, dict) and isinstance(payload.get("elements"), list):
                    geoms = extract_osm_geometries(payload)
                    return geoms, {
                        "osm_mirror": mirror,
                        "osm_ms": round((time.perf_counter() - t0) * 1000),
                        "osm_error": None,
                    }
                last_err = f"{mirror}: missing elements array"
            except (urllib.error.URLError, TimeoutError, OSError, ValueError, json.JSONDecodeError) as exc:
                last_err = f"{mirror}: {type(exc).__name__}: {exc}"[:200]
            if attempt + 1 < attempts and retry_delay_s > 0:
                time.sleep(retry_delay_s)

    return None, {
        "osm_mirror": None,
        "osm_ms": round((time.perf_counter() - t0) * 1000),
        "osm_error": last_err,
    }


def point_in_ring(x: float, y: float, ring: list) -> bool:
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-12) + xi:
            inside = not inside
        j = i
    return inside


def covers(geom: dict, box: tuple) -> int:
    s, w, n, e = box
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    corners = [(w, s), (e, s), (e, n), (w, n), ((w + e) / 2, (s + n) / 2)]
    return sum(any(point_in_ring(x, y, p[0]) for p in polys) for x, y in corners)


def find_scene(box: tuple) -> tuple[dict | None, float, int]:
    s, w, n, e = box
    end = datetime.now(timezone.utc)
    start = end - timedelta(days=14)
    t = time.perf_counter()
    res = http_json(
        STAC,
        {
            "collections": ["sentinel-1-grd"],
            "bbox": [w, s, e, n],
            "datetime": f"{start:%Y-%m-%dT%H:%M:%SZ}/{end:%Y-%m-%dT%H:%M:%SZ}",
            "query": {"sar:instrument_mode": {"eq": "IW"}},
            "sortby": [{"field": "datetime", "direction": "desc"}],
            "limit": 20,
        },
    )
    ms = (time.perf_counter() - t) * 1000
    feats = [f for f in res.get("features", []) if "vv" in f.get("assets", {})]
    full = [f for f in feats if covers(f["geometry"], box) == 5]
    pick = (full or feats or [None])[0]
    return pick, ms, len(feats)


def _download_if_missing(url: str, cache: Path) -> None:
    if cache.exists():
        return
    cache.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        cache.write_bytes(r.read())


def load_land(
    box: tuple[float, float, float, float],
    *,
    ne_cache_dir: Path = Path("out"),
    fetch_osm_fn=None,
    osm_buffer_m: float = OSM_PIER_BUFFER_M,
) -> tuple[np.ndarray, float, dict]:
    """Builds the union of Natural Earth 10 m (+555 m buffer) and OSM Overpass coastlines,
    islands, piers, breakwaters, and coastal port zones (+osm_buffer_m), falling back honestly
    to Natural Earth 10 m when Overpass is unavailable."""
    s, w, n, e = box
    t = time.perf_counter()
    ne_polys: list[list] = []
    for url in NE:
        cache = ne_cache_dir / Path(url).name
        _download_if_missing(url, cache)
        gj = json.loads(cache.read_text(encoding="utf-8"))
        for f in gj["features"]:
            g = f["geometry"]
            polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
            for p in polys:
                xs = [c[0] for c in p[0]]
                ys = [c[1] for c in p[0]]
                if max(xs) >= w - 0.05 and min(xs) <= e + 0.05 and max(ys) >= s - 0.05 and min(ys) <= n + 0.05:
                    ne_polys.append(p)

    h = max(1, int(np.ceil((n - s) / LAND_RES)))
    wd = max(1, int(np.ceil((e - w) / LAND_RES)))
    ne_raw = np.zeros((h, wd), dtype=bool)
    if ne_polys:
        try:
            from rasterio import features
            from rasterio.transform import from_origin

            shapes = [({"type": "Polygon", "coordinates": p}, 1) for p in ne_polys]
            ne_raw = (
                features.rasterize(
                    shapes,
                    out_shape=(h, wd),
                    transform=from_origin(w, n, LAND_RES, LAND_RES),
                    fill=0,
                    dtype="uint8",
                )
                > 0
            )
        except ImportError:
            ne_raw = rasterize_geojson_polygons(ne_polys, box, LAND_RES, shape=(h, wd))

    osm_geoms, osm_diag = (fetch_osm_fn or fetch_osm_coast_features)(box)
    land, meta = build_combined_land_mask(
        box,
        ne_raw,
        osm_geoms,
        res_deg=LAND_RES,
        ne_buffer_m=NE_LAND_BUFFER_M,
        osm_buffer_m=osm_buffer_m,
    )
    meta.update(osm_diag)
    return land, (time.perf_counter() - t) * 1000, meta


def quicklook(
    dn: np.ndarray,
    valid: np.ndarray,
    land: np.ndarray,
    dets: list[dict],
    dropped_azimuth: list[dict] | None = None,
) -> bytes:
    stride = max(1, int(np.ceil(max(dn.shape) / 1400)))
    lg = np.log10(dn.astype(np.float64) + 1.0)
    v = lg[valid]
    lo, hi = (np.percentile(v, 2), np.percentile(v, 98)) if v.size else (0.0, 1.0)
    g = np.clip((lg - lo) / max(hi - lo, 1e-6) * 255, 0, 255).astype(np.uint8)
    rgb = np.stack([g, g, g], -1)
    rgb[land] = (rgb[land] * np.array([0.35, 0.55, 0.35])).astype(np.uint8)

    def draw_box(r: int, c: int, color: tuple[int, int, int]) -> None:
        rgb[max(0, r - 4) : r + 5, max(0, c - 4) : max(0, c - 2)] = color
        rgb[max(0, r - 4) : r + 5, c + 3 : c + 5] = color
        rgb[max(0, r - 4) : max(0, r - 2), max(0, c - 4) : c + 5] = color
        rgb[r + 3 : r + 5, max(0, c - 4) : c + 5] = color

    for d in dropped_azimuth or []:
        r, c = d["_rc"]
        draw_box(r, c, (0, 185, 225))
    for d in dets:
        r, c = d["_rc"]
        draw_box(r, c, (255, 40, 40))
    return png_bytes(np.ascontiguousarray(rgb[::stride, ::stride]))


def run_area(name: str, box: tuple, token: str, ais_origins: list[dict]) -> tuple[dict, dict | None]:
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.windows import Window

    out: dict = {"area": name, "bbox_swne": box}
    s, w, n, e = box
    item, stac_ms, n_items = find_scene(box)
    out.update(stac_ms=round(stac_ms), scenes_14d=n_items)
    if item is None:
        out["error"] = "no IW GRD scene in the last 14 days"
        return out, None
    out.update(scene=item["id"], scene_utc=item["properties"]["datetime"], corners_covered_of_5=covers(item["geometry"], box))
    href = item["assets"]["vv"]["href"] + "?" + token

    t0 = time.perf_counter()
    with rasterio.open(href) as src:
        open_ms = (time.perf_counter() - t0) * 1000
        gcps, _crs = src.gcps
        gc = np.array([[g.col, g.row, g.x, g.y] for g in gcps])
        inv_c = fit_poly2(gc[:, 2], gc[:, 3], gc[:, 0])
        inv_r = fit_poly2(gc[:, 2], gc[:, 3], gc[:, 1])
        lons = np.array([w, e, e, w])
        lats = np.array([s, s, n, n])
        cc = eval_poly2(inv_c, lons, lats)
        rr = eval_poly2(inv_r, lons, lats)
        pad = 200
        c0 = int(max(0, np.floor(cc.min()) - pad))
        r0 = int(max(0, np.floor(rr.min()) - pad))
        c1 = int(min(src.width, np.ceil(cc.max()) + pad))
        r1 = int(min(src.height, np.ceil(rr.max()) + pad))
        if c1 <= c0 or r1 <= r0:
            out["error"] = "area falls outside the scene raster"
            return out, None
        wh, ww = (r1 - r0) // DECIMATE, (c1 - c0) // DECIMATE
        t1 = time.perf_counter()
        dn = src.read(1, window=Window(c0, r0, c1 - c0, r1 - r0), out_shape=(wh, ww), resampling=Resampling.average)
        read_ms = (time.perf_counter() - t1) * 1000
        out.update(
            open_ms=round(open_ms),
            read_ms=round(read_ms),
            scene_px=[src.height, src.width],
            window_px_full_res=[r1 - r0, c1 - c0],
            window_px_read=[wh, ww],
            window_mb_uint16_full_res=round((r1 - r0) * (c1 - c0) * 2 / 1e6, 1),
            overviews=src.overviews(1),
        )

    jj, ii = np.meshgrid(np.arange(ww), np.arange(wh))
    cols = (c0 + (jj + 0.5) * DECIMATE).ravel()
    rows = (r0 + (ii + 0.5) * DECIMATE).ravel()
    grid = gcp_grid(gc)
    if grid is not None:
        gcols, grows, glon, glat = grid
        lon = bilinear(gcols, grows, glon, cols, rows).reshape(wh, ww)
        lat = bilinear(gcols, grows, glat, cols, rows).reshape(wh, ww)
        out["geolocation"] = f"bilinear on the {len(grows)} x {len(gcols)} GCP grid"
    else:
        near = (gc[:, 0] >= c0 - 3000) & (gc[:, 0] <= c1 + 3000) & (gc[:, 1] >= r0 - 3000) & (gc[:, 1] <= r1 + 3000)
        g2 = gc[near] if near.sum() >= 9 else gc
        lon = eval_poly2(fit_poly2(g2[:, 0], g2[:, 1], g2[:, 2]), cols, rows).reshape(wh, ww)
        lat = eval_poly2(fit_poly2(g2[:, 0], g2[:, 1], g2[:, 3]), cols, rows).reshape(wh, ww)
        out["geolocation"] = "second-order polynomial fit to nearby GCPs (GCPs not on a full grid)"
    inside = (lon >= w) & (lon <= e) & (lat >= s) & (lat <= n)

    land_grid, land_ms, mask_meta = load_land(box)
    li = np.clip(((n - lat) / LAND_RES).astype(int), 0, land_grid.shape[0] - 1)
    lj = np.clip(((lon - w) / LAND_RES).astype(int), 0, land_grid.shape[1] - 1)
    land = land_grid[li, lj] & inside
    valid = inside & ~land & (dn > 0)
    out.update(
        land_mask_ms=round(land_ms),
        land_mask_source=mask_meta["land_mask_source"],
        osm_feature_count=mask_meta["osm_feature_count"],
        osm_mirror=mask_meta.get("osm_mirror"),
        osm_ms=mask_meta.get("osm_ms"),
        osm_error=mask_meta.get("osm_error"),
        sea_px=int(valid.sum()),
        sea_km2=round(float(valid.sum()) * (DECIMATE * 10) ** 2 / 1e6, 1),
    )

    t2 = time.perf_counter()
    inten = dn.astype(np.float64) ** 2
    hits = ca_cfar(inten, valid, GUARD, BACKGROUND, K)
    cfar_ms = (time.perf_counter() - t2) * 1000
    t3 = time.perf_counter()
    comps = label(hits)
    label_ms = (time.perf_counter() - t3) * 1000
    kept = [c for c in comps if MIN_PX <= len(c) <= MAX_PX]
    raw_dets = []
    for c in kept:
        r = int(round(np.mean([p[0] for p in c])))
        cl = int(round(np.mean([p[1] for p in c])))
        raw_dets.append(
            {
                "_rc": (r, cl),
                "lon": round(float(lon[r, cl]), 5),
                "lat": round(float(lat[r, cl]), 5),
                "size_px_20m": len(c),
                "peak_dn": int(max(dn[p] for p in c)),
            }
        )

    dets, dropped_azimuth = suppress_azimuth_ambiguities(
        raw_dets,
        min_streak=AZIMUTH_MIN_STREAK,
        col_tol_px=AZIMUTH_COL_TOL_PX,
        max_gap_px=AZIMUTH_MAX_GAP_PX,
        land_mask=land,
        require_land_in_band=True,
    )

    out.update(
        cfar_ms=round(cfar_ms),
        label_ms=round(label_ms),
        hit_px=int(hits.sum()),
        objects_all=len(comps),
        objects_single_px_dropped=sum(1 for c in comps if len(c) < MIN_PX),
        objects_too_big_dropped=sum(1 for c in comps if len(c) > MAX_PX),
        azimuth_ambiguities_dropped=len(dropped_azimuth),
        detections=len(dets),
        detections_per_100km2=round(len(dets) / max(out["sea_km2"], 1e-6) * 100, 2),
    )

    ais_checked = False
    if ais_origins:
        scene_ms = datetime.fromisoformat(out["scene_utc"].replace("Z", "+00:00")).timestamp() * 1000

        def on_sea(la: float, lo: float) -> bool:
            return not land_grid[
                min(max(0, int((n - la) / LAND_RES)), land_grid.shape[0] - 1),
                min(max(0, int((lo - w) / LAND_RES)), land_grid.shape[1] - 1),
            ]

        ref, counts = ais_reference(ais_origins, box, scene_ms, on_sea)
        matched_ais_idx, matched_det_idx = match_ais_indices([(d["lat"], d["lon"]) for d in dets], ref)
        matched_ais, matched_dets = len(matched_ais_idx), len(matched_det_idx)
        ais_checked = len(ref) > 0
        if ais_checked:
            for j, d in enumerate(dets):
                d["ais_matched"] = j in matched_det_idx
        out.update(counts)
        out.update(
            ais_reference_ships=len(ref),
            ais_ships_with_detection=matched_ais,
            detections_with_ais_ship=matched_dets,
            recall_vs_ais_pct=round(100 * matched_ais / len(ref), 1) if ref else None,
            detections_matched_pct=round(100 * matched_dets / len(dets), 1) if dets else None,
        )
    else:
        out["ais_match"] = "no AIS state for this run"

    Path("out", f"s1-{name}.png").write_bytes(quicklook(dn, valid, land, dets, dropped_azimuth))

    features = [
        {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [d["lon"], d["lat"]]},
            "properties": {
                "label_tr": GHOST_LIGHT_LABEL_TR,
                "label_en": GHOST_LIGHT_LABEL_EN,
                **{k: v for k, v in d.items() if not k.startswith("_") and k not in ("lon", "lat")},
            },
        }
        for d in dets
    ]

    Path("out", f"s1-{name}.geojson").write_text(
        json.dumps(
            {
                "type": "FeatureCollection",
                "properties": {
                    "area": name,
                    "scene": item["id"],
                    "scene_utc": out["scene_utc"],
                    "credit": COPERNICUS_SENTINEL_CREDIT,
                    "ais_checked": ais_checked,
                    "land_mask_source": mask_meta["land_mask_source"],
                    "osm_feature_count": mask_meta["osm_feature_count"],
                    "azimuth_ambiguities_dropped": len(dropped_azimuth),
                },
                "features": features,
            }
        ),
        encoding="utf-8",
    )

    pack_area = {
        "area": name,
        "scene": item["id"],
        "scene_utc": out["scene_utc"],
        "credit": COPERNICUS_SENTINEL_CREDIT,
        "ais_checked": ais_checked,
        "land_mask_source": mask_meta["land_mask_source"],
        "osm_feature_count": mask_meta["osm_feature_count"],
        "azimuth_ambiguities_dropped": len(dropped_azimuth),
        "features": features,
    }
    return out, pack_area


def main() -> int:
    os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
    os.environ.setdefault("CPL_VSIL_CURL_ALLOWED_EXTENSIONS", ".tif,.tiff")
    os.environ.setdefault("GDAL_HTTP_MULTIRANGE", "YES")
    os.environ.setdefault("GDAL_HTTP_MERGE_CONSECUTIVE_RANGES", "YES")
    os.environ.setdefault("VSI_CACHE", "TRUE")
    Path("out").mkdir(exist_ok=True)
    started = time.perf_counter()
    t = time.perf_counter()
    token = http_json(TOKEN)["token"]
    run_utc = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    summary: dict = {
        "run_utc": run_utc,
        "token_ms": round((time.perf_counter() - t) * 1000),
        "params": {
            "decimate": DECIMATE,
            "guard_px": GUARD,
            "background_px": BACKGROUND,
            "k_sigma": K,
            "min_px": MIN_PX,
            "max_px": MAX_PX,
            "land_res_deg": LAND_RES,
            "ne_land_buffer_m": int(NE_LAND_BUFFER_M),
            "osm_pier_buffer_m": int(OSM_PIER_BUFFER_M),
            "azimuth_min_streak": AZIMUTH_MIN_STREAK,
            "azimuth_col_tol_px": AZIMUTH_COL_TOL_PX,
            "azimuth_max_gap_px": AZIMUTH_MAX_GAP_PX,
        },
        "areas": [],
    }
    ais_origins = load_ais_state()
    summary["ais_state_fixes"] = len(ais_origins)
    summary["params"].update(
        ais_window_min=AIS_WINDOW_MIN,
        moving_max_dt_min=MOVING_MAX_DT_MIN,
        radius_stationary_m=RADIUS_STATIONARY_M,
        radius_moving_m=RADIUS_MOVING_M,
    )
    pack_areas: list[dict] = []
    for name, box in AREAS.items():
        t = time.perf_counter()
        try:
            r, pack_area = run_area(name, box, token, ais_origins)
            if pack_area is not None:
                pack_areas.append(pack_area)
        except Exception as exc:  # report and go on to the next area
            r = {"area": name, "error": f"{type(exc).__name__}: {exc}"[:400]}
        r["area_total_ms"] = round((time.perf_counter() - t) * 1000)
        summary["areas"].append(r)
        print(json.dumps(r), flush=True)

    pack = build_ghost_lights_pack(pack_areas, fetched_at_utc=run_utc)
    pack_written = False
    if pack["status"] == "ok" and len(pack["data"]["areas"]) > 0:
        tmp_path = Path("out", "sentinel1_ghost_lights.json.tmp")
        final_path = Path("out", "sentinel1_ghost_lights.json")
        tmp_path.write_text(json.dumps(pack, separators=(",", ":")), encoding="utf-8")
        os.replace(tmp_path, final_path)
        pack_written = True

    summary["pack_written"] = pack_written
    summary["pack_sha256"] = pack["sha256"]
    summary["land_mask_source"] = pack["land_mask_source"]
    summary["osm_feature_count"] = pack["osm_feature_count"]
    summary["azimuth_ambiguities_dropped"] = pack["azimuth_ambiguities_dropped"]
    summary["hand_checked_false_alarm_pct"] = None
    summary["total_ms"] = round((time.perf_counter() - started) * 1000)
    Path("out", "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print("JSON_SUMMARY " + json.dumps(summary), flush=True)
    return 0 if pack_written else 1


if __name__ == "__main__":
    sys.exit(main())
