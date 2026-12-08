import * as THREE from 'three';
import { pickLocaleText } from '../i18n/activeLocale';

export interface BridgeVisibilityInput {
  loaMeters: number;
  beamMeters: number;
  bridgeOffsetFromMidshipMeters?: number; // +X pruvaya doğru, -X kıça doğru
  bridgeEyeHeightAboveWaterMeters: number;
  bowStemHeightAboveWaterMeters: number;
  foredeckObstructionExtraMeters?: number; // Güverte üstü yük / kreyn yüksekliği
  trimPitchDeg?: number; // Pozitif = kıça trim (pruvayı yukarı kaldırır ve kör noktayı uzatır)
  horizontalClearSectorDeg?: number; // SOLAS V/22 asgari 225° ileri görüş sektörü
}

export interface BridgeVisibilityResult {
  solasMaxAllowedBlindMeters: number;
  blindZoneAheadOfBowMeters: number;
  totalSightRayFromBridgeMeters: number;
  horizontalFieldOfViewDeg: number;
  solasCompliant: boolean;
  status: 'compliant' | 'warning' | 'violation';
  summaryTr: string;
}

/**
 * SOLAS Bölüm V, Kural 22 (Köprüüstü Görüş Hattı):
 * Dümen/komuta mevkiinden deniz yüzeyinin görüşü, her türlü su çekimi ve trim koşulunda
 * pruvanın ilerisinde en fazla min(2 × LOA, 500 m) kadar engellenebilir.
 */
export function evaluateSolasBridgeVisibility(
  input: BridgeVisibilityInput
): BridgeVisibilityResult {
  const loa = Math.max(20, input.loaMeters);
  const solasMaxAllowedBlindMeters = Number(Math.min(2 * loa, 500).toFixed(1));

  const xBow = loa * 0.5;
  const xBridge = input.bridgeOffsetFromMidshipMeters ?? loa * 0.16;
  const longitudinalSpan = Math.max(4, xBow - xBridge);

  const trimRad = ((input.trimPitchDeg ?? 0) * Math.PI) / 180;
  // Kıça trim (+trimPitchDeg) pruvayı kaldırır, köprüüstünü nispeten alçaltır
  const effectiveBridgeY =
    input.bridgeEyeHeightAboveWaterMeters + xBridge * Math.sin(trimRad);
  const effectiveBowCrestY =
    input.bowStemHeightAboveWaterMeters +
    (input.foredeckObstructionExtraMeters ?? 0) +
    xBow * Math.sin(trimRad);

  const horizontalFieldOfViewDeg = Math.min(
    360,
    Math.max(120, input.horizontalClearSectorDeg ?? 232)
  );

  let blindZoneAheadOfBowMeters: number;
  if (effectiveBridgeY <= effectiveBowCrestY + 0.15) {
    blindZoneAheadOfBowMeters = 9999;
  } else {
    const slopeDrop = (effectiveBridgeY - effectiveBowCrestY) / longitudinalSpan;
    blindZoneAheadOfBowMeters = Number((effectiveBowCrestY / slopeDrop).toFixed(1));
  }

  const totalSightRayFromBridgeMeters = Number(
    (longitudinalSpan + Math.min(2500, blindZoneAheadOfBowMeters)).toFixed(1)
  );

  const solasCompliant =
    blindZoneAheadOfBowMeters <= solasMaxAllowedBlindMeters &&
    horizontalFieldOfViewDeg >= 225;

  const status: BridgeVisibilityResult['status'] = !solasCompliant
    ? 'violation'
    : blindZoneAheadOfBowMeters > solasMaxAllowedBlindMeters * 0.82
      ? 'warning'
      : 'compliant';

  const summaryTr = !solasCompliant
    ? pickLocaleText({
        tr: `SOLAS V/22 İHLALİ: Pruva önü kör nokta ${blindZoneAheadOfBowMeters} m (yasal üst sınır ${solasMaxAllowedBlindMeters} m). Baş balast alarak trim düzeltin.`,
        en: `SOLAS V/22 VIOLATION: Blind zone ahead of bow ${blindZoneAheadOfBowMeters} m (statutory limit ${solasMaxAllowedBlindMeters} m). Adjust trim with fore ballast.`,
      })
    : status === 'warning'
      ? pickLocaleText({
          tr: `SOLAS V/22 Sınırına Yakın: Pruva kör noktası ${blindZoneAheadOfBowMeters} m / azami ${solasMaxAllowedBlindMeters} m.`,
          en: `Approaching SOLAS V/22 Limit: Bow blind zone ${blindZoneAheadOfBowMeters} m / max ${solasMaxAllowedBlindMeters} m.`,
        })
      : pickLocaleText({
          tr: `SOLAS V/22 Tam Uyumlu: Pruva kör noktası ${blindZoneAheadOfBowMeters} m (üst sınır ${solasMaxAllowedBlindMeters} m, yatay açı ${horizontalFieldOfViewDeg}°).`,
          en: `SOLAS V/22 Fully Compliant: Bow blind zone ${blindZoneAheadOfBowMeters} m (limit ${solasMaxAllowedBlindMeters} m, horizontal arc ${horizontalFieldOfViewDeg}°).`,
        });

  return {
    solasMaxAllowedBlindMeters,
    blindZoneAheadOfBowMeters,
    totalSightRayFromBridgeMeters,
    horizontalFieldOfViewDeg,
    solasCompliant,
    status,
    summaryTr,
  };
}

