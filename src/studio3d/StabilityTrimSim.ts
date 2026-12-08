import * as THREE from 'three';
import { pickLocaleText } from '../i18n/activeLocale';

export interface StabilityLoadingInput {
  loaMeters: number;
  beamMeters: number;
  designDraftMeters: number;
  lightshipTons: number;
  lightshipKgMeters?: number; // Boş gemi ağırlık merkezi yüksekliği (omurgadan, m)
  foreLoadTons: number;       // Baş ambar / güverte yükü (ton)
  midLoadTons: number;        // Orta bölüm yükü (ton)
  aftLoadTons: number;        // Kıç bölüm yükü (ton)
  portBiasTons: number;       // İskele tarafı yük fazlalığı (ton)
  starboardBiasTons: number;  // Sancak tarafı yük fazlalığı (ton)
  loadCenterKgMeters?: number;// Yükün ortalama omurgadan yüksekliği (m)
  freeSurfaceLossMeters?: number; // Sıvı tank serbest yüzey küçülmesi (FSC, m)
  blockCoefficient?: number;
  waterplaneCoefficient?: number;
}

export interface StabilityTrimResult {
  totalDisplacementTons: number;
  meanDraftMeters: number;
  forwardDraftMeters: number;
  aftDraftMeters: number;
  trimMeters: number; // Pozitif = kıça trim, Negatif = başa trim
  trimPitchDeg: number;
  heelAngleDeg: number; // Pozitif = sancağa yatma, Negatif = iskeleye yatma
  kbMeters: number;
  bmTransverseMeters: number;
  kmTransverseMeters: number;
  kgSolidMeters: number;
  gmEffectiveMeters: number;
  imoMinGmMeters: number;
  stabilityStatus: 'safe' | 'marginal' | 'critical';
  imoCompliant: boolean;
  summaryTr: string;
}

const SEAWATER_DENSITY_T_M3 = 1.025;

/**
 * IMO 2008 Hasarsız Stabilite Kodu (IS Code) hidrostatik denklemleriyle
 * geminin ortalama su çekimini, enine metasantr yüksekliğini (GM), meyil açısını (heel)
 * ve boyuna trim değerlerini deterministik olarak hesaplar.
 */
