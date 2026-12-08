import { PathLayer, ScatterplotLayer } from './mapLayerDescriptor';
import {
  buildGeodesicSplitMultiLineString,
  shortestDeltaLon,
} from './antimeridian';
import { pickLocaleText } from '../i18n/activeLocale';

export interface SubseaInfrastructureAsset {
  id: string;
  nameTr: string;
  kind: 'fiber_cable' | 'gas_pipeline' | 'power_interconnector';
  operatorOrSystem: string;
  burialDepthMeters: number;
  protectionZoneRadiusMeters: number; // ICPC standart koruma yarıçapı (tipik 500m yasak, 1500m uyarı)
  coordinates: readonly [number, number][]; // [lon, lat][]
}

export const GLOBAL_SUBSEA_INFRASTRUCTURE: readonly SubseaInfrastructureAsset[] = [
  {
    id: 'cable-seamewe6',
    nameTr: 'SEA-ME-WE 6 Kıtalararası Denizaltı Fiber Omurgası',
    kind: 'fiber_cable',
    operatorOrSystem: 'Consortium Fiber Trunk',
    burialDepthMeters: 1.5,
    protectionZoneRadiusMeters: 500,
    coordinates: [
      [5.35, 43.28],
      [15.65, 37.95],
      [25.85, 34.45],
      [32.33, 31.32],
      [33.85, 27.65],
      [43.35, 12.62],
      [72.82, 18.92],
      [103.82, 1.22],
    ],
  },
  {
    id: 'cable-mednautilus',
    nameTr: 'MedNautilus Doğu Akdeniz & Ege Fiber Sistemi',
    kind: 'fiber_cable',
    operatorOrSystem: 'Telecom Italia Sparkle',
    burialDepthMeters: 1.2,
    protectionZoneRadiusMeters: 500,
    coordinates: [
      [15.12, 37.48],
      [23.58, 37.86],
      [26.82, 37.94],
      [28.88, 40.96],
    ],
  },
  {
    id: 'pipe-turkstream',
    nameTr: 'TürkAkım / Marmara Denizaltı Doğalgaz Boru Hattı',
    kind: 'gas_pipeline',
    operatorOrSystem: 'Offshore Gas Trunkline',
    burialDepthMeters: 2.2,
    protectionZoneRadiusMeters: 750,
    coordinates: [
      [37.32, 44.62],
      [32.45, 42.65],
      [28.12, 41.48],
      [27.95, 40.98],
    ],
  },
  {
    id: 'pipe-europipe2',
    nameTr: 'Europipe II Kuzey Denizi Doğalgaz Boru Hattı',
    kind: 'gas_pipeline',
    operatorOrSystem: 'Gassco North Sea',
    burialDepthMeters: 1.8,
    protectionZoneRadiusMeters: 750,
    coordinates: [
      [5.65, 59.05],
      [6.15, 56.45],
      [7.32, 53.72],
    ],
  },
  {
    id: 'cable-amitie-tat',
    nameTr: 'Amitié Kuzey Atlantik Fiber Kablo Hattı',
    kind: 'fiber_cable',
    operatorOrSystem: 'Trans-Atlantic Subsea',
    burialDepthMeters: 1.5,
    protectionZoneRadiusMeters: 500,
    coordinates: [
      [-70.85, 42.42],
      [-50.25, 44.15],
      [-25.45, 46.35],
      [-4.55, 50.65],
      [-1.18, 44.95],
    ],
  },
  {
    id: 'cable-faster-pacific',
    nameTr: 'FASTER Trans-Pasifik Denizaltı Fiber Hattı',
    kind: 'fiber_cable',
    operatorOrSystem: 'Pacific Fiber Consortium',
    burialDepthMeters: 1.5,
    protectionZoneRadiusMeters: 500,
    coordinates: [
      [122.25, 30.62],
      [139.85, 34.92],
      [168.0, 38.5],
      [-152.0, 41.2],
      [-124.2, 43.35],
    ],
  },
];

