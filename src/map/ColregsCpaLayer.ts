import { PathLayer, PolygonLayer, ScatterplotLayer } from './mapLayerDescriptor';
import type { LiveAisVesselTarget } from '../services/liveMaritimeFeeds';
import { pickLocaleText } from '../i18n/activeLocale';

export interface OwnShipKinematicState {
  position: [number, number]; // [lon, lat]
  cogDeg: number; // 0..360 gerçek kuzey
  sogKnots: number;
  loaMeters: number;
  beamMeters: number;
  draftMeters: number;
}

export interface AisTargetVessel {
  mmsi: string;
  imo?: string;
  name: string;
  position: [number, number]; // [lon, lat]
  cogDeg: number;
  sogKnots: number;
  /** Null when the ship's length is unknown: AIS position reports do not carry it. */
  loaMeters: number | null;
  vesselTypeTr: string;
}

export type ColregsEncounterSituation =
  | 'head_on'
  | 'crossing_starboard'
  | 'crossing_port'
  | 'overtaking'
  | 'overtaken'
  | 'safe_pass';

export type ColregsResponsibility = 'give_way' | 'stand_on' | 'monitor';

export interface ColregsCpaAssessment {
  target: AisTargetVessel;
  rangeNm: number;
  relativeBearingDeg: number;
  cpaNm: number;
  tcpaMinutes: number;
  riskLevel: 'critical' | 'warning' | 'safe';
  situation: ColregsEncounterSituation;
  responsibility: ColregsResponsibility;
  ruleCitationTr: string;
  maneuverAdviceTr: string;
  recommendedTurnHeadingDeg: number;
  ownCpaPosition: [number, number];
  targetCpaPosition: [number, number];
  dangerConePolygon: [number, number][];
  maneuverArrowPath: [number, number][];
}

function normDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function projectOffsetNm(
  origin: [number, number],
  eastNm: number,
  northNm: number
): [number, number] {
  const cosLat = Math.max(0.15, Math.cos((origin[1] * Math.PI) / 180));
  const lon = origin[0] + eastNm / (60 * cosLat);
  const lat = origin[1] + northNm / 60;
  return [Number(lon.toFixed(6)), Number(lat.toFixed(6))];
}

function velocityKnotsEastNorth(cogDeg: number, sogKnots: number): [number, number] {
  const rad = (normDeg(cogDeg) * Math.PI) / 180;
  return [Math.sin(rad) * sogKnots, Math.cos(rad) * sogKnots];
}

/**
 * COLREGs Kural 13–17 uyarınca canlı AIS hedefiyle En Yakın Yaklaşma Noktası (CPA),
 * En Yakın Yaklaşma Süresi (TCPA), tehlike konisi ve Yol Verme (Give-Way) / Yol Koruma (Stand-On)
 * kararlarını deterministik vektör kinematiğiyle hesaplar.
 */
