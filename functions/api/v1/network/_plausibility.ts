/**
 * CAELUS Ağı — Plausibility Filter, Coarse Continental Land Mask & Station Quarantine Evaluator.
 *
 * Pure zero-dependency TypeScript (never imports browser/maritimeSeaRouter graphs so the
 * Cloudflare Worker bundle stays compact).
 */

export type PlausibilityDropReason =
  | 'invalid_mmsi'
  | 'invalid_coordinates'
  | 'implausible_speed'
  | 'position_on_land'
  | 'impossible_jump';

export interface PreviousVesselTrack {
  lat: number;
  lon: number;
  reportedUtc: string;
}

export interface PlausibilityInput {
  mmsi: string;
  lat: number | null | undefined;
  lon: number | null | undefined;
  sogKn?: number | null;
  shipType?: number | null;
  reportedUtc: string;
  previous?: PreviousVesselTrack | null;
}

export interface PlausibilityVerdict {
  ok: boolean;
  reason?: PlausibilityDropReason;
  impliedSpeedKn?: number;
}

/**
 * Pure coarse continental interior polygons (`[lon, lat]` rings) kept safely inland from
 * coastlines, ports, Aegean islands, Bosporus/Dardanelles, Suez, Panama, Gibraltar, Malacca,
 * Kiel, and major navigable estuaries so coastal vessels are never false-positively dropped.
 */
const COARSE_CONTINENTAL_INTERIORS: ReadonlyArray<{
  name: string;
  ring: ReadonlyArray<[number, number]>;
}> = [
  {
    name: 'Anatolia Interior',
    ring: [
      [29.5, 40.3],
      [35.2, 40.8],
      [41.5, 40.4],
      [43.2, 37.9],
      [37.5, 37.4],
      [32.0, 37.3],
      [29.0, 38.0],
      [28.5, 39.4],
    ],
  },
  {
    name: 'Iberian Interior',
    ring: [
      [-6.8, 41.8],
      [-1.5, 42.3],
      [-1.1, 39.2],
      [-4.2, 37.8],
      [-6.6, 38.4],
    ],
  },
  {
    name: 'Western & Central Europe Interior',
    ring: [
      [0.4, 48.9],
      [7.8, 49.6],
      [15.5, 50.8],
      [22.0, 50.0],
      [23.5, 44.5],
      [14.5, 46.2],
      [7.4, 45.2],
      [1.0, 44.2],
    ],
  },
  {
    name: 'Eastern Europe & Siberia Interior',
    ring: [
      [29.0, 57.5],
      [60.0, 62.5],
      [115.0, 63.0],
      [125.0, 52.0],
      [92.0, 46.0],
      [55.0, 49.0],
      [39.0, 49.5],
      [31.0, 50.5],
    ],
  },
  {
    name: 'Arabian Peninsula Interior',
    ring: [
      [38.5, 29.8],
      [46.8, 28.5],
      [52.5, 22.8],
      [47.0, 17.5],
      [42.2, 20.5],
      [39.8, 25.5],
    ],
  },
  {
    name: 'Central & East Asia Interior',
    ring: [
      [64.0, 44.0],
      [108.0, 43.0],
      [114.0, 33.5],
      [104.0, 26.0],
      [78.0, 24.5],
      [67.0, 32.0],
    ],
  },
  {
    name: 'Africa Interior',
    ring: [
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
  },
  {
    name: 'North America Interior',
    ring: [
      [-118.0, 53.0],
      [-94.0, 53.0],
      [-86.0, 36.0],
      [-101.0, 31.5],
      [-115.5, 36.5],
    ],
  },
  {
    name: 'South America Interior',
    ring: [
      [-71.0, 2.0],
      [-51.0, -4.5],
      [-48.0, -21.0],
      [-64.0, -33.5],
      [-68.0, -18.0],
    ],
  },
  {
    name: 'Australia Interior',
    ring: [
      [121.0, -21.5],
      [144.0, -21.0],
      [144.5, -32.5],
      [123.0, -30.5],
    ],
  },
];

interface IndexedRing {
  minLon: number;
  maxLon: number;
  minLat: number;
  maxLat: number;
  ring: ReadonlyArray<[number, number]>;
}

const INDEXED_INTERIORS: readonly IndexedRing[] = COARSE_CONTINENTAL_INTERIORS.map((p) => {
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lon, lat] of p.ring) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return { minLon, maxLon, minLat, maxLat, ring: p.ring };
});

