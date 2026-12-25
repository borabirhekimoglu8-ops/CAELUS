"""Pure parts of the Sentinel-1 bright-object-at-sea CFAR pipeline (Phase 10 / Paket N).

Uses Python stdlib + numpy only so all CFAR, OSM coastline/island/pier rasterization,
SAR azimuth-ambiguity suppression, AIS matching, and pack serialization logic is 100%
unit-testable without network access or GDAL/rasterio.
"""

from __future__ import annotations

import hashlib
import json
import struct
import zlib
from datetime import datetime, timezone

import numpy as np

COPERNICUS_SENTINEL_CREDIT = "Contains modified Copernicus Sentinel data 2026"
OSM_ATTRIBUTION = "OpenStreetMap contributors (ODbL)"
GHOST_LIGHT_LABEL_TR = "denizde parlak cisim"
GHOST_LIGHT_LABEL_EN = "bright object at sea"

# Public keyless EU/Western Overpass endpoints (polite User-Agent, short timeout, fallback chain).
OSM_OVERPASS_MIRRORS: tuple[str, ...] = (
    "https://overpass-api.de/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
)


def box_sum(a: np.ndarray, size: int) -> np.ndarray:
    """Sum over a size x size box centred on every pixel (edges padded by reflection)."""
    r = size // 2
    p = np.pad(a, r + 1, mode="reflect").astype(np.float64)
    c = p.cumsum(0).cumsum(1)
    h, w = a.shape
    y0, x0 = 0, 0
    y1, x1 = size, size
    s = (
        c[y1 : y1 + h, x1 : x1 + w]
        - c[y0 : y0 + h, x1 : x1 + w]
        - c[y1 : y1 + h, x0 : x0 + w]
        + c[y0 : y0 + h, x0 : x0 + w]
    )
    return s


def ca_cfar(intensity: np.ndarray, valid: np.ndarray, guard: int, background: int, k: float) -> np.ndarray:
    """Two-parameter cell-averaging CFAR. A pixel is a detection when it exceeds the mean of its
    background ring by k standard deviations. Pixels that are not valid (land, no data) are left
    out of the background statistics and are never detections."""
    v = valid.astype(np.float64)
    i = np.where(valid, intensity, 0.0).astype(np.float64)
    n_bg = box_sum(v, background) - box_sum(v, guard)
    s1 = box_sum(i, background) - box_sum(i, guard)
    s2 = box_sum(i * i, background) - box_sum(i * i, guard)
    with np.errstate(invalid="ignore", divide="ignore"):
        mu = s1 / n_bg
        var = np.maximum(s2 / n_bg - mu * mu, 0.0)
        z = (i - mu) / np.sqrt(var)
    min_bg = 0.5 * (background * background - guard * guard)
    return valid & (n_bg >= min_bg) & np.isfinite(z) & (z > k)


def label(mask: np.ndarray) -> list[list[tuple[int, int]]]:
    """8-connected components of a boolean mask, as lists of (row, col)."""
    pts = np.argwhere(mask)
    if len(pts) == 0:
        return []
    idx = {(int(r), int(c)): n for n, (r, c) in enumerate(pts)}
    parent = list(range(len(pts)))

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for n, (r, c) in enumerate(pts):
        for dr, dc in ((0, 1), (1, -1), (1, 0), (1, 1)):
            m = idx.get((int(r) + dr, int(c) + dc))
            if m is not None:
                a, b = find(n), find(m)
                if a != b:
                    parent[b] = a
    groups: dict[int, list[tuple[int, int]]] = {}
    for n, (r, c) in enumerate(pts):
        groups.setdefault(find(n), []).append((int(r), int(c)))
    return list(groups.values())


def poly2_terms(x: np.ndarray, y: np.ndarray) -> np.ndarray:
    return np.stack([np.ones_like(x), x, y, x * x, x * y, y * y], axis=-1)


def fit_poly2(x: np.ndarray, y: np.ndarray, z: np.ndarray) -> np.ndarray:
    coef, *_ = np.linalg.lstsq(poly2_terms(x.astype(float), y.astype(float)), z.astype(float), rcond=None)
    return coef


def eval_poly2(coef: np.ndarray, x: np.ndarray, y: np.ndarray) -> np.ndarray:
    return poly2_terms(np.asarray(x, float), np.asarray(y, float)) @ coef


