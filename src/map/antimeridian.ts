/**
 * CAELUS OS — RFC 7946 Antimeridian Splitting & Spherical Great-Circle (`slerp`) Interpolation
 *
 * Ensures trans-Pacific and trans-meridian maritime routes, subsea fiber cables, and pipelines
 * never draw horizontal wrap-around artifacts across Mercator or Globe projections.
 */

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export type LonLat = [number, number];

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function normalizeLon(lon: number): number {
  let out = ((lon + 180) % 360 + 360) % 360 - 180;
  if (out === -180 && lon > 0) out = 180;
  return Number(out.toFixed(5));
}

function lonLatToUnitVec(coord: LonLat): [number, number, number] {
  const lonRad = coord[0] * DEG_TO_RAD;
  const latRad = clamp(coord[1], -89.99, 89.99) * DEG_TO_RAD;
  const cosLat = Math.cos(latRad);
  return [
    cosLat * Math.cos(lonRad),
    cosLat * Math.sin(lonRad),
    Math.sin(latRad),
  ];
}

function unitVecToLonLat(vec: [number, number, number]): LonLat {
  const len = Math.hypot(vec[0], vec[1], vec[2]) || 1;
  const x = vec[0] / len;
  const y = vec[1] / len;
  const z = clamp(vec[2] / len, -1, 1);
  const lat = Math.asin(z) * RAD_TO_DEG;
  const lon = Math.atan2(y, x) * RAD_TO_DEG;
  return [normalizeLon(lon), Number(lat.toFixed(5))];
}

/**
 * Spherical linear interpolation (`slerp`) along the shortest great-circle arc on the unit sphere.
 */
export function interpolateGreatCircleSlerp(
  start: LonLat,
  end: LonLat,
  maxSegmentDeg = 4
): LonLat[] {
  const u = lonLatToUnitVec(start);
  const v = lonLatToUnitVec(end);
  const dot = clamp(u[0] * v[0] + u[1] * v[1] + u[2] * v[2], -1, 1);
  const omega = Math.acos(dot);

  if (!Number.isFinite(omega) || omega < 1e-6) {
    return [start, end];
  }

  const arcDeg = omega * RAD_TO_DEG;
  const steps = Math.min(64, Math.max(1, Math.ceil(arcDeg / Math.max(0.5, maxSegmentDeg))));
  const sinOmega = Math.sin(omega);

  if (sinOmega < 1e-6) {
    return [start, end];
  }

  const out: LonLat[] = [start];
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const w1 = Math.sin((1 - t) * omega) / sinOmega;
    const w2 = Math.sin(t * omega) / sinOmega;
    out.push(
      unitVecToLonLat([
        w1 * u[0] + w2 * v[0],
        w1 * u[1] + w2 * v[1],
        w1 * u[2] + w2 * v[2],
      ])
    );
  }
  out.push(end);
  return out;
}

/**
 * RFC 7946 Section 3.1.9 Antimeridian Splitting:
 * For any consecutive pair `(lon1, lat1)` and `(lon2, lat2)` with `|lon2 - lon1| > 180`,
 * computes the exact crossing latitude at `±180°` and splits into a valid `MultiLineString`.
 */
export function splitAntimeridianLineString(coords: readonly LonLat[]): LonLat[][] {
  if (coords.length === 0) return [];
  if (coords.length === 1) return [[coords[0]]];

  const segments: LonLat[][] = [];
  let current: LonLat[] = [[coords[0][0], coords[0][1]]];

  for (let i = 0; i < coords.length - 1; i++) {
    const [lon1, lat1] = coords[i];
    const [lon2, lat2] = coords[i + 1];
    const diff = lon2 - lon1;

    if (Math.abs(diff) > 180) {
      if (lon1 > 0 && lon2 < 0) {
        // Eastward crossing across +180 -> -180
        const unwrappedLon2 = lon2 + 360;
        const denom = unwrappedLon2 - lon1;
        const t = Math.abs(denom) > 1e-9 ? clamp((180 - lon1) / denom, 0, 1) : 0.5;
        const latCross = Number((lat1 + t * (lat2 - lat1)).toFixed(5));
        current.push([180, latCross]);
        if (current.length >= 2) segments.push(current);
        current = [
          [-180, latCross],
          [lon2, lat2],
        ];
      } else {
        // Westward crossing across -180 -> +180
        const unwrappedLon2 = lon2 - 360;
        const denom = unwrappedLon2 - lon1;
        const t = Math.abs(denom) > 1e-9 ? clamp((-180 - lon1) / denom, 0, 1) : 0.5;
        const latCross = Number((lat1 + t * (lat2 - lat1)).toFixed(5));
        current.push([-180, latCross]);
        if (current.length >= 2) segments.push(current);
        current = [
          [180, latCross],
          [lon2, lat2],
        ];
      }
    } else {
      current.push([lon2, lat2]);
    }
  }

  if (current.length >= 2) {
    segments.push(current);
  }
  return segments;
}

/**
 * Expands a polyline along great-circle spherical arcs (`slerp`) and splits cleanly
 * at the ±180° antimeridian per RFC 7946.
 */
export function buildGeodesicSplitMultiLineString(
  coords: readonly LonLat[],
  maxSegmentDeg = 4
): LonLat[][] {
  if (coords.length < 2) {
    return coords.length === 1 ? [[coords[0]]] : [];
  }

  const densified: LonLat[] = [coords[0]];
  for (let i = 0; i < coords.length - 1; i++) {
    const arc = interpolateGreatCircleSlerp(coords[i], coords[i + 1], maxSegmentDeg);
    for (let j = 1; j < arc.length; j++) {
      densified.push(arc[j]);
    }
  }
  return splitAntimeridianLineString(densified);
}

/**
 * Antimeridian-safe shortest signed longitude delta `lonB - lonA` in `[-180, +180]`.
 */
export function shortestDeltaLon(lonA: number, lonB: number): number {
  let d = lonB - lonA;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}
