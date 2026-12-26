import { PathLayer, PolygonLayer } from './mapLayerDescriptor';
import { haversineNm } from '../routing/maritimeSeaRouter';
import {
  classifyMmsi,
  detectAisSpoofing,
  type AisFix,
  type SpoofDetectionResult,
} from '../domain/sync/ais-spoofing-detector';
import { pickLocaleText } from '../i18n/activeLocale';
import type { GnssSafetyCell } from '../domain/gnss';

export interface AisPositionReport {
  mmsi: string;
  vesselName: string;
  timestampEpochSec: number;
  coord: [number, number];
}

export interface SpoofingJumpEvent {
  mmsi: string;
  vesselName: string;
  authenticCoord: [number, number];
  spoofedCoord: [number, number];
  impliedSpeedKnots: number;
  jumpDistanceNm: number;
  anomalyKind: 'teleport_jump' | 'circle_spoof' | 'gnss_jamming_cone';
  advisoryTr: string;
}

export interface GnssJammingZone {
  id: string;
  regionNameTr: string;
  severity: 'moderate' | 'high' | 'severe';
  center: [number, number];
  radiusNm: number;
  polygonRing: [number, number][];
  guidanceTr: string;
  cellId?: string;
  confirmedShips?: number;
  pairedShips?: number;
  verifiedCommercialShips?: number;
  windowStartUtc?: string | null;
  windowEndUtc?: string | null;
  sha256?: string;
}

function classifyVerifiedCellSeverity(cell: GnssSafetyCell): GnssJammingZone['severity'] {
  if (cell.anomalousShips >= 6 || cell.signals.length >= 2) return 'severe';
  if (cell.anomalousShips >= 4) return 'high';
  return 'moderate';
}

/**
 * Converts live K8 GNSS safety cells (`src/world/data/gnssSafety.ts`) into map jamming zones.
 * Strictly includes ONLY non-stale `verified_warning` cells with valid `[west, south, east, north]`
 * bounding boxes. Never invents static polygons when the feed is empty or offline.
 */
export function gnssSafetyCellsToJammingZones(
  cells: readonly GnssSafetyCell[]
): GnssJammingZone[] {
  const zones: GnssJammingZone[] = [];
  for (const cell of cells) {
    if (cell.status !== 'verified_warning' || cell.stale) continue;
    const [west, south, east, north] = cell.bbox;
    if (
      !Number.isFinite(west) ||
      !Number.isFinite(south) ||
      !Number.isFinite(east) ||
      !Number.isFinite(north) ||
      west >= east ||
      south >= north
    ) {
      continue;
    }

    const polygonRing: [number, number][] = [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ];
    const centerLon = Number.isFinite(cell.centerLon) ? cell.centerLon : (west + east) / 2;
    const centerLat = Number.isFinite(cell.centerLat) ? cell.centerLat : (south + north) / 2;
    const radiusNm = Number((haversineNm([west, south], [east, north]) / 2).toFixed(1));

    zones.push({
      id: cell.cellId,
      cellId: cell.cellId,
      regionNameTr: cell.cellId,
      severity: classifyVerifiedCellSeverity(cell),
      center: [centerLon, centerLat],
      radiusNm,
      polygonRing,
      confirmedShips: cell.anomalousShips,
      pairedShips: cell.pairedShips,
      verifiedCommercialShips: cell.verifiedCommercialShips,
      windowStartUtc: cell.windowStartUtc,
      windowEndUtc: cell.windowEndUtc,
      sha256: cell.sha256,
      guidanceTr: pickLocaleText({
        tr: 'Konumu görsel kerteriz, radar paralel indeks ve derinlik konturu ile çapraz doğrulayın.',
        en: 'Cross-check position with visual bearings, radar parallel indexing, and depth contours.',
      }),
    });
  }
  return zones;
}

/**
 * Builds the GeoJSON Polygon FeatureCollection for the route map `'caelus-spoofing'` source
 * directly from live verified K8 GNSS cells. Returns 0 features when no verified live cells exist.
 */
export function buildLiveGnssSpoofingFeatureCollection(
  cells: readonly GnssSafetyCell[]
): GeoJSON.FeatureCollection<GeoJSON.Polygon> {
  const zones = gnssSafetyCellsToJammingZones(cells);
  return {
    type: 'FeatureCollection',
    features: zones.map((zone) => ({
      type: 'Feature',
      properties: {
        id: zone.id,
        cellId: zone.cellId ?? zone.id,
        severity: zone.severity,
        confirmedShips: zone.confirmedShips ?? 0,
        pairedShips: zone.pairedShips ?? 0,
        verifiedCommercialShips: zone.verifiedCommercialShips ?? 0,
        windowStartUtc: zone.windowStartUtc ?? null,
        windowEndUtc: zone.windowEndUtc ?? null,
        sha256: zone.sha256 ?? null,
      },
      geometry: {
        type: 'Polygon',
        coordinates: [zone.polygonRing],
      },
    })),
  };
}

/**
 * Opus 5.5 veya canlı AIS akışından gelen ardışık konum raporlarında fiziksel olarak imkânsız
 * hız sıçramalarını (> 65 knot deplasman gemisi sıçraması) yakalar.
 */
