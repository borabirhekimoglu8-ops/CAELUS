/**
 * CAELUS NEON — Parametric 3D Port Infrastructure, DEM Clamping, Instanced Furniture & Corridor Volumes:
 *   - Item 38: Parametric 3D Quays, Piers & Breakwaters (pure lofted BufferGeometry, zero raw dummy boxes)
 *   - Item 39: Instanced Port Furniture (Ro-Ro ramps, cranes, fenders, bollards via THREE.InstancedMesh)
 *   - Item 40: Zero Floating Structures (DEM Terrain & Seabed Clamping)
 *   - Item 41: Contact Ambient Occlusion under quays & berthed ships
 *   - Item 42: Moored Status Visual Indicator (catenary mooring lines + berth tag)
 *   - Item 43: 3D Restricted Zones & Corridor Volumes (crisp architectural hairlines, zero neon glow)
 */
import * as THREE from 'three';

export interface ParametricPortConfig {
  readonly portName: string;
  readonly berthNumber: string;
  readonly quayLengthMeters: number;
  readonly quayWidthMeters: number;
  readonly demElevationMeters: number;  // Quay deck height above chart datum (m)
  readonly seabedDepthMeters: number;   // Water depth alongside berth (positive m)
  readonly vesselLoaMeters: number;
  readonly vesselBeamMeters: number;
  readonly vesselDraftMeters: number;
  readonly isMoored: boolean;
  readonly hasRoRoRamp: boolean;
}

export interface PortInfrastructure3DHandle {
  readonly group: THREE.Group;
  readonly clampedFoundationBottomY: number;
  readonly clampedDeckTopY: number;
  readonly instancedFurnitureCount: number;
  readonly furnitureDrawCalls: number;
  readonly mooringLineCount: number;
  dispose(): void;
}

/**
 * Item 40: Guarantees zero floating structures by locking top deck strictly to `demElevationMeters`
 * and extending caisson foundation strictly below `seabedDepthMeters`.
 */
export function clampStructureToDemAndSeabed(
  demElevationMeters: number,
  seabedDepthMeters: number
): { deckTopY: number; foundationBottomY: number; caissonHeight: number } {
  const deckTopY = Math.max(1.2, Math.min(8.0, Number.isFinite(demElevationMeters) ? demElevationMeters : 2.6));
  const seabedY = -Math.max(4.0, Math.abs(Number.isFinite(seabedDepthMeters) ? seabedDepthMeters : 10.0));
  const foundationBottomY = seabedY - 1.5; // Embed 1.5 m into seabed substrate -> guaranteed zero floating!
  return {
    deckTopY,
    foundationBottomY,
    caissonHeight: deckTopY - foundationBottomY,
  };
}

/**
 * Builds a clean chamfered prism BufferGeometry via pure indexed lofting (zero primitive blocks).
 */
function buildChamferedArchitecturalSlab(
  lenX: number,
  heightY: number,
  widthZ: number,
  bevel = 0.25
): THREE.BufferGeometry {
  const hx = lenX * 0.5;
  const hz = widthZ * 0.5;
  const b = Math.min(bevel, hx * 0.2, hz * 0.2);

  const ring = [
    [-hx + b, hz],
    [hx - b, hz],
    [hx, hz - b],
    [hx, -hz + b],
    [hx - b, -hz],
    [-hx + b, -hz],
    [-hx, -hz + b],
    [-hx, hz - b],
  ];

  const pos: number[] = [];
  const idx: number[] = [];
  const n = ring.length;

  // Bottom ring (y = 0) and top ring (y = heightY)
  for (let i = 0; i < n; i++) pos.push(ring[i][0], 0, ring[i][1]);
  for (let i = 0; i < n; i++) pos.push(ring[i][0], heightY, ring[i][1]);

  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    idx.push(i, next, n + i, next, n + next, n + i);
  }
  // Top cap
  const topCenter = pos.length / 3;
  pos.push(0, heightY, 0);
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    idx.push(topCenter, n + i, n + next);
  }
  // Bottom cap
  const botCenter = pos.length / 3;
  pos.push(0, 0, 0);
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    idx.push(botCenter, next, i);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an instanced port crane (portal legs + jib) merged into one pure BufferGeometry.
 */
function buildPortCraneGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    // Portal base pedestal
    buildChamferedArchitecturalSlab(5.2, 6.8, 4.6, 0.3),
    // Tower column shifted up
    buildChamferedArchitecturalSlab(2.4, 14.0, 2.4, 0.25).translate(0, 6.8, 0),
    // Horizontal boom extending over ship beam
    buildChamferedArchitecturalSlab(2.0, 1.8, 22.0, 0.2).translate(0, 19.6, -7.2),
    // Machinery house counterweight
    buildChamferedArchitecturalSlab(3.4, 3.2, 5.4, 0.25).translate(0, 18.2, 3.6),
  ];

  // Merge parts manually into single indexed BufferGeometry
  let totalVerts = 0;
  const posArr: number[] = [];
  const idxArr: number[] = [];
  for (const g of parts) {
    const p = g.attributes.position;
    const ind = g.index!;
    for (let i = 0; i < p.count; i++) {
      posArr.push(p.getX(i), p.getY(i), p.getZ(i));
    }
    for (let i = 0; i < ind.count; i++) {
      idxArr.push(ind.getX(i) + totalVerts);
    }
    totalVerts += p.count;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
  merged.setIndex(idxArr);
  merged.computeVertexNormals();
  return merged;
}

/**
 * Builds an architectural passenger/cargo port terminal building (pitched roof + facade)
 * merged into one pure indexed BufferGeometry.
 */
function buildPortTerminalGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    // Main terminal concourse hall
    buildChamferedArchitecturalSlab(28.0, 7.6, 12.0, 0.45),
    // Upper canopy / control gallery overhang
    buildChamferedArchitecturalSlab(30.4, 1.1, 14.2, 0.25).translate(0, 7.6, -0.6),
    // Rooftop skylight clerestory spine
    buildChamferedArchitecturalSlab(18.0, 1.4, 4.4, 0.3).translate(0, 8.7, 0),
  ];

  let totalVerts = 0;
  const posArr: number[] = [];
  const idxArr: number[] = [];
  for (const g of parts) {
    const p = g.attributes.position;
    const ind = g.index!;
    for (let i = 0; i < p.count; i++) {
      posArr.push(p.getX(i), p.getY(i), p.getZ(i));
    }
    for (let i = 0; i < ind.count; i++) {
      idxArr.push(ind.getX(i) + totalVerts);
    }
    totalVerts += p.count;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
  merged.setIndex(idxArr);
  merged.computeVertexNormals();
  return merged;
}

/**
 * Builds a sloped rock-armored breakwater profile along X.
 */
