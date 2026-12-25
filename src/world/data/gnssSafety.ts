/**
 * K8 — World & Horizon GNSS Safety Data Adapter (`src/world/data/gnssSafety.ts`).
 *
 * Combines the hourly keyless pack (`/api/v1/world/gnss-safety`) with zero-extra-request
 * in-browser deterministic evaluation over rolling `StageShip` snapshots already loaded by the
 * World Stage (and local `caelus_daemon` NMEA feeds in offline/field mode).
 */
import {
  evaluateGnssSafety,
  type GnssAisObservation,
  type GnssCellStatus,
  type GnssPortAnchor,
  type GnssSafetyCell,
  type GnssSourceAttribution,
} from '../../domain/gnss';
import { sha256Hex } from '../../exports/sha256';
import type { Port } from './ports';
import type { StageShip } from './ships';

export interface GnssSafetyFeedState {
  readonly status: GnssCellStatus;
  readonly stale: boolean;
  readonly windowStartUtc: string | null;
  readonly windowEndUtc: string | null;
  readonly fetchedAtUtc: string | null;
  readonly pairedShips: number;
  readonly cells: readonly GnssSafetyCell[];
  readonly verifiedCells: readonly GnssSafetyCell[];
  readonly candidateCells: readonly GnssSafetyCell[];
  readonly sources: readonly GnssSourceAttribution[];
  readonly sha256: string | null;
  readonly reason: string | null;
}

interface RawEndpointPayload {
  readonly ok?: unknown;
  readonly overall_status?: unknown;
  readonly stale?: unknown;
  readonly generated_utc?: unknown;
  readonly fetched_at_utc?: unknown;
  readonly window_start_utc?: unknown;
  readonly window_end_utc?: unknown;
  readonly paired_ships?: unknown;
  readonly sources?: unknown;
  readonly cells?: unknown;
  readonly sha256?: unknown;
  readonly reason?: unknown;
}

function isValidStatus(v: unknown): v is GnssCellStatus {
  return v === 'unknown' || v === 'normal' || v === 'candidate' || v === 'verified_warning';
}

export function parseGnssSafetyEndpointReply(body: unknown): GnssSafetyFeedState {
  if (!body || typeof body !== 'object') {
    return {
      status: 'unknown',
      stale: false,
      windowStartUtc: null,
      windowEndUtc: null,
      fetchedAtUtc: null,
      pairedShips: 0,
      cells: [],
      verifiedCells: [],
      candidateCells: [],
      sources: [],
      sha256: null,
      reason: 'INVALID_JSON',
    };
  }
  const r = body as RawEndpointPayload;
  const cells: GnssSafetyCell[] = Array.isArray(r.cells)
    ? (r.cells as GnssSafetyCell[]).filter(
        (c) =>
          Boolean(c) &&
          typeof c.cellId === 'string' &&
          Array.isArray(c.bbox) &&
          c.bbox.length === 4 &&
          isValidStatus(c.status)
      )
    : [];
  const sources: GnssSourceAttribution[] = Array.isArray(r.sources)
    ? (r.sources as GnssSourceAttribution[]).filter((s) => Boolean(s) && typeof s.id === 'string' && typeof s.label === 'string')
    : [];
  const stale = r.stale === true;
  const verifiedCells = cells.filter((c) => c.status === 'verified_warning');
  const candidateCells = cells.filter((c) => c.status === 'candidate');
  const status: GnssCellStatus = isValidStatus(r.overall_status)
    ? r.overall_status
    : verifiedCells.length > 0
      ? 'verified_warning'
      : candidateCells.length > 0
        ? 'candidate'
        : cells.some((c) => c.status === 'normal')
          ? 'normal'
          : 'unknown';

  return {
    status,
    stale,
    windowStartUtc: typeof r.window_start_utc === 'string' ? r.window_start_utc : null,
    windowEndUtc: typeof r.window_end_utc === 'string' ? r.window_end_utc : typeof r.generated_utc === 'string' ? r.generated_utc : null,
    fetchedAtUtc: typeof r.fetched_at_utc === 'string' ? r.fetched_at_utc : null,
    pairedShips: typeof r.paired_ships === 'number' && Number.isFinite(r.paired_ships) ? r.paired_ships : 0,
    cells,
    verifiedCells,
    candidateCells,
    sources,
    sha256: typeof r.sha256 === 'string' ? r.sha256 : null,
    reason: typeof r.reason === 'string' ? r.reason : null,
  };
}