export interface SubseaProximityHit {
  asset: SubseaInfrastructureAsset;
  minDistanceMeters: number;
  closestPointOnAsset: [number, number];
  queryPoint: [number, number];
  alertLevel: 'critical' | 'warning' | 'safe';
  warningTr: string;
}

/**
 * Verilen koordinatın (`queryPoint`) bir doğru parçasına (`[segA, segB]`) olan
 * en kısa jeodezik metre mesafesini ve en yakın izdüşüm noktasını hesaplar.
 */
export function pointToSegmentMeters(
  queryPoint: [number, number],
  segA: [number, number],
  segB: [number, number]
): { distanceMeters: number; closestCoord: [number, number] } {
  const meanLatRad = (((queryPoint[1] + segA[1] + segB[1]) / 3) * Math.PI) / 180;
  const mPerDegLon = 111320 * Math.max(0.12, Math.cos(meanLatRad));
  const mPerDegLat = 110540;

  const px = shortestDeltaLon(segA[0], queryPoint[0]) * mPerDegLon;
  const py = (queryPoint[1] - segA[1]) * mPerDegLat;
  const bx = shortestDeltaLon(segA[0], segB[0]) * mPerDegLon;
  const by = (segB[1] - segA[1]) * mPerDegLat;

  const segLenSq = bx * bx + by * by;
  const t = segLenSq > 1e-6 ? Math.max(0, Math.min(1, (px * bx + py * by) / segLenSq)) : 0;

  const cx = bx * t;
  const cy = by * t;
  const distMeters = Math.hypot(px - cx, py - cy);

  const closestCoord: [number, number] = [
    Number((segA[0] + cx / mPerDegLon).toFixed(6)),
    Number((segA[1] + cy / mPerDegLat).toFixed(6)),
  ];

  return {
    distanceMeters: Number(distMeters.toFixed(1)),
    closestCoord,
  };
}

/**
 * Demirleme, sürüklenme veya sığ seyir noktasının küresel denizaltı fiber kablo ve
 * boru hatlarına yakınlığını ICPC koruma kriterlerine göre denetler.
 */
export function evaluateSubseaInfrastructureProximity(
  checkPoints: readonly [number, number][],
  assets: readonly SubseaInfrastructureAsset[] = GLOBAL_SUBSEA_INFRASTRUCTURE
): SubseaProximityHit[] {
  if (checkPoints.length === 0) return [];
  const hits: SubseaProximityHit[] = [];

  for (const asset of assets) {
    let bestDist = Infinity;
    let bestClosest: [number, number] = asset.coordinates[0];
    let bestQuery: [number, number] = checkPoints[0];

    for (const qp of checkPoints) {
      for (let i = 0; i < asset.coordinates.length - 1; i++) {
        const res = pointToSegmentMeters(qp, asset.coordinates[i], asset.coordinates[i + 1]);
        if (res.distanceMeters < bestDist) {
          bestDist = res.distanceMeters;
          bestClosest = res.closestCoord;
          bestQuery = qp;
        }
      }
    }

    const exclRadius = asset.protectionZoneRadiusMeters;
    const warnRadius = Math.max(1500, exclRadius * 3);

    const alertLevel: SubseaProximityHit['alertLevel'] =
      bestDist <= exclRadius ? 'critical' : bestDist <= warnRadius ? 'warning' : 'safe';

    const warningTr =
      alertLevel === 'critical'
        ? pickLocaleText({
            tr: `KRİTİK ALTYAPI UYARISI: ${asset.nameTr} hattına ${bestDist} m mesafedesiniz (yasak koruma sınırı ${exclRadius} m). Demir atmak kesinlikle yasaktır!`,
            en: `CRITICAL INFRASTRUCTURE WARNING: ${bestDist} m from ${asset.nameTr} (no-anchor protection zone ${exclRadius} m). Anchoring is strictly prohibited!`,
          })
        : alertLevel === 'warning'
          ? pickLocaleText({
              tr: `DİKKAT: ${asset.nameTr} koruma tampon bölgesine (${bestDist} m) yaklaşıldı; demir tarama riskine karşı mevki izleyin.`,
              en: `CAUTION: Approaching ${asset.nameTr} protection buffer (${bestDist} m); monitor position against anchor dragging.`,
            })
          : pickLocaleText({
              tr: `${asset.nameTr} hattına emniyetli mesafe (${Math.round(bestDist)} m).`,
              en: `Safe clearance from ${asset.nameTr} (${Math.round(bestDist)} m).`,
            });

    hits.push({
      asset,
      minDistanceMeters: bestDist,
      closestPointOnAsset: bestClosest,
      queryPoint: bestQuery,
      alertLevel,
      warningTr,
    });
  }

  return hits.sort((a, b) => a.minDistanceMeters - b.minDistanceMeters);
}

