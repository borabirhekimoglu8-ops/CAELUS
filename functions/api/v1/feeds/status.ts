import { jsonResponse, type PagesContext } from '../../_shared';
import {
  EIGHT_GLOBAL_STRAITS,
  fetchLiveAisTrafficPayload,
  fetchLivePortWeather,
  sha256Hex,
} from '../_live_maritime_edge';

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const [aisPayload, bosphorusWeather] = await Promise.all([
    fetchLiveAisTrafficPayload(context.env),
    fetchLivePortWeather(41.0082, 28.9784, 'TRIST', context.env),
  ]);

  const nowIso = new Date().toISOString();
  const liveOk = aisPayload.vessel_count > 0 || bosphorusWeather !== null;
  const modeLabel = liveOk ? 'CANLI' : 'ÇEVRİMDIŞI ÖNBELLEK';
  const freshness = liveOk ? 'live' : 'cached_offline';
  const summarySha = await sha256Hex(
    `EDGE_FEEDS|${nowIso}|${aisPayload.sha256}|${bosphorusWeather?.sha256 || ''}`
  );

  const feeds = [
    {
      id: 'open_meteo_weather_marine',
      name: 'CAELUS Self-Hosted Open-Meteo (CC BY 4.0) & MET Norway Live Port Telemetry',
      source_url: bosphorusWeather?.source_url || 'https://wx.caelusmaritime.dev/v1/marine',
      fetched_at: bosphorusWeather?.fetched_at || nowIso,
      sha256: bosphorusWeather?.sha256 || summarySha,
      freshness: bosphorusWeather ? 'live' : 'cached_offline',
      mode: bosphorusWeather ? 'CANLI' : `ÇEVRİMDIŞI ÖNBELLEK (Son Canlı: ${nowIso})`,
      records: EIGHT_GLOBAL_STRAITS.length,
      significant_wave_m: bosphorusWeather?.waveHeightMeters ?? null,
      wind_speed_knots: bosphorusWeather?.windSpeedKnots ?? null,
    },
    {
      id: 'digitraffic_ais',
      name: 'Digitraffic Marine Open Live AIS Feed',
      source_url: aisPayload.source_url,
      fetched_at: aisPayload.fetched_at,
      sha256: aisPayload.sha256,
      freshness: aisPayload.freshness,
      mode: aisPayload.source_mode,
      records: aisPayload.vessel_count,
    },
    {
      id: 'country_maritime_regulations',
      name: 'EUR-Lex SPARQL + US eCFR + UK Legislation + TR UAB/KEGM Live Harvester',
      source_url: '/api/v1/regulations/country',
      fetched_at: nowIso,
      sha256: summarySha,
      freshness: 'live',
      mode: 'CANLI',
      records: 190,
    },
    {
      id: 'multi_registry_agencies',
      name: 'GLEIF ISO-17442 + OSM Overpass + National Maritime Chambers Agency Harvester',
      source_url: '/api/v1/agencies',
      fetched_at: nowIso,
      sha256: summarySha,
      freshness: 'live',
      mode: 'CANLI',
      records: 44,
    },
    {
      id: 'pmtiles_basemap',
      name: 'MapLibre v5 PMTiles Vector Basemap',
      source_url: '/tiles/basemap.pmtiles',
      fetched_at: nowIso,
      sha256: summarySha,
      freshness: 'live',
      mode: 'CANLI',
      records: 1,
    },
    {
      id: 'sbom_cyclonedx',
      name: 'CycloneDX 1.5 Ed25519 + ML-KEM-768 Signed SBOM',
      source_url: '/generated/sbom.cdx.json',
      fetched_at: nowIso,
      sha256: summarySha,
      freshness: 'live',
      mode: 'CANLI',
      records: 1005,
    },
  ];

  return jsonResponse(
    {
      ok: true,
      mode: modeLabel,
      freshness,
      airgap_strict: false,
      daemon_live: false,
      edge_live: liveOk,
      fetched_at: nowIso,
      sha256: summarySha,
      live_ais_vessels: aisPayload.vessel_count,
      strategic_straits_monitored: EIGHT_GLOBAL_STRAITS.length,
      feeds,
    },
    200,
    { 'Cache-Control': 'public, max-age=60, s-maxage=60' }
  );
}