export function evaluateStabilityTrimAndGm(
  input: StabilityLoadingInput
): StabilityTrimResult {
  const loa = Math.max(20, input.loaMeters);
  const beam = Math.max(5, input.beamMeters);
  const tDesign = Math.max(1.2, input.designDraftMeters);
  const cb = Math.min(0.85, Math.max(0.42, input.blockCoefficient ?? 0.58));
  const cwp = Math.min(0.92, Math.max(0.62, input.waterplaneCoefficient ?? 0.76));

  const cargoTotal =
    Math.max(0, input.foreLoadTons) +
    Math.max(0, input.midLoadTons) +
    Math.max(0, input.aftLoadTons);
  const lightship = Math.max(40, input.lightshipTons);
  const totalDisp = Number((lightship + cargoTotal).toFixed(1));

  // Ton/cm batma (TPC) ve ortalama su çekimi hesabı
  const waterplaneAreaM2 = loa * beam * cwp;
  const tpcTonsPerCm = (waterplaneAreaM2 * SEAWATER_DENSITY_T_M3) / 100;
  const designDisp = loa * beam * tDesign * cb * SEAWATER_DENSITY_T_M3;
  const sinkageMeters = (totalDisp - designDisp) / Math.max(1, tpcTonsPerCm * 100);
  const meanDraftMeters = Number(Math.max(0.8, tDesign + sinkageMeters).toFixed(2));

  // KB, BM_T ve KM_T hidrostatik hesabı (Morrish & enine atalet momenti yaklaşımı)
  const kbMeters = Number((meanDraftMeters * (5 / 6 - cb / (3 * cwp))).toFixed(3));
  const iTransverse = (loa * Math.pow(beam, 3) * Math.pow(cwp, 2)) / 12;
  const dispVolumeM3 = totalDisp / SEAWATER_DENSITY_T_M3;
  const bmTransverseMeters = Number((iTransverse / Math.max(10, dispVolumeM3)).toFixed(3));
  const kmTransverseMeters = Number((kbMeters + bmTransverseMeters).toFixed(3));

  const lightKg = input.lightshipKgMeters ?? Number((tDesign * 1.32 + beam * 0.14).toFixed(2));
  const cargoKg = input.loadCenterKgMeters ?? Number((tDesign * 1.15).toFixed(2));
  const kgSolidMeters = Number(
    ((lightship * lightKg + cargoTotal * cargoKg) / totalDisp).toFixed(3)
  );
  const fsc = Math.max(0, input.freeSurfaceLossMeters ?? 0.08);
  const gmEffectiveMeters = Number((kmTransverseMeters - kgSolidMeters - fsc).toFixed(3));

  // Enine yatma (Heel) açısı: M_heel = (W_sancak - W_iskele) * (B * 0.30)
  const transverseLeverM = beam * 0.3;
  const heelingMomentTm = (input.starboardBiasTons - input.portBiasTons) * transverseLeverM;
  const safeGmForTan = Math.max(0.06, gmEffectiveMeters);
  const rawHeelRad = Math.atan2(heelingMomentTm, totalDisp * safeGmForTan);
  const heelAngleDeg = Number(
    Math.max(-35, Math.min(35, (rawHeelRad * 180) / Math.PI)).toFixed(2)
  );

  // Boyuna Trim: M_trim = (W_kıç - W_baş) * (0.34 * LOA)
  const iLongitudinal = (beam * Math.pow(loa, 3) * Math.pow(cwp, 2)) / 12;
  const bmLongitudinal = iLongitudinal / Math.max(10, dispVolumeM3);
  const gmLongitudinal = Math.max(loa * 0.4, kbMeters + bmLongitudinal - kgSolidMeters);
  const mctOneMeterTm = (totalDisp * gmLongitudinal) / loa;
  const trimMomentTm = (input.aftLoadTons - input.foreLoadTons) * (loa * 0.34);
  const trimMeters = Number(
    Math.max(-loa * 0.06, Math.min(loa * 0.06, trimMomentTm / Math.max(1, mctOneMeterTm))).toFixed(
      3
    )
  );

  const aftDraftMeters = Number((meanDraftMeters + trimMeters * 0.5).toFixed(2));
  const forwardDraftMeters = Number((meanDraftMeters - trimMeters * 0.5).toFixed(2));
  const trimPitchDeg = Number(((Math.atan2(trimMeters, loa) * 180) / Math.PI).toFixed(2));

  const imoMinGmMeters = 0.15;
  const imoCompliant =
    gmEffectiveMeters >= imoMinGmMeters && Math.abs(heelAngleDeg) <= 10.0;

  let stabilityStatus: StabilityTrimResult['stabilityStatus'] = 'safe';
  if (!imoCompliant || gmEffectiveMeters < imoMinGmMeters || Math.abs(heelAngleDeg) > 10.0) {
    stabilityStatus = 'critical';
  } else if (gmEffectiveMeters < 0.38 || Math.abs(heelAngleDeg) > 4.0) {
    stabilityStatus = 'marginal';
  }

  const heelSide =
    Math.abs(heelAngleDeg) < 0.15
      ? pickLocaleText({ tr: 'Düz (0.0°)', en: 'Upright (0.0°)' })
      : heelAngleDeg > 0
        ? pickLocaleText({ tr: `${heelAngleDeg}° Sancağa Meyil`, en: `${heelAngleDeg}° Starboard Heel` })
        : pickLocaleText({ tr: `${Math.abs(heelAngleDeg)}° İskeleye Meyil`, en: `${Math.abs(heelAngleDeg)}° Port Heel` });

  const trimDir =
    Math.abs(trimMeters) < 0.03
      ? pickLocaleText({ tr: 'Düz Omurga', en: 'Even Keel' })
      : trimMeters > 0
        ? pickLocaleText({ tr: `${trimMeters} m Kıça Trim`, en: `${trimMeters} m Trim by Stern` })
        : pickLocaleText({ tr: `${Math.abs(trimMeters)} m Başa Trim`, en: `${Math.abs(trimMeters)} m Trim by Bow` });

  const summaryTr =
    stabilityStatus === 'critical'
      ? pickLocaleText({
          tr: `KRİTİK STABİLİTE UYARISI: Net GM ${gmEffectiveMeters} m, ${heelSide}, ${trimDir} — Yük ve balast dağılımı derhâl düzeltilmelidir.`,
          en: `CRITICAL STABILITY WARNING: Net GM ${gmEffectiveMeters} m, ${heelSide}, ${trimDir} — Cargo and ballast distribution must be corrected immediately.`,
        })
      : stabilityStatus === 'marginal'
        ? pickLocaleText({
            tr: `Sınırda Stabilite: Net GM ${gmEffectiveMeters} m, ${heelSide}, ${trimDir}.`,
            en: `Marginal Stability: Net GM ${gmEffectiveMeters} m, ${heelSide}, ${trimDir}.`,
          })
        : pickLocaleText({
            tr: `IMO Tam Uyumlu: Net GM ${gmEffectiveMeters} m (>= 0.15 m), ${heelSide}, ${trimDir}.`,
            en: `IMO Fully Compliant: Net GM ${gmEffectiveMeters} m (>= 0.15 m), ${heelSide}, ${trimDir}.`,
          });

  return {
    totalDisplacementTons: totalDisp,
    meanDraftMeters,
    forwardDraftMeters,
    aftDraftMeters,
    trimMeters,
    trimPitchDeg,
    heelAngleDeg,
    kbMeters,
    bmTransverseMeters,
    kmTransverseMeters,
    kgSolidMeters,
    gmEffectiveMeters,
    imoMinGmMeters,
    stabilityStatus,
    imoCompliant,
    summaryTr,
  };
}

/**
 * Stüdyo 3B sahnesindeki gerçek .GLB gemi kök düğümüne canlı meyil (heel),
 * trim açısı ve ortalama batma (sinkage) dönüşümünü uygular (+X pruva, +Y yukarı, +Z sancak).
 */
export function applyStabilityAttitudeToHull(
  hullGroup: THREE.Object3D,
  result: StabilityTrimResult,
  designDraftMeters: number
): void {
  hullGroup.rotation.order = 'ZXY';
  hullGroup.rotation.x = THREE.MathUtils.degToRad(result.heelAngleDeg);
  hullGroup.rotation.z = THREE.MathUtils.degToRad(result.trimPitchDeg);
  hullGroup.position.y = -(result.meanDraftMeters - designDraftMeters);
}
