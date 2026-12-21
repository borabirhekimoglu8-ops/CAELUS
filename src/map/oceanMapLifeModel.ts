/**
 * CAELUS Task 11 PR 5 (`ocean_intro`) — Pure Deterministic Map Life & 3D Port Approach Geometry
 *
 * Zero DOM/network side effects; unit-tested directly by Vitest:
 * - Ship local solar phase (`day` / `dusk` / `night`) from ship/route longitude + UTC clock
 * - Single status ring classification (`green` / `amber` / `red`, Okabe-Ito colorblind-safe aware)
 * - Fading 24h glowing ship trails GeoJSON from real AIS fixes (0 fake vessels when input empty)
 * - 3D Port Approach zones (Berth, Pilot Station, Anchorage) placed seaward along approach bearing
 * - Pre-arrival document countdown calculator
 */
import type { LiveAisVesselTarget } from '../services/liveMaritimeFeeds';

export type ShipSolarPhase = 'day' | 'dusk' | 'night';
export type ShipRingLevel = 'green' | 'amber' | 'red';

export interface ShipLocalSolarInfo {
  readonly phase: ShipSolarPhase;
  readonly localHour: number;
}

export function computeShipLocalSolarPhase(
  lonDeg: number,
  nowUtc: Date = new Date()
): ShipLocalSolarInfo {
  const utcHour = nowUtc.getUTCHours() + nowUtc.getUTCMinutes() / 60;
  const offsetHours = Number.isFinite(lonDeg) ? lonDeg / 15 : 0;
  const localHour = ((utcHour + offsetHours) % 24 + 24) % 24;
  let phase: ShipSolarPhase = 'night';
  if (localHour >= 6.5 && localHour < 18.0) {
    phase = 'day';
  } else if ((localHour >= 5.0 && localHour < 6.5) || (localHour >= 18.0 && localHour < 20.0)) {
    phase = 'dusk';
  }
  return { phase, localHour: Number(localHour.toFixed(2)) };
}

export function classifyShipStatusRing(input: {
  stale?: boolean;
  ageSeconds?: number | null;
  windKn?: number | null;
  colregStatus?: string | null;
  colorBlindSafe?: boolean;
}): { readonly level: ShipRingLevel; readonly color: string } {
  const colreg = (input.colregStatus ?? '').toUpperCase();
  const wind = input.windKn ?? 0;
  const age = input.ageSeconds ?? 0;
  const stale = Boolean(input.stale) || age > 900;

  let level: ShipRingLevel = 'green';
  if (
    colreg.includes('RISK') ||
    colreg.includes('CRITICAL') ||
    colreg.includes('HALT') ||
    colreg.includes('ALERT') ||
    wind >= 28
  ) {
    level = 'red';
  } else if (stale || wind >= 20 || colreg.includes('GIVE_WAY') || colreg.includes('ADVISORY')) {
    level = 'amber';
  }

  if (input.colorBlindSafe) {
    const color = level === 'red' ? '#EA580C' : level === 'amber' ? '#EAB308' : '#38BDF8';
    return { level, color };
  }
  const color = level === 'red' ? '#F87171' : level === 'amber' ? '#FBBF24' : '#34D399';
  return { level, color };
}

function destinationPointNm(
  lon: number,
  lat: number,
  bearingDeg: number,
  distanceNm: number
): [number, number] {
  const latRad = (lat * Math.PI) / 180;
  const brng = (bearingDeg * Math.PI) / 180;
  const dLat = (distanceNm / 60) * Math.cos(brng);
  const cosLat = Math.max(0.15, Math.cos(latRad));
  const dLon = (distanceNm / (60 * cosLat)) * Math.sin(brng);
  return [Number((lon + dLon).toFixed(5)), Number((lat + dLat).toFixed(5))];
}

/**
 * Builds fading 3-tier (`head` / `mid` / `tail`) 24-hour trails strictly from recorded AIS
 * points returned by `/api/v1/ais/track/:mmsi`. Never back-projects or invents a wake when a
 * ship has fewer than 2 recorded fixes in the history store (Prompt 26.2 / 21.6).
 */
