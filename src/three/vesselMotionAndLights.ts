/**
 * CAELUS NEON — Vessel Sea-State Motion, COLREGs Nav Lights, 4D Physical Solar Angle,
 * Soft Cascaded Shadows, Silhouette Outline Selection & Cinematic / CAD Camera Modes:
 *   - Item 34: Wind/Wave-Driven Subtle Motion (roll/pitch/heave)
 *   - Item 37: COLREGs-Compliant Navigation Lights (4D UTC Night — Port Red #B91C1C, Stbd Green #047857, Masthead White #FFFFFF, zero bloom)
 *   - Item 44: 4D Physical Solar Angle (UTC-driven NOAA declination/azimuth)
 *   - Item 45: Soft Cascaded Shadows (PCFSoftShadowMap)
 *   - Item 46: Damped Cinematic Camera Transitions
 *   - Item 47: Blueprint / Orthographic CAD Mode
 *   - Item 48: Clean Atmospheric Horizon Fog
 *   - Item 49: Orbit-Lock Vessel Camera
 *   - Item 53: Clean Silhouette Outline Selection (crisp #0369A1 operational outline, zero neon glow)
 */
import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Item 44: 4D Physical Solar Angle (UTC Epoch + Lat/Lon -> Azimuth & Elevation)
// ---------------------------------------------------------------------------
export interface SolarAngleState {
  readonly utcEpochMs: number;
  readonly elevationDeg: number;
  readonly azimuthDeg: number;
  readonly sunDirection: THREE.Vector3;
  readonly nightFactor: number;     // 0 = full day, 1 = astronomical/nautical night
  readonly twilightFactor: number;  // 0..1 near civil twilight (-6°..+6°)
  readonly isColregsNight: boolean; // COLREGs Rule 20: sunset to sunrise (elevation < 0°)
}

export function computePhysicalSolarAngle(
  utcEpochMs: number,
  latDeg: number,
  lonDeg: number
): SolarAngleState {
  const date = new Date(utcEpochMs);
  const startOfYear = Date.UTC(date.getUTCFullYear(), 0, 1);
  const dayOfYear = Math.floor((utcEpochMs - startOfYear) / 86_400_000) + 1;
  const utcHours =
    date.getUTCHours() +
    date.getUTCMinutes() / 60 +
    date.getUTCSeconds() / 3600;

  // Fractional year gamma (radians)
  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (utcHours - 12) / 24);

  // Equation of time (minutes) & solar declination (radians)
  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const trueSolarTimeMin = ((utcHours * 60 + eqTime + 4 * lonDeg) % 1440 + 1440) % 1440;
  const hourAngleDeg = trueSolarTimeMin / 4 - 180;
  const haRad = (hourAngleDeg * Math.PI) / 180;
  const latRad = (latDeg * Math.PI) / 180;

  const sinEl = Math.max(
    -1,
    Math.min(1, Math.sin(latRad) * Math.sin(decl) + Math.cos(latRad) * Math.cos(decl) * Math.cos(haRad))
  );
  const elRad = Math.asin(sinEl);
  const elevationDeg = (elRad * 180) / Math.PI;

  const cosAz = Math.max(
    -1,
    Math.min(
      1,
      (Math.sin(decl) - Math.sin(latRad) * sinEl) / Math.max(1e-5, Math.cos(latRad) * Math.cos(elRad))
    )
  );
  let azimuthDeg = (Math.acos(cosAz) * 180) / Math.PI;
  if (hourAngleDeg > 0) azimuthDeg = 360 - azimuthDeg;

  const azRad = (azimuthDeg * Math.PI) / 180;
  const sunY = Math.sin(elRad);
  const horiz = Math.cos(elRad);
  const sunDirection = new THREE.Vector3(
    Math.sin(azRad) * horiz,
    Math.max(-0.4, sunY),
    -Math.cos(azRad) * horiz
  ).normalize();

  const nightFactor = Math.max(0, Math.min(1, (-elevationDeg + 2) / 14));
  const twilightFactor = Math.max(0, 1 - Math.abs(elevationDeg) / 10);

  return {
    utcEpochMs,
    elevationDeg: Number(elevationDeg.toFixed(2)),
    azimuthDeg: Number(azimuthDeg.toFixed(2)),
    sunDirection,
    nightFactor: Number(nightFactor.toFixed(3)),
    twilightFactor: Number(twilightFactor.toFixed(3)),
    isColregsNight: elevationDeg < 0,
  };
}

