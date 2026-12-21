/**
 * `GET|POST /api/v1/fleet/vessel-photo-agent?imo=&mmsi=&name=&type=`
 *
 * Runs the Vessel Photo Agent for one ship and returns its full report: identity-verified photos
 * (with the evidence tying each one to this IMO/MMSI, proxied same-origin for WebGL), every
 * rejected candidate with the reason, and the steps taken. Fleet Studio and the CLI use it to
 * show why a photo was or was not used for photo-to-3D modelling.
 */
import { jsonResponse, type PagesContext } from '../../_shared';
import { guardPaidEndpoint } from '../../_paid_guard';
import { CAELUS_EDGE_UA } from '../_live_maritime_edge';
import { normalizeImo, normalizeMmsi, runVesselPhotoAgent } from './_vessel_photo_agent';
import {
  VesselPhotoAgentInputSchema,
  type VesselPhotoAgentWorkerReply,
} from '../../../../src/contracts/fleet';

async function readQuery(context: PagesContext): Promise<Record<string, string>> {
  const url = new URL(context.request.url);
  const out: Record<string, string> = {};
  for (const k of ['imo', 'mmsi', 'name', 'type', 'openverse']) {
    const v = url.searchParams.get(k);
    if (v) out[k] = v;
  }
  if (context.request.method.toUpperCase() === 'POST') {
    try {
      const body = (await context.request.json()) as Record<string, unknown>;
      for (const k of ['imo', 'mmsi', 'name', 'type']) {
        if (body[k] !== undefined && body[k] !== null && String(body[k]).trim()) out[k] = String(body[k]).trim();
      }
    } catch {
      // query string only
    }
  }
  return out;
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const blocked = await guardPaidEndpoint(context, 'fleet');
  if (blocked) return blocked;
  const rawQuery = await readQuery(context);
  const parsedInput = VesselPhotoAgentInputSchema.safeParse(rawQuery);
  if (!parsedInput.success) {
    return jsonResponse({ ok: false, error: 'INVALID_QUERY_INPUT' }, 400);
  }
  const q = parsedInput.data;
  const imo = normalizeImo(q.imo);
  const mmsi = normalizeMmsi(q.mmsi);
  if (q.imo && !imo) {
    return jsonResponse({ ok: false, error: 'INVALID_IMO_CHECK_DIGIT' }, 422);
  }
  if (!imo && !mmsi) {
    return jsonResponse({ ok: false, error: 'IMO_OR_MMSI_REQUIRED' }, 400);
  }
  const report = await runVesselPhotoAgent(
    { imo, mmsi, name: q.name ?? null, shipType: q.type ?? null },
    {
        ai: context.env.AI ?? null,
        userAgent: CAELUS_EDGE_UA,
        // ?openverse=anon forces anonymous Openverse access (diagnostics)
        openverseClientId: q.openverse === 'anon' ? null : (context.env.OPENVERSE_CLIENT_ID ?? null),
        openverseClientSecret: q.openverse === 'anon' ? null : (context.env.OPENVERSE_CLIENT_SECRET ?? null),
      }
  );
  const reply = {
    ok: true,
    ...report,
    verified: report.verified.map((v) => ({
      ...v,
      proxiedUrl: `/api/v1/fleet/photo-proxy?url=${encodeURIComponent(v.directUrl)}`,
    })),
  } satisfies VesselPhotoAgentWorkerReply;
  return jsonResponse(reply);
}