def dilate_rect(mask: np.ndarray, ry: int, rx: int) -> np.ndarray:
    """Rectangular dilation by ry pixels vertically and rx pixels horizontally (exact O(H*W))."""
    ry = max(0, int(ry))
    rx = max(0, int(rx))
    if ry == 0 and rx == 0:
        return mask.astype(bool, copy=True)
    h, w = mask.shape
    if h == 0 or w == 0:
        return mask.astype(bool, copy=True)
    p = np.pad(mask.astype(np.int32), ((ry + 1, ry), (rx + 1, rx)), mode="constant", constant_values=0)
    c = p.cumsum(0).cumsum(1)
    wy, wx = 2 * ry + 1, 2 * rx + 1
    s = c[wy : wy + h, wx : wx + w] - c[0:h, wx : wx + w] - c[wy : wy + h, 0:w] + c[0:h, 0:w]
    return s > 0


def dilate(mask: np.ndarray, r: int) -> np.ndarray:
    """Square dilation by r pixels."""
    return dilate_rect(mask, r, r)


def meters_to_grid_px(buffer_m: float, res_deg: float, mid_lat: float) -> tuple[int, int]:
    """Converts a buffer in metres into (row_px, col_px) radii on a geographic grid at mid_lat."""
    if buffer_m <= 0 or res_deg <= 0:
        return 0, 0
    m_per_lat_px = res_deg * 111_320.0
    m_per_lon_px = res_deg * 111_320.0 * max(float(np.cos(np.deg2rad(mid_lat))), 0.1)
    ry = max(1, int(round(buffer_m / m_per_lat_px)))
    rx = max(1, int(round(buffer_m / m_per_lon_px)))
    return ry, rx


def png_bytes(rgb: np.ndarray) -> bytes:
    """Encodes an H x W x 3 uint8 array as PNG with the standard library only."""
    h, w, _ = rgb.shape
    raw = b"".join(b"\x00" + rgb[y].tobytes() for y in range(h))

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw, 6))
        + chunk(b"IEND", b"")
    )


def gcp_grid(gc: np.ndarray):
    """GRD GCPs sit on a regular row/col grid. Returns (cols, rows, lon_grid, lat_grid), or None
    when they do not form a full grid."""
    cols = np.unique(gc[:, 0])
    rows = np.unique(gc[:, 1])
    if len(cols) * len(rows) != len(gc) or len(cols) < 2 or len(rows) < 2:
        return None
    lon = np.full((len(rows), len(cols)), np.nan)
    lat = np.full((len(rows), len(cols)), np.nan)
    ci = np.searchsorted(cols, gc[:, 0])
    ri = np.searchsorted(rows, gc[:, 1])
    lon[ri, ci] = gc[:, 2]
    lat[ri, ci] = gc[:, 3]
    if np.isnan(lon).any():
        return None
    return cols, rows, lon, lat


def bilinear(cols: np.ndarray, rows: np.ndarray, grid: np.ndarray, col: np.ndarray, row: np.ndarray) -> np.ndarray:
    """Bilinear interpolation of grid (rows x cols) at fractional (col, row), extrapolating at the edges."""
    j = np.clip(np.searchsorted(cols, col) - 1, 0, len(cols) - 2)
    i = np.clip(np.searchsorted(rows, row) - 1, 0, len(rows) - 2)
    tx = (col - cols[j]) / (cols[j + 1] - cols[j])
    ty = (row - rows[i]) / (rows[i + 1] - rows[i])
    return (
        grid[i, j] * (1 - tx) * (1 - ty)
        + grid[i, j + 1] * tx * (1 - ty)
        + grid[i + 1, j] * (1 - tx) * ty
        + grid[i + 1, j + 1] * tx * ty
    )


def match_ais_indices(dets: list[tuple[float, float]], ais: list[tuple[float, float, float]]) -> tuple[set[int], set[int]]:
    """Greedy nearest 1-to-1 matching. dets: (lat, lon). ais: (lat, lon, radius_m).
    Returns (matched_ais_indices, matched_det_indices)."""
    if not dets or not ais:
        return set(), set()
    d = np.array(dets, dtype=np.float64)
    pairs = []
    for k, (la, lo, rad) in enumerate(ais):
        dist = np.hypot((d[:, 0] - la) * 111_320.0, (d[:, 1] - lo) * 111_320.0 * np.cos(np.deg2rad(la)))
        for j in np.nonzero(dist <= rad)[0]:
            pairs.append((float(dist[j]), k, int(j)))
    pairs.sort()
    used_a: set[int] = set()
    used_d: set[int] = set()
    for _, k, j in pairs:
        if k not in used_a and j not in used_d:
            used_a.add(k)
            used_d.add(j)
    return used_a, used_d


