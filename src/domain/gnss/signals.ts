/**
 * K8 — Pure Deterministic Physics & Geometry Signal Detectors (`S1`, `S2a`, `S2b`, `S2c`, `S3`).
 *
 * Zero ML black boxes, zero synthetic data, zero `Date.now()` / `Math.random()`, zero external deps.
 */
import type { GnssAisObservation, GnssPortAnchor, GnssSignalCode } from './types';

const EARTH_RADIUS_NM = 3440.065;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/** Minimum pair interval (30 s) to eliminate dual-base-station rounding jitter amplification. */
export const MIN_PAIR_DT_SEC = 30;
/** Maximum pair interval (30 min) to ignore AIS receiver coverage gaps. */
export const MAX_PAIR_DT_SEC = 1800;
/** Minimum displacement (1.0 nm) required for S1 implied-speed jump. */
export const MIN_S1_JUMP_DIST_NM = 1.0;
/** Port proximity radius (3.0 nm) for S2a low-speed mooring/shipyard/anchorage exemption. */
export const PORT_EXEMPTION_RADIUS_NM = 3.0;
/** Stacking radius (0.027 nm ≈ 50 m) for S2a point-stacking cluster. */
export const POINT_STACKING_RADIUS_NM = 0.027;

/**
 * Coarse continental interior rings matching `functions/api/v1/network/_plausibility.ts`
 * so ocean-to-inland GNSS spoofing jumps are caught identically in browser, Worker, and batch CLI.
 */
const COARSE_CONTINENTAL_INTERIORS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [
    [29.5, 40.3],
    [35.2, 40.8],
    [41.5, 40.4],
    [43.2, 37.9],
    [37.5, 37.4],
    [32.0, 37.3],
    [29.0, 38.0],
    [28.5, 39.4],
  ],
  [
    [-6.8, 41.8],
    [-1.5, 42.3],
    [-1.1, 39.2],
    [-4.2, 37.8],
    [-6.6, 38.4],
  ],
  [
    [0.4, 48.9],
    [7.8, 49.6],
    [15.5, 50.8],
    [22.0, 50.0],
    [23.5, 44.5],
    [14.5, 46.2],
    [7.4, 45.2],
    [1.0, 44.2],
  ],
  [
    [29.0, 57.5],
    [60.0, 62.5],
    [115.0, 63.0],
    [125.0, 52.0],
    [92.0, 46.0],
    [55.0, 49.0],
    [39.0, 49.5],
    [31.0, 50.5],
  ],
  [
    [38.5, 29.8],
    [46.8, 28.5],
    [52.5, 22.8],
    [47.0, 17.5],
    [42.2, 20.5],
    [39.8, 25.5],
  ],
  [
    [64.0, 44.0],
    [108.0, 43.0],
    [114.0, 33.5],
    [104.0, 26.0],
    [78.0, 24.5],
    [67.0, 32.0],
  ],
  [
    [-6.0, 31.0],
    [28.5, 29.0],
    [35.5, 13.0],
    [35.0, -9.0],
    [28.0, -27.5],
    [18.5, -26.0],
    [16.0, -8.0],
    [12.0, 7.0],
    [-7.0, 12.0],
  ],
  [
    [-118.0, 53.0],
    [-94.0, 53.0],
    [-86.0, 36.0],
    [-101.0, 31.5],
    [-115.5, 36.5],
  ],
  [
    [-71.0, 2.0],
    [-51.0, -4.5],
    [-48.0, -21.0],
    [-64.0, -33.5],
    [-68.0, -18.0],
  ],
  [
    [121.0, -21.5],
    [144.0, -21.0],
    [144.5, -32.5],
    [123.0, -30.5],
  ],
];

export function isPositionOnCoarseInteriorLand(lat: number, lon: number): boolean {
  for (const ring of COARSE_CONTINENTAL_INTERIORS) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]!;
      const [xj, yj] = ring[j]!;
      const hit = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
      if (hit) inside = !inside;
    }
    if (inside) return true;
  }
  return false;
}

export function haversineNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_NM * c;
}

export function initialBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = lat1 * DEG_TO_RAD;
  const p2 = lat2 * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const y = Math.sin(dLon) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * RAD_TO_DEG) % 360 + 360) % 360;
}

export function angularDiffDeg(aDeg: number, bDeg: number): number {
  const diff = Math.abs((((aDeg - bDeg) % 360) + 540) % 360 - 180);
  return diff;
}

