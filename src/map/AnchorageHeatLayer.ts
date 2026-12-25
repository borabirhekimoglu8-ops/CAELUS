import { HeatmapLayer, PolygonLayer } from './mapLayerDescriptor';
import type { GlobalPort } from '../contracts';

export interface AnchorageZoneMetric {
  id: string;
  portUnlocode: string;
  nameTr: string;
  center: [number, number]; // [lon, lat]
  waitingVesselCount: number;
  averageWaitHours: number;
  occupancyPct: number;
  congestionLevel: 'low' | 'moderate' | 'high' | 'severe';
  pillarPolygon: [number, number][];
}

function buildOctagonPolygon(
  center: [number, number],
  radiusMeters: number
): [number, number][] {
  const cosLat = Math.max(0.15, Math.cos((center[1] * Math.PI) / 180));
  const ring: [number, number][] = [];
  const sides = 8;
  for (let i = 0; i <= sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    const dLon = (Math.cos(a) * radiusMeters) / (111320 * cosLat);
    const dLat = (Math.sin(a) * radiusMeters) / 110540;
    ring.push([Number((center[0] + dLon).toFixed(5)), Number((center[1] + dLat).toFixed(5))]);
  }
  return ring;
}

const GLOBAL_ANCHORAGE_BASELINES: ReadonlyArray<{
  id: string;
  portUnlocode: string;
  nameTr: string;
  center: [number, number];
  waitingVesselCount: number;
  averageWaitHours: number;
  occupancyPct: number;
}> = [
  {
    id: 'anch-nlrtm',
    portUnlocode: 'NLRTM',
    nameTr: 'Rotterdam Maas Yaklaşma Demir Sahası',
    center: [3.74, 52.04],
    waitingVesselCount: 42,
    averageWaitHours: 16.5,
    occupancyPct: 74,
  },
  {
    id: 'anch-sgsin',
    portUnlocode: 'SGSIN',
    nameTr: 'Singapur Doğu Genel Demirleme Sahası',
    center: [103.94, 1.24],
    waitingVesselCount: 68,
    averageWaitHours: 22.0,
    occupancyPct: 86,
  },
  {
    id: 'anch-cnsha',
    portUnlocode: 'CNSHA',
    nameTr: 'Şanghay Yangtze Dış Demir Sahası',
    center: [122.42, 30.86],
    waitingVesselCount: 74,
    averageWaitHours: 27.5,
    occupancyPct: 89,
  },
  {
    id: 'anch-uslax',
    portUnlocode: 'USLAX',
    nameTr: 'San Pedro Körfezi Demirleme Sahası',
    center: [-118.18, 33.66],
    waitingVesselCount: 24,
    averageWaitHours: 14.0,
    occupancyPct: 62,
  },
  {
    id: 'anch-egpsd',
    portUnlocode: 'EGPSD',
    nameTr: 'Port Said Kuzey Konvoy Bekleme Sahası',
    center: [32.36, 31.42],
    waitingVesselCount: 39,
    averageWaitHours: 19.5,
    occupancyPct: 79,
  },
  {
    id: 'anch-trist',
    portUnlocode: 'TRIST',
    nameTr: 'İstanbul Ahırkapı Boğaz Demir Sahası',
    center: [28.94, 40.97],
    waitingVesselCount: 34,
    averageWaitHours: 15.0,
    occupancyPct: 76,
  },
  {
    id: 'anch-grpir',
    portUnlocode: 'GRPIR',
    nameTr: 'Pire Saronik Körfezi Demirleme Sahası',
    center: [23.56, 37.88],
    waitingVesselCount: 27,
    averageWaitHours: 11.5,
    occupancyPct: 64,
  },
  {
    id: 'anch-aejea',
    portUnlocode: 'AEJEA',
    nameTr: 'Cebel Ali Açık Demirleme Sahası',
    center: [54.92, 25.11],
    waitingVesselCount: 31,
    averageWaitHours: 13.0,
    occupancyPct: 67,
  },
];