def match_ais(dets: list[tuple[float, float]], ais: list[tuple[float, float, float]]) -> tuple[int, int]:
    """Greedy nearest matching. dets: (lat, lon). ais: (lat, lon, radius_m). Returns
    (AIS ships with a detection inside their radius, detections used)."""
    used_a, used_d = match_ais_indices(dets, ais)
    return len(used_a), len(used_d)


# ---------------------------------------------------------------------------
# High-resolution OSM Overpass coastline / island / pier / breakwater masking
# ---------------------------------------------------------------------------


def build_overpass_coast_query(box: tuple[float, float, float, float], timeout_s: int = 25, pad_deg: float = 0.01) -> str:
    """Builds a compact keyless Overpass QL query for coastlines, islands, islets, piers,
    breakwaters, groynes, quays, harbours, and coastal port/industrial zones in (s, w, n, e)."""
    s, w, n, e = box
    s0 = max(-90.0, s - pad_deg)
    n0 = min(90.0, n + pad_deg)
    w0 = max(-180.0, w - pad_deg)
    e0 = min(180.0, e + pad_deg)
    t = max(5, int(timeout_s))
    return (
        f"[out:json][timeout:{t}][bbox:{s0:.5f},{w0:.5f},{n0:.5f},{e0:.5f}];\n"
        'way["natural"="coastline"]->.coast;\n'
        "(\n"
        "  .coast;\n"
        '  node["place"~"^(island|islet)$"];\n'
        '  way["place"~"^(island|islet)$"];\n'
        '  relation["place"~"^(island|islet)$"];\n'
        '  way["man_made"~"^(pier|breakwater|groyne|quay)$"];\n'
        '  relation["man_made"~"^(pier|breakwater|groyne|quay)$"];\n'
        '  way["harbour"="yes"];\n'
        '  relation["harbour"="yes"];\n'
        '  way["landuse"~"^(port|industrial)$"](around.coast:250);\n'
        '  relation["landuse"~"^(port|industrial)$"](around.coast:250);\n'
        ");\n"
        "out geom qt;\n"
    )


def _coords_from_geom(raw_geom: list | None) -> list[tuple[float, float]]:
    pts: list[tuple[float, float]] = []
    if not isinstance(raw_geom, list):
        return pts
    for g in raw_geom:
        if not isinstance(g, dict):
            continue
        lon = g.get("lon")
        lat = g.get("lat")
        if isinstance(lon, (int, float)) and isinstance(lat, (int, float)) and np.isfinite(lon) and np.isfinite(lat):
            pts.append((float(lon), float(lat)))
    return pts


def _is_closed_ring(pts: list[tuple[float, float]], eps: float = 1e-7) -> bool:
    return len(pts) >= 4 and abs(pts[0][0] - pts[-1][0]) <= eps and abs(pts[0][1] - pts[-1][1]) <= eps


def _pt_key(pt: tuple[float, float]) -> tuple[int, int]:
    return (int(round(pt[0] * 1e6)), int(round(pt[1] * 1e6)))


def _stitch_ways(
    ways: list[list[tuple[float, float]]],
    *,
    allow_reverse: bool = True,
) -> tuple[list[list[tuple[float, float]]], list[list[tuple[float, float]]]]:
    """Stitches open coordinate sequences sharing endpoints into closed rings and remaining polylines."""
    closed: list[list[tuple[float, float]]] = []
    pending: list[list[tuple[float, float]]] = []
    for w in ways:
        if len(w) < 2:
            continue
        if _is_closed_ring(w):
            closed.append(w)
        else:
            pending.append(list(w))

    open_chains: list[list[tuple[float, float]]] = []
    while pending:
        chain = pending.pop(0)
        progressed = True
        while progressed:
            progressed = False
            if _is_closed_ring(chain):
                break
            head_k = _pt_key(chain[0])
            tail_k = _pt_key(chain[-1])
            for i, cand in enumerate(pending):
                ck0 = _pt_key(cand[0])
                ck1 = _pt_key(cand[-1])
                if ck0 == tail_k:
                    chain.extend(cand[1:])
                    pending.pop(i)
                    progressed = True
                    break
                if ck1 == head_k:
                    chain = cand[:-1] + chain
                    pending.pop(i)
                    progressed = True
                    break
                if allow_reverse and ck1 == tail_k:
                    chain.extend(list(reversed(cand[:-1])))
                    pending.pop(i)
                    progressed = True
                    break
                if allow_reverse and ck0 == head_k:
                    chain = list(reversed(cand[1:])) + chain
                    pending.pop(i)
                    progressed = True
                    break
        if _is_closed_ring(chain):
            closed.append(chain)
        else:
            open_chains.append(chain)
    return closed, open_chains