/**
 * Seçilen .GLB gemisinin köprüüstünden pruva görüş konisini ve deniz yüzeyindeki
 * kör nokta gölgesini yarı şeffaf mimari yüzeylerle çizer (yalnızca 3 draw call).
 */
export function buildBridgeVisibilityThreeGroup(
  input: BridgeVisibilityInput,
  result: BridgeVisibilityResult
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'SolasBridgeVisibilityGroup';

  const loa = Math.max(20, input.loaMeters);
  const xBow = loa * 0.5;
  const xBridge = input.bridgeOffsetFromMidshipMeters ?? loa * 0.16;
  const yBridge = input.bridgeEyeHeightAboveWaterMeters;
  const blindDist = Math.min(loa * 3.5, Math.max(6, result.blindZoneAheadOfBowMeters));
  const visibleReach = Math.max(blindDist + loa * 0.9, loa * 2.2);

  // 1. Pruva Önü Kör Nokta Deniz Yüzeyi Sektörü (±10° SOLAS pruva konisi, y = 0.04m)
  const blindHalfAngle = THREE.MathUtils.degToRad(10);
  const blindEndX = xBow + blindDist;
  const blindHalfZ = (xBow - xBridge + blindDist) * Math.tan(blindHalfAngle);
  const bowHalfZ = Math.max(input.beamMeters * 0.35, (xBow - xBridge) * Math.tan(blindHalfAngle));

  const blindVerts = new Float32Array([
    xBow, 0.04, -bowHalfZ,
    blindEndX, 0.04, -blindHalfZ,
    blindEndX, 0.04, blindHalfZ,
    xBow, 0.04, -bowHalfZ,
    blindEndX, 0.04, blindHalfZ,
    xBow, 0.04, bowHalfZ,
  ]);
  const blindGeo = new THREE.BufferGeometry();
  blindGeo.setAttribute('position', new THREE.BufferAttribute(blindVerts, 3));
  blindGeo.computeVertexNormals();

  const blindMat = new THREE.MeshBasicMaterial({
    color: result.solasCompliant ? '#B4996F' : '#B9331C',
    transparent: true,
    opacity: result.solasCompliant ? 0.32 : 0.48,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  group.add(new THREE.Mesh(blindGeo, blindMat));

  // 2. Köprüüstünden Deniz Yüzeyine Açılan İleri Görüş Yelpazesi
  const fanSegments = 18;
  const halfFovRad = THREE.MathUtils.degToRad(Math.min(112.5, result.horizontalFieldOfViewDeg * 0.5));
  const fanPositions: number[] = [];

  for (let i = 0; i < fanSegments; i++) {
    const a0 = -halfFovRad + (i / fanSegments) * (2 * halfFovRad);
    const a1 = -halfFovRad + ((i + 1) / fanSegments) * (2 * halfFovRad);
    const r0x = xBridge + Math.cos(a0) * visibleReach;
    const r0z = Math.sin(a0) * visibleReach;
    const r1x = xBridge + Math.cos(a1) * visibleReach;
    const r1z = Math.sin(a1) * visibleReach;

    fanPositions.push(xBridge, yBridge, 0, r0x, 0.06, r0z, r1x, 0.06, r1z);
  }

  const fanGeo = new THREE.BufferGeometry();
  fanGeo.setAttribute('position', new THREE.Float32BufferAttribute(fanPositions, 3));
  const fanMat = new THREE.MeshBasicMaterial({
    color: '#0C539B',
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  group.add(new THREE.Mesh(fanGeo, fanMat));

  // 3. Mimari Görüş Işını Sınır Çizgileri
  const rayVerts = new Float32Array([
    xBridge, yBridge, 0, blindEndX, 0.05, -blindHalfZ,
    xBridge, yBridge, 0, blindEndX, 0.05, blindHalfZ,
    blindEndX, 0.05, -blindHalfZ, blindEndX, 0.05, blindHalfZ,
  ]);
  const rayGeo = new THREE.BufferGeometry();
  rayGeo.setAttribute('position', new THREE.BufferAttribute(rayVerts, 3));
  const rayMat = new THREE.LineBasicMaterial({
    color: result.solasCompliant ? '#E5CE9F' : '#FF7A66',
  });
  group.add(new THREE.LineSegments(rayGeo, rayMat));

  return group;
}