export function evaluateColregsCpaTarget(
  own: OwnShipKinematicState,
  target: AisTargetVessel
): ColregsCpaAssessment {
  const meanLatRad = (((own.position[1] + target.position[1]) * 0.5) * Math.PI) / 180;
  const cosLat = Math.max(0.15, Math.cos(meanLatRad));

  // Hedefin kendi gemimize göre yerel deniz mili konumu (Doğu, Kuzey)
  const rxNm = (target.position[0] - own.position[0]) * 60 * cosLat;
  const ryNm = (target.position[1] - own.position[1]) * 60;
  const rangeNm = Number(Math.hypot(rxNm, ryNm).toFixed(3));

  const trueBearingToTarget = normDeg((Math.atan2(rxNm, ryNm) * 180) / Math.PI);
  const relativeBearingDeg = Number(normDeg(trueBearingToTarget - own.cogDeg).toFixed(1));

  // Hedef pruvasından bizim gemimizin kerterizi (aspect)
  const trueBearingTargetToOwn = normDeg(trueBearingToTarget + 180);
  const targetAspectDeg = normDeg(trueBearingTargetToOwn - target.cogDeg);

  const [vxOwn, vyOwn] = velocityKnotsEastNorth(own.cogDeg, own.sogKnots);
  const [vxTgt, vyTgt] = velocityKnotsEastNorth(target.cogDeg, target.sogKnots);

  const dvx = vxTgt - vxOwn;
  const dvy = vyTgt - vyOwn;
  const vRelSq = dvx * dvx + dvy * dvy;

  let tcpaHours = 0;
  let cpaNm = rangeNm;

  if (vRelSq > 1e-4) {
    tcpaHours = -(rxNm * dvx + ryNm * dvy) / vRelSq;
    if (tcpaHours > 0) {
      const cpaRx = rxNm + dvx * tcpaHours;
      const cpaRy = ryNm + dvy * tcpaHours;
      cpaNm = Number(Math.hypot(cpaRx, cpaRy).toFixed(3));
    } else {
      // Gemiler birbirinden uzaklaşıyor: ileri zamanlı en yakın mesafe mevcut mesafedir
      cpaNm = rangeNm;
    }
  } else {
    tcpaHours = 999;
    cpaNm = rangeNm;
  }

  const tcpaMinutes = Number((tcpaHours * 60).toFixed(2));
  const clampedFutureHours = Math.max(0, Math.min(1.5, tcpaHours > 0 ? tcpaHours : 0));

  const ownCpaPosition = projectOffsetNm(
    own.position,
    vxOwn * clampedFutureHours,
    vyOwn * clampedFutureHours
  );
  const targetCpaPosition = projectOffsetNm(
    target.position,
    vxTgt * clampedFutureHours,
    vyTgt * clampedFutureHours
  );

  // COLREGs risk sınıflandırması
  let riskLevel: ColregsCpaAssessment['riskLevel'] = 'safe';
  if (tcpaMinutes > 0 && tcpaMinutes <= 18 && cpaNm <= 0.65) {
    riskLevel = 'critical';
  } else if (tcpaMinutes > 0 && tcpaMinutes <= 35 && cpaNm <= 1.5) {
    riskLevel = 'warning';
  }

  // COLREGs Kural 13 (Yetişme), Kural 14 (Pruva Pruvaya), Kural 15 (Aykırı Geçiş), Kural 17 (Yol Koruyan)
  const headingDiff = Math.abs(normDeg(own.cogDeg - target.cogDeg) - 180);
  const isReciprocal = headingDiff <= 15;
  const isAhead = relativeBearingDeg <= 11 || relativeBearingDeg >= 349;

  let situation: ColregsEncounterSituation = 'safe_pass';
  let responsibility: ColregsResponsibility = 'monitor';
  let ruleCitationTr = pickLocaleText({
    tr: 'COLREGs Kural 7/8 — Rutin Gözcü Takibi',
    en: 'COLREGs Rule 7/8 — Routine Lookout Monitoring',
  });
  let maneuverAdviceTr = pickLocaleText({
    tr: 'Emniyetli geçiş mesafesi korunuyor; vardiyayı sürdürün.',
    en: 'Safe passing distance maintained; continue watchkeeping.',
  });
  let recommendedTurnHeadingDeg = own.cogDeg;

  if (tcpaMinutes > 0 && cpaNm <= 2.2) {
    if (targetAspectDeg >= 112.5 && targetAspectDeg <= 247.5 && own.sogKnots > target.sogKnots) {
      situation = 'overtaking';
      responsibility = 'give_way';
      ruleCitationTr = pickLocaleText({
        tr: 'COLREGs Kural 13 — Yetişen Gemi',
        en: 'COLREGs Rule 13 — Overtaking Vessel',
      });
      recommendedTurnHeadingDeg = normDeg(own.cogDeg + 20);
      maneuverAdviceTr = pickLocaleText({
        tr: 'Yetişen gemi konumundasınız; öndeki geminin yolundan net biçimde çıkın.',
        en: 'You are the overtaking vessel; keep well clear of the vessel being overtaken.',
      });
    } else if (
      relativeBearingDeg >= 112.5 &&
      relativeBearingDeg <= 247.5 &&
      target.sogKnots > own.sogKnots
    ) {
      situation = 'overtaken';
      responsibility = 'stand_on';
      ruleCitationTr = pickLocaleText({
        tr: 'COLREGs Kural 13 & 17 — Yetişilen Yol Koruyan Gemi',
        en: 'COLREGs Rule 13 & 17 — Stand-On Vessel Being Overtaken',
      });
      recommendedTurnHeadingDeg = own.cogDeg;
      maneuverAdviceTr = pickLocaleText({
        tr: 'Mevcut rota ve hızınızı koruyun; arkadan yetişen gemi yol vermekle yükümlüdür.',
        en: 'Maintain your course and speed; the overtaking vessel must keep clear.',
      });
    } else if (isAhead && isReciprocal) {
      situation = 'head_on';
      responsibility = 'give_way';
      ruleCitationTr = pickLocaleText({
        tr: 'COLREGs Kural 14 — Pruva Pruvaya Karşılaşma',
        en: 'COLREGs Rule 14 — Head-On Situation',
      });
      recommendedTurnHeadingDeg = normDeg(own.cogDeg + 25);
      maneuverAdviceTr = pickLocaleText({
        tr: 'Her iki gemi sancağa dönüş yaparak iskele iskeleye emniyetli geçmelidir.',
        en: 'Both vessels shall alter course to starboard to pass safely port-to-port.',
      });
    } else if (relativeBearingDeg > 11 && relativeBearingDeg < 112.5) {
      situation = 'crossing_starboard';
      responsibility = 'give_way';
      ruleCitationTr = pickLocaleText({
        tr: 'COLREGs Kural 15 & 16 — Sancaktan Aykırı Kesişme',
        en: 'COLREGs Rule 15 & 16 — Starboard Crossing (Give-Way)',
      });
      recommendedTurnHeadingDeg = normDeg(own.cogDeg + 28);
      maneuverAdviceTr = pickLocaleText({
        tr: 'Sancak bordanızdaki hedefe yol verin; sancağa belirgin dönüşle kıçından geçin.',
        en: 'Give way to target on starboard bow; alter course substantially to starboard and pass astern.',
      });
    } else if (relativeBearingDeg > 247.5 && relativeBearingDeg < 349) {
      situation = 'crossing_port';
      responsibility = 'stand_on';
      ruleCitationTr = pickLocaleText({
        tr: 'COLREGs Kural 15 & 17 — İskeleden Aykırı Kesişme',
        en: 'COLREGs Rule 15 & 17 — Port Crossing (Stand-On)',
      });
      recommendedTurnHeadingDeg = own.cogDeg;
      maneuverAdviceTr = pickLocaleText({
        tr: 'Yol koruyan gemisiniz; rota ve hızınızı koruyun, karşı geminin manevrasını izleyin.',
        en: 'You are the stand-on vessel; maintain course and speed and monitor the give-way vessel.',
      });
    }
  }

  // 3B Çarpışma Tehlike Konisi (Hedef gemiden CPA kesişim bölgesine açılan üçgen koni)
  const coneHalfWidthNm = Math.max(0.14, Math.min(0.45, ((target.loaMeters ?? 0) / 1852) * 2.4 + 0.16));
  const perpBearingRad = ((trueBearingToTarget + 90) * Math.PI) / 180;
  const leftWing = projectOffsetNm(
    ownCpaPosition,
    Math.sin(perpBearingRad) * coneHalfWidthNm,
    Math.cos(perpBearingRad) * coneHalfWidthNm
  );
  const rightWing = projectOffsetNm(
    ownCpaPosition,
    -Math.sin(perpBearingRad) * coneHalfWidthNm,
    -Math.cos(perpBearingRad) * coneHalfWidthNm
  );
  const dangerConePolygon: [number, number][] = [
    target.position,
    leftWing,
    rightWing,
    target.position,
  ];

  // Yol Verme (Give-Way) / Yol Koruma (Stand-On) yön oku geometrisi
  const arrowLenNm = responsibility === 'give_way' ? 0.95 : 0.75;
  const arrowRad = (recommendedTurnHeadingDeg * Math.PI) / 180;
  const tip = projectOffsetNm(
    own.position,
    Math.sin(arrowRad) * arrowLenNm,
    Math.cos(arrowRad) * arrowLenNm
  );
  const leftBarbRad = ((recommendedTurnHeadingDeg + 150) * Math.PI) / 180;
  const rightBarbRad = ((recommendedTurnHeadingDeg - 150) * Math.PI) / 180;
  const leftBarb = projectOffsetNm(tip, Math.sin(leftBarbRad) * 0.22, Math.cos(leftBarbRad) * 0.22);
  const rightBarb = projectOffsetNm(
    tip,
    Math.sin(rightBarbRad) * 0.22,
    Math.cos(rightBarbRad) * 0.22
  );
  const maneuverArrowPath: [number, number][] = [own.position, tip, leftBarb, tip, rightBarb];

  return {
    target,
    rangeNm,
    relativeBearingDeg,
    cpaNm,
    tcpaMinutes,
    riskLevel,
    situation,
    responsibility,
    ruleCitationTr,
    maneuverAdviceTr,
    recommendedTurnHeadingDeg,
    ownCpaPosition,
    targetCpaPosition,
    dangerConePolygon,
    maneuverArrowPath,
  };
}

