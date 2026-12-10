/**
 * In-app vessel segmentation: U²-Net-p salient-object network (Apache-2.0, 4.6 MB ONNX) run with
 * onnxruntime-web (MIT) on WebAssembly inside the user's browser. No server, no third-party API.
 *
 * The network returns a soft foreground map for the photo's main subject. For a ship photo that is the
 * whole vessel above the water, masts and funnel included; sky, sea and quay are background.
 */
import type { RawRgbaImage } from '../silhouetteExtractor';

export const U2NET_INPUT_SIZE = 320;
export const U2NET_MODEL_URL = '/models/u2netp.onnx';

const MEAN = [0.485, 0.456, 0.406] as const;
const STD = [0.229, 0.224, 0.225] as const;

/** Minimal slice of the onnxruntime API this module needs (keeps node tests and the browser on one path). */
export interface OrtLike {
  Tensor: new (type: 'float32', data: Float32Array, dims: readonly number[]) => unknown;
  InferenceSession: {
    create(model: Uint8Array | ArrayBuffer | string, options?: Record<string, unknown>): Promise<OrtSessionLike>;
  };
  env?: { wasm?: { wasmPaths?: unknown; numThreads?: number; proxy?: boolean } };
}

export interface OrtSessionLike {
  readonly inputNames: readonly string[];
  readonly outputNames: readonly string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, { data: unknown; dims: readonly number[] }>>;
}

function sampleBilinearRgb(img: RawRgbaImage, fx: number, fy: number, out: number[]): void {
  const x = Math.max(0, Math.min(img.width - 1, fx));
  const y = Math.max(0, Math.min(img.height - 1, fy));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(img.width - 1, x0 + 1);
  const y1 = Math.min(img.height - 1, y0 + 1);
  const ax = x - x0;
  const ay = y - y0;
  const d = img.rgba;
  for (let c = 0; c < 3; c++) {
    const p00 = d[(y0 * img.width + x0) * 4 + c];
    const p10 = d[(y0 * img.width + x1) * 4 + c];
    const p01 = d[(y1 * img.width + x0) * 4 + c];
    const p11 = d[(y1 * img.width + x1) * 4 + c];
    out[c] = (p00 * (1 - ax) + p10 * ax) * (1 - ay) + (p01 * (1 - ax) + p11 * ax) * ay;
  }
}

/** Photo → normalised CHW float tensor data, exactly as the U²-Net reference preprocessing. */
export function u2netInputTensorData(image: RawRgbaImage, size = U2NET_INPUT_SIZE): Float32Array {
  const plane = size * size;
  const raw = new Float32Array(plane * 3);
  const px = [0, 0, 0];
  let maxV = 1e-6;
  for (let y = 0; y < size; y++) {
    const fy = ((y + 0.5) * image.height) / size - 0.5;
    for (let x = 0; x < size; x++) {
      const fx = ((x + 0.5) * image.width) / size - 0.5;
      sampleBilinearRgb(image, fx, fy, px);
      const i = y * size + x;
      raw[i] = px[0];
      raw[plane + i] = px[1];
      raw[2 * plane + i] = px[2];
      if (px[0] > maxV) maxV = px[0];
      if (px[1] > maxV) maxV = px[1];
      if (px[2] > maxV) maxV = px[2];
    }
  }
  for (let c = 0; c < 3; c++) {
    const off = c * plane;
    for (let i = 0; i < plane; i++) raw[off + i] = (raw[off + i] / maxV - MEAN[c]) / STD[c];
  }
  return raw;
}

/** Network output (size×size) → min-max normalised soft mask at the photo's resolution. */
export function u2netOutputToMask(
  output: ArrayLike<number>,
  size: number,
  targetWidth: number,
  targetHeight: number
): Float32Array {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < size * size; i++) {
    const v = output[i];
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const span = hi - lo > 1e-6 ? hi - lo : 1;
  const mask = new Float32Array(targetWidth * targetHeight);
  for (let y = 0; y < targetHeight; y++) {
    const fy = Math.max(0, Math.min(size - 1, ((y + 0.5) * size) / targetHeight - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(size - 1, y0 + 1);
    const ay = fy - y0;
    for (let x = 0; x < targetWidth; x++) {
      const fx = Math.max(0, Math.min(size - 1, ((x + 0.5) * size) / targetWidth - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(size - 1, x0 + 1);
      const ax = fx - x0;
      const v =
        (output[y0 * size + x0] * (1 - ax) + output[y0 * size + x1] * ax) * (1 - ay) +
        (output[y1 * size + x0] * (1 - ax) + output[y1 * size + x1] * ax) * ay;
      mask[y * targetWidth + x] = (v - lo) / span;
    }
  }
  return mask;
}

/** Runs one forward pass of an already created U²-Net session. */
export async function runU2netSession(
  ort: OrtLike,
  session: OrtSessionLike,
  image: RawRgbaImage
): Promise<Float32Array> {
  const size = U2NET_INPUT_SIZE;
  const input = new ort.Tensor('float32', u2netInputTensorData(image, size), [1, 3, size, size]);
  const out = await session.run({ [session.inputNames[0]]: input });
  const first = out[session.outputNames[0]];
  const data = first?.data as ArrayLike<number> | undefined;
  if (!data || data.length < size * size) throw new Error('U2NET_EMPTY_OUTPUT');
  return u2netOutputToMask(data, size, image.width, image.height);
}

let browserSession: Promise<{ ort: OrtLike; session: OrtSessionLike }> | null = null;

async function loadBrowserSession(): Promise<{ ort: OrtLike; session: OrtSessionLike }> {
  const [ortModule, wasmModule] = await Promise.all([
    import('onnxruntime-web/wasm'),
    // The WebAssembly binary is served from this app's own origin (bundled asset, CSP-safe).
    import('onnxruntime-web/ort-wasm-simd-threaded.wasm?url'),
  ]);
  const ort = ortModule as unknown as OrtLike;
  if (ort.env?.wasm) {
    ort.env.wasm.wasmPaths = { wasm: (wasmModule as { default: string }).default };
    // The app is not cross-origin isolated, so SharedArrayBuffer threads are unavailable.
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
  }
  const resp = await fetch(U2NET_MODEL_URL);
  if (!resp.ok) throw new Error(`U2NET_MODEL_HTTP_${resp.status}`);
  const modelBytes = new Uint8Array(await resp.arrayBuffer());
  const session = await ort.InferenceSession.create(modelBytes, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
  return { ort, session };
}

/**
 * Soft vessel mask (0..1 per pixel) for a photo, computed in the browser. The model and runtime are
 * downloaded once from this app's own origin and kept for the session.
 */
export async function segmentVesselInBrowser(image: RawRgbaImage): Promise<Float32Array> {
  if (!browserSession) {
    browserSession = loadBrowserSession().catch((err) => {
      browserSession = null;
      throw err;
    });
  }
  const { ort, session } = await browserSession;
  return runU2netSession(ort, session, image);
}
