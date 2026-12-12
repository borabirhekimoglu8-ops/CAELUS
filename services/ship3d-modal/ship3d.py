"""CAELUS ship photo -> 3D (TRELLIS.2, MIT) on Modal serverless GPU.

Deploy:   modal deploy services/ship3d-modal/ship3d.py
Needs:    a Modal secret named "huggingface-secret" with HF_TOKEN (read token of an
          account that accepted the DINOv3 licence, which TRELLIS.2 uses as
          its image encoder).

The endpoint takes an alpha-masked ship cutout (RGBA PNG, base64) and returns a
textured GLB. It never removes backgrounds itself (the app sends its own
U2-Net cutout), and it bakes textures without nvdiffrast (see uv_raster.py).

Cost guard: a Modal Dict counts runs per UTC day; past DAILY_LIMIT the endpoint
answers 429 instead of starting the GPU. On a Starter workspace without a
payment method Modal also stops work when the monthly free credit is used up.
"""
import base64
import io
import os
import time

import modal

TRELLIS2_COMMIT = "75fbf0183001ed9876c8dbb35de6b68552ee08bd"
UTILS3D_COMMIT = "9a4eb15e4021b67b12c460c7057d642626897ec8"
CUDA_ARCHS = "8.0;8.6;8.9;9.0"
GPU = "L40S"
DAILY_LIMIT = int(os.environ.get("CAELUS_SHIP3D_DAILY_LIMIT", "40"))
MAX_IMAGE_BYTES = 12 * 1024 * 1024
HERE = os.path.dirname(os.path.abspath(__file__))

image = (
    modal.Image.from_registry("nvidia/cuda:12.4.1-devel-ubuntu22.04", add_python="3.11")
    .apt_install("git", "build-essential", "ninja-build", "libgl1", "libglib2.0-0", "libjpeg-dev")
    .pip_install(
        "torch==2.6.0",
        "torchvision==0.21.0",
        "xformers==0.0.29.post3",
        index_url="https://download.pytorch.org/whl/cu124",
    )
    .pip_install(
        "pillow==11.1.0",
        "imageio==2.37.0",
        "tqdm",
        "easydict==1.13",
        "opencv-python-headless==4.11.0.86",
        "trimesh==4.6.4",
        "transformers==4.57.3",
        "zstandard==0.23.0",
        "kornia==0.8.0",
        "timm==1.0.15",
        "numpy<2.3",
        "fastapi[standard]",
        "huggingface_hub",
        f"git+https://github.com/EasternJournalist/utils3d.git@{UTILS3D_COMMIT}",
    )
    .env({"TORCH_CUDA_ARCH_LIST": CUDA_ARCHS, "MAX_JOBS": "8"})
    .run_commands(
        f"git clone https://github.com/microsoft/TRELLIS.2.git /opt/trellis2 && cd /opt/trellis2 && git checkout {TRELLIS2_COMMIT}",
        "git clone --recursive https://github.com/JeffreyXiang/CuMesh.git /opt/ext/CuMesh && pip install /opt/ext/CuMesh --no-build-isolation",
        "git clone --recursive https://github.com/JeffreyXiang/FlexGEMM.git /opt/ext/FlexGEMM && pip install /opt/ext/FlexGEMM --no-build-isolation",
    )
    .add_local_file(os.path.join(HERE, "uv_raster.py"), "/opt/caelus/uv_raster.py", copy=True)
    .add_local_file(os.path.join(HERE, "patch_trellis2.py"), "/opt/caelus/patch_trellis2.py", copy=True)
    .run_commands(
        "cp /opt/caelus/uv_raster.py /opt/trellis2/o-voxel/o_voxel/uv_raster.py",
        "python /opt/caelus/patch_trellis2.py /opt/trellis2",
        "pip install /opt/trellis2/o-voxel --no-build-isolation",
    )
    .env({
        "PYTHONPATH": "/opt/trellis2",
        "ATTN_BACKEND": "xformers",
        "SPARSE_ATTN_BACKEND": "xformers",
        "PYTORCH_CUDA_ALLOC_CONF": "expandable_segments:True",
        "HF_HOME": "/models/hf",
        "OPENCV_IO_ENABLE_OPENEXR": "1",
    })
)

