import * as THREE from 'three';
import {
  BerthingForceInputSchema,
  type BerthingForceInput,
  type BerthingForceOutput,
} from '../contracts/physics';
import { pickLocaleText } from '../i18n/activeLocale';

const AIR_DENSITY_KG_M3 = 1.225;
const SEAWATER_DENSITY_KG_M3 = 1025;
const KN_PER_TON_FORCE = 9.80665;
// Tünel tipi baş/kıç itici özgül itki verimi (~0.115 kN / kW ≈ 11.7 kgf / kW)
const THRUSTER_KN_PER_KW = 0.115;

/**
 * Modül 12 — Römorkör Çekiş Gücü (Bollard Pull) & Baş/Kıç İtici (Bow Thruster)
 * 3B Yanaşma Fizik Simülatörü (OCIMF / PIANC standartları).
 */
export function evaluateBerthingForcesAndTugs(
  rawInput: BerthingForceInput
): BerthingForceOutput {
  const input = BerthingForceInputSchema.parse(rawInput);

  const lateralWindAreaM2 =
    input.lateralWindAreaM2 ?? input.loaMeters * input.freeboardMeters * 0.92;
  const underwaterLateralAreaM2 = input.loaMeters * input.draftMeters * 0.94;

  const windMs = input.windSpeedKnots * 0.514444;
  const currMs = input.currentSpeedKnots * 0.514444;

  const windSin = Math.abs(Math.sin((input.windRelativeBeamAngleDeg * Math.PI) / 180));
  const currSin = Math.abs(Math.sin((input.currentRelativeBeamAngleDeg * Math.PI) / 180));

  // OCIMF yanal rüzgâr ve sığ rıhtım blokajlı akıntı kuvveti (kN)
  const cdWindLateral = 1.12;
  const cdCurrentShallowBerth = 1.65; // Sığ rıhtım altı blokaj çarpanı dahil

  const windLateralForceKn = Number(
    ((0.5 * AIR_DENSITY_KG_M3 * cdWindLateral * lateralWindAreaM2 * windMs * windMs * windSin) /
      1000).toFixed(2)
  );

  const currentLateralForceKn = Number(
    ((0.5 *
      SEAWATER_DENSITY_KG_M3 *
      cdCurrentShallowBerth *
      underwaterLateralAreaM2 *
      currMs *
      currMs *
      currSin) /
      1000).toFixed(2)
  );

  // PIANC %25 sağanak (gust) ve manevra emniyet payı
  const totalEnvironmentalDemandKn = Number(
    ((windLateralForceKn + currentLateralForceKn) * 1.25).toFixed(2)
  );
  const totalEnvironmentalDemandTons = Number(
    (totalEnvironmentalDemandKn / KN_PER_TON_FORCE).toFixed(2)
  );

  const totalThrusterKw = input.bowThrusterPowerKw + (input.sternThrusterPowerKw ?? 0);
  // Yalnızca baş itici varsa kıç kontrolü için etkin yanal tutma kapasitesi %65 ile sınırlanır
  const dualThrusterEfficiency =
    (input.sternThrusterPowerKw ?? 0) > 50 ? 0.92 : 0.65;

  const thrusterAvailableKn = Number(
    (totalThrusterKw * THRUSTER_KN_PER_KW * dualThrusterEfficiency).toFixed(2)
  );
  const thrusterAvailableTons = Number((thrusterAvailableKn / KN_PER_TON_FORCE).toFixed(2));

  const selfBerthingSufficient =
    thrusterAvailableKn >= totalEnvironmentalDemandKn &&
    (input.loaMeters < 165 || (input.sternThrusterPowerKw ?? 0) > 100 || totalEnvironmentalDemandTons < 4);

  const rawDeficitTons = Math.max(0, totalEnvironmentalDemandTons - thrusterAvailableTons);
  const netDeficitTons = Number(rawDeficitTons.toFixed(2));

  let requiredTugCount = 0;
  let recommendedTugBollardPullTonsEach = 0;

  if (!selfBerthingSufficient) {
    // Römorkör halat açısı ve dinamik verim faktörü (0.80)
    const effectiveSingleTugTons = input.singleTugBollardPullTons * 0.8;
    const neededTugsByForce = Math.ceil(
      Math.max(totalEnvironmentalDemandTons * 0.5, netDeficitTons) /
        Math.max(5, effectiveSingleTugTons)
    );
    requiredTugCount = Math.max(input.loaMeters >= 150 ? 2 : 1, neededTugsByForce);
    recommendedTugBollardPullTonsEach = Number(
      Math.max(
        25,
        Math.ceil((Math.max(netDeficitTons, totalEnvironmentalDemandTons * 0.6) / (requiredTugCount * 0.8)) / 5) * 5
      ).toFixed(0)
    );
  }

  const advisoryTr = selfBerthingSufficient
    ? pickLocaleText({
        tr: `Kendi İticileri Yeterli: Çevresel yük ${totalEnvironmentalDemandTons} t, mevcut itici kapasitesi ${thrusterAvailableTons} t — Römorkörsüz emniyetli yanaşma yapılabilir.`,
        en: `Own Thrusters Sufficient: Environmental load ${totalEnvironmentalDemandTons} t, available thruster capacity ${thrusterAvailableTons} t — Safe unassisted berthing possible.`,
      })
    : pickLocaleText({
        tr: `Römorkör Zorunlu: Yanal rüzgâr/akıntı yükü ${totalEnvironmentalDemandTons} t (itici açığı ${netDeficitTons} t) — En az ${requiredTugCount} adet × ${recommendedTugBollardPullTonsEach} ton çekişli (bollard pull) römorkör gereklidir.`,
        en: `Tug Assistance Mandatory: Lateral wind/current load ${totalEnvironmentalDemandTons} t (thruster deficit ${netDeficitTons} t) — At least ${requiredTugCount} × ${recommendedTugBollardPullTonsEach} t bollard pull tugs required.`,
      });

  return {
    windLateralForceKn,
    currentLateralForceKn,
    totalEnvironmentalDemandKn,
    totalEnvironmentalDemandTons,
    thrusterAvailableKn,
    thrusterAvailableTons,
    selfBerthingSufficient,
    netDeficitTons,
    requiredTugCount,
    recommendedTugBollardPullTonsEach,
    advisoryTr,
  };
}

