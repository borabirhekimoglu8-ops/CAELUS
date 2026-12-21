/**
 * Pure analytics & parsing for IMF PortWatch chokepoint transits (24 strategic chokepoints)
 * and port activity (1,648 ports).
 *
 * All metrics are explicitly labelled as satellite AIS estimates from IMF PortWatch
 * (https://portwatch.imf.org, ArcGIS FeatureServers).
 */

export const PORTWATCH_SOURCE_LABEL = 'estimate from satellite AIS (IMF PortWatch)';
export const PORTWATCH_PORTAL_URL = 'https://portwatch.imf.org';
export const PORTWATCH_DAILY_CHOKEPOINTS_META_URL =
  'https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Chokepoints_Data/FeatureServer/0?f=json';
export const PORTWATCH_DAILY_CHOKEPOINTS_URL =
  'https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Chokepoints_Data/FeatureServer/0/query';
export const PORTWATCH_CHOKEPOINTS_HUB_DOWNLOAD_URL =
  'https://hub.arcgis.com/api/download/v1/items/3da2b9ca97684916b75c4013f95d18ab/csv?redirect=false&layers=0';
export const PORTWATCH_PORTS_DB_URL =
  'https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/PortWatch_ports_database/FeatureServer/0/query';
export const PORTWATCH_DAILY_PORTS_URL =
  'https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Ports_Data/FeatureServer/0/query';

export const WORLD_DATA_RELEASE_BASE =
  'https://github.com/borabirhekimoglu8-ops/CAELUS/releases/download/world-data-latest/';
export const PORTWATCH_CHOKEPOINTS_PACK_FILE = 'portwatch_chokepoints.json';
export const PORTWATCH_CHOKEPOINTS_PACK_URL =
  WORLD_DATA_RELEASE_BASE + PORTWATCH_CHOKEPOINTS_PACK_FILE;
export const PORTWATCH_LICENCE =
  'IMF Copyright and Usage (non-commercial with attribution; commercial reuse requires IMF written permission)';

/**
 * Daily pack fetch staleness (36 hours): the GitHub Actions job runs daily, so a single missed or
 * rate-limited run leaves the previous pack untouched and it transitions to `stale: true` after 36 h.
 */
export const PORTWATCH_FETCH_STALE_MS = 36 * 3_600_000;

/**
 * Observed data staleness (14 days): IMF PortWatch documents weekly releases every Tuesday at
 * 09:00 ET (https://portwatch.imf.org) with a 2–9 day satellite-AIS processing lag. Fourteen days
 * covers one full weekly publication cycle plus processing/holiday margin.
 */
export const PORTWATCH_OBSERVED_STALE_MS = 14 * 86_400_000;

/** Matches `WorldSourceSchema` in `src/contracts/worldData.ts` field-for-field. */
export interface WorldSourceMeta {
  id: string;
  label: string;
  url: string;
  licence: string;
  observed_utc: string | null;
  fetched_utc: string | null;
  stale: boolean;
  status: 'ok' | 'stale' | 'unknown';
  reason: string | null;
}

export interface PortWatchChokepointsPack {
  schema_version: 1;
  observed_utc: string | null;
  fetched_utc: string;
  data_last_edit_utc: string | null;
  estimate_label: string;
  source_url: string;
  licence: string;
  count: number;
  disrupted_count: number;
  chokepoints: ChokepointSummary[];
}

export interface ChokepointDef {
  portid: string;
  slug: string;
  name: string;
  lat: number;
  lon: number;
}

