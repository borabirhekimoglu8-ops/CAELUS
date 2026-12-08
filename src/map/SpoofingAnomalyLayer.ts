import { PathLayer, PolygonLayer } from './mapLayerDescriptor';
import { haversineNm } from '../routing/maritimeSeaRouter';
import {
  classifyMmsi,
  detectAisSpoofing,
  type AisFix,
  type SpoofDetectionResult,
} from '../domain/sync/ais-spoofing-detector';
import { pickLocaleText } from '../i18n/activeLocale';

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
}

function buildZonePolygon(center: [number, number], radiusNm: number): [number, number][] {
  const cosLat = Math.max(0.15, Math.cos((center[1] * Math.PI) / 180));
  const pts: [number, number][] = [];
  const steps = 32;
  for (let i = 0; i <= steps; i++) {
    const rad = (i / steps) * Math.PI * 2;
    const dLon = (Math.cos(rad) * radiusNm) / (60 * cosLat);
    const dLat = (Math.sin(rad) * radiusNm) / 60;
    pts.push([Number((center[0] + dLon).toFixed(4)), Number((center[1] + dLat).toFixed(4))]);
  }
  return pts;
}

export const GLOBAL_GNSS_JAMMING_ZONES: readonly GnssJammingZone[] = [
  {
    id: 'gnss-eastmed',
    regionNameTr: 'Eastern Mediterranean & Cyprus Offshore GNSS Jamming Zone',
    severity: 'severe',
    center: [33.8, 34.6],
    radiusNm: 95,
    polygonRing: buildZonePolygon([33.8, 34.6], 95),
    guidanceTr: 'Cross-verification via inertial navigation, radar bearings, and echo sounder is mandatory.',
  },
  {
    id: 'gnss-blacksea',
    regionNameTr: 'Black Sea Approach Electronic Jamming Belt',
    severity: 'high',
    center: [31.6, 43.2],
    radiusNm: 85,
    polygonRing: buildZonePolygon([31.6, 43.2], 85),
    guidanceTr: 'Reinforce optical and radar watchkeeping against false AIS position jumps.',
  },
  {
    id: 'gnss-redsea',
    regionNameTr: 'Southern Red Sea & Bab el-Mandeb Signal Anomaly',
    severity: 'severe',
    center: [42.8, 13.9],
    radiusNm: 75,
    polygonRing: buildZonePolygon([42.8, 13.9], 75),
    guidanceTr: 'Disconnect autopilot GNSS feed and switch to gyrocompass and radar ranging.',
  },
  {
    id: 'gnss-hormuz',
    regionNameTr: 'Strait of Hormuz GNSS Spoofing Corridor',
    severity: 'high',
    center: [56.25, 26.55],
    radiusNm: 55,
    polygonRing: buildZonePolygon([56.25, 26.55], 55),
    guidanceTr: 'Rely on shore-based radar beacons (RACON) within the traffic separation scheme.',
  },
  {
    id: 'gnss-baltic',
    regionNameTr: 'Southeastern Baltic GNSS Degradation Zone',
    severity: 'moderate',
    center: [19.8, 55.2],
    radiusNm: 65,
    polygonRing: buildZonePolygon([19.8, 55.2], 65),
    guidanceTr: 'Keep multi-constellation GNSS receiver discrepancy alarms active.',
  },
];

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
  const zones = params.zones ?? GLOBAL_GNSS_JAMMING_ZONES;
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