def _is_water_only_feature(tags: dict) -> bool:
    """Avoid masking open-water harbour basins accidentally tagged `natural=water` / `water=*`."""
    if tags.get("natural") == "water" or "water" in tags or "waterway" in tags:
        if "man_made" not in tags and "landuse" not in tags and tags.get("place") not in ("island", "islet"):
            return True
    return False


def extract_osm_geometries(overpass_json: dict) -> dict:
    """Parses Overpass `out geom` JSON into polygons `(outer, [holes])`, polylines, and island nodes."""
    elements = overpass_json.get("elements") if isinstance(overpass_json, dict) else None
    if not isinstance(elements, list):
        return {"polygons": [], "polylines": [], "points": [], "feature_count": 0}

    polygons: list[tuple[list[tuple[float, float]], list[list[tuple[float, float]]]]] = []
    polylines: list[list[tuple[float, float]]] = []
    points: list[tuple[float, float]] = []
    open_coastlines: list[list[tuple[float, float]]] = []
    feature_count = 0

    for el in elements:
        if not isinstance(el, dict):
            continue
        tags = el.get("tags") if isinstance(el.get("tags"), dict) else {}
        if _is_water_only_feature(tags):
            continue
        etype = el.get("type")

        if etype == "node":
            lon, lat = el.get("lon"), el.get("lat")
            if (
                tags.get("place") in ("island", "islet")
                and isinstance(lon, (int, float))
                and isinstance(lat, (int, float))
                and np.isfinite(lon)
                and np.isfinite(lat)
            ):
                points.append((float(lon), float(lat)))
                feature_count += 1
            continue

        if etype == "way":
            pts = _coords_from_geom(el.get("geometry"))
            if len(pts) < 2:
                continue
            feature_count += 1
            if _is_closed_ring(pts):
                polygons.append((pts, []))
            elif tags.get("natural") == "coastline":
                open_coastlines.append(pts)
            else:
                polylines.append(pts)
            continue

        if etype == "relation":
            members = el.get("members") if isinstance(el.get("members"), list) else []
            outer_ways: list[list[tuple[float, float]]] = []
            inner_ways: list[list[tuple[float, float]]] = []
            for m in members:
                if not isinstance(m, dict) or m.get("type") != "way":
                    continue
                pts = _coords_from_geom(m.get("geometry"))
                if len(pts) < 2:
                    continue
                if m.get("role") == "inner":
                    inner_ways.append(pts)
                else:
                    outer_ways.append(pts)
            if not outer_ways:
                continue
            feature_count += 1
            outer_rings, outer_open = _stitch_ways(outer_ways, allow_reverse=True)
            inner_rings, _ = _stitch_ways(inner_ways, allow_reverse=True)
            for ring in outer_rings:
                polygons.append((ring, inner_rings))
            for line in outer_open:
                polylines.append(line)

    if open_coastlines:
        # Coastline ways in OSM are oriented with land on the left; stitch head-to-tail for closed islands.
        coast_rings, coast_open = _stitch_ways(open_coastlines, allow_reverse=False)
        for ring in coast_rings:
            polygons.append((ring, []))
        for line in coast_open:
            polylines.append(line)

    return {
        "polygons": polygons,
        "polylines": polylines,
        "points": points,
        "feature_count": feature_count,
    }


def _rasterize_polyline(
    mask: np.ndarray,
    pts: list[tuple[float, float]],
    box: tuple[float, float, float, float],
    res_deg: float,
) -> None:
    """Draws a geographic polyline onto a boolean raster (row = (n - lat)/res, col = (lon - w)/res)."""
    if len(pts) < 2:
        return
    _s, w, n, _e = box
    h, w_px = mask.shape
    arr = np.asarray(pts, dtype=np.float64)
    xs = (arr[:, 0] - w) / res_deg
    ys = (n - arr[:, 1]) / res_deg
    for k in range(len(pts) - 1):
        x0, y0 = xs[k], ys[k]
        x1, y1 = xs[k + 1], ys[k + 1]
        if max(x0, x1) < -1 or min(x0, x1) > w_px or max(y0, y1) < -1 or min(y0, y1) > h:
            continue
        steps = max(1, int(np.ceil(max(abs(x1 - x0), abs(y1 - y0)) * 2.0)))
        t = np.linspace(0.0, 1.0, steps + 1)
        cc = np.floor(x0 + t * (x1 - x0)).astype(np.int64)
        rr = np.floor(y0 + t * (y1 - y0)).astype(np.int64)
        ok = (rr >= 0) & (rr < h) & (cc >= 0) & (cc < w_px)
        if np.any(ok):
            mask[rr[ok], cc[ok]] = True