/** 24 canonical IMF PortWatch global maritime chokepoints. */
export const PORTWATCH_24_CHOKEPOINTS: readonly ChokepointDef[] = [
  { portid: 'chokepoint1', slug: 'suez', name: 'Suez Canal', lat: 30.5852, lon: 32.2654 },
  { portid: 'chokepoint2', slug: 'panama', name: 'Panama Canal', lat: 9.08, lon: -79.68 },
  { portid: 'chokepoint3', slug: 'bosphorus', name: 'Bosporus Strait', lat: 41.119, lon: 29.075 },
  { portid: 'chokepoint4', slug: 'bab_el_mandeb', name: 'Bab el-Mandeb Strait', lat: 12.5833, lon: 43.3333 },
  { portid: 'chokepoint5', slug: 'malacca', name: 'Malacca Strait', lat: 2.5, lon: 101.8 },
  { portid: 'chokepoint6', slug: 'hormuz', name: 'Strait of Hormuz', lat: 26.5667, lon: 56.25 },
  { portid: 'chokepoint7', slug: 'cape_of_good_hope', name: 'Cape of Good Hope', lat: -34.3587, lon: 18.4737 },
  { portid: 'chokepoint8', slug: 'gibraltar', name: 'Gibraltar Strait', lat: 35.9667, lon: -5.6 },
  { portid: 'chokepoint9', slug: 'dover', name: 'Dover Strait', lat: 51.0333, lon: 1.4833 },
  { portid: 'chokepoint10', slug: 'danish_straits', name: 'Danish Straits', lat: 55.65, lon: 11.0 },
  { portid: 'chokepoint11', slug: 'dardanelles', name: 'Dardanelles Strait', lat: 40.1467, lon: 26.4022 },
  { portid: 'chokepoint12', slug: 'taiwan', name: 'Taiwan Strait', lat: 24.48, lon: 119.53 },
  { portid: 'chokepoint13', slug: 'korea', name: 'Korea Strait', lat: 34.6, lon: 129.0 },
  { portid: 'chokepoint14', slug: 'tsugaru', name: 'Tsugaru Strait', lat: 41.5, lon: 140.6 },
  { portid: 'chokepoint15', slug: 'luzon', name: 'Luzon Strait', lat: 20.5, lon: 121.5 },
  { portid: 'chokepoint16', slug: 'lombok', name: 'Lombok Strait', lat: -8.76, lon: 115.72 },
  { portid: 'chokepoint17', slug: 'makassar', name: 'Makassar Strait', lat: -1.5, lon: 118.5 },
  { portid: 'chokepoint18', slug: 'sunda', name: 'Sunda Strait', lat: -6.0, lon: 105.85 },
  { portid: 'chokepoint19', slug: 'ombai', name: 'Ombai Strait', lat: -8.5, lon: 125.1 },
  { portid: 'chokepoint20', slug: 'torres', name: 'Torres Strait', lat: -10.5, lon: 142.2 },
  { portid: 'chokepoint21', slug: 'yucatan', name: 'Yucatan Channel', lat: 21.6, lon: -85.8 },
  { portid: 'chokepoint22', slug: 'windward', name: 'Windward Passage', lat: 20.0, lon: -73.8 },
  { portid: 'chokepoint23', slug: 'magellan', name: 'Magellan Strait', lat: -53.5, lon: -70.9 },
  { portid: 'chokepoint24', slug: 'bering', name: 'Bering Strait', lat: 65.7, lon: -168.9 },
];

export interface PortWatchDailyTransitRow {
  date: string; // YYYY-MM-DD
  portid: string;
  portname?: string;
  n_total: number;
  n_container?: number;
  n_tanker?: number;
  n_dry_bulk?: number;
  n_general_cargo?: number;
  n_roro?: number;
  capacity?: number;
}

export interface ChokepointSummary {
  portid: string;
  slug: string;
  name: string;
  lat: number;
  lon: number;
  latestDate: string | null;
  daily30d: Array<{ date: string; transits: number; capacity: number | null }>;
  avg7d: number | null;
  baseline1yAvg: number | null;
  baseline1yStd: number | null;
  pctVsBaseline: number | null;
  zScore: number | null;
  disruption: boolean;
  disruptionDirection: 'drop' | 'surge' | 'normal';
  source: string;
  sourceUrl: string;
}

export interface PortWatchDailyPortRow {
  date: string; // YYYY-MM-DD
  portid: string;
  portname?: string;
  portcalls: number;
  portcalls_container?: number;
  portcalls_tanker?: number;
  portcalls_dry_bulk?: number;
  portcalls_general_cargo?: number;
  portcalls_roro?: number;
  import?: number;
  export?: number;
}

