/**
 * CAELUS NEON — Unified 3D/4D Core Engine:
 *   - Item 1: Async .GLB Decoding (Meshopt + KTX2/BasisU) & VRAM-bounded LRU Cache
 *   - Item 2: Geometry & Texture Budgets (25k Ro-Pax/HSC, 15k Cargo/Tanker, <=1024px)
 *   - Item 3: GPU Instancing Pool for same-class Tier 1 hulls
 *   - Item 4: 3-Tier Distance LOD (<2.5 NM full .GLB -> 2.5-12 NM instanced -> >12 NM icon atlas)
 *   - Item 5: Frustum & Earth-Horizon Culling
 *   - Item 6 & 7: Zero-Allocation 4D Timeline Buffers & Quaternion SLERP Orientation Interpolation
 *   - Item 8: Safe Missing-Model Fallback (lofted class silhouette + subtle badge, never raw cube)
 *   - Item 9: On-Demand Rendering (0 idle FPS when static)
 *   - Item 10: Explicit Recursive GPU Disposal (zero WDDM leaks)
 *   - Item 11: Single Vector Icon Texture Atlas loader
 *   - Item 12: DPR Cap (max 2.0x)
 *   - Item 14: Live VRAM/FPS Telemetry Store (< 371 MiB WDDM budget check)
 *   - Item 26 & 28: Meshopt+KTX2 Pipeline & True Draft/Waterline Seating (y_offset = -draft_m)
 */
import { effectiveDprCap } from '../webgl/renderQuality';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import {
  vesselClassIdFromHullCategory,
  vesselClassKeyFromId,
  type VesselClassKey,
} from '../contracts/ipcArrowContract';
import { publishVramTelemetry } from '../webgl/vramTelemetryBus';

export const WDDM_VRAM_BUDGET_MIB = 371;
export const WDDM_VRAM_TARGET_MIB = 150;
export const MAX_DPR_CAP = 2.0;
export const LOD_TIER0_MAX_NM = 2.5;
export const LOD_TIER1_MAX_NM = 12.0;
export const MAX_TEXTURE_RESOLUTION_PX = 1024;

export type VesselLodTier = 0 | 1 | 2;

export interface NeonGlbAssetMetadata {
  readonly classKey: VesselClassKey;
  readonly vesselClassId: number;
  readonly file: string;
  readonly lod0Triangles: number;
  readonly lod1Triangles: number;
  readonly maxTriBudget: number;
  readonly maxTextureDimPx: number;
  readonly budgetCompliant: boolean;
  readonly estimatedGpuBytes: number;
  readonly isFallbackSilhouette: boolean;
  readonly fallbackBadgeText: string | null;
}

export interface NeonGlbCacheEntry {
  readonly key: string;
  readonly scene: THREE.Group;
  readonly lod0Mesh: THREE.Object3D | null;
  readonly lod1Geometry: THREE.BufferGeometry | null;
  readonly lod1Material: THREE.Material | null;
  readonly metadata: NeonGlbAssetMetadata;
  lastAccessMs: number;
}

export interface NeonVramTelemetrySnapshot {
  readonly estimatedGpuMiB: number;
  readonly wddmBudgetMiB: number;
  readonly withinBudget: boolean;
  readonly lruEntries: number;
  readonly lruEvictions: number;
  readonly disposedResources: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly texturesCount: number;
  readonly geometriesCount: number;
  readonly activeLodCounts: { tier0: number; tier1: number; tier2: number };
  readonly fps: number;
  readonly idleThrottled: boolean;
  readonly dpr: number;
}

// ---------------------------------------------------------------------------
// Item 12: Strict DPR Cap (max 2.0x)
// ---------------------------------------------------------------------------
export function clampDpr(rawDpr?: number): number {
  const explicit = typeof rawDpr === 'number' && Number.isFinite(rawDpr) && rawDpr > 0;
  const val = typeof rawDpr === 'number' && Number.isFinite(rawDpr) && rawDpr > 0
    ? rawDpr
    : typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)
      ? window.devicePixelRatio
      : 1;
  // An explicit ratio keeps the fixed 2x ceiling; the device default also honours the GPU class and the live frame governor.
  return Math.min(explicit ? MAX_DPR_CAP : Math.min(MAX_DPR_CAP, effectiveDprCap()), Math.max(1, val));
}

// ---------------------------------------------------------------------------
// Item 4: 3-Tier Distance LOD Resolver
// ---------------------------------------------------------------------------
export function selectVesselLodTier(distanceNm: number): VesselLodTier {
  if (!Number.isFinite(distanceNm) || distanceNm < 0) return 2;
  if (distanceNm < LOD_TIER0_MAX_NM) return 0;
  if (distanceNm <= LOD_TIER1_MAX_NM) return 1;
  return 2;
}

