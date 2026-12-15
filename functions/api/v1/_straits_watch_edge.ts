/**
 * CAELUS — Boğaz İzleme çekirdeği (İstanbul + Çanakkale).
 *
 * Her sayı canlı AIS konumundan gelir (Open Waters bbox sorgusu). Hiçbir bekleme süresi uydurulmaz:
 * "kuyruk" = demirleme bölgesinde duran (nav_status 1/5 veya SOG < 0.3 kn) gemi sayısıdır.
 * Omurga çizgisine (merkez hat) uzaklığı ≤ tolerans olan ve hareket halindeki gemiler "geçişte" sayılır;
 * yön, geminin COG değerinin o segmentin kerterizine göre kıyaslanmasıyla bulunur.
 */

import type { PagesEnv } from '../_shared';
import { fetchJsonWithTimeout, haversineNm, sha256Hex } from './_live_maritime_edge';
import {
  routeAisPositions,
  type AisPositionWithFreshness,
  type AisRouterOptions,
  type AisSourceSummary,
} from './ais/_providers';

type LatLon = readonly [number, number];

interface AnchorageZone {
  id: string;
  label: string;
  side: 'north' | 'south';
  center: LatLon;
  radius_nm: number;
}

interface StraitDef {
  id: 'istanbul' | 'canakkale';
  name: string;
  region_bbox: readonly [number, number, number, number]; // lat_min, lon_min, lat_max, lon_max
  centerline: readonly LatLon[];
  corridor_tolerance_nm: number;
  /** Omurga yönünde (index artan) ilerleyen gemilerin gittiği deniz. */
  forward_label: string;
  backward_label: string;
  anchorages: readonly AnchorageZone[];
  weather_point: LatLon;
  destination_pattern: RegExp;
  treaty: string;
  min_width_nm: number;
  min_depth_m: number;
  pilotage_mandatory: boolean;
}

export const STRAIT_DEFS: readonly StraitDef[] = [
  {
    id: 'istanbul',
    name: 'İstanbul Boğazı',
    region_bbox: [40.85, 28.7, 41.5, 29.5],
    centerline: [
      [40.995, 28.995],
      [41.04, 29.03],
      [41.083, 29.052],
      [41.12, 29.069],
      [41.17, 29.083],
      [41.22, 29.12],
      [41.245, 29.145],
    ],
    corridor_tolerance_nm: 0.9,
    forward_label: 'Karadeniz yönü',
    backward_label: 'Marmara yönü',
    anchorages: [
      { id: 'ist_south', label: 'Marmara demirleme (Ahırkapı / Haydarpaşa)', side: 'south', center: [40.96, 28.96], radius_nm: 4 },
      { id: 'ist_north', label: 'Karadeniz demirleme (Kilyos / Şile)', side: 'north', center: [41.32, 29.12], radius_nm: 6 },
    ],
    weather_point: [41.12, 29.07],
    destination_pattern: /ISTANBUL|TRIST|BOSPH|BOSPOR|BOSFOR|HAYDARPASA|TRHAY|AMBARLI|TRAMB|YARIMCA|TRYAR|PENDIK|TRPEN|HAREM/,
    treaty: 'Montrö Boğazlar Sözleşmesi (1936) · KEGM Boğaz VTS',
    min_width_nm: 0.38,
    min_depth_m: 27,
    pilotage_mandatory: true,
  },
  {
    id: 'canakkale',
    name: 'Çanakkale Boğazı',
    region_bbox: [39.8, 25.9, 40.6, 27.2],
    centerline: [
      [40.03, 26.19],
      [40.09, 26.25],
      [40.15, 26.39],
      [40.2, 26.4],
      [40.28, 26.48],
      [40.36, 26.58],
      [40.41, 26.67],
    ],
    corridor_tolerance_nm: 1.3,
    forward_label: 'Marmara yönü',
    backward_label: 'Ege yönü',
    anchorages: [
      { id: 'can_aegean', label: 'Ege demirleme (Kumkale / Seddülbahir)', side: 'south', center: [40.0, 26.05], radius_nm: 5 },
      { id: 'can_marmara', label: 'Marmara demirleme (Gelibolu / Lapseki)', side: 'north', center: [40.46, 26.8], radius_nm: 5 },
    ],
    weather_point: [40.15, 26.4],
    destination_pattern: /CANAKKALE|CANAKALE|TRCKZ|DARDAN|GELIBOLU|LAPSEKI/,
    treaty: 'Montrö Boğazlar Sözleşmesi (1936) · KEGM Boğaz VTS',
    min_width_nm: 0.65,
    min_depth_m: 36,
    pilotage_mandatory: true,
  },
];