export interface PortActivitySummary {
  portid: string;
  portname: string;
  unlocode: string | null;
  latestDate: string | null;
  daily30d: Array<{ date: string; portcalls: number; importMt: number | null; exportMt: number | null }>;
  avg7d: number | null;
  avg30d: number | null;
  trendPct: number | null;
  trendDirection: 'up' | 'down' | 'flat' | 'unknown';
  estimateLabel: string;
  source: string;
  sourceUrl: string;
}

export function normalizeArcGisDate(raw: unknown): string | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
    if (m) return m[1];
    const ms = Date.parse(trimmed);
    if (Number.isFinite(ms)) return new Date(ms).toISOString().slice(0, 10);
  }
  return null;
}

export function parseArcGisChokepointFeatures(
  features: Array<{ attributes?: Record<string, unknown> }> | null | undefined
): PortWatchDailyTransitRow[] {
  if (!Array.isArray(features)) return [];
  const rows: PortWatchDailyTransitRow[] = [];
  for (const f of features) {
    const a = f?.attributes;
    if (!a) continue;
    const date = normalizeArcGisDate(a.date);
    const portid = String(a.portid ?? '').trim();
    const nTotal = Number(a.n_total);
    if (!date || !portid || !Number.isFinite(nTotal)) continue;
    rows.push({
      date,
      portid,
      portname: typeof a.portname === 'string' ? a.portname : undefined,
      n_total: nTotal,
      n_container: Number.isFinite(Number(a.n_container)) ? Number(a.n_container) : undefined,
      n_tanker: Number.isFinite(Number(a.n_tanker)) ? Number(a.n_tanker) : undefined,
      n_dry_bulk: Number.isFinite(Number(a.n_dry_bulk)) ? Number(a.n_dry_bulk) : undefined,
      n_general_cargo: Number.isFinite(Number(a.n_general_cargo)) ? Number(a.n_general_cargo) : undefined,
      n_roro: Number.isFinite(Number(a.n_roro)) ? Number(a.n_roro) : undefined,
      capacity: Number.isFinite(Number(a.capacity)) ? Number(a.capacity) : undefined,
    });
  }
  return rows;
}

export function parseArcGisPortFeatures(
  features: Array<{ attributes?: Record<string, unknown> }> | null | undefined
): PortWatchDailyPortRow[] {
  if (!Array.isArray(features)) return [];
  const rows: PortWatchDailyPortRow[] = [];
  for (const f of features) {
    const a = f?.attributes;
    if (!a) continue;
    const date = normalizeArcGisDate(a.date);
    const portid = String(a.portid ?? '').trim();
    const calls = Number(a.portcalls);
    if (!date || !portid || !Number.isFinite(calls)) continue;
    rows.push({
      date,
      portid,
      portname: typeof a.portname === 'string' ? a.portname : undefined,
      portcalls: calls,
      portcalls_container: Number.isFinite(Number(a.portcalls_container)) ? Number(a.portcalls_container) : undefined,
      portcalls_tanker: Number.isFinite(Number(a.portcalls_tanker)) ? Number(a.portcalls_tanker) : undefined,
      portcalls_dry_bulk: Number.isFinite(Number(a.portcalls_dry_bulk)) ? Number(a.portcalls_dry_bulk) : undefined,
      portcalls_general_cargo: Number.isFinite(Number(a.portcalls_general_cargo)) ? Number(a.portcalls_general_cargo) : undefined,
      portcalls_roro: Number.isFinite(Number(a.portcalls_roro)) ? Number(a.portcalls_roro) : undefined,
      import: Number.isFinite(Number(a.import)) ? Number(a.import) : undefined,
      export: Number.isFinite(Number(a.export)) ? Number(a.export) : undefined,
    });
  }
  return rows;
}