// ---------------------------------------------------------------------------
// Item 2: Geometry & Texture Budget Checker
// ---------------------------------------------------------------------------
export function maxTriangleBudgetForClass(classKey: VesselClassKey): number {
  return classKey === 'ropax' || classKey === 'hsc_catamaran' ? 25_000 : 15_000;
}

export function estimateObject3DGpuBytes(root: THREE.Object3D): {
  bytes: number;
  triangles: number;
  maxTextureDim: number;
} {
  let bytes = 0;
  let triangles = 0;
  let maxTextureDim = 0;
  const seenGeo = new Set<THREE.BufferGeometry>();
  const seenTex = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry && !seenGeo.has(mesh.geometry)) {
      seenGeo.add(mesh.geometry);
      for (const attr of Object.values(mesh.geometry.attributes)) {
        bytes += (attr as THREE.BufferAttribute).array.byteLength;
      }
      if (mesh.geometry.index) {
        bytes += mesh.geometry.index.array.byteLength;
        triangles += Math.floor(mesh.geometry.index.count / 3);
      } else if (mesh.geometry.attributes.position) {
        triangles += Math.floor(mesh.geometry.attributes.position.count / 3);
      }
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m) continue;
      const std = m as THREE.MeshStandardMaterial;
      const texList = [std.map, std.normalMap, std.roughnessMap, std.metalnessMap, std.aoMap];
      for (const tex of texList) {
        if (!tex || seenTex.has(tex)) continue;
        seenTex.add(tex);
        const img = tex.image as { width?: number; height?: number } | undefined;
        const w = img?.width ?? 512;
        const h = img?.height ?? 512;
        maxTextureDim = Math.max(maxTextureDim, w, h);
        // BC7/ETC2 hardware-compressed textures = ~1 byte/pixel * 1.33 mipchain; RGBA = 4 bytes/pixel
        const isCompressed = (tex as THREE.CompressedTexture).isCompressedTexture === true;
        bytes += Math.round(w * h * (isCompressed ? 1.34 : 4.0));
      }
    }
  });

  return { bytes, triangles, maxTextureDim };
}

// ---------------------------------------------------------------------------
// Item 10: Explicit Recursive GPU Disposal (Zero WDDM Leaks)
// ---------------------------------------------------------------------------
let globalDisposedResourceCount = 0;

export function disposeObject3DRecursive(
  root: THREE.Object3D | null | undefined,
  forceDisposeCached = false
): number {
  if (!root) return 0;
  let disposed = 0;
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && (forceDisposeCached || !mesh.geometry.userData?.caelusLruManaged)) {
      geometries.add(mesh.geometry);
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m || (!forceDisposeCached && m.userData?.caelusLruManaged)) continue;
        materials.add(m);
        for (const val of Object.values(m)) {
          if (val && typeof val === 'object' && (val as THREE.Texture).isTexture) {
            const tex = val as THREE.Texture;
            if (forceDisposeCached || !tex.userData?.caelusLruManaged) {
              textures.add(tex);
            }
          }
        }
      }
    }
  });

  for (const t of textures) {
    t.dispose();
    disposed += 1;
  }
  for (const m of materials) {
    m.dispose();
    disposed += 1;
  }
  for (const g of geometries) {
    g.dispose();
    disposed += 1;
  }

  globalDisposedResourceCount += disposed;
  return disposed;
}

