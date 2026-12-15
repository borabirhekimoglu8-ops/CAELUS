/**
 * `POST /api/v1/fleet/ship3d` and `GET /api/v1/fleet/ship3d?job=<id>`: generative ship models (TRELLIS.2, MIT)
 * from this app's own GPU service (services/ship3d-modal), reached only through this origin so the app's CSP
 * stays `connect-src 'self'`.
 *
 * The browser sends the ship cutout it made itself (U²-Net, RGBA PNG) and polls the job; the GLB comes back as
 * TRELLIS.2 generated it, and the browser scales it to the ship's official length, beam and draft before
 * storing it in the IMO vault. Without `CAELUS_SHIP3D_URL` the route answers 503 and the app keeps the depth twin.
 */
import { jsonResponse, type PagesContext } from '../../_shared';
import { guardPaidEndpoint } from '../../_paid_guard';

const MAX_CUTOUT_BYTES = 12 * 1024 * 1024;
const JOB_ID = /^fc-[A-Za-z0-9]{8,60}$/;
const PNG_BASE64_PREFIX = 'iVBORw0KGgo';

export function ship3dServiceUrl(env: PagesContext['env']): string | null {
  const raw = (env?.CAELUS_SHIP3D_URL || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(raw)) return null;
  return raw;
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const blocked = await guardPaidEndpoint(context, 'ship3d');
  if (blocked) return blocked;
  const base = ship3dServiceUrl(context.env);
  if (!base) return jsonResponse({ ok: false, error: 'SHIP3D_NOT_CONFIGURED' }, 503);
  let body: Record<string, unknown>;
  try {
    body = (await context.request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ ok: false, error: 'INVALID_JSON_PAYLOAD' }, 400);
  }
  const png = typeof body.cutoutPngBase64 === 'string' ? body.cutoutPngBase64 : '';
  if (!png.startsWith(PNG_BASE64_PREFIX) || !/^[A-Za-z0-9+/]+={0,2}$/.test(png)) {
    return jsonResponse({ ok: false, error: 'CUTOUT_NOT_PNG' }, 400);
  }
  if ((png.length * 3) / 4 > MAX_CUTOUT_BYTES) return jsonResponse({ ok: false, error: 'CUTOUT_TOO_LARGE' }, 413);
  const resolution = body.resolution === '512' || body.resolution === '1536' ? body.resolution : '1024';
  const upstream = await fetch(`${base}/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image_png_base64: png, resolution, seed: 0, faces: 120000, texture: 1024 }),
  }).catch(() => null);
  if (!upstream) return jsonResponse({ ok: false, error: 'SHIP3D_UNREACHABLE' }, 502);
  const data = (await upstream.json().catch(() => null)) as Record<string, unknown> | null;
  if (upstream.status === 429) return jsonResponse({ ok: false, error: 'SHIP3D_DAILY_LIMIT', limit: data?.limit ?? null }, 429);
  if (!upstream.ok || !data || typeof data.job !== 'string' || !JOB_ID.test(data.job)) {
    return jsonResponse({ ok: false, error: 'SHIP3D_REJECTED', status: upstream.status, detail: data?.error ?? null }, 502);
  }
  return jsonResponse({ ok: true, job: data.job, runsToday: data.runs_today ?? null, limit: data.limit ?? null }, 202);
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const base = ship3dServiceUrl(context.env);
  if (!base) return jsonResponse({ ok: false, error: 'SHIP3D_NOT_CONFIGURED' }, 503);
  const job = new URL(context.request.url).searchParams.get('job') || '';
  if (!JOB_ID.test(job)) return jsonResponse({ ok: false, error: 'INVALID_JOB' }, 400);
  const upstream = await fetch(`${base}/jobs/${job}`).catch(() => null);
  if (!upstream) return jsonResponse({ ok: false, error: 'SHIP3D_UNREACHABLE' }, 502);
  if (upstream.status === 202) return jsonResponse({ ok: true, status: 'running' }, 202);
  const type = upstream.headers.get('content-type') || '';
  if (upstream.ok && type.startsWith('model/gltf-binary') && upstream.body) {
    return new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': 'model/gltf-binary',
        'Cache-Control': 'no-store',
        'X-Caelus-3D-Engine': 'microsoft-trellis2-4b',
        'X-Caelus-3D-License': 'MIT',
        'X-Caelus-3D-Seconds': upstream.headers.get('x-caelus-seconds') || '',
      },
    });
  }
  const data = (await upstream.json().catch(() => null)) as Record<string, unknown> | null;
  return jsonResponse({ ok: false, error: 'SHIP3D_JOB_FAILED', status: upstream.status, detail: data?.error ?? null }, 502);
}
