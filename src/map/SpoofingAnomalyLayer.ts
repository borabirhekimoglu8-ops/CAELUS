import { PathLayer, PolygonLayer } from '@deck.gl/layers';
import { haversineNm } from '../routing/maritimeSeaRouter';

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
    regionNameTr: 'Doğu Akdeniz & Kıbrıs Açıkları Uydu Karıştırma Bölgesi',
    severity: 'severe',
    center: [33.8, 34.6],
    radiusNm: 95,
    polygonRing: buildZonePolygon([33.8, 34.6], 95),
    guidanceTr: 'Ataletsel seyir, radar kerterizi ve derinlik iskandili çapraz doğrulaması zorunludur.',
  },
  {
    id: 'gnss-blacksea',
    regionNameTr: 'Karadeniz Yaklaşması Elektronik Karıştırma Kuşağı',
    severity: 'high',
    center: [31.6, 43.2],
    radiusNm: 85,
    polygonRing: buildZonePolygon([31.6, 43.2], 85),
    guidanceTr: 'Sahte AIS sıçramalarına karşı optik/radar vardiya takviyesi uygulayın.',
  },
  {
    id: 'gnss-redsea',
    regionNameTr: 'Güney Kızıldeniz & Babülmendep Sinyal Anomalisi',
    severity: 'severe',
    center: [42.8, 13.9],
    radiusNm: 75,
    polygonRing: buildZonePolygon([42.8, 13.9], 75),
    guidanceTr: 'Otopilot uydu beslemesini ayırıp cayro pusula ve radar mesafesine geçin.',
  },
  {
    id: 'gnss-hormuz',
    regionNameTr: 'Hürmüz Boğazı Uydu Kaydırma (Spoofing) Koridoru',
    severity: 'high',
    center: [56.25, 26.55],
    radiusNm: 55,
    polygonRing: buildZonePolygon([56.25, 26.55], 55),
    guidanceTr: 'Trafik ayrım düzeninde karasal radar fenerlerini (RACON) esas alın.',
  },
  {
    id: 'gnss-baltic',
    regionNameTr: 'Güneydoğu Baltık Uydu Zayıflama Bölgesi',
    severity: 'moderate',
    center: [19.8, 55.2],
    radiusNm: 65,
    polygonRing: buildZonePolygon([19.8, 55.2], 65),
    guidanceTr: 'Çoklu uydu alıcısı tutarsızlık alarmlarını açık tutun.',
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
          advisoryTr: `${curr.vesselName} (${mmsi}): ${distNm.toFixed(1)} NM sahte konum sıçraması algılandı (görünür hız ${impliedKnots} kn).`,
        });
      }
    }
  }

  return events;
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
