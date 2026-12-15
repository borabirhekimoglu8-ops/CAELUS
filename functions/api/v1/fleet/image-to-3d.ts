import { jsonResponse, type PagesContext } from '../../_shared';
import { guardPaidEndpoint } from '../../_paid_guard';
import { validatePhotoProxyTargetUrl } from './photo-proxy';

// ---------------------------------------------------------------------------
// CAELUS Fleet Studio — MIT Open-Source Neural Image-to-3D Bridge
// `POST /api/v1/fleet/image-to-3d`
//
// The app itself builds ship models from photos in the browser (src/naval/inapp3d); this endpoint is
// only an optional server path and calls no paid third-party 3D service.
//
// Tier 1: Self-hosted GPU Sidecar (`env.TRELLIS2_SIDECAR_URL`)
// Tier 2: Live MIT Microsoft TRELLIS Space (`trellis-community-trellis.hf.space`)
//         via Gradio v5 HTTP API (`/gradio_api/upload` -> `/call/generate_and_extract_glb`)
//         with optional `env.HF_TOKEN` for priority ZeroGPU quota.
// ---------------------------------------------------------------------------

const TRELLIS_HF_SPACE_ORIGIN = 'https://trellis-community-trellis.hf.space';
const CAELUS_UA = 'CAELUS-Maritime/7.0 (https://caelusmaritime.dev)';

function hasGlbMagicHeader(buf: Uint8Array): boolean {
  return buf.byteLength > 64 && buf[0] === 0x67 && buf[1] === 0x6c && buf[2] === 0x54 && buf[3] === 0x46;
}

function findGlbUrlInGradioPayload(node: unknown): string | null {
  if (!node) return null;
  if (typeof node === 'string') {
    if (/\.glb(\?|$)/i.test(node)) return node;
    return null;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findGlbUrlInGradioPayload(item);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    if (typeof obj.url === 'string' && /\.glb(\?|$)/i.test(obj.url)) return obj.url;
    if (typeof obj.path === 'string' && /\.glb(\?|$)/i.test(obj.path)) {
      return obj.path.startsWith('http')
        ? obj.path
        : `${TRELLIS_HF_SPACE_ORIGIN}/gradio_api/file=${encodeURIComponent(obj.path)}`;
    }
    for (const val of Object.values(obj)) {
      const hit = findGlbUrlInGradioPayload(val);
      if (hit) return hit;
    }
  }
  return null;
}

/** The GLB address from the Gradio payload, only when it is on the TRELLIS Space origin over https. */
export function trustedTrellisFileUrl(raw: string): URL | null {
  try {
    const u = new URL(raw, TRELLIS_HF_SPACE_ORIGIN);
    if (u.origin !== TRELLIS_HF_SPACE_ORIGIN || u.username || u.password) return null;
    return u;
  } catch {
    return null;
  }
}

/**
 * Downloads a Space file with the HF token. Redirects are followed by hand, at most once, to an https
 * address and without the Authorization header, so the token never leaves the Space's own origin.
 */
export async function fetchTrellisFile(target: URL, hfHeaders: Record<string, string>, signal: AbortSignal): Promise<Response | null> {
  const first = await fetch(target.toString(), { headers: hfHeaders, signal, redirect: 'manual' });
  if (first.status < 300 || first.status >= 400) return first;
  const location = first.headers.get('location');
  if (!location) return null;
  let next: URL;
  try {
    next = new URL(location, target);
  } catch {
    return null;
  }
  if (next.protocol !== 'https:') return null;
  const { Authorization: _drop, ...rest } = hfHeaders;
  return fetch(next.toString(), { headers: rest, signal, redirect: 'manual' });
}