export function evaluateColregsTrafficBatch(
  own: OwnShipKinematicState,
  targets: readonly AisTargetVessel[]
): ColregsCpaAssessment[] {
  return targets.map((t) => evaluateColregsCpaTarget(own, t));
}

/** A position older than this is not used: the ship has moved on by an unknown amount. */
export const TRAFFIC_MAX_AGE_MS = 10 * 60_000;
/** Ships farther away than this are not part of the encounter picture. */
export const TRAFFIC_RANGE_NM = 12;

export type TrafficWatch =
  | { status: 'no_vessel' }
  /** The chosen ship sends no fresh AIS position, so nothing can be measured against it. */
  | { status: 'own_position_unknown'; liveShipCount: number }
  | { status: 'assessed'; ownShip: OwnShipKinematicState; assessments: ColregsCpaAssessment[] };

function reportAgeMs(v: LiveAisVesselTarget, nowMs: number): number {
  const reported = Date.parse(v.reported_at_utc ?? v.fetched_at);
  return Number.isFinite(reported) ? Math.max(0, nowMs - reported) : Number.POSITIVE_INFINITY;
}

/** Course and speed the ship itself reported; null when either one, or the time, is missing. */
function reportedTrack(
  v: LiveAisVesselTarget,
  nowMs: number
): { position: [number, number]; cogDeg: number; sogKnots: number } | null {
  if (v.estimated || v.source_mode === 'RECORDED REPLAY' || v.source_mode === 'KAYITLI TEKRAR') return null;
  if (![v.lat, v.lon, v.sog_knots, v.cog_deg].every(Number.isFinite) || v.sog_known === false) return null;
  const ageMs = reportAgeMs(v, nowMs);
  if (ageMs > TRAFFIC_MAX_AGE_MS) return null;
  // The feed writes 0 for a course that was not sent, so a 0 the heading contradicts is no course.
  const headingOffNorth = Math.min(normDeg(v.heading_deg), 360 - normDeg(v.heading_deg));
  const courseUnknown = v.heading_source === 'unknown' || (v.cog_deg === 0 && headingOffNorth > 15);
  if (courseUnknown && v.sog_knots > 0.5) return null;
  // Reports arrive at different moments: carry each one along its own track to the same instant.
  const [east, north] = velocityKnotsEastNorth(v.cog_deg, v.sog_knots);
  const hours = ageMs / 3_600_000;
  return {
    position: projectOffsetNm([v.lon, v.lat], east * hours, north * hours),
    cogDeg: normDeg(v.cog_deg),
    sogKnots: v.sog_knots,
  };
}

