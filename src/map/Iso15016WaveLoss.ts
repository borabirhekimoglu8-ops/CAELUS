import { PathLayer } from './mapLayerDescriptor';
import { haversineNm } from '../routing/maritimeSeaRouter';
import { pickLocaleText } from '../i18n/activeLocale';

export interface Iso15016Input {
  pathCoords: readonly [number, number][];
  calmWaterSpeedKnots: number;
  displacementTons: number;
  loaMeters: number;
  waveHeightMeters: number;
  waveFromDirectionDeg: number; // Dalganın geldiği yön (0..360)
  windSpeedKnots: number;
  windFromDirectionDeg: number; // Rüzgârın geldiği yön (0..360)
  baseFuelRateKgPerHour?: number;
}

export interface Iso15016SegmentMetric {
  segmentIndex: number;
  from: [number, number];
  to: [number, number];
  distanceNm: number;
  headingDeg: number;
  waveEncounterAngleDeg: number; // 0 = tam pruva dalgası, 90 = borda, 180 = pupa dalgası
  speedLossKnots: number;
  effectiveSpeedKnots: number;
  extraPowerPct: number;
  segmentExtraFuelKg: number;
  severity: 'low' | 'moderate' | 'severe';
}

export interface Iso15016RouteSummary {
  segments: Iso15016SegmentMetric[];
  calmWaterSpeedKnots: number;
  averageEffectiveSpeedKnots: number;
  maxSpeedLossKnots: number;
  totalTimePenaltyMinutes: number;
  totalCalmFuelKg: number;
  totalExtraFuelKg: number;
  advisoryTr: string;
}

function normAngle180(diffDeg: number): number {
  const mod = ((diffDeg % 360) + 360) % 360;
  return mod > 180 ? 360 - mod : mod;
}

function computeSegmentHeadingDeg(a: [number, number], b: [number, number]): number {
  const meanLatRad = (((a[1] + b[1]) * 0.5) * Math.PI) / 180;
  const dx = (b[0] - a[0]) * Math.max(0.15, Math.cos(meanLatRad));
  const dy = b[1] - a[1];
  return (((Math.atan2(dx, dy) * 180) / Math.PI) + 360) % 360;
}

/**
 * ISO 15016 / Kwon-Townsin Dalga ve Rüzgâr İlave Direnç Modeli:
 * Pruva, omuzluk, borda ve pupa dalga karşılaşma açılarına göre hız kaybını (knot)
 * ve ilave yakıt sarfiyatını (kg) rota segmentleri boyunca deterministik hesaplar.
 */
