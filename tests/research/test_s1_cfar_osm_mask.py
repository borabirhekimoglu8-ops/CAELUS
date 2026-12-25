"""Unit tests for Paket N — OSM coastline/island/pier land mask, SAR azimuth-ambiguity
suppression, Overpass fallback provenance, and `sentinel1_ghost_lights.json` pack contract.

Runnable with: python -m unittest tests/research/test_s1_cfar_osm_mask.py
"""

from __future__ import annotations

import hashlib
import io
import json
import re
import sys
import unittest
import urllib.error
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts" / "research"))
from s1_cfar import fetch_osm_coast_features  # noqa: E402
from s1_cfar_core import (  # noqa: E402
    COPERNICUS_SENTINEL_CREDIT,
    GHOST_LIGHT_LABEL_EN,
    GHOST_LIGHT_LABEL_TR,
    OSM_ATTRIBUTION,
    build_combined_land_mask,
    build_ghost_lights_pack,
    build_overpass_coast_query,
    ca_cfar,
    extract_osm_geometries,
    label,
    suppress_azimuth_ambiguities,
)

BANNED_ACCUSATION_RE = re.compile(
    r"\b(dark\s*ship|dark\s*vessel|karanlık\s*gemi|illegal|yasa\s*dışı|smuggl|kaçak|suspect|şüpheli|asistan|assistant)\b",
    re.IGNORECASE,
)


def _sample_overpass_payload() -> dict:
    """Synthetic Marmara-like Overpass payload: small island (Adalar-style) polygon, linear
    industrial pier (Pendik/Tuzla-style), stitched 2-way coastline islet, and open-water harbour."""
    return {
        "version": 0.6,
        "elements": [
            # Closed industrial pier polygon missed by Natural Earth 10m
            {
                "type": "way",
                "id": 1001,
                "tags": {"man_made": "pier"},
                "geometry": [
                    {"lat": 40.860, "lon": 29.010},
                    {"lat": 40.860, "lon": 29.015},
                    {"lat": 40.864, "lon": 29.015},
                    {"lat": 40.864, "lon": 29.010},
                    {"lat": 40.860, "lon": 29.010},
                ],
            },
            # Linear breakwater way (open polyline)
            {
                "type": "way",
                "id": 1002,
                "tags": {"man_made": "breakwater"},
                "geometry": [
                    {"lat": 40.870, "lon": 29.020},
                    {"lat": 40.870, "lon": 29.028},
                ],
            },
            # Small island formed by two stitched open coastline ways
            {
                "type": "way",
                "id": 1003,
                "tags": {"natural": "coastline"},
                "geometry": [
                    {"lat": 40.850, "lon": 29.040},
                    {"lat": 40.850, "lon": 29.046},
                    {"lat": 40.855, "lon": 29.046},
                ],
            },
            {
                "type": "way",
                "id": 1004,
                "tags": {"natural": "coastline"},
                "geometry": [
                    {"lat": 40.855, "lon": 29.046},
                    {"lat": 40.855, "lon": 29.040},
                    {"lat": 40.850, "lon": 29.040},
                ],
            },
            # Node-only islet
            {
                "type": "node",
                "id": 1005,
                "lat": 40.880,
                "lon": 29.040,
                "tags": {"place": "islet"},
            },
            # Open-water harbour polygon tagged natural=water must NOT mask open sea
            {
                "type": "way",
                "id": 1006,
                "tags": {"harbour": "yes", "natural": "water"},
                "geometry": [
                    {"lat": 40.810, "lon": 29.010},
                    {"lat": 40.810, "lon": 29.035},
                    {"lat": 40.830, "lon": 29.035},
                    {"lat": 40.830, "lon": 29.010},
                    {"lat": 40.810, "lon": 29.010},
                ],
            },
        ],
    }