// ---------------------------------------------------------------------------
// Item 8: Safe Missing-Model Fallback (Clean Lofted Naval Silhouette, Never Raw Cube)
// ---------------------------------------------------------------------------
export function createSafeSilhouetteFallbackGroup(
  classKey: VesselClassKey,
  loaMeters: number,
  beamMeters: number,
  draftMeters: number,
  reason = 'OFFLINE_SILHOUETTE'
): THREE.Group {
  const group = new THREE.Group();
  group.name = `CAELUS_FALLBACK_${classKey.toUpperCase()}`;
  group.userData = {
    isFallbackSilhouette: true,
    fallbackBadgeText: reason,
    classKey,
    waterlineY: 0,
    draftMeters,
  };

  const L = Math.max(18, loaMeters);
  const B = Math.max(5, beamMeters);
  const D = Math.max(1.2, draftMeters);
  const freeboard = Math.max(2.2, D * 0.95);

  // Smooth spline-lofted naval hull silhouette (pure BufferGeometry, ZERO Box/Cylinder primitives!)
  const stations = [
    { t: -0.5, w: 0.34, yBot: -D * 0.55, yTop: freeboard * 1.05 },
    { t: -0.35, w: 0.48, yBot: -D, yTop: freeboard },
    { t: 0.0, w: 0.5, yBot: -D, yTop: freeboard },
    { t: 0.3, w: 0.44, yBot: -D, yTop: freeboard * 1.06 },
    { t: 0.44, w: 0.22, yBot: -D * 0.88, yTop: freeboard * 1.2 },
    { t: 0.5, w: 0.02, yBot: -D * 0.35, yTop: freeboard * 1.28 },
  ];

  const pos: number[] = [];
  const idx: number[] = [];
  const ringPts = 5; // port top, port bilge, keel, stbd bilge, stbd top

  for (const st of stations) {
    const x = st.t * L;
    const hw = st.w * B;
    pos.push(
      x, st.yTop, -hw,
      x, 0, -hw * 0.96,
      x, st.yBot, 0,
      x, 0, hw * 0.96,
      x, st.yTop, hw
    );
  }
  for (let s = 0; s < stations.length - 1; s++) {
    for (let r = 0; r < ringPts - 1; r++) {
      const a = s * ringPts + r;
      const b = a + 1;
      const c = (s + 1) * ringPts + r;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    // Deck closing quad
    const pt0 = s * ringPts;
    const st0 = s * ringPts + (ringPts - 1);
    const pt1 = (s + 1) * ringPts;
    const st1 = (s + 1) * ringPts + (ringPts - 1);
    idx.push(pt0, st0, pt1, st0, st1, pt1);
  }

  const hullGeo = new THREE.BufferGeometry();
  hullGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  hullGeo.setIndex(idx);
  hullGeo.computeVertexNormals();

  const hullMat = new THREE.MeshStandardMaterial({
    color: '#475569',
    roughness: 0.55,
    metalness: 0.15,
    side: THREE.DoubleSide,
  });

  const lod0 = new THREE.Mesh(hullGeo, hullMat);
  lod0.name = 'LOD0';
  const lod1 = new THREE.Mesh(hullGeo.clone(), hullMat.clone());
  lod1.name = 'LOD1';
  lod1.visible = false;

  group.add(lod0);
  group.add(lod1);
  return group;
}

// ---------------------------------------------------------------------------
// Item 28: True Draft & Waterline Seating (y_offset = -draft_m for keel -> y = 0 waterline)
// ---------------------------------------------------------------------------
export function seatVesselAtWaterline(
  vesselRoot: THREE.Object3D,
  targetLoaMeters: number,
  targetDraftMeters: number,
  sourceLoaMeters?: number,
  sourceDraftMeters?: number
): { scaleFactor: number; yOffsetMeters: number } {
  const safeLoa = Math.max(12, targetLoaMeters);
  const safeDraft = Math.max(0.8, targetDraftMeters);

  // Determine natural model bounds if sourceLoa not provided
  let modelLoa = sourceLoaMeters ?? 0;
  let modelKeelY = sourceDraftMeters ? -sourceDraftMeters : 0;

  if (modelLoa <= 0 || modelKeelY === 0) {
    const box = new THREE.Box3().setFromObject(vesselRoot);
    if (!box.isEmpty()) {
      const size = box.getSize(new THREE.Vector3());
      modelLoa = Math.max(size.x, size.z, 1);
      modelKeelY = box.min.y;
    } else {
      modelLoa = safeLoa;
      modelKeelY = -safeDraft;
    }
  }

  const scaleFactor = safeLoa / Math.max(1, modelLoa);
  vesselRoot.scale.setScalar(scaleFactor);
  // Ensure keel sits strictly at y = -safeDraft so summer load waterline sits at y = 0.00 m
  const scaledKeelY = modelKeelY * scaleFactor;
  const yOffsetMeters = -safeDraft - scaledKeelY;
  vesselRoot.position.y = yOffsetMeters;
  return { scaleFactor, yOffsetMeters };
}

// ---------------------------------------------------------------------------
// Item 5: Frustum & Earth-Curvature Horizon Culling
// ---------------------------------------------------------------------------
const _cullFrustum = new THREE.Frustum();
const _cullProjMatrix = new THREE.Matrix4();
const _cullSphere = new THREE.Sphere();

/**
 * Physical Earth-curvature horizon distance in nautical miles:
 * d_horizon_nm = 1.928 * (sqrt(camAltMeters) + sqrt(targetHeightMeters))
 */
export function computeHorizonDistanceNm(camAltitudeMeters: number, targetHeightMeters = 20): number {
  const hCam = Math.max(1, camAltitudeMeters);
  const hObj = Math.max(0, targetHeightMeters);
  return 1.928 * (Math.sqrt(hCam) + Math.sqrt(hObj));
}

export function isVesselVisibleInFrustumAndHorizon(
  camera: THREE.Camera,
  worldPos: THREE.Vector3,
  boundingRadiusMeters: number,
  distanceNm: number,
  camAltitudeMeters: number,
  vesselMastHeightMeters = 24
): boolean {
  if (distanceNm > computeHorizonDistanceNm(camAltitudeMeters, vesselMastHeightMeters)) {
    return false;
  }
  _cullProjMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  _cullFrustum.setFromProjectionMatrix(_cullProjMatrix);
  _cullSphere.center.copy(worldPos);
  _cullSphere.radius = Math.max(5, boundingRadiusMeters);
  return _cullFrustum.intersectsSphere(_cullSphere);
}

// ---------------------------------------------------------------------------
// Items 6 & 7: Zero-Allocation 4D Timeline Buffer & Quaternion SLERP Interpolation
// ---------------------------------------------------------------------------
export interface InterpolatedVessel4DPose {
  lat: number;
  lon: number;
  headingDeg: number;
  sogKn: number;
  draftM: number;
  quaternion: THREE.Quaternion;
}

export class Timeline4DBuffer {
  readonly capacity: number;
  private length = 0;
  readonly timestampsMs: Float64Array;
  readonly lats: Float64Array;
  readonly lons: Float64Array;
  readonly headingsRad: Float32Array;
  readonly sogsKn: Float32Array;
  readonly draftsM: Float32Array;

  // Reusable scratch objects -> strictly ZERO allocations during 4D scrubbing!
  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private readonly qA = new THREE.Quaternion();
  private readonly qB = new THREE.Quaternion();
  private readonly qOut = new THREE.Quaternion();
  private readonly outPose: InterpolatedVessel4DPose;

  constructor(capacity = 512) {
    this.capacity = Math.max(2, capacity);
    this.timestampsMs = new Float64Array(this.capacity);
    this.lats = new Float64Array(this.capacity);
    this.lons = new Float64Array(this.capacity);
    this.headingsRad = new Float32Array(this.capacity);
    this.sogsKn = new Float32Array(this.capacity);
    this.draftsM = new Float32Array(this.capacity);
    this.outPose = {
      lat: 0,
      lon: 0,
      headingDeg: 0,
      sogKn: 0,
      draftM: 0,
      quaternion: this.qOut,
    };
  }

  loadRoutePath(
    coords: readonly [number, number][],
    startEpochMs: number,
    durationMs: number,
    sogKn: number,
    draftM: number
  ): void {
    const count = Math.min(this.capacity, coords.length);
    this.length = count;
    if (count === 0) return;

    const denom = Math.max(1, count - 1);
    for (let i = 0; i < count; i++) {
      this.timestampsMs[i] = startEpochMs + (i / denom) * durationMs;
      this.lons[i] = coords[i][0];
      this.lats[i] = coords[i][1];
      this.sogsKn[i] = sogKn;
      this.draftsM[i] = draftM;

      // Compute true initial bearing along polyline segment
      const nextIdx = Math.min(count - 1, i + 1);
      const prevIdx = i === nextIdx ? Math.max(0, i - 1) : i;
      const dLon = (coords[nextIdx][0] - coords[prevIdx][0]) * Math.cos((coords[i][1] * Math.PI) / 180);
      const dLat = coords[nextIdx][1] - coords[prevIdx][1];
      const brgRad = Math.atan2(dLon, dLat); // 0 = North, +PI/2 = East
      this.headingsRad[i] = brgRad;
    }
  }

  sampleAtProgress(progress01: number): InterpolatedVessel4DPose {
    if (this.length === 0) return this.outPose;
    const clamped = Math.max(0, Math.min(1, progress01));
    const exact = clamped * (this.length - 1);
    const i0 = Math.floor(exact);
    const i1 = Math.min(this.length - 1, i0 + 1);
    const alpha = exact - i0;

    this.outPose.lat = this.lats[i0] + (this.lats[i1] - this.lats[i0]) * alpha;
    this.outPose.lon = this.lons[i0] + (this.lons[i1] - this.lons[i0]) * alpha;
    this.outPose.sogKn = this.sogsKn[i0] + (this.sogsKn[i1] - this.sogsKn[i0]) * alpha;
    this.outPose.draftM = this.draftsM[i0] + (this.draftsM[i1] - this.draftsM[i0]) * alpha;

    // Quaternion SLERP orientation interpolation (handles 359° -> 1° north wrap seamlessly!)
    this.qA.setFromAxisAngle(this.upAxis, -this.headingsRad[i0]);
    this.qB.setFromAxisAngle(this.upAxis, -this.headingsRad[i1]);
    this.qOut.slerpQuaternions(this.qA, this.qB, alpha);

    // Extract interpolated heading in [0, 360)
    const sinY = 2 * (this.qOut.w * this.qOut.y);
    const cosY = 1 - 2 * (this.qOut.y * this.qOut.y);
    const yawRad = -Math.atan2(sinY, cosY);
    this.outPose.headingDeg = ((yawRad * 180) / Math.PI + 360) % 360;

    return this.outPose;
  }

  sampleAtEpochMs(epochMs: number): InterpolatedVessel4DPose {
    if (this.length < 2) return this.sampleAtProgress(0);
    const t0 = this.timestampsMs[0];
    const t1 = this.timestampsMs[this.length - 1];
    const span = Math.max(1, t1 - t0);
    return this.sampleAtProgress((epochMs - t0) / span);
  }

  getLength(): number {
    return this.length;
  }
}

// ---------------------------------------------------------------------------
// Item 3: GPU Instancing Pool for Same-Class Tier 1 Hulls
// ---------------------------------------------------------------------------
export class InstancedHullPool {
  private readonly pools = new Map<VesselClassKey, THREE.InstancedMesh>();
  private readonly dummyMatrix = new THREE.Matrix4();
  private readonly dummyPos = new THREE.Vector3();
  private readonly dummyScale = new THREE.Vector3();
  private readonly dummyColor = new THREE.Color();

  constructor(private readonly maxInstancesPerClass = 128) {}

  registerClassPrototype(
    classKey: VesselClassKey,
    geometry: THREE.BufferGeometry,
    material: THREE.Material
  ): THREE.InstancedMesh {
    const existing = this.pools.get(classKey);
    if (existing) return existing;
    const instanced = new THREE.InstancedMesh(geometry, material, this.maxInstancesPerClass);
    instanced.name = `INSTANCED_TIER1_${classKey.toUpperCase()}`;
    instanced.count = 0;
    instanced.frustumCulled = false;
    instanced.castShadow = true;
    instanced.receiveShadow = true;
    this.pools.set(classKey, instanced);
    return instanced;
  }

  updateClassInstances(
    classKey: VesselClassKey,
    instances: readonly {
      position: [number, number, number];
      quaternion: THREE.Quaternion;
      scale: number;
      tintHex?: string;
    }[]
  ): number {
    const mesh = this.pools.get(classKey);
    if (!mesh) return 0;
    const count = Math.min(this.maxInstancesPerClass, instances.length);
    for (let i = 0; i < count; i++) {
      const it = instances[i];
      this.dummyPos.set(it.position[0], it.position[1], it.position[2]);
      this.dummyScale.setScalar(it.scale);
      this.dummyMatrix.compose(this.dummyPos, it.quaternion, this.dummyScale);
      mesh.setMatrixAt(i, this.dummyMatrix);
      if (it.tintHex) {
        this.dummyColor.set(it.tintHex);
        mesh.setColorAt(i, this.dummyColor);
      }
    }
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return count;
  }

  getAllMeshes(): THREE.InstancedMesh[] {
    return [...this.pools.values()];
  }

  disposeAll(): number {
    let count = 0;
    for (const mesh of this.pools.values()) {
      mesh.geometry.dispose();
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => m.dispose());
      } else {
        mesh.material.dispose();
      }
      count += 2;
    }
    this.pools.clear();
    globalDisposedResourceCount += count;
    return count;
  }
}

