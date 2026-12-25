/**
 * K8 — Pure Deterministic Multi-Vessel GNSS Navigation Safety Evaluator.
 *
 * Groups live keyless AIS observations into 0.5° × 0.5° cells, evaluates 25 nm neighbourhoods,
 * suppresses single-transponder glitches, busy-port moorings, receiver gaps, and MMSI clones,
 * and seals every cell and pack with deterministic FIPS 180-4 SHA-256 (`src/exports/sha256.ts`).
 */
import { sha256Hex } from '../../exports/sha256';
import {
  SIGNAL_ORDER,
  detectS2aPointStacking,
  detectS2bCircularRing,
  detectS2cGridSnapping,
  detectS3SyncVectorDrift,
  evaluateTrackDisplacements,
  haversineNm,
  isPingPongDuplicateMmsi,
  sanitiseObservation,
  type DisplacementVectorEvent,
  type SanitisedFix,
} from './signals';
import type {
  GnssAisObservation,
  GnssCellStatus,
  GnssNavWarningCitation,
  GnssSafetyCell,
  GnssSafetyEvaluationOptions,
  GnssSafetyEvaluationResult,
  GnssSignalCode,
  GnssSourceAttribution,
} from './types';

const KNOWN_SOURCE_CATALOG: Readonly<Record<string, GnssSourceAttribution>> = {
  openwaters: {
    id: 'openwaters',
    label: 'Open Waters AIS',
    url: 'https://openwaters.io/ais/',
    licence: 'Free before revenue',
  },
  digitraffic: {
    id: 'digitraffic',
    label: 'Fintraffic Digitraffic AIS',
    url: 'https://www.digitraffic.fi/en/marine-traffic/',
    licence: 'CC BY 4.0',
  },
  kystverket: {
    id: 'kystverket',
    label: 'Kystverket AIS',
    url: 'https://kystdatahuset.kystverket.no',
    licence: 'NLOD 2.0',
  },
  'caelus-network': {
    id: 'caelus-network',
    label: 'CAELUS receiver network',
    url: 'https://app.caelusmaritime.dev/api/v1/network/coverage',
    licence: 'MIT / CAELUS',
  },
};

function sha256String(text: string): string {
  return sha256Hex(new TextEncoder().encode(text));
}

function resolveSourceMeta(sourceId: string): GnssSourceAttribution {
  return (
    KNOWN_SOURCE_CATALOG[sourceId] ?? {
      id: sourceId,
      label: sourceId,
      url: 'https://openwaters.io/ais/',
      licence: 'Open maritime AIS feed',
    }
  );
}

/** Deterministic 0.5° × 0.5° cell geometry (`[west, south, east, north]`). */
export function halfDegreeCellFor(lat: number, lon: number): {
  readonly cellId: string;
  readonly bbox: readonly [number, number, number, number];
  readonly centerLon: number;
  readonly centerLat: number;
} {
  const clampedLat = Math.max(-90, Math.min(89.9999, lat));
  const wrappedLon = ((((lon + 180) % 360) + 360) % 360) - 180;
  const clampedLon = Math.max(-180, Math.min(179.9999, wrappedLon));
  const south = Math.floor(clampedLat * 2) / 2;
  const west = Math.floor(clampedLon * 2) / 2;
  const north = Number((south + 0.5).toFixed(1));
  const east = Number((west + 0.5).toFixed(1));
  const latTag = `${south >= 0 ? 'N' : 'S'}${Math.abs(south).toFixed(1).padStart(4, '0')}`;
  const lonTag = `${west >= 0 ? 'E' : 'W'}${Math.abs(west).toFixed(1).padStart(5, '0')}`;
  return {
    cellId: `${latTag}_${lonTag}`,
    bbox: [Number(west.toFixed(1)), Number(south.toFixed(1)), east, north],
    centerLon: Number((west + 0.25).toFixed(2)),
    centerLat: Number((south + 0.25).toFixed(2)),
  };
}

const GNSS_BROADCAST_RE = /\b(GNSS|GPS|GLONASS|GALILEO|NAVIGATION\s+SYSTEM\s+INTERFERENCE|SPOOFING|JAMMING)\b/i;

function extractPointCoords(geometry: { readonly type: string; readonly coordinates: unknown } | null | undefined): Array<[number, number]> {
  if (!geometry || !geometry.coordinates) return [];
  const out: Array<[number, number]> = [];
  const walk = (node: unknown): void => {
    if (!Array.isArray(node)) return;
    if (
      node.length >= 2 &&
      typeof node[0] === 'number' &&
      typeof node[1] === 'number' &&
      Number.isFinite(node[0]) &&
      Number.isFinite(node[1])
    ) {
      out.push([node[0], node[1]]);
      return;
    }
    for (const child of node) walk(child);
  };
  walk(geometry.coordinates);
  return out;
}

