/**
 * `GET /api/v1/world/gnss-safety[?bbox=west,south,east,north]`
 *
 * Serves the hourly keyless civilian AIS GNSS position-anomaly safety pack
 * (`world-data-latest/gnss_safety_cells.json`, via Cloudflare KV mirror `CAELUS_FLAGS` first and
 * GitHub Release fallback) with `< 5 ms` Worker CPU cost.
 *
 * Honesty & civilian safety rules (`docs/roadmap/k8-gnss-civilian-design.md`):
 * - Never invents synthetic cells or claims "0 anomalies / clean" when no pack is available.
 * - Marks packs older than 90 minutes `stale: true` so the UI displays offline/aged cache provenance
 *   and suppresses active red `#b8452f` warning styling.
 * - Zero country, flag, actor, or emitter attribution fields exist in the payload.
 */
import { jsonResponse, type PagesContext, type PagesEnv } from '../../_shared';
import type { GnssCellStatus, GnssSafetyCell, GnssSafetyPack, GnssSourceAttribution } from '../../../../src/domain/gnss';
import { sha256Hex } from '../../../../src/exports/sha256';
import { GITHUB_RELEASE_BASE, withReleaseMirror } from '../_release_mirror';

export const GNSS_SAFETY_PACK_URL = `${GITHUB_RELEASE_BASE}world-data-latest/gnss_safety_cells.json`;
/** Hourly pack ages into `stale: true` after 90 minutes without a fresh keyless batch run. */
export const GNSS_SAFETY_PACK_STALE_MS = 90 * 60_000;

export interface GnssSafetyEndpointPayload {
  readonly ok: boolean;
  readonly overall_status: GnssCellStatus;
  readonly stale: boolean;
  readonly generated_utc: string | null;
  readonly fetched_at_utc: string;
  readonly window_start_utc: string | null;
  readonly window_end_utc: string | null;
  readonly paired_ships: number | null;
  readonly verified_cell_count: number;
  readonly candidate_cell_count: number;
  readonly sources: readonly GnssSourceAttribution[];
  readonly cells: readonly GnssSafetyCell[];
  readonly sha256: string;
  readonly reason: string | null;
}

export interface ParsedBBox {
  readonly west: number;
  readonly south: number;
  readonly east: number;
  readonly north: number;
}

export function parseOptionalBBox(raw: string | null): { ok: true; bbox: ParsedBBox | null } | { ok: false; error: string } {
  if (raw === null || raw.trim() === '') return { ok: true, bbox: null };
  const parts = raw.split(',').map((s) => Number(s.trim()));
  if (
    parts.length !== 4 ||
    parts.some((n) => !Number.isFinite(n)) ||
    parts[1]! < -90 ||
    parts[3]! > 90 ||
    parts[1]! > parts[3]! ||
    parts[0]! < -180 ||
    parts[0]! > 180 ||
    parts[2]! < -180 ||
    parts[2]! > 180
  ) {
    return { ok: false, error: 'INVALID_BBOX' };
  }
  return {
    ok: true,
    bbox: { west: parts[0]!, south: parts[1]!, east: parts[2]!, north: parts[3]! },
  };
}

function cellIntersectsBBox(cell: GnssSafetyCell, bbox: ParsedBBox): boolean {
  const [cWest, cSouth, cEast, cNorth] = cell.bbox;
  if (cNorth < bbox.south || cSouth > bbox.north) return false;
  if (bbox.west <= bbox.east) {
    return cEast >= bbox.west && cWest <= bbox.east;
  }
  // Date-line crossing bbox
  return cEast >= bbox.west || cWest <= bbox.east;
}

export function isGnssSafetyPack(value: unknown): value is GnssSafetyPack {
  if (!value || typeof value !== 'object') return false;
  const r = value as Record<string, unknown>;
  return (
    r.schema_version === 1 &&
    typeof r.generated_utc === 'string' &&
    Array.isArray(r.cells) &&
    Array.isArray(r.sources) &&
    typeof r.sha256 === 'string'
  );
}