function createForceVectorArrow(
  origin: THREE.Vector3,
  direction: THREE.Vector3,
  lengthMeters: number,
  colorHex: string
): THREE.Group {
  const grp = new THREE.Group();
  const safeLen = Math.max(2.5, Math.min(45, lengthMeters));
  const dir = direction.clone().normalize();
  const tip = origin.clone().addScaledVector(dir, safeLen);

  const lineVerts = new Float32Array([origin.x, origin.y, origin.z, tip.x, tip.y, tip.z]);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(lineVerts, 3));
  grp.add(new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: colorHex })));

  const coneRadius = Math.max(0.45, safeLen * 0.06);
  const coneHeight = Math.max(1.2, safeLen * 0.16);
  const coneGeo = new THREE.ConeGeometry(coneRadius, coneHeight, 12);
  const coneMat = new THREE.MeshBasicMaterial({ color: colorHex });
  const cone = new THREE.Mesh(coneGeo, coneMat);
  cone.position.copy(tip);
  cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  grp.add(cone);

  return grp;
}

/**
 * Stüdyo 3B sahnesinde yan rüzgâr/akıntı kuvvetlerini, baş itici vektörünü ve
 * gerekli römorkör itme/çekme vektörlerini ölçekli 3B oklarla çizer.
 */
export function buildBerthingForceThreeGroup(
  input: BerthingForceInput,
  output: BerthingForceOutput
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'BerthingForceVectorsGroup';

  const halfBeam = input.beamMeters * 0.55;
  const bowX = input.loaMeters * 0.36;
  const sternX = -input.loaMeters * 0.34;
  const scaleMetersPerTon = Math.max(0.35, input.beamMeters / 18);

  // 1. Çevresel rüzgâr + akıntı yük vektörü (İskeleden sancağa +Z yönünde kırmızı ok)
  if (output.totalEnvironmentalDemandTons > 0.2) {
    group.add(
      createForceVectorArrow(
        new THREE.Vector3(0, input.freeboardMeters * 0.5, -halfBeam - 14),
        new THREE.Vector3(0, 0, 1),
        output.totalEnvironmentalDemandTons * scaleMetersPerTon + 4,
        '#B9331C'
      )
    );
  }

  // 2. Baş İtici karşı kuvvet vektörü (-Z yönünde safir mavi ok)
  if (output.thrusterAvailableTons > 0.1) {
    group.add(
      createForceVectorArrow(
        new THREE.Vector3(bowX, 0.5, -halfBeam),
        new THREE.Vector3(0, 0, -1),
        output.thrusterAvailableTons * scaleMetersPerTon + 3,
        '#0C539B'
      )
    );
  }

  // 3. Römorkör çekiş/itiş vektörleri (Baş ve kıç omuzlukta altın pirinç oklar)
  if (output.requiredTugCount >= 1) {
    group.add(
      createForceVectorArrow(
        new THREE.Vector3(bowX * 0.85, 0.8, halfBeam + 12),
        new THREE.Vector3(0, 0, -1),
        output.recommendedTugBollardPullTonsEach * scaleMetersPerTon * 0.55 + 4,
        '#E5CE9F'
      )
    );
  }
  if (output.requiredTugCount >= 2) {
    group.add(
      createForceVectorArrow(
        new THREE.Vector3(sternX, 0.8, halfBeam + 12),
        new THREE.Vector3(0, 0, -1),
        output.recommendedTugBollardPullTonsEach * scaleMetersPerTon * 0.55 + 4,
        '#E5CE9F'
      )
    );
  }

  return group;
}