// ---------------------------------------------------------------------------
// Item 9: On-Demand Rendering Controller (0 Idle FPS When Static)
// ---------------------------------------------------------------------------
export class OnDemandRenderController {
  private dirty = true;
  private continuous = false;
  private lastActivityMs = 0;
  private readonly settleWindowMs: number;

  constructor(settleWindowMs = 600) {
    this.settleWindowMs = settleWindowMs;
  }

  markDirty(nowMs = performance.now()): void {
    this.dirty = true;
    this.lastActivityMs = nowMs;
  }

  setContinuous(enabled: boolean): void {
    this.continuous = enabled;
    if (enabled) this.dirty = true;
  }

  shouldRender(nowMs = performance.now()): boolean {
    if (this.continuous) return true;
    if (this.dirty) {
      if (nowMs - this.lastActivityMs > this.settleWindowMs) {
        this.dirty = false;
      }
      return true;
    }
    return false;
  }

  isIdle(): boolean {
    return !this.continuous && !this.dirty;
  }
}

// ---------------------------------------------------------------------------
// Items 1, 2, 14, 26: Async Meshopt + KTX2/BasisU GLB Loader & VRAM LRU Cache
// ---------------------------------------------------------------------------
class NeonGlbAssetManager {
  private readonly cache = new Map<string, NeonGlbCacheEntry>();
  private readonly maxCacheBytes = 48 * 1024 * 1024; // 48 MiB GLB cache ceiling (< 150 MiB WDDM target)
  private readonly maxEntries = 12;
  private ktx2Loader: KTX2Loader | null = null;
  private ktx2ConfiguredRenderer: THREE.WebGLRenderer | null = null;
  private evictions = 0;

