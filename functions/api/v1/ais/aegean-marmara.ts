/**
 * CAELUS — Aegean & Marmara Regional AIS Endpoint (`GET /api/v1/ais/aegean-marmara`)
 *
 * Uses the multi-provider AIS router (`_providers/router.ts`):
 *  - Open Waters AIS (keyless free tier, primary global terrestrial source)
 *  - Fintraffic Digitraffic Marine AIS (keyless, Baltic coverage filter)
 *  - Kystverket Kystdatahuset Open AIS (keyless, Norway coverage filter)
 *  - AISStream.io (legacy date-gated; skipped without network call after 2026-12-31T00:00:00Z)
 *
 * Enforces strict freshness: <= 15 min live, 15 min..6 h stale (flagged & faded in UI), > 6 h dropped.
 * Every response carries `sources: [{ id, url, count, newestUtc }]` and SHA-256 provenance.
 */

import { jsonResponse, type PagesContext } from '../../_shared';
import {
  aisShipTypeToLabel,
  sha256Hex,
  type LiveAisVesselTarget,
  liveAisHeading,
} from '../_live_maritime_edge';
import {
  isAisStreamRetired,
  routeAisPositions,
  type AisPositionWithFreshness,
  type AisRouterOptions,
  type BBox,
} from './_providers';

export const AEGEAN_MARMARA_BBOX: BBox = {
  minLat: 35.0,
  maxLat: 41.6,
  minLon: 23.0,
  maxLon: 30.0,
};

const SOURCE_DISPLAY_NAMES: Record<string, string> = {
  openwaters: 'Open Waters Live AIS',
  digitraffic: 'Fintraffic Digitraffic AIS',
  kystverket: 'Kystverket Open AIS',
  aisstream: 'AISStream.io (Legacy)',
  'caelus-network': 'CAELUS Receiver Network',
};

/** Size and draught as entered aboard, metres; null when not sent. */
interface SizedAisTarget extends LiveAisVesselTarget {
  length_m: number | null;
  beam_m: number | null;
  draught_m: number | null;
}

function toLiveAisTarget(pos: AisPositionWithFreshness): SizedAisTarget {
  const sog = pos.sogKn ?? 0;
  const cog = pos.cogDeg ?? 0;
  const { headingDeg: hdg, headingSource } = liveAisHeading(pos);
  return {
    id: `${pos.source}-${pos.mmsi}`,
    imo: pos.imo ?? '',
    mmsi: pos.mmsi,
    name: pos.name ?? `MMSI ${pos.mmsi}`,
    vessel_type: aisShipTypeToLabel(pos.shipType),
    ship_type_code: pos.shipType,
    length_m: pos.lengthM ?? null,
    beam_m: pos.beamM ?? null,
    draught_m: pos.draughtM ?? null,
    lat: pos.lat,
    lon: pos.lon,
    sog_knots: sog,
    cog_deg: cog,
    heading_deg: hdg,
    heading_source: headingSource,
    destination: pos.destination || 'AEGEAN / MARMARA',
    colreg_status: sog > 0.5 ? 'UNDERWAY_USING_ENGINE' : 'AT_ANCHOR_OR_MOORED',
    nav_status: pos.navStatus ?? 0,
    source_mode: pos.stale ? 'STALE AIS' : 'CANLI AIS',
    freshness: pos.freshness,
    stale: pos.stale,
    age_seconds: pos.ageSeconds,
    reported_at_utc: pos.reportedAtUtc,
    estimated: pos.estimated,
    source_id: pos.source,
    source_name: SOURCE_DISPLAY_NAMES[pos.source] ?? pos.source,
    source_url: pos.sourceUrl,
    fetched_at: pos.reportedAtUtc,
    sha256: `${pos.source}-${pos.mmsi}-${Math.round(pos.lat * 1000)}-${Math.round(pos.lon * 1000)}`,
  };
}

export async function buildAegeanMarmaraAisPayload(
  env?: PagesContext['env'],
  routerOverrides: Partial<AisRouterOptions> = {}
) {
  const nowFn = routerOverrides.nowFn ?? (() => Date.now());
  const aisStreamKey = (env?.AISSTREAM_API_KEY || '').trim();
  const aisstreamActive = Boolean(aisStreamKey) && !isAisStreamRetired(nowFn());

  const routed = await routeAisPositions(
    { bbox: AEGEAN_MARMARA_BBOX },
    {
      aisstreamApiKey: aisStreamKey,
      db: env?.DB,
      timeoutMs: 4000,
      ...routerOverrides,
      nowFn,
    }
  );

  const regionalVessels = routed.positions.map(toLiveAisTarget);
  const nowIso = routed.fetchedAtUtc;
  const openWatersCount = routed.sources.find((s) => s.id === 'openwaters')?.count ?? 0;
  const aisStreamCount = routed.sources.find((s) => s.id === 'aisstream')?.count ?? 0;
  const digitrafficCount = routed.sources.find((s) => s.id === 'digitraffic')?.count ?? 0;
  const kystverketCount = routed.sources.find((s) => s.id === 'kystverket')?.count ?? 0;

  const anyLiveOk = regionalVessels.length > 0;
  const primarySource = routed.sources[0];

  let sourceStatus: string;
  if (!anyLiveOk) {
    sourceStatus = 'OFFLINE';
  } else if (routed.sources.length > 1 || openWatersCount > 0 || aisStreamCount > 0) {
    sourceStatus = 'LIVE_MERGED';
  } else {
    sourceStatus = 'DIGITRAFFIC_ONLY';
  }

  const payloadSha = await sha256Hex(
    `AIS_AEGEAN_MARMARA|${nowIso}|${regionalVessels.length}|${regionalVessels[0]?.sha256 || ''}`
  );

  return {
    ok: anyLiveOk,
    source_status: sourceStatus,
    source_url:
      primarySource?.url ?? 'https://ais.openwaters.io/v1/vessels?bbox=35.0,23.0,41.6,30.0',
    fetched_at: nowIso,
    sha256: payloadSha,
    vessel_count: regionalVessels.length,
    aegean_marmara_count: regionalVessels.length,
    dropped_expired_count: routed.droppedExpiredCount,
    sources: routed.sources,
    optional_streams: {
      openwaters_live_count: openWatersCount,
      aisstream_configured: aisstreamActive,
      aisstream_retired: isAisStreamRetired(nowFn()),
      aisstream_live_count: aisStreamCount,
      digitraffic_active: digitrafficCount > 0,
      kystverket_live_count: kystverketCount,
    },
    vessels: regionalVessels,
    ...(sourceStatus === 'OFFLINE' && { last_live_cache: nowIso }),
  };
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const response = await buildAegeanMarmaraAisPayload(context.env);
  return jsonResponse(response, 200, {
    'Cache-Control': 'public, max-age=60, s-maxage=60',
  });
}
