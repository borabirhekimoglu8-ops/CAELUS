import { PathLayer, PolygonLayer, ScatterplotLayer } from './mapLayerDescriptor';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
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
  loaMeters: number;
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
  const coneHalfWidthNm = Math.max(0.14, Math.min(0.45, (target.loaMeters / 1852) * 2.4 + 0.16));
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

/**
 * Aktif koridor üzerinde deterministik AIS trafik senaryosu üretir (sancaktan kesişen,
 * iskeleden kesişen ve pruva pruvaya yaklaşan gerçekçi ticari gemiler).
 */
export function synthesizeCorridorAisTraffic(
  route: ComputedSeaRoute,
  voyageProgress: number
): { ownShip: OwnShipKinematicState; targets: AisTargetVessel[] } {
  const n = route.pathCoords.length;
  const idx = Math.min(n - 2, Math.max(0, Math.floor(voyageProgress * (n - 1))));
  const p0 = route.pathCoords[idx] || [route.origin.lon, route.origin.lat];
  const p1 = route.pathCoords[idx + 1] || [route.destination.lon, route.destination.lat];
  const cosLat = Math.max(0.15, Math.cos((p0[1] * Math.PI) / 180));
  const cogDeg = normDeg(
    (Math.atan2((p1[0] - p0[0]) * cosLat, p1[1] - p0[1]) * 180) / Math.PI
  );
  const speedKn = Math.max(12, Number((route.totalDistanceNm / Math.max(0.2, route.estimatedHours)).toFixed(1)));

  const ownShip: OwnShipKinematicState = {
    position: p0,
    cogDeg,
    sogKnots: speedKn,
    loaMeters: 120,
    beamMeters: 20,
    draftMeters: 6.5,
  };

  const stbdBearingRad = ((cogDeg + 52) * Math.PI) / 180;
  const portBearingRad = ((cogDeg - 58) * Math.PI) / 180;
  const aheadBearingRad = ((cogDeg + 3) * Math.PI) / 180;

  const targets: AisTargetVessel[] = [
    {
      mmsi: '240891000',
      imo: '9208679',
      name: 'AEGEAN CARRIER',
      position: projectOffsetNm(p0, Math.sin(stbdBearingRad) * 2.1, Math.cos(stbdBearingRad) * 2.1),
      cogDeg: normDeg(cogDeg - 85),
      sogKnots: 16.5,
      loaMeters: 165,
      vesselTypeTr: pickLocaleText({ tr: 'Ro-Ro Yük Gemisi', en: 'Ro-Ro Cargo Vessel' }),
    },
    {
      mmsi: '271044210',
      imo: '9016882',
      name: 'MARMARA TANKER',
      position: projectOffsetNm(p0, Math.sin(portBearingRad) * 2.6, Math.cos(portBearingRad) * 2.6),
      cogDeg: normDeg(cogDeg + 78),
      sogKnots: 13.0,
      loaMeters: 142,
      vesselTypeTr: 'Kimyasal Tanker',
    },
    {
      mmsi: '563118400',
      imo: '9008603',
      name: 'GLOBAL EXPRESS',
      position: projectOffsetNm(
        p0,
        Math.sin(aheadBearingRad) * 3.2,
        Math.cos(aheadBearingRad) * 3.2
      ),
      cogDeg: normDeg(cogDeg + 181),
      sogKnots: 18.0,
      loaMeters: 243.4,
      vesselTypeTr: 'Konteyner Gemisi',
    },
  ];

  return { ownShip, targets };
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
