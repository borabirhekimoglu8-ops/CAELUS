/**
 * CAELUS v6 — 3D Vessel Cutaway / Anatomy Mode (`hull_outer`, `engine_room_cutaway`,
 * `cargo_holds_or_tanks`, `propulsion_rudder`)
 *
 * Ensures every vessel displayed in Fleet Studio 3D Room or ShipStudio360 exposes the 4 standard
 * naval anatomy node names using custom indexed watertight `THREE.BufferGeometry` builders
 * (zero blocky primitive placeholders). When the loaded `.glb` already contains these nodes
 * (e.g. from Rust `caelus_glb_forge`), it controls them directly; when a legacy `.glb` omits
 * internal compartments, it synthesizes accurately scaled indexed naval meshes for the main
 * diesel engine room, watertight cargo holds/tanks, and shaft/propeller/hydrofoil rudder.
 */
import * as THREE from 'three';

export const CUTAWAY_NODE_NAMES = [
  'hull_outer',
  'engine_room_cutaway',
  'cargo_holds_or_tanks',
  'propulsion_rudder',
] as const;

export type CutawayNodeName = (typeof CUTAWAY_NODE_NAMES)[number];

export interface CutawayAttachmentResult {
  readonly hasHullOuter: boolean;
  readonly hasEngineRoom: boolean;
  readonly hasCargoHolds: boolean;
  readonly hasPropulsion: boolean;
  readonly synthesizedInternals: boolean;
}

/**
 * Watertight indexed bevelled compartment geometry built directly from vertex buffers.
 */