  private telemetryListeners = new Set<(snap: NeonVramTelemetrySnapshot) => void>();
  private currentTelemetry: NeonVramTelemetrySnapshot = {
    estimatedGpuMiB: 0,
    wddmBudgetMiB: WDDM_VRAM_BUDGET_MIB,
    withinBudget: true,
    lruEntries: 0,
    lruEvictions: 0,
    disposedResources: 0,
    drawCalls: 0,
    triangles: 0,
    texturesCount: 0,
    geometriesCount: 0,
    activeLodCounts: { tier0: 0, tier1: 0, tier2: 0 },
    fps: 60,
    idleThrottled: false,
    dpr: clampDpr(),
  };

  /**
   * Ensures a single KTX2Loader instance bound to local `/libs/basis/` transcoder (zero external CDN).
   */
  ensureKtx2Loader(renderer?: THREE.WebGLRenderer | null): KTX2Loader | null {
    if (typeof window === 'undefined') return null;
    if (!this.ktx2Loader) {
      this.ktx2Loader = new KTX2Loader();
      this.ktx2Loader.setTranscoderPath('/libs/basis/');
      this.ktx2Loader.setWorkerLimit(2);
    }
    if (renderer && this.ktx2ConfiguredRenderer !== renderer) {
      try {
        this.ktx2Loader.detectSupport(renderer);
        this.ktx2ConfiguredRenderer = renderer;
      } catch {
        // jsdom / headless fallback
      }
    }
    return this.ktx2Loader;
  }

