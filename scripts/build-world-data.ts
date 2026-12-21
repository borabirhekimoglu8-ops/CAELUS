/**
 * World Data pack builder (Prompt 32).
 *
 * Subcommands:
 *   npx tsx scripts/build-world-data.ts chokepoints --out /tmp/world-data/portwatch_chokepoints.json
 *
 * Queries IMF PortWatch (`Daily_Chokepoints_Data`) sequentially with polite pauses, honours both
 * HTTP `Retry-After` headers and ArcGIS Online JSON `error.code === 429` retry delays, and writes
 * nothing if rate-limited or failed so any previously published pack stays intact and ages into
 * `stale: true`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  PORTWATCH_24_CHOKEPOINTS,
  PORTWATCH_CHOKEPOINTS_HUB_DOWNLOAD_URL,
  PORTWATCH_DAILY_CHOKEPOINTS_META_URL,
  PORTWATCH_DAILY_CHOKEPOINTS_URL,
  PORTWATCH_LICENCE,
  PORTWATCH_PORTAL_URL,
  PORTWATCH_SOURCE_LABEL,
  computeChokepointMetrics,
  computePackObservedUtc,
  parseArcGisChokepointFeatures,
  parsePortWatchChokepointCsv,
  parseRetryAfterMs,
  type ChokepointDef,
  type ChokepointSummary,
  type PortWatchChokepointsPack,
  type PortWatchDailyTransitRow,
} from '../src/domain/portwatch/portwatch';

const CAELUS_EDGE_UA =
  'CAELUS-Maritime-OS/6.5 (+https://caelusmaritime.dev; compliant-maritime-telemetry)';

interface ArcGisQueryResponse {
  features?: Array<{ attributes?: Record<string, unknown> }>;
  exceededTransferLimit?: boolean;
  error?: { code?: number; message?: string; details?: unknown };
}

interface ArcGisLayerMetaResponse {
  editingInfo?: { dataLastEditDate?: number; lastEditDate?: number };
  error?: { code?: number; message?: string; details?: unknown };
}

interface ArcGisHubDownloadResponse {
  status?: string;
  cacheStatus?: string;
  resultUrl?: string;
  error?: { code?: number; message?: string; details?: unknown };
}

export interface BuildChokepointsPackOptions {
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
  nowFn?: () => number;
  pauseMs?: number;
  maxRetries?: number;
  batchSize?: number;
  defaultRetryMs?: number;
  timeoutMs?: number;
}

export interface BuildChokepointsPackResult {
  pack: PortWatchChokepointsPack;
  sourceMode: 'featureserver' | 'arcgis-hub-csv';
  queries: number;
  retries: number;
  rowsFetched: number;
  elapsedMs: number;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

function argValue(name: string, fallback: string): string {
  const idx = process.argv.indexOf(`--${name}`);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

async function fetchJsonPolite<T extends { error?: { code?: number; message?: string; details?: unknown } }>(
  url: string,
  opts: {
    fetchFn: typeof fetch;
    sleepFn: (ms: number) => Promise<void>;
    nowFn: () => number;
    maxRetries: number;
    defaultRetryMs: number;
    timeoutMs: number;
  }
): Promise<{ data: T; retries: number }> {
  let retries = 0;
  for (let attempt = 0; attempt <= opts.maxRetries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs);
    let resp: Response;
    try {
      resp = await opts.fetchFn(url, {
        method: 'GET',
        headers: {
          'User-Agent': CAELUS_EDGE_UA,
          Accept: 'application/json',
        },
        signal: ctrl.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      if (attempt < opts.maxRetries) {
        retries += 1;
        await opts.sleepFn(Math.min(30_000, 5_000 * (attempt + 1)));
        continue;
      }
      throw new Error(`UPSTREAM_FETCH_ERROR: ${String(err)}`, { cause: err });
    } finally {
      clearTimeout(timer);
    }

    const retryHeader = resp.headers.get('retry-after');
    let parsed: T | null = null;
    try {
      parsed = (await resp.json()) as T;
    } catch {
      parsed = null;
    }

    const isRateLimited = resp.status === 429 || parsed?.error?.code === 429;
    const isTransient = resp.status === 502 || resp.status === 503 || resp.status === 504;

    if (isRateLimited || isTransient) {
      if (attempt < opts.maxRetries) {
        const parsedDelay = parseRetryAfterMs(retryHeader, parsed?.error, opts.nowFn());
        const waitMs = parsedDelay !== null ? parsedDelay + 2_000 : opts.defaultRetryMs;
        retries += 1;
        await opts.sleepFn(waitMs);
        continue;
      }
      throw new Error(isRateLimited ? 'RATE_LIMITED' : `UPSTREAM_HTTP_${resp.status}`);
    }

    if (!resp.ok || !parsed) {
      throw new Error(`UPSTREAM_HTTP_${resp.status}`);
    }
    if (parsed.error) {
      throw new Error(`ARCGIS_ERROR_${parsed.error.code ?? 'UNKNOWN'}: ${parsed.error.message ?? ''}`);
    }
    return { data: parsed, retries };
  }
  throw new Error('RATE_LIMITED');
}

function isAllowedArcGisHubUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && (u.hostname === 'hub.arcgis.com' || u.hostname.endsWith('.arcgis.com'));
  } catch {
    return false;
  }
}

async function fetchHubCsvFallback(
  startIsoDate: string,
  opts: {
    fetchFn: typeof fetch;
    sleepFn: (ms: number) => Promise<void>;
    nowFn: () => number;
    maxRetries: number;
    defaultRetryMs: number;
    timeoutMs: number;
  }
): Promise<{ rows: PortWatchDailyTransitRow[]; queries: number; retries: number }> {
  let queries = 1;
  const meta = await fetchJsonPolite<ArcGisHubDownloadResponse>(PORTWATCH_CHOKEPOINTS_HUB_DOWNLOAD_URL, opts);
  let retries = meta.retries;
  const resultUrl = meta.data.resultUrl;
  if (typeof resultUrl !== 'string' || !isAllowedArcGisHubUrl(resultUrl)) {
    throw new Error('HUB_DOWNLOAD_URL_UNAVAILABLE');
  }

  for (let attempt = 0; attempt <= opts.maxRetries; attempt++) {
    queries += 1;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), Math.max(opts.timeoutMs, 45_000));
    let resp: Response;
    try {
      resp = await opts.fetchFn(resultUrl, {
        method: 'GET',
        headers: { 'User-Agent': CAELUS_EDGE_UA, Accept: 'text/csv, text/plain;q=0.9, */*;q=0.1' },
        signal: ctrl.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      if (attempt < opts.maxRetries) {
        retries += 1;
        await opts.sleepFn(Math.min(30_000, 5_000 * (attempt + 1)));
        continue;
      }
      throw new Error(`HUB_CSV_FETCH_ERROR: ${String(err)}`, { cause: err });
    } finally {
      clearTimeout(timer);
    }

    if (resp.status === 429 || resp.status === 502 || resp.status === 503 || resp.status === 504) {
      if (attempt < opts.maxRetries) {
        const parsedDelay = parseRetryAfterMs(resp.headers.get('retry-after'), null, opts.nowFn());
        const waitMs = parsedDelay !== null ? parsedDelay + 2_000 : opts.defaultRetryMs;
        retries += 1;
        await opts.sleepFn(waitMs);
        continue;
      }
      throw new Error(resp.status === 429 ? 'RATE_LIMITED' : `HUB_CSV_HTTP_${resp.status}`);
    }
    if (!resp.ok) {
      throw new Error(`HUB_CSV_HTTP_${resp.status}`);
    }
    const csvText = await resp.text();
    const rows = parsePortWatchChokepointCsv(csvText, startIsoDate);
    return { rows, queries, retries };
  }
  throw new Error('RATE_LIMITED');
}

