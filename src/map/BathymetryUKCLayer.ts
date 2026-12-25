import { PathLayer, PolygonLayer } from './mapLayerDescriptor';
import type { BathymetrySample } from '../contracts';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import { pickLocaleText } from '../i18n/activeLocale';

export interface BathymetryUkcAudit {
  samples: BathymetrySample[];
  staticDraftMeters: number;
  maxSquatMeters: number;
  requiredMinUkcMeters: number;
  /** Null when the route carries no depth curve because a port's depth is unknown. */
  minNetUkcMeters: number | null;
  breachCount: number;
  overallStatus: 'safe' | 'caution' | 'critical' | 'unknown';
  summaryTr: string;
}

/**
 * Barrass Sığ Su Çökme (Squat) denklemi ve PIANC karina altı emniyet (UKC) denetimi.
 */
export function evaluateBathymetryUkcCrossSection(params: {
  route: ComputedSeaRoute;
  vesselDraftMeters: number;
  speedKnots: number;
  blockCoefficient?: number;
  waveHeaveAllowanceMeters?: number;
}): BathymetryUkcAudit {
  const cb = Math.min(0.86, Math.max(0.42, params.blockCoefficient ?? 0.62));
  const draft = Math.max(1.4, params.vesselDraftMeters);
  const speed = Math.max(4, params.speedKnots);
  const waveAllowance = Math.max(0, params.waveHeaveAllowanceMeters ?? 0.25);
  const requiredMinUkcMeters = Number(Math.max(1.0, draft * 0.15).toFixed(2));

  let maxSquatMeters = 0;
  let minNetUkcMeters = Infinity;
  let breachCount = 0;

  const samples: BathymetrySample[] = params.route.bathymetryProfile.map((s) => {
    const depthRatio = s.seabedDepthMeters / draft;
    // Sığ kanal (h/T < 1.5) durumunda Barrass dar kanal çarpanı devreye girer
    const confinedFactor = depthRatio < 1.5 ? 2.0 : depthRatio < 2.2 ? 1.35 : 1.0;
    const squat = Number(((cb * Math.pow(speed, 2) * confinedFactor) / 100).toFixed(2));
    if (squat > maxSquatMeters) maxSquatMeters = squat;

    const dynamicDraftWithSquatMeters = Number((draft + squat + waveAllowance).toFixed(2));
    const netUkcMeters = Number((s.seabedDepthMeters - dynamicDraftWithSquatMeters).toFixed(2));

    let shoalingRisk: BathymetrySample['shoalingRisk'] = 'safe';
    if (netUkcMeters < requiredMinUkcMeters) {
      shoalingRisk = 'critical';
      breachCount += 1;
    } else if (netUkcMeters < requiredMinUkcMeters * 1.75) {
      shoalingRisk = 'caution';
    }

    if (netUkcMeters < minNetUkcMeters) {
      minNetUkcMeters = netUkcMeters;
    }

    return {
      ...s,
      dynamicDraftWithSquatMeters,
      netUkcMeters,
      shoalingRisk,
    };
  });

  const cleanMinUkc = samples.length > 0 ? minNetUkcMeters : null;
  const overallStatus: BathymetryUkcAudit['overallStatus'] =
    cleanMinUkc === null
      ? 'unknown'
      : breachCount > 0
      ? 'critical'
      : samples.some((s) => s.shoalingRisk === 'caution')
        ? 'caution'
        : 'safe';

  const summaryTr =
    overallStatus === 'unknown'
      ? pickLocaleText({
          tr: 'Limanlardan birinin derinliği bilinmiyor; omurga altı açıklık hesaplanmadı.',
          en: 'The depth of one of the ports is unknown; under-keel clearance was not calculated.',
        })
      : overallStatus === 'critical'
      ? pickLocaleText({
          tr: `Sığ Su Uyarısı: En düşük omurga altı açıklık ${cleanMinUkc} m (asgari sınır ${requiredMinUkcMeters} m). Hız düşürme veya gelgit penceresi gerekli.`,
          en: `Shallow Water Warning: Minimum under-keel clearance ${cleanMinUkc} m (required minimum ${requiredMinUkcMeters} m). Speed reduction or tidal window required.`,
        })
      : overallStatus === 'caution'
        ? pickLocaleText({
            tr: `Yaklaşma kanalında dikkatli seyir: En düşük omurga altı açıklık ${cleanMinUkc} m (dinamik çökme ${maxSquatMeters} m).`,
            en: `Approach channel caution: Minimum under-keel clearance ${cleanMinUkc} m (dynamic squat ${maxSquatMeters} m).`,
          })
        : pickLocaleText({
            tr: `Omurga altı emniyeti tam: En düşük net açıklık ${cleanMinUkc} m.`,
            en: `Under-keel clearance fully compliant: Minimum net clearance ${cleanMinUkc} m.`,
          });

  return {
    samples,
    staticDraftMeters: draft,
    maxSquatMeters,
    requiredMinUkcMeters,
    minNetUkcMeters: cleanMinUkc,
    breachCount,
    overallStatus,
    summaryTr,
  };
}

