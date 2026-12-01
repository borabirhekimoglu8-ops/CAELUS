import * as THREE from 'three';
import {
  CrossSectionPlaneSpecSchema,
  type CrossSectionPlaneSpec,
} from '../contracts/physics';

export interface CrossSectionTelemetry {
  enabled: boolean;
  axis: CrossSectionPlaneSpec['axis'];
  cutCoordinateMeters: number;
  distanceFromWaterlineMeters: number;
  clippingPlane: THREE.Plane | null;
  sectionFrameGroup: THREE.Group | null;
}

/**
 * Modül 16 — Otomatik 3B X-Ray & Kesit Düzlemi Kaydırıcısı (`THREE.Plane` Clipping):
 * Tek bir kaydırıcı ile .GLB gemisini boyuna, enine veya su hattına paralel keser;
 * güverte yerleşimini, su hattı mesafesini ve rıhtım kotunu milimetrik inceler.
 */
export function computeVesselCrossSection(
  rawSpec: CrossSectionPlaneSpec,
  dimensions: { loaMeters: number; beamMeters: number; airDraftMeters: number; draftMeters: number }
): CrossSectionTelemetry {
  const spec = CrossSectionPlaneSpecSchema.parse(rawSpec);
  if (!spec.enabled) {
    return {
      enabled: false,
      axis: spec.axis,
      cutCoordinateMeters: 0,
      distanceFromWaterlineMeters: 0,
      clippingPlane: null,
      sectionFrameGroup: null,
    };
  }

  let normal: THREE.Vector3;
  let cutCoord = 0;
  let frameVerts: Float32Array;

  const halfL = dimensions.loaMeters * 0.52;
  const halfB = dimensions.beamMeters * 0.65;
  const minY = -dimensions.draftMeters * 1.15;
  const maxY = dimensions.airDraftMeters * 0.95;

  if (spec.axis === 'longitudinal') {
    // Enine kesit düzlemi X ekseni boyunca kayar (baş-kıç istasyon kesiti)
    cutCoord = Number((spec.normalizedOffset * halfL).toFixed(3));
    normal = new THREE.Vector3(-1, 0, 0);
    frameVerts = new Float32Array([
      cutCoord, minY, -halfB,
      cutCoord, maxY, -halfB,
      cutCoord, maxY, halfB,
      cutCoord, minY, halfB,
      cutCoord, minY, -halfB,
    ]);
  } else if (spec.axis === 'transverse') {
    // Boyuna merkez hattı kesiti Z ekseni boyunca kayar (iskele-sancak kesiti)
    cutCoord = Number((spec.normalizedOffset * halfB).toFixed(3));
    normal = new THREE.Vector3(0, 0, -1);
    frameVerts = new Float32Array([
      -halfL, minY, cutCoord,
      halfL, minY, cutCoord,
      halfL, maxY, cutCoord,
      -halfL, maxY, cutCoord,
      -halfL, minY, cutCoord,
    ]);
  } else {
    // Su hattı güverte kesiti Y ekseni boyunca kayar
    const spanY = maxY - minY;
    cutCoord = Number((minY + ((spec.normalizedOffset + 1) * 0.5) * spanY).toFixed(3));
    normal = new THREE.Vector3(0, -1, 0);
    frameVerts = new Float32Array([
      -halfL, cutCoord, -halfB,
      halfL, cutCoord, -halfB,
      halfL, cutCoord, halfB,
      -halfL, cutCoord, halfB,
      -halfL, cutCoord, -halfB,
    ]);
  }

  // THREE.Plane denklemi: normal.dot(p) + constant >= 0 korunan taraf
  const plane = new THREE.Plane(normal, cutCoord);

  const frameGroup = new THREE.Group();
  frameGroup.name = 'VesselCrossSectionFrame';
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(frameVerts, 3));
  const mat = new THREE.LineBasicMaterial({ color: '#E5CE9F' });
  frameGroup.add(new THREE.Line(geo, mat));

  const distanceFromWaterlineMeters =
    spec.axis === 'waterline' ? cutCoord : 0;

  return {
    enabled: true,
    axis: spec.axis,
    cutCoordinateMeters: cutCoord,
    distanceFromWaterlineMeters,
    clippingPlane: plane,
    sectionFrameGroup: frameGroup,
  };
}

/**
 * Yüklenmiş .GLB sahnesindeki tüm materyallere kesit düzlemini ve isteğe bağlı X-Ray yarı-saydamlığını uygular.
 */
export function applyCrossSectionPlaneToHull(
  hullRoot: THREE.Object3D,
  renderer: THREE.WebGLRenderer | null,
  telemetry: CrossSectionTelemetry,
  xrayWireframeOverlay = false
): void {
  if (renderer) {
    renderer.localClippingEnabled = telemetry.enabled;
  }

  hullRoot.traverse((obj: any) => {
    if (!obj?.isMesh || !obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      m.clippingPlanes = telemetry.clippingPlane ? [telemetry.clippingPlane] : [];
      m.clipShadows = telemetry.enabled;
      m.side = telemetry.enabled ? THREE.DoubleSide : THREE.FrontSide;
      if (xrayWireframeOverlay) {
        m.transparent = true;
        m.opacity = 0.78;
      }
      m.needsUpdate = true;
    }
  });
}
