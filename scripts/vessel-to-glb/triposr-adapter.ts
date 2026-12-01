export interface TripoSrAdapterResult {
  ok: boolean;
  engine: 'triposr';
  glbBytes: Uint8Array | null;
  statusMessageTr: string;
}

/**
 * TripoSR (8 GB VRAM Hızlı Önizleme) Fotoğraf -> .GLB Yerel Üretim Adaptörü.
 */
export async function generateGlbViaTripoSR(params: {
  photoSourceUrlOrBase64: string;
  endpointUrl?: string;
  timeoutMs?: number;
}): Promise<TripoSrAdapterResult> {
  const endpoint = params.endpointUrl ?? 'http://127.0.0.1:7862/api/triposr';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), params.timeoutMs ?? 6000);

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
          engine: 'triposr',
          glbBytes: buf,
          statusMessageTr: 'TripoSR hızlı 3B gemi önizleme modeli üretildi.',
        };
      }
    }
  } catch {
    clearTimeout(timer);
  }

  return {
    ok: false,
    engine: 'triposr',
    glbBytes: null,
    statusMessageTr: 'TripoSR yerel üretim servisi bekleniyor.',
  };
}
