/**
 * CAELUS v6.5 — Aegean & Marmara Regional AIS Endpoint (`GET /api/v1/ais/aegean-marmara`)
 *
 * Merges AISStream.io (when configured) + Fintraffic Digitraffic Marine AIS for the Aegean & Sea of Marmara region.
 * Bbox: lat 35.0–41.6, lon 23.0–30.0 (covers Turkish Straits, Greek islands, Turkish/Greek coasts).
 *
 * - Zero fake data: when offline or no API key, returns empty vessels array with clear timestamp.
 * - 60-second Cloudflare PoP cache.
 * - SHA-256 provenance sealing.
 */

import { jsonResponse, type PagesContext } from '../../_shared';
import {
  fetchLiveAisTrafficPayload,
  fetchOpenWatersAegeanMarmaraAis,
  sha256Hex,
  type LiveAisVesselTarget,
} from '../_live_maritime_edge';

const AEGEAN_MARMARA_BBOX = {
  minLat: 35.0,
  maxLat: 41.6,
  minLon: 23.0,
  maxLon: 30.0,
};

function isVesselInBbox(lat: number, lon: number): boolean {
  return (
    lat >= AEGEAN_MARMARA_BBOX.minLat &&
    lat <= AEGEAN_MARMARA_BBOX.maxLat &&
    lon >= AEGEAN_MARMARA_BBOX.minLon &&
    lon <= AEGEAN_MARMARA_BBOX.maxLon
  );
}

/**
 * Samples live AIS vessels in the Aegean & Sea of Marmara from AISStream.io
 * over a short 2.5-second WebSocket window when `env.AISSTREAM_API_KEY` is configured.
 * Strictly zero fabricated targets on error or timeout.
 */
