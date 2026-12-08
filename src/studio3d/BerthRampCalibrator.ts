import * as THREE from 'three';
import { pickLocaleText } from '../i18n/activeLocale';

export interface BerthRampCalibrationInput {
  loaMeters: number;
  beamMeters: number;
  rampLengthMeters: number;
  rampWidthMeters?: number;
  shipHingeHeightAboveWaterMeters: number; // Gemi kıç rampa menteşesinin su hattından yüksekliği
  quayHeightAboveChartDatumMeters: number; // Rıhtım babası/üst kotunun harita sıfırından yüksekliği
  tideHeightMeters: number;                // Anlık gelgit yüksekliği (harita sıfırına göre, m)
}

export interface BerthRampCalibrationResult {
  quayHeightAboveWaterMeters: number;
  verticalElevationDeltaMeters: number; // + ise rampa rıhtıma doğru yukarı çıkar, - ise aşağı iner
  rampSlopeAngleDeg: number;
  rampSlopeGradePct: number;
  horizontalReachMeters: number;
  operationalStatus: 'optimal' | 'caution' | 'unsafe';
  summaryTr: string;
}

/**
 * PIANC / Ro-Ro Rıhtım ve Gelgit Rampa Eğim Kalibrasyonu:
 * Gelgit değişimi ve rıhtım yüksekliğine göre kıç/baş Ro-Ro rampasının
 * gerçek derece açısını ve araç şasi geçiş uygunluğunu hesaplar.
 */
export function evaluateBerthRampSlope(
  input: BerthRampCalibrationInput
): BerthRampCalibrationResult {
  const rampLen = Math.max(3.5, input.rampLengthMeters);
  const quayAboveWaterMeters = Number(
    (input.quayHeightAboveChartDatumMeters - input.tideHeightMeters).toFixed(2)
  );
  const dz = Number((quayAboveWaterMeters - input.shipHingeHeightAboveWaterMeters).toFixed(2));

  const ratio = dz / rampLen;
  const unreachable = Math.abs(ratio) > 0.96;
  const clampedRatio = Math.max(-0.98, Math.min(0.98, ratio));
  const angleRad = Math.asin(clampedRatio);
  const rampSlopeAngleDeg = Number(((angleRad * 180) / Math.PI).toFixed(2));
  const rampSlopeGradePct = Number((Math.tan(angleRad) * 100).toFixed(1));
  const horizontalReachMeters = Number(
    Math.sqrt(Math.max(0, rampLen * rampLen - dz * dz)).toFixed(2)
  );

  const absDeg = Math.abs(rampSlopeAngleDeg);
  let operationalStatus: BerthRampCalibrationResult['operationalStatus'] = 'optimal';
  if (unreachable || absDeg > 10.0) {
    operationalStatus = 'unsafe';
  } else if (absDeg > 7.0) {
    operationalStatus = 'caution';
  }

  const directionLabel =
    Math.abs(dz) < 0.05
      ? pickLocaleText({ tr: 'yatay hizada', en: 'level' })
      : dz > 0
        ? pickLocaleText({
            tr: `rıhtıma doğru +${absDeg}° yukarı eğimli`,
            en: `+${absDeg}° upward toward quay`,
          })
        : pickLocaleText({
            tr: `rıhtıma doğru -${absDeg}° aşağı eğimli`,
            en: `-${absDeg}° downward toward quay`,
          });

  const summaryTr =
    operationalStatus === 'unsafe'
      ? pickLocaleText({
          tr: `EMNİYETSİZ RAMPA AÇISI (${rampSlopeAngleDeg}° / %${Math.abs(rampSlopeGradePct)}): Araç şasi sürtme riski! Balast veya linkspan kot ayarı zorunludur.`,
          en: `UNSAFE RAMP ANGLE (${rampSlopeAngleDeg}° / ${Math.abs(rampSlopeGradePct)}%): Vehicle underbody grounding risk! Ballast or linkspan height adjustment is required.`,
        })
      : operationalStatus === 'caution'
        ? pickLocaleText({
            tr: `Dik Rampa Eğimi (${directionLabel}): Alçak şasili araç geçişinde hız sınırı ve takoz desteği uygulayın.`,
            en: `Steep Ramp Slope (${directionLabel}): Apply speed limit and chock support for low-clearance vehicles.`,
          })
        : pickLocaleText({
            tr: `Ro-Ro Rampa Tam Uyumlu (${directionLabel}, yatay erişim ${horizontalReachMeters} m).`,
            en: `Ro-Ro Ramp Fully Compliant (${directionLabel}, horizontal reach ${horizontalReachMeters} m).`,
          });

  return {
    quayHeightAboveWaterMeters: quayAboveWaterMeters,
    verticalElevationDeltaMeters: dz,
    rampSlopeAngleDeg,
    rampSlopeGradePct,
    horizontalReachMeters,
    operationalStatus,
    summaryTr,
  };
}

