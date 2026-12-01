export interface ImageTo3DAdapterResult {
  ok: boolean;
  engine: 'trellis2';
  glbBytes: Uint8Array | null;
  statusMessageTr: string;
}

/**
 * Microsoft TRELLIS.2 Birincil Fotoğraf -> Dokulu 3B .GLB Yerel Adaptörü.
 */
export async function generateGlbViaTrellis2(params: {
  photoSourceUrlOrBase64: string;
  endpointUrl?: string;
  timeoutMs?: number;
}): Promise<ImageTo3DAdapterResult> {
  const endpoint = params.endpointUrl ?? 'http://127.0.0.1:7860/api/trellis2';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), params.timeoutMs ?? 8000);

  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify({ image: params.photoSourceUrlOrBase64, format: 'glb' }),
    });
    clearTimeout(timer);
    if (resp.ok) {
      const buf = new Uint8Array(await resp.arrayBuffer());
      if (buf.byteLength > 64) {
        return {
          ok: true,
          engine: 'trellis2',
          glbBytes: buf,
          statusMessageTr: 'TRELLIS.2 dokulu 3B gemi modeli üretildi.',
        };
      }
    }
  } catch {
    clearTimeout(timer);
  }

  return {
    ok: false,
    engine: 'trellis2',
    glbBytes: null,
    statusMessageTr: 'TRELLIS.2 yerel üretim servisi bekleniyor.',
  };
}