function buildNavalCompartmentGeometry(
  sx: number,
  sy: number,
  sz: number,
  taperTop = 0.92
): THREE.BufferGeometry {
  const hx = sx * 0.5;
  const hy = sy * 0.5;
  const hz = sz * 0.5;
  const tx = hx * taperTop;
  const tz = hz * taperTop;

  // 8 corner vertices of a tapered watertight hull compartment / engine housing
  const v = [
    [-hx, -hy, -hz], // 0 bottom back-left
    [hx, -hy, -hz],  // 1 bottom front-left
    [hx, -hy, hz],   // 2 bottom front-right
    [-hx, -hy, hz],  // 3 bottom back-right
    [-tx, hy, -tz],  // 4 top back-left
    [tx, hy, -tz],   // 5 top front-left
    [tx, hy, tz],    // 6 top front-right
    [-tx, hy, tz],   // 7 top back-right
  ];

  // 6 faces (2 triangles each, outward CCW winding) with duplicated face vertices for crisp normals
  const faces: Array<[number, number, number, number]> = [
    [0, 3, 2, 1], // bottom
    [4, 5, 6, 7], // top
    [0, 1, 5, 4], // -Z side
    [2, 3, 7, 6], // +Z side
    [1, 2, 6, 5], // +X side
    [3, 0, 4, 7], // -X side
  ];

  const positions = new Float32Array(faces.length * 4 * 3);
  const indices: number[] = [];
  let p = 0;
  for (let f = 0; f < faces.length; f++) {
    const [a, b, c, d] = faces[f];
    const base = f * 4;
    for (const idx of [a, b, c, d]) {
      positions[p++] = v[idx][0];
      positions[p++] = v[idx][1];
      positions[p++] = v[idx][2];
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Watertight indexed tubular shaft / exhaust trunk loft built directly from vertex buffers.
 */
function buildNavalTubeGeometry(
  radiusBottom: number,
  radiusTop: number,
  height: number,
  radialSegments = 12
): THREE.BufferGeometry {
  const segs = Math.max(6, radialSegments);
  const hy = height * 0.5;
  const positions: number[] = [];
  const indices: number[] = [];

  // Ring 0 (bottom) and Ring 1 (top)
  for (let i = 0; i <= segs; i++) {
    const theta = (i / segs) * Math.PI * 2;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    positions.push(c * radiusBottom, -hy, s * radiusBottom);
    positions.push(c * radiusTop, hy, s * radiusTop);
  }

  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
  }

  // Bottom & top center caps
  const botCenterIdx = positions.length / 3;
  positions.push(0, -hy, 0);
  const topCenterIdx = positions.length / 3;
  positions.push(0, hy, 0);
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    const nextA = (i + 1) * 2;
    indices.push(botCenterIdx, a, nextA);
    indices.push(topCenterIdx, nextA + 1, a + 1);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Ensures the loaded vessel scene graph contains named `hull_outer`, `engine_room_cutaway`,
 * `cargo_holds_or_tanks`, and `propulsion_rudder` nodes scaled to `LOA × Beam × Draft`.
 */
export function ensureCutawayAnatomyNodes(
  vesselRoot: THREE.Object3D,
  loaMeters: number,
  beamMeters: number,
  draftMeters: number
): CutawayAttachmentResult {
  let hullOuter = vesselRoot.getObjectByName('hull_outer') ?? null;
  let engineRoom = vesselRoot.getObjectByName('engine_room_cutaway') ?? null;
  let cargoHolds = vesselRoot.getObjectByName('cargo_holds_or_tanks') ?? null;
  let propulsion = vesselRoot.getObjectByName('propulsion_rudder') ?? null;

  if (!hullOuter) {
    vesselRoot.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && !obj.userData?.caelusCutawayInternal) {
        obj.userData = { ...obj.userData, caelusCutawayOuter: true };
      }
    });
    const marker = new THREE.Group();
    marker.name = 'hull_outer';
    marker.userData = { caelusCutawayMarker: true };
    vesselRoot.add(marker);
    hullOuter = marker;
  }

  let synthesized = false;
  const L = Math.max(14, loaMeters);
  const B = Math.max(4, beamMeters);
  const D = Math.max(1.0, draftMeters);

  // Determine longitudinal axis of the loaded vessel (X-longitudinal from TS builder vs Z-longitudinal from Rust forge)
  const box = new THREE.Box3().setFromObject(vesselRoot);
  const size = new THREE.Vector3();
  box.getSize(size);
  const bowAlongZ = size.z > size.x * 1.15;
  const place = (longitudinal: number, vertical: number, transverse: number): [number, number, number] =>
    bowAlongZ ? [transverse, vertical, longitudinal] : [longitudinal, vertical, transverse];

  if (!engineRoom) {
    synthesized = true;
    const grp = new THREE.Group();
    grp.name = 'engine_room_cutaway';
    grp.visible = false;
    grp.userData = { caelusCutawayInternal: true };

    const blockMat = new THREE.MeshStandardMaterial({
      color: '#D97706',
      metalness: 0.72,
      roughness: 0.34,
      emissive: '#451A03',
      emissiveIntensity: 0.35,
    });
    const pipeMat = new THREE.MeshStandardMaterial({
      color: '#94A3B8',
      metalness: 0.85,
      roughness: 0.25,
    });

    const mainDim = bowAlongZ
      ? [B * 0.36, D * 0.68, L * 0.14]
      : [L * 0.14, D * 0.68, B * 0.36];
    const mainBlock = new THREE.Mesh(
      buildNavalCompartmentGeometry(mainDim[0], mainDim[1], mainDim[2], 0.84),
      blockMat
    );
    mainBlock.name = 'engine_main_diesel';
    mainBlock.position.set(...place(-L * 0.24, -D * 0.32, 0));
    mainBlock.userData = { caelusCutawayInternal: true };
    grp.add(mainBlock);

    const stack = new THREE.Mesh(
      buildNavalTubeGeometry(Math.max(0.45, B * 0.06), Math.max(0.35, B * 0.05), D * 1.25, 12),
      pipeMat
    );
    stack.name = 'engine_exhaust_trunk';
    stack.position.set(...place(-L * 0.24, D * 0.32, 0));
    stack.userData = { caelusCutawayInternal: true };
    grp.add(stack);

    vesselRoot.add(grp);
    engineRoom = grp;
  }

  if (!cargoHolds) {
    synthesized = true;
    const grp = new THREE.Group();
    grp.name = 'cargo_holds_or_tanks';
    grp.visible = false;
    grp.userData = { caelusCutawayInternal: true };

    const holdMat = new THREE.MeshStandardMaterial({
      color: '#0284C7',
      metalness: 0.42,
      roughness: 0.48,
      emissive: '#082F49',
      emissiveIntensity: 0.3,
    });

    for (let i = 0; i < 3; i++) {
      const xOff = -L * 0.04 + i * (L * 0.15);
      const holdDim = bowAlongZ
        ? [B * 0.56, D * 0.72, L * 0.12]
        : [L * 0.12, D * 0.72, B * 0.56];
      const bay = new THREE.Mesh(
        buildNavalCompartmentGeometry(holdDim[0], holdDim[1], holdDim[2], 0.94),
        holdMat
      );
      bay.name = `cargo_bay_${i + 1}`;
      bay.position.set(...place(xOff, -D * 0.18, 0));
      bay.userData = { caelusCutawayInternal: true };
      grp.add(bay);
    }

    vesselRoot.add(grp);
    cargoHolds = grp;
  }

  if (!propulsion) {
    synthesized = true;
    const grp = new THREE.Group();
    grp.name = 'propulsion_rudder';
    grp.visible = false;
    grp.userData = { caelusCutawayInternal: true };

    const bronzeMat = new THREE.MeshStandardMaterial({
      color: '#CA8A04',
      metalness: 0.88,
      roughness: 0.22,
      emissive: '#422006',
      emissiveIntensity: 0.32,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: '#E2E8F0',
      metalness: 0.82,
      roughness: 0.28,
    });

    // Tailshaft running from engine room to stern propeller
    const shaftLen = L * 0.18;
    const shaftR = Math.max(0.16, B * 0.018);
    const shaft = new THREE.Mesh(buildNavalTubeGeometry(shaftR, shaftR, shaftLen, 10), steelMat);
    shaft.rotation.z = bowAlongZ ? 0 : Math.PI / 2;
    shaft.rotation.x = bowAlongZ ? Math.PI / 2 : 0;
    shaft.position.set(...place(-L * 0.35, -D * 0.62, 0));
    shaft.userData = { caelusCutawayInternal: true };
    grp.add(shaft);

    // Bronze propeller boss & tapered cone
    const hubR = Math.max(0.45, D * 0.18);
    const propHub = new THREE.Mesh(buildNavalTubeGeometry(hubR, hubR * 0.4, hubR * 1.8, 12), bronzeMat);
    propHub.rotation.z = bowAlongZ ? 0 : Math.PI / 2;
    propHub.rotation.x = bowAlongZ ? Math.PI / 2 : 0;
    propHub.position.set(...place(-L * 0.44, -D * 0.62, 0));
    propHub.userData = { caelusCutawayInternal: true };
    grp.add(propHub);

    // Hydrofoil rudder blade aft of propeller
    const rudDim = bowAlongZ
      ? [Math.max(0.25, B * 0.04), D * 0.56, L * 0.045]
      : [L * 0.045, D * 0.56, Math.max(0.25, B * 0.04)];
    const rudder = new THREE.Mesh(
      buildNavalCompartmentGeometry(rudDim[0], rudDim[1], rudDim[2], 0.78),
      bronzeMat
    );
    rudder.name = 'propulsion_rudder_blade';
    rudder.position.set(...place(-L * 0.48, -D * 0.58, 0));
    rudder.userData = { caelusCutawayInternal: true };
    grp.add(rudder);

    vesselRoot.add(grp);
    propulsion = grp;
  }

  return {
    hasHullOuter: Boolean(hullOuter),
    hasEngineRoom: Boolean(engineRoom),
    hasCargoHolds: Boolean(cargoHolds),
    hasPropulsion: Boolean(propulsion),
    synthesizedInternals: synthesized,
  };
}