def _fill_ring_onto(
    mask: np.ndarray,
    ring: list[tuple[float, float]],
    box: tuple[float, float, float, float],
    res_deg: float,
    *,
    value: bool = True,
    draw_outline: bool = True,
) -> None:
    """Bounding-box-local scanline fill of a closed lon/lat ring onto a boolean grid."""
    if len(ring) < 3:
        return
    _s, w, n, _e = box
    h, w_px = mask.shape
    arr = np.asarray(ring, dtype=np.float64)
    xs = (arr[:, 0] - w) / res_deg
    ys = (n - arr[:, 1]) / res_deg

    r_min = max(0, int(np.floor(ys.min())))
    r_max = min(h - 1, int(np.ceil(ys.max())))
    c_min = max(0, int(np.floor(xs.min())))
    c_max = min(w_px - 1, int(np.ceil(xs.max())))
    if r_min > r_max or c_min > c_max:
        return

    if draw_outline and value:
        _rasterize_polyline(mask, ring, box, res_deg)

    if len(xs) < 4 or abs(xs[0] - xs[-1]) > 1e-9 or abs(ys[0] - ys[-1]) > 1e-9:
        xs = np.append(xs, xs[0])
        ys = np.append(ys, ys[0])
    x0, y0 = xs[:-1], ys[:-1]
    x1, y1 = xs[1:], ys[1:]
    dy = y1 - y0

    for r in range(r_min, r_max + 1):
        y = r + 0.5
        cross = (y0 <= y) != (y1 <= y)
        if not np.any(cross):
            continue
        x_int = np.sort(x0[cross] + (y - y0[cross]) * (x1[cross] - x0[cross]) / dy[cross])
        for k in range(0, len(x_int) - 1, 2):
            xa = max(c_min, int(np.ceil(x_int[k] - 0.5)))
            xb = min(c_max, int(np.floor(x_int[k + 1] - 0.5)))
            if xa <= xb:
                mask[r, xa : xb + 1] = value


def rasterize_osm_geometries(
    geoms: dict,
    box: tuple[float, float, float, float],
    res_deg: float,
    shape: tuple[int, int] | None = None,
) -> np.ndarray:
    """Rasterizes parsed OSM polygons (outer minus holes), polylines, and island nodes."""
    s, w, n, e = box
    if shape is None:
        h = max(1, int(np.ceil((n - s) / res_deg)))
        w_px = max(1, int(np.ceil((e - w) / res_deg)))
    else:
        h, w_px = shape
    mask = np.zeros((h, w_px), dtype=bool)

    for outer, holes in geoms.get("polygons", []):
        if holes:
            local = np.zeros((h, w_px), dtype=bool)
            _fill_ring_onto(local, outer, box, res_deg, value=True, draw_outline=True)
            for hole in holes:
                _fill_ring_onto(local, hole, box, res_deg, value=False, draw_outline=False)
            mask |= local
        else:
            _fill_ring_onto(mask, outer, box, res_deg, value=True, draw_outline=True)

    for line in geoms.get("polylines", []):
        _rasterize_polyline(mask, line, box, res_deg)

    for lon, lat in geoms.get("points", []):
        r = int(np.floor((n - lat) / res_deg))
        c = int(np.floor((lon - w) / res_deg))
        if 0 <= r < h and 0 <= c < w_px:
            mask[r, c] = True

    return mask


def rasterize_geojson_polygons(
    polygons: list[list[list[tuple[float, float]]]],
    box: tuple[float, float, float, float],
    res_deg: float,
    shape: tuple[int, int] | None = None,
) -> np.ndarray:
    """Pure-numpy rasterizer for GeoJSON polygon coordinate lists `[outer, *holes]`."""
    s, w, n, e = box
    if shape is None:
        h = max(1, int(np.ceil((n - s) / res_deg)))
        w_px = max(1, int(np.ceil((e - w) / res_deg)))
    else:
        h, w_px = shape
    mask = np.zeros((h, w_px), dtype=bool)
    for rings in polygons:
        if not rings:
            continue
        outer = [(float(c[0]), float(c[1])) for c in rings[0]]
        holes = [[(float(c[0]), float(c[1])) for c in hole] for hole in rings[1:]]
        if holes:
            local = np.zeros((h, w_px), dtype=bool)
            _fill_ring_onto(local, outer, box, res_deg, value=True, draw_outline=True)
            for hole in holes:
                _fill_ring_onto(local, hole, box, res_deg, value=False, draw_outline=False)
            mask |= local
        else:
            _fill_ring_onto(mask, outer, box, res_deg, value=True, draw_outline=True)
    return mask


