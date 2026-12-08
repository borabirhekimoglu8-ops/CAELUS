import * as THREE from 'three';
import {
  Seakeeping6DofInputSchema,
  type Seakeeping6DofInput,
  type Seakeeping6DofOutput,
} from '../contracts/physics';
import { caelusEventBus } from '../contracts/events';
import { pickLocaleText } from '../i18n/activeLocale';

const GRAVITY = 9.80665;

/**
 * Standart normal birikimli dağılım fonksiyonu Phi(z) (Abramowitz & Stegun 7.1.26, hata < 1.5e-7).
 */
function standardNormalCdf(z: number): number {
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t) *
      Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}

function normAngle180(diffDeg: number): number {
  const mod = ((diffDeg % 360) + 360) % 360;
  return mod > 180 ? 360 - mod : mod;
}

/**
 * Modül 11 — 6-DOF Dalga Tepkisi (Heave, Pitch, Roll) ve ISO 2631-1 / O'Hanlon–McCauley
 * Yolcu Deniz Tutması Yüzdesi (MSI %) 3B Simülatörü.
 */
export function evaluateSeakeeping6DofAndMsi(rawInput: Seakeeping6DofInput): Seakeeping6DofOutput {
  const input = Seakeeping6DofInputSchema.parse(rawInput);

  const loa = input.loaMeters;
  const beam = input.beamMeters;
  const gm = Math.max(0.2, input.gmMeters);
  const hs = input.waveHeightHm0Meters;
  const tp = input.wavePeakPeriodSeconds;
  const speedMs = input.shipSpeedKnots * 0.514444;

  // 0° = Pruva dalgası, 90° = Borda dalgası, 180° = Pupa dalgası
  const encounterAngleDeg = Number(
    normAngle180(input.waveFromDirectionDeg - input.shipHeadingDeg).toFixed(1)
  );
  const muRad = (encounterAngleDeg * Math.PI) / 180;

  if (hs <= 0.02) {
    return {
      encounterFrequencyHz: 0,
      encounterAngleDeg,
      heaveAmplitudeMeters: 0,
      pitchAmplitudeDeg: 0,
      rollAmplitudeDeg: 0,
      verticalRmsAccelMs2: 0,
      msiTwoHourPct: 0,
      comfortBand: 'comfortable',
      recommendedHeadingAdjustmentDeg: 0,
      recommendedSpeedKnots: Math.max(6, input.shipSpeedKnots),
      advisoryTr: pickLocaleText({
        tr: 'Deniz sakin; 6-DOF salınım ve deniz tutması riski (%0) ihmal edilebilir düzeydedir.',
        en: 'Calm sea; 6-DOF vessel motion and seasickness risk (0%) are negligible.',
      }),
    };
  }

  // Derin su dairesel dalga frekansı ve Doppler karşılaşma frekansı
  const omega0 = (2 * Math.PI) / tp;
  const waveNumberK = (omega0 * omega0) / GRAVITY;
  const waveLengthM = (2 * Math.PI) / waveNumberK;
  const omegaEncounter = Math.max(
    0.12,
    Math.abs(omega0 + (omega0 * omega0 * speedMs * Math.cos(muRad)) / GRAVITY)
  );
  const encounterFrequencyHz = Number((omegaEncounter / (2 * Math.PI)).toFixed(3));

  const waveAmp = hs * 0.5;
  const lambdaOverL = waveLengthM / loa;

  // 1. Dalıp-Çıkma (Heave) RAO: uzun dalgalarda 1'e yaklaşır, kısa dalgalarda sönümlenir
  const heaveRao = Math.min(1.12, Math.pow(lambdaOverL / (lambdaOverL + 0.65), 1.25));
  const heaveAmplitudeMeters = Number((waveAmp * heaveRao).toFixed(3));

  // 2. Baş-Kıç Vurma (Pitch) RAO: lambda/LOA ≈ 1.1 ve pruva/omuzluk dalgasında tepe yapar
  const pitchTuning = Math.exp(-Math.pow((lambdaOverL - 1.1) / 0.65, 2));
  const maxWaveSlopeRad = waveNumberK * waveAmp;
  const pitchRad =
    maxWaveSlopeRad * (0.35 + 0.95 * pitchTuning) * (0.25 + 0.75 * Math.abs(Math.cos(muRad)));
  const pitchAmplitudeDeg = Number(Math.min(14, (pitchRad * 180) / Math.PI).toFixed(2));

  // 3. Yalpa (Roll) RAO: doğal yalpa periyodu T_roll ≈ 0.78 * B / sqrt(GM) ile rezonans
  const naturalRollPeriodSec = (0.78 * beam) / Math.sqrt(gm);
  const omegaRollNat = (2 * Math.PI) / Math.max(3.0, naturalRollPeriodSec);
  const freqRatio = omegaEncounter / omegaRollNat;
  const dampingZeta = 0.14;
  const rollMagnification = Math.min(
    3.8,
    1 / Math.hypot(1 - freqRatio * freqRatio, 2 * dampingZeta * freqRatio)
  );
  const rollRad = maxWaveSlopeRad * rollMagnification * Math.max(0.15, Math.sin(muRad));
  const rollAmplitudeDeg = Number(Math.min(24, (rollRad * 180) / Math.PI).toFixed(2));

  // Yolcu salonu (+0.22 × LOA) birleşik düşey ivme (RMS, m/s²)
  const xSaloon = loa * 0.22;
  const yBord = beam * 0.24;
  const vertDispAmpM = Math.hypot(
    heaveAmplitudeMeters + xSaloon * Math.sin(pitchRad),
    yBord * Math.sin(rollRad)
  );
  const rawVertAccelAmp = vertDispAmpM * omegaEncounter * omegaEncounter;

  // ISO 2631-1 insan iç kulak (vestibüler) frekans ağırlıklandırması (tepe hassasiyet ~0.167 Hz)
  const logFreqDiff = Math.log10(Math.max(0.05, encounterFrequencyHz) / 0.167);
  const isoWfWeight = Math.exp(-1.9 * logFreqDiff * logFreqDiff);
  const verticalRmsAccelMs2 = Number(((rawVertAccelAmp / Math.SQRT2) * isoWfWeight).toFixed(3));

  // O'Hanlon & McCauley (1974) / ISO 2631-1 MSI (%) formülü
  let msiTwoHourPct = 0;
  if (verticalRmsAccelMs2 > 0.015) {
    const muMsi = -0.819 + 2.32 * Math.pow(logFreqDiff, 2);
    const zScore = (Math.log10(verticalRmsAccelMs2 / GRAVITY) - muMsi) / 0.4;
    const durationFactor = Math.min(1.35, Math.sqrt(input.exposureDurationHours / 2.0));
    msiTwoHourPct = Number(
      Math.min(99.5, Math.max(0, standardNormalCdf(zScore) * 100 * durationFactor)).toFixed(1)
    );
  }

  const comfortBand: Seakeeping6DofOutput['comfortBand'] =
    msiTwoHourPct >= 25
      ? 'severe_seasickness'
      : msiTwoHourPct >= 10
        ? 'moderate_discomfort'
        : 'comfortable';

  // Konfor bozulduğunda pruva açısı veya hız ayarı önerisi
  let recommendedHeadingAdjustmentDeg = 0;
  let recommendedSpeedKnots = Math.max(6, input.shipSpeedKnots);

  if (comfortBand !== 'comfortable') {
    if (encounterAngleDeg > 65 && encounterAngleDeg < 115) {
      // Borda yalpa rezonansından çıkmak için 25° omuzluğa al
      recommendedHeadingAdjustmentDeg = 25;
    } else if (encounterAngleDeg <= 45) {
      // Pruva dövünmesini (slamming) ve karşılaşma frekansını düşürmek için 18° baş omuzluğa al + hız düşür
      recommendedHeadingAdjustmentDeg = 18;
      recommendedSpeedKnots = Number(Math.max(8, input.shipSpeedKnots * 0.78).toFixed(1));
    } else {
      recommendedSpeedKnots = Number(Math.max(8, input.shipSpeedKnots * 0.85).toFixed(1));
    }

    caelusEventBus.publish('safety:msi-discomfort', {
      msiTwoHourPct,
      recommendedHeadingAdjustmentDeg,
    });
  }

  const advisoryTr =
    comfortBand === 'severe_seasickness'
      ? pickLocaleText({
          tr: `Yüksek Deniz Tutması Riski (%${msiTwoHourPct} MSI): Düşey ivme ${verticalRmsAccelMs2} m/s² — Rotayı ${recommendedHeadingAdjustmentDeg}° omuzluğa alın ve hızı ${recommendedSpeedKnots} kn seviyesine düşürün.`,
          en: `High Seasickness Risk (${msiTwoHourPct}% MSI): Vertical accel ${verticalRmsAccelMs2} m/s² — Alter course ${recommendedHeadingAdjustmentDeg}° off the bow and reduce speed to ${recommendedSpeedKnots} kn.`,
        })
      : comfortBand === 'moderate_discomfort'
        ? pickLocaleText({
            tr: `Orta Düzey Yolcu Sarsıntısı (%${msiTwoHourPct} MSI): Yalpa ±${rollAmplitudeDeg}°, Baş-kıç ±${pitchAmplitudeDeg}° — Hız ${recommendedSpeedKnots} kn önerilir.`,
            en: `Moderate Passenger Discomfort (${msiTwoHourPct}% MSI): Roll ±${rollAmplitudeDeg}°, Pitch ±${pitchAmplitudeDeg}° — Recommended speed ${recommendedSpeedKnots} kn.`,
          })
        : pickLocaleText({
            tr: `Yolcu Konforu Yüksek (%${msiTwoHourPct} MSI): Düşey ivme ${verticalRmsAccelMs2} m/s² (ISO 2631 sınırları içinde).`,
            en: `High Passenger Comfort (${msiTwoHourPct}% MSI): Vertical accel ${verticalRmsAccelMs2} m/s² (within ISO 2631 limits).`,
          });

  return {
    encounterFrequencyHz,
    encounterAngleDeg,
    heaveAmplitudeMeters,
    pitchAmplitudeDeg,
    rollAmplitudeDeg,
    verticalRmsAccelMs2,
    msiTwoHourPct,
    comfortBand,
    recommendedHeadingAdjustmentDeg,
    recommendedSpeedKnots,
    advisoryTr,
  };
}

