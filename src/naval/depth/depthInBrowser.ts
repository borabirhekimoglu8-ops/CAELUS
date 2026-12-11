/**
 * Open AI models for the depth twin, run in the browser with onnxruntime-web (no key, nothing leaves
 * the device): Depth Anything V2 Small (relative depth). The model file come from this app's own origin
 * (`/api/v1/ai-models/<id>`) and are kept in the browser's cache after the first download.
 */
import type { RawRgbaImage } from '../silhouetteExtractor';
import type { OrtLike, OrtSessionLike } from '../inapp3d/u2netSegmenter';

const MEAN = [0.485, 0.456, 0.406] as const;
const STD = [0.229, 0.224, 0.225] as const;
const MODEL_CACHE = 'caelus-ai-models-v1';

/** Depth Anything works on a 518 px tall input, both sides multiples of 14. */
export function depthInputSize(width: number, height: number): { w: number; h: number } {
  const h = 518;
  const w = Math.max(14, Math.min(1036, Math.round(((width / height) * h) / 14) * 14));
  return { w, h };
}

/** Photo → ImageNet-normalised CHW tensor data at w×h (bilinear). */
export function normalisedChw(image: RawRgbaImage, w: number, h: number): Float32Array {
  const plane = w * h;
  const out = new Float32Array(plane * 3);
  const { width: W, height: H, rgba } = image;
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, Math.min(H - 1, ((y + 0.5) * H) / h - 0.5));
    const y0 = Math.floor(fy), y1 = Math.min(H - 1, y0 + 1), ay = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, Math.min(W - 1, ((x + 0.5) * W) / w - 0.5));
      const x0 = Math.floor(fx), x1 = Math.min(W - 1, x0 + 1), ax = fx - x0;
      for (let c = 0; c < 3; c++) {
        const v =
          (rgba[(y0 * W + x0) * 4 + c] * (1 - ax) + rgba[(y0 * W + x1) * 4 + c] * ax) * (1 - ay) +
          (rgba[(y1 * W + x0) * 4 + c] * (1 - ax) + rgba[(y1 * W + x1) * 4 + c] * ax) * ay;
        out[c * plane + y * w + x] = (v / 255 - MEAN[c]) / STD[c];
      }
    }
  }
  return out;
}

/** A w×h map → the photo's resolution (bilinear), optionally through a sigmoid. */
export function resizeMap(data: ArrayLike<number>, w: number, h: number, W: number, H: number, sigmoid = false): Float32Array {
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const fy = Math.max(0, Math.min(h - 1, ((y + 0.5) * h) / H - 0.5));
    const y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), ay = fy - y0;
    for (let x = 0; x < W; x++) {
      const fx = Math.max(0, Math.min(w - 1, ((x + 0.5) * w) / W - 0.5));
      const x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), ax = fx - x0;
      let v =
        (Number(data[y0 * w + x0]) * (1 - ax) + Number(data[y0 * w + x1]) * ax) * (1 - ay) +
        (Number(data[y1 * w + x0]) * (1 - ax) + Number(data[y1 * w + x1]) * ax) * ay;
      if (sigmoid) v = 1 / (1 + Math.exp(-v));
      out[y * W + x] = v;
    }
  }
  return out;
}

/** Relative inverse depth (larger = nearer) at the photo's resolution. */
export async function runDepthSession(ort: OrtLike, session: OrtSessionLike, image: RawRgbaImage): Promise<Float32Array> {
  const { w, h } = depthInputSize(image.width, image.height);
  const input = new ort.Tensor('float32', normalisedChw(image, w, h), [1, 3, h, w]);
  const out = await session.run({ [session.inputNames[0]]: input });
  const r = out[session.outputNames[0]];
  const dims = r.dims;
  const oh = dims[dims.length - 2], ow = dims[dims.length - 1];
  return resizeMap(r.data as ArrayLike<number>, ow, oh, image.width, image.height);
}

async function modelBytes(id: string, onProgress?: (fraction: number) => void): Promise<Uint8Array> {
  const url = `/api/v1/ai-models/${id}`;
  const cache = typeof caches !== 'undefined' ? await caches.open(MODEL_CACHE).catch(() => null) : null;
  const cached = cache ? await cache.match(url) : undefined;
  const resp = cached ?? (await fetch(url));
  if (!resp.ok || !resp.body) throw new Error(`AI_MODEL_HTTP_${resp.status}`);
  if (!cached && cache) await cache.put(url, resp.clone()).catch(() => undefined);
  const total = Number(resp.headers.get('content-length') || 0);
  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.byteLength;
    if (total && onProgress) onProgress(Math.min(1, got / total));
  }
  const bytes = new Uint8Array(got);
  let off = 0;
  for (const c of chunks) { bytes.set(c, off); off += c.byteLength; }
  return bytes;
}

let ortPromise: Promise<OrtLike> | null = null;
async function loadOrt(): Promise<OrtLike> {
  const [ortModule, wasmModule] = await Promise.all([
    import('onnxruntime-web/wasm'),
    import('onnxruntime-web/ort-wasm-simd-threaded.wasm?url'),
  ]);
  const ort = ortModule as unknown as OrtLike;
  if (ort.env?.wasm) {
    ort.env.wasm.wasmPaths = { wasm: (wasmModule as { default: string }).default };
    const isolated = typeof globalThis !== 'undefined' && (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated === true;
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 1 : 1;
    ort.env.wasm.numThreads = isolated ? Math.max(1, Math.min(4, cores)) : 1;
    ort.env.wasm.proxy = false;
  }
  return ort;
}

const sessions = new Map<string, Promise<OrtSessionLike>>();
async function loadSession(id: string, onProgress?: (fraction: number) => void): Promise<{ ort: OrtLike; session: OrtSessionLike }> {
  if (!ortPromise) ortPromise = loadOrt().catch((e) => { ortPromise = null; throw e; });
  const ort = await ortPromise;
  if (!sessions.has(id)) {
    sessions.set(
      id,
      modelBytes(id, onProgress)
        .then((bytes) => ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }))
        .catch((e) => { sessions.delete(id); throw e; })
    );
  }
  return { ort, session: await sessions.get(id)! };
}

export async function estimateDepthInBrowser(image: RawRgbaImage, onProgress?: (fraction: number) => void): Promise<Float32Array> {
  const s = await loadSession('depth-anything-v2-small', onProgress);
  return runDepthSession(s.ort, s.session, image);
}