export function circularResultantLength(bearingsDeg: readonly number[]): number {
  if (bearingsDeg.length === 0) return 0;
  let sumCos = 0;
  let sumSin = 0;
  for (const deg of bearingsDeg) {
    const rad = deg * DEG_TO_RAD;
    sumCos += Math.cos(rad);
    sumSin += Math.sin(rad);
  }
  return Math.hypot(sumCos, sumSin) / bearingsDeg.length;
}

/**
 * Validates standard sea-going vessel MMSIs (`MID 2..7`).
 * Excludes SAR aircraft (`111xxxxxx` / `shipType 51`), coast stations (`00xxxxxxx`),
 * AtoN (`99xxxxxxx`), aux craft (`98xxxxxxx`), EPIRB/SART (`97xxxxxxx`), and placeholder MMSIs.
 */
export function isCommercialMaritimeMmsi(mmsi: string, shipType?: number | null): boolean {
  if (!/^\d{9}$/.test(mmsi)) return false;
  if (/^(\d)\1{8}$/.test(mmsi)) return false;
  if (mmsi === '123456789' || mmsi === '200000000' || mmsi.endsWith('000000')) return false;
  const first = mmsi[0]!;
  if (first < '2' || first > '7') return false;
  if (shipType === 51) return false;
  return true;
}

/** Standard IMO 7-digit weighted mod-10 checksum (`Verify_IMO`). */
export function hasValidImoChecksum(imo: string | null | undefined): boolean {
  if (!imo) return false;
  const digits = imo.trim().replace(/^IMO\s*/i, '');
  if (!/^\d{7}$/.test(digits) || digits === '0000000') return false;
  let sum = 0;
  for (let i = 0; i < 6; i++) {
    sum += Number(digits[i]) * (7 - i);
  }
  return sum % 10 === Number(digits[6]);
}

/**
 * Class A / commercial vessel guard: prevents 3 noisy recreational Class B transponders (`36, 37`)
 * without IMO numbers from triggering a commercial bridge alert.
 */
export function isVerifiedCommercialVessel(imo?: string | null, shipType?: number | null): boolean {
  if (hasValidImoChecksum(imo)) return true;
  if (typeof shipType !== 'number' || !Number.isFinite(shipType)) return false;
  if (shipType === 36 || shipType === 37 || shipType === 51) return false;
  return shipType >= 30 && shipType <= 89;
}

/** Hull-envelope speed ceiling in knots (`docs/roadmap/k8-gnss-civilian-design.md` §1 S1). */
export function hullMaxSpeedKn(shipType?: number | null): number {
  if (typeof shipType === 'number' && Number.isFinite(shipType)) {
    if ((shipType >= 20 && shipType <= 29) || (shipType >= 40 && shipType <= 49)) {
      return 100; // WIG & High-Speed Craft
    }
    if (
      (shipType >= 60 && shipType <= 89) ||
      shipType === 31 ||
      shipType === 32 ||
      shipType === 52
    ) {
      return 45; // Passenger, Cargo, Tanker, Tug
    }
  }
  return 60;
}

export interface SanitisedFix {
  readonly mmsi: string;
  readonly imo: string | null;
  readonly lat: number;
  readonly lon: number;
  readonly sogKn: number | null;
  readonly cogDeg: number | null;
  readonly navStatus: number | null;
  readonly shipType: number | null;
  readonly tMs: number;
  readonly reportedUtc: string;
  readonly sourceId: string;
  readonly verifiedCommercial: boolean;
}