export interface SixDofInstantPose {
  heaveMeters: number;
  swayMeters: number;
  surgeMeters: number;
  rollRad: number;
  pitchRad: number;
  yawRad: number;
}

/**
 * Stüdyo 3B sahnesindeki .GLB gemi gövdesi için zamana bağlı canlı 6-DOF dalga salınımı üretir.
 */
export function sample6DofWavePose(
  output: Seakeeping6DofOutput,
  elapsedSeconds: number
): SixDofInstantPose {
  const omega = 2 * Math.PI * Math.max(0.08, output.encounterFrequencyHz);
  const phase = omega * elapsedSeconds;
  return {
    heaveMeters: output.heaveAmplitudeMeters * Math.sin(phase),
    swayMeters: output.heaveAmplitudeMeters * 0.28 * Math.cos(phase),
    surgeMeters: output.heaveAmplitudeMeters * 0.18 * Math.sin(phase + 0.6),
    rollRad: THREE.MathUtils.degToRad(output.rollAmplitudeDeg) * Math.sin(phase - 0.45),
    pitchRad: THREE.MathUtils.degToRad(output.pitchAmplitudeDeg) * Math.cos(phase),
    yawRad: THREE.MathUtils.degToRad(output.rollAmplitudeDeg * 0.12) * Math.sin(phase * 0.5),
  };
}

export function apply6DofWaveMotionToHull(
  hullNode: THREE.Object3D,
  output: Seakeeping6DofOutput,
  elapsedSeconds: number,
  baseHeelDeg = 0,
  baseTrimDeg = 0
): void {
  const pose = sample6DofWavePose(output, elapsedSeconds);
  hullNode.rotation.order = 'ZXY';
  hullNode.position.set(pose.surgeMeters, pose.heaveMeters, pose.swayMeters);
  hullNode.rotation.x = THREE.MathUtils.degToRad(baseHeelDeg) + pose.rollRad;
  hullNode.rotation.z = THREE.MathUtils.degToRad(baseTrimDeg) + pose.pitchRad;
  hullNode.rotation.y = pose.yawRad;
}