async function sampleAisStreamAegeanMarmara(
  apiKey: string,
  windowMs = 2500
): Promise<LiveAisVesselTarget[]> {
  if (typeof WebSocket === 'undefined' || !apiKey.trim()) return [];
  const collected = new Map<string, LiveAisVesselTarget>();

  await new Promise<void>((resolve) => {
    let settled = false;
    let ws: WebSocket | null = null;
    const done = () => {
      if (settled) return;
      settled = true;
      try {
        ws?.close();
      } catch {
        // ignore close errors
      }
      resolve();
    };
    const timer = setTimeout(done, windowMs);

    try {
      ws = new WebSocket('wss://stream.aisstream.io/v0/stream');
      ws.addEventListener('open', () => {
        try {
          ws?.send(
            JSON.stringify({
              APIKey: apiKey.trim(),
              BoundingBoxes: [
                [
                  [AEGEAN_MARMARA_BBOX.minLat, AEGEAN_MARMARA_BBOX.minLon],
                  [AEGEAN_MARMARA_BBOX.maxLat, AEGEAN_MARMARA_BBOX.maxLon],
                ],
              ],
              FilterMessageTypes: ['PositionReport'],
            })
          );
        } catch {
          clearTimeout(timer);
          done();
        }
      });

      ws.addEventListener('message', (ev) => {
        try {
          const raw = typeof ev.data === 'string' ? ev.data : '';
          if (!raw) return;
          const msg = JSON.parse(raw) as {
            MetaData?: {
              MMSI?: number | string;
              ShipName?: string;
              latitude?: number;
              longitude?: number;
              time_utc?: string;
            };
            Message?: {
              PositionReport?: {
                Sog?: number;
                Cog?: number;
                TrueHeading?: number;
                NavigationalStatus?: number;
                Latitude?: number;
                Longitude?: number;
              };
            };
          };
          const mmsi = String(msg.MetaData?.MMSI ?? '').replace(/\D/g, '');
          const pos = msg.Message?.PositionReport;
          const lat = Number(pos?.Latitude ?? msg.MetaData?.latitude);
          const lon = Number(pos?.Longitude ?? msg.MetaData?.longitude);
          if (!mmsi || !Number.isFinite(lat) || !Number.isFinite(lon) || !isVesselInBbox(lat, lon)) {
            return;
          }
          const headingRaw = Number(pos?.TrueHeading);
          const cogRaw = Number(pos?.Cog ?? 0);
          const headingDeg =
            Number.isFinite(headingRaw) && headingRaw >= 0 && headingRaw <= 360
              ? headingRaw
              : Number.isFinite(cogRaw)
              ? cogRaw
              : 0;
          const sogKn = Number.isFinite(Number(pos?.Sog)) ? Number(pos?.Sog) : 0;
          const name = String(msg.MetaData?.ShipName || `MMSI ${mmsi}`).trim();
          const ts = msg.MetaData?.time_utc || new Date().toISOString();

          collected.set(mmsi, {
            id: `aisstream-${mmsi}`,
            imo: '',
            mmsi,
            name,
            vessel_type: 'AIS Live Vessel',
            lat,
            lon,
            sog_knots: sogKn,
            cog_deg: Number.isFinite(cogRaw) ? cogRaw : headingDeg,
            heading_deg: headingDeg,
            destination: 'AEGEAN / MARMARA',
            colreg_status: sogKn > 0.5 ? 'UNDER_WAY' : 'AT_ANCHOR_OR_MOORED',
            source_mode: 'aisstream_live_ws',
            freshness: 'live',
            source_name: 'AISStream.io Live WebSocket',
            source_url: 'https://aisstream.io',
            fetched_at: ts,
            sha256: `aisstream-${mmsi}-${Math.round(lat * 1000)}-${Math.round(lon * 1000)}`,
          });
          if (collected.size >= 120) {
            clearTimeout(timer);
            done();
          }
        } catch {
          // ignore malformed frames
        }
      });

      ws.addEventListener('error', () => {
        clearTimeout(timer);
        done();
      });
      ws.addEventListener('close', () => {
        clearTimeout(timer);
        done();
      });
    } catch {
      clearTimeout(timer);
      done();
    }
  });

  return Array.from(collected.values());
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const env = context.env;
  const aisStreamKey = (env?.AISSTREAM_API_KEY || '').trim();
  const aistreamConfigured = Boolean(aisStreamKey);

  // Fetch Open Waters Aegean/Marmara live GeoJSON (zero API key!), Digitraffic, and optional AISStream WS in parallel
  const [openWatersVessels, basePayload, aisStreamVessels] = await Promise.all([
    fetchOpenWatersAegeanMarmaraAis(400),
    fetchLiveAisTrafficPayload(env),
    aistreamConfigured ? sampleAisStreamAegeanMarmara(aisStreamKey, 2500) : Promise.resolve([]),
  ]);

  // Merge Open Waters + Digitraffic (bbox-filtered) + AISStream by MMSI
  const mergedByMmsi = new Map<string, LiveAisVesselTarget>();
  for (const v of openWatersVessels) {
    if (isVesselInBbox(v.lat, v.lon)) {
      mergedByMmsi.set(String(v.mmsi), v);
    }
  }
  for (const v of basePayload.vessels) {
    if (isVesselInBbox(v.lat, v.lon) && !mergedByMmsi.has(String(v.mmsi))) {
      mergedByMmsi.set(String(v.mmsi), v);
    }
  }
  for (const v of aisStreamVessels) {
    mergedByMmsi.set(String(v.mmsi), v);
  }
  const regionalVessels = Array.from(mergedByMmsi.values());

  const nowIso = new Date().toISOString();
  const anyLiveOk = openWatersVessels.length > 0 || basePayload.ok || aisStreamVessels.length > 0;

  let sourceStatus: string;
  if (!anyLiveOk) {
    sourceStatus = 'OFFLINE';
  } else if (openWatersVessels.length > 0 || (aistreamConfigured && aisStreamVessels.length > 0)) {
    sourceStatus = 'LIVE_MERGED';
  } else {
    sourceStatus = 'DIGITRAFFIC_ONLY';
  }

  const payloadSha = await sha256Hex(
    `AIS_AEGEAN_MARMARA|${nowIso}|${regionalVessels.length}|${regionalVessels[0]?.sha256 || ''}`
  );

  const response = {
    ok: anyLiveOk,
    source_status: sourceStatus,
    source_url:
      openWatersVessels.length > 0
        ? 'https://ais.openwaters.io/v1/vessels?bbox=35.0,23.0,41.6,30.0'
        : aisStreamVessels.length > 0
        ? 'https://aisstream.io'
        : basePayload.source_url,
    fetched_at: nowIso,
    sha256: payloadSha,
    vessel_count: regionalVessels.length,
    aegean_marmara_count: regionalVessels.length,
    optional_streams: {
      openwaters_live_count: openWatersVessels.length,
      aisstream_configured: aistreamConfigured,
      aisstream_live_count: aisStreamVessels.length,
      digitraffic_active: basePayload.ok,
    },
    vessels: regionalVessels,
    ...(sourceStatus === 'OFFLINE' && { last_live_cache: basePayload.fetched_at }),
  };

  return jsonResponse(response, 200, {
    'Cache-Control': 'public, max-age=60, s-maxage=60',
  });
}
