/**
 * K8 — Hourly Civilian AIS GNSS Safety Pack Builder (`scripts/build-gnss-safety-pack.ts`).
 *
 * Extends `scripts/probe-research-bc.mjs` Track B3 (`docs/research/gnss-interference.md`):
 * takes two keyless snapshots 3 minutes apart from CAELUS's open AIS providers (Fintraffic
 * Digitraffic CC BY 4.0 and Kystverket NLOD 2.0), loads `public/data/ports_index.json` for
 * the `<= 3.0 nm` port/shipyard/anchorage mooring safeguard, evaluates deterministic multi-vessel
 * physics signals (`S1`, `S2a/b/c`, `S3`), and atomically writes `gnss_safety_cells.json` ONLY
 * when at least one keyless feed answered (preserving any previous pack when all feeds fail).
 *
 * Usage:
 *   npx tsx scripts/build-gnss-safety-pack.ts --out /tmp/world-data/gnss_safety_cells.json [--prev /tmp/world-data/prev.json] [--interval-ms 180000] [--probe-only]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  evaluateGnssSafety,
  type GnssAisObservation,
  type GnssPortAnchor,
  type GnssSafetyPack,
} from '../src/domain/gnss';
import { isGnssSafetyPack } from '../functions/api/v1/world/gnss-safety';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_PORTS_INDEX = path.join(REPO_ROOT, 'public', 'data', 'ports_index.json');

export const DIGITRAFFIC_LOCATIONS_URL = 'https://meri.digitraffic.fi/api/ais/v1/locations';
export const KYSTVERKET_REALTIME_URL = 'https://kystdatahuset.kystverket.no/ws/api/ais/realtime/geojson';

export interface FeedProbeDiagnostic {
  readonly id: 'digitraffic' | 'kystverket';
  readonly snapshot: 1 | 2;
  readonly httpStatus: number | null;
  readonly durationMs: number;
  readonly observations: number;
  readonly ok: boolean;
  readonly reason: string;
}

export interface BuildGnssSafetyPackOptions {
  readonly fetchFn?: typeof fetch;
  readonly nowFn?: () => number;
  readonly sleepFn?: (ms: number) => Promise<void>;
  readonly intervalMs?: number;
  readonly timeoutMs?: number;
  readonly ports?: readonly GnssPortAnchor[];
  readonly previousAnomalousCells?: ReadonlySet<string>;
}

export interface BuildGnssSafetyPackResult {
  readonly wroteFile: boolean;
  readonly diagnostics: readonly FeedProbeDiagnostic[];
  readonly pack: GnssSafetyPack | null;
}

function argValue(name: string, fallback: string): string {
  const idx = process.argv.indexOf(`--${name}`);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1]! : fallback;
}

export function loadPortsIndexSync(filePath = DEFAULT_PORTS_INDEX): readonly GnssPortAnchor[] {
  try {
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
      ports?: Array<{ unlocode?: string; lat?: number; lon?: number }>;
    };
    if (!Array.isArray(parsed.ports)) return [];
    return parsed.ports
      .filter((p) => typeof p.lat === 'number' && typeof p.lon === 'number' && Number.isFinite(p.lat) && Number.isFinite(p.lon))
      .map((p) => ({ unlocode: p.unlocode, lat: p.lat!, lon: p.lon! }));
  } catch {
    return [];
  }
}

export function loadPreviousAnomalousCellsSync(prevPath: string | null): ReadonlySet<string> {
  if (!prevPath || !fs.existsSync(prevPath)) return new Set();
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(prevPath, 'utf8'));
    if (!isGnssSafetyPack(parsed)) return new Set();
    return new Set(
      parsed.cells
        .filter((c) => c.status === 'verified_warning' || c.status === 'candidate')
        .map((c) => c.cellId)
    );
  } catch {
    return new Set();
  }
}

function parseDigitrafficGeoJson(body: unknown, fallbackIso: string): GnssAisObservation[] {
  const features = (body as { features?: unknown[] } | null)?.features;
  if (!Array.isArray(features)) return [];
  const out: GnssAisObservation[] = [];
  for (const raw of features) {
    const f = raw as {
      mmsi?: number | string;
      geometry?: { coordinates?: [number, number] };
      properties?: {
        mmsi?: number | string;
        sog?: number;
        cog?: number;
        navStat?: number;
        timestampExternal?: number | string;
      };
    } | null;
    if (!f) continue;
    const mmsiRaw = f.mmsi ?? f.properties?.mmsi;
    const coords = f.geometry?.coordinates;
    if (mmsiRaw === undefined || !Array.isArray(coords) || coords.length < 2) continue;
    const tsRaw = f.properties?.timestampExternal;
    const reportedUtc =
      typeof tsRaw === 'number' && Number.isFinite(tsRaw)
        ? new Date(tsRaw).toISOString()
        : typeof tsRaw === 'string' && Number.isFinite(Date.parse(tsRaw))
          ? new Date(Date.parse(tsRaw)).toISOString()
          : fallbackIso;
    out.push({
      mmsi: String(mmsiRaw).trim(),
      lon: Number(coords[0]),
      lat: Number(coords[1]),
      sogKn: typeof f.properties?.sog === 'number' ? f.properties.sog : null,
      cogDeg: typeof f.properties?.cog === 'number' ? f.properties.cog : null,
      navStatus: typeof f.properties?.navStat === 'number' ? f.properties.navStat : null,
      reportedUtc,
      sourceId: 'digitraffic',
    });
  }
  return out;
}

function parseKystverketGeoJson(body: unknown, fallbackIso: string): GnssAisObservation[] {
  const features = (body as { features?: unknown[] } | null)?.features;
  if (!Array.isArray(features)) return [];
  const out: GnssAisObservation[] = [];
  for (const raw of features) {
    const f = raw as {
      geometry?: { coordinates?: [number, number] };
      properties?: Record<string, unknown>;
    } | null;
    if (!f || !Array.isArray(f.geometry?.coordinates) || f.geometry.coordinates.length < 2) continue;
    const p = f.properties ?? {};
    const mmsiRaw = p.mmsi ?? p.MMSI;
    if (mmsiRaw === undefined || mmsiRaw === null) continue;
    const tsRaw = p.msgtime ?? p.date_time_utc ?? p.timestamp;
    const reportedUtc =
      typeof tsRaw === 'string' && Number.isFinite(Date.parse(tsRaw))
        ? new Date(Date.parse(tsRaw)).toISOString()
        : typeof tsRaw === 'number' && Number.isFinite(tsRaw)
          ? new Date(tsRaw).toISOString()
          : fallbackIso;
    const imoRaw = p.imo ?? p.imo_num;
    const shipTypeRaw = p.ship_type ?? p.shiptype;
    const sogRaw = p.sog ?? p.speed;
    const cogRaw = p.cog ?? p.course;
    const navRaw = p.nav_status ?? p.navstat;
    out.push({
      mmsi: String(mmsiRaw).trim(),
      imo: imoRaw !== undefined && imoRaw !== null ? String(imoRaw) : null,
      lat: Number(f.geometry.coordinates[1]),
      lon: Number(f.geometry.coordinates[0]),
      sogKn: typeof sogRaw === 'number' ? sogRaw : null,
      cogDeg: typeof cogRaw === 'number' ? cogRaw : null,
      navStatus: typeof navRaw === 'number' ? navRaw : null,
      shipType: typeof shipTypeRaw === 'number' ? shipTypeRaw : null,
      reportedUtc,
      sourceId: 'kystverket',
    });
  }
  return out;
}

async function probeKeylessFeed(
  id: 'digitraffic' | 'kystverket',
  snapshot: 1 | 2,
  fetchFn: typeof fetch,
  nowFn: () => number,
  timeoutMs: number
): Promise<{ diagnostic: FeedProbeDiagnostic; observations: GnssAisObservation[] }> {
  const t0 = nowFn();
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  const url = id === 'digitraffic' ? DIGITRAFFIC_LOCATIONS_URL : KYSTVERKET_REALTIME_URL;
  const headers: Record<string, string> =
    id === 'digitraffic'
      ? {
          Accept: 'application/json',
          'Accept-Encoding': 'gzip',
          'Digitraffic-User': 'CAELUS-Maritime/gnss-safety-pack',
        }
      : {
          Accept: 'application/json',
          'User-Agent': 'CAELUS-Maritime/gnss-safety-pack (+https://github.com/borabirhekimoglu8-ops/CAELUS)',
        };
  try {
    const res = await fetchFn(url, { headers, signal: abort.signal });
    const durationMs = nowFn() - t0;
    if (!res.ok) {
      return {
        diagnostic: {
          id,
          snapshot,
          httpStatus: res.status,
          durationMs,
          observations: 0,
          ok: false,
          reason: `HTTP_${res.status}`,
        },
        observations: [],
      };
    }
    const json: unknown = await res.json();
    const fallbackIso = new Date(nowFn()).toISOString();
    const observations =
      id === 'digitraffic'
        ? parseDigitrafficGeoJson(json, fallbackIso)
        : parseKystverketGeoJson(json, fallbackIso);
    return {
      diagnostic: {
        id,
        snapshot,
        httpStatus: res.status,
        durationMs,
        observations: observations.length,
        ok: observations.length > 0,
        reason: observations.length > 0 ? 'ok' : 'EMPTY_FEATURES',
      },
      observations,
    };
  } catch (err) {
    return {
      diagnostic: {
        id,
        snapshot,
        httpStatus: null,
        durationMs: nowFn() - t0,
        observations: 0,
        ok: false,
        reason: err instanceof Error ? err.name : 'NETWORK_ERROR',
      },
      observations: [],
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function buildGnssSafetyPack(
  options: BuildGnssSafetyPackOptions = {}
): Promise<BuildGnssSafetyPackResult> {
  const fetchFn = options.fetchFn ?? fetch;
  const nowFn = options.nowFn ?? (() => Date.now());
  const sleepFn = options.sleepFn ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const intervalMs = options.intervalMs ?? 180_000;
  const timeoutMs = options.timeoutMs ?? 20_000;
  const ports = options.ports ?? loadPortsIndexSync();

  const snap1 = await Promise.all([
    probeKeylessFeed('digitraffic', 1, fetchFn, nowFn, timeoutMs),
    probeKeylessFeed('kystverket', 1, fetchFn, nowFn, timeoutMs),
  ]);

  if (intervalMs > 0) {
    await sleepFn(intervalMs);
  }

  const snap2 = await Promise.all([
    probeKeylessFeed('digitraffic', 2, fetchFn, nowFn, timeoutMs),
    probeKeylessFeed('kystverket', 2, fetchFn, nowFn, timeoutMs),
  ]);

  const diagnostics = [...snap1.map((s) => s.diagnostic), ...snap2.map((s) => s.diagnostic)];
  const allObs = [...snap1.flatMap((s) => s.observations), ...snap2.flatMap((s) => s.observations)];
  if (allObs.length === 0) {
    return { wroteFile: false, diagnostics, pack: null };
  }

  const nowMs = nowFn();
  const evaluation = evaluateGnssSafety(allObs, {
    nowMs,
    ports,
    previousAnomalousCells: options.previousAnomalousCells,
  });

  if (evaluation.totalValidReports === 0) {
    return { wroteFile: false, diagnostics, pack: null };
  }

  const pack: GnssSafetyPack = {
    schema_version: 1,
    generated_utc: evaluation.evaluatedAtUtc,
    window_start_utc: evaluation.windowStartUtc,
    window_end_utc: evaluation.windowEndUtc,
    snapshot_count: 2,
    stale: evaluation.stale,
    overall_status: evaluation.overallStatus,
    paired_ships: evaluation.pairedShips,
    verified_cell_count: evaluation.verifiedCells.length,
    candidate_cell_count: evaluation.candidateCells.length,
    sources: evaluation.sources,
    cells: evaluation.cells,
    sha256: evaluation.sha256,
  };

  return { wroteFile: false, diagnostics, pack };
}

export async function runGnssSafetyPackCli(
  outPath: string,
  options: BuildGnssSafetyPackOptions = {}
): Promise<BuildGnssSafetyPackResult> {
  const result = await buildGnssSafetyPack(options);
  if (!result.pack) return { ...result, wroteFile: false };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const tmpPath = `${outPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(result.pack));
  fs.renameSync(tmpPath, outPath);
  return { ...result, wroteFile: true };
}

export function formatGnssSafetySummaryMarkdown(
  result: BuildGnssSafetyPackResult,
  outPath: string,
  bytes: number | null
): string {
  const rows = result.diagnostics.map(
    (d) =>
      `| \`${d.id}\` | #${d.snapshot} | ${d.httpStatus ?? 'n/a'} | ${d.durationMs} ms | \`${d.ok ? 'ok' : 'fail'}\` | \`${d.reason}\` | ${d.observations} |`
  );
  return [
    '### K8 Civilian AIS GNSS Safety Pack Summary',
    `- **Overall status:** \`${result.pack?.overall_status ?? 'unknown'}\``,
    `- **Paired vessels:** \`${result.pack?.paired_ships ?? 0}\` · **Verified cells:** \`${result.pack?.verified_cell_count ?? 0}\` · **Candidate cells:** \`${result.pack?.candidate_cell_count ?? 0}\``,
    `- **Pack written:** ${result.wroteFile ? `yes (\`${outPath}\`, ${bytes ?? 0} bytes, SHA-256 \`${result.pack?.sha256.slice(0, 16)}\`)` : 'no (previous published pack stays untouched)'}`,
    '',
    '| Source | Snapshot | HTTP | Duration | Status | Reason | Reports |',
    '|---|---:|---:|---:|---|---|---:|',
    ...rows,
    '',
  ].join('\n');
}

async function main(): Promise<void> {
  const outPath = argValue('out', '/tmp/world-data/gnss_safety_cells.json');
  const prevRaw = argValue('prev', '');
  const intervalMs = Number(argValue('interval-ms', '180000'));
  const probeOnly = process.argv.includes('--probe-only');
  const previousAnomalousCells = loadPreviousAnomalousCellsSync(prevRaw || null);
  const options: BuildGnssSafetyPackOptions = {
    intervalMs: Number.isFinite(intervalMs) && intervalMs >= 0 ? intervalMs : 180_000,
    previousAnomalousCells,
  };
  const result = probeOnly
    ? await buildGnssSafetyPack(options)
    : await runGnssSafetyPackCli(outPath, options);
  const bytes = result.wroteFile && fs.existsSync(outPath) ? fs.statSync(outPath).size : null;
  process.stdout.write(formatGnssSafetySummaryMarkdown(result, outPath, bytes));
  if (!result.pack && !probeOnly) {
    process.stderr.write(
      `::warning::All keyless AIS feeds failed (${result.diagnostics.map((d) => `${d.id}#${d.snapshot}:${d.reason}`).join(', ')}); previous world-data-latest/gnss_safety_cells.json stays live.\n`
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    process.stderr.write(`build-gnss-safety-pack failed: ${String(err)}\n`);
    process.exit(1);
  });
}