export function sanitiseObservation(obs: GnssAisObservation): SanitisedFix | null {
  if (!isCommercialMaritimeMmsi(obs.mmsi, obs.shipType)) return null;
  const { lat, lon } = obs;
  if (
    typeof lat !== 'number' ||
    typeof lon !== 'number' ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180 ||
    Math.abs(lat - 91) < 1e-4 ||
    Math.abs(lon - 181) < 1e-4 ||
    (Math.abs(lat) < 1e-4 && Math.abs(lon) < 1e-4)
  ) {
    return null;
  }
  const tMs = Date.parse(obs.reportedUtc);
  if (!Number.isFinite(tMs)) return null;

  // AIS 102.3 kn = "not available"; negative or > 102.2 kn treated as unmeasured reported SOG.
  const rawSog = obs.sogKn;
  const sogKn =
    typeof rawSog === 'number' && Number.isFinite(rawSog) && rawSog >= 0 && rawSog < 102.2
      ? rawSog
      : null;
  // AIS 360.0° = "not available".
  const rawCog = obs.cogDeg;
  const cogDeg =
    typeof rawCog === 'number' && Number.isFinite(rawCog) && rawCog >= 0 && rawCog < 360
      ? rawCog
      : null;

  const navStatus =
    typeof obs.navStatus === 'number' && Number.isFinite(obs.navStatus) ? obs.navStatus : null;
  const shipType =
    typeof obs.shipType === 'number' && Number.isFinite(obs.shipType) ? obs.shipType : null;

  return {
    mmsi: obs.mmsi,
    imo: obs.imo ?? null,
    lat,
    lon,
    sogKn,
    cogDeg,
    navStatus,
    shipType,
    tMs,
    reportedUtc: new Date(tMs).toISOString(),
    sourceId: obs.sourceId || 'unknown',
    verifiedCommercial: isVerifiedCommercialVessel(obs.imo, shipType),
  };
}

/**
 * Detects cloned/pirated duplicate-MMSI collisions ("ping-pong" alternating reports > 100 nm apart
 * returning near the prior position within 30 min) so MMSI collisions never masquerade as GNSS jumps.
 */
export function isPingPongDuplicateMmsi(fixes: readonly SanitisedFix[]): boolean {
  if (fixes.length < 3) return false;
  for (let i = 1; i < fixes.length - 1; i++) {
    const prev = fixes[i - 1]!;
    const curr = fixes[i]!;
    const next = fixes[i + 1]!;
    const dtTotalSec = (next.tMs - prev.tMs) / 1000;
    if (dtTotalSec <= 0 || dtTotalSec > MAX_PAIR_DT_SEC) continue;
    const leg1 = haversineNm(prev.lat, prev.lon, curr.lat, curr.lon);
    const leg2 = haversineNm(curr.lat, curr.lon, next.lat, next.lon);
    const returnDist = haversineNm(prev.lat, prev.lon, next.lat, next.lon);
    if (leg1 > 100 && leg2 > 100 && returnDist < 15) {
      return true;
    }
  }
  return false;
}

export interface DisplacementVectorEvent {
  readonly mmsi: string;
  readonly startLat: number;
  readonly startLon: number;
  readonly endLat: number;
  readonly endLon: number;
  readonly distNm: number;
  readonly dtSec: number;
  readonly impliedSogKn: number;
  readonly bearingDeg: number;
  readonly endTimeMs: number;
  readonly s1Jump: boolean;
  readonly landJump: boolean;
  readonly cogDiscrepancy: boolean;
}

/** Evaluates consecutive time-ordered fixes of one MMSI for S1 and S3 displacement vectors. */
export function evaluateTrackDisplacements(fixes: readonly SanitisedFix[]): {
  readonly validPairs: number;
  readonly events: readonly DisplacementVectorEvent[];
  readonly s1IntervalCount: number;
} {
  let validPairs = 0;
  let s1IntervalCount = 0;
  const events: DisplacementVectorEvent[] = [];

  for (let i = 1; i < fixes.length; i++) {
    const prev = fixes[i - 1]!;
    const curr = fixes[i]!;
    const dtSec = (curr.tMs - prev.tMs) / 1000;
    if (dtSec < MIN_PAIR_DT_SEC || dtSec > MAX_PAIR_DT_SEC) continue;
    validPairs++;

    const distNm = haversineNm(prev.lat, prev.lon, curr.lat, curr.lon);
    const impliedSogKn = distNm / (dtSec / 3600);
    const maxKn = hullMaxSpeedKn(curr.shipType ?? prev.shipType);
    const bearingDeg = distNm > 1e-4 ? initialBearingDeg(prev.lat, prev.lon, curr.lat, curr.lon) : 0;

    const s1Speed = distNm >= MIN_S1_JUMP_DIST_NM && impliedSogKn > maxKn;
    const landJump =
      (prev.sogKn ?? 0) >= 2.0 &&
      !isPositionOnCoarseInteriorLand(prev.lat, prev.lon) &&
      isPositionOnCoarseInteriorLand(curr.lat, curr.lon);
    const cogDiscrepancy =
      distNm >= 0.5 &&
      (curr.sogKn ?? 0) >= 3.0 &&
      curr.cogDeg !== null &&
      angularDiffDeg(bearingDeg, curr.cogDeg) > 60;

    if (s1Speed || landJump) {
      s1IntervalCount++;
    }
    if (s1Speed || landJump || cogDiscrepancy) {
      events.push({
        mmsi: curr.mmsi,
        startLat: prev.lat,
        startLon: prev.lon,
        endLat: curr.lat,
        endLon: curr.lon,
        distNm,
        dtSec,
        impliedSogKn,
        bearingDeg,
        endTimeMs: curr.tMs,
        s1Jump: s1Speed,
        landJump,
        cogDiscrepancy,
      });
    }
  }

  return { validPairs, events, s1IntervalCount };
}