export function buildFading24hShipTrailsGeoJson(
  vessels: readonly LiveAisVesselTarget[],
  historyByMmsi?: ReadonlyMap<string, ReadonlyArray<[number, number]>>
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  if (!historyByMmsi || historyByMmsi.size === 0) {
    return { type: 'FeatureCollection', features };
  }
  for (const v of vessels) {
    if (!Number.isFinite(v.lon) || !Number.isFinite(v.lat)) continue;
    const hist = historyByMmsi.get(v.mmsi);
    if (!hist || hist.length < 2) continue;
    const coords: Array<[number, number]> = [];
    for (const pt of hist.slice(-144)) {
      if (Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
        coords.push([pt[0], pt[1]]);
      }
    }

    if (coords.length < 2) continue;
    // Emit 3 fading tiers from oldest (`tail`) to newest (`head`)
    const n = coords.length;
    const split1 = Math.max(1, Math.floor((n - 1) / 3));
    const split2 = Math.max(split1 + 1, Math.floor(((n - 1) * 2) / 3));
    const tiers: ReadonlyArray<{ tier: 'tail' | 'mid' | 'head'; opacity: number; slice: [number, number][] }> = [
      { tier: 'tail', opacity: 0.14, slice: coords.slice(0, Math.min(n, split1 + 1)) },
      { tier: 'mid', opacity: 0.42, slice: coords.slice(Math.min(n - 2, split1), Math.min(n, split2 + 1)) },
      { tier: 'head', opacity: 0.86, slice: coords.slice(Math.min(n - 2, split2), n) },
    ];
    for (const seg of tiers) {
      if (seg.slice.length < 2) continue;
      features.push({
        type: 'Feature',
        properties: {
          mmsi: v.mmsi,
          tier: seg.tier,
          opacity: seg.opacity,
        },
        geometry: {
          type: 'LineString',
          coordinates: seg.slice,
        },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

export interface StoredTrailCoverageSummary {
  readonly hasDrawableTrack: boolean;
  readonly hasAnyRecord: boolean;
  readonly maxCoverageHours: number;
}

export function summarizeStoredTrailCoverage(
  coverageHoursByMmsi: ReadonlyMap<string, number>,
  pointsCountByMmsi: ReadonlyMap<string, number>
): StoredTrailCoverageSummary {
  let hasDrawableTrack = false;
  let hasAnyRecord = false;
  let maxCoverageHours = 0;

  for (const [mmsi, count] of pointsCountByMmsi.entries()) {
    if (count > 0) hasAnyRecord = true;
    if (count >= 2) hasDrawableTrack = true;
    const cov = coverageHoursByMmsi.get(mmsi) ?? 0;
    if (Number.isFinite(cov) && cov > maxCoverageHours) {
      maxCoverageHours = cov;
    }
  }

  return { hasDrawableTrack, hasAnyRecord, maxCoverageHours };
}

export function buildShipStatusRingsGeoJson(
  vessels: readonly LiveAisVesselTarget[],
  windKn: number | null,
  colorBlindSafe = false
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const v of vessels) {
    if (!Number.isFinite(v.lon) || !Number.isFinite(v.lat)) continue;
    const ring = classifyShipStatusRing({
      stale: v.stale,
      ageSeconds: v.age_seconds,
      windKn,
      colregStatus: v.colreg_status,
      colorBlindSafe,
    });
    features.push({
      type: 'Feature',
      properties: {
        mmsi: v.mmsi,
        imo: v.imo,
        ringLevel: ring.level,
        ringColor: ring.color,
      },
      geometry: {
        type: 'Point',
        coordinates: [v.lon, v.lat],
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

export interface PortApproachZones {
  readonly bearingDeg: number;
  readonly berth: [number, number];
  readonly pilotStation: [number, number];
  readonly anchorage: [number, number];
}

export function computePortApproachZones(
  destination: { readonly lat: number; readonly lon: number },
  approachFrom?: readonly [number, number] | null
): PortApproachZones {
  let bearingDeg = 35;
  if (approachFrom && Number.isFinite(approachFrom[0]) && Number.isFinite(approachFrom[1])) {
    const dLon = destination.lon - approachFrom[0];
    const dLat = destination.lat - approachFrom[1];
    if (Math.abs(dLon) > 1e-6 || Math.abs(dLat) > 1e-6) {
      const rad = Math.atan2(
        dLon * Math.cos((destination.lat * Math.PI) / 180),
        dLat
      );
      bearingDeg = ((rad * 180) / Math.PI + 360) % 360;
    }
  }
  const seawardBearing = (bearingDeg + 180) % 360;
  const berth: [number, number] = [destination.lon, destination.lat];
  const pilotStation = destinationPointNm(destination.lon, destination.lat, seawardBearing, 1.6);
  const anchorage = destinationPointNm(
    destination.lon,
    destination.lat,
    (seawardBearing + 38) % 360,
    1.15
  );
  return {
    bearingDeg: Number(bearingDeg.toFixed(1)),
    berth,
    pilotStation,
    anchorage,
  };
}

export interface PreArrivalDocItem {
  readonly title: string;
  readonly leadHours: number;
  readonly hoursUntilDeadline: number;
  readonly dueNow: boolean;
  readonly sourceUrl?: string;
}

export function buildPreArrivalDocumentCountdowns(
  remainingHours: number,
  requirements: ReadonlyArray<{ readonly title: string; readonly leadHours: number; readonly sourceUrl?: string }>
): readonly PreArrivalDocItem[] {
  const safeRem = Math.max(0, Number.isFinite(remainingHours) ? remainingHours : 0);
  return requirements
    .map((req) => {
      const hoursUntilDeadline = Number((safeRem - req.leadHours).toFixed(1));
      return {
        title: req.title,
        leadHours: req.leadHours,
        hoursUntilDeadline: Math.max(0, hoursUntilDeadline),
        dueNow: hoursUntilDeadline <= 0,
        sourceUrl: req.sourceUrl,
      };
    })
    .sort((a, b) => a.hoursUntilDeadline - b.hoursUntilDeadline);
}