/**
 * Close passes between the chosen ship and the ships around it, from their own AIS reports only.
 * A planned passage is not a position: with no fresh report from the chosen ship nothing is worked out.
 */
export function assessLiveTraffic(
  vessel: { imo: string; mmsi?: string; loaMeters: number; beamMeters: number; draftMeters: number } | null,
  liveVessels: readonly LiveAisVesselTarget[],
  nowMs = Date.now()
): TrafficWatch {
  if (!vessel) return { status: 'no_vessel' };
  const isOwn = (v: LiveAisVesselTarget) =>
    (vessel.imo !== '' && v.imo === vessel.imo) || (Boolean(vessel.mmsi) && v.mmsi === vessel.mmsi);
  const own = liveVessels.find(isOwn);
  const ownTrack = own ? reportedTrack(own, nowMs) : null;
  if (!ownTrack) return { status: 'own_position_unknown', liveShipCount: liveVessels.length };

  const ownShip: OwnShipKinematicState = {
    ...ownTrack,
    loaMeters: vessel.loaMeters,
    beamMeters: vessel.beamMeters,
    draftMeters: vessel.draftMeters,
  };
  const targets: AisTargetVessel[] = [];
  for (const v of liveVessels) {
    if (isOwn(v)) continue;
    const track = reportedTrack(v, nowMs);
    if (!track) continue;
    targets.push({
      mmsi: v.mmsi,
      imo: v.imo || undefined,
      name: v.name,
      ...track,
      loaMeters: null,
      vesselTypeTr: v.vessel_type,
    });
  }
  return {
    status: 'assessed',
    ownShip,
    assessments: evaluateColregsTrafficBatch(ownShip, targets)
      .filter((a) => a.rangeNm <= TRAFFIC_RANGE_NM)
      .sort((x, y) => x.cpaNm - y.cpaNm),
  };
}