def build_combined_land_mask(
    box: tuple[float, float, float, float],
    ne_raw_mask: np.ndarray,
    osm_geoms: dict | None,
    *,
    res_deg: float = 0.0002,
    ne_buffer_m: float = 555.0,
    osm_buffer_m: float = 160.0,
) -> tuple[np.ndarray, dict]:
    """Combines Natural Earth 10m land (+ ne_buffer_m) with OSM coastlines/islands/piers/breakwaters
    (+ osm_buffer_m). Falls back honestly to Natural Earth 10m when `osm_geoms is None`."""
    s, _w, n, _e = box
    mid_lat = 0.5 * (s + n)
    ry_ne, rx_ne = meters_to_grid_px(ne_buffer_m, res_deg, mid_lat)
    ne_buffered = dilate_rect(ne_raw_mask.astype(bool), ry_ne, rx_ne)

    if osm_geoms is None:
        return ne_buffered, {
            "land_mask_source": "ne_10m_fallback",
            "osm_feature_count": 0,
            "ne_buffer_m": float(ne_buffer_m),
            "osm_buffer_m": 0.0,
        }

    osm_raw = rasterize_osm_geometries(osm_geoms, box, res_deg, shape=ne_raw_mask.shape)
    ry_osm, rx_osm = meters_to_grid_px(osm_buffer_m, res_deg, mid_lat)
    osm_buffered = dilate_rect(osm_raw, ry_osm, rx_osm)
    combined = ne_buffered | osm_buffered
    return combined, {
        "land_mask_source": "osm_overpass+ne_10m",
        "osm_feature_count": int(osm_geoms.get("feature_count", 0)),
        "ne_buffer_m": float(ne_buffer_m),
        "osm_buffer_m": float(osm_buffer_m),
    }


# ---------------------------------------------------------------------------
# SAR Azimuth Ambiguity Streak Suppression (deterministic geometric post-filter)
# ---------------------------------------------------------------------------


def _det_rc(d: dict) -> tuple[float, float]:
    rc = d.get("_rc")
    if rc is not None:
        return float(rc[0]), float(rc[1])
    return float(d["row"]), float(d["col"])