export async function fetchShipImageBytes(
  imageUrl: string,
  reqOrigin: string
): Promise<{ bytes: Uint8Array<ArrayBuffer>; contentType: string } | null> {
  let targetUrl = imageUrl.trim();
  if (targetUrl.startsWith('/api/v1/fleet/photo-proxy?url=')) {
    const encoded = targetUrl.slice('/api/v1/fleet/photo-proxy?url='.length);
    targetUrl = decodeURIComponent(encoded);
  }
  if (targetUrl.startsWith('/')) {
    targetUrl = `${reqOrigin}${targetUrl}`;
  }
  const check = validatePhotoProxyTargetUrl(targetUrl);
  if (!check.ok) return null;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(check.url.toString(), {
      headers: { 'User-Agent': CAELUS_UA, Accept: 'image/webp,image/jpeg,image/png,image/*' },
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    // A redirect must land on an allowed photo host too (same rule as the photo proxy).
    if (res.url && !validatePhotoProxyTargetUrl(res.url).ok) return null;
    const ct = (res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
    if (!ct.startsWith('image/')) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength < 128) return null;
    return { bytes, contentType: ct };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const blocked = await guardPaidEndpoint(context, 'image3d');
  if (blocked) return blocked;
  let body: Record<string, unknown>;
  try {
    body = (await context.request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ ok: false, error: 'INVALID_JSON_PAYLOAD' }, 400);
  }

  const extraImageUrls = Array.isArray(body.imageUrls)
    ? (body.imageUrls as unknown[]).map((u) => String(u || '').trim()).filter(Boolean)
    : [];
  const imageUrl = String(body.imageUrl || extraImageUrls[0] || '').trim();
  const imo = String(body.imo || '0000000').replace(/\D/g, '').slice(0, 7);

  // A photo the user uploaded themselves (data URL). It is modelled as sent, and cached by the
  // photo's own hash so a new upload never gets an older photo's model back.
  let uploaded: { bytes: Uint8Array<ArrayBuffer>; contentType: string; sha: string } | null = null;
  const rawDataUrl = typeof body.imageDataUrl === 'string' ? body.imageDataUrl.trim() : '';
  if (rawDataUrl) {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(rawDataUrl);
    if (!m) return jsonResponse({ ok: false, error: 'INVALID_IMAGE_DATA_URL' }, 400);
    const bin = atob(m[2]);
    if (bin.length < 128 || bin.length > 8 * 1024 * 1024) {
      return jsonResponse({ ok: false, error: 'IMAGE_SIZE_OUT_OF_RANGE' }, 413);
    }
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const sha = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
    uploaded = { bytes, contentType: m[1], sha };
  }
  if (!imageUrl && !uploaded) {
    return jsonResponse({ ok: false, error: 'MISSING_IMAGE_URL' }, 400);
  }

  // Edge Cache lookup by IMO (0ms & $0 cost on repeat loads of the same 2K vessel!)
  const cacheStorage = typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined;
  const cacheKey = new Request(
    uploaded
      ? `https://caelus-glb-cache.internal/v3-user-photo/imo/${imo}/${uploaded.sha}.glb`
      : `https://caelus-glb-cache.internal/v3-verified-photo/imo/${imo}.glb`,
    { method: 'GET' }
  );
  if (cacheStorage && imo.length === 7) {
    const cached = await cacheStorage.match(cacheKey);
    if (cached) {
      const hitHeaders = new Headers(cached.headers);
      hitHeaders.set('X-Caelus-3D-Cache', 'HIT');
      return new Response(cached.body, { status: 200, headers: hitHeaders });
    }
  }

  const reqOrigin = new URL(context.request.url).origin;
  const img = uploaded ?? (await fetchShipImageBytes(imageUrl, reqOrigin));
  if (!img) {
    return jsonResponse({ ok: false, fallback: true, error: 'SHIP_IMAGE_UNREACHABLE' }, 422);
  }

  // -------------------------------------------------------------------------
  // Tier 1: Self-hosted GPU Sidecar (`env.TRELLIS2_SIDECAR_URL`)
  // -------------------------------------------------------------------------
  const sidecarUrl = (context.env?.TRELLIS2_SIDECAR_URL || '').trim();
  if (sidecarUrl && sidecarUrl.startsWith('https://')) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
    try {
      const fd = new FormData();
      fd.append('image', new Blob([img.bytes], { type: img.contentType }), `imo_${imo}.jpg`);
      fd.append('imo', imo);
      const scRes = await fetch(sidecarUrl, { method: 'POST', body: fd, signal: ctrl.signal });
      clearTimeout(timer);
      if (scRes.ok) {
        const glb = new Uint8Array(await scRes.arrayBuffer());
        if (hasGlbMagicHeader(glb)) {
          return new Response(glb, {
            status: 200,
            headers: {
              'Content-Type': 'model/gltf-binary',
              'Content-Length': String(glb.byteLength),
              'Cache-Control': 'no-store',
              'X-Caelus-3D-Engine': 'microsoft-trellis2-sidecar',
              'X-Caelus-3D-License': 'MIT',
            },
          });
        }
      }
    } catch {
      clearTimeout(timer);
    }
  }

  // -------------------------------------------------------------------------
  // Tier 2: Live MIT Microsoft TRELLIS on Hugging Face Spaces (Gradio v5 API)
  // -------------------------------------------------------------------------
  const hfHeaders: Record<string, string> = { 'User-Agent': CAELUS_UA };
  if (context.env?.HF_TOKEN) {
    hfHeaders.Authorization = `Bearer ${context.env.HF_TOKEN.trim()}`;
  }

  try {
    // Step 1: Upload real vessel photo to TRELLIS Space
    const uploadFd = new FormData();
    uploadFd.append('files', new Blob([img.bytes], { type: img.contentType }), `imo_${imo}.jpg`);
    const upCtrl = new AbortController();
    const upTimer = setTimeout(() => upCtrl.abort(), 10000);
    const upRes = await fetch(`${TRELLIS_HF_SPACE_ORIGIN}/gradio_api/upload`, {
      method: 'POST',
      headers: hfHeaders,
      body: uploadFd,
      signal: upCtrl.signal,
    });
    clearTimeout(upTimer);
    if (!upRes.ok) {
      return jsonResponse(
        {
          ok: false,
          fallback: true,
          reason: 'TRELLIS_UPLOAD_FAILED',
          upstream_status: upRes.status,
          engine: 'microsoft-trellis-hf-space',
        },
        503
      );
    }
    const uploadedPaths = (await upRes.json()) as string[];
    const uploadedPath = Array.isArray(uploadedPaths) ? uploadedPaths[0] : null;
    if (!uploadedPath) {
      return jsonResponse({ ok: false, fallback: true, reason: 'TRELLIS_UPLOAD_EMPTY' }, 503);
    }

    // Step 2: Invoke `/generate_and_extract_glb`
    const callCtrl = new AbortController();
    const callTimer = setTimeout(() => callCtrl.abort(), 10000);
    const callRes = await fetch(`${TRELLIS_HF_SPACE_ORIGIN}/gradio_api/call/generate_and_extract_glb`, {
      method: 'POST',
      headers: { ...hfHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: [
          { path: uploadedPath, meta: { _type: 'gradio.FileData' } },
          [],
          0,
          7.5,
          12,
          3,
          12,
          'stochastic',
          0.95,
          1024,
        ],
      }),
      signal: callCtrl.signal,
    });
    clearTimeout(callTimer);
    if (!callRes.ok) {
      return jsonResponse(
        {
          ok: false,
          fallback: true,
          reason: 'TRELLIS_QUEUE_REJECTED',
          upstream_status: callRes.status,
        },
        503
      );
    }
    const callJson = (await callRes.json()) as { event_id?: string };
    const eventId = callJson.event_id;
    if (!eventId) {
      return jsonResponse({ ok: false, fallback: true, reason: 'TRELLIS_NO_EVENT_ID' }, 503);
    }

    // Step 3: Poll Gradio SSE result stream for completed `.glb` URL (bounded 28s)
    const sseCtrl = new AbortController();
    const sseTimer = setTimeout(() => sseCtrl.abort(), 28000);
    const sseRes = await fetch(
      `${TRELLIS_HF_SPACE_ORIGIN}/gradio_api/call/generate_and_extract_glb/${encodeURIComponent(eventId)}`,
      { headers: hfHeaders, signal: sseCtrl.signal }
    );
    if (!sseRes.ok || !sseRes.body) {
      clearTimeout(sseTimer);
      return jsonResponse(
        { ok: false, fallback: true, reason: 'TRELLIS_SSE_UNAVAILABLE', upstream_status: sseRes.status },
        503
      );
    }

    const sseText = await sseRes.text();
    clearTimeout(sseTimer);

    if (/event:\s*error/i.test(sseText)) {
      const errMatch = sseText.match(/event:\s*error[\s\S]*?data:\s*(.+)/i);
      return jsonResponse(
        {
          ok: false,
          fallback: true,
          reason: 'HF_ZEROGPU_QUOTA_OR_BUSY',
          detail: errMatch ? errMatch[1].slice(0, 220) : 'ZeroGPU queue busy',
        },
        503
      );
    }

    const dataLines = sseText
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trim());

    let glbUrl: string | null = null;
    for (let i = dataLines.length - 1; i >= 0; i--) {
      try {
        const parsed = JSON.parse(dataLines[i]);
        const found = findGlbUrlInGradioPayload(parsed);
        if (found) {
          glbUrl = found;
          break;
        }
      } catch {
        // Ignore non-JSON heartbeat lines
      }
    }

    if (!glbUrl) {
      return jsonResponse({ ok: false, fallback: true, reason: 'TRELLIS_NO_GLB_IN_OUTPUT' }, 503);
    }

    // Step 4: Download generated `.glb` binary and return directly to 3D viewport.
    // The file must come from the TRELLIS Space itself: the HF token is only ever sent there.
    const glbTarget = trustedTrellisFileUrl(glbUrl);
    if (!glbTarget) {
      return jsonResponse({ ok: false, fallback: true, reason: 'TRELLIS_GLB_URL_NOT_TRUSTED' }, 502);
    }
    const dlCtrl = new AbortController();
    const dlTimer = setTimeout(() => dlCtrl.abort(), 12000);
    const dlRes = await fetchTrellisFile(glbTarget, hfHeaders, dlCtrl.signal);
    clearTimeout(dlTimer);
    if (!dlRes || !dlRes.ok) {
      return jsonResponse({ ok: false, fallback: true, reason: 'TRELLIS_GLB_DOWNLOAD_FAILED' }, 502);
    }
    const glbBytes = new Uint8Array(await dlRes.arrayBuffer());
    if (!hasGlbMagicHeader(glbBytes)) {
      return jsonResponse({ ok: false, fallback: true, reason: 'TRELLIS_INVALID_GLB_HEADER' }, 502);
    }

    return new Response(glbBytes, {
      status: 200,
      headers: {
        'Content-Type': 'model/gltf-binary',
        'Content-Length': String(glbBytes.byteLength),
        'Cache-Control': 'no-store',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'X-Caelus-3D-Engine': 'microsoft-trellis-hf-space',
        'X-Caelus-3D-License': 'MIT',
      },
    });
  } catch (err) {
    return jsonResponse(
      {
        ok: false,
        fallback: true,
        reason: 'TRELLIS_TIMEOUT_OR_BUSY',
        detail: err instanceof Error ? err.message : String(err),
      },
      503
    );
  }
}