/**
 * Sequentially queries IMF PortWatch for all 24 canonical chokepoints over the trailing 370 days,
 * pausing between requests and honouring `Retry-After` / ArcGIS 429 cooldowns. If the shared
 * FeatureServer 6,000 RU/min pool stays rate-limited after honouring `Retry-After`, falls back to
 * the exact same dataset's official pre-cached ArcGIS Hub CSV export.
 */
export async function buildPortWatchChokepointsPack(
  options: BuildChokepointsPackOptions = {}
): Promise<BuildChokepointsPackResult> {
  const fetchFn = options.fetchFn ?? fetch;
  const sleepFn = options.sleepFn ?? defaultSleep;
  const nowFn = options.nowFn ?? (() => Date.now());
  const pauseMs = options.pauseMs ?? 2_500;
  const maxRetries = options.maxRetries ?? 1;
  const batchSize = Math.max(1, Math.min(8, options.batchSize ?? 4));
  const defaultRetryMs = options.defaultRetryMs ?? 65_000;
  const timeoutMs = options.timeoutMs ?? 20_000;

  const t0 = nowFn();
  const startIsoDate = new Date(t0 - 370 * 86_400_000).toISOString().slice(0, 10);
  const netOpts = { fetchFn, sleepFn, nowFn, maxRetries, defaultRetryMs, timeoutMs };

  let queries = 0;
  let retries = 0;

  // Best-effort metadata query to capture ArcGIS dataLastEditDate without blocking if unavailable.
  let dataLastEditUtc: string | null = null;
  try {
    queries += 1;
    const metaRes = await fetchJsonPolite<ArcGisLayerMetaResponse>(PORTWATCH_DAILY_CHOKEPOINTS_META_URL, {
      ...netOpts,
      maxRetries: Math.min(1, maxRetries),
    });
    retries += metaRes.retries;
    const editMs = metaRes.data.editingInfo?.dataLastEditDate ?? metaRes.data.editingInfo?.lastEditDate;
    if (typeof editMs === 'number' && Number.isFinite(editMs)) {
      dataLastEditUtc = new Date(editMs).toISOString();
    }
  } catch {
    dataLastEditUtc = null;
  }

  const groups: ChokepointDef[][] = [];
  for (let i = 0; i < PORTWATCH_24_CHOKEPOINTS.length; i += batchSize) {
    groups.push(PORTWATCH_24_CHOKEPOINTS.slice(i, i + batchSize));
  }

  let allRows: PortWatchDailyTransitRow[] = [];
  let sourceMode: 'featureserver' | 'arcgis-hub-csv' = 'featureserver';
  try {
    for (let gIdx = 0; gIdx < groups.length; gIdx++) {
      const grp = groups[gIdx];
      const inClause = grp.map((c) => `'${c.portid.replace(/[^a-zA-Z0-9_]/g, '')}'`).join(',');
      const where = `portid IN (${inClause}) AND date >= DATE '${startIsoDate}'`;

      let offset = 0;
      let hasMore = true;
      while (hasMore) {
        if ((gIdx > 0 || offset > 0) && pauseMs > 0) {
          await sleepFn(pauseMs);
        }
        const params = new URLSearchParams({
          where,
          outFields: 'date,portid,portname,n_total,capacity',
          orderByFields: 'date ASC',
          resultRecordCount: '2000',
          resultOffset: String(offset),
          f: 'json',
        });
        const url = `${PORTWATCH_DAILY_CHOKEPOINTS_URL}?${params.toString()}`;
        queries += 1;
        const res = await fetchJsonPolite<ArcGisQueryResponse>(url, netOpts);
        retries += res.retries;
        if (!Array.isArray(res.data.features)) {
          throw new Error('ARCGIS_MISSING_FEATURES');
        }
        const parsedRows = parseArcGisChokepointFeatures(res.data.features);
        allRows.push(...parsedRows);
        if (res.data.exceededTransferLimit && res.data.features.length > 0 && offset < 20_000) {
          offset += res.data.features.length;
        } else {
          hasMore = false;
        }
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'RATE_LIMITED') {
      const hub = await fetchHubCsvFallback(startIsoDate, netOpts);
      allRows = hub.rows;
      queries += hub.queries;
      retries += hub.retries;
      sourceMode = 'arcgis-hub-csv';
    } else {
      throw err;
    }
  }

  const chokepoints: ChokepointSummary[] = PORTWATCH_24_CHOKEPOINTS.map((def) =>
    computeChokepointMetrics(
      def,
      allRows.filter((r) => r.portid === def.portid),
      `${PORTWATCH_DAILY_CHOKEPOINTS_URL}?where=portid%3D'${def.portid}'&f=json`
    )
  );

  const populatedCount = chokepoints.filter((c) => c.latestDate !== null && c.daily30d.length > 0).length;
  if (populatedCount === 0) {
    throw new Error('NO_CHOKEPOINT_ROWS_RETURNED');
  }

  const fetchedUtc = new Date(nowFn()).toISOString();
  const observedUtc = computePackObservedUtc(chokepoints);
  const disruptedCount = chokepoints.filter((c) => c.disruption).length;

  const pack: PortWatchChokepointsPack = {
    schema_version: 1,
    observed_utc: observedUtc,
    fetched_utc: fetchedUtc,
    data_last_edit_utc: dataLastEditUtc,
    estimate_label: PORTWATCH_SOURCE_LABEL,
    source_url: PORTWATCH_PORTAL_URL,
    licence: PORTWATCH_LICENCE,
    count: chokepoints.length,
    disrupted_count: disruptedCount,
    chokepoints,
  };

  return {
    pack,
    sourceMode,
    queries,
    retries,
    rowsFetched: allRows.length,
    elapsedMs: Math.max(0, nowFn() - t0),
  };
}

/** Writes the pack only when building succeeds; leaves any previous file untouched on failure. */
export async function runChokepointsCli(
  outPath: string,
  options: BuildChokepointsPackOptions = {}
): Promise<BuildChokepointsPackResult> {
  const result = await buildPortWatchChokepointsPack(options);
  const dir = path.dirname(outPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${outPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(result.pack));
  fs.renameSync(tmpPath, outPath);
  return result;
}

async function main(): Promise<void> {
  const subcommand = process.argv[2] ?? '';
  if (subcommand !== 'chokepoints') {
    process.stderr.write('Usage: npx tsx scripts/build-world-data.ts chokepoints --out <file>\n');
    process.exit(2);
  }
  const outPath = argValue('out', '/tmp/world-data/portwatch_chokepoints.json');
  const result = await runChokepointsCli(outPath);
  const bytes = fs.statSync(outPath).size;
  const populated = result.pack.chokepoints.filter((c) => c.latestDate !== null).length;
  process.stdout.write(
    [
      `- **IMF PortWatch chokepoints:** ${populated}/${result.pack.count} rows populated (${result.pack.disrupted_count} disrupted)`,
      `- **Observed date (latest data):** \`${result.pack.observed_utc ?? 'null'}\` (ArcGIS edit: \`${result.pack.data_last_edit_utc ?? 'null'}\`)`,
      `- **Fetched UTC:** \`${result.pack.fetched_utc}\``,
      `- **Pack:** \`${outPath}\` (${bytes} bytes, mode: \`${result.sourceMode}\`, ${result.rowsFetched} raw rows, ${result.queries} queries, ${result.retries} retries, ${(result.elapsedMs / 1000).toFixed(1)} s)`,
      '',
    ].join('\n')
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    process.stderr.write(`build-world-data failed (nothing written): ${String(err)}\n`);
    process.exit(1);
  });
}
