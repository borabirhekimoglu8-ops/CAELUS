export interface LocalEmbeddingResult {
  vector: Float32Array;
  modelId: string;
  backend: "deterministic-cpu";
  durationMs: number;
}

const EMBED_DIM = 384;
let cachedWorkspaceCount = 0;

/**
 * Zero-dependency deterministic local 384D feature-hashing vectorizer
 * (replaces 26 MB ONNX Runtime / Transformers WASM with <1 ms browser-native hashing).
 */
export async function embedLocalOffline(
  text: string,
  localModelId = "caelus-deterministic-trigram-384"
): Promise<LocalEmbeddingResult> {
  const start = typeof performance !== "undefined" ? performance.now() : 0;
  const vec = new Float32Array(EMBED_DIM);
  const normalized = text.trim().toLowerCase();

  if (normalized.length > 0) {
    const padded = ` ${normalized} `;
    for (let i = 0; i <= padded.length - 3; i++) {
      let h = 2166136261;
      for (let k = 0; k < 3; k++) {
        h ^= padded.charCodeAt(i + k);
        h = Math.imul(h, 16777619);
      }
      const idx = (h >>> 0) % EMBED_DIM;
      const sign = ((h >>> 31) & 1) === 0 ? 1 : -1;
      vec[idx] += sign;
    }

    let normSq = 0;
    for (let i = 0; i < EMBED_DIM; i++) {
      normSq += vec[i] * vec[i];
    }
    const invNorm = normSq > 0 ? 1 / Math.sqrt(normSq) : 0;
    if (invNorm > 0) {
      for (let i = 0; i < EMBED_DIM; i++) {
        vec[i] *= invNorm;
      }
    }
  }

  cachedWorkspaceCount += 1;
  const end = typeof performance !== "undefined" ? performance.now() : start;
  return {
    vector: vec,
    modelId: localModelId,
    backend: "deterministic-cpu",
    durationMs: Math.max(0, Math.round(end - start)),
  };
}

export function evictLocalAiImmediately(): void {
  cachedWorkspaceCount = 0;
}

export function getLocalVectorizerInvocationCount(): number {
  return cachedWorkspaceCount;
}