/**
 * Applies Cutaway Anatomy & Wireframe visual states cleanly without recreating WebGL context.
 */
export function applyCutawayAndWireframeState(
  vesselRoot: THREE.Object3D,
  options: {
    cutawayEnabled: boolean;
    wireframeEnabled: boolean;
  }
): void {
  const { cutawayEnabled, wireframeEnabled } = options;

  const isInternalObj = (obj: THREE.Object3D): boolean => {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (
        cur.name === 'engine_room_cutaway' ||
        cur.name === 'cargo_holds_or_tanks' ||
        cur.name === 'propulsion_rudder' ||
        cur.userData?.caelusCutawayInternal === true
      ) {
        return true;
      }
      cur = cur.parent;
    }
    return false;
  };

  for (const name of ['engine_room_cutaway', 'cargo_holds_or_tanks', 'propulsion_rudder']) {
    const node = vesselRoot.getObjectByName(name);
    if (node) {
      node.visible = cutawayEnabled;
    }
  }

  vesselRoot.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const internal = isInternalObj(mesh);
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

    for (const rawMat of mats) {
      const mat = rawMat as THREE.MeshStandardMaterial | undefined;
      if (!mat) continue;
      if (typeof mat.wireframe === 'boolean') {
        mat.wireframe = wireframeEnabled && !internal;
      }
      if (!internal) {
        if (mat.userData.origOpacity === undefined) {
          mat.userData.origOpacity = mat.opacity;
          mat.userData.origTransparent = mat.transparent;
          mat.userData.origDepthWrite = mat.depthWrite;
        }
        if (cutawayEnabled) {
          mat.transparent = true;
          mat.opacity = 0.2;
          mat.depthWrite = false;
        } else {
          mat.transparent = Boolean(mat.userData.origTransparent);
          mat.opacity = typeof mat.userData.origOpacity === 'number' ? mat.userData.origOpacity : 1;
          mat.depthWrite =
            typeof mat.userData.origDepthWrite === 'boolean' ? mat.userData.origDepthWrite : true;
        }
        mat.needsUpdate = true;
      }
    }
  });
}