def _band_intersects_land(
    land_mask: np.ndarray,
    intercept_c: float,
    slope_dc_dr: float,
    margin_px: int,
) -> bool:
    h, w = land_mask.shape
    if h == 0 or w == 0:
        return False
    rows = np.arange(0, h, max(1, h // 512), dtype=np.float64)
    cols = np.rint(intercept_c + slope_dc_dr * rows).astype(np.int64)
    for r_f, c_center in zip(rows, cols):
        c0 = max(0, int(c_center) - margin_px)
        c1 = min(w, int(c_center) + margin_px + 1)
        if c0 < c1 and bool(land_mask[int(r_f), c0:c1].any()):
            return True
    return False


def suppress_azimuth_ambiguities(
    dets: list[dict],
    *,
    min_streak: int = 4,
    col_tol_px: float = 5.0,
    max_gap_px: float = 350.0,
    max_tilt_deg: float = 8.0,
    max_peak_dn: float | None = None,
    source_peak_ratio: float | None = 4.0,
    land_mask: np.ndarray | None = None,
    require_land_in_band: bool = False,
    land_col_margin_px: int = 8,
) -> tuple[list[dict], list[dict]]:
    """Detects and suppresses unnaturally collinear Sentinel-1 IW azimuth ambiguity streaks
    (>= min_streak detections aligned within a tight pixel column/azimuth band) while
    preserving isolated offshore vessels and dominant bright scatterers.

    Returns (kept_dets, dropped_dets). Never mutates caller dicts.
    """
    if len(dets) < min_streak:
        return list(dets), []

    coords = np.array([_det_rc(d) for d in dets], dtype=np.float64)
    rows = coords[:, 0]
    cols = coords[:, 1]
    peaks = np.array([float(d.get("peak_dn", 0.0) or 0.0) for d in dets], dtype=np.float64)

    # Deterministic small angle sweep centred on 0 deg (exact GRD azimuth column axis).
    if max_tilt_deg > 0:
        step = 2.0
        n_steps = int(np.floor(max_tilt_deg / step))
        angles_deg = [0.0]
        for s_idx in range(1, n_steps + 1):
            ang = min(max_tilt_deg, s_idx * step)
            angles_deg.extend([-ang, ang])
    else:
        angles_deg = [0.0]

    flagged: set[int] = set()
    window_width = 2.0 * float(col_tol_px)

    for ang_deg in angles_deg:
        rad = np.deg2rad(ang_deg)
        ca, sa = float(np.cos(rad)), float(np.sin(rad))
        u = cols * ca - rows * sa  # cross-track (range) projection
        v = rows * ca + cols * sa  # along-track (azimuth) projection

        order = np.argsort(u, kind="mergesort")
        u_sorted = u[order]
        n_pts = len(order)
        right = 0
        for left in range(n_pts):
            while right < n_pts and u_sorted[right] - u_sorted[left] <= window_width + 1e-9:
                right += 1
            if right - left < min_streak:
                continue

            band_idx = order[left:right]
            band_idx = band_idx[np.argsort(v[band_idx], kind="mergesort")]

            # Split band into contiguous along-track chains within max_gap_px.
            start = 0
            while start < len(band_idx):
                end = start + 1
                while end < len(band_idx) and (v[band_idx[end]] - v[band_idx[end - 1]]) <= max_gap_px:
                    end += 1
                chain = band_idx[start:end]
                start = end
                if len(chain) < min_streak:
                    continue

                # Fit c = a + b * r and verify tight azimuth collinearity.
                cr = rows[chain]
                cc = cols[chain]
                if float(cr.max() - cr.min()) < 1.0:
                    continue
                r_mean = float(cr.mean())
                c_mean = float(cc.mean())
                denom = float(np.sum((cr - r_mean) ** 2))
                slope = float(np.sum((cr - r_mean) * (cc - c_mean)) / denom) if denom > 1e-9 else 0.0
                intercept = c_mean - slope * r_mean
                tilt = abs(float(np.rad2deg(np.arctan(slope))))
                if tilt > max_tilt_deg + 1e-6:
                    continue
                perp_resid = np.abs(cc - (intercept + slope * cr)) / np.hypot(1.0, slope)
                if float(perp_resid.max()) > col_tol_px + 1e-6:
                    continue

                if require_land_in_band and land_mask is not None:
                    if not _band_intersects_land(land_mask, intercept, slope, land_col_margin_px):
                        continue

                # Eligible faint ghost candidates in this streak (preserve a dominant bright source ship).
                chain_peaks = peaks[chain]
                pos_peaks = chain_peaks[chain_peaks > 0]
                med_peak = float(np.median(pos_peaks)) if len(pos_peaks) > 0 else 0.0
                ghost_members: list[int] = []
                for idx_i in chain:
                    pk = peaks[idx_i]
                    if max_peak_dn is not None and pk > max_peak_dn:
                        continue
                    if source_peak_ratio is not None and med_peak > 0 and pk >= source_peak_ratio * med_peak:
                        continue
                    ghost_members.append(int(idx_i))

                if len(ghost_members) >= min_streak:
                    flagged.update(ghost_members)

    kept: list[dict] = []
    dropped: list[dict] = []
    for i, d in enumerate(dets):
        if i in flagged:
            item = dict(d)
            item["azimuth_ambiguity"] = True
            dropped.append(item)
        else:
            kept.append(d)
    return kept, dropped


# ---------------------------------------------------------------------------
# Combined Sentinel-1 Ghost Lights Pack Serializer (`sentinel1_ghost_lights.json`)
# ---------------------------------------------------------------------------


def build_ghost_lights_pack(
    area_entries: list[dict],
    *,
    fetched_at_utc: str | None = None,
) -> dict:
    """Builds the combined `sentinel1_ghost_lights.json` payload matching `parseGhostLightPack`
    in `src/world/data/ghostLights.ts`.

    Strictly non-accusatory (`denizde parlak cisim` / `bright object at sea`), deterministic
    SHA-256 over canonical `data`, never invents detections or `hand_checked_false_alarm_pct`.
    """
    ts = fetched_at_utc or datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    valid_areas: list[dict] = []
    osm_total = 0
    azimuth_total = 0
    mask_sources: set[str] = set()

    for entry in area_entries:
        if not isinstance(entry, dict) or entry.get("error"):
            continue
        scene = str(entry.get("scene") or "").strip()
        scene_utc = str(entry.get("scene_utc") or "").strip()
        area_name = str(entry.get("area") or "").strip()
        if not scene or not scene_utc or not area_name:
            continue

        credit = str(entry.get("credit") or COPERNICUS_SENTINEL_CREDIT).strip()
        ais_checked = bool(entry.get("ais_checked", False))
        mask_source = str(entry.get("land_mask_source") or "ne_10m_fallback")
        osm_count = int(entry.get("osm_feature_count") or 0)
        az_dropped = int(entry.get("azimuth_ambiguities_dropped") or 0)
        mask_sources.add(mask_source)
        osm_total += osm_count
        azimuth_total += az_dropped

        features: list[dict] = []
        for raw_f in entry.get("features") or []:
            if not isinstance(raw_f, dict):
                continue
            geom = raw_f.get("geometry")
            props = raw_f.get("properties") if isinstance(raw_f.get("properties"), dict) else {}
            if not isinstance(geom, dict) or geom.get("type") != "Point":
                continue
            coords = geom.get("coordinates")
            if not isinstance(coords, (list, tuple)) or len(coords) != 2:
                continue
            lon, lat = coords[0], coords[1]
            if not (isinstance(lon, (int, float)) and isinstance(lat, (int, float))):
                continue
            if not (np.isfinite(lon) and np.isfinite(lat) and -180.0 <= lon <= 180.0 and -90.0 <= lat <= 90.0):
                continue
            # Exclude pass-time AIS-matched vessels from the unmatched ghost-light pack.
            if props.get("ais_matched") is True:
                ais_checked = True
                continue

            clean_props: dict = {
                "label_tr": GHOST_LIGHT_LABEL_TR,
                "label_en": GHOST_LIGHT_LABEL_EN,
            }
            if props.get("size_px_20m") is not None:
                clean_props["size_px_20m"] = int(props["size_px_20m"])
            if props.get("peak_dn") is not None:
                clean_props["peak_dn"] = int(props["peak_dn"])
            if ais_checked or props.get("ais_matched") is False:
                clean_props["ais_matched"] = False

            features.append(
                {
                    "type": "Feature",
                    "geometry": {"type": "Point", "coordinates": [round(float(lon), 5), round(float(lat), 5)]},
                    "properties": clean_props,
                }
            )

        valid_areas.append(
            {
                "area": area_name,
                "scene": scene,
                "scene_utc": scene_utc,
                "credit": credit,
                "ais_checked": ais_checked,
                "land_mask_source": mask_source,
                "osm_feature_count": osm_count,
                "azimuth_ambiguities_dropped": az_dropped,
                "features": features,
            }
        )

    data = {"areas": valid_areas}
    canonical = json.dumps(data, sort_keys=True, separators=(",", ":")).encode("utf-8")
    digest = hashlib.sha256(canonical).hexdigest()

    if not valid_areas:
        return {
            "schema_version": 1,
            "status": "no_image",
            "reason": "NO_VALID_SCENES",
            "label_tr": GHOST_LIGHT_LABEL_TR,
            "label_en": GHOST_LIGHT_LABEL_EN,
            "not_live_tracking": True,
            "attribution": COPERNICUS_SENTINEL_CREDIT,
            "fetched_at_utc": ts,
            "land_mask_source": "ne_10m_fallback",
            "osm_feature_count": 0,
            "azimuth_ambiguities_dropped": 0,
            "hand_checked_false_alarm_pct": None,
            "sha256": digest,
            "data": data,
        }

    used_osm = any(src.startswith("osm_overpass") for src in mask_sources)
    if mask_sources == {"osm_overpass+ne_10m"}:
        combined_mask_source = "osm_overpass+ne_10m"
    elif not used_osm:
        combined_mask_source = "ne_10m_fallback"
    else:
        combined_mask_source = "osm_overpass+ne_10m_partial"

    attribution = (
        f"{COPERNICUS_SENTINEL_CREDIT}; Coastline/pier mask: {OSM_ATTRIBUTION} & Natural Earth"
        if used_osm
        else f"{COPERNICUS_SENTINEL_CREDIT}; Land mask: Natural Earth"
    )

    return {
        "schema_version": 1,
        "status": "ok",
        "label_tr": GHOST_LIGHT_LABEL_TR,
        "label_en": GHOST_LIGHT_LABEL_EN,
        "not_live_tracking": True,
        "attribution": attribution,
        "fetched_at_utc": ts,
        "land_mask_source": combined_mask_source,
        "osm_feature_count": osm_total,
        "azimuth_ambiguities_dropped": azimuth_total,
        "hand_checked_false_alarm_pct": None,
        "sha256": digest,
        "data": data,
    }