function pointInRing(lon: number, lat: number, ring: ReadonlyArray<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersects = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function isPositionOnCoarseLand(lat: number, lon: number): boolean {
  for (const poly of INDEXED_INTERIORS) {
    if (lon < poly.minLon || lon > poly.maxLon || lat < poly.minLat || lat > poly.maxLat) continue;
    if (pointInRing(lon, lat, poly.ring)) return true;
  }
  return false;
}

export function haversineNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return 3440.065 * c;
}

export function isHighSpeedOrSarVessel(mmsi: string, shipType: number | null | undefined): boolean {
  if (mmsi.startsWith('111')) return true; // SAR aircraft
  if (typeof shipType !== 'number') return false;
  return (
    (shipType >= 20 && shipType <= 29) || // WIG
    (shipType >= 40 && shipType <= 49) || // High-speed craft (HSC)
    shipType === 51 // Search & Rescue
  );
}

export function isValidMmsi(mmsi: string): boolean {
  if (!/^\d{9}$/.test(mmsi)) return false;
  if (mmsi === '000000000' || mmsi === '123456789' || mmsi === '999999999') return false;
  const first = mmsi[0];
  // Standard maritime MIDs start with 2..7; SAR=111, Coast=00, Group=0, Aux=98, AtoN=99, EPIRB/SART=97
  return (
    (first >= '2' && first <= '7') ||
    mmsi.startsWith('111') ||
    mmsi.startsWith('98') ||
    mmsi.startsWith('99') ||
    mmsi.startsWith('97') ||
    mmsi.startsWith('00')
  );
}

export function checkAisPlausibility(input: PlausibilityInput): PlausibilityVerdict {
  if (!isValidMmsi(input.mmsi)) {
    return { ok: false, reason: 'invalid_mmsi' };
  }
  const lat = input.lat;
  const lon = input.lon;
  if (
    typeof lat !== 'number' ||
    typeof lon !== 'number' ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180 ||
    (Math.abs(lat) < 0.0001 && Math.abs(lon) < 0.0001)
  ) {
    return { ok: false, reason: 'invalid_coordinates' };
  }

  const isHsc = isHighSpeedOrSarVessel(input.mmsi, input.shipType);
  const maxSogKn = isHsc ? 100 : 60;
  if (typeof input.sogKn === 'number' && Number.isFinite(input.sogKn)) {
    if (input.sogKn < 0 || input.sogKn > maxSogKn) {
      return { ok: false, reason: 'implausible_speed' };
    }
  }

  if (isPositionOnCoarseLand(lat, lon)) {
    return { ok: false, reason: 'position_on_land' };
  }

  if (input.previous) {
    const prevMs = Date.parse(input.previous.reportedUtc);
    const currMs = Date.parse(input.reportedUtc);
    if (Number.isFinite(prevMs) && Number.isFinite(currMs)) {
      const dtSec = (currMs - prevMs) / 1000;
      if (dtSec > 0 && dtSec <= 21_600) {
        const distNm = haversineNm(input.previous.lat, input.previous.lon, lat, lon);
        const maxJumpSpeedKn = isHsc ? 115 : 75;
        const maxAllowedNm = maxJumpSpeedKn * (dtSec / 3600) + 2.5;
        if (distNm > maxAllowedNm) {
          return {
            ok: false,
            reason: 'impossible_jump',
            impliedSpeedKn: Number((distNm / (dtSec / 3600)).toFixed(1)),
          };
        }
      }
    }
  }

  return { ok: true };
}

export function evaluateStationQuarantine(params: {
  evaluatedPositions: number;
  implausibleCount: number;
  previousStreak: number;
}): {
  poisonedBatch: boolean;
  nextStreak: number;
  quarantine: boolean;
  reason: string | null;
} {
  const ratio =
    params.evaluatedPositions > 0 ? params.implausibleCount / params.evaluatedPositions : 0;
  const severeSingleBatch = params.implausibleCount >= 25 && ratio >= 0.5;
  const poisonedBatch =
    severeSingleBatch || (params.evaluatedPositions >= 6 && ratio > 0.5) || params.implausibleCount >= 15;
  const nextStreak = poisonedBatch ? params.previousStreak + 1 : 0;
  const quarantine = severeSingleBatch || nextStreak >= 3;
  return {
    poisonedBatch,
    nextStreak,
    quarantine,
    reason: quarantine
      ? severeSingleBatch
        ? `POISONED_BATCH_${params.implausibleCount}_OF_${params.evaluatedPositions}`
        : `IMPLAUSIBLE_STREAK_${nextStreak}`
      : null,
  };
}