export function evaluateIso15016WaveWindLoss(input: Iso15016Input): Iso15016RouteSummary {
  const v0 = Math.max(6, input.calmWaterSpeedKnots);
  const disp = Math.max(80, input.displacementTons);
  const loa = Math.max(24, input.loaMeters);
  const hs = Math.max(0, input.waveHeightMeters);
  const vWind = Math.max(0, input.windSpeedKnots);
  const baseFuelRate =
    input.baseFuelRateKgPerHour ??
    Number((Math.pow(disp, 0.62) * Math.pow(v0 / 18, 2.4) * 3.8).toFixed(2));

  // Eşdeğer Beaufort ölçeği (Hs + rüzgâr hızı birleşimi)
  const bnFromWave = Math.min(10, Math.pow(hs / 0.075, 0.52));
  const bnFromWind = Math.min(10, Math.pow(vWind / 1.62, 0.66));
  const effectiveBn = 0.6 * bnFromWave + 0.4 * bnFromWind;

  // Kwon deplasman ölçek katsayısı (küçük tonajlı gemiler dalgadan daha fazla etkilenir)
  const dispScale = Math.pow(disp, 1 / 6);

  const segments: Iso15016SegmentMetric[] = [];
  let totalDistNm = 0;
  let totalCalmHours = 0;
  let totalActualHours = 0;
  let totalCalmFuelKg = 0;
  let totalExtraFuelKg = 0;
  let maxSpeedLossKnots = 0;

  for (let i = 0; i < input.pathCoords.length - 1; i++) {
    const a = input.pathCoords[i];
    const b = input.pathCoords[i + 1];
    const distNm = haversineNm(a, b);
    if (distNm < 1e-5) continue;

    const headingDeg = computeSegmentHeadingDeg(a, b);
    const waveEncDeg = normAngle180(input.waveFromDirectionDeg - headingDeg);
    const windEncDeg = normAngle180(input.windFromDirectionDeg - headingDeg);

    // ISO 15016 / Kwon yön azaltma katsayısı C_mu (0° = pruva dalgası en yüksek kayıp, 180° = pupa en düşük)
    let cWaveDir = 1.0;
    if (waveEncDeg <= 30) {
      cWaveDir = 1.0;
    } else if (waveEncDeg <= 60) {
      cWaveDir = 0.84;
    } else if (waveEncDeg <= 120) {
      cWaveDir = 0.56;
    } else if (waveEncDeg <= 150) {
      cWaveDir = 0.34;
    } else {
      cWaveDir = 0.16;
    }

    const cWindDir = 0.2 + 0.8 * Math.pow(Math.cos((windEncDeg * Math.PI) / 360), 2);

    // Yüzdesel hız düşüşü (ISO 15016 / Kwon formülasyonu)
    const rawPctLoss =
      ((0.55 * effectiveBn + Math.pow(effectiveBn, 6.5) / (22 * Math.pow(disp, 2 / 3))) /
        Math.max(2.1, dispScale)) *
        cWaveDir *
        3.2 +
      (Math.pow(vWind / 25, 2) * (42 / Math.max(40, loa)) * cWindDir * 4.5);

    const boundedPctLoss = Math.max(0, Math.min(48, rawPctLoss));
    const speedLossKnots = Number(((v0 * boundedPctLoss) / 100).toFixed(2));
    const effectiveSpeedKnots = Number(Math.max(4.0, v0 - speedLossKnots).toFixed(2));

    // İlave dalga ve rüzgâr direnci güç artışı (%)
    const extraPowerPct = Number(
      (
        (Math.pow(hs, 2) * cWaveDir * (140 / Math.max(45, loa)) +
          Math.pow(vWind / 20, 2) * cWindDir * 7.5) *
        1.35
      ).toFixed(2)
    );

    const calmLegHours = distNm / v0;
    const actualLegHours = distNm / effectiveSpeedKnots;
    const calmLegFuelKg = calmLegHours * baseFuelRate;
    const actualLegFuelKg = actualLegHours * baseFuelRate * (1 + extraPowerPct / 100);
    const segmentExtraFuelKg = Number(Math.max(0, actualLegFuelKg - calmLegFuelKg).toFixed(2));

    const severity: Iso15016SegmentMetric['severity'] =
      speedLossKnots >= 1.8 ? 'severe' : speedLossKnots >= 0.7 ? 'moderate' : 'low';

    if (speedLossKnots > maxSpeedLossKnots) {
      maxSpeedLossKnots = speedLossKnots;
    }

    totalDistNm += distNm;
    totalCalmHours += calmLegHours;
    totalActualHours += actualLegHours;
    totalCalmFuelKg += calmLegFuelKg;
    totalExtraFuelKg += segmentExtraFuelKg;

    segments.push({
      segmentIndex: i,
      from: a,
      to: b,
      distanceNm: Number(distNm.toFixed(2)),
      headingDeg: Number(headingDeg.toFixed(1)),
      waveEncounterAngleDeg: Number(waveEncDeg.toFixed(1)),
      speedLossKnots,
      effectiveSpeedKnots,
      extraPowerPct,
      segmentExtraFuelKg,
      severity,
    });
  }

  const avgEffSpeed =
    totalActualHours > 0
      ? Number((totalDistNm / totalActualHours).toFixed(2))
      : v0;
  const totalTimePenaltyMinutes = Number(
    Math.max(0, (totalActualHours - totalCalmHours) * 60).toFixed(1)
  );

  const advisoryTr =
    maxSpeedLossKnots >= 1.8
      ? pickLocaleText({
          tr: `Pruva/omuzluk dalgası nedeniyle azami ${maxSpeedLossKnots} kn hız düşüşü ve +${Math.round(totalExtraFuelKg)} kg ek yakıt öngörülüyor.`,
          en: `Head/bow-quartering seas projected to cause up to ${maxSpeedLossKnots} kn speed loss and +${Math.round(totalExtraFuelKg)} kg extra fuel.`,
        })
      : maxSpeedLossKnots >= 0.7
        ? pickLocaleText({
            tr: `Orta ölçekli deniz etkisi: ortalama hız ${avgEffSpeed} kn, sefer süresi farkı +${totalTimePenaltyMinutes} dk.`,
            en: `Moderate sea impact: average speed ${avgEffSpeed} kn, transit time penalty +${totalTimePenaltyMinutes} min.`,
          })
        : pickLocaleText({
            tr: `Deniz ve rüzgâr direnci düşük: sefer hızı sakin su değerine (${avgEffSpeed} kn) çok yakın.`,
            en: `Low wind and wave resistance: passage speed close to calm-water rating (${avgEffSpeed} kn).`,
          });

  return {
    segments,
    calmWaterSpeedKnots: v0,
    averageEffectiveSpeedKnots: avgEffSpeed,
    maxSpeedLossKnots,
    totalTimePenaltyMinutes,
    totalCalmFuelKg: Number(totalCalmFuelKg.toFixed(1)),
    totalExtraFuelKg: Number(totalExtraFuelKg.toFixed(1)),
    advisoryTr,
  };
}

/**
 * Rota boyunca hız kaybı ve ek yakıt şiddetini tek bir toplu PathLayer ile çizer (1 draw call).
 */
export function buildIso15016WaveLossLayer(
  summary: Iso15016RouteSummary,
  nightMode = false
): any {
  return new PathLayer({
    id: 'iso15016-wave-wind-speed-loss',
    data: summary.segments,
    pickable: true,
    getPath: (d: Iso15016SegmentMetric) => [d.from, d.to],
    getColor: (d: Iso15016SegmentMetric) => {
      if (d.severity === 'severe') return [185, 51, 28, 240];
      if (d.severity === 'moderate') return [180, 153, 111, 225];
      return nightMode ? [143, 62, 34, 195] : [12, 83, 155, 200];
    },
    getWidth: (d: Iso15016SegmentMetric) =>
      d.severity === 'severe' ? 6.0 : d.severity === 'moderate' ? 4.5 : 3.2,
    widthUnits: 'pixels',
  });
}