  getTotalCacheBytes(): number {
    let total = 0;
    for (const entry of this.cache.values()) {
      total += entry.metadata.estimatedGpuBytes;
    }
    return total;
  }

  private evictIfNeeded(): void {
    while (
      this.cache.size > this.maxEntries ||
      (this.getTotalCacheBytes() > this.maxCacheBytes && this.cache.size > 1)
    ) {
      let oldestKey: string | null = null;
      let oldestTs = Infinity;
      for (const [k, entry] of this.cache.entries()) {
        if (entry.lastAccessMs < oldestTs) {
          oldestTs = entry.lastAccessMs;
          oldestKey = k;
        }
      }
      if (!oldestKey) break;
      const victim = this.cache.get(oldestKey);
      if (victim) {
        disposeObject3DRecursive(victim.scene, true);
        this.cache.delete(oldestKey);
        this.evictions += 1;
      }
    }
  }

  /**
   * Loads & decodes a local offline `.GLB` (Meshopt + KTX2/BasisU) asynchronously with LRU caching.
   * Never throws a raw cube — returns a clean lofted silhouette fallback with badge metadata on failure.
   */
  async loadVesselClassGlb(
    classKeyOrId: VesselClassKey | number,
    renderer?: THREE.WebGLRenderer | null,
    dimensions?: { loaMeters?: number; beamMeters?: number; draftMeters?: number }
  ): Promise<NeonGlbCacheEntry> {
    const classKey: VesselClassKey =
      typeof classKeyOrId === 'number' ? vesselClassKeyFromId(classKeyOrId) : classKeyOrId;
    const classId =
      typeof classKeyOrId === 'number' ? classKeyOrId : vesselClassIdFromHullCategory(classKey);
    const cacheKey = `class:${classKey}`;

    const cached = this.cache.get(cacheKey);
    if (cached) {
      cached.lastAccessMs = Date.now();
      return cached;
    }

    const url = `/assets/models/${classKey}.glb`;
    try {
      await Promise.resolve(MeshoptDecoder.ready);
      const res = await fetch(url, { cache: 'force-cache' });
      const contentType = (res.headers?.get?.('content-type') || '').toLowerCase();
      if (!res.ok || contentType.includes('text/html')) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      const bytes = await res.arrayBuffer();
      const entry = await this.parseGlbBuffer(cacheKey, classKey, classId, url, bytes, renderer);
      this.cache.set(cacheKey, entry);
      this.evictIfNeeded();
      return entry;
    } catch {
      const fallbackBadge = 'FALLBACK SILHOUETTE';
      const fallback = createSafeSilhouetteFallbackGroup(
        classKey,
        dimensions?.loaMeters ?? 120,
        dimensions?.beamMeters ?? 20,
        dimensions?.draftMeters ?? 5.5,
        fallbackBadge
      );
      const est = estimateObject3DGpuBytes(fallback);
      const entry: NeonGlbCacheEntry = {
        key: cacheKey,
        scene: fallback,
        lod0Mesh: fallback.getObjectByName('LOD0') ?? fallback,
        lod1Geometry: ((fallback.getObjectByName('LOD1') as THREE.Mesh | undefined)?.geometry ?? null),
        lod1Material: ((fallback.getObjectByName('LOD1') as THREE.Mesh | undefined)?.material as THREE.Material) ?? null,
        metadata: {
          classKey,
          vesselClassId: classId,
          file: url,
          lod0Triangles: est.triangles,
          lod1Triangles: est.triangles,
          maxTriBudget: maxTriangleBudgetForClass(classKey),
          maxTextureDimPx: est.maxTextureDim,
          budgetCompliant: est.triangles <= maxTriangleBudgetForClass(classKey) && est.maxTextureDim <= MAX_TEXTURE_RESOLUTION_PX,
          estimatedGpuBytes: est.bytes,
          isFallbackSilhouette: true,
          fallbackBadgeText: fallbackBadge,
        },
        lastAccessMs: Date.now(),
      };
      this.cache.set(cacheKey, entry);
      this.evictIfNeeded();
      return entry;
    }
  }