/**
 * Builds RFC 7946 antimeridian-split, spherical great-circle (`slerp`) GeoJSON features
 * for native MapLibre GL JS v5 rendering in both Mercator and Globe projections.
 */
export function buildSubseaInfrastructureGeoJson(
  assets: readonly SubseaInfrastructureAsset[] = GLOBAL_SUBSEA_INFRASTRUCTURE
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature<GeoJSON.MultiLineString>[] = assets.map((asset) => ({
    type: 'Feature',
    properties: {
      id: asset.id,
      nameTr: asset.nameTr,
      kind: asset.kind,
      operatorOrSystem: asset.operatorOrSystem,
      burialDepthMeters: asset.burialDepthMeters,
      protectionZoneRadiusMeters: asset.protectionZoneRadiusMeters,
    },
    geometry: {
      type: 'MultiLineString',
      coordinates: buildGeodesicSplitMultiLineString(asset.coordinates, 4),
    },
  }));

  return {
    type: 'FeatureCollection',
    features,
  };
}

/**
 * Denizaltı kablolarını, boru hatlarını ve aktif yakınlık ihlali halkalarını 2 toplu katmanla çizer.
 * Tüm trans-meridyen kablolar RFC 7946 antimeridyen bölmesi ve küresel slerp ile ayrılır.
 */
export function buildSubseaInfrastructureLayers(
  hits: readonly SubseaProximityHit[],
  assets: readonly SubseaInfrastructureAsset[] = GLOBAL_SUBSEA_INFRASTRUCTURE,
  nightMode = false
): any[] {
  const alerts = hits.filter((h) => h.alertLevel !== 'safe');
  const splitSegments = assets.flatMap((asset) =>
    buildGeodesicSplitMultiLineString(asset.coordinates, 4).map((path) => ({
      asset,
      kind: asset.kind,
      path,
    }))
  );
  const layers: any[] = [
    new PathLayer({
      id: 'subsea-cables-and-pipelines',
      data: splitSegments,
      pickable: true,
      getPath: (d: { path: [number, number][] }) => d.path,
      getColor: (d: { kind: SubseaInfrastructureAsset['kind'] }) =>
        d.kind === 'gas_pipeline'
          ? [185, 51, 28, 195]
          : nightMode
            ? [229, 159, 104, 175]
            : [30, 58, 138, 145],
      getWidth: (d: { kind: SubseaInfrastructureAsset['kind'] }) =>
        d.kind === 'gas_pipeline' ? 2.6 : 1.6,
      widthUnits: 'pixels',
    }),
  ];

  if (alerts.length > 0) {
    layers.push(
      new ScatterplotLayer({
        id: 'subsea-proximity-alert-beacons',
        data: alerts,
        pickable: true,
        getPosition: (d: SubseaProximityHit) => d.closestPointOnAsset,
        getFillColor: (d: SubseaProximityHit) =>
          d.alertLevel === 'critical' ? [185, 51, 28, 220] : [180, 153, 111, 190],
        getLineColor: [255, 255, 255, 240],
        stroked: true,
        lineWidthMinPixels: 2,
        getRadius: (d: SubseaProximityHit) => (d.alertLevel === 'critical' ? 12 : 8),
        radiusUnits: 'pixels',
      })
    );
  }

  return layers;
}