export function computeChokepointMetrics(
  def: ChokepointDef,
  rows: PortWatchDailyTransitRow[],
  sourceUrl = PORTWATCH_DAILY_CHOKEPOINTS_URL
): ChokepointSummary {
  // Deduplicate by date and sort chronologically ascending
  const byDate = new Map<string, PortWatchDailyTransitRow>();
  for (const r of rows) {
    if (r.portid === def.portid) byDate.set(r.date, r);
  }
  const sorted = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  if (sorted.length === 0) {
    return {
      portid: def.portid,
      slug: def.slug,
      name: def.name,
      lat: def.lat,
      lon: def.lon,
      latestDate: null,
      daily30d: [],
      avg7d: null,
      baseline1yAvg: null,
      baseline1yStd: null,
      pctVsBaseline: null,
      zScore: null,
      disruption: false,
      disruptionDirection: 'normal',
      source: PORTWATCH_SOURCE_LABEL,
      sourceUrl,
    };
  }

  const last365 = sorted.slice(-365);
  const last30 = sorted.slice(-30);
  const last7 = sorted.slice(-7);
  // Baseline excludes the most recent 7 days when >= 30 days exist so an active disruption doesn't dilute its own baseline
  const baselinePool = last365.length >= 30 ? last365.slice(0, -7) : last365;

  const mean = (vals: number[]) => vals.reduce((s, v) => s + v, 0) / vals.length;
  const avg7d = mean(last7.map((r) => r.n_total));
  const baselineVals = baselinePool.map((r) => r.n_total);
  const baselineMean = mean(baselineVals);
  const variance =
    baselineVals.reduce((s, v) => s + (v - baselineMean) ** 2, 0) / Math.max(1, baselineVals.length);
  const baselineStd = Math.sqrt(variance);

  // Use standard error of 7-day sample or daily std? Task specifies z-score > 2 against 1-year daily baseline distribution.
  const zScore = baselineStd > 0.0001 ? Number(((avg7d - baselineMean) / baselineStd).toFixed(2)) : 0;
  const pctVsBaseline =
    baselineMean > 0 ? Number((((avg7d - baselineMean) / baselineMean) * 100).toFixed(1)) : null;
  const disruption = Math.abs(zScore) > 2;
  const disruptionDirection: 'drop' | 'surge' | 'normal' = !disruption
    ? 'normal'
    : zScore < 0
      ? 'drop'
      : 'surge';

  return {
    portid: def.portid,
    slug: def.slug,
    name: sorted[sorted.length - 1]?.portname || def.name,
    lat: def.lat,
    lon: def.lon,
    latestDate: sorted[sorted.length - 1].date,
    daily30d: last30.map((r) => ({
      date: r.date,
      transits: r.n_total,
      capacity: typeof r.capacity === 'number' ? Math.round(r.capacity) : null,
    })),
    avg7d: Number(avg7d.toFixed(1)),
    baseline1yAvg: Number(baselineMean.toFixed(1)),
    baseline1yStd: Number(baselineStd.toFixed(2)),
    pctVsBaseline,
    zScore,
    disruption,
    disruptionDirection,
    source: PORTWATCH_SOURCE_LABEL,
    sourceUrl,
  };
}

export function computePortActivityMetrics(
  portid: string,
  portname: string,
  unlocode: string | null,
  rows: PortWatchDailyPortRow[],
  sourceUrl = PORTWATCH_DAILY_PORTS_URL
): PortActivitySummary {
  const byDate = new Map<string, PortWatchDailyPortRow>();
  for (const r of rows) {
    if (r.portid === portid) byDate.set(r.date, r);
  }
  const sorted = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  const last30 = sorted.slice(-30);
  if (last30.length === 0) {
    return {
      portid,
      portname,
      unlocode,
      latestDate: null,
      daily30d: [],
      avg7d: null,
      avg30d: null,
      trendPct: null,
      trendDirection: 'unknown',
      estimateLabel: PORTWATCH_SOURCE_LABEL,
      source: PORTWATCH_SOURCE_LABEL,
      sourceUrl,
    };
  }

  const last7 = last30.slice(-7);
  const avg7d = last7.reduce((s, r) => s + r.portcalls, 0) / last7.length;
  const avg30d = last30.reduce((s, r) => s + r.portcalls, 0) / last30.length;
  const trendPct = avg30d > 0 ? Number((((avg7d - avg30d) / avg30d) * 100).toFixed(1)) : null;
  const trendDirection: 'up' | 'down' | 'flat' | 'unknown' =
    trendPct === null ? 'unknown' : trendPct >= 5 ? 'up' : trendPct <= -5 ? 'down' : 'flat';

  return {
    portid,
    portname: last30[last30.length - 1]?.portname || portname,
    unlocode,
    latestDate: last30[last30.length - 1].date,
    daily30d: last30.map((r) => ({
      date: r.date,
      portcalls: r.portcalls,
      importMt: typeof r.import === 'number' ? Number(r.import.toFixed(1)) : null,
      exportMt: typeof r.export === 'number' ? Number(r.export.toFixed(1)) : null,
    })),
    avg7d: Number(avg7d.toFixed(1)),
    avg30d: Number(avg30d.toFixed(1)),
    trendPct,
    trendDirection,
    estimateLabel: PORTWATCH_SOURCE_LABEL,
    source: PORTWATCH_SOURCE_LABEL,
    sourceUrl,
  };
}

