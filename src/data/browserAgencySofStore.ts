/**
 * Browser-side BIMCO SOF store and agency scorecard, used when no CARBON daemon is connected
 * (for example on app.caelusmaritime.dev). It mirrors the daemon's rules in
 * crates/caelus_daemon/src/agencies_sof.rs:
 *  - turnaround = ATD − (NOR tendered, else All Fast), in whole minutes; negative is rejected;
 *  - deductible delay = sum of deductible event durations, else the manual figure;
 *  - net laytime = max(0, turnaround − deductible);
 *  - seal = SHA-256 over the RFC 8785 (JCS) canonical JSON of the record;
 *  - scorecard axes and weights are the daemon's; an axis with no evidence is null, never 0.
 * Records live in this browser's localStorage only; nothing is invented.
 */
import type {
  BimcoSofEvent,
  BimcoSofRecord,
  CreateBimcoSofPayload,
  GlobalAgencyRecord,
  GlobalAgencyScorecard,
} from './globalAgencySofClient';

const KEY = 'caelus.bimco-sof.v1';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function storage(): Store | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadBrowserSofs(store: Store | null = storage()): BimcoSofRecord[] {
  if (!store) return [];
  try {
    const raw = store.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as BimcoSofRecord[]) : [];
  } catch {
    return [];
  }
}

function saveBrowserSofs(list: BimcoSofRecord[], store: Store | null = storage()): void {
  store?.setItem(KEY, JSON.stringify(list));
}

/** RFC 8785 canonical JSON for the value shapes used here (no non-finite numbers). */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map((x) => canonicalJson(x)).join(',')}]`;
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(',')}}`;
}

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b: Uint8Array = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function cleanOpt(s: string | null | undefined): string | null {
  const t = (s ?? '').trim();
  return t ? t : null;
}

function isoOrNull(s: string | null | undefined, field: string): string | null {
  const t = cleanOpt(s);
  if (!t) return null;
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) throw new Error(`INVALID_TIMESTAMP: ${field}`);
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** Validates and seals one SOF exactly as the daemon does, without storing it. */
export async function buildSofRecord(payload: CreateBimcoSofPayload, nowIso: string): Promise<BimcoSofRecord> {
  const imo = (payload.vessel_imo || '').trim();
  if (!/^\d{7}$/.test(imo)) throw new Error('INVALID_IMO: vessel_imo must be 7 digits');
  const unlocode = (payload.unlocode || '').trim().toUpperCase();
  if (!/^[A-Z]{2}[A-Z0-9]{3}$/.test(unlocode)) throw new Error('INVALID_UNLOCODE');
  const sof_id = cleanOpt(payload.sof_id)?.toLowerCase() ?? uuid();
  const nor = isoOrNull(payload.nor_tendered_utc, 'nor_tendered_utc');
  const allFast = isoOrNull(payload.all_fast_utc, 'all_fast_utc');
  const atd = isoOrNull(payload.atd_utc, 'atd_utc');

  let dedSum = 0;
  const events: BimcoSofEvent[] = (payload.events ?? []).map((ev) => {
    const code = (ev.event_code || '').trim().toUpperCase();
    if (!code) throw new Error('INVALID_EVENT_CODE: event_code cannot be empty');
    const ts = isoOrNull(ev.timestamp_utc, 'event timestamp_utc');
    if (!ts) throw new Error('INVALID_EVENT_TIMESTAMP');
    const dur = ev.duration_minutes ?? null;
    if (dur != null && (!Number.isInteger(dur) || dur < 0)) throw new Error('INVALID_EVENT_DURATION');
    if (dur != null && ev.is_deductible) dedSum += dur;
    return {
      event_id: cleanOpt(ev.event_id)?.toLowerCase() ?? uuid(),
      sof_id,
      event_code: code,
      timestamp_utc: ts,
      duration_minutes: dur,
      is_deductible: Boolean(ev.is_deductible),
      remarks_i18n_key: cleanOpt(ev.remarks_i18n_key),
      recorded_by: cleanOpt(ev.recorded_by),
    };
  });
  events.sort((a, b) => a.timestamp_utc.localeCompare(b.timestamp_utc) || a.event_id.localeCompare(b.event_id));

  let deductible: number;
  if (events.length > 0 && dedSum > 0) deductible = dedSum;
  else {
    deductible = payload.deductible_delay_minutes ?? 0;
    if (deductible < 0) throw new Error('INVALID_DEDUCTIBLE_DELAY: must be >= 0');
  }
  const start = nor ?? allFast;
  let total: number | null = null;
  if (start && atd) {
    const diff = (Date.parse(atd) - Date.parse(start)) / 1000;
    if (diff < 0) throw new Error('NEGATIVE_TURNAROUND: atd_utc cannot precede nor_tendered_utc / all_fast_utc');
    total = Math.floor(diff / 60);
  }
  const net = total == null ? null : Math.max(0, total - deductible);
  const created = nowIso.replace(/\.\d{3}Z$/, 'Z');
  const body = {
    sof_id,
    vessel_imo: imo,
    unlocode,
    agency_id: cleanOpt(payload.agency_id)?.toLowerCase() ?? null,
    voyage_number: cleanOpt(payload.voyage_number),
    berth_or_terminal: cleanOpt(payload.berth_or_terminal),
    nor_tendered_utc: nor,
    all_fast_utc: allFast,
    atd_utc: atd,
    total_turnaround_minutes: total,
    deductible_delay_minutes: deductible,
    net_laytime_minutes: net,
    created_at_utc: created,
    events,
  };
  return { ...body, sha256_seal: await sha256Hex(canonicalJson(body)) };
}

