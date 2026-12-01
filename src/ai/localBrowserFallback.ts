export interface LocalEmbeddingResult {
  vector: Float32Array;
  modelId: string;
  backend: "webgpu" | "wasm";
  durationMs: number;
}

type FeaturePipeline = (
  text: string,
  options: { pooling: "mean"; normalize: boolean }
) => Promise<{ data: Float32Array }>;

let cachedPipeline: FeaturePipeline | null = null;
let evictionTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleEviction(): void {
  if (evictionTimer) clearTimeout(evictionTimer);
  evictionTimer = setTimeout(() => {
    cachedPipeline = null;
    evictionTimer = null;
  }, 60_000);
}

export async function embedLocalOffline(
  text: string,
  localModelId = "Xenova/all-MiniLM-L6-v2"
): Promise<LocalEmbeddingResult> {
  const start = performance.now();
  const backend: "webgpu" | "wasm" = typeof navigator !== "undefined" && "gpu" in navigator ? "webgpu" : "wasm";

  if (!cachedPipeline) {
    const transformers = await import("@huggingface/transformers");
    transformers.env.allowRemoteModels = false;
    transformers.env.allowLocalModels = true;
    transformers.env.localModelPath = "/models/";
    cachedPipeline = (await transformers.pipeline("feature-extraction", localModelId, {
      device: backend,
    })) as unknown as FeaturePipeline;
  }

  const output = await cachedPipeline(text, { pooling: "mean", normalize: true });
  scheduleEviction();
  return { vector: output.data, modelId: localModelId, backend, durationMs: Math.round(performance.now() - start) };
}

export function evictLocalAiImmediately(): void {
  if (evictionTimer) clearTimeout(evictionTimer);
  evictionTimer = null;
  cachedPipeline = null;
}