function matchPassiveNavWarningCitations(
  centerLat: number,
  centerLon: number,
  navWarnings: GnssSafetyEvaluationOptions['navWarnings']
): readonly GnssNavWarningCitation[] {
  if (!navWarnings || navWarnings.length === 0) return [];
  const citations: GnssNavWarningCitation[] = [];
  for (const w of navWarnings) {
    if (!GNSS_BROADCAST_RE.test(w.text)) continue;
    const coords = extractPointCoords(w.geometry);
    if (coords.length === 0) continue;
    const near = coords.some(([lon, lat]) => haversineNm(centerLat, centerLon, lat, lon) <= 120);
    if (!near) continue;
    citations.push({
      navarea: w.navarea,
      number: w.number,
      issuedUtc: w.issuedUtc,
      sourceId: w.sourceId ?? 'wwnws',
    });
  }
  return citations.slice(0, 4);
}

export function evaluateGnssSafety(
  observations: readonly GnssAisObservation[],
  options: GnssSafetyEvaluationOptions
): GnssSafetyEvaluationResult {
  const nowMs = options.nowMs;
  const windowMs = options.windowMs ?? 15 * 60_000;
  const staleAfterMs = options.staleAfterMs ?? 15 * 60_000;
  const radiusNm = options.radiusNm ?? 25;
  const minAnomalous = options.minAnomalousVessels ?? 3;
  const minVerifiedCommercial = options.minVerifiedCommercialVessels ?? 2;
  const ports = options.ports ?? [];

  let sentinelReportsDropped = 0;
  const validFixes: SanitisedFix[] = [];
  for (const obs of observations) {
    const clean = sanitiseObservation(obs);
    if (!clean) {
      sentinelReportsDropped++;
      continue;
    }
    if (clean.tMs <= nowMs + 60_000) {
      validFixes.push(clean);
    }
  }

  const evaluatedAtUtc = new Date(nowMs).toISOString();
  if (validFixes.length === 0) {
    const emptySha = sha256String(`k8:empty:${evaluatedAtUtc}`);
    return {
      overallStatus: 'unknown',
      stale: false,
      evaluatedAtUtc,
      windowStartUtc: null,
      windowEndUtc: null,
      totalValidReports: 0,
      pairedShips: 0,
      duplicateMmsiCollisionsDropped: 0,
      sentinelReportsDropped,
      cells: [],
      verifiedCells: [],
      candidateCells: [],
      sources: [],
      sha256: emptySha,
    };
  }

  let newestMs = -Infinity;
  for (const f of validFixes) {
    if (f.tMs > newestMs) newestMs = f.tMs;
  }
  const stale = nowMs - newestMs > staleAfterMs;
  const windowEndMs = stale ? newestMs : nowMs;
  const windowStartMs = windowEndMs - windowMs;

  // Keep fixes within `[windowStartMs - 15 min, windowEndMs]` so pairs straddling the window start still resolve cleanly,
  // while only events ending inside `[windowStartMs, windowEndMs]` count.
  const lookbackStartMs = windowStartMs - windowMs;
  const byMmsiRaw = new Map<string, SanitisedFix[]>();
  for (const f of validFixes) {
    if (f.tMs < lookbackStartMs || f.tMs > windowEndMs + 60_000) continue;
    const arr = byMmsiRaw.get(f.mmsi);
    if (arr) arr.push(f);
    else byMmsiRaw.set(f.mmsi, [f]);
  }

  let duplicateMmsiCollisionsDropped = 0;
  const tracksByMmsi = new Map<string, SanitisedFix[]>();
  const windowTracksByMmsi = new Map<string, SanitisedFix[]>();
  const latestFixByMmsi = new Map<string, SanitisedFix>();

  for (const [mmsi, rawTrack] of byMmsiRaw.entries()) {
    rawTrack.sort((a, b) => a.tMs - b.tMs);
    // Deduplicate identical timestamps for the same MMSI
    const dedup: SanitisedFix[] = [];
    for (const fix of rawTrack) {
      if (dedup.length === 0 || fix.tMs > dedup[dedup.length - 1]!.tMs) {
        dedup.push(fix);
      }
    }
    if (isPingPongDuplicateMmsi(dedup)) {
      duplicateMmsiCollisionsDropped++;
      continue;
    }
    const inWin = dedup.filter((f) => f.tMs >= windowStartMs);
    if (inWin.length === 0) continue;
    tracksByMmsi.set(mmsi, dedup);
    windowTracksByMmsi.set(mmsi, inWin);
    latestFixByMmsi.set(mmsi, inWin[inWin.length - 1]!);
  }

  const latestFixes = [...latestFixByMmsi.values()];
  const pairedMmsis = new Set<string>();
  const mmsiSignals = new Map<string, Set<GnssSignalCode>>();
  const mmsiS1Intervals = new Map<string, number>();
  const allDisplacementEvents: DisplacementVectorEvent[] = [];

  const addSignal = (mmsi: string, code: GnssSignalCode) => {
    let set = mmsiSignals.get(mmsi);
    if (!set) {
      set = new Set<GnssSignalCode>();
      mmsiSignals.set(mmsi, set);
    }
    set.add(code);
  };

  for (const [mmsi, track] of tracksByMmsi.entries()) {
    const { validPairs, events, s1IntervalCount } = evaluateTrackDisplacements(track);
    const windowEvents = events.filter((e) => e.endTimeMs >= windowStartMs);
    if (validPairs > 0) pairedMmsis.add(mmsi);
    mmsiS1Intervals.set(mmsi, s1IntervalCount);
    for (const ev of windowEvents) {
      allDisplacementEvents.push(ev);
      if (ev.s1Jump) addSignal(mmsi, 'S1_IMPLIED_SOG_JUMP');
      if (ev.landJump) addSignal(mmsi, 'S1_LAND_JUMP');
    }
  }

  const s2aSet = detectS2aPointStacking(latestFixes, ports);
  for (const mmsi of s2aSet) addSignal(mmsi, 'S2A_POINT_STACKING');

  const s2bSet = detectS2bCircularRing(windowTracksByMmsi);
  for (const mmsi of s2bSet) addSignal(mmsi, 'S2B_CIRCULAR_RING');

  const s2cSet = detectS2cGridSnapping(latestFixes);
  for (const mmsi of s2cSet) addSignal(mmsi, 'S2C_GRID_SNAPPING');

  const s3Set = detectS3SyncVectorDrift(allDisplacementEvents, radiusNm, minAnomalous);
  for (const mmsi of s3Set) addSignal(mmsi, 'S3_SYNC_VECTOR_DRIFT');

  // Seed active 0.5° × 0.5° cells from latest ship positions
  const cellSeeds = new Map<string, ReturnType<typeof halfDegreeCellFor>>();
  for (const fix of latestFixes) {
    const cell = halfDegreeCellFor(fix.lat, fix.lon);
    if (!cellSeeds.has(cell.cellId)) cellSeeds.set(cell.cellId, cell);
  }

  let earliestWinMs = Infinity;
  let latestWinMs = -Infinity;
  const globalSourceIds = new Set<string>();
  for (const track of windowTracksByMmsi.values()) {
    for (const f of track) {
      if (f.tMs < earliestWinMs) earliestWinMs = f.tMs;
      if (f.tMs > latestWinMs) latestWinMs = f.tMs;
      globalSourceIds.add(f.sourceId);
    }
  }
  const windowStartUtc = Number.isFinite(earliestWinMs) ? new Date(earliestWinMs).toISOString() : null;
  const windowEndUtc = Number.isFinite(latestWinMs) ? new Date(latestWinMs).toISOString() : null;

  const cells: GnssSafetyCell[] = [];
  for (const seed of [...cellSeeds.values()].sort((a, b) => a.cellId.localeCompare(b.cellId))) {
    // Evaluate ships within `radiusNm` (25 nm) of the cell centre (always including ships inside the cell itself)
    const nearbyFixes = latestFixes.filter((f) => {
      const inBox =
        f.lon >= seed.bbox[0] &&
        f.lon < seed.bbox[2] &&
        f.lat >= seed.bbox[1] &&
        f.lat < seed.bbox[3];
      return inBox || haversineNm(seed.centerLat, seed.centerLon, f.lat, f.lon) <= radiusNm;
    });

    const nearbyPaired = nearbyFixes.filter((f) => pairedMmsis.has(f.mmsi));
    const nearbyAnomalous = nearbyFixes.filter((f) => (mmsiSignals.get(f.mmsi)?.size ?? 0) > 0);
    const cellSignalsSet = new Set<GnssSignalCode>();
    const cellSourcesSet = new Set<string>();
    let cellMinMs = Infinity;
    let cellMaxMs = -Infinity;

    for (const f of nearbyFixes) {
      cellSourcesSet.add(f.sourceId);
      const tr = windowTracksByMmsi.get(f.mmsi) ?? [f];
      for (const pt of tr) {
        if (pt.tMs < cellMinMs) cellMinMs = pt.tMs;
        if (pt.tMs > cellMaxMs) cellMaxMs = pt.tMs;
      }
    }
    for (const f of nearbyAnomalous) {
      for (const code of mmsiSignals.get(f.mmsi) ?? []) cellSignalsSet.add(code);
    }

    const orderedSignals = SIGNAL_ORDER.filter((s) => cellSignalsSet.has(s));
    const hasSpatialClusterSignal = orderedSignals.some(
      (s) =>
        s === 'S2A_POINT_STACKING' ||
        s === 'S2B_CIRCULAR_RING' ||
        s === 'S2C_GRID_SNAPPING' ||
        s === 'S3_SYNC_VECTOR_DRIFT'
    );
    // S2a/S2c can manifest on instantaneous single-snapshot stacking; S1/S2b/S3 require paired reports.
    const measuredDenominator = hasSpatialClusterSignal
      ? Math.max(nearbyPaired.length, nearbyFixes.length)
      : nearbyPaired.length;

    const verifiedCommercialAnomalous = nearbyAnomalous.filter((f) => f.verifiedCommercial).length;
    const persistentS1Count = nearbyAnomalous.filter((f) => (mmsiS1Intervals.get(f.mmsi) ?? 0) >= 2).length;
    const hasPersistenceOrStructure =
      hasSpatialClusterSignal ||
      persistentS1Count >= minAnomalous ||
      Boolean(options.previousAnomalousCells?.has(seed.cellId));

    // Proportional density guard: >= max(3, ceil(15% of measured traffic)), capped at 5 distinct Class A ships
    const requiredThreshold = Math.min(5, Math.max(minAnomalous, Math.ceil(0.15 * measuredDenominator)));

    let status: GnssCellStatus;
    if (measuredDenominator < minAnomalous) {
      status = 'unknown';
    } else if (
      nearbyAnomalous.length >= requiredThreshold &&
      verifiedCommercialAnomalous >= minVerifiedCommercial &&
      hasPersistenceOrStructure
    ) {
      status = 'verified_warning';
    } else if (
      nearbyAnomalous.length >= 2 &&
      verifiedCommercialAnomalous >= 1
    ) {
      status = 'candidate';
    } else {
      status = 'normal';
    }

    const cellWindowStart = Number.isFinite(cellMinMs) ? new Date(cellMinMs).toISOString() : windowStartUtc;
    const cellWindowEnd = Number.isFinite(cellMaxMs) ? new Date(cellMaxMs).toISOString() : windowEndUtc;
    const sources = [...cellSourcesSet].sort().map(resolveSourceMeta);
    const navWarningCitations =
      status === 'verified_warning' || status === 'candidate'
        ? matchPassiveNavWarningCitations(seed.centerLat, seed.centerLon, options.navWarnings)
        : [];

    const cellCanonical = JSON.stringify({
      cellId: seed.cellId,
      status,
      stale,
      paired: measuredDenominator,
      anomalous: nearbyAnomalous.length,
      verified: verifiedCommercialAnomalous,
      signals: orderedSignals,
      start: cellWindowStart,
      end: cellWindowEnd,
      sources: sources.map((s) => s.id),
    });

    cells.push({
      cellId: seed.cellId,
      bbox: seed.bbox,
      centerLon: seed.centerLon,
      centerLat: seed.centerLat,
      status,
      stale,
      pairedShips: measuredDenominator,
      anomalousShips: nearbyAnomalous.length,
      verifiedCommercialShips: verifiedCommercialAnomalous,
      signals: orderedSignals,
      windowStartUtc: cellWindowStart,
      windowEndUtc: cellWindowEnd,
      sources,
      navWarningCitations,
      sha256: sha256String(cellCanonical),
    });
  }

  const verifiedCells = cells.filter((c) => c.status === 'verified_warning');
  const candidateCells = cells.filter((c) => c.status === 'candidate');
  const normalCells = cells.filter((c) => c.status === 'normal');

  let overallStatus: GnssCellStatus = 'unknown';
  if (verifiedCells.length > 0) overallStatus = 'verified_warning';
  else if (candidateCells.length > 0) overallStatus = 'candidate';
  else if (normalCells.length > 0) overallStatus = 'normal';

  const sources = [...globalSourceIds].sort().map(resolveSourceMeta);
  const packSha = sha256String(
    JSON.stringify({
      overallStatus,
      stale,
      windowStartUtc,
      windowEndUtc,
      pairedShips: pairedMmsis.size,
      cells: cells.map((c) => c.sha256),
    })
  );

  return {
    overallStatus,
    stale,
    evaluatedAtUtc,
    windowStartUtc,
    windowEndUtc,
    totalValidReports: validFixes.length,
    pairedShips: pairedMmsis.size,
    duplicateMmsiCollisionsDropped,
    sentinelReportsDropped,
    cells,
    verifiedCells,
    candidateCells,
    sources,
    sha256: packSha,
  };
}