function isNearAnyPort(lat: number, lon: number, ports: readonly GnssPortAnchor[]): boolean {
  for (const p of ports) {
    if (Math.abs(p.lat - lat) > 0.1 || Math.abs(p.lon - lon) > 0.15) continue;
    if (haversineNm(lat, lon, p.lat, p.lon) <= PORT_EXEMPTION_RADIUS_NM) return true;
  }
  return false;
}

/**
 * S2a — Point Stacking: `>= 3` distinct commercial MMSIs stacked within `<= 50 m` (`0.027 nm`
 * or identical 4-decimal coordinate bucket) outside `3.0 nm` of ports (or while reporting `>= 3.0 kn`).
 */
export function detectS2aPointStacking(
  latestFixes: readonly SanitisedFix[],
  ports: readonly GnssPortAnchor[]
): ReadonlySet<string> {
  const eligible = latestFixes.filter((f) => {
    const lowSpeedOrMoored = (f.sogKn ?? 0) < 3.0 || f.navStatus === 1 || f.navStatus === 5;
    if (!lowSpeedOrMoored) return true;
    if (ports.length > 0) {
      return !isNearAnyPort(f.lat, f.lon, ports);
    }
    // When no port catalog is injected, never stack-flag moored/anchored vessels at rest.
    return !(f.navStatus === 1 || f.navStatus === 5 || (f.sogKn !== null && f.sogKn < 1.0));
  });

  const flagged = new Set<string>();

  // 1) Exact 4-decimal bucket check (matches `scripts/probe-research-bc.mjs`)
  const buckets = new Map<string, SanitisedFix[]>();
  for (const f of eligible) {
    const key = `${f.lat.toFixed(4)},${f.lon.toFixed(4)}`;
    const list = buckets.get(key);
    if (list) list.push(f);
    else buckets.set(key, [f]);
  }
  for (const group of buckets.values()) {
    const distinct = new Set(group.map((g) => g.mmsi));
    if (distinct.size >= 3) {
      for (const m of distinct) flagged.add(m);
    }
  }

  // 2) True 50 m (`0.027 nm`) spherical distance check across bucket boundaries
  for (let i = 0; i < eligible.length; i++) {
    const anchor = eligible[i]!;
    const cluster = [anchor.mmsi];
    for (let j = 0; j < eligible.length; j++) {
      if (i === j) continue;
      const other = eligible[j]!;
      if (other.mmsi === anchor.mmsi) continue;
      if (Math.abs(other.lat - anchor.lat) > 0.002 || Math.abs(other.lon - anchor.lon) > 0.003) continue;
      if (haversineNm(anchor.lat, anchor.lon, other.lat, other.lon) <= POINT_STACKING_RADIUS_NM) {
        if (!cluster.includes(other.mmsi)) cluster.push(other.mmsi);
      }
    }
    if (cluster.length >= 3) {
      for (const m of cluster) flagged.add(m);
    }
  }

  return flagged;
}

interface FittedRing {
  readonly mmsi: string;
  readonly centerLat: number;
  readonly centerLon: number;
  readonly radiusNm: number;
}

/**
 * Fits an algebraic Kåsa circle in a local tangent plane `(x_nm, y_nm)` so partial spoofing arcs
 * (`>= 45°` sweep, `>= 3` fixes, relative radial std `<= 0.08`) are detected deterministically.
 */
