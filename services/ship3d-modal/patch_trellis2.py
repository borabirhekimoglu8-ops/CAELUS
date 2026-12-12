"""Patch a TRELLIS.2 checkout for CAELUS licensing rules.

1. o_voxel/postprocess.py bakes textures with uv_raster instead of nvdiffrast
   (nvdiffrast's licence forbids commercial use).
2. The image pipeline no longer loads BRIA RMBG-2.0 (non-commercial licence);
   the app always sends its own alpha-masked cutout.

Usage: python patch_trellis2.py <TRELLIS.2 checkout>
Fails loudly if the upstream code no longer matches, so a silent mismatch can't ship.
"""
import os
import sys

OLD_IMPORT = "import nvdiffrast.torch as dr\n"
NEW_IMPORT = "from .uv_raster import rasterize_uv, interpolate as uv_interpolate\n"

OLD_BAKE_START = "    # Setup differentiable rasterizer context\n"
OLD_BAKE_END = "    valid_pos = pos[mask]\n"
NEW_BAKE = (
    "    # UV-space rasterization without nvdiffrast (see uv_raster.py)\n"
    "    face_id, bary = rasterize_uv(out_uvs, out_faces, texture_size)\n"
    "    mask = face_id >= 0\n"
    "    pos = uv_interpolate(out_vertices, out_faces, face_id, bary)\n"
    "    valid_pos = pos[mask]\n"
)


OLD_REMBG = "        pipeline.rembg_model = getattr(rembg, args['rembg_model']['name'])(**args['rembg_model']['args'])\n"
NEW_REMBG = "        pipeline.rembg_model = None  # CAELUS: no RMBG-2.0; inputs arrive pre-masked\n"


def patch_postprocess(path: str) -> None:
    src = open(path, encoding="utf-8").read()
    if OLD_IMPORT not in src:
        raise SystemExit("nvdiffrast import not found: upstream changed")
    start = src.index(OLD_BAKE_START)
    end = src.index(OLD_BAKE_END, start) + len(OLD_BAKE_END)
    block = src[start:end]
    if "dr.rasterize" not in block or "dr.interpolate" not in block:
        raise SystemExit("bake block does not match: upstream changed")
    src = src.replace(OLD_IMPORT, NEW_IMPORT).replace(block, NEW_BAKE)
    if "dr." in src:
        raise SystemExit("nvdiffrast still referenced after patch")
    open(path, "w", encoding="utf-8").write(src)
    print("patched", path)


def patch_pipeline(path: str) -> None:
    src = open(path, encoding="utf-8").read()
    if src.count(OLD_REMBG) != 1:
        raise SystemExit("rembg loader not found: upstream changed")
    open(path, "w", encoding="utf-8").write(src.replace(OLD_REMBG, NEW_REMBG))
    print("patched", path)


def main(root: str) -> None:
    patch_postprocess(os.path.join(root, "o-voxel", "o_voxel", "postprocess.py"))
    patch_pipeline(os.path.join(root, "trellis2", "pipelines", "trellis2_image_to_3d.py"))


if __name__ == "__main__":
    main(sys.argv[1])
