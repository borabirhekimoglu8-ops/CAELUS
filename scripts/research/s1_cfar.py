"""Sentinel-1 dark vessel candidate prototype (prompt 13, Track B), measured run.

For each area: newest IW GRD scene from Microsoft Planetary Computer (keyless, anonymous SAS
token), read only the window over the area from the VV COG, mask land (Natural Earth 10 m, public
domain, buffered), run a two-parameter CA-CFAR and group hits into objects. Writes per area a
GeoJSON of detections and a PNG quicklook for a human hand check, and prints one JSON_SUMMARY line
with every timing and count. A detection is a bright object on the sea, not a confirmed vessel and
not a dark vessel: matching against AIS at the pass time is not part of this run.

Contains modified Copernicus Sentinel data 2026.
"""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from s1_cfar_core import bilinear, ca_cfar, dilate, eval_poly2, fit_poly2, gcp_grid, label, match_ais, png_bytes  # noqa: E402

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
LAND_RES = 0.0005  # degrees
LAND_BUFFER_PX = 10  # at LAND_RES: about 500 m
UA = {"User-Agent": "caelus-research-batch/1.0"}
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
    ref, counts = [], {"ais_ships_near_pass": len(best), "ais_stationary": 0, "ais_moving_used": 0, "ais_moving_skipped_time_gap": 0, "ais_outside_or_on_land": 0}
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


def load_land(box: tuple) -> tuple[np.ndarray, float]:
    from rasterio import features
    from rasterio.transform import from_origin

    s, w, n, e = box
    t = time.perf_counter()
    shapes = []
    for url in NE:
        cache = Path("out") / Path(url).name
        if not cache.exists():
            urllib.request.urlretrieve(url, cache)
        gj = json.loads(cache.read_text())
        for f in gj["features"]:
            g = f["geometry"]
            polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
            for p in polys:
                xs = [c[0] for c in p[0]]
                ys = [c[1] for c in p[0]]
                if max(xs) >= w - 0.05 and min(xs) <= e + 0.05 and max(ys) >= s - 0.05 and min(ys) <= n + 0.05:
                    shapes.append(({"type": "Polygon", "coordinates": p}, 1))
    h = int(np.ceil((n - s) / LAND_RES))
    wd = int(np.ceil((e - w) / LAND_RES))
    grid = np.zeros((h, wd), np.uint8)
    if shapes:
        grid = features.rasterize(shapes, out_shape=(h, wd), transform=from_origin(w, n, LAND_RES, LAND_RES), fill=0, dtype="uint8")
    land = dilate(grid.astype(bool), LAND_BUFFER_PX)
    return land, (time.perf_counter() - t) * 1000


def quicklook(dn: np.ndarray, valid: np.ndarray, land: np.ndarray, dets: list[dict]) -> bytes:
    stride = max(1, int(np.ceil(max(dn.shape) / 1400)))
    lg = np.log10(dn.astype(np.float64) + 1.0)
    v = lg[valid]
    lo, hi = (np.percentile(v, 2), np.percentile(v, 98)) if v.size else (0.0, 1.0)
    g = np.clip((lg - lo) / max(hi - lo, 1e-6) * 255, 0, 255).astype(np.uint8)
    rgb = np.stack([g, g, g], -1)
    rgb[land] = (rgb[land] * np.array([0.35, 0.55, 0.35])).astype(np.uint8)
    for d in dets:
        r, c = d["_rc"]
        rgb[max(0, r - 4) : r + 5, max(0, c - 4) : c - 2] = (255, 40, 40)
        rgb[max(0, r - 4) : r + 5, c + 3 : c + 5] = (255, 40, 40)
        rgb[max(0, r - 4) : r - 2, max(0, c - 4) : c + 5] = (255, 40, 40)
        rgb[r + 3 : r + 5, max(0, c - 4) : c + 5] = (255, 40, 40)
    return png_bytes(np.ascontiguousarray(rgb[::stride, ::stride]))