// ---------------------------------------------------------------------------
// Item 34: Wind/Wave-Driven Subtle Motion (Roll / Pitch / Heave)
// ---------------------------------------------------------------------------
export interface SeaStateMotionResult {
  readonly rollRad: number;
  readonly pitchRad: number;
  readonly heaveMeters: number;
}

export function computeSeaStateAttitude(params: {
  timeSec: number;
  windSpeedKnots: number;
  waveDirectionDeg: number;
  vesselHeadingDeg: number;
  loaMeters: number;
  beamMeters: number;
}): SeaStateMotionResult {
  const { timeSec, windSpeedKnots, waveDirectionDeg, vesselHeadingDeg, loaMeters, beamMeters } = params;
  const seaIntensity = Math.min(1.0, Math.max(0.05, windSpeedKnots / 34));
  const relAngleRad = ((waveDirectionDeg - vesselHeadingDeg) * Math.PI) / 180;

  // Beam seas drive roll; head/following seas drive pitch. Scaled inversely with vessel inertia.
  const sizeDamp = Math.max(0.32, Math.min(1.0, 95 / Math.max(30, loaMeters)));
  const beamFactor = Math.abs(Math.sin(relAngleRad));
  const headFactor = Math.abs(Math.cos(relAngleRad));

  const rollPeriodSec = Math.max(5.5, Math.min(14, 0.72 * beamMeters * 0.45 + 4.2));
  const pitchPeriodSec = Math.max(4.5, Math.min(11, Math.sqrt(Math.max(25, loaMeters)) * 0.65));

  // Strictly subtle executive motion: max ~2.8° roll, ~1.2° pitch, ~0.28 m heave
  const rollRad =
    Math.sin((2 * Math.PI * timeSec) / rollPeriodSec) *
    (0.012 + 0.036 * seaIntensity * (0.35 + 0.65 * beamFactor)) *
    sizeDamp;
  const pitchRad =
    Math.cos((2 * Math.PI * timeSec) / pitchPeriodSec + 0.7) *
    (0.005 + 0.016 * seaIntensity * (0.35 + 0.65 * headFactor)) *
    sizeDamp;
  const heaveMeters =
    Math.sin((2 * Math.PI * timeSec) / (pitchPeriodSec * 1.15) + 0.4) *
    (0.04 + 0.24 * seaIntensity) *
    sizeDamp;

  return { rollRad, pitchRad, heaveMeters };
}

// ---------------------------------------------------------------------------
// Item 37: COLREGs-Compliant Navigation Lights (Zero Bloom, 4D UTC Night)
//   - Port Sidelight:      Red   #B91C1C (112.5° port arc)
//   - Starboard Sidelight: Green #047857 (112.5° starboard arc)
//   - Masthead Light:      White #FFFFFF (225° forward arc)
//   - Sternlight:          White #FFFFFF (135° aft arc)
// ---------------------------------------------------------------------------
export interface ColregsNavLightsHandle {
  readonly group: THREE.Group;
  setNightActive(active: boolean): void;
  dispose(): void;
}

