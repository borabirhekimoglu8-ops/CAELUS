# CAELUS ship photo → 3D GPU service (TRELLIS.2)

The Fleet Studio's "AI (TRELLIS.2)" engine sends the ship cut out of a photo (U²-Net-p, in the browser) to
`/api/v1/fleet/ship3d` on the app's own origin. That Worker route forwards it to this service, which runs
[Microsoft TRELLIS.2](https://github.com/microsoft/TRELLIS.2) (MIT) on a Modal serverless GPU and returns a
textured GLB. The browser then fits it to the official length and beam (`src/naval/gen3d/generativeGlbFit.ts`).
Without the service, or when it is busy or over today's limit, the studio builds the depth twin instead.

## Licences

| Part | Licence | Used |
| --- | --- | --- |
| TRELLIS.2 code and `microsoft/TRELLIS.2-4B` weights | MIT | yes |
| DINOv3 ViT-L/16 (image encoder of TRELLIS.2) | DINOv3 License (commercial use allowed; trade-control and military-use limits) | yes, gated download |
| CuMesh, FlexGEMM, utils3d | MIT | yes |
| nvdiffrast | NVIDIA Source Code License (non-commercial) | **no**: `uv_raster.py` replaces the two calls in `o_voxel.postprocess.to_glb` |
| BRIA RMBG-2.0 (TRELLIS.2's background remover) | CC BY-NC 4.0 | **no**: `patch_trellis2.py` stops the pipeline loading it; the app sends its own cutout |

`patch_trellis2.py` fails the image build if upstream code changes, so a patch can never silently stop applying.

## Cost

GPU: one L40S (48 GB), about $0.000553/s. A 1024³ model takes roughly a minute of GPU, plus model loading on a
cold start. The front door (`web`) runs on CPU and only spawns the GPU job, so polling never keeps a GPU awake.
`DAILY_LIMIT` (default 40 a day, env `CAELUS_SHIP3D_DAILY_LIMIT`) answers 429 past the limit. On a Modal Starter
workspace with no payment method, work stops when the monthly free credit is used up.

## Deploy (once, from a machine that can reach Modal's gRPC API)

1. Modal account (Starter, no card). `pip install modal` then `modal token new` (approve in the browser).
2. Accept the DINOv3 licence on Hugging Face with the account whose read token you use, then create the Modal
   secret `huggingface-secret` with `HF_TOKEN` (another name: set `CAELUS_SHIP3D_HF_SECRET` when deploying) (Modal dashboard, Secrets, "Hugging Face" template).
3. `modal deploy services/ship3d-modal/ship3d.py`. The first image build compiles CuMesh, FlexGEMM and o-voxel
   (CUDA 12.4, sm 80/86/89/90). The first job downloads the weights into the `caelus-ship3d-models` volume.
4. Set the Worker variable `CAELUS_SHIP3D_URL` to the printed `web` URL (`https://<workspace>--caelus-ship3d.modal.run`).

Endpoints: `POST /jobs` `{image_png_base64, resolution, seed, faces, texture}` → `{job}`;
`GET /jobs/{job}` → 202 while running, the GLB when done; `GET /health`.

## Tests

`uv_raster.py` was checked against a brute-force rasterizer (identical coverage, interpolation error 1e-7).
The Worker route, the GLB fit and the browser client are covered by `tests/naval/generative-glb-fit.test.ts`.
