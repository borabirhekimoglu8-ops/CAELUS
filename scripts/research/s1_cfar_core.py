"""Pure parts of the Sentinel-1 CFAR prototype (prompt 13, Track B). numpy only, so they are
unit-testable without network or GDAL."""

from __future__ import annotations

import struct
import zlib

import numpy as np


def box_sum(a: np.ndarray, size: int) -> np.ndarray:
    """Sum over a size x size box centred on every pixel (edges padded by reflection)."""
    r = size // 2
    p = np.pad(a, r + 1, mode="reflect").astype(np.float64)
    c = p.cumsum(0).cumsum(1)
    h, w = a.shape
    y0, x0 = 0, 0
    y1, x1 = size, size
    s = c[y1 : y1 + h, x1 : x1 + w] - c[y0 : y0 + h, x1 : x1 + w] - c[y1 : y1 + h, x0 : x0 + w] + c[y0 : y0 + h, x0 : x0 + w]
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


def dilate(mask: np.ndarray, r: int) -> np.ndarray:
    """Square dilation by r pixels."""
    out = mask.copy()
    h, w = mask.shape
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            ys, yd = (slice(dy, h), slice(0, h - dy)) if dy >= 0 else (slice(0, h + dy), slice(-dy, h))
            xs, xd = (slice(dx, w), slice(0, w - dx)) if dx >= 0 else (slice(0, w + dx), slice(-dx, w))
            out[yd, xd] |= mask[ys, xs]
    return out


def png_bytes(rgb: np.ndarray) -> bytes:
    """Encodes an H x W x 3 uint8 array as PNG with the standard library only."""
    h, w, _ = rgb.shape
    raw = b"".join(b"\x00" + rgb[y].tobytes() for y in range(h))

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b"")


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
    return (grid[i, j] * (1 - tx) * (1 - ty) + grid[i, j + 1] * tx * (1 - ty) + grid[i + 1, j] * (1 - tx) * ty + grid[i + 1, j + 1] * tx * ty)


def match_ais(dets: list[tuple[float, float]], ais: list[tuple[float, float, float]]) -> tuple[int, int]:
    """Greedy nearest matching. dets: (lat, lon). ais: (lat, lon, radius_m). Returns
    (AIS ships with a detection inside their radius, detections used)."""
    if not dets or not ais:
        return 0, 0
    d = np.array(dets)
    pairs = []
    for k, (la, lo, rad) in enumerate(ais):
        dist = np.hypot((d[:, 0] - la) * 111_320.0, (d[:, 1] - lo) * 111_320.0 * np.cos(np.deg2rad(la)))
        for j in np.nonzero(dist <= rad)[0]:
            pairs.append((float(dist[j]), k, int(j)))
    pairs.sort()
    used_a, used_d = set(), set()
    for _, k, j in pairs:
        if k not in used_a and j not in used_d:
            used_a.add(k)
            used_d.add(j)
    return len(used_a), len(used_d)