app = modal.App("caelus-ship-3d", image=image)
models = modal.Volume.from_name("caelus-ship3d-models", create_if_missing=True)
usage = modal.Dict.from_name("caelus-ship3d-usage", create_if_missing=True)

PIPELINE_TYPES = {"512": "512", "1024": "1024_cascade", "1536": "1536_cascade"}


def _square_premultiplied(img):
    """Crop an RGBA cutout to a square around the object and premultiply alpha (TRELLIS.2 input)."""
    import numpy as np
    from PIL import Image

    if img.mode != "RGBA":
        raise ValueError("send an RGBA cutout")
    a = np.array(img)
    if np.all(a[:, :, 3] == 255):
        raise ValueError("the cutout has no transparent background")
    scale = min(1.0, 1024 / max(img.size))
    if scale < 1:
        img = img.resize((int(img.width * scale), int(img.height * scale)), Image.Resampling.LANCZOS)
        a = np.array(img)
    pts = np.argwhere(a[:, :, 3] > 0.8 * 255)
    if len(pts) == 0:
        raise ValueError("the mask is empty")
    x0, y0, x1, y1 = pts[:, 1].min(), pts[:, 0].min(), pts[:, 1].max(), pts[:, 0].max()
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    size = max(x1 - x0, y1 - y0)
    img = img.crop((cx - size // 2, cy - size // 2, cx + size // 2, cy + size // 2))
    f = np.array(img).astype(np.float32) / 255
    rgb = f[:, :, :3] * f[:, :, 3:4]
    return Image.fromarray((rgb * 255).astype(np.uint8))


# Modal's "Hugging Face" secret template is named "huggingface-secret".
HF_SECRET = os.environ.get("CAELUS_SHIP3D_HF_SECRET", "huggingface-secret")


@app.cls(
    gpu=GPU,
    volumes={"/models": models},
    secrets=[modal.Secret.from_name(HF_SECRET)],
    timeout=600,
    scaledown_window=60,
    max_containers=2,
)
class Ship3D:
    @modal.enter()
    def load(self):
        import torch
        from trellis2.pipelines import Trellis2ImageTo3DPipeline

        # The template stores HF_TOKEN; accept the other common key names too.
        for key in ("HUGGINGFACE_TOKEN", "HUGGING_FACE_HUB_TOKEN", "HF_API_TOKEN"):
            if not os.environ.get("HF_TOKEN") and os.environ.get(key):
                os.environ["HF_TOKEN"] = os.environ[key]
        t = time.time()
        self.pipeline = Trellis2ImageTo3DPipeline.from_pretrained("microsoft/TRELLIS.2-4B")
        self.pipeline.low_vram = False
        self.pipeline.cuda()
        models.commit()
        torch.backends.cuda.matmul.allow_tf32 = True
        print(f"pipeline ready in {time.time() - t:.1f}s")

    def _generate(self, png: bytes, resolution: str, seed: int, faces: int, texture: int) -> bytes:
        import tempfile

        import o_voxel
        import torch
        from PIL import Image

        img = _square_premultiplied(Image.open(io.BytesIO(png)))
        mesh = self.pipeline.run(
            img,
            seed=seed,
            preprocess_image=False,
            pipeline_type=PIPELINE_TYPES[resolution],
        )[0]
        mesh.simplify(16777216)
        glb = o_voxel.postprocess.to_glb(
            vertices=mesh.vertices,
            faces=mesh.faces,
            attr_volume=mesh.attrs,
            coords=mesh.coords,
            attr_layout=self.pipeline.pbr_attr_layout,
            grid_size=round(1 / mesh.voxel_size),
            aabb=[[-0.5, -0.5, -0.5], [0.5, 0.5, 0.5]],
            decimation_target=faces,
            texture_size=texture,
            remesh=True,
            remesh_band=1,
            remesh_project=0,
        )
        with tempfile.NamedTemporaryFile(suffix=".glb") as f:
            glb.export(f.name, extension_webp=True)
            data = open(f.name, "rb").read()
        torch.cuda.empty_cache()
        return data

    @modal.method()
    def run(self, png: bytes, resolution: str, seed: int, faces: int, texture: int) -> dict:
        t = time.time()
        try:
            glb = self._generate(png, resolution, seed, faces, texture)
        except ValueError as e:
            return {"ok": False, "error": "bad_cutout", "detail": str(e)}
        return {"ok": True, "glb": glb, "seconds": round(time.time() - t, 1), "resolution": resolution}


web_image = modal.Image.debian_slim(python_version="3.11").pip_install("fastapi[standard]")


@app.function(image=web_image, max_containers=4)
@modal.asgi_app(label="caelus-ship3d")
def web():
    """Small CPU front door: start a job, then poll it. Polling never wakes the GPU."""
    from fastapi import FastAPI, Request, Response
    from fastapi.responses import JSONResponse

    api = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    @api.post("/jobs")
    async def submit(request: Request):
        try:
            body = await request.json()
        except Exception:
            return JSONResponse({"ok": False, "error": "bad_json"}, status_code=400)
        day = time.strftime("%Y-%m-%d", time.gmtime())
        used = await usage.get.aio(day, 0)
        if used >= DAILY_LIMIT:
            return JSONResponse({"ok": False, "error": "daily_limit", "limit": DAILY_LIMIT}, status_code=429)
        try:
            png = base64.b64decode(str(body.get("image_png_base64", "")), validate=True)
        except Exception:
            return JSONResponse({"ok": False, "error": "bad_image"}, status_code=400)
        if len(png) < 128 or len(png) > MAX_IMAGE_BYTES or png[:8] != b"\x89PNG\r\n\x1a\n":
            return JSONResponse({"ok": False, "error": "bad_image"}, status_code=400)
        resolution = str(body.get("resolution", "1024"))
        if resolution not in PIPELINE_TYPES:
            return JSONResponse({"ok": False, "error": "bad_resolution"}, status_code=400)
        seed = int(body.get("seed", 0)) & 0x7FFFFFFF
        faces = max(20000, min(int(body.get("faces", 120000)), 300000))
        texture = 2048 if int(body.get("texture", 1024)) >= 2048 else 1024
        await usage.put.aio(day, used + 1)
        call = await Ship3D().run.spawn.aio(png, resolution, seed, faces, texture)
        return {"ok": True, "job": call.object_id, "runs_today": used + 1, "limit": DAILY_LIMIT}

    @api.get("/jobs/{job}")
    async def result(job: str):
        if not job.startswith("fc-") or len(job) > 64:
            return JSONResponse({"ok": False, "error": "bad_job"}, status_code=400)
        call = modal.FunctionCall.from_id(job)
        try:
            out = await call.get.aio(timeout=0)
        except TimeoutError:
            return JSONResponse({"ok": True, "status": "running"}, status_code=202)
        except Exception as e:
            return JSONResponse({"ok": False, "error": "job_failed", "detail": type(e).__name__}, status_code=502)
        if not out.get("ok"):
            return JSONResponse(out, status_code=422)
        return Response(
            content=out["glb"],
            media_type="model/gltf-binary",
            headers={
                "x-caelus-engine": "trellis2-4b",
                "x-caelus-resolution": out["resolution"],
                "x-caelus-seconds": str(out["seconds"]),
            },
        )

    @api.get("/health")
    async def health():
        day = time.strftime("%Y-%m-%d", time.gmtime())
        return {"ok": True, "engine": "trellis2-4b", "runs_today": await usage.get.aio(day, 0), "limit": DAILY_LIMIT}

    return api