export type StraitVesselRole = 'transit_forward' | 'transit_backward' | 'anchored_queue' | 'moored_or_other';

export interface StraitWatchVessel {
  mmsi: string;
  imo: string;
  name: string;
  category: string;
  ais_type: number;
  lat: number;
  lon: number;
  sog_knots: number;
  cog_deg: number;
  heading_deg: number;
  length_m: number | null;
  beam_m: number | null;
  draught_m: number | null;
  destination: string;
  eta: string;
  flag: string;
  nav_status: number;
  seen_at: string;
  age_s: number;
  strait_id: string;
  role: StraitVesselRole;
  anchorage_id: string | null;
  source: string;
  source_url: string;
  freshness: 'live' | 'stale';
  stale: boolean;
  estimated: boolean;
}

interface MetPoint {
  wave_height_m: number | null;
  wave_period_s: number | null;
  sea_temp_c: number | null;
  current_kn: number | null;
  wind_kn: number | null;
  wind_dir_deg: number | null;
  visibility_m: number | null;
}

/** Yerel düzlemde (equirectangular) nokta–doğru parçası uzaklığı (deniz mili) ve parça kerterizi. */
function pointToSegmentNm(p: LatLon, a: LatLon, b: LatLon): { dist: number; bearing: number } {
  const lat0 = ((a[0] + b[0] + p[0]) / 3) * (Math.PI / 180);
  const kx = 60 * Math.cos(lat0); // nm / derece boylam
  const ky = 60; // nm / derece enlem
  const px = (p[1] - a[1]) * kx;
  const py = (p[0] - a[0]) * ky;
  const bx = (b[1] - a[1]) * kx;
  const by = (b[0] - a[0]) * ky;
  const len2 = bx * bx + by * by || 1e-9;
  let t = (px * bx + py * by) / len2;
  t = Math.max(0, Math.min(1, t));
  const dx = px - t * bx;
  const dy = py - t * by;
  const bearing = ((Math.atan2(bx, by) * 180) / Math.PI + 360) % 360;
  return { dist: Math.hypot(dx, dy), bearing };
}

function nearestSegment(def: StraitDef, p: LatLon): { dist: number; bearing: number } {
  let best = { dist: Number.POSITIVE_INFINITY, bearing: 0 };
  for (let i = 0; i < def.centerline.length - 1; i++) {
    const r = pointToSegmentNm(p, def.centerline[i], def.centerline[i + 1]);
    if (r.dist < best.dist) best = r;
  }
  return best;
}

function angleDiff(a: number, b: number): number {
  const d = Math.abs(((a - b + 540) % 360) - 180);
  return d;
}

export function aisCategory(code: number): string {
  if (code >= 80 && code <= 89) return 'Tanker';
  if (code >= 70 && code <= 79) return 'Kuru yük / konteyner';
  if (code >= 60 && code <= 69) return 'Yolcu / feribot';
  if (code >= 40 && code <= 49) return 'Hızlı deniz aracı';
  if (code === 30) return 'Balıkçı';
  if (code === 31 || code === 32 || code === 52) return 'Römorkör';
  if (code === 50) return 'Kılavuz';
  if (code === 36 || code === 37) return 'Yat / yelken';
  if (code === 35 || code === 55 || code === 51) return 'Resmî / askerî';
  if (code === 33 || code === 34 || code === 53 || code === 54 || code === 57 || code === 58) return 'Hizmet gemisi';
  return 'Diğer';
}

async function fetchRegionVessels(
  def: StraitDef,
  env?: PagesEnv,
  routerOverrides: Partial<AisRouterOptions> = {}
): Promise<{ ok: boolean; vessels: AisPositionWithFreshness[]; sources: AisSourceSummary[]; url: string }> {
  const [minLat, minLon, maxLat, maxLon] = def.region_bbox;
  const routed = await routeAisPositions(
    { bbox: { minLat, minLon, maxLat, maxLon } },
    { aisstreamApiKey: env?.AISSTREAM_API_KEY, timeoutMs: 4000, ...routerOverrides }
  );
  const url =
    routed.sources[0]?.url ?? `https://ais.openwaters.io/v1/vessels?bbox=${minLat},${minLon},${maxLat},${maxLon}`;
  return { ok: routed.positions.length > 0, vessels: routed.positions, sources: routed.sources, url };
}

interface OpenMeteoCurrent {
  current?: Record<string, number | undefined>;
}