function classifyCongestion(waitHours: number, occupancyPct: number): AnchorageZoneMetric['congestionLevel'] {
  if (waitHours >= 24 || occupancyPct >= 85) return 'severe';
  if (waitHours >= 15 || occupancyPct >= 72) return 'high';
  if (waitHours >= 8 || occupancyPct >= 50) return 'moderate';
  return 'low';
}

export function evaluateAnchorageCongestionZones(
  originPort?: GlobalPort | null,
  destinationPort?: GlobalPort | null
): AnchorageZoneMetric[] {
  const zones: AnchorageZoneMetric[] = GLOBAL_ANCHORAGE_BASELINES.map((z) => ({
    ...z,
    congestionLevel: classifyCongestion(z.averageWaitHours, z.occupancyPct),
    pillarPolygon: buildOctagonPolygon(z.center, 2600),
  }));

  const ensureEndpointZone = (port: GlobalPort | null | undefined, suffix: string) => {
    // The zone is sized from the port's length limit; without one there is nothing to draw.
    if (!port || port.maxLoaMeters === null) return;
    if (zones.some((z) => z.portUnlocode === port.unlocode)) return;
    const waitHours = Number(Math.max(3.5, Math.min(21, (port.maxLoaMeters / 28))).toFixed(1));
    const vessels = Math.max(4, Math.round(port.maxLoaMeters / 12));
    const occ = Math.min(84, Math.max(34, vessels * 2));
    const center: [number, number] = [
      Number((port.breakwaterExit[0] + (port.breakwaterExit[0] - port.lon) * 0.45).toFixed(5)),
      Number((port.breakwaterExit[1] + (port.breakwaterExit[1] - port.lat) * 0.45).toFixed(5)),
    ];
    zones.push({
      id: `anch-dyn-${port.unlocode}-${suffix}`,
      portUnlocode: port.unlocode,
      nameTr: `${port.name} Dış Demirleme Sahası`,
      center,
      waitingVesselCount: vessels,
      averageWaitHours: waitHours,
      occupancyPct: occ,
      congestionLevel: classifyCongestion(waitHours, occ),
      pillarPolygon: buildOctagonPolygon(center, 1500),
    });
  };

  ensureEndpointZone(originPort, 'orig');
  ensureEndpointZone(destinationPort, 'dest');

  return zones;
}

/**
 * AIS Demirleme Sıkışıklığı 3B Sütun + Isı Katmanı (yalnızca 2 toplu draw call).
 */
export function buildAnchorageCongestionLayers(
  zones: readonly AnchorageZoneMetric[],
  nightMode = false
): any[] {
  return [
    new HeatmapLayer({
      id: 'ais-anchorage-wait-heatmap',
      data: zones,
      getPosition: (d: AnchorageZoneMetric) => d.center,
      getWeight: (d: AnchorageZoneMetric) => d.waitingVesselCount * d.averageWaitHours,
      radiusPixels: 42,
      intensity: 1.1,
      threshold: 0.08,
    }),
    new PolygonLayer({
      id: 'ais-anchorage-3d-pillars',
      data: zones,
      pickable: true,
      extruded: true,
      wireframe: true,
      getPolygon: (d: AnchorageZoneMetric) => d.pillarPolygon,
      getElevation: (d: AnchorageZoneMetric) => d.averageWaitHours * 340,
      getFillColor: (d: AnchorageZoneMetric) => {
        if (d.congestionLevel === 'severe') return [185, 51, 28, 175];
        if (d.congestionLevel === 'high') return [180, 153, 111, 165];
        return nightMode ? [143, 62, 34, 135] : [12, 83, 155, 145];
      },
      getLineColor: [229, 206, 159, 215],
      lineWidthMinPixels: 1.2,
    }),
  ];
}