function fitVesselRing(fixes: readonly SanitisedFix[]): FittedRing | null {
  if (fixes.length < 3) return null;
  const lat0 = fixes[0]!.lat;
  const lon0 = fixes[0]!.lon;
  const cosLat = Math.max(0.05, Math.cos(lat0 * DEG_TO_RAD));

  const pts = fixes.map((f) => ({
    x: (f.lon - lon0) * 60 * cosLat,
    y: (f.lat - lat0) * 60,
  }));

  // Solve least-squares [sumX2, sumXY, sumX; sumXY, sumY2, sumY; sumX, sumY, n] * [A, B, C]^T = [sumXZ, sumYZ, sumZ]^T
  // where Z = x^2 + y^2, cx = A/2, cy = B/2.
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  let sxz = 0;
  let syz = 0;
  let sz = 0;
  const n = pts.length;
  for (const p of pts) {
    const z = p.x * p.x + p.y * p.y;
    sx += p.x;
    sy += p.y;
    sxx += p.x * p.x;
    syy += p.y * p.y;
    sxy += p.x * p.y;
    sxz += p.x * z;
    syz += p.y * z;
    sz += z;
  }

  const a00 = sxx - (sx * sx) / n;
  const a01 = sxy - (sx * sy) / n;
  const a11 = syy - (sy * sy) / n;
  const b0 = sxz - (sx * sz) / n;
  const b1 = syz - (sy * sz) / n;
  const det = a00 * a11 - a01 * a01;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-7) return null;

  const cx = (0.5 * (b0 * a11 - b1 * a01)) / det;
  const cy = (0.5 * (a00 * b1 - a01 * b0)) / det;
  const centerLat = lat0 + cy / 60;
  const centerLon = lon0 + cx / (60 * cosLat);
  if (centerLat < -90 || centerLat > 90 || centerLon < -180 || centerLon > 180) return null;

  const radii = fixes.map((f) => haversineNm(centerLat, centerLon, f.lat, f.lon));
  const meanR = radii.reduce((s, v) => s + v, 0) / radii.length;
  if (meanR < 0.15 || meanR > 6.0) return null;

  const variance = radii.reduce((s, v) => s + (v - meanR) ** 2, 0) / radii.length;
  const relStd = Math.sqrt(variance) / meanR;
  if (relStd > 0.08) return null;

  // Verify angular progression >= 45° around the fitted centre
  let totalSweepDeg = 0;
  for (let i = 1; i < fixes.length; i++) {
    const bPrev = initialBearingDeg(centerLat, centerLon, fixes[i - 1]!.lat, fixes[i - 1]!.lon);
    const bCurr = initialBearingDeg(centerLat, centerLon, fixes[i]!.lat, fixes[i]!.lon);
    totalSweepDeg += angularDiffDeg(bPrev, bCurr);
  }
  if (totalSweepDeg < 45) return null;

  return { mmsi: fixes[0]!.mmsi, centerLat, centerLon, radiusNm: meanR };
}

/**
 * S2b — Circular Spoofing Ring: `>= 3` distinct commercial MMSIs tracing constant-radius circles
 * (`0.15..6.0 nm`, `σ_r/μ_r <= 0.08`, sweep `>= 45°`) around a shared centre (`<= 0.25 nm`).
 */
export function detectS2bCircularRing(
  tracksByMmsi: ReadonlyMap<string, readonly SanitisedFix[]>
): ReadonlySet<string> {
  const rings: FittedRing[] = [];
  for (const fixes of tracksByMmsi.values()) {
    const fitted = fitVesselRing(fixes);
    if (fitted) rings.push(fitted);
  }
  const flagged = new Set<string>();
  for (let i = 0; i < rings.length; i++) {
    const base = rings[i]!;
    const group = [base.mmsi];
    for (let j = 0; j < rings.length; j++) {
      if (i === j) continue;
      const other = rings[j]!;
      if (haversineNm(base.centerLat, base.centerLon, other.centerLat, other.centerLon) <= 0.25) {
        if (!group.includes(other.mmsi)) group.push(other.mmsi);
      }
    }
    if (group.length >= 3) {
      for (const m of group) flagged.add(m);
    }
  }
  return flagged;
}

function isExactCentidegreeNode(deg: number): boolean {
  const scaled = deg * 100;
  return Math.abs(scaled - Math.round(scaled)) < 0.01; // < 1e-4° remainder
}

/**
 * S2c — Regular Lattice / Grid Quantization: `>= 4` distinct underway MMSIs (`sog >= 2.0 kn`)
 * snapping onto exact `0.0100°` grid intersections within `R = 15 nm`.
 */