/**
 * GEBCO / Kıta Sahanlığı sığ su konturlarını ve kritik UKC uyarı segmentlerini
 * en fazla 2 toplu deck.gl katmanıyla haritaya işler.
 */
export function buildBathymetryUkcLayers(
  audit: BathymetryUkcAudit,
  nightMode = false
): any[] {
  const layers: any[] = [];
  const criticalOrCautionPairs: Array<{
    path: [number, number][];
    risk: 'caution' | 'critical';
    netUkc: number;
  }> = [];

  const shallowRibbons: Array<{
    polygon: [number, number][];
    risk: 'caution' | 'critical';
    elevation: number;
  }> = [];

  for (let i = 0; i < audit.samples.length - 1; i++) {
    const a = audit.samples[i];
    const b = audit.samples[i + 1];
    if (a.shoalingRisk !== 'safe' || b.shoalingRisk !== 'safe') {
      const risk =
        a.shoalingRisk === 'critical' || b.shoalingRisk === 'critical'
          ? 'critical'
          : 'caution';
      criticalOrCautionPairs.push({
        path: [a.coord, b.coord],
        risk,
        netUkc: Math.min(a.netUkcMeters, b.netUkcMeters),
      });

      const dLon = b.coord[0] - a.coord[0];
      const dLat = b.coord[1] - a.coord[1];
      const len = Math.hypot(dLon, dLat) || 1;
      const nx = (-dLat / len) * 0.008;
      const ny = (dLon / len) * 0.008;
      shallowRibbons.push({
        polygon: [
          [a.coord[0] + nx, a.coord[1] + ny],
          [b.coord[0] + nx, b.coord[1] + ny],
          [b.coord[0] - nx, b.coord[1] - ny],
          [a.coord[0] - nx, a.coord[1] - ny],
          [a.coord[0] + nx, a.coord[1] + ny],
        ],
        risk,
        elevation: risk === 'critical' ? 95 : 45,
      });
    }
  }

  if (shallowRibbons.length > 0) {
    layers.push(
      new PolygonLayer({
        id: 'gebco-ukc-3d-shoal-curtain',
        data: shallowRibbons,
        extruded: true,
        getPolygon: (d: any) => d.polygon,
        getElevation: (d: any) => d.elevation,
        getFillColor: (d: any) =>
          d.risk === 'critical'
            ? [185, 51, 28, 96]
            : nightMode
              ? [200, 125, 75, 68]
              : [180, 153, 111, 68],
        stroked: false,
      }),
      new PathLayer({
        id: 'gebco-ukc-critical-segments',
        data: criticalOrCautionPairs,
        pickable: true,
        getPath: (d: any) => d.path,
        getColor: (d: any) =>
          d.risk === 'critical' ? [185, 51, 28, 250] : [229, 206, 159, 225],
        getWidth: (d: any) => (d.risk === 'critical' ? 6.0 : 4.2),
        widthUnits: 'pixels',
      })
    );
  }

  return layers;
}