export async function createBrowserSof(payload: CreateBimcoSofPayload): Promise<BimcoSofRecord> {
  const rec = await buildSofRecord(payload, new Date().toISOString());
  const list = loadBrowserSofs().filter((r) => r.sof_id !== rec.sof_id);
  list.push(rec);
  saveBrowserSofs(list);
  return rec;
}

export function listBrowserSofs(filter: { vessel_imo?: string; unlocode?: string } = {}): BimcoSofRecord[] {
  return loadBrowserSofs()
    .filter((r) => (!filter.vessel_imo || r.vessel_imo === filter.vessel_imo) && (!filter.unlocode || r.unlocode === filter.unlocode.toUpperCase()))
    .sort((a, b) => b.created_at_utc.localeCompare(a.created_at_utc));
}

function csvCell(s: string): string {
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Same columns and RFC 4180 layout as the daemon export. */
export function exportSofRecord(rec: BimcoSofRecord, format: 'csv' | 'json'): { contentType: string; body: string } {
  if (format === 'json') return { contentType: 'application/json; charset=utf-8', body: canonicalJson(rec) };
  const headers = [
    'sof_id', 'vessel_imo', 'unlocode', 'agency_id', 'voyage_number', 'berth_or_terminal', 'nor_tendered_utc',
    'all_fast_utc', 'atd_utc', 'total_turnaround_minutes', 'deductible_delay_minutes', 'net_laytime_minutes',
    'sha256_seal', 'event_id', 'event_code', 'event_timestamp_utc', 'event_duration_minutes', 'event_is_deductible',
    'event_remarks_i18n_key', 'event_recorded_by',
  ];
  const s = (v: string | number | null) => (v == null ? '' : String(v));
  const base = [
    rec.sof_id, rec.vessel_imo, rec.unlocode, s(rec.agency_id), s(rec.voyage_number), s(rec.berth_or_terminal),
    s(rec.nor_tendered_utc), s(rec.all_fast_utc), s(rec.atd_utc), s(rec.total_turnaround_minutes),
    s(rec.deductible_delay_minutes), s(rec.net_laytime_minutes), rec.sha256_seal,
  ];
  const rows =
    rec.events.length === 0
      ? [[...base, '', '', '', '', '', '', '']]
      : rec.events.map((e) => [
          ...base, e.event_id, e.event_code, e.timestamp_utc, s(e.duration_minutes), e.is_deductible ? '1' : '0',
          s(e.remarks_i18n_key), s(e.recorded_by),
        ]);
  const body = [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  return { contentType: 'text/csv; charset=utf-8', body };
}

export function exportBrowserSof(sofId: string, format: 'csv' | 'json'): { contentType: string; body: string } {
  const rec = loadBrowserSofs().find((r) => r.sof_id === sofId);
  if (!rec) throw new Error(`SOF_NOT_FOUND: ${sofId}`);
  return exportSofRecord(rec, format);
}

/** Daemon methodology (agencies_sof.rs recompute_and_store_scorecard) over what the browser knows. */
export async function computeAgencyScorecard(
  agency: GlobalAgencyRecord,
  unlocode: string | undefined,
  sofs: BimcoSofRecord[],
  nowIso: string
): Promise<GlobalAgencyScorecard> {
  const creds = agency.accreditations ?? [];
  const accreditation_score =
    creds.length === 0
      ? null
      : Math.min(
          100,
          creds.reduce((p, c) => {
            const up = c.toUpperCase();
            return p + (up.includes('FONASBA') ? 40 : up.includes('BIMCO') ? 35 : up.includes('ISO') ? 25 : 20);
          }, 0)
        );
  const cov = agency.port_coverage.filter((c) => !unlocode || c.unlocode === unlocode);
  const services = new Set(cov.flatMap((c) => c.services));
  const service_breadth_score = services.size === 0 ? null : Math.min(100, (services.size / 8) * 100);
  const globalPorts = agency.port_coverage.length;
  const port_network_score =
    globalPorts === 0 && cov.length === 0
      ? null
      : Math.min(100, (Math.log1p(globalPorts) / Math.log1p(25)) * 80 + (cov.some((c) => c.is_branch_office) ? 20 : 0));
  const mine = sofs.filter(
    (s) => s.agency_id === agency.agency_id && (s.total_turnaround_minutes ?? 0) > 0 && (!unlocode || s.unlocode === unlocode)
  );
  let operational_reliability_score: number | null = null;
  if (mine.length > 0) {
    const tot = Math.max(1, mine.reduce((p, s) => p + (s.total_turnaround_minutes ?? 0), 0));
    const ded = Math.max(0, mine.reduce((p, s) => p + s.deductible_delay_minutes, 0));
    operational_reliability_score = Math.round(Math.min(1, Math.max(0, 1 - ded / tot)) * 10000) / 100;
  }
  const axes: Array<[number | null, number]> = [
    [accreditation_score, 0.3],
    [service_breadth_score, 0.25],
    [port_network_score, 0.2],
    [operational_reliability_score, 0.25],
  ];
  let w = 0;
  let v = 0;
  for (const [x, wt] of axes) if (x != null) {
    w += wt;
    v += x * wt;
  }
  const composite_score = w > 0 ? Math.min(100, Math.max(0, Math.round((v / w) * 100) / 100)) : null;
  const provenance = [agency.sha256_provenance, ...mine.map((s) => s.sha256_seal)];
  const idHex = await sha256Hex(`scorecard|${agency.agency_id}|${unlocode ?? ''}`);
  const h = idHex.slice(0, 32).split('');
  h[12] = '5';
  h[16] = ['8', '9', 'a', 'b'][parseInt(h[16], 16) % 4];
  const hs = h.join('');
  return {
    scorecard_id: `${hs.slice(0, 8)}-${hs.slice(8, 12)}-${hs.slice(12, 16)}-${hs.slice(16, 20)}-${hs.slice(20, 32)}`,
    agency_id: agency.agency_id,
    unlocode: unlocode ?? null,
    accreditation_score,
    service_breadth_score: service_breadth_score == null ? null : Math.round(service_breadth_score * 100) / 100,
    port_network_score: port_network_score == null ? null : Math.round(port_network_score * 100) / 100,
    operational_reliability_score,
    composite_score,
    methodology_version: 'caelus-scorecard-v1 (browser, daemon weights)',
    calculated_at_utc: nowIso,
    source_provenance: provenance,
  };
}
