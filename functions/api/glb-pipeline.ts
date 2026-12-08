import { jsonResponse, type PagesContext } from './_shared';

export async function onRequestGet(): Promise<Response> {
  return jsonResponse({
    ok: true,
    mode: 'cloudflare_edge_tier1_browser_synthesis',
    engines: ['trellis2', 'hunyuan3d', 'triposr'],
    waterlinePivotY: 0,
    maxBudgetBytes: 3 * 1024 * 1024,
    localGpuRequiredForTier2: true,
    timestamp_utc: new Date().toISOString(),
  });
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await context.request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'INVALID_JSON_PAYLOAD' }, 400);
  }

  const imo = String(body.imo || '').replace(/\D/g, '');
  const loaMeters = Number(body.loaMeters ?? 0);
  const beamMeters = Number(body.beamMeters ?? 0);
  const draftMeters = Number(body.draftMeters ?? 0);
  const engine = String(body.engine || 'trellis2');

  if (imo.length !== 7) {
    return jsonResponse({ ok: false, error: 'INVALID_IMO_NUMBER' }, 422);
  }

  return jsonResponse({
    ok: true,
    mode: 'cloudflare_edge_tier1_browser_synthesis',
    imo,
    engineRequested: engine,
    dimensions: {
      loaMeters: Number.isFinite(loaMeters) ? loaMeters : 0,
      beamMeters: Number.isFinite(beamMeters) ? beamMeters : 0,
      draftMeters: Number.isFinite(draftMeters) ? draftMeters : 0,
    },
    waterlinePivotY: 0,
    maxBudgetBytes: 3 * 1024 * 1024,
    localGpuRequiredForTier2: true,
    timestamp_utc: new Date().toISOString(),
  });
}