def run_area(name: str, box: tuple, token: str, ais_origins: list[dict]) -> dict:
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.windows import Window

    out: dict = {"area": name, "bbox_swne": box}
    s, w, n, e = box
    item, stac_ms, n_items = find_scene(box)
    out.update(stac_ms=round(stac_ms), scenes_14d=n_items)
    if item is None:
        out["error"] = "no IW GRD scene in the last 14 days"
        return out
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
            return out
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

    land_grid, land_ms = load_land(box)
    li = np.clip(((n - lat) / LAND_RES).astype(int), 0, land_grid.shape[0] - 1)
    lj = np.clip(((lon - w) / LAND_RES).astype(int), 0, land_grid.shape[1] - 1)
    land = land_grid[li, lj] & inside
    valid = inside & ~land & (dn > 0)
    out.update(land_mask_ms=round(land_ms), sea_px=int(valid.sum()), sea_km2=round(float(valid.sum()) * (DECIMATE * 10) ** 2 / 1e6, 1))

    t2 = time.perf_counter()
    inten = dn.astype(np.float64) ** 2
    hits = ca_cfar(inten, valid, GUARD, BACKGROUND, K)
    cfar_ms = (time.perf_counter() - t2) * 1000
    t3 = time.perf_counter()
    comps = label(hits)
    label_ms = (time.perf_counter() - t3) * 1000
    kept = [c for c in comps if MIN_PX <= len(c) <= MAX_PX]
    dets = []
    for c in kept:
        r = int(round(np.mean([p[0] for p in c])))
        cl = int(round(np.mean([p[1] for p in c])))
        dets.append(
            {
                "_rc": (r, cl),
                "lon": round(float(lon[r, cl]), 5),
                "lat": round(float(lat[r, cl]), 5),
                "size_px_20m": len(c),
                "peak_dn": int(max(dn[p] for p in c)),
            }
        )
    out.update(
        cfar_ms=round(cfar_ms),
        label_ms=round(label_ms),
        hit_px=int(hits.sum()),
        objects_all=len(comps),
        objects_single_px_dropped=sum(1 for c in comps if len(c) < MIN_PX),
        objects_too_big_dropped=sum(1 for c in comps if len(c) > MAX_PX),
        detections=len(dets),
        detections_per_100km2=round(len(dets) / max(out["sea_km2"], 1e-6) * 100, 2),
    )

    if ais_origins:
        scene_ms = datetime.fromisoformat(out["scene_utc"].replace("Z", "+00:00")).timestamp() * 1000

        def on_sea(la: float, lo: float) -> bool:
            return not land_grid[min(int((n - la) / LAND_RES), land_grid.shape[0] - 1), min(int((lo - w) / LAND_RES), land_grid.shape[1] - 1)]

        ref, counts = ais_reference(ais_origins, box, scene_ms, on_sea)
        matched_ais, matched_dets = match_ais([(d["lat"], d["lon"]) for d in dets], ref)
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

    Path("out", f"s1-{name}.png").write_bytes(quicklook(dn, valid, land, dets))
    Path("out", f"s1-{name}.geojson").write_text(
        json.dumps(
            {
                "type": "FeatureCollection",
                "properties": {"scene": item["id"], "scene_utc": out["scene_utc"], "credit": "Contains modified Copernicus Sentinel data 2026"},
                "features": [
                    {"type": "Feature", "geometry": {"type": "Point", "coordinates": [d["lon"], d["lat"]]}, "properties": {k: v for k, v in d.items() if not k.startswith("_")}}
                    for d in dets
                ],
            }
        )
    )
    return out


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
    summary: dict = {
        "run_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "token_ms": round((time.perf_counter() - t) * 1000),
        "params": {"decimate": DECIMATE, "guard_px": GUARD, "background_px": BACKGROUND, "k_sigma": K, "min_px": MIN_PX, "max_px": MAX_PX, "land_buffer_m": int(LAND_BUFFER_PX * LAND_RES * 111_000)},
        "areas": [],
    }
    ais_origins = load_ais_state()
    summary["ais_state_fixes"] = len(ais_origins)
    summary["params"].update(ais_window_min=AIS_WINDOW_MIN, moving_max_dt_min=MOVING_MAX_DT_MIN, radius_stationary_m=RADIUS_STATIONARY_M, radius_moving_m=RADIUS_MOVING_M)
    for name, box in AREAS.items():
        t = time.perf_counter()
        try:
            r = run_area(name, box, token, ais_origins)
        except Exception as exc:  # report and go on to the next area
            r = {"area": name, "error": f"{type(exc).__name__}: {exc}"[:400]}
        r["area_total_ms"] = round((time.perf_counter() - t) * 1000)
        summary["areas"].append(r)
        print(json.dumps(r), flush=True)
    summary["total_ms"] = round((time.perf_counter() - started) * 1000)
    Path("out", "summary.json").write_text(json.dumps(summary, indent=2))
    print("JSON_SUMMARY " + json.dumps(summary), flush=True)
    return 0 if any("detections" in a for a in summary["areas"]) else 1


if __name__ == "__main__":
    sys.exit(main())