/**
 * Tekil WebGL bütçesinde yalnızca 3 toplu (batched) deck.gl çizim çağrısı ile
 * 3B CPA/TCPA çarpışma konilerini ve Give-Way / Stand-On manevra oklarını çizer.
 */
export function buildColregsCpaLayers(
  assessments: readonly ColregsCpaAssessment[],
  nightMode = false
): any[] {
  const risky = assessments.filter((a) => a.riskLevel !== 'safe');
  const layers: any[] = [];

  if (risky.length > 0) {
    layers.push(
      new PolygonLayer({
        id: 'colregs-3d-cpa-cones',
        data: risky,
        extruded: true,
        wireframe: true,
        getPolygon: (d: ColregsCpaAssessment) => d.dangerConePolygon,
        getElevation: (d: ColregsCpaAssessment) =>
          d.riskLevel === 'critical' ? 280 : 150,
        getFillColor: (d: ColregsCpaAssessment) =>
          d.riskLevel === 'critical'
            ? [185, 51, 28, 115]
            : nightMode
              ? [200, 125, 75, 85]
              : [180, 153, 111, 88],
        getLineColor: (d: ColregsCpaAssessment) =>
          d.riskLevel === 'critical' ? [255, 110, 84, 235] : [229, 206, 159, 210],
        lineWidthMinPixels: 1.5,
      }),
      new PathLayer({
        id: 'colregs-maneuver-arrows',
        data: risky,
        getPath: (d: ColregsCpaAssessment) => d.maneuverArrowPath,
        getColor: (d: ColregsCpaAssessment) =>
          d.responsibility === 'give_way' ? [185, 51, 28, 245] : [12, 83, 155, 240],
        getWidth: 3.5,
        widthUnits: 'pixels',
      })
    );
  }

  layers.push(
    new ScatterplotLayer({
      id: 'colregs-ais-targets',
      data: assessments,
      pickable: true,
      getPosition: (d: ColregsCpaAssessment) => d.target.position,
      getFillColor: (d: ColregsCpaAssessment) =>
        d.riskLevel === 'critical'
          ? [185, 51, 28, 245]
          : d.riskLevel === 'warning'
            ? [180, 153, 111, 235]
            : [12, 83, 155, 210],
      getLineColor: [229, 206, 159, 240],
      stroked: true,
      lineWidthMinPixels: 1.6,
      getRadius: 6,
      radiusUnits: 'pixels',
    })
  );

  return layers;
}
