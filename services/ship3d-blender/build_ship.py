#!/usr/bin/env python3
"""
CAELUS Stage 1 Headless Blender Ship Builder (`services/ship3d-blender/build_ship.py`).

Runs headless inside Blender 4.2 LTS (`blender --background --factory-startup --python build_ship.py -- ...`):
  - Builds a clean, watertight PBR GLB from official particulars (LOA, beam, draft, type)
  - Supports 6 naval hull archetypes: container, tanker, bulk, roro_ferry, passenger, catamaran
  - Positions superstructure, bridge wings, funnel, deck outfit, and mast by ship type rules
  - Projects the vessel's real side photo onto the photographed side ONLY (standard glTF JPEG texture)
  - Tags every non-official dimension as `naval-rule` in GLB `asset.extras` and object `extras`
  - Self-verifies output GLB size (< 5 MB) and LOA/beam accuracy (< 1%) before exiting.

Coordinate convention (glTF 2.0, `export_yup=True`):
  - Blender +X (-LOA/2..+LOA/2) -> glTF +X (stern -LOA/2 to bow +LOA/2)
  - Blender -Y (-beam/2..+beam/2) -> glTF +Z (starboard +Z, port -Z)
  - Blender +Z (-draft..+top) -> glTF +Y (waterline Y=0, keel Y=-draft)
"""

import argparse
import json
import math
import os
import struct
import sys
import tempfile

import bmesh
import bpy
import numpy as np
from mathutils import Vector

MAX_GLB_BYTES = 5 * 1024 * 1024
GLB_MAGIC = 0x46546C67
CHUNK_JSON = 0x4E4F534A
CHUNK_BIN = 0x004E4942


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser(description="CAELUS headless Blender ship builder")
    parser.add_argument("--input", required=True, help="Path to job input JSON")
    parser.add_argument("--photo", required=True, help="Path to vessel real side photo")
    parser.add_argument("--output", required=True, help="Path to output .glb file")
    return parser.parse_args(argv)


def classify_hull_type(ship_type_raw: str | None) -> str:
    s = (ship_type_raw or "").strip().lower()
    if any(k in s for k in ("catamaran", "hsc", "high speed", "hydrofoil", "fast ferry")):
        return "catamaran"
    if any(k in s for k in ("container", "ulcv", "feeder", "boxship", "teu")):
        return "container"
    if any(k in s for k in ("tanker", "chemical", "lng", "lpg", "oil", "product", "crude", "bitumen")):
        return "tanker"
    if any(k in s for k in ("bulk", "bulker", "ore", "grain", "collier", "multipurpose", "general cargo")):
        return "bulk"
    if any(k in s for k in ("ro-ro", "roro", "ro-pax", "ropax", "ferry", "car carrier", "vehicle")):
        return "roro_ferry"
    if any(k in s for k in ("passenger", "cruise", "liner", "yacht", "monohull_pax")):
        return "passenger"
    return "bulk"


def naval_type_rules(hull_type: str, loa: float, beam: float, draft: float) -> dict:
    """Naval-architecture proportions (all non-official values tagged 'naval-rule')."""
    if hull_type == "container":
        freeboard = max(3.0, min(0.085 * loa, 16.5))
        return {
            "hull_type": hull_type,
            "cb_fullness": 0.68,
            "bulbous_bow": True,
            "transom_ratio": 0.62,
            "freeboard_m": round(freeboard, 2),
            "forecastle_extra_m": round(min(2.6, 0.16 * freeboard), 2),
            "super_x0": -0.30 * loa,
            "super_x1": -0.17 * loa,
            "super_h": round(max(11.0, min(0.115 * loa + 6.0, 32.0)), 2),
            "super_w_frac": 0.86,
            "bridge_wings": True,
            "funnel_x": -0.25 * loa,
            "funnel_h": round(max(6.0, 0.045 * loa), 2),
            "funnel_len": round(max(3.5, 0.042 * loa), 2),
            "funnel_w": round(max(2.2, 0.14 * beam), 2),
            "deck_outfit": "containers",
            "default_hull_rgb": (0.11, 0.24, 0.34),
            "default_super_rgb": (0.91, 0.92, 0.93),
        }
    if hull_type == "tanker":
        freeboard = max(2.2, min(0.062 * loa, 11.5))
        return {
            "hull_type": hull_type,
            "cb_fullness": 0.81,
            "bulbous_bow": True,
            "transom_ratio": 0.56,
            "freeboard_m": round(freeboard, 2),
            "forecastle_extra_m": round(min(2.4, 0.28 * freeboard), 2),
            "super_x0": -0.44 * loa,
            "super_x1": -0.27 * loa,
            "super_h": round(max(8.5, min(0.095 * loa + 4.5, 25.0)), 2),
            "super_w_frac": 0.80,
            "bridge_wings": True,
            "funnel_x": -0.40 * loa,
            "funnel_h": round(max(5.0, 0.048 * loa), 2),
            "funnel_len": round(max(3.0, 0.048 * loa), 2),
            "funnel_w": round(max(2.0, 0.16 * beam), 2),
            "deck_outfit": "tanker_manifold",
            "default_hull_rgb": (0.16, 0.18, 0.22),
            "default_super_rgb": (0.92, 0.92, 0.90),
        }
    if hull_type == "bulk":
        freeboard = max(2.4, min(0.068 * loa, 12.5))
        return {
            "hull_type": hull_type,
            "cb_fullness": 0.82,
            "bulbous_bow": True,
            "transom_ratio": 0.58,
            "freeboard_m": round(freeboard, 2),
            "forecastle_extra_m": round(min(2.5, 0.25 * freeboard), 2),
            "super_x0": -0.45 * loa,
            "super_x1": -0.29 * loa,
            "super_h": round(max(8.5, min(0.09 * loa + 4.5, 24.0)), 2),
            "super_w_frac": 0.82,
            "bridge_wings": True,
            "funnel_x": -0.41 * loa,
            "funnel_h": round(max(5.0, 0.046 * loa), 2),
            "funnel_len": round(max(3.0, 0.045 * loa), 2),
            "funnel_w": round(max(2.0, 0.15 * beam), 2),
            "deck_outfit": "bulk_hatches",
            "default_hull_rgb": (0.18, 0.20, 0.24),
            "default_super_rgb": (0.91, 0.91, 0.90),
        }
    if hull_type == "roro_ferry":
        freeboard = max(3.6, min(0.092 * loa, 14.0))
        return {
            "hull_type": hull_type,
            "cb_fullness": 0.64,
            "bulbous_bow": loa >= 80.0,
            "transom_ratio": 0.84,
            "freeboard_m": round(freeboard, 2),
            "forecastle_extra_m": round(min(1.4, 0.12 * freeboard), 2),
            "super_x0": -0.38 * loa,
            "super_x1": 0.26 * loa,
            "super_h": round(max(7.5, min(0.092 * loa + 4.0, 21.0)), 2),
            "super_w_frac": 0.90,
            "bridge_wings": True,
            "funnel_x": -0.18 * loa,
            "funnel_h": round(max(4.5, 0.042 * loa), 2),
            "funnel_len": round(max(3.2, 0.060 * loa), 2),
            "funnel_w": round(max(2.2, 0.18 * beam), 2),
            "deck_outfit": "roro_ramp",
            "default_hull_rgb": (0.09, 0.22, 0.44),
            "default_super_rgb": (0.94, 0.95, 0.96),
        }
    if hull_type == "passenger":
        freeboard = max(3.2, min(0.088 * loa, 14.5))
        return {
            "hull_type": hull_type,
            "cb_fullness": 0.60,
            "bulbous_bow": loa >= 75.0,
            "transom_ratio": 0.72,
            "freeboard_m": round(freeboard, 2),
            "forecastle_extra_m": round(min(1.6, 0.14 * freeboard), 2),
            "super_x0": -0.40 * loa,
            "super_x1": 0.28 * loa,
            "super_h": round(max(7.5, min(0.115 * loa + 4.5, 29.0)), 2),
            "super_w_frac": 0.91,
            "bridge_wings": True,
            "funnel_x": -0.16 * loa,
            "funnel_h": round(max(4.5, 0.044 * loa), 2),
            "funnel_len": round(max(3.5, 0.065 * loa), 2),
            "funnel_w": round(max(2.2, 0.20 * beam), 2),
            "deck_outfit": "passenger_promenade",
            "default_hull_rgb": (0.93, 0.94, 0.96),
            "default_super_rgb": (0.95, 0.96, 0.97),
        }
    # catamaran (high-speed craft)
    freeboard = max(2.2, min(0.095 * loa, 6.8))
    wet_deck = max(1.2, min(freeboard - 0.5, max(1.6, 0.045 * loa)))
    return {
        "hull_type": "catamaran",
        "cb_fullness": 0.52,
        "bulbous_bow": False,
        "transom_ratio": 0.88,
        "freeboard_m": round(freeboard, 2),
        "wet_deck_m": round(wet_deck, 2),
        "demi_w_frac": 0.19,
        "forecastle_extra_m": 0.4,
        "super_x0": -0.38 * loa,
        "super_x1": 0.28 * loa,
        "super_h": round(max(3.6, min(0.105 * loa + 1.8, 10.5)), 2),
        "super_w_frac": 0.88,
        "bridge_wings": False,
        "funnel_x": -0.32 * loa,
        "funnel_h": round(max(1.8, 0.032 * loa), 2),
        "funnel_len": round(max(1.6, 0.048 * loa), 2),
        "funnel_w": round(max(1.2, 0.14 * beam), 2),
        "deck_outfit": "catamaran_deck",
        "default_hull_rgb": (0.14, 0.25, 0.40),
        "default_super_rgb": (0.94, 0.95, 0.96),
    }