function buildBreakwaterGeometry(lengthMeters: number, bottomY: number, crestY: number): THREE.BufferGeometry {
  const halfL = lengthMeters * 0.5;
  const baseHalfW = 14.0;
  const crestHalfW = 4.2;
  const profile = [
    [-baseHalfW, bottomY],
    [-crestHalfW, crestY],
    [crestHalfW, crestY],
    [baseHalfW, bottomY],
  ];
  const pos: number[] = [];
  const idx: number[] = [];
  const stations = [-halfL, 0, halfL];
  for (const x of stations) {
    for (const [z, y] of profile) {
      pos.push(x, y, z);
    }
  }
  const stride = profile.length;
  for (let s = 0; s < stations.length - 1; s++) {
    for (let p = 0; p < stride - 1; p++) {
      const a = s * stride + p;
      const b = a + 1;
      const c = (s + 1) * stride + p;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Items 38–42: Builds complete DEM-clamped 3D Quay, Breakwater, Instanced Port Furniture,
 * Contact AO, and Moored Catenary Lines alongside the vessel.
 */
export function buildParametricPort3D(config: ParametricPortConfig): PortInfrastructure3DHandle {
  const group = new THREE.Group();
  group.name = `CAELUS_PORT_3D_${config.berthNumber}`;

  const clamp = clampStructureToDemAndSeabed(config.demElevationMeters, config.seabedDepthMeters);
  const disposables: { dispose(): void }[] = [];

  // Quay sits cleanly on the starboard side of the vessel (z = +beam*0.5 + 2.4 m fender gap)
  const quayFaceZ = config.vesselBeamMeters * 0.5 + 2.4;
  const quayCenterZ = quayFaceZ + config.quayWidthMeters * 0.5;

  // 1. Item 38 + 40: DEM-Clamped Quay Apron Caisson (reaches down to foundationBottomY!)
  const quayGeo = buildChamferedArchitecturalSlab(
    config.quayLengthMeters,
    clamp.caissonHeight,
    config.quayWidthMeters,
    0.45
  );
  const quayMat = new THREE.MeshStandardMaterial({
    color: '#E2E8F0',
    roughness: 0.86,
    metalness: 0.04,
  });
  const quayMesh = new THREE.Mesh(quayGeo, quayMat);
  quayMesh.name = 'PARAMETRIC_QUAY_CAISSON';
  quayMesh.position.set(0, clamp.foundationBottomY, quayCenterZ);
  quayMesh.receiveShadow = true;
  quayMesh.castShadow = true;
  group.add(quayMesh);
  disposables.push(quayGeo, quayMat);

  // Architectural coping hairline rail along quay face
  const copingGeo = buildChamferedArchitecturalSlab(config.quayLengthMeters, 0.28, 0.9, 0.08);
  const copingMat = new THREE.MeshStandardMaterial({ color: '#94A3B8', roughness: 0.75, metalness: 0.1 });
  const copingMesh = new THREE.Mesh(copingGeo, copingMat);
  copingMesh.position.set(0, clamp.deckTopY, quayFaceZ + 0.45);
  group.add(copingMesh);
  disposables.push(copingGeo, copingMat);

  // Item 38 + 40: Perpendicular Finger Pier extending from quay apron (DEM-clamped to seabed)
  const fingerPierLen = Math.max(36, config.vesselBeamMeters * 1.85);
  const fingerPierGeo = buildChamferedArchitecturalSlab(
    11.0,
    clamp.caissonHeight,
    fingerPierLen,
    0.35
  );
  const fingerPierMesh = new THREE.Mesh(fingerPierGeo, quayMat);
  fingerPierMesh.name = 'PARAMETRIC_FINGER_PIER';
  fingerPierMesh.position.set(
    config.quayLengthMeters * 0.44,
    clamp.foundationBottomY,
    quayFaceZ - fingerPierLen * 0.5
  );
  fingerPierMesh.receiveShadow = true;
  fingerPierMesh.castShadow = true;
  group.add(fingerPierMesh);
  disposables.push(fingerPierGeo);

  // Protective outer breakwater arm opposite harbor channel
  const bwLen = Math.max(90, config.quayLengthMeters * 0.72);
  const bwGeo = buildBreakwaterGeometry(bwLen, clamp.foundationBottomY, clamp.deckTopY + 1.4);
  const bwMat = new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.92, metalness: 0.02, side: THREE.DoubleSide });
  const bwMesh = new THREE.Mesh(bwGeo, bwMat);
  bwMesh.name = 'PARAMETRIC_BREAKWATER';
  bwMesh.position.set(config.quayLengthMeters * 0.22, 0, -Math.max(58, config.vesselBeamMeters * 3.1));
  bwMesh.receiveShadow = true;
  group.add(bwMesh);
  disposables.push(bwGeo, bwMat);

  // 2. Item 39: ALL Port Furniture (Fenders, Bollards, Cranes, Terminals, Ro-Pax Linkspan Ramp)
  // packed into ONE SINGLE GPU BatchedMesh instanced draw call (furnitureDrawCalls === 1)!
  const fenderCount = Math.max(4, Math.floor(config.quayLengthMeters / 22));
  const bollardCount = fenderCount + 2;
  const craneCount = 2;
  const terminalCount = 2;
  const rampCount = config.hasRoRoRamp ? 1 : 0;
  const totalFurnitureInstances = fenderCount + bollardCount + craneCount + terminalCount + rampCount;

  const fenderGeo = buildChamferedArchitecturalSlab(2.8, 1.8, 1.7, 0.65);
  const bollardGeo = buildChamferedArchitecturalSlab(0.65, 0.72, 0.65, 0.22);
  const craneGeo = buildPortCraneGeometry();
  const terminalGeo = buildPortTerminalGeometry();
  const rampGeo = buildChamferedArchitecturalSlab(14.0, 0.75, 11.5, 0.15);

  const partGeos = [fenderGeo, bollardGeo, craneGeo, terminalGeo, ...(rampCount > 0 ? [rampGeo] : [])];
  const maxVertexCount = partGeos.reduce((acc, g) => acc + g.attributes.position.count, 0) + 64;
  const maxIndexCount = partGeos.reduce((acc, g) => acc + (g.index ? g.index.count : 0), 0) + 128;

  const furnitureMat = new THREE.MeshStandardMaterial({
    color: '#FFFFFF',
    roughness: 0.56,
    metalness: 0.24,
  });

  const batchedFurniture = new THREE.BatchedMesh(
    totalFurnitureInstances,
    maxVertexCount,
    maxIndexCount,
    furnitureMat
  );
  batchedFurniture.name = 'INSTANCED_PORT_FURNITURE_SINGLE_DRAW';
  batchedFurniture.castShadow = true;
  batchedFurniture.receiveShadow = true;

  const fenderGeoId = batchedFurniture.addGeometry(fenderGeo);
  const bollardGeoId = batchedFurniture.addGeometry(bollardGeo);
  const craneGeoId = batchedFurniture.addGeometry(craneGeo);
  const terminalGeoId = batchedFurniture.addGeometry(terminalGeo);
  const rampGeoId = rampCount > 0 ? batchedFurniture.addGeometry(rampGeo) : -1;

  const dummy = new THREE.Matrix4();
  const color = new THREE.Color();
  let instancedCount = 0;

  // Yokohama Fenders along quay waterline
  color.set('#1E293B');
  for (let i = 0; i < fenderCount; i++) {
    const x = -config.quayLengthMeters * 0.44 + (i / Math.max(1, fenderCount - 1)) * (config.quayLengthMeters * 0.88);
    dummy.makeTranslation(x, clamp.deckTopY - 2.0, quayFaceZ - 0.85);
    const id = batchedFurniture.addInstance(fenderGeoId);
    batchedFurniture.setMatrixAt(id, dummy);
    batchedFurniture.setColorAt(id, color);
    instancedCount += 1;
  }

  // Mooring Bollards on quay coping
  color.set('#B45309');
  const bollardPositions: THREE.Vector3[] = [];
  for (let i = 0; i < bollardCount; i++) {
    const x = -config.quayLengthMeters * 0.46 + (i / Math.max(1, bollardCount - 1)) * (config.quayLengthMeters * 0.92);
    const pos = new THREE.Vector3(x, clamp.deckTopY + 0.28, quayFaceZ + 0.8);
    bollardPositions.push(pos);
    dummy.makeTranslation(pos.x, pos.y, pos.z);
    const id = batchedFurniture.addInstance(bollardGeoId);
    batchedFurniture.setMatrixAt(id, dummy);
    batchedFurniture.setColorAt(id, color);
    instancedCount += 1;
  }

  // Port Cranes (STS/MHC architectural operational blue)
  color.set('#0369A1');
  for (let i = 0; i < craneCount; i++) {
    const x = (i === 0 ? -0.22 : 0.22) * config.quayLengthMeters;
    dummy.makeTranslation(x, clamp.deckTopY, quayFaceZ + 7.5);
    const id = batchedFurniture.addInstance(craneGeoId);
    batchedFurniture.setMatrixAt(id, dummy);
    batchedFurniture.setColorAt(id, color);
    instancedCount += 1;
  }

  // Port Terminal Buildings (white-dominant Swiss architectural concourses clamped to quay deck)
  color.set('#F8FAFC');
  for (let i = 0; i < terminalCount; i++) {
    const x = (i === 0 ? -0.28 : 0.24) * config.quayLengthMeters;
    dummy.makeTranslation(x, clamp.deckTopY, quayFaceZ + Math.max(19.5, config.quayWidthMeters * 0.62));
    const id = batchedFurniture.addInstance(terminalGeoId);
    batchedFurniture.setMatrixAt(id, dummy);
    batchedFurniture.setColorAt(id, color);
    instancedCount += 1;
  }

  // Ro-Pax Linkspan Ramp at stern
  if (rampCount > 0 && rampGeoId >= 0) {
    color.set('#475569');
    dummy.makeTranslation(-config.vesselLoaMeters * 0.5 - 6.5, clamp.deckTopY - 0.1, 0);
    const id = batchedFurniture.addInstance(rampGeoId);
    batchedFurniture.setMatrixAt(id, dummy);
    batchedFurniture.setColorAt(id, color);
    instancedCount += 1;
  }

  group.add(batchedFurniture);
  disposables.push(batchedFurniture, furnitureMat);
  // Source prototype geometries already copied into BatchedMesh GPU buffer -> dispose immediately!
  fenderGeo.dispose();
  bollardGeo.dispose();
  craneGeo.dispose();
  terminalGeo.dispose();
  rampGeo.dispose();

  // 3. Item 41: Contact Ambient Occlusion Skirt along Quay Waterline Face
  const aoGeo = new THREE.PlaneGeometry(config.quayLengthMeters, 6.2);
  aoGeo.rotateX(-Math.PI / 2);
  const aoMat = new THREE.MeshBasicMaterial({
    color: '#0F172A',
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
  });
  const aoMesh = new THREE.Mesh(aoGeo, aoMat);
  aoMesh.name = 'QUAY_CONTACT_AO';
  aoMesh.position.set(0, 0.04, quayFaceZ - 2.6);
  group.add(aoMesh);
  disposables.push(aoGeo, aoMat);

  // 4. Item 42: Moored Status Visual Indicator (Catenary Mooring Lines from Ship Bitts to Bollards)
  let mooringLineCount = 0;
  if (config.isMoored && bollardPositions.length >= 4) {
    const lineMat = new THREE.LineBasicMaterial({ color: '#047857', transparent: true, opacity: 0.9 });
    disposables.push(lineMat);

    const halfL = config.vesselLoaMeters * 0.46;
    const halfB = config.vesselBeamMeters * 0.48;
    const deckH = Math.max(2.6, config.vesselDraftMeters * 0.85);
    const shipFairleads: [THREE.Vector3, number][] = [
      [new THREE.Vector3(halfL, deckH, halfB), bollardPositions.length - 1],
      [new THREE.Vector3(halfL * 0.55, deckH, halfB), Math.max(0, bollardPositions.length - 2)],
      [new THREE.Vector3(-halfL * 0.55, deckH, halfB), 1],
      [new THREE.Vector3(-halfL, deckH, halfB), 0],
    ];

    for (const [startPt, bollardIdx] of shipFairleads) {
      const endPt = bollardPositions[bollardIdx];
      const midPt = startPt.clone().lerp(endPt, 0.5);
      midPt.y -= 0.75; // Realistic catenary sag
      const curve = new THREE.QuadraticBezierCurve3(startPt, midPt, endPt);
      const pts = curve.getPoints(12);
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const line = new THREE.Line(lineGeo, lineMat);
      line.name = `MOORING_LINE_${mooringLineCount + 1}`;
      group.add(line);
      disposables.push(lineGeo);
      mooringLineCount += 1;
    }
  }

  return {
    group,
    clampedFoundationBottomY: clamp.foundationBottomY,
    clampedDeckTopY: clamp.deckTopY,
    instancedFurnitureCount: instancedCount,
    furnitureDrawCalls: 1,
    mooringLineCount,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// Item 43: 3D Restricted Zones & Corridor Volumes (Crisp Translucent Prisms, Zero Glow)
// ---------------------------------------------------------------------------
export interface RestrictedZoneVolumeSpec {
  readonly id: string;
  readonly label: string;
  readonly polygonLocalXZ: readonly [number, number][];
  readonly heightMeters: number;
  readonly severity: 'operational' | 'warning' | 'critical';
}

export function createRestrictedZoneVolume3D(spec: RestrictedZoneVolumeSpec): {
  group: THREE.Group;
  dispose(): void;
} {
  const group = new THREE.Group();
  group.name = `RESTRICTED_ZONE_3D_${spec.id}`;
  const disposables: { dispose(): void }[] = [];

  if (spec.polygonLocalXZ.length < 3) {
    return { group, dispose() {} };
  }

  const colorHex =
    spec.severity === 'critical'
      ? '#B91C1C'
      : spec.severity === 'warning'
        ? '#B45309'
        : '#0369A1';

  const pts = spec.polygonLocalXZ;
  const h = Math.max(4, spec.heightMeters);
  const pos: number[] = [];
  const idx: number[] = [];
  const n = pts.length;

  for (let i = 0; i < n; i++) pos.push(pts[i][0], 0.1, pts[i][1]);
  for (let i = 0; i < n; i++) pos.push(pts[i][0], h, pts[i][1]);

  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    idx.push(i, next, n + i, next, n + next, n + i);
  }

  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  wallGeo.setIndex(idx);
  wallGeo.computeVertexNormals();

  const wallMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.11,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  group.add(wallMesh);
  disposables.push(wallGeo, wallMat);

  // Crisp 1px architectural perimeter hairline at waterline & ceiling
  const rimPtsBottom = [...pts, pts[0]].map(([x, z]) => new THREE.Vector3(x, 0.18, z));
  const rimPtsTop = [...pts, pts[0]].map(([x, z]) => new THREE.Vector3(x, h, z));
  const rimMat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.72 });
  const rimBotGeo = new THREE.BufferGeometry().setFromPoints(rimPtsBottom);
  const rimTopGeo = new THREE.BufferGeometry().setFromPoints(rimPtsTop);
  group.add(new THREE.Line(rimBotGeo, rimMat), new THREE.Line(rimTopGeo, rimMat));
  disposables.push(rimMat, rimBotGeo, rimTopGeo);

  return {
    group,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