export interface LoadGnssSafetyOptions {
  readonly env?: Pick<PagesEnv, 'CAELUS_FLAGS'>;
  readonly fetchFn?: typeof fetch;
  readonly nowFn?: () => number;
  readonly bbox?: ParsedBBox | null;
  readonly timeoutMs?: number;
}

export async function loadGnssSafetyEndpointPayload(
  options: LoadGnssSafetyOptions = {}
): Promise<GnssSafetyEndpointPayload> {
  const nowMs = (options.nowFn ?? Date.now)();
  const fetchedAtUtc = new Date(nowMs).toISOString();
  const baseFetch = options.fetchFn ?? fetch;
  const mirroredFetch = withReleaseMirror(options.env, baseFetch);
  const timeoutMs = options.timeoutMs ?? 6000;

  const unknownReply = (reason: string): GnssSafetyEndpointPayload => ({
    ok: false,
    overall_status: 'unknown',
    stale: false,
    generated_utc: null,
    fetched_at_utc: fetchedAtUtc,
    window_start_utc: null,
    window_end_utc: null,
    paired_ships: null,
    verified_cell_count: 0,
    candidate_cell_count: 0,
    sources: [],
    cells: [],
    sha256: sha256Hex(new TextEncoder().encode(`k8:unknown:${reason}:${fetchedAtUtc}`)),
    reason,
  });

  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    const res = await mirroredFetch(GNSS_SAFETY_PACK_URL, {
      headers: { Accept: 'application/json' },
      signal: abort.signal,
    });
    if (!res.ok) {
      return unknownReply(res.status === 404 ? 'PACK_NOT_PUBLISHED' : `UPSTREAM_HTTP_${res.status}`);
    }
    const parsed: unknown = await res.json();
    if (!isGnssSafetyPack(parsed)) {
      return unknownReply('INVALID_PACK_SCHEMA');
    }

    const refTimeMs = Date.parse(parsed.window_end_utc ?? parsed.generated_utc);
    const agedOut = !Number.isFinite(refTimeMs) || nowMs - refTimeMs > GNSS_SAFETY_PACK_STALE_MS;
    const stale = Boolean(parsed.stale) || agedOut;

    const filteredCells = (options.bbox
      ? parsed.cells.filter((c) => cellIntersectsBBox(c, options.bbox!))
      : parsed.cells
    ).map((c) => (stale && !c.stale ? { ...c, stale: true } : c));

    const verifiedCount = filteredCells.filter((c) => c.status === 'verified_warning').length;
    const candidateCount = filteredCells.filter((c) => c.status === 'candidate').length;
    const normalCount = filteredCells.filter((c) => c.status === 'normal').length;

    let overallStatus: GnssCellStatus = 'unknown';
    if (verifiedCount > 0) overallStatus = 'verified_warning';
    else if (candidateCount > 0) overallStatus = 'candidate';
    else if (normalCount > 0) overallStatus = 'normal';
    else if (!options.bbox) overallStatus = parsed.overall_status;

    return {
      ok: true,
      overall_status: overallStatus,
      stale,
      generated_utc: parsed.generated_utc,
      fetched_at_utc: fetchedAtUtc,
      window_start_utc: parsed.window_start_utc,
      window_end_utc: parsed.window_end_utc,
      paired_ships: parsed.paired_ships,
      verified_cell_count: verifiedCount,
      candidate_cell_count: candidateCount,
      sources: parsed.sources,
      cells: filteredCells,
      sha256: parsed.sha256,
      reason: null,
    };
  } catch {
    return unknownReply('PACK_UNAVAILABLE');
  } finally {
    clearTimeout(timer);
  }
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const url = new URL(context.request.url);
  const parsedBBox = parseOptionalBBox(url.searchParams.get('bbox'));
  if (!parsedBBox.ok) {
    return jsonResponse({ ok: false, error: parsedBBox.error }, 400);
  }
  const payload = await loadGnssSafetyEndpointPayload({
    env: context.env,
    bbox: parsedBBox.bbox,
  });
  return jsonResponse(payload, 200, {
    'Cache-Control': payload.ok ? 'public, max-age=60' : 'no-store',
  });
}