def analyze_and_prepare_photo(photo_path: str, bow_side: str, work_dir: str) -> dict:
    """Loads photo via Blender OpenImageIO, resizes <= 1024px, converts to standard JPEG,
    estimates ship bounding box & median hull/superstructure colors."""
    img = bpy.data.images.load(photo_path, check_existing=False)
    w, h = int(img.size[0]), int(img.size[1])
    if w < 8 or h < 8:
        raise ValueError(f"Photo too small: {w}x{h}")
    if max(w, h) > 1024:
        scale = 1024.0 / float(max(w, h))
        nw = max(16, int(round(w * scale)))
        nh = max(16, int(round(h * scale)))
        img.scale(nw, nh)
        w, h = nw, nh

    ch = int(img.channels)
    raw = np.array(img.pixels[:], dtype=np.float32).reshape((h, w, ch))
    rgb = raw[:, :, :3]

    # Estimate ship foreground region vs sky (top) and water (bottom) by gradient/color distance from corners.
    top_bg = np.median(rgb[int(h * 0.84) :, :, :].reshape(-1, 3), axis=0)
    bot_bg = np.median(rgb[: max(2, int(h * 0.14)), :, :].reshape(-1, 3), axis=0)
    d_top = np.linalg.norm(rgb - top_bg, axis=2)
    d_bot = np.linalg.norm(rgb - bot_bg, axis=2)
    fg = (d_top > 0.14) & (d_bot > 0.12)
    # Keep central vertical band to avoid framing artifacts
    fg[: max(1, int(h * 0.04)), :] = False
    fg[min(h - 1, int(h * 0.96)) :, :] = False

    ys, xs = np.where(fg)
    if len(xs) > 0.015 * w * h:
        u0 = float(np.percentile(xs, 1.5)) / max(1.0, w - 1.0)
        u1 = float(np.percentile(xs, 98.5)) / max(1.0, w - 1.0)
        v0 = float(np.percentile(ys, 2.0)) / max(1.0, h - 1.0)
        v1 = float(np.percentile(ys, 98.5)) / max(1.0, h - 1.0)
    else:
        u0, u1, v0, v1 = 0.04, 0.96, 0.18, 0.82

    u0 = max(0.0, min(0.35, u0))
    u1 = max(u0 + 0.25, min(1.0, u1))
    v0 = max(0.0, min(0.45, v0))
    v1 = max(v0 + 0.18, min(1.0, v1))

    # Auto bow orientation: compare top height on left vs right quarter (superstructure usually sits aft;
    # bow end is lower/narrower in profile for cargo/tanker/container).
    flip_h = False
    if bow_side == "left":
        flip_h = True
    elif bow_side == "auto" and len(xs) > 0.02 * w * h:
        x_lo = int(u0 * w)
        x_hi = int(u1 * w)
        span = max(8, x_hi - x_lo)
        left_band = fg[:, x_lo : x_lo + span // 3]
        right_band = fg[:, x_hi - span // 3 : x_hi]
        left_top = np.where(left_band)[0].mean() if np.any(left_band) else 0.0
        right_top = np.where(right_band)[0].mean() if np.any(right_band) else 0.0
        # If right side is notably taller than left side, superstructure is on the right -> bow is on the left
        if right_top > left_top + 0.06 * h:
            flip_h = True

    if flip_h:
        rgb = rgb[:, ::-1, :]
        u0, u1 = 1.0 - u1, 1.0 - u0

    # Sample median lower-hull and upper-superstructure colors from foreground inside bounding box
    y_lo = int(v0 * h)
    y_mid = int((v0 + 0.42 * (v1 - v0)) * h)
    y_hi = int(v1 * h)
    x_lo = int((u0 + 0.15 * (u1 - u0)) * w)
    x_hi = int((u1 - 0.15 * (u1 - u0)) * w)

    hull_patch = rgb[y_lo : max(y_lo + 2, y_mid), x_lo : max(x_lo + 2, x_hi), :].reshape(-1, 3)
    super_patch = rgb[y_mid : max(y_mid + 2, y_hi), x_lo : max(x_lo + 2, x_hi), :].reshape(-1, 3)

    hull_rgb = tuple(float(np.clip(c, 0.06, 0.92)) for c in np.median(hull_patch, axis=0)) if len(hull_patch) else (0.16, 0.22, 0.30)
    super_rgb = tuple(float(np.clip(c, 0.20, 0.96)) for c in np.median(super_patch, axis=0)) if len(super_patch) else (0.92, 0.93, 0.94)

    # Save clean RGB JPEG for standard glTF 2.0 `image/jpeg` embedding (zero EXT_texture_webp issues)
    jpg_path = os.path.join(work_dir, "ship_livery_side.jpg")
    rgba_out = np.ones((h, w, 4), dtype=np.float32)
    rgba_out[:, :, :3] = np.clip(rgb, 0.0, 1.0)
    out_img = bpy.data.images.new("CAELUS_SHIP_LIVERY_SRC", width=w, height=h, alpha=False)
    out_img.pixels.foreach_set(rgba_out.ravel())
    out_img.filepath_raw = jpg_path
    out_img.file_format = "JPEG"
    out_img.save()

    tex_img = bpy.data.images.load(jpg_path, check_existing=False)
    tex_img.pack()

    return {
        "image": tex_img,
        "u0": u0,
        "u1": u1,
        "v0": v0,
        "v1": v1,
        "flipped_horizontal": flip_h,
        "hull_rgb": hull_rgb,
        "super_rgb": super_rgb,
        "photo_w": w,
        "photo_h": h,
    }


def make_pbr_material(name: str, rgb: tuple[float, float, float], roughness: float = 0.55, metallic: float = 0.08):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (rgb[0], rgb[1], rgb[2], 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    return mat


def make_livery_material(name: str, tex_image):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.50
    bsdf.inputs["Metallic"].default_value = 0.06
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = tex_image
    tex.extension = "EXTEND"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def waterplane_half_fraction(s: float, cb_fullness: float, transom_ratio: float) -> float:
    """Normalized half-breadth at longitudinal fraction s in [0..1] (0=stern, 1=bow)."""
    s = max(0.0, min(1.0, s))
    # Parallel midbody length scales with block coefficient Cb
    aft_shoulder = max(0.14, 0.34 - 0.22 * (cb_fullness - 0.55))
    fwd_shoulder = min(0.84, 0.66 + 0.20 * (cb_fullness - 0.55))
    if s >= fwd_shoulder:
        t = (s - fwd_shoulder) / max(1e-6, 1.0 - fwd_shoulder)
        # Smooth pointed entrance to bow stem (0 at s=1)
        return max(0.0, math.pow(1.0 - math.pow(t, 1.65), 0.72))
    if s <= aft_shoulder:
        t = (aft_shoulder - s) / max(1e-6, aft_shoulder)
        return max(transom_ratio, 1.0 - (1.0 - transom_ratio) * (t * t))
    return 1.0


def build_lofted_monohull(
    loa: float,
    beam: float,
    draft: float,
    rules: dict,
    materials: list,
    photo_info: dict,
    photo_y_sign: float,
    top_h_ref: float,
):
    """Builds a watertight lofted hull with bulbous bow option, antifouling below z=0,
    photo livery on photographed side ONLY above z=0, and sampled paint on the opposite side."""
    freeboard = rules["freeboard_m"]
    forecastle_extra = rules["forecastle_extra_m"]
    cb = rules["cb_fullness"]
    transom = rules["transom_ratio"]
    has_bulb = rules["bulbous_bow"]

    n_s = 48
    n_z_under = 6
    n_z_above = 6
    s_vals = [0.5 * (1.0 - math.cos(math.pi * i / (n_s - 1))) for i in range(n_s)]

    # Vertical levels: -draft .. 0 .. freeboard
    z_under = [-draft * (1.0 - k / n_z_under) for k in range(n_z_under)]  # -draft .. <0
    z_above = [0.0] + [freeboard * (k / n_z_above) for k in range(1, n_z_above + 1)]
    z_levels = z_under + z_above
    n_z = len(z_levels)

    def point_at(s: float, z: float):
        # Forecastle sheer lift near bow
        sheer = forecastle_extra * (max(0.0, (s - 0.78) / 0.22) ** 1.7) if z >= freeboard - 1e-4 else (
            forecastle_extra * (max(0.0, (s - 0.78) / 0.22) ** 1.7) * max(0.0, z / max(0.5, freeboard))
        )
        z_eff = z + sheer

        # Longitudinal stem/stern rake and optional bulbous bow
        x_stern = -0.5 * loa + (0.045 * loa * ((-z / draft) ** 1.5) if z < 0 else 0.0)
        if z >= 0:
            rake = 0.025 * loa * (z / max(0.5, freeboard))
            x_bow = 0.5 * loa - 0.025 * loa + rake
        else:
            t = min(1.0, -z / max(0.2, draft))
            bulb = 0.025 * loa * math.exp(-(((t - 0.62) / 0.22) ** 2)) if has_bulb else 0.0
            x_bow = 0.5 * loa - 0.025 * loa - 0.03 * loa * (t * t) + bulb
        x = x_stern + s * (x_bow - x_stern)

        wp = waterplane_half_fraction(s, cb, transom)
        if z >= 0:
            k = min(1.0, z / max(0.5, freeboard))
            # Subtle bow flare above waterline, never exceeding official beam/2
            frac = min(1.0, math.pow(max(0.0, wp), max(0.58, 1.0 - 0.25 * k)))
        else:
            t = min(1.0, -z / max(0.2, draft))
            # Bilge turn and flat-of-bottom
            bilge = math.sqrt(max(0.04, 1.0 - 0.72 * (t ** 2.4)))
            frac = wp * bilge
            if s < 0.14:
                frac *= max(0.18, 1.0 - 0.65 * t * (1.0 - s / 0.14))
        half_y = 0.5 * beam * frac
        return x, half_y, z_eff

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # Material indices: 0=antifouling, 1=hull_paint, 2=deck, 3=super_paint, 4=glass, 5=funnel, 6=livery
    MAT_ANTI, MAT_HULL, MAT_DECK, MAT_LIVERY = 0, 1, 2, 6

    side_verts = {}
    for sign in (-1.0, 1.0):  # -1 = starboard (+Z glTF), +1 = port (-Z glTF)
        grid = []
        for iz, z in enumerate(z_levels):
            row = []
            for s in s_vals:
                x, hy, ze = point_at(s, z)
                row.append(bm.verts.new((x, sign * hy, ze)))
            grid.append(row)
        side_verts[sign] = grid

    bm.verts.ensure_lookup_table()

    # Side shell quads
    for sign in (-1.0, 1.0):
        grid = side_verts[sign]
        is_photographed_side = (sign * photo_y_sign) > 0
        for iz in range(n_z - 1):
            z_mid = 0.5 * (z_levels[iz] + z_levels[iz + 1])
            mat_idx = MAT_ANTI if z_mid < 0.0 else (MAT_LIVERY if is_photographed_side else MAT_HULL)
            for ix in range(n_s - 1):
                v00 = grid[iz][ix]
                v10 = grid[iz][ix + 1]
                v11 = grid[iz + 1][ix + 1]
                v01 = grid[iz + 1][ix]
                pts = [v00, v10, v11, v01] if sign < 0 else [v00, v01, v11, v10]
                try:
                    f = bm.faces.new(pts)
                    f.material_index = mat_idx
                    f.smooth = True
                except ValueError:
                    pass

    # Main deck closure (top level iz = n_z - 1) & keel closure (iz = 0)
    g_neg = side_verts[-1.0]
    g_pos = side_verts[1.0]
    for ix in range(n_s - 1):
        # Deck
        try:
            f_deck = bm.faces.new([g_neg[-1][ix], g_neg[-1][ix + 1], g_pos[-1][ix + 1], g_pos[-1][ix]])
            f_deck.material_index = MAT_DECK
        except ValueError:
            pass
        # Keel flat
        try:
            f_keel = bm.faces.new([g_pos[0][ix], g_pos[0][ix + 1], g_neg[0][ix + 1], g_neg[0][ix]])
            f_keel.material_index = MAT_ANTI
        except ValueError:
            pass

    # Stern transom closure (ix = 0) & stem closure (ix = n_s - 1)
    for iz in range(n_z - 1):
        z_mid = 0.5 * (z_levels[iz] + z_levels[iz + 1])
        m_end = MAT_ANTI if z_mid < 0.0 else MAT_HULL
        try:
            f_st = bm.faces.new([g_pos[iz][0], g_neg[iz][0], g_neg[iz + 1][0], g_pos[iz + 1][0]])
            f_st.material_index = m_end
        except ValueError:
            pass
        try:
            f_bw = bm.faces.new([g_neg[iz][-1], g_pos[iz][-1], g_pos[iz + 1][-1], g_neg[iz + 1][-1]])
            f_bw.material_index = m_end
        except ValueError:
            pass

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    # Project side-photo UVs ONLY onto faces assigned MAT_LIVERY
    u0, u1, v0, v1 = photo_info["u0"], photo_info["u1"], photo_info["v0"], photo_info["v1"]
    for f in bm.faces:
        for loop in f.loops:
            if f.material_index == MAT_LIVERY:
                co = loop.vert.co
                u_norm = max(0.0, min(1.0, (co.x + 0.5 * loa) / max(1e-6, loa)))
                v_norm = max(0.0, min(1.0, co.z / max(1.0, top_h_ref)))
                loop[uv_layer].uv = (u0 + u_norm * (u1 - u0), v0 + v_norm * (v1 - v0))
            else:
                loop[uv_layer].uv = (0.0, 0.0)

    mesh = bpy.data.meshes.new("SHIP_HULL_MESH")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new("SHIP_HULL", mesh)
    for m in materials:
        obj.data.materials.append(m)
    obj["provenance"] = "official-record+naval-rule"
    obj["loa_m_source"] = "official-record"
    obj["beam_m_source"] = "official-record"
    obj["freeboard_m_source"] = "naval-rule"
    bpy.context.collection.objects.link(obj)
    return obj


def build_catamaran_hull(
    loa: float,
    beam: float,
    draft: float,
    rules: dict,
    materials: list,
    photo_info: dict,
    photo_y_sign: float,
    top_h_ref: float,
):
    """Builds a twin-demihull wave-piercing catamaran with wet-deck and photo projection on photographed side only."""
    freeboard = rules["freeboard_m"]
    wet_deck = rules["wet_deck_m"]
    demi_w = rules["demi_w_frac"] * beam
    demi_yc = 0.5 * beam - 0.5 * demi_w

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    MAT_ANTI, MAT_HULL, MAT_DECK, MAT_LIVERY = 0, 1, 2, 6

    n_s = 36
    s_vals = [0.5 * (1.0 - math.cos(math.pi * i / (n_s - 1))) for i in range(n_s)]

    # 1. Two slender demi-hulls from -draft to wet_deck
    z_demi = [-draft, -0.5 * draft, 0.0, 0.5 * wet_deck, wet_deck]
    for yc_sign in (-1.0, 1.0):
        yc = yc_sign * demi_yc
        for side_sign in (-1.0, 1.0):
            is_outer_photo = (yc_sign * photo_y_sign > 0) and (side_sign * photo_y_sign > 0)
            grid = []
            for z in z_demi:
                row = []
                for s in s_vals:
                    x = -0.5 * loa + s * loa
                    wp = math.pow(waterplane_half_fraction(s, 0.52, 0.78), 1.35)
                    t_d = min(1.0, max(0.0, -z / max(0.2, draft)))
                    hy = max(0.04, 0.5 * demi_w * wp * math.sqrt(max(0.12, 1.0 - 0.75 * t_d * t_d)))
                    row.append(bm.verts.new((x, yc + side_sign * hy, z)))
                grid.append(row)
            for iz in range(len(z_demi) - 1):
                z_mid = 0.5 * (z_demi[iz] + z_demi[iz + 1])
                mat_i = MAT_ANTI if z_mid < 0.0 else (MAT_LIVERY if is_outer_photo else MAT_HULL)
                for ix in range(n_s - 1):
                    pts = [grid[iz][ix], grid[iz][ix + 1], grid[iz + 1][ix + 1], grid[iz + 1][ix]]
                    if side_sign > 0:
                        pts = list(reversed(pts))
                    try:
                        f = bm.faces.new(pts)
                        f.material_index = mat_i
                        f.smooth = True
                    except ValueError:
                        pass

    # 2. Full-beam upper bridging hull from wet_deck to freeboard
    z_bridge = [wet_deck, freeboard]
    sides = {}
    for sign in (-1.0, 1.0):
        grid = []
        for z in z_bridge:
            row = []
            for s in s_vals:
                x = -0.5 * loa + s * loa
                wp = waterplane_half_fraction(s, 0.62, 0.88)
                row.append(bm.verts.new((x, sign * 0.5 * beam * wp, z)))
            grid.append(row)
        sides[sign] = grid
        is_photo = (sign * photo_y_sign) > 0
        for ix in range(n_s - 1):
            pts = [grid[0][ix], grid[0][ix + 1], grid[1][ix + 1], grid[1][ix]]
            if sign > 0:
                pts = list(reversed(pts))
            try:
                f = bm.faces.new(pts)
                f.material_index = MAT_LIVERY if is_photo else MAT_HULL
            except ValueError:
                pass
    for ix in range(n_s - 1):
        try:
            f_top = bm.faces.new([sides[-1.0][1][ix], sides[-1.0][1][ix + 1], sides[1.0][1][ix + 1], sides[1.0][1][ix]])
            f_top.material_index = MAT_DECK
        except ValueError:
            pass
        try:
            f_bot = bm.faces.new([sides[1.0][0][ix], sides[1.0][0][ix + 1], sides[-1.0][0][ix + 1], sides[-1.0][0][ix]])
            f_bot.material_index = MAT_HULL
        except ValueError:
            pass

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    u0, u1, v0, v1 = photo_info["u0"], photo_info["u1"], photo_info["v0"], photo_info["v1"]
    for f in bm.faces:
        for loop in f.loops:
            if f.material_index == MAT_LIVERY:
                co = loop.vert.co
                u_norm = max(0.0, min(1.0, (co.x + 0.5 * loa) / max(1e-6, loa)))
                v_norm = max(0.0, min(1.0, co.z / max(1.0, top_h_ref)))
                loop[uv_layer].uv = (u0 + u_norm * (u1 - u0), v0 + v_norm * (v1 - v0))
            else:
                loop[uv_layer].uv = (0.0, 0.0)

    mesh = bpy.data.meshes.new("SHIP_HULL_MESH")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new("SHIP_HULL", mesh)
    for m in materials:
        obj.data.materials.append(m)
    obj["provenance"] = "official-record+naval-rule"
    obj["wet_deck_m_source"] = "naval-rule"
    obj["demi_hull_beam_source"] = "naval-rule"
    bpy.context.collection.objects.link(obj)
    return obj


def add_beveled_box(
    bm: bmesh.types.BMesh,
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z0: float,
    z1: float,
    mat_default: int,
    mat_photo: int | None = None,
    photo_y_sign: float = -1.0,
    rake_fwd: float = 0.0,
):
    """Creates a clean raked superstructure/deck block and assigns photo material ONLY on the photographed side face."""
    v000 = bm.verts.new((x0, y0, z0))
    v100 = bm.verts.new((x1, y0, z0))
    v110 = bm.verts.new((x1, y1, z0))
    v010 = bm.verts.new((x0, y1, z0))

    x1_top = max(x0 + 0.5, x1 - rake_fwd)
    v001 = bm.verts.new((x0, y0, z1))
    v101 = bm.verts.new((x1_top, y0, z1))
    v111 = bm.verts.new((x1_top, y1, z1))
    v011 = bm.verts.new((x0, y1, z1))

    faces_spec = [
        ([v000, v100, v101, v001], -1.0),  # -Y side (glTF +Z starboard)
        ([v110, v010, v011, v111], 1.0),   # +Y side (glTF -Z port)
        ([v100, v110, v111, v101], 0.0),   # bow face
        ([v010, v000, v001, v011], 0.0),   # stern face
        ([v001, v101, v111, v011], 0.0),   # roof
        ([v010, v110, v100, v000], 0.0),   # bottom
    ]
    for verts, y_face_sign in faces_spec:
        f = bm.faces.new(verts)
        if mat_photo is not None and y_face_sign != 0.0 and (y_face_sign * photo_y_sign) > 0:
            f.material_index = mat_photo
        else:
            f.material_index = mat_default


def build_superstructure_and_outfit(
    loa: float,
    beam: float,
    rules: dict,
    materials: list,
    photo_info: dict,
    photo_y_sign: float,
    top_h_ref: float,
):
    """Builds superstructure, bridge wings, bridge windows, funnel, mast, and deck outfit (tagged naval-rule)."""
    fb = rules["freeboard_m"]
    sx0, sx1 = rules["super_x0"], rules["super_x1"]
    sh = rules["super_h"]
    sw = 0.5 * beam * rules["super_w_frac"]

    MAT_HULL, MAT_DECK, MAT_SUPER, MAT_GLASS, MAT_FUNNEL, MAT_LIVERY = 1, 2, 3, 4, 5, 6

    bm_sup = bmesh.new()
    uv_sup = bm_sup.loops.layers.uv.new("UVMap")

    # Stepped multi-tier superstructure
    tier1_h = 0.62 * sh
    add_beveled_box(
        bm_sup,
        sx0,
        sx1,
        -sw,
        sw,
        fb - 0.15,
        fb + tier1_h,
        mat_default=MAT_SUPER,
        mat_photo=MAT_LIVERY,
        photo_y_sign=photo_y_sign,
        rake_fwd=min(2.5, 0.12 * (sx1 - sx0)),
    )
    # Upper bridge deckhouse
    br_x0 = sx0 + 0.12 * (sx1 - sx0)
    br_x1 = sx1 - 0.06 * (sx1 - sx0)
    br_w = sw * 0.86
    add_beveled_box(
        bm_sup,
        br_x0,
        br_x1,
        -br_w,
        br_w,
        fb + tier1_h - 0.05,
        fb + sh,
        mat_default=MAT_SUPER,
        mat_photo=MAT_LIVERY,
        photo_y_sign=photo_y_sign,
        rake_fwd=min(1.6, 0.10 * (br_x1 - br_x0)),
    )
    # Full-beam navigation bridge wings (kept <= 0.495 * beam so official beam stays exact!)
    if rules["bridge_wings"]:
        wing_w = 0.495 * beam
        wing_x1 = br_x1 - 0.5
        wing_x0 = max(br_x0, wing_x1 - max(2.2, 0.032 * loa))
        wing_z0 = fb + sh - max(2.4, 0.22 * sh)
        wing_z1 = fb + sh - 0.15
        add_beveled_box(bm_sup, wing_x0, wing_x1, -wing_w, wing_w, wing_z0, wing_z1, mat_default=MAT_SUPER)

    # Dark bridge window strip across forward bridge front
    win_z0 = fb + sh - max(1.9, 0.18 * sh)
    win_z1 = fb + sh - 0.45
    win_x1 = br_x1 - min(1.2, 0.08 * (br_x1 - br_x0)) + 0.08
    add_beveled_box(bm_sup, win_x1 - 0.4, win_x1, -br_w * 0.96, br_w * 0.96, win_z0, win_z1, mat_default=MAT_GLASS)

    bmesh.ops.recalc_face_normals(bm_sup, faces=bm_sup.faces)
    u0, u1, v0, v1 = photo_info["u0"], photo_info["u1"], photo_info["v0"], photo_info["v1"]
    for f in bm_sup.faces:
        for loop in f.loops:
            if f.material_index == MAT_LIVERY:
                co = loop.vert.co
                u_norm = max(0.0, min(1.0, (co.x + 0.5 * loa) / max(1e-6, loa)))
                v_norm = max(0.0, min(1.0, co.z / max(1.0, top_h_ref)))
                loop[uv_sup].uv = (u0 + u_norm * (u1 - u0), v0 + v_norm * (v1 - v0))
            else:
                loop[uv_sup].uv = (0.0, 0.0)

    mesh_sup = bpy.data.meshes.new("SHIP_SUPERSTRUCTURE_MESH")
    bm_sup.to_mesh(mesh_sup)
    bm_sup.free()
    obj_sup = bpy.data.objects.new("SHIP_SUPERSTRUCTURE", mesh_sup)
    for m in materials:
        obj_sup.data.materials.append(m)
    obj_sup["provenance"] = "naval-rule"
    obj_sup["position_rule"] = f"{rules['hull_type']}_superstructure"
    bpy.context.collection.objects.link(obj_sup)

    # Funnel (raked elliptical casing)
    bm_fun = bmesh.new()
    fx = rules["funnel_x"]
    fh = rules["funnel_h"]
    flen = rules["funnel_len"]
    fw = rules["funnel_w"]
    fz0 = fb + (tier1_h if sx0 <= fx <= sx1 else 0.0) - 0.2
    fz1 = fb + sh + fh * 0.72
    n_seg = 16
    bot_ring = []
    top_ring = []
    for i in range(n_seg):
        ang = 2.0 * math.pi * i / n_seg
        cx = math.cos(ang) * 0.5 * flen
        cy = math.sin(ang) * 0.5 * fw
        bot_ring.append(bm_fun.verts.new((fx + cx, cy, fz0)))
        top_ring.append(bm_fun.verts.new((fx - 0.22 * flen + cx * 0.78, cy * 0.78, fz1)))
    for i in range(n_seg):
        i2 = (i + 1) % n_seg
        f = bm_fun.faces.new([bot_ring[i], bot_ring[i2], top_ring[i2], top_ring[i]])
        f.material_index = MAT_FUNNEL
        f.smooth = True
    f_cap = bm_fun.faces.new(top_ring)
    f_cap.material_index = MAT_GLASS
    bmesh.ops.recalc_face_normals(bm_fun, faces=bm_fun.faces)
    mesh_fun = bpy.data.meshes.new("SHIP_FUNNEL_MESH")
    bm_fun.to_mesh(mesh_fun)
    bm_fun.free()
    obj_fun = bpy.data.objects.new("SHIP_FUNNEL", mesh_fun)
    for m in materials:
        obj_fun.data.materials.append(m)
    obj_fun["provenance"] = "naval-rule"
    bpy.context.collection.objects.link(obj_fun)

    # Navigation radar mast
    bm_mast = bmesh.new()
    mx = br_x1 - 0.28 * (br_x1 - br_x0)
    mz0 = fb + sh - 0.1
    mz1 = fb + sh + max(3.5, 0.045 * loa)
    add_beveled_box(bm_mast, mx - 0.35, mx + 0.35, -0.35, 0.35, mz0, mz1, mat_default=MAT_SUPER)
    # Radar scanner crossbar
    scanner_w = min(3.2, max(1.4, 0.09 * beam))
    add_beveled_box(bm_mast, mx - 0.18, mx + 0.18, -scanner_w, scanner_w, mz1 - 0.35, mz1 + 0.05, mat_default=MAT_SUPER)
    bmesh.ops.recalc_face_normals(bm_mast, faces=bm_mast.faces)
    mesh_mast = bpy.data.meshes.new("SHIP_MAST_MESH")
    bm_mast.to_mesh(mesh_mast)
    bm_mast.free()
    obj_mast = bpy.data.objects.new("SHIP_MAST", mesh_mast)
    for m in materials:
        obj_mast.data.materials.append(m)
    obj_mast["provenance"] = "naval-rule"
    bpy.context.collection.objects.link(obj_mast)

    # Type-specific deck outfit
    bm_out = bmesh.new()
    outfit = rules["deck_outfit"]
    if outfit == "containers":
        # Container bay stacks forward and aft of accommodation
        bay_w = 0.42 * beam
        bay_h = min(0.62 * sh, max(5.2, 0.048 * loa))
        fwd_x0 = sx1 + max(2.5, 0.025 * loa)
        fwd_x1 = 0.36 * loa
        n_bays = max(2, min(8, int((fwd_x1 - fwd_x0) / 13.0)))
        step = (fwd_x1 - fwd_x0) / max(1, n_bays)
        for bi in range(n_bays):
            bx0 = fwd_x0 + bi * step + 0.4
            bx1 = fwd_x0 + (bi + 1) * step - 0.4
            # Slight step down toward bow for SOLAS bridge visibility line
            h_factor = 1.0 - 0.25 * (bi / max(1, n_bays))
            add_beveled_box(bm_out, bx0, bx1, -bay_w, bay_w, fb, fb + bay_h * h_factor, mat_default=MAT_FUNNEL if bi % 2 == 0 else MAT_HULL)
        aft_x0 = -0.44 * loa
        aft_x1 = sx0 - 2.0
        if aft_x1 - aft_x0 > 8.0:
            add_beveled_box(bm_out, aft_x0, aft_x1, -bay_w * 0.92, bay_w * 0.92, fb, fb + bay_h * 0.65, mat_default=MAT_HULL)
    elif outfit == "tanker_manifold":
        # Centreline pipe trunk / catwalk + transverse cargo manifold
        tx0, tx1 = sx1 + 1.5, 0.36 * loa
        add_beveled_box(bm_out, tx0, tx1, -0.09 * beam, 0.09 * beam, fb, fb + max(1.2, 0.014 * loa), mat_default=MAT_DECK)
        add_beveled_box(bm_out, -0.04 * loa, 0.04 * loa, -0.36 * beam, 0.36 * beam, fb, fb + max(1.6, 0.018 * loa), mat_default=MAT_SUPER)
    elif outfit == "bulk_hatches":
        hx0_all, hx1_all = sx1 + 2.0, 0.36 * loa
        n_hatches = max(3, min(7, int((hx1_all - hx0_all) / 18.0)))
        step = (hx1_all - hx0_all) / n_hatches
        hw = 0.34 * beam
        hh = max(1.6, 0.016 * loa)
        for hi in range(n_hatches):
            add_beveled_box(bm_out, hx0_all + hi * step + 1.2, hx0_all + (hi + 1) * step - 1.2, -hw, hw, fb, fb + hh, mat_default=MAT_DECK)
    elif outfit == "roro_ramp":
        # Stern vehicle ramp door at transom
        add_beveled_box(bm_out, -0.50 * loa, -0.48 * loa, -0.34 * beam, 0.34 * beam, fb * 0.25, fb * 0.95, mat_default=MAT_DECK)

    if len(bm_out.verts) > 0:
        bmesh.ops.recalc_face_normals(bm_out, faces=bm_out.faces)
        mesh_out = bpy.data.meshes.new("SHIP_DECK_OUTFIT_MESH")
        bm_out.to_mesh(mesh_out)
        bm_out.free()
        obj_out = bpy.data.objects.new("SHIP_DECK_OUTFIT", mesh_out)
        for m in materials:
            obj_out.data.materials.append(m)
        obj_out["provenance"] = "naval-rule"
        obj_out["outfit_kind"] = outfit
        bpy.context.collection.objects.link(obj_out)
    else:
        bm_out.free()


def enrich_and_verify_glb(glb_path: str, expected_loa: float, expected_beam: float, extras_payload: dict) -> dict:
    """Embeds CAELUS provenance metadata in glTF `asset.extras` and verifies size (< 5 MB)
    and exact LOA/beam accuracy (< 1%) directly from the exported GLB binary."""
    with open(glb_path, "rb") as f:
        raw = f.read()

    if len(raw) < 28:
        raise RuntimeError("Exported GLB is empty or truncated")
    magic, version, total_len = struct.unpack_from("<III", raw, 0)
    if magic != GLB_MAGIC or version != 2:
        raise RuntimeError(f"Invalid GLB header: magic={hex(magic)} version={version}")

    offset = 12
    gltf_json = None
    bin_chunk = b""
    while offset + 8 <= len(raw):
        c_len, c_type = struct.unpack_from("<II", raw, offset)
        c_data = raw[offset + 8 : offset + 8 + c_len]
        if c_type == CHUNK_JSON:
            gltf_json = json.loads(c_data.decode("utf-8"))
        elif c_type == CHUNK_BIN:
            bin_chunk = c_data
        offset += 8 + c_len

    if gltf_json is None:
        raise RuntimeError("GLB missing JSON chunk")

    # Measure world-space bounding box from POSITION accessors
    min_x, max_x = float("inf"), float("-inf")
    min_y, max_y = float("inf"), float("-inf")
    min_z, max_z = float("inf"), float("-inf")
    for mesh in gltf_json.get("meshes", []):
        for prim in mesh.get("primitives", []):
            pos_idx = prim.get("attributes", {}).get("POSITION")
            if pos_idx is None:
                continue
            acc = gltf_json["accessors"][pos_idx]
            mn = acc.get("min")
            mx = acc.get("max")
            if mn and mx and len(mn) == 3 and len(mx) == 3:
                min_x, max_x = min(min_x, mn[0]), max(max_x, mx[0])
                min_y, max_y = min(min_y, mn[1]), max(max_y, mx[1])
                min_z, max_z = min(min_z, mn[2]), max(max_z, mx[2])

    measured_loa = max_x - min_x
    measured_beam = max_z - min_z
    measured_height = max_y - min_y
    loa_err_pct = abs(measured_loa - expected_loa) / max(1e-6, expected_loa) * 100.0
    beam_err_pct = abs(measured_beam - expected_beam) / max(1e-6, expected_beam) * 100.0

    # Inject rich provenance metadata into glTF asset.extras
    asset = gltf_json.setdefault("asset", {"version": "2.0"})
    asset_extras = asset.setdefault("extras", {})
    asset_extras["caelusShip3d"] = {
        **extras_payload,
        "measured_loa_m": round(measured_loa, 3),
        "measured_beam_m": round(measured_beam, 3),
        "measured_height_m": round(measured_height, 3),
        "loa_error_pct": round(loa_err_pct, 4),
        "beam_error_pct": round(beam_err_pct, 4),
    }

    # Re-pack valid 4-byte-aligned GLB
    json_bytes = json.dumps(gltf_json, separators=(",", ":")).encode("utf-8")
    json_pad = (4 - (len(json_bytes) % 4)) % 4
    json_chunk = json_bytes + (b" " * json_pad)

    bin_pad = (4 - (len(bin_chunk) % 4)) % 4
    bin_padded = bin_chunk + (b"\x00" * bin_pad)

    new_total = 12 + 8 + len(json_chunk) + (8 + len(bin_padded) if bin_chunk else 0)
    out = bytearray(new_total)
    struct.pack_into("<III", out, 0, GLB_MAGIC, 2, new_total)
    struct.pack_into("<II", out, 12, len(json_chunk), CHUNK_JSON)
    out[20 : 20 + len(json_chunk)] = json_chunk
    if bin_chunk:
        b_off = 20 + len(json_chunk)
        struct.pack_into("<II", out, b_off, len(bin_padded), CHUNK_BIN)
        out[b_off + 8 : b_off + 8 + len(bin_padded)] = bin_padded

    with open(glb_path, "wb") as f:
        f.write(out)

    byte_size = len(out)
    if byte_size >= MAX_GLB_BYTES:
        raise RuntimeError(f"GLB size {byte_size} bytes exceeds 5 MB limit ({MAX_GLB_BYTES})")
    if loa_err_pct > 1.0:
        raise RuntimeError(f"LOA mismatch: measured {measured_loa:.3f}m vs official {expected_loa:.3f}m ({loa_err_pct:.2f}%)")
    if beam_err_pct > 1.0:
        raise RuntimeError(f"Beam mismatch: measured {measured_beam:.3f}m vs official {expected_beam:.3f}m ({beam_err_pct:.2f}%)")

    return {
        "bytes": byte_size,
        "measured_loa_m": round(measured_loa, 3),
        "measured_beam_m": round(measured_beam, 3),
        "measured_height_m": round(measured_height, 3),
        "loa_error_pct": round(loa_err_pct, 4),
        "beam_error_pct": round(beam_err_pct, 4),
    }


def main():
    args = parse_args()
    with open(args.input, "r", encoding="utf-8") as f:
        job_input = json.load(f)

    imo = str(job_input.get("imo", "0000000"))
    loa = float(job_input["loa_m"])
    beam = float(job_input["beam_m"])
    raw_draft = job_input.get("draft_m")
    draft_official = raw_draft is not None and float(raw_draft) > 0.3
    hull_type = classify_hull_type(job_input.get("ship_type"))
    if draft_official:
        draft = float(raw_draft)
    else:
        draft_ratio = 0.045 if hull_type == "catamaran" else 0.055 if hull_type in ("roro_ferry", "passenger") else 0.062
        draft = max(1.2, min(18.0, round(loa * draft_ratio, 2)))

    photo_view = str(job_input.get("photo_view", "starboard")).lower()
    # Blender -Y exports to glTF +Z (starboard); Blender +Y exports to glTF -Z (port)
    photo_y_sign = 1.0 if photo_view == "port" else -1.0
    bow_side = str(job_input.get("bow_side", "auto")).lower()

    # Reset Blender scene cleanly
    bpy.ops.wm.read_factory_settings(use_empty=True)

    rules = naval_type_rules(hull_type, loa, beam, draft)
    top_h_ref = rules["freeboard_m"] + rules["super_h"] + rules["funnel_h"] * 0.55

    with tempfile.TemporaryDirectory(prefix="caelus_blender_") as work_dir:
        photo_info = analyze_and_prepare_photo(args.photo, bow_side, work_dir)

        mat_anti = make_pbr_material("antifouling_red", (0.46, 0.12, 0.10), roughness=0.62, metallic=0.05)
        mat_hull = make_pbr_material("hull_paint", photo_info["hull_rgb"], roughness=0.52, metallic=0.08)
        mat_deck = make_pbr_material("deck_steel", (0.24, 0.27, 0.30), roughness=0.72, metallic=0.12)
        mat_super = make_pbr_material("superstructure_paint", photo_info["super_rgb"], roughness=0.48, metallic=0.06)
        mat_glass = make_pbr_material("bridge_glass", (0.04, 0.07, 0.11), roughness=0.08, metallic=0.85)
        mat_funnel = make_pbr_material("funnel_casing", rules["default_hull_rgb"], roughness=0.45, metallic=0.10)
        mat_livery = make_livery_material("ship_photo_livery", photo_info["image"])

        materials = [mat_anti, mat_hull, mat_deck, mat_super, mat_glass, mat_funnel, mat_livery]

        if hull_type == "catamaran":
            build_catamaran_hull(loa, beam, draft, rules, materials, photo_info, photo_y_sign, top_h_ref)
        else:
            build_lofted_monohull(loa, beam, draft, rules, materials, photo_info, photo_y_sign, top_h_ref)

        build_superstructure_and_outfit(loa, beam, rules, materials, photo_info, photo_y_sign, top_h_ref)

        os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)

        # Build Blender 4.2 compatible glTF export kwargs defensively
        export_kwargs = {
            "filepath": args.output,
            "export_format": "GLB",
            "export_yup": True,
            "export_apply": True,
            "export_extras": True,
            "export_texcoords": True,
            "export_normals": True,
            "export_materials": "EXPORT",
            "export_draco_mesh_compression_enable": False,
        }
        rna_props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
        if "export_image_format" in rna_props:
            export_kwargs["export_image_format"] = "JPEG"
        if "export_jpeg_quality" in rna_props:
            export_kwargs["export_jpeg_quality"] = 85

        bpy.ops.export_scene.gltf(**export_kwargs)

    provenance_fields = {
        "loa_m": {"value": loa, "source": "official-record"},
        "beam_m": {"value": beam, "source": "official-record"},
        "draft_m": {"value": draft, "source": "official-record" if draft_official else "naval-rule"},
        "freeboard_m": {"value": rules["freeboard_m"], "source": "naval-rule"},
        "superstructure_x_m": {"value": [round(rules["super_x0"], 2), round(rules["super_x1"], 2)], "source": "naval-rule"},
        "superstructure_height_m": {"value": rules["super_h"], "source": "naval-rule"},
        "funnel_x_m": {"value": round(rules["funnel_x"], 2), "source": "naval-rule"},
        "funnel_height_m": {"value": rules["funnel_h"], "source": "naval-rule"},
        "deck_outfit": {"value": rules["deck_outfit"], "source": "naval-rule"},
        "photographed_side_livery": {"value": photo_view, "source": "photo-measured"},
    }
    if hull_type == "catamaran":
        provenance_fields["wet_deck_m"] = {"value": rules["wet_deck_m"], "source": "naval-rule"}
        provenance_fields["demi_hull_beam_m"] = {"value": round(rules["demi_w_frac"] * beam, 2), "source": "naval-rule"}

    extras_payload = {
        "provenance": "blender-base",
        "engine": f"blender-{bpy.app.version_string.split()[0]}",
        "imo": imo,
        "hull_type": hull_type,
        "dimensions": provenance_fields,
    }
    stats = enrich_and_verify_glb(args.output, loa, beam, extras_payload)
    print(
        json.dumps(
            {
                "ok": True,
                "imo": imo,
                "hull_type": hull_type,
                "provenance": "blender-base",
                **stats,
            }
        )
    )


if __name__ == "__main__":
    main()