export function createColregsNavigationLights(
  loaMeters: number,
  beamMeters: number,
  airDraftMeters = 20
): ColregsNavLightsHandle {
  const group = new THREE.Group();
  group.name = 'CAELUS_COLREGS_NAV_LIGHTS';

  const makeLampGeo = (radius: number) => {
    // Pure indexed octahedron-refined sphere BufferGeometry (zero raw block primitives)
    const segs = 10;
    const rings = 6;
    const pos: number[] = [];
    const idx: number[] = [];
    for (let r = 0; r <= rings; r++) {
      const phi = (r / rings) * Math.PI;
      for (let s = 0; s <= segs; s++) {
        const theta = (s / segs) * Math.PI * 2;
        pos.push(
          radius * Math.sin(phi) * Math.cos(theta),
          radius * Math.cos(phi),
          radius * Math.sin(phi) * Math.sin(theta)
        );
      }
    }
    const stride = segs + 1;
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < segs; s++) {
        const a = r * stride + s;
        idx.push(a, a + stride, a + 1, a + 1, a + stride, a + stride + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  const lampRadius = Math.max(0.35, loaMeters * 0.0042);
  const sharedGeo = makeLampGeo(lampRadius);

  // Strictly crisp unbloomed MeshBasicMaterial beacons (exact spec hex colors)
  const portMat = new THREE.MeshBasicMaterial({ color: '#B91C1C', toneMapped: false });
  const stbdMat = new THREE.MeshBasicMaterial({ color: '#047857', toneMapped: false });
  const whiteMat = new THREE.MeshBasicMaterial({ color: '#FFFFFF', toneMapped: false });

  const portLamp = new THREE.Mesh(sharedGeo, portMat);
  portLamp.name = 'COLREGS_PORT_RED_112_5DEG';
  portLamp.position.set(loaMeters * 0.14, airDraftMeters * 0.62, -beamMeters * 0.51);

  const stbdLamp = new THREE.Mesh(sharedGeo, stbdMat);
  stbdLamp.name = 'COLREGS_STARBOARD_GREEN_112_5DEG';
  stbdLamp.position.set(loaMeters * 0.14, airDraftMeters * 0.62, beamMeters * 0.51);

  const mastheadFwd = new THREE.Mesh(sharedGeo, whiteMat);
  mastheadFwd.name = 'COLREGS_MASTHEAD_FWD_WHITE_225DEG';
  mastheadFwd.position.set(loaMeters * 0.22, airDraftMeters * 0.96, 0);

  const sternLamp = new THREE.Mesh(sharedGeo, whiteMat);
  sternLamp.name = 'COLREGS_STERN_WHITE_135DEG';
  sternLamp.position.set(-loaMeters * 0.48, airDraftMeters * 0.34, 0);

  group.add(portLamp, stbdLamp, mastheadFwd, sternLamp);

  // For vessels >= 50 m (COLREGs Rule 23(a)(ii)): second higher aft masthead light
  if (loaMeters >= 50) {
    const mastheadAft = new THREE.Mesh(sharedGeo, whiteMat);
    mastheadAft.name = 'COLREGS_MASTHEAD_AFT_WHITE_225DEG';
    mastheadAft.position.set(-loaMeters * 0.12, airDraftMeters * 1.12, 0);
    group.add(mastheadAft);
  }

  group.visible = false;

  return {
    group,
    setNightActive(active) {
      group.visible = active;
    },
    dispose() {
      sharedGeo.dispose();
      portMat.dispose();
      stbdMat.dispose();
      whiteMat.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// Items 45 & 48: Soft Cascaded Shadows + Clean Atmospheric Horizon Fog
// ---------------------------------------------------------------------------
export interface DaylightRigHandle {
  readonly group: THREE.Group;
  readonly sunLight: THREE.DirectionalLight;
  readonly farCascadeSunLight: THREE.DirectionalLight;
  readonly fillLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly cascadeCount: 2;
  updateForSolarState(solar: SolarAngleState, scene: THREE.Scene, sceneRadius: number): void;
  dispose(): void;
}

export function createDaylightShadowRig(sceneRadius: number): DaylightRigHandle {
  const group = new THREE.Group();
  group.name = 'CAELUS_DAYLIGHT_SHADOW_RIG';

  const hemiLight = new THREE.HemisphereLight('#FFFFFF', '#CBD5E1', 0.95);

  // Cascade 0 (Near — tight superstructure self-shadows, crisp PCFSoftShadowMap, 512x512 lean VRAM)
  const sunLight = new THREE.DirectionalLight('#FFFDF8', 1.65);
  sunLight.name = 'SHADOW_CASCADE_NEAR';
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = 512;
  sunLight.shadow.mapSize.height = 512;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.035;
  const nearBound = Math.max(58, sceneRadius * 0.68);
  sunLight.shadow.camera.left = -nearBound;
  sunLight.shadow.camera.right = nearBound;
  sunLight.shadow.camera.top = nearBound;
  sunLight.shadow.camera.bottom = -nearBound;
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = Math.max(480, sceneRadius * 5.5);
  sunLight.shadow.radius = 2.6;

  // Cascade 1 (Far — broader quay/breakwater/hull shadow envelope, disciplined 256x256 lean VRAM)
  const farCascadeSunLight = new THREE.DirectionalLight('#FFFDF8', 0.42);
  farCascadeSunLight.name = 'SHADOW_CASCADE_FAR';
  farCascadeSunLight.castShadow = true;
  farCascadeSunLight.shadow.mapSize.width = 256;
  farCascadeSunLight.shadow.mapSize.height = 256;
  farCascadeSunLight.shadow.bias = -0.0006;
  farCascadeSunLight.shadow.normalBias = 0.06;
  const farBound = Math.max(130, sceneRadius * 1.55);
  farCascadeSunLight.shadow.camera.left = -farBound;
  farCascadeSunLight.shadow.camera.right = farBound;
  farCascadeSunLight.shadow.camera.top = farBound;
  farCascadeSunLight.shadow.camera.bottom = -farBound;
  farCascadeSunLight.shadow.camera.near = 1;
  farCascadeSunLight.shadow.camera.far = Math.max(760, sceneRadius * 9);
  farCascadeSunLight.shadow.radius = 3.2;

  const fillLight = new THREE.DirectionalLight('#CBD5E1', 0.65);
  fillLight.position.set(-sceneRadius, sceneRadius * 0.55, -sceneRadius * 0.85);

  group.add(hemiLight, sunLight, farCascadeSunLight, fillLight);

  return {
    group,
    sunLight,
    farCascadeSunLight,
    fillLight,
    hemiLight,
    cascadeCount: 2,
    updateForSolarState(solar, scene, radius) {
      const dist = Math.max(180, radius * 2.4);
      const sx = solar.sunDirection.x * dist;
      const sy = Math.max(18, solar.sunDirection.y * dist);
      const sz = solar.sunDirection.z * dist;
      sunLight.position.set(sx, sy, sz);
      farCascadeSunLight.position.set(sx * 1.35, sy * 1.35, sz * 1.35);

      const dayStrength = 1 - solar.nightFactor;
      sunLight.intensity = 0.28 + dayStrength * 1.48;
      farCascadeSunLight.intensity = 0.08 + dayStrength * 0.36;
      hemiLight.intensity = 0.35 + dayStrength * 0.72;
      fillLight.intensity = 0.22 + dayStrength * 0.52;

      // Subtle twilight warmth -> crisp white midday -> calm maritime slate night
      if (solar.twilightFactor > 0.25 && solar.nightFactor < 0.85) {
        sunLight.color.set('#FCE7C8');
        farCascadeSunLight.color.set('#FCE7C8');
      } else if (solar.nightFactor > 0.75) {
        sunLight.color.set('#94A3B8');
        farCascadeSunLight.color.set('#94A3B8');
      } else {
        sunLight.color.set('#FFFFFF');
        farCascadeSunLight.color.set('#FFFFFF');
      }

      // Item 48: Clean Atmospheric Horizon Fog matching sky luminance
      const fogColor = new THREE.Color('#EDF3F8').lerp(new THREE.Color('#0F172A'), solar.nightFactor * 0.92);
      if (scene.fog instanceof THREE.Fog) {
        scene.fog.color.copy(fogColor);
      } else {
        scene.fog = new THREE.Fog(fogColor, radius * 3.2, radius * 14.0);
      }
    },
    dispose() {
      if (sunLight.shadow.map) {
        sunLight.shadow.map.dispose();
      }
      if (farCascadeSunLight.shadow.map) {
        farCascadeSunLight.shadow.map.dispose();
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Item 53: Clean Silhouette Outline Selection (Zero Neon Glow, Crisp #0369A1)
// ---------------------------------------------------------------------------
export function createSilhouetteOutlineOverlay(
  sourceRoot: THREE.Object3D,
  outlineColorHex = '#0369A1',
  thicknessScale = 1.018
): THREE.Group {
  const outlineGroup = new THREE.Group();
  outlineGroup.name = 'CAELUS_SILHOUETTE_OUTLINE';

  // Opaque inverted-hull outline. The previous transparent, depth-less overlay painted over the
  // whole hull and showed up on the map as a flat blue blob.
  const outlineMat = new THREE.MeshBasicMaterial({
    color: outlineColorHex,
    side: THREE.BackSide,
    depthWrite: true,
    transparent: false,
  });

  sourceRoot.updateMatrixWorld(true);
  const rootInverse = new THREE.Matrix4().copy(sourceRoot.matrixWorld).invert();
  sourceRoot.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible || obj.name.includes('ContactAO') || obj.name.includes('LOD1')) {
      return;
    }
    if (!mesh.geometry?.attributes?.position) return;
    // Grow the shell around the mesh's own bounding-box centre (not its pivot, which for GLB parts
    // is often far off-centre) so the outline hugs the hull instead of sliding off to one side.
    const geom = mesh.geometry;
    if (!geom.boundingBox) geom.computeBoundingBox();
    const centre = geom.boundingBox ? geom.boundingBox.getCenter(new THREE.Vector3()) : new THREE.Vector3();
    const local = new THREE.Matrix4()
      .makeTranslation(centre.x, centre.y, centre.z)
      .multiply(new THREE.Matrix4().makeScale(thicknessScale, thicknessScale, thicknessScale))
      .multiply(new THREE.Matrix4().makeTranslation(-centre.x, -centre.y, -centre.z));
    const toRoot = new THREE.Matrix4().multiplyMatrices(rootInverse, mesh.matrixWorld).multiply(local);
    const clone = new THREE.Mesh(geom, outlineMat);
    clone.name = `${mesh.name || 'mesh'}_OUTLINE`;
    clone.matrixAutoUpdate = false;
    clone.matrix.copy(toRoot);
    clone.renderOrder = -1;
    outlineGroup.add(clone);
  });

  return outlineGroup;
}

// ---------------------------------------------------------------------------
// Items 46, 47, 49: Damped Cinematic Transitions, Orthographic CAD & Orbit-Lock
// ---------------------------------------------------------------------------
export interface CameraGoal {
  position: THREE.Vector3;
  target: THREE.Vector3;
}

export class CinematicCameraController {
  private goal: CameraGoal | null = null;
  private orbitLocked = false;
  private orthographicCadMode = false;
  private readonly dampingLambda = 6.5;

  setTransitionGoal(position: THREE.Vector3, target: THREE.Vector3): void {
    this.goal = { position: position.clone(), target: target.clone() };
  }

  cancelTransition(): void {
    this.goal = null;
  }

  setOrbitLock(locked: boolean): void {
    this.orbitLocked = locked;
  }

  isOrbitLocked(): boolean {
    return this.orbitLocked;
  }

  setOrthographicCadMode(enabled: boolean): void {
    this.orthographicCadMode = enabled;
  }

  isOrthographicCadMode(): boolean {
    return this.orthographicCadMode;
  }

  /**
   * Advances critically-damped camera interpolation (framerate independent).
   * Returns true while camera is still moving so OnDemandRenderController keeps frames crisp.
   */
  step(
    camera: THREE.Camera,
    targetVec: THREE.Vector3,
    dtSec: number,
    lockedVesselPos?: THREE.Vector3 | null
  ): boolean {
    const alpha = 1 - Math.exp(-this.dampingLambda * Math.min(0.1, Math.max(0.001, dtSec)));
    let moved = false;

    if (this.orbitLocked && lockedVesselPos) {
      const delta = lockedVesselPos.clone().sub(targetVec);
      if (delta.lengthSq() > 1e-4) {
        targetVec.addScaledVector(delta, alpha);
        camera.position.addScaledVector(delta, alpha);
        moved = true;
      }
    }

    if (this.goal) {
      camera.position.lerp(this.goal.position, alpha);
      targetVec.lerp(this.goal.target, alpha);
      moved = true;
      if (
        camera.position.distanceTo(this.goal.position) < 0.08 &&
        targetVec.distanceTo(this.goal.target) < 0.08
      ) {
        camera.position.copy(this.goal.position);
        targetVec.copy(this.goal.target);
        this.goal = null;
      }
    }

    return moved;
  }
}

export function createOrthographicCadCamera(
  aspect: number,
  spanMeters: number
): THREE.OrthographicCamera {
  const halfH = Math.max(12, spanMeters * 0.55);
  const halfW = halfH * Math.max(0.5, aspect);
  const ortho = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, -2000, 4000);
  ortho.position.set(0, spanMeters * 1.4, spanMeters * 0.001);
  ortho.lookAt(0, 0, 0);
  return ortho;
}

// ---------------------------------------------------------------------------
// MapLibre <-> Three.js (maplibre-three-plugin) map scene lighting.
// The plugin's MapScene starts with an EMPTY lights group, so every PBR
// (MeshStandardMaterial) hull from a GLB rendered pure black on the map.
// The map scene is Z-up, so lights point down the -Z axis.
// ---------------------------------------------------------------------------
export function installMapSceneVesselLights(mapScene: {
  lights?: THREE.Object3D;
  addLight?: (l: THREE.Object3D) => unknown;
  renderer?: THREE.WebGLRenderer;
  _renderer?: THREE.WebGLRenderer;
} | null): boolean {
  if (!mapScene) return false;
  const lightsGroup = mapScene.lights;
  if (lightsGroup?.getObjectByName?.('CAELUS_MAP_VESSEL_LIGHTS')) return false;

  const rig = new THREE.Group();
  rig.name = 'CAELUS_MAP_VESSEL_LIGHTS';

  const hemi = new THREE.HemisphereLight('#F8FAFC', '#475569', 1.35);
  hemi.position.set(0, 0, 1); // sky = +Z (map up)
  rig.add(hemi);

  const sun = new THREE.DirectionalLight('#FFFDF8', 2.1);
  sun.position.set(0.45, -0.6, 1);
  sun.target.position.set(0, 0, 0);
  rig.add(sun);
  rig.add(sun.target);

  const fill = new THREE.DirectionalLight('#CBD5E1', 0.7);
  fill.position.set(-0.6, 0.5, 0.6);
  fill.target.position.set(0, 0, 0);
  rig.add(fill);
  rig.add(fill.target);

  if (typeof mapScene.addLight === 'function') {
    mapScene.addLight(rig);
  } else if (lightsGroup) {
    lightsGroup.add(rig);
  } else {
    return false;
  }

  const renderer = mapScene.renderer ?? mapScene._renderer;
  if (renderer) {
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
  }
  return true;
}

/**
 * Selection marker for a ship on the map: a flat elliptical band on the waterline (y = 0, Y-up)
 * around the hull footprint. Replaces the inverted-hull outline on the map, which needs a
 * watertight mesh: on open/hollow class hulls its back faces showed through as a blue blob.
 */
export function createWaterlineSelectionRing(
  loaMeters: number,
  beamMeters: number,
  colorHex = '#0369A1'
): THREE.Mesh {
  const a = Math.max(8, loaMeters) * 0.62; // semi-major (along the hull, X)
  const b = Math.max(4, beamMeters) * 1.35; // semi-minor (across the hull, Z)
  const band = Math.max(1.2, Math.min(a, b) * 0.09);
  const outer = new THREE.Shape();
  outer.absellipse(0, 0, a, b, 0, Math.PI * 2, false, 0);
  const hole = new THREE.Path();
  hole.absellipse(0, 0, a - band, b - band, 0, Math.PI * 2, true, 0);
  outer.holes.push(hole);
  const geo = new THREE.ShapeGeometry(outer, 48);
  geo.rotateX(-Math.PI / 2); // XY shape -> XZ waterline plane
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(geo, mat);
  ring.name = 'CAELUS_WATERLINE_SELECTION_RING';
  ring.position.y = 0.05;
  ring.renderOrder = 2;
  return ring;
}

/** Hollow class hulls (no deck) must render both faces or the inside reads as holes/black. */
export function makeHullMaterialsDoubleSided(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (m && (m as THREE.Material).side !== THREE.DoubleSide) {
        (m as THREE.Material).side = THREE.DoubleSide;
        (m as THREE.Material).needsUpdate = true;
      }
    }
  });
}
