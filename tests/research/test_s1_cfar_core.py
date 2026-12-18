import sys
import zlib
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts" / "research"))
from s1_cfar_core import bilinear, box_sum, ca_cfar, dilate, eval_poly2, fit_poly2, gcp_grid, label, match_ais, png_bytes  # noqa: E402


def test_box_sum_matches_brute_force():
    rng = np.random.default_rng(1)
    a = rng.random((20, 23))
    s = box_sum(a, 5)
    p = np.pad(a, 2, mode="reflect")
    assert np.allclose(s[10, 11], p[10:15, 11:16].sum())


def test_cfar_finds_bright_targets_on_sea_clutter_and_ignores_land():
    rng = np.random.default_rng(2)
    sea = rng.gamma(4.4, 1 / 4.4, size=(300, 300))
    sea[100:102, 150:152] += 60
    sea[200, 50:52] += 60
    valid = np.ones_like(sea, bool)
    valid[:, 260:] = False
    sea[150, 280] += 500  # bright land pixel
    det = ca_cfar(sea, valid, guard=9, background=41, k=6)
    comps = [c for c in label(det) if len(c) >= 2]  # the prototype drops single-pixel hits
    centres = sorted((int(np.mean([p[0] for p in c])), int(np.mean([p[1] for p in c]))) for c in comps)
    assert (100, 150) in centres
    assert (200, 50) in centres
    assert all(c < 260 for _, c in centres)
    assert len(comps) <= 3  # gamma clutter (ENL 4.4) leaves at most a stray pair at k=6


def test_label_is_8_connected():
    m = np.zeros((5, 5), bool)
    m[0, 0] = m[1, 1] = m[3, 3] = True
    assert sorted(len(c) for c in label(m)) == [1, 2]


def test_poly2_fit_recovers_mapping():
    col, row = np.meshgrid(np.linspace(0, 25000, 21), np.linspace(0, 16000, 10))
    lon = 1.0 + 1e-4 * col + 2e-6 * row + 1e-10 * col * row
    c = fit_poly2(col.ravel(), row.ravel(), lon.ravel())
    assert abs(eval_poly2(c, np.array([12345.0]), np.array([6789.0]))[0] - (1.0 + 1.2345 + 0.013578 + 1e-10 * 12345 * 6789)) < 1e-9


def test_dilate_and_png():
    m = np.zeros((7, 7), bool)
    m[3, 3] = True
    assert dilate(m, 1).sum() == 9
    img = np.zeros((4, 6, 3), np.uint8)
    b = png_bytes(img)
    assert b.startswith(b"\x89PNG")
    assert zlib.decompress(b[b.index(b"IDAT") + 4 : -16])[:1] == b"\x00"


def test_gcp_grid_bilinear_is_exact_on_affine_and_at_nodes():
    col, row = np.meshgrid(np.linspace(0, 25000, 21), np.linspace(0, 16000, 10))
    lon = 1.0 + 1e-4 * col + 2e-6 * row
    lat = 50.0 + 3e-6 * col + 9e-5 * row
    gc = np.stack([col.ravel(), row.ravel(), lon.ravel(), lat.ravel()], 1)[::-1]
    cols, rows, glon, glat = gcp_grid(gc)
    c = np.array([0.0, 12345.0, 25000.0])
    r = np.array([0.0, 6789.0, 16000.0])
    assert np.allclose(bilinear(cols, rows, glon, c, r), 1.0 + 1e-4 * c + 2e-6 * r)
    assert np.allclose(bilinear(cols, rows, glat, c, r), 50.0 + 3e-6 * c + 9e-5 * r)
    assert gcp_grid(gc[:-1]) is None


def test_match_ais_is_one_to_one_within_radius():
    dets = [(41.0, 29.0), (41.0, 29.002)]  # about 168 m apart
    ais = [(41.0, 29.0005, 500.0), (41.0, 29.0006, 500.0), (41.5, 29.5, 500.0)]
    assert match_ais(dets, ais) == (2, 2)
    assert match_ais(dets[:1], ais) == (1, 1)
    assert match_ais([], ais) == (0, 0)


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print("ok", name)