export async function fetchGnssSafetyFeed(signal?: AbortSignal): Promise<GnssSafetyFeedState> {
  try {
    const res = await fetch('/api/v1/world/gnss-safety', {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!res.ok) {
      return parseGnssSafetyEndpointReply({ overall_status: 'unknown', reason: `HTTP_${res.status}` });
    }
    return parseGnssSafetyEndpointReply(await res.json());
  } catch {
    return parseGnssSafetyEndpointReply({ overall_status: 'unknown', reason: 'NETWORK_ERROR' });
  }
}

const MAX_ROLLING_OBSERVATIONS = 6000;
const ROLLING_RETENTION_MS = 30 * 60_000;

/** Appends newly observed `StageShip` fixes into a bounded rolling buffer (deduplicated by `mmsi + reportedAt`). */
export function appendStageShipsToRollingBuffer(
  previous: readonly GnssAisObservation[],
  ships: readonly StageShip[],
  nowMs: number
): readonly GnssAisObservation[] {
  if (ships.length === 0) return previous;
  const cutoffMs = nowMs - ROLLING_RETENTION_MS;
  const kept = previous.filter((obs) => {
    const ms = Date.parse(obs.reportedUtc);
    return Number.isFinite(ms) && ms >= cutoffMs;
  });
  const seen = new Set(kept.map((o) => `${o.mmsi}@${o.reportedUtc}`));
  for (const s of ships) {
    if (!s.reportedAt) continue;
    const ms = Date.parse(s.reportedAt);
    if (!Number.isFinite(ms) || ms < cutoffMs) continue;
    const iso = new Date(ms).toISOString();
    const key = `${s.mmsi}@${iso}`;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push({
      mmsi: s.mmsi,
      imo: s.imo,
      name: s.name,
      lat: s.lat,
      lon: s.lon,
      sogKn: s.sogKn,
      cogDeg: s.headingDeg,
      shipType: s.shipType,
      reportedUtc: iso,
      sourceId: s.source || 'openwaters',
    });
  }
  if (kept.length <= MAX_ROLLING_OBSERVATIONS) return kept;
  return kept.slice(kept.length - MAX_ROLLING_OBSERVATIONS);
}

const STATUS_RANK: Readonly<Record<GnssCellStatus, number>> = {
  unknown: 0,
  normal: 1,
  candidate: 2,
  verified_warning: 3,
};

/**
 * Merges the scheduled server pack with zero-cost in-browser evaluation over already-loaded
 * `StageShip` fixes so both hourly global packs and live multi-poll local/regional tracks work.
 */
export function combinePackAndLiveGnssSafety(
  packFeed: GnssSafetyFeedState | null,
  rollingObservations: readonly GnssAisObservation[],
  ports: readonly Port[],
  nowMs: number
): GnssSafetyFeedState | null {
  if (!packFeed && rollingObservations.length === 0) return null;

  const portAnchors: readonly GnssPortAnchor[] = ports.map((p) => ({
    unlocode: p.unlocode,
    lat: p.lat,
    lon: p.lon,
  }));

  const liveEval =
    rollingObservations.length > 0
      ? evaluateGnssSafety(rollingObservations, { nowMs, ports: portAnchors })
      : null;

  if (!packFeed || (packFeed.cells.length === 0 && packFeed.status === 'unknown')) {
    if (!liveEval || liveEval.cells.length === 0) return packFeed;
    return {
      status: liveEval.overallStatus,
      stale: liveEval.stale,
      windowStartUtc: liveEval.windowStartUtc,
      windowEndUtc: liveEval.windowEndUtc,
      fetchedAtUtc: liveEval.evaluatedAtUtc,
      pairedShips: liveEval.pairedShips,
      cells: liveEval.cells,
      verifiedCells: liveEval.verifiedCells,
      candidateCells: liveEval.candidateCells,
      sources: liveEval.sources,
      sha256: liveEval.sha256,
      reason: null,
    };
  }

  if (!liveEval || liveEval.cells.length === 0) {
    return packFeed;
  }

  const byCell = new Map<string, GnssSafetyCell>();
  for (const c of packFeed.cells) byCell.set(c.cellId, c);
  for (const liveCell of liveEval.cells) {
    const existing = byCell.get(liveCell.cellId);
    if (
      !existing ||
      (existing.stale && !liveCell.stale) ||
      (!liveCell.stale && STATUS_RANK[liveCell.status] > STATUS_RANK[existing.status])
    ) {
      byCell.set(liveCell.cellId, liveCell);
    }
  }

  const mergedCells = [...byCell.values()].sort((a, b) => a.cellId.localeCompare(b.cellId));
  const verifiedCells = mergedCells.filter((c) => c.status === 'verified_warning');
  const candidateCells = mergedCells.filter((c) => c.status === 'candidate');
  const anyFresh = mergedCells.some((c) => !c.stale);
  const status: GnssCellStatus =
    verifiedCells.length > 0
      ? 'verified_warning'
      : candidateCells.length > 0
        ? 'candidate'
        : mergedCells.some((c) => c.status === 'normal')
          ? 'normal'
          : 'unknown';

  const sourceMap = new Map<string, GnssSourceAttribution>();
  for (const s of [...packFeed.sources, ...liveEval.sources]) sourceMap.set(s.id, s);

  const combinedSha = sha256Hex(
    new TextEncoder().encode(mergedCells.map((c) => c.sha256).join('|'))
  );

  return {
    status,
    stale: !anyFresh && packFeed.stale,
    windowStartUtc: liveEval.windowStartUtc ?? packFeed.windowStartUtc,
    windowEndUtc: liveEval.windowEndUtc ?? packFeed.windowEndUtc,
    fetchedAtUtc: liveEval.evaluatedAtUtc,
    pairedShips: Math.max(packFeed.pairedShips, liveEval.pairedShips),
    cells: mergedCells,
    verifiedCells,
    candidateCells,
    sources: [...sourceMap.values()],
    sha256: packFeed.sha256 ?? combinedSha,
    reason: null,
  };
}