export function detectKinematicSpoofingJumps(
  reports: readonly AisPositionReport[],
  maxPlausibleSpeedKnots = 62
): SpoofingJumpEvent[] {
  const byMmsi = new Map<string, AisPositionReport[]>();
  for (const r of reports) {
    const list = byMmsi.get(r.mmsi) ?? [];
    list.push(r);
    byMmsi.set(r.mmsi, list);
  }

  const events: SpoofingJumpEvent[] = [];
  for (const [mmsi, seq] of byMmsi.entries()) {
    const sorted = [...seq].sort((a, b) => a.timestampEpochSec - b.timestampEpochSec);
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      const dtHours = Math.max(1 / 3600, (curr.timestampEpochSec - prev.timestampEpochSec) / 3600);
      const distNm = haversineNm(prev.coord, curr.coord);
      const impliedKnots = Number((distNm / dtHours).toFixed(1));

      if (impliedKnots > maxPlausibleSpeedKnots && distNm > 1.2) {
        events.push({
          mmsi,
          vesselName: curr.vesselName,
          authenticCoord: prev.coord,
          spoofedCoord: curr.coord,
          impliedSpeedKnots: impliedKnots,
          jumpDistanceNm: Number(distNm.toFixed(2)),
          anomalyKind: 'teleport_jump',
          advisoryTr: pickLocaleText({
            tr: `${curr.vesselName} (${mmsi}): ${distNm.toFixed(1)} NM sahte konum sıçraması algılandı (görünür hız ${impliedKnots} kn).`,
            en: `${curr.vesselName} (${mmsi}): ${distNm.toFixed(1)} NM spoofed position jump detected (implied speed ${impliedKnots} kn).`,
          }),
        });
      }
    }
  }

  // Kåsa çember uydurma (CIRCULAR_SPOOF_PATTERN) ve çoklu iz klonlama kontrolü
  const fixes: AisFix[] = reports.map((r) => ({
    mmsi: r.mmsi,
    timestampMs: r.timestampEpochSec * 1000,
    lat: r.coord[1],
    lon: r.coord[0],
  }));
  if (fixes.length >= 16) {
    const deep = detectAisSpoofing(fixes, {
      config: { maxSpeedKnots: maxPlausibleSpeedKnots },
    });
    for (const alert of deep.alerts) {
      if (alert.rule === 'CIRCULAR_SPOOF_PATTERN') {
        const seq = byMmsi.get(alert.mmsi);
        if (seq && seq.length >= 2) {
          const first = seq[0];
          const last = seq[seq.length - 1];
          events.push({
            mmsi: alert.mmsi,
            vesselName: last.vesselName,
            authenticCoord: first.coord,
            spoofedCoord: last.coord,
            impliedSpeedKnots: 0,
            jumpDistanceNm: Number((alert.measured / 1852).toFixed(2)),
            anomalyKind: 'circle_spoof',
            advisoryTr: `${last.vesselName} (${alert.mmsi}): ${alert.detailTr}`,
          });
        }
      }
    }
  }

  return events;
}

/**
 * Tam kinematik AIS spoofing ve ITU-R M.585 MMSI doğrulama raporu üretir.
 */
export function evaluateAisStreamSpoofing(
  reports: readonly AisPositionReport[],
  maxPlausibleSpeedKnots = 60
): SpoofDetectionResult & { invalidMmsiCount: number } {
  const fixes: AisFix[] = reports.map((r) => ({
    mmsi: r.mmsi,
    timestampMs: r.timestampEpochSec * 1000,
    lat: r.coord[1],
    lon: r.coord[0],
  }));
  const res = detectAisSpoofing(fixes, {
    config: { maxSpeedKnots: maxPlausibleSpeedKnots },
  });
  const uniqueMmsis = new Set(reports.map((r) => r.mmsi));
  let invalidMmsiCount = 0;
  for (const m of uniqueMmsis) {
    if (!classifyMmsi(m).valid) invalidMmsiCount += 1;
  }
  return { ...res, invalidMmsiCount };
}

/**
 * GNSS Jamming bölgelerini ve sahte AIS konum sıçrama vektörlerini ECDIS gece görüş
 * uyumlu 2 toplu deck.gl katmanıyla çizer.
 */
export function buildSpoofingAnomalyLayers(params: {
  zones?: readonly GnssJammingZone[];
  jumpEvents?: readonly SpoofingJumpEvent[];
  nightMode?: boolean;
}): any[] {
  const zones = params.zones ?? [];
  const jumps = params.jumpEvents ?? [];
  const night = Boolean(params.nightMode);

  const layers: any[] = [
    new PolygonLayer({
      id: 'gnss-jamming-anomaly-zones',
      data: zones,
      pickable: true,
      stroked: true,
      filled: true,
      getPolygon: (d: GnssJammingZone) => d.polygonRing,
      getFillColor: (d: GnssJammingZone) =>
        d.severity === 'severe'
          ? [185, 51, 28, night ? 52 : 64]
          : [180, 153, 111, night ? 36 : 46],
      getLineColor: (d: GnssJammingZone) =>
        d.severity === 'severe' ? [224, 70, 40, 220] : [229, 206, 159, 185],
      getLineWidth: 2,
      lineWidthUnits: 'pixels',
    }),
  ];

  if (jumps.length > 0) {
    layers.push(
      new PathLayer({
        id: 'ais-spoofing-phantom-jumps',
        data: jumps,
        pickable: true,
        getPath: (d: SpoofingJumpEvent) => [d.authenticCoord, d.spoofedCoord],
        getColor: [255, 92, 64, 240],
        getWidth: 3,
        widthUnits: 'pixels',
      })
    );
  }

  return layers;
}