/**
 * Stüdyo 3B sahnesinde geminin kıç aynasından (-0.5 × LOA) rıhtım kesitine uzanan
 * gerçek metre ölçekli 3B Ro-Ro rampasını ve rıhtım platformunu çizer (2 draw call).
 */
export function buildBerthRampThreeGroup(
  input: BerthRampCalibrationInput,
  result: BerthRampCalibrationResult
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'BerthRampCalibrationGroup';

  const xStern = -Math.max(20, input.loaMeters) * 0.5;
  const yHinge = input.shipHingeHeightAboveWaterMeters;
  const xQuayTip = xStern - result.horizontalReachMeters;
  const yQuay = result.quayHeightAboveWaterMeters;
  const halfW = Math.max(1.8, (input.rampWidthMeters ?? input.beamMeters * 0.42) * 0.5);
  const quayDepthX = 8.0;

  // Rampa yüzeyi + Rıhtım üst tablası + Rıhtım alın duvarı (tek birleşik BufferGeometry)
  const verts = new Float32Array([
    // Kıç rampa tablası
    xStern, yHinge, -halfW,
    xQuayTip, yQuay, -halfW,
    xQuayTip, yQuay, halfW,
    xStern, yHinge, -halfW,
    xQuayTip, yQuay, halfW,
    xStern, yHinge, halfW,

    // Rıhtım üst platformu
    xQuayTip, yQuay, -halfW * 1.6,
    xQuayTip - quayDepthX, yQuay, -halfW * 1.6,
    xQuayTip - quayDepthX, yQuay, halfW * 1.6,
    xQuayTip, yQuay, -halfW * 1.6,
    xQuayTip - quayDepthX, yQuay, halfW * 1.6,
    xQuayTip, yQuay, halfW * 1.6,

    // Rıhtım deniz cephesi su hattına inen alın yüzeyi
    xQuayTip, yQuay, -halfW * 1.6,
    xQuayTip, 0, -halfW * 1.6,
    xQuayTip, 0, halfW * 1.6,
    xQuayTip, yQuay, -halfW * 1.6,
    xQuayTip, 0, halfW * 1.6,
    xQuayTip, yQuay, halfW * 1.6,
  ]);

  const surfaceGeo = new THREE.BufferGeometry();
  surfaceGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  surfaceGeo.computeVertexNormals();

  const colorHex =
    result.operationalStatus === 'unsafe'
      ? '#B9331C'
      : result.operationalStatus === 'caution'
        ? '#B4996F'
        : '#0C539B';

  const surfaceMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.55,
    metalness: 0.25,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
  });
  group.add(new THREE.Mesh(surfaceGeo, surfaceMat));

  // Ölçekli kenar konturları
  const edgeVerts = new Float32Array([
    xStern, yHinge, -halfW, xQuayTip, yQuay, -halfW,
    xStern, yHinge, halfW, xQuayTip, yQuay, halfW,
    xQuayTip, yQuay, -halfW * 1.6, xQuayTip, yQuay, halfW * 1.6,
    xQuayTip, yQuay, -halfW * 1.6, xQuayTip - quayDepthX, yQuay, -halfW * 1.6,
    xQuayTip, yQuay, halfW * 1.6, xQuayTip - quayDepthX, yQuay, halfW * 1.6,
  ]);
  const edgeGeo = new THREE.BufferGeometry();
  edgeGeo.setAttribute('position', new THREE.BufferAttribute(edgeVerts, 3));
  const edgeMat = new THREE.LineBasicMaterial({ color: '#E5CE9F' });
  group.add(new THREE.LineSegments(edgeGeo, edgeMat));

  return group;
}