export function detectS2cGridSnapping(latestFixes: readonly SanitisedFix[]): ReadonlySet<string> {
  const snapped = latestFixes.filter(
    (f) => (f.sogKn ?? 0) >= 2.0 && isExactCentidegreeNode(f.lat) && isExactCentidegreeNode(f.lon)
  );
  const flagged = new Set<string>();
  for (let i = 0; i < snapped.length; i++) {
    const base = snapped[i]!;
    const group = [base.mmsi];
    for (let j = 0; j < snapped.length; j++) {
      if (i === j) continue;
      const other = snapped[j]!;
      if (other.mmsi === base.mmsi) continue;
      if (haversineNm(base.lat, base.lon, other.lat, other.lon) <= 15) {
        if (!group.includes(other.mmsi)) group.push(other.mmsi);
      }
    }
    if (group.length >= 4) {
      for (const m of group) flagged.add(m);
    }
  }
  return flagged;
}

/**
 * S3 — Synchronized Multi-Vessel Position Drift:
 * `>= N` (`N = 3`) distinct commercial MMSIs within `R = 25 nm` and `|t_i - t_j| <= 300 s`
 * exhibiting either:
 *   (a) aligned displacement bearings (`R̄ >= 0.85` and `max(Δd)/min(Δd) <= 2.5`), or
 *   (b) convergence of jump endpoints within `<= 0.5 nm` from separated starting positions (`> 1.0 nm`).
 */
export function detectS3SyncVectorDrift(
  events: readonly DisplacementVectorEvent[],
  radiusNm = 25,
  minVessels = 3
): ReadonlySet<string> {
  const flagged = new Set<string>();
  if (events.length < minVessels) return flagged;

  for (let i = 0; i < events.length; i++) {
    const anchor = events[i]!;
    const candidatesByMmsi = new Map<string, DisplacementVectorEvent>();
    candidatesByMmsi.set(anchor.mmsi, anchor);

    for (let j = 0; j < events.length; j++) {
      if (i === j) continue;
      const other = events[j]!;
      if (candidatesByMmsi.has(other.mmsi)) continue;
      if (Math.abs(other.endTimeMs - anchor.endTimeMs) > 300_000) continue;
      const startDist = haversineNm(anchor.startLat, anchor.startLon, other.startLat, other.startLon);
      const endDist = haversineNm(anchor.endLat, anchor.endLon, other.endLat, other.endLon);
      if (Math.min(startDist, endDist) <= radiusNm) {
        candidatesByMmsi.set(other.mmsi, other);
      }
    }

    if (candidatesByMmsi.size < minVessels) continue;
    const neighbours = [...candidatesByMmsi.values()];

    // (a) Coherent parallel drift subset around anchor's bearing & magnitude
    const aligned = neighbours.filter((ev) => {
      if (angularDiffDeg(ev.bearingDeg, anchor.bearingDeg) > 40) return false;
      const ratio = Math.max(ev.distNm, anchor.distNm) / Math.max(1e-6, Math.min(ev.distNm, anchor.distNm));
      return ratio <= 2.5;
    });
    if (aligned.length >= minVessels) {
      const maxD = Math.max(...aligned.map((a) => a.distNm));
      const minD = Math.min(...aligned.map((a) => a.distNm));
      const rBar = circularResultantLength(aligned.map((a) => a.bearingDeg));
      if (rBar >= 0.85 && maxD / Math.max(1e-6, minD) <= 2.5) {
        for (const a of aligned) flagged.add(a.mmsi);
      }
    }

    // (b) Shared spoofed attractor point convergence (`<= 0.5 nm` end proximity from `> 1.0 nm` distinct starts)
    const converged = neighbours.filter((ev) => {
      if (ev.mmsi === anchor.mmsi) return true;
      const endClose = haversineNm(anchor.endLat, anchor.endLon, ev.endLat, ev.endLon) <= 0.5;
      const startApart = haversineNm(anchor.startLat, anchor.startLon, ev.startLat, ev.startLon) > 1.0;
      return endClose && startApart;
    });
    if (converged.length >= minVessels) {
      for (const c of converged) flagged.add(c.mmsi);
    }
  }

  return flagged;
}

export const SIGNAL_ORDER: readonly GnssSignalCode[] = [
  'S1_IMPLIED_SOG_JUMP',
  'S1_LAND_JUMP',
  'S2A_POINT_STACKING',
  'S2B_CIRCULAR_RING',
  'S2C_GRID_SNAPPING',
  'S3_SYNC_VECTOR_DRIFT',
];