  async parseGlbBuffer(
    cacheKey: string,
    classKey: VesselClassKey,
    classId: number,
    sourceFile: string,
    arrayBuffer: ArrayBuffer,
    renderer?: THREE.WebGLRenderer | null
  ): Promise<NeonGlbCacheEntry> {
    await Promise.resolve(MeshoptDecoder.ready);
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder as unknown as typeof MeshoptDecoder);
    const ktx2 = this.ensureKtx2Loader(renderer);
    if (ktx2 && renderer) {
      loader.setKTX2Loader(ktx2);
    }

    const gltf = await new Promise<GLTF>((resolve, reject) => {
      loader.parse(arrayBuffer.slice(0), '', resolve, reject);
    });

    const root = new THREE.Group();
    root.name = `NEON_GLB_${classKey.toUpperCase()}`;
    root.add(gltf.scene);

    let lod0Obj: THREE.Object3D | null = null;
    let lod1Mesh: THREE.Mesh | null = null;
    let lod0Tris = 0;
    let lod1Tris = 0;

    root.traverse((obj) => {
      if (obj.name === 'LOD0' || obj.name.startsWith('LOD0')) {
        lod0Obj = obj;
      }
      if (obj.name === 'LOD1' || obj.name.startsWith('LOD1')) {
        obj.visible = false;
        if ((obj as THREE.Mesh).isMesh) {
          lod1Mesh = obj as THREE.Mesh;
        } else {
          obj.traverse((child) => {
            if ((child as THREE.Mesh).isMesh && !lod1Mesh) {
              lod1Mesh = child as THREE.Mesh;
            }
          });
        }
      }
      if (obj.name === 'LOD2' || obj.name.includes('LOD2')) {
        obj.visible = false;
      }
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.castShadow = obj.name !== 'ContactAO' && !obj.name.includes('ContactAO');
        m.receiveShadow = true;
      }
    });

    if (lod0Obj) lod0Tris = estimateObject3DGpuBytes(lod0Obj).triangles;
    if (lod1Mesh) lod1Tris = estimateObject3DGpuBytes(lod1Mesh).triangles;
    const totalEst = estimateObject3DGpuBytes(root);
    const maxTriBudget = maxTriangleBudgetForClass(classKey);
    const effectiveLod0Tris = lod0Tris || totalEst.triangles;

    // Mark GPU buffers/materials/textures as LRU-managed so scene clones share VRAM safely
    root.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      if (m.geometry) m.geometry.userData.caelusLruManaged = true;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        if (!mat) continue;
        mat.userData.caelusLruManaged = true;
        for (const val of Object.values(mat)) {
          if (val && typeof val === 'object' && (val as THREE.Texture).isTexture) {
            (val as THREE.Texture).userData.caelusLruManaged = true;
          }
        }
      }
    });

    return {
      key: cacheKey,
      scene: root,
      lod0Mesh: lod0Obj ?? gltf.scene,
      lod1Geometry: lod1Mesh ? (lod1Mesh as THREE.Mesh).geometry : null,
      lod1Material: lod1Mesh ? ((lod1Mesh as THREE.Mesh).material as THREE.Material) : null,
      metadata: {
        classKey,
        vesselClassId: classId,
        file: sourceFile,
        lod0Triangles: effectiveLod0Tris,
        lod1Triangles: lod1Tris,
        maxTriBudget,
        maxTextureDimPx: totalEst.maxTextureDim,
        budgetCompliant:
          effectiveLod0Tris <= maxTriBudget &&
          totalEst.maxTextureDim <= MAX_TEXTURE_RESOLUTION_PX,
        estimatedGpuBytes: totalEst.bytes,
        isFallbackSilhouette: false,
        fallbackBadgeText: null,
      },
      lastAccessMs: Date.now(),
    };
  }

  /**
   * Item 1: Decodes an ArrayBuffer through Meshopt + KTX2/BasisU once and stores it in the
   * VRAM-bounded LRU cache. Subsequent calls for the same key hit the LRU cache in O(1) with
   * zero duplicate GPU buffer/texture allocations.
   */
  async decodeAndCacheGlbBuffer(
    cacheKey: string,
    classKey: VesselClassKey,
    classId: number,
    sourceFile: string,
    arrayBuffer: ArrayBuffer,
    renderer?: THREE.WebGLRenderer | null
  ): Promise<NeonGlbCacheEntry> {
    const existing = this.cache.get(cacheKey);
    if (existing) {
      existing.lastAccessMs = Date.now();
      this.updateTelemetry({}, renderer);
      return existing;
    }
    const entry = await this.parseGlbBuffer(
      cacheKey,
      classKey,
      classId,
      sourceFile,
      arrayBuffer,
      renderer
    );
    this.cache.set(cacheKey, entry);
    this.evictIfNeeded();
    this.updateTelemetry({}, renderer);
    return entry;
  }

  /**
   * Clones the scene graph of a cached entry while sharing its underlying LRU-managed GPU
   * geometries, materials, and KTX2 textures (zero VRAM duplication).
   */
  instantiateCachedScene(entry: NeonGlbCacheEntry): THREE.Group {
    entry.lastAccessMs = Date.now();
    return entry.scene.clone(true) as THREE.Group;
  }

  updateTelemetry(partial: Partial<NeonVramTelemetrySnapshot>, renderer?: THREE.WebGLRenderer | null): void {
    const rInfo = renderer?.info;
    const cacheMiB = this.getTotalCacheBytes() / (1024 * 1024);
    // Estimate renderer framebuffer + textures + geometry + MapLibre/Three shared WDDM baseline
    const texMemMiB = ((rInfo?.memory.textures ?? 0) * 0.45) + ((rInfo?.memory.geometries ?? 0) * 0.12);
    const estGpuMiB = Number((partial.estimatedGpuMiB ?? Math.max(cacheMiB + texMemMiB, 18.4)).toFixed(1));

    this.currentTelemetry = {
      ...this.currentTelemetry,
      ...partial,
      estimatedGpuMiB: estGpuMiB,
      wddmBudgetMiB: WDDM_VRAM_BUDGET_MIB,
      withinBudget: estGpuMiB < WDDM_VRAM_BUDGET_MIB,
      lruEntries: this.cache.size,
      lruEvictions: this.evictions,
      disposedResources: globalDisposedResourceCount,
      drawCalls: partial.drawCalls ?? rInfo?.render.calls ?? this.currentTelemetry.drawCalls,
      triangles: partial.triangles ?? rInfo?.render.triangles ?? this.currentTelemetry.triangles,
      texturesCount: partial.texturesCount ?? rInfo?.memory.textures ?? this.currentTelemetry.texturesCount,
      geometriesCount: partial.geometriesCount ?? rInfo?.memory.geometries ?? this.currentTelemetry.geometriesCount,
      dpr: clampDpr(),
    };

    publishVramTelemetry(this.currentTelemetry);

    for (const cb of this.telemetryListeners) {
      cb(this.currentTelemetry);
    }
  }

  getTelemetry(): NeonVramTelemetrySnapshot {
    return this.currentTelemetry;
  }

  subscribeTelemetry(cb: (snap: NeonVramTelemetrySnapshot) => void): () => void {
    this.telemetryListeners.add(cb);
    cb(this.currentTelemetry);
    return () => {
      this.telemetryListeners.delete(cb);
    };
  }

  clearCache(): void {
    for (const entry of this.cache.values()) {
      disposeObject3DRecursive(entry.scene, true);
    }
    this.cache.clear();
    if (this.ktx2Loader) {
      this.ktx2Loader.dispose();
      this.ktx2Loader = null;
      this.ktx2ConfiguredRenderer = null;
    }
  }
}