/**
 * Returns the newest valid `YYYY-MM-DD` observation date across all chokepoints as an ISO UTC
 * timestamp (`YYYY-MM-DDT00:00:00.000Z`), keeping data date distinct from pack fetch time.
 */
export function computePackObservedUtc(chokepoints: readonly ChokepointSummary[]): string | null {
  let newest: string | null = null;
  for (const cp of chokepoints) {
    const d = typeof cp.latestDate === 'string' ? cp.latestDate.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    if (newest === null || d > newest) newest = d;
  }
  return newest ? `${newest}T00:00:00.000Z` : null;
}

export function isPortWatchChokepointsPack(value: unknown): value is PortWatchChokepointsPack {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    v.schema_version === 1 &&
    typeof v.fetched_utc === 'string' &&
    v.fetched_utc.length >= 10 &&
    (v.observed_utc === null || typeof v.observed_utc === 'string') &&
    Array.isArray(v.chokepoints)
  );
}

/**
 * Builds the `WorldSource` status block for the published PortWatch chokepoints pack.
 * Separates the data observation date (`observed_utc`) from CAELUS's fetch time (`fetched_utc`).
 */
export function evaluatePortWatchPackSource(
  pack: PortWatchChokepointsPack | null,
  nowMs: number,
  errorReason: string | null = null
): WorldSourceMeta {
  if (!pack || !Array.isArray(pack.chokepoints) || pack.chokepoints.length === 0) {
    return {
      id: 'portwatch-chokepoints',
      label: 'IMF PortWatch Chokepoints',
      url: PORTWATCH_PORTAL_URL,
      licence: PORTWATCH_LICENCE,
      observed_utc: null,
      fetched_utc: null,
      stale: false,
      status: 'unknown',
      reason: errorReason ?? 'PACK_UNAVAILABLE',
    };
  }

  const observedUtc = pack.observed_utc ?? computePackObservedUtc(pack.chokepoints);
  const fetchedMs = Date.parse(pack.fetched_utc);
  const observedMs = observedUtc ? Date.parse(observedUtc) : Number.NaN;

  const fetchStale = !Number.isFinite(fetchedMs) || nowMs - fetchedMs > PORTWATCH_FETCH_STALE_MS;
  const dataStale = Number.isFinite(observedMs) && nowMs - observedMs > PORTWATCH_OBSERVED_STALE_MS;

  if (fetchStale || dataStale) {
    return {
      id: 'portwatch-chokepoints',
      label: 'IMF PortWatch Chokepoints',
      url: pack.source_url || PORTWATCH_PORTAL_URL,
      licence: pack.licence || PORTWATCH_LICENCE,
      observed_utc: observedUtc,
      fetched_utc: pack.fetched_utc,
      stale: true,
      status: 'stale',
      reason: fetchStale ? 'PACK_STALE' : 'DATA_BEHIND_SCHEDULE',
    };
  }

  return {
    id: 'portwatch-chokepoints',
    label: 'IMF PortWatch Chokepoints',
    url: pack.source_url || PORTWATCH_PORTAL_URL,
    licence: pack.licence || PORTWATCH_LICENCE,
    observed_utc: observedUtc,
    fetched_utc: pack.fetched_utc,
    stale: false,
    status: 'ok',
    reason: null,
  };
}

