export interface HunyuanAdapterResult {
  ok: boolean;
  engine: 'hunyuan3d2';
  glbBytes: Uint8Array | null;
  statusMessageTr: string;
}

/**
 * Tencent Hunyuan3D-2 PBR Dokulu 3B .GLB Yerel Üretim Adaptörü.
 */
export async function generateGlbViaHunyuan3D2(params: {
  photoSourceUrlOrBase64: string;
  endpointUrl?: string;
  timeoutMs?: number;
}): Promise<HunyuanAdapterResult> {
  const endpoint = params.endpointUrl ?? 'http://127.0.0.1:7861/api/hunyuan3d2';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), params.timeoutMs ?? 8000);

  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify({ image: params.photoSourceUrlOrBase64, pbr: true, format: 'glb' }),
    });
    clearTimeout(timer);
    if (resp.ok) {
      const buf = new Uint8Array(await resp.arrayBuffer());
      if (buf.byteLength > 64) {
        return {
          ok: true,
          engine: 'hunyuan3d2',
          glbBytes: buf,
          statusMessageTr: 'Hunyuan3D-2 PBR dokulu 3B gemi modeli üretildi.',
        };
      }
    }
  } catch {
    clearTimeout(timer);
  }

  return {
    ok: false,
    engine: 'hunyuan3d2',
    glbBytes: null,
    statusMessageTr: 'Hunyuan3D-2 yerel üretim servisi bekleniyor.',
  };
}
