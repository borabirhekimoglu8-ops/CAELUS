import type { VesselClassKey } from '../contracts/ipcArrowContract';

export const LOD_TIER0_MAX_NM = 2.5;
export const LOD_TIER1_MAX_NM = 12.0;

export type VesselLodTier = 0 | 1 | 2;

export function selectVesselLodTier(distanceNm: number): VesselLodTier {
  if (!Number.isFinite(distanceNm) || distanceNm < 0) return 2;
  if (distanceNm < LOD_TIER0_MAX_NM) return 0;
  if (distanceNm <= LOD_TIER1_MAX_NM) return 1;
  return 2;
}

/**
 * Physical Earth-curvature horizon distance in nautical miles:
 * d_horizon_nm = 1.928 * (sqrt(camAltMeters) + sqrt(targetHeightMeters))
 */
export function computeHorizonDistanceNm(camAltitudeMeters: number, targetHeightMeters = 20): number {
  const hCam = Math.max(1, camAltitudeMeters);
  const hObj = Math.max(0, targetHeightMeters);
  return 1.928 * (Math.sqrt(hCam) + Math.sqrt(hObj));
}

export interface RoutePose4D {
  lat: number;
  lon: number;
  headingDeg: number;
  sogKn: number;
  draftM: number;
}

/**
 * Zero-allocation 4D route timeline buffer without Three.js dependency,
 * using shortest-arc angular interpolation across 359° -> 1° north wrap.
 */
export class RouteTimeline4DBuffer {
  readonly capacity: number;
  private length = 0;
  readonly timestampsMs: Float64Array;
  readonly lats: Float64Array;
  readonly lons: Float64Array;
  readonly headingsRad: Float32Array;
  readonly sogsKn: Float32Array;
  readonly draftsM: Float32Array;
  private readonly outPose: RoutePose4D = {
    lat: 0,
    lon: 0,
    headingDeg: 0,
    sogKn: 0,
    draftM: 0,
  };

  constructor(capacity = 512) {
    this.capacity = Math.max(2, capacity);
    this.timestampsMs = new Float64Array(this.capacity);
    this.lats = new Float64Array(this.capacity);
    this.lons = new Float64Array(this.capacity);
    this.headingsRad = new Float32Array(this.capacity);
    this.sogsKn = new Float32Array(this.capacity);
    this.draftsM = new Float32Array(this.capacity);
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

      const nextIdx = Math.min(count - 1, i + 1);
      const prevIdx = i === nextIdx ? Math.max(0, i - 1) : i;
      const dLon = (coords[nextIdx][0] - coords[prevIdx][0]) * Math.cos((coords[i][1] * Math.PI) / 180);
      const dLat = coords[nextIdx][1] - coords[prevIdx][1];
      this.headingsRad[i] = Math.atan2(dLon, dLat);
    }
  }

  sampleAtProgress(progress01: number): RoutePose4D {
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

    // Shortest-arc heading interpolation (handles 359° -> 1° north wrap seamlessly)
    const a0 = this.headingsRad[i0];
    let diff = this.headingsRad[i1] - a0;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const yawRad = a0 + diff * alpha;
    this.outPose.headingDeg = ((yawRad * 180) / Math.PI + 360) % 360;

    return this.outPose;
  }

  getLength(): number {
    return this.length;
  }
}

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
      return 'vessel_ropax';
    case 'unknown':
    default:
      return 'vessel_selected';
  }
}