async function fetchMet(point: LatLon): Promise<MetPoint> {
  const [lat, lon] = point;
  const marineUrl = `https://marine-api.open-meteo.com/v1/marine?latitude=${lat}&longitude=${lon}&current=wave_height,wave_period,sea_surface_temperature,ocean_current_velocity&cell_selection=sea`;
  const wxUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=wind_speed_10m,wind_direction_10m,visibility&wind_speed_unit=kn`;
  const [marine, wx] = await Promise.all([
    fetchJsonWithTimeout<OpenMeteoCurrent>(marineUrl, 5000),
    fetchJsonWithTimeout<OpenMeteoCurrent>(wxUrl, 5000),
  ]);
  const num = (v: number | undefined, d = 1): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(d)) : null;
  const cur = marine?.current?.ocean_current_velocity;
  return {
    wave_height_m: num(marine?.current?.wave_height, 2),
    wave_period_s: num(marine?.current?.wave_period, 1),
    sea_temp_c: num(marine?.current?.sea_surface_temperature, 1),
    current_kn: typeof cur === 'number' ? Number((cur / 1.852).toFixed(2)) : null,
    wind_kn: num(wx?.current?.wind_speed_10m, 1),
    wind_dir_deg: num(wx?.current?.wind_direction_10m, 0),
    visibility_m: num(wx?.current?.visibility, 0),
  };
}

export interface DeclaredBoundVessel {
  mmsi: string;
  name: string;
  destination: string;
  category: string;
  distance_nm: number;
  sog_knots: number;
  eta: string;
  age_s: number;
}

export interface StraitWatchSummary {
  id: string;
  name: string;
  treaty: string;
  min_width_nm: number;
  min_depth_m: number;
  pilotage_mandatory: boolean;
  forward_label: string;
  backward_label: string;
  /** lat_min, lon_min, lat_max, lon_max: kıyı verisinin kapsadığı bölge. */
  region_bbox: [number, number, number, number];
  centerline: Array<[number, number]>;
  anchorages: Array<{ id: string; label: string; side: string; center: [number, number]; radius_nm: number; waiting: number }>;
  in_transit: number;
  transit_forward: number;
  transit_backward: number;
  queue_total: number;
  avg_transit_sog_knots: number | null;
  largest_loa_m: number | null;
  deepest_draught_m: number | null;
  by_category: Record<string, number>;
  risk_level: 'normal' | 'elevated' | 'high';
  risk_reasons: string[];
  weather: MetPoint;
  ais_ok: boolean;
  newest_report_age_s: number | null;
  source_url: string;
  /** AIS hedef alanında bu boğaz/limanı bildiren, henüz kuyruğa/geçişe girmemiş gemiler. */
  declared_bound: DeclaredBoundVessel[];
  declared_bound_total: number;
  coverage: 'strait' | 'region_only' | 'none';
}

export interface StraitWatchPayload {
  ok: boolean;
  mode: 'CANLI AIS' | 'ÇEVRİMDIŞI';
  fetched_at: string;
  sha256: string;
  coverage_note: string;
  sources: AisSourceSummary[];
  straits: StraitWatchSummary[];
  vessels: StraitWatchVessel[];
}

const QUEUE_NAV_STATUS = new Set([1, 5]);

export async function fetchStraitWatchPayload(
  env?: PagesEnv,
  routerOverrides: Partial<AisRouterOptions> = {}
): Promise<StraitWatchPayload> {
  const nowFn = routerOverrides.nowFn ?? (() => Date.now());
  const now = nowFn();
  const [results, wideRouted] = await Promise.all([
    Promise.all(
      STRAIT_DEFS.map(async (def) => ({
        def,
        ais: await fetchRegionVessels(def, env, { ...routerOverrides, nowFn }),
        met: await fetchMet(def.weather_point),
      }))
    ),
    routeAisPositions(
      { bbox: { minLat: 35.0, minLon: 23.0, maxLat: 41.6, maxLon: 30.0 } },
      { aisstreamApiKey: env?.AISSTREAM_API_KEY, timeoutMs: 4000, ...routerOverrides, nowFn }
    ),
  ]);
  const widePositions = wideRouted.positions;

  const allVessels: StraitWatchVessel[] = [];
  const summaries: StraitWatchSummary[] = [];
  const seenMmsi = new Set<string>();
  const sourceAgg = new Map<string, { url: string; count: number; newestMs: number; newestUtc: string | null }>();
  const recordSource = (pos: AisPositionWithFreshness) => {
    const tsMs = Date.parse(pos.reportedAtUtc);
    const stat = sourceAgg.get(pos.source) ?? { url: pos.sourceUrl, count: 0, newestMs: -1, newestUtc: null };
    stat.count += 1;
    if (tsMs > stat.newestMs) {
      stat.newestMs = tsMs;
      stat.newestUtc = pos.reportedAtUtc;
      stat.url = pos.sourceUrl;
    }
    sourceAgg.set(pos.source, stat);
  };

  for (const { def, ais, met } of results) {
    const waiting: Record<string, number> = Object.fromEntries(def.anchorages.map((a) => [a.id, 0]));
    const byCategory: Record<string, number> = {};
    let fwd = 0;
    let bwd = 0;
    let sogSum = 0;
    let sogN = 0;
    let loaMax: number | null = null;
    let draughtMax: number | null = null;
    let newest = Number.POSITIVE_INFINITY;

    for (const pos of ais.vessels) {
      const lat = pos.lat;
      const lon = pos.lon;
      const mmsi = pos.mmsi;
      const sog = pos.sogKn ?? 0;
      const cog = pos.cogDeg ?? 0;
      const ageS = pos.ageSeconds;
      // 30 dakikadan eski konum raporları canlı boğaz yoğunluk sayımına girmez.
      if (ageS > 1800) continue;
      if (ageS < newest) newest = ageS;

      const seg = nearestSegment(def, [lat, lon]);
      const inCorridor = seg.dist <= def.corridor_tolerance_nm;
      const moving = sog >= 0.8;
      const navStatus = pos.navStatus ?? 15;

      let role: StraitVesselRole = 'moored_or_other';
      let anchorageId: string | null = null;
      for (const a of def.anchorages) {
        if (haversineNm(lat, lon, a.center[0], a.center[1]) <= a.radius_nm) {
          if (QUEUE_NAV_STATUS.has(navStatus) || sog < 0.3) {
            role = 'anchored_queue';
            anchorageId = a.id;
            waiting[a.id] += 1;
          }
          break;
        }
      }
      if (role === 'moored_or_other' && inCorridor && moving) {
        role = angleDiff(cog, seg.bearing) <= 90 ? 'transit_forward' : 'transit_backward';
        if (role === 'transit_forward') fwd += 1;
        else bwd += 1;
        sogSum += sog;
        sogN += 1;
      }

      const inScope = role !== 'moored_or_other' || inCorridor;
      if (!inScope) continue;
      if (seenMmsi.has(mmsi)) continue;
      seenMmsi.add(mmsi);
      recordSource(pos);

      const type = pos.shipType ?? 0;
      const cat = aisCategory(type);
      if (role === 'transit_forward' || role === 'transit_backward') {
        byCategory[cat] = (byCategory[cat] ?? 0) + 1;
      }
      const loa = pos.lengthM ?? null;
      const dr = pos.draughtM ?? null;
      if (loa !== null && (loaMax === null || loa > loaMax)) loaMax = loa;
      if (dr !== null && (draughtMax === null || dr > draughtMax)) draughtMax = dr;

      allVessels.push({
        mmsi,
        imo: pos.imo ?? '',
        name: pos.name || `MMSI ${mmsi}`,
        category: cat,
        ais_type: type,
        lat: Number(lat.toFixed(5)),
        lon: Number(lon.toFixed(5)),
        sog_knots: Number(sog.toFixed(1)),
        cog_deg: Number(cog.toFixed(0)),
        heading_deg: pos.headingDeg ?? cog,
        length_m: loa,
        beam_m: pos.beamM ?? null,
        draught_m: dr,
        destination: pos.destination ?? '',
        eta: pos.eta ?? '',
        flag: pos.flag ?? '',
        nav_status: navStatus,
        seen_at: pos.reportedAtUtc,
        age_s: ageS,
        strait_id: def.id,
        role,
        anchorage_id: anchorageId,
        source: pos.source,
        source_url: pos.sourceUrl,
        freshness: pos.freshness,
        stale: pos.stale,
        estimated: pos.estimated,
      });
    }

    const handled = new Set(allVessels.filter((v) => v.strait_id === def.id).map((v) => v.mmsi));
    const declared: DeclaredBoundVessel[] = [];
    for (const pos of widePositions) {
      const dest = (pos.destination ?? '').toUpperCase();
      if (handled.has(pos.mmsi) || !def.destination_pattern.test(dest)) continue;
      if (pos.ageSeconds > 3600) continue;
      declared.push({
        mmsi: pos.mmsi,
        name: pos.name || `MMSI ${pos.mmsi}`,
        destination: pos.destination ?? '',
        category: aisCategory(pos.shipType ?? 0),
        distance_nm: Math.round(haversineNm(pos.lat, pos.lon, def.weather_point[0], def.weather_point[1])),
        sog_knots: Number((pos.sogKn ?? 0).toFixed(1)),
        eta: pos.eta ?? '',
        age_s: pos.ageSeconds,
      });
    }
    declared.sort((a, b) => a.distance_nm - b.distance_nm);

    const queueTotal = Object.values(waiting).reduce((s, n) => s + n, 0);
    const reasons: string[] = [];
    let level: 'normal' | 'elevated' | 'high' = 'normal';
    const raise = (to: 'elevated' | 'high', why: string) => {
      reasons.push(why);
      if (to === 'high' || level === 'normal') level = to;
    };
    if ((met.wind_kn ?? 0) >= 30) raise('high', `Rüzgâr ${met.wind_kn} kn`);
    else if ((met.wind_kn ?? 0) >= 22) raise('elevated', `Rüzgâr ${met.wind_kn} kn`);
    if ((met.visibility_m ?? 99999) < 1000) raise('high', `Görüş ${Math.round(met.visibility_m ?? 0)} m`);
    else if ((met.visibility_m ?? 99999) < 2000) raise('elevated', `Görüş ${Math.round(met.visibility_m ?? 0)} m`);
    if ((met.wave_height_m ?? 0) >= 2.5) raise('high', `Dalga ${met.wave_height_m} m`);
    // Demirleme bölgelerinde onlarca geminin beklemesi olağandır; yalnızca olağandışı yığılma uyarı üretir.
    if (queueTotal >= 60) raise('high', `${queueTotal} gemi demirde bekliyor`);
    else if (queueTotal >= 40) raise('elevated', `${queueTotal} gemi demirde bekliyor`);

    summaries.push({
      id: def.id,
      name: def.name,
      treaty: def.treaty,
      min_width_nm: def.min_width_nm,
      min_depth_m: def.min_depth_m,
      pilotage_mandatory: def.pilotage_mandatory,
      forward_label: def.forward_label,
      backward_label: def.backward_label,
      region_bbox: [def.region_bbox[0], def.region_bbox[1], def.region_bbox[2], def.region_bbox[3]],
      centerline: def.centerline.map((c) => [c[0], c[1]] as [number, number]),
      anchorages: def.anchorages.map((a) => ({
        id: a.id,
        label: a.label,
        side: a.side,
        center: [a.center[0], a.center[1]] as [number, number],
        radius_nm: a.radius_nm,
        waiting: waiting[a.id] ?? 0,
      })),
      in_transit: fwd + bwd,
      transit_forward: fwd,
      transit_backward: bwd,
      queue_total: queueTotal,
      avg_transit_sog_knots: sogN > 0 ? Number((sogSum / sogN).toFixed(1)) : null,
      largest_loa_m: loaMax,
      deepest_draught_m: draughtMax,
      by_category: byCategory,
      risk_level: level,
      risk_reasons: reasons,
      weather: met,
      ais_ok: ais.ok,
      newest_report_age_s: Number.isFinite(newest) ? newest : null,
      source_url: ais.url,
      declared_bound: declared.slice(0, 14),
      declared_bound_total: declared.length,
      coverage: ais.vessels.length > 0 ? 'strait' : widePositions.length > 0 ? 'region_only' : 'none',
    });
  }

  const sources: AisSourceSummary[] =
    sourceAgg.size > 0
      ? Array.from(sourceAgg.entries())
          .map(([id, s]) => ({ id, url: s.url, count: s.count, newestUtc: s.newestUtc }))
          .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id))
      : wideRouted.sources;

  const fetchedAt = new Date(now).toISOString();
  const anyOk = summaries.some((s) => s.ais_ok);
  const digest = await sha256Hex(
    `STRAIT_WATCH|${fetchedAt}|${summaries.map((s) => `${s.id}:${s.in_transit}:${s.queue_total}`).join('|')}`
  );
  return {
    ok: anyOk,
    mode: anyOk ? 'CANLI AIS' : 'ÇEVRİMDIŞI',
    fetched_at: fetchedAt,
    sha256: digest,
    coverage_note:
      'Kaynak: Çok sağlayıcılı açık AIS katmanı (Open Waters / Digitraffic / Kystverket). Alıcı kapsamı dışındaki gemiler görünmez; 15 dk üstü konumlar bayat olarak işaretlenir, 6 saatten eski konumlar gösterilmez.',
    sources,
    straits: summaries,
    vessels: allVessels,
  };
}