/**
 * Parses retry delay in milliseconds from either an HTTP `Retry-After` header (delta-seconds or
 * HTTP-date) or an ArcGIS Online JSON error body (`"Retry after 60 sec."` inside `error.details`).
 */
export function parseRetryAfterMs(
  retryAfterHeader: string | null,
  arcGisError?: { code?: number; message?: string; details?: unknown } | null,
  nowMs?: number
): number | null {
  const clamp = (ms: number) => Math.max(1_000, Math.min(180_000, Math.round(ms)));

  if (retryAfterHeader) {
    const trimmed = retryAfterHeader.trim();
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
      return clamp(Number(trimmed) * 1_000);
    }
    const targetMs = Date.parse(trimmed);
    if (Number.isFinite(targetMs) && typeof nowMs === 'number' && Number.isFinite(nowMs)) {
      const diff = targetMs - nowMs;
      if (diff > 0) return clamp(diff);
    }
  }

  if (arcGisError) {
    const texts: string[] = [];
    if (typeof arcGisError.message === 'string') texts.push(arcGisError.message);
    if (Array.isArray(arcGisError.details)) {
      for (const item of arcGisError.details) {
        if (typeof item === 'string') texts.push(item);
      }
    } else if (typeof arcGisError.details === 'string') {
      texts.push(arcGisError.details);
    }
    for (const t of texts) {
      const m = /retry\s+after\s+(\d+(?:\.\d+)?)\s*(?:sec|seconds?|s\b)/i.exec(t);
      if (m) return clamp(Number(m[1]) * 1_000);
    }
  }

  return null;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

const CANONICAL_CHOKEPOINT_IDS = new Set(PORTWATCH_24_CHOKEPOINTS.map((c) => c.portid));

/**
 * Parses the official IMF PortWatch ArcGIS Hub CSV (`Daily_Chokepoints_Data`, item
 * `3da2b9ca97684916b75c4013f95d18ab`), keeping only the 24 canonical chokepoints on or after
 * `startIsoDate` (`YYYY-MM-DD`). Normalizes `YYYY/MM/DD` without local-timezone drift.
 */
export function parsePortWatchChokepointCsv(
  csvText: string,
  startIsoDate: string
): PortWatchDailyTransitRow[] {
  const lines = csvText.split(/\r?\n/);
  if (lines.length < 2) return [];
  const header = splitCsvLine(lines[0].replace(/^\uFEFF/, '')).map((h) => h.trim().toLowerCase());
  const iDate = header.indexOf('date');
  const iPortId = header.indexOf('portid');
  const iPortName = header.indexOf('portname');
  const iTotal = header.indexOf('n_total');
  const iCapacity = header.indexOf('capacity');
  if (iDate < 0 || iPortId < 0 || iTotal < 0) return [];

  const rows: PortWatchDailyTransitRow[] = [];
  for (let idx = 1; idx < lines.length; idx++) {
    const line = lines[idx];
    if (!line) continue;
    const cols = splitCsvLine(line);
    const portid = (cols[iPortId] ?? '').trim();
    if (!CANONICAL_CHOKEPOINT_IDS.has(portid)) continue;
    const rawDate = (cols[iDate] ?? '').trim();
    const dm = /^(\d{4})[/-](\d{2})[/-](\d{2})/.exec(rawDate);
    if (!dm) continue;
    const date = `${dm[1]}-${dm[2]}-${dm[3]}`;
    if (date < startIsoDate) continue;
    const nTotal = Number(cols[iTotal]);
    if (!Number.isFinite(nTotal)) continue;
    const capVal = iCapacity >= 0 ? Number(cols[iCapacity]) : Number.NaN;
    const portname = iPortName >= 0 ? (cols[iPortName] ?? '').trim() : '';
    rows.push({
      date,
      portid,
      portname: portname || undefined,
      n_total: nTotal,
      capacity: Number.isFinite(capVal) ? capVal : undefined,
    });
  }
  return rows;
}