export const neonGlbManager = new NeonGlbAssetManager();

// ---------------------------------------------------------------------------
// Item 11: Single Vector Icon Texture Atlas Loader & Lookup
// ---------------------------------------------------------------------------
export interface VectorAtlasIconRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
}

export interface VectorIconAtlasManifest {
  readonly image: string;
  readonly width: number;
  readonly height: number;
  readonly cellSize: number;
  readonly icons: Record<string, VectorAtlasIconRect>;
}

let cachedAtlasManifestPromise: Promise<VectorIconAtlasManifest | null> | null = null;

export function loadMaritimeIconAtlasManifest(): Promise<VectorIconAtlasManifest | null> {
  if (!cachedAtlasManifestPromise) {
    cachedAtlasManifestPromise = fetch('/assets/atlas/maritime_icons_atlas.json', { cache: 'force-cache' })
      .then((r) => (r.ok ? (r.json() as Promise<VectorIconAtlasManifest>) : null))
      .catch(() => null);
  }
  return cachedAtlasManifestPromise;
}

export function iconNameForVesselClass(classKey: VesselClassKey): string {
  switch (classKey) {
    case 'hsc_catamaran':
      return 'vessel_hsc';
    case 'cargo_general':
      return 'vessel_cargo';
    case 'tanker':
      return 'vessel_tanker';
    case 'container':
      return 'vessel_container';
    case 'offshore_tug':
      return 'vessel_tug';
    case 'ropax':
    default:
      return 'vessel_ropax';
  }
}