class TestOsmCoastMaskAndAzimuthSuppression(unittest.TestCase):
    def test_overpass_query_targets_coastline_islands_piers_and_coastal_ports(self) -> None:
        q = build_overpass_coast_query((40.75, 28.70, 41.00, 29.15), timeout_s=20)
        self.assertIn("[timeout:20]", q)
        self.assertIn('way["natural"="coastline"]->.coast;', q)
        self.assertIn('"place"~"^(island|islet)$"', q)
        self.assertIn('"man_made"~"^(pier|breakwater|groyne|quay)$"', q)
        self.assertIn('"harbour"="yes"', q)
        self.assertIn('"landuse"~"^(port|industrial)$"](around.coast:250)', q)
        self.assertIn("out geom qt;", q)

    def test_osm_pier_and_island_mask_drops_coastal_false_alarms_keeping_100pct_offshore_recall(self) -> None:
        # Synthetic 0.10 x 0.10 deg box at 0.0002 deg (~22 m) => 500 x 500 grid
        box = (40.80, 29.00, 40.90, 29.10)
        res = 0.0002
        h, w = 500, 500
        ne_raw = np.zeros((h, w), dtype=bool)
        # NE 10m only covers the far-north mainland strip (lat > 40.892)
        ne_raw[:40, :] = True

        geoms = extract_osm_geometries(_sample_overpass_payload())
        self.assertEqual(geoms["feature_count"], 5)  # 6th element (natural=water basin) skipped

        land_mask, meta = build_combined_land_mask(
            box,
            ne_raw,
            geoms,
            res_deg=res,
            ne_buffer_m=555.0,
            osm_buffer_m=160.0,
        )
        self.assertEqual(meta["land_mask_source"], "osm_overpass+ne_10m")
        self.assertEqual(meta["osm_feature_count"], 5)

        def to_rc(lat: float, lon: float) -> tuple[int, int]:
            return int(round((box[2] - lat) / res)), int(round((lon - box[1]) / res))

        # Synthetic SAR sea clutter + coastal pier/island/breakwater bright scatterers + 3 offshore vessels
        rng = np.random.default_rng(42)
        intensity = rng.gamma(4.4, 1.0 / 4.4, size=(h, w))

        # False coastal scatterers: pier interior, pier edge (100 m off pier), breakwater, small island, islet node
        coastal_false_pts = [
            (40.862, 29.012),  # on pier polygon
            (40.860, 29.0155),  # right beside pier edge (within 160 m buffer)
            (40.870, 29.024),  # on linear breakwater
            (40.8525, 29.043),  # inside stitched small island
            (40.880, 29.040),  # on islet node
        ]
        for lat, lon in coastal_false_pts:
            r, c = to_rc(lat, lon)
            intensity[r - 1 : r + 2, c - 1 : c + 2] += 120.0
            self.assertTrue(land_mask[r, c], f"Expected OSM mask to cover coastal point ({lat}, {lon})")

        # 3 genuine offshore vessels (including one inside the open-water harbour basin!)
        offshore_vessels = [
            (40.820, 29.022),  # open water inside natural=water harbour polygon
            (40.825, 29.075),  # open sea SE
            (40.855, 29.080),  # open sea E
        ]
        vessel_rcs = []
        for lat, lon in offshore_vessels:
            r, c = to_rc(lat, lon)
            vessel_rcs.append((r, c))
            intensity[r - 1 : r + 2, c - 1 : c + 2] += 90.0
            self.assertFalse(land_mask[r, c], f"Offshore vessel ({lat}, {lon}) must remain unmasked")

        # Compare NE-only vs OSM+NE CFAR detections
        ne_only_mask, ne_meta = build_combined_land_mask(box, ne_raw, None, res_deg=res, ne_buffer_m=555.0)
        self.assertEqual(ne_meta["land_mask_source"], "ne_10m_fallback")

        hits_ne = ca_cfar(intensity, ~ne_only_mask, guard=9, background=41, k=6.0)
        hits_osm = ca_cfar(intensity, ~land_mask, guard=9, background=41, k=6.0)
        comps_ne = [c for c in label(hits_ne) if len(c) >= 2]
        comps_osm = [c for c in label(hits_osm) if len(c) >= 2]

        centres_osm = [(int(round(np.mean([p[0] for p in c]))), int(round(np.mean([p[1] for p in c])))) for c in comps_osm]

        # 100% offshore recall with OSM mask
        for vr, vc in vessel_rcs:
            found = any(abs(r - vr) <= 3 and abs(c - vc) <= 3 for r, c in centres_osm)
            self.assertTrue(found, f"Offshore vessel at {(vr, vc)} was missed after OSM masking")

        # Every coastal false alarm was eliminated by OSM mask (whereas NE-only caught all 5 coastal targets)
        for lat, lon in coastal_false_pts:
            fr, fc = to_rc(lat, lon)
            self.assertFalse(
                any(abs(r - fr) <= 3 and abs(c - fc) <= 3 for r, c in centres_osm),
                f"Coastal false alarm at {(lat, lon)} leaked past OSM mask",
            )
        self.assertGreater(len(comps_ne), len(comps_osm))

    def test_overpass_timeout_falls_back_cleanly_to_ne_10m_and_mirror_retry_succeeds(self) -> None:
        box = (40.75, 28.70, 41.00, 29.15)
        ne_raw = np.zeros((50, 50), dtype=bool)
        ne_raw[:5, :] = True

        # 1. All mirrors time out -> honest ne_10m_fallback without raising
        calls: list[str] = []

        def failing_opener(req, timeout=25):
            calls.append(req.full_url)
            raise urllib.error.URLError("timed out")

        geoms, diag = fetch_osm_coast_features(
            box,
            mirrors=("https://mirror1.test/api/interpreter", "https://mirror2.test/api/interpreter"),
            timeout_s=5,
            retries_per_mirror=1,
            retry_delay_s=0.0,
            urlopen_fn=failing_opener,
        )
        self.assertIsNone(geoms)
        self.assertIsNone(diag["osm_mirror"])
        self.assertIsNotNone(diag["osm_error"])
        self.assertEqual(len(calls), 4)  # 2 mirrors x 2 attempts

        mask, meta = build_combined_land_mask(box, ne_raw, geoms, res_deg=0.005, ne_buffer_m=555.0)
        self.assertEqual(meta["land_mask_source"], "ne_10m_fallback")
        self.assertEqual(meta["osm_feature_count"], 0)
        self.assertTrue(mask[:5, :].all())

        # 2. First mirror fails, second mirror succeeds with valid Overpass JSON
        payload_bytes = json.dumps(_sample_overpass_payload()).encode("utf-8")

        class _FakeResp(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *args):
                self.close()

        def partial_opener(req, timeout=25):
            if "mirror1.test" in req.full_url:
                raise TimeoutError("mirror 1 timeout")
            return _FakeResp(payload_bytes)

        geoms_ok, diag_ok = fetch_osm_coast_features(
            box,
            mirrors=("https://mirror1.test/api/interpreter", "https://mirror2.test/api/interpreter"),
            timeout_s=5,
            retries_per_mirror=0,
            retry_delay_s=0.0,
            urlopen_fn=partial_opener,
        )
        self.assertIsNotNone(geoms_ok)
        self.assertEqual(geoms_ok["feature_count"], 5)
        self.assertEqual(diag_ok["osm_mirror"], "https://mirror2.test/api/interpreter")
        self.assertIsNone(diag_ok["osm_error"])

    def test_azimuth_ambiguity_filter_drops_collinear_streaks_and_preserves_real_offshore_vessels(self) -> None:
        # 5 collinear vertical azimuth-ambiguity ghosts along column ~200 (like Marmara quicklook)
        streak = [
            {"_rc": (100, 200), "lon": 29.01, "lat": 40.88, "size_px_20m": 4, "peak_dn": 290},
            {"_rc": (145, 201), "lon": 29.01, "lat": 40.87, "size_px_20m": 3, "peak_dn": 310},
            {"_rc": (190, 200), "lon": 29.01, "lat": 40.86, "size_px_20m": 5, "peak_dn": 275},
            {"_rc": (235, 199), "lon": 29.01, "lat": 40.85, "size_px_20m": 4, "peak_dn": 305},
            {"_rc": (280, 200), "lon": 29.01, "lat": 40.84, "size_px_20m": 3, "peak_dn": 285},
        ]
        # 4 real offshore vessels: isolated points + a diagonal shipping-lane pair + 1 dominant bright vessel in col 200
        offshore = [
            {"_rc": (130, 60), "lon": 28.90, "lat": 40.87, "size_px_20m": 10, "peak_dn": 720},
            {"_rc": (260, 340), "lon": 29.10, "lat": 40.84, "size_px_20m": 12, "peak_dn": 810},
            {"_rc": (310, 110), "lon": 28.94, "lat": 40.83, "size_px_20m": 9, "peak_dn": 640},
            {"_rc": (360, 150), "lon": 28.97, "lat": 40.82, "size_px_20m": 8, "peak_dn": 610},
            # Dominant real vessel (>= 4x median DN of ghosts) sitting in the same column as the streak
            {"_rc": (320, 200), "lon": 29.01, "lat": 40.83, "size_px_20m": 24, "peak_dn": 2400},
        ]
        # Only 3 aligned points in another column (< min_streak=4) must NOT be dropped
        short_col = [
            {"_rc": (120, 420), "lon": 29.12, "lat": 40.87, "size_px_20m": 6, "peak_dn": 400},
            {"_rc": (170, 420), "lon": 29.12, "lat": 40.86, "size_px_20m": 6, "peak_dn": 410},
            {"_rc": (220, 421), "lon": 29.12, "lat": 40.85, "size_px_20m": 6, "peak_dn": 395},
        ]

        land_mask = np.zeros((500, 500), dtype=bool)
        land_mask[0:30, 190:215] = True  # bright port coastline at north end of column 200

        kept, dropped = suppress_azimuth_ambiguities(
            streak + offshore + short_col,
            min_streak=4,
            col_tol_px=5.0,
            max_gap_px=350.0,
            land_mask=land_mask,
            require_land_in_band=True,
        )

        self.assertEqual(len(dropped), 5)
        self.assertTrue(all(d.get("azimuth_ambiguity") is True for d in dropped))
        self.assertEqual(len(kept), len(offshore) + len(short_col))
        kept_rcs = {d["_rc"] for d in kept}
        for vessel in offshore + short_col:
            self.assertIn(vessel["_rc"], kept_rcs)

        # Without land in that column when require_land_in_band=True, nothing is dropped
        empty_land = np.zeros((500, 500), dtype=bool)
        kept_no_land, dropped_no_land = suppress_azimuth_ambiguities(
            streak + offshore,
            land_mask=empty_land,
            require_land_in_band=True,
        )
        self.assertEqual(len(dropped_no_land), 0)
        self.assertEqual(len(kept_no_land), len(streak) + len(offshore))

    def test_combined_ghost_lights_pack_matches_contract_and_has_zero_accusatory_wording(self) -> None:
        area_entries = [
            {
                "area": "marmara_istanbul",
                "scene": "S1A_IW_GRDH_1SDV_20261225T041000",
                "scene_utc": "2026-12-25T04:10:00Z",
                "credit": COPERNICUS_SENTINEL_CREDIT,
                "ais_checked": True,
                "land_mask_source": "osm_overpass+ne_10m",
                "osm_feature_count": 148,
                "azimuth_ambiguities_dropped": 6,
                "features": [
                    {
                        "type": "Feature",
                        "geometry": {"type": "Point", "coordinates": [28.91234, 40.85123]},
                        "properties": {"size_px_20m": 7, "peak_dn": 430, "ais_matched": False},
                    },
                    {
                        "type": "Feature",
                        "geometry": {"type": "Point", "coordinates": [28.95111, 40.86222]},
                        "properties": {"size_px_20m": 12, "peak_dn": 620, "ais_matched": True},
                    },
                ],
            },
            {
                "area": "dover_strait",
                "error": "no IW GRD scene in the last 14 days",
            },
        ]

        pack = build_ghost_lights_pack(area_entries, fetched_at_utc="2026-12-25T04:15:30Z")
        self.assertEqual(pack["status"], "ok")
        self.assertEqual(pack["label_tr"], GHOST_LIGHT_LABEL_TR)
        self.assertEqual(pack["label_en"], GHOST_LIGHT_LABEL_EN)
        self.assertTrue(pack["not_live_tracking"])
        self.assertIsNone(pack["hand_checked_false_alarm_pct"])
        self.assertEqual(pack["land_mask_source"], "osm_overpass+ne_10m")
        self.assertEqual(pack["osm_feature_count"], 148)
        self.assertEqual(pack["azimuth_ambiguities_dropped"], 6)
        self.assertIn(COPERNICUS_SENTINEL_CREDIT, pack["attribution"])
        self.assertIn(OSM_ATTRIBUTION, pack["attribution"])
        self.assertEqual(pack["fetched_at_utc"], "2026-12-25T04:15:30Z")

        # Verify canonical SHA-256 matches data payload
        expected_sha = hashlib.sha256(
            json.dumps(pack["data"], sort_keys=True, separators=(",", ":")).encode("utf-8")
        ).hexdigest()
        self.assertEqual(pack["sha256"], expected_sha)

        # Errored area excluded, AIS-matched feature excluded, unmatched feature preserved
        areas = pack["data"]["areas"]
        self.assertEqual(len(areas), 1)
        marmara = areas[0]
        self.assertEqual(marmara["area"], "marmara_istanbul")
        self.assertTrue(marmara["ais_checked"])
        self.assertEqual(len(marmara["features"]), 1)
        self.assertEqual(marmara["features"][0]["geometry"]["coordinates"], [28.91234, 40.85123])
        self.assertFalse(marmara["features"][0]["properties"]["ais_matched"])

        # Zero banned/accusatory wording anywhere in serialized JSON
        serialized = json.dumps(pack, ensure_ascii=False)
        self.assertIsNone(BANNED_ACCUSATION_RE.search(serialized))

        # Empty / all-failed run returns honest no_image pack with 0 detections
        empty_pack = build_ghost_lights_pack([{"area": "dover_strait", "error": "timeout"}], fetched_at_utc="2026-12-25T04:15:30Z")
        self.assertEqual(empty_pack["status"], "no_image")
        self.assertEqual(empty_pack["data"]["areas"], [])
        self.assertIsNone(empty_pack["hand_checked_false_alarm_pct"])


if __name__ == "__main__":
    unittest.main()
