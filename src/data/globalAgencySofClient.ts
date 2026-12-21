/**
 * CAELUS OS — Global Maritime Agencies, Transparent Scorecards & BIMCO SOF Client
 * (`schemas/openapi-v1-agencies-sof.yaml`)
 *
 * Strictly communicates ONLY with local loopback daemon (`http://127.0.0.1:8787`).
 * Zero regional hardcoding, zero synthetic fallbacks, `null` preserved on all unverified axes.
 */

import { CAELUS_DAEMON_ORIGIN, resolveDaemonAuthHeaders } from '../core/daemonBridgeClient';
import { carbonDaemonStore } from '../modules/carbonDaemonStore';
import {
  AgencyListResponseSchema,
  AgencyRecordSchema,
  assertContract,
  BatchIngestReportSchema,
  CarbonInvariantsReportSchema,
  DaemonAgencyScorecardSchema as AgencyScorecardSchema,
  PortCoverageItemSchema as PortCoverageSchema,
  SofEventSchema,
  SofListResponseSchema,
  SofRecordSchema,
  type BatchIngestReport,
  type BimcoSofEvent,
  type BimcoSofRecord,
  type CarbonInvariantsReport,
  type GlobalAgencyListResponse,
  type GlobalAgencyRecord,
  type GlobalAgencyScorecard,
} from '../contracts/agencies';

export {
  AgencyListResponseSchema,
  AgencyRecordSchema,
  AgencyScorecardSchema,
  BatchIngestReportSchema,
  CarbonInvariantsReportSchema,
  PortCoverageSchema,
  SofEventSchema,
  SofListResponseSchema,
  SofRecordSchema,
};
export type {
  BatchIngestReport,
  BimcoSofEvent,
  BimcoSofRecord,
  CarbonInvariantsReport,
  GlobalAgencyListResponse,
  GlobalAgencyRecord,
  GlobalAgencyScorecard,
};

export type AgencyServiceCode =
  | 'PORT_AGENCY'
  | 'HUSBANDRY'
  | 'CREW_CHANGE'
  | 'CUSTOMS_CLEARANCE'
  | 'BUNKER_COORDINATION'
  | 'PROVISIONS_SPARES'
  | 'SCHENGEN_VISA_MANIFEST'
  | 'RORO_STEVEDORING'
  | 'SURVEY_CLASS_LIAISON'
  | 'EMERGENCY_MEDICAL';

export interface QueryGlobalAgenciesParams {
  unlocode?: string;
  country?: string;
  service?: string;
  accreditation?: string;
  q?: string;
  cursor?: string;
  limit?: number;
}

export interface AgencyIngestPayload {
  agency_id?: string;
  legal_name: string;
  iso_country_code: string;
  headquarters_unlocode?: string | null;
  imo_company_number?: string | null;
  website_url?: string | null;
  ops_email?: string | null;
  ops_phone_24_7?: string | null;
  accreditations?: string[];
  source_url: string;
  verified_at_utc?: string;
  port_coverage?: Array<{
    unlocode: string;
    services?: string[];
    is_branch_office?: boolean;
    local_ops_email?: string | null;
    local_ops_phone_24_7?: string | null;
  }>;
}

export interface CreateBimcoSofPayload {
  sof_id?: string;
  vessel_imo: string;
  unlocode: string;
  agency_id?: string | null;
  voyage_number?: string | null;
  berth_or_terminal?: string | null;
  nor_tendered_utc?: string | null;
  all_fast_utc?: string | null;
  atd_utc?: string | null;
  deductible_delay_minutes?: number;
  events?: Array<{
    event_id?: string;
    event_code: string;
    timestamp_utc: string;
    duration_minutes?: number | null;
    is_deductible?: boolean;
    remarks_i18n_key?: string | null;
    recorded_by?: string | null;
  }>;
}

/**
 * True when no CARBON daemon is reachable from this page (e.g. the public web app): SOF records and
 * scorecards are then kept and computed in this browser (see browserAgencySofStore.ts).
 */
export function isBrowserVaultMode(): boolean {
  const isRealBrowser =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    !/jsdom/i.test(navigator.userAgent || '') &&
    /^https?:$/i.test(window.location?.protocol || '');
  return isRealBrowser && !carbonDaemonStore.getState().connected;
}

export interface SeaportHit {
  unlocode: string;
  name: string;
  country: string;
  functionCode?: string;
}

/** Port name / code search over the UN/LOCODE index, seaports only (function code position 1). */
export async function searchSeaports(q: string, limit = 8): Promise<SeaportHit[]> {
  const resp = await fetch(`/api/ports?q=${encodeURIComponent(q)}&limit=40`, { headers: { Accept: 'application/json' } });
  if (!resp.ok) return [];
  const j = (await parseJsonFromDaemon<{ ports?: SeaportHit[] }>(resp, 'GET /api/ports').catch(() => null)) ?? {};
  return (j.ports ?? []).filter((p) => !p.functionCode || p.functionCode.startsWith('1')).slice(0, limit);
}

/** Agency records last listed on this page, so a browser-side scorecard can use them. */
const seenAgencies = new Map<string, GlobalAgencyRecord>();

function resolveDaemonBaseUrl(baseOrigin?: string): string {
  if (baseOrigin !== undefined) {
    return baseOrigin.replace(/\/+$/, '');
  }
  const isRealBrowser =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    !/jsdom/i.test(navigator.userAgent || '') &&
    /^https?:$/i.test(window.location?.protocol || '');
  if (isRealBrowser) {
    if (!carbonDaemonStore.getState().connected) {
      return '';
    }
    const host = (window.location?.hostname || '').toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') {
      return '';
    }
  }
  return CAELUS_DAEMON_ORIGIN.replace(/\/+$/, '');
}

async function parseJsonFromDaemon<T>(resp: Response, label: string): Promise<T> {
  const ct = (resp.headers?.get?.('content-type') || '').toLowerCase();
  if (ct.includes('text/html') || (ct && !ct.includes('json'))) {
    throw new Error(`${label} failed (DAEMON_OFFLINE_STATIC_MODE)`);
  }
  return (await resp.json()) as T;
}

/**
 * `GET /api/v1/agencies` — Supports cursor pagination, UN/LOCODE, ISO country, service,
 * accreditation, FTS5 `q`, and conditional `If-None-Match` (`304 Not Modified`).
 */
export async function queryGlobalAgencies(
  params: QueryGlobalAgenciesParams = {},
  options: { ifNoneMatch?: string; daemonOrigin?: string; authToken?: string } = {}
): Promise<{
  status: 200 | 304;
  etag: string | null;
  data: GlobalAgencyListResponse | null;
}> {
  const base = resolveDaemonBaseUrl(options.daemonOrigin);
  const qs = new URLSearchParams();
  if (params.unlocode) qs.set('unlocode', params.unlocode);
  if (params.country) qs.set('country', params.country);
  if (params.service) qs.set('service', params.service);
  if (params.accreditation) qs.set('accreditation', params.accreditation);
  if (params.q) qs.set('q', params.q);
  if (params.cursor) qs.set('cursor', params.cursor);
  if (params.limit !== undefined) qs.set('limit', String(params.limit));

  const querySuffix = qs.toString() ? `?${qs.toString()}` : '';
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...resolveDaemonAuthHeaders(options.authToken),
  };
  if (options.ifNoneMatch) {
    headers['If-None-Match'] = options.ifNoneMatch;
  }

  const resp = await fetch(`${base}/api/v1/agencies${querySuffix}`, { headers });
  const etag = resp.headers.get('etag');
  if (resp.status === 304) {
    return { status: 304, etag, data: null };
  }
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`GET /api/v1/agencies failed (${resp.status}): ${errText}`);
  }
  const parsed = assertContract(
    AgencyListResponseSchema,
    await parseJsonFromDaemon(resp, 'GET /api/v1/agencies'),
    'GET /api/v1/agencies'
  );
  for (const a of parsed.items) seenAgencies.set(a.agency_id, a);
  return { status: 200, etag, data: parsed };
}

/**
 * `GET /api/v1/agencies/{agency_id}/scorecard` — Retrieves global or port-scoped scorecard.
 */
export async function fetchAgencyScorecard(
  agencyId: string,
  unlocode?: string,
  options: { daemonOrigin?: string; authToken?: string } = {}
): Promise<GlobalAgencyScorecard> {
  const known = seenAgencies.get(agencyId);
  if (options.daemonOrigin === undefined && known && isBrowserVaultMode()) {
    const { computeAgencyScorecard, loadBrowserSofs } = await import('./browserAgencySofStore');
    return computeAgencyScorecard(known, unlocode, loadBrowserSofs(), new Date().toISOString());
  }
  const base = resolveDaemonBaseUrl(options.daemonOrigin);
  const qs = unlocode ? `?unlocode=${encodeURIComponent(unlocode)}` : '';
  const resp = await fetch(
    `${base}/api/v1/agencies/${encodeURIComponent(agencyId)}/scorecard${qs}`,
    {
      headers: {
        Accept: 'application/json',
        ...resolveDaemonAuthHeaders(options.authToken),
      },
    }
  );
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`GET scorecard failed (${resp.status}): ${errText}`);
  }
  return assertContract(
    AgencyScorecardSchema,
    await parseJsonFromDaemon(resp, 'GET scorecard'),
    'GET /api/v1/agencies/:id/scorecard'
  );
}

/**
 * `POST /api/v1/agencies/ingest` — Idempotent RFC 8785 JCS-sealed batch agency ingestion.
 */
export async function ingestGlobalAgenciesBatch(
  records: readonly unknown[],
  options: { daemonOrigin?: string; authToken?: string } = {}
): Promise<BatchIngestReport> {
  const base = resolveDaemonBaseUrl(options.daemonOrigin);
  const resp = await fetch(`${base}/api/v1/agencies/ingest`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...resolveDaemonAuthHeaders(options.authToken),
    },
    body: JSON.stringify({ records }),
  });
  if (!resp.ok && resp.status !== 422) {
    const errText = await resp.text();
    throw new Error(`POST /api/v1/agencies/ingest failed (${resp.status}): ${errText}`);
  }
  return assertContract(
    BatchIngestReportSchema,
    await parseJsonFromDaemon(resp, 'POST /api/v1/agencies/ingest'),
    'POST /api/v1/agencies/ingest'
  );
}

/**
 * `POST /api/v1/agencies/harvest` — Triggers daemon-side HTTP/2 + ETag + backoff harvester.
 */
export async function triggerDaemonAgencyHarvest(
  feedUrl: string,
  maxRetries = 3,
  options: { daemonOrigin?: string; authToken?: string } = {}
): Promise<Record<string, unknown>> {
  const base = resolveDaemonBaseUrl(options.daemonOrigin);
  const resp = await fetch(`${base}/api/v1/agencies/harvest`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...resolveDaemonAuthHeaders(options.authToken),
    },
    body: JSON.stringify({ feed_url: feedUrl, max_retries: maxRetries }),
  });
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`POST /api/v1/agencies/harvest failed (${resp.status}): ${errText}`);
  }
  return await parseJsonFromDaemon<Record<string, unknown>>(resp, 'POST /api/v1/agencies/harvest');
}

/**
 * `POST /api/v1/sof` — Creates and seals a BIMCO Statement of Facts with deterministic laytime.
 */
export async function createBimcoSof(
  payload: CreateBimcoSofPayload,
  options: { daemonOrigin?: string; authToken?: string } = {}
): Promise<BimcoSofRecord> {
  if (options.daemonOrigin === undefined && isBrowserVaultMode()) {
    const { createBrowserSof } = await import('./browserAgencySofStore');
    return createBrowserSof(payload);
  }
  const base = resolveDaemonBaseUrl(options.daemonOrigin);
  const resp = await fetch(`${base}/api/v1/sof`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...resolveDaemonAuthHeaders(options.authToken),
    },
    body: JSON.stringify(payload),
  });
  if (resp.status !== 201) {
    const errText = await resp.text();
    throw new Error(`POST /api/v1/sof failed (${resp.status}): ${errText}`);
  }
  return assertContract(
    SofRecordSchema,
    await parseJsonFromDaemon(resp, 'POST /api/v1/sof'),
    'POST /api/v1/sof'
  );
}

/**
 * `GET /api/v1/sof` — Lists sealed BIMCO SOF records by `vessel_imo` and/or `unlocode`.
 */
export async function listBimcoSof(
  filter: { vessel_imo?: string; unlocode?: string } = {},
  options: { daemonOrigin?: string; authToken?: string } = {}
): Promise<{ items: BimcoSofRecord[]; count: number }> {
  if (options.daemonOrigin === undefined && isBrowserVaultMode()) {
    const { listBrowserSofs } = await import('./browserAgencySofStore');
    const items = listBrowserSofs(filter);
    return { items, count: items.length };
  }
  const base = resolveDaemonBaseUrl(options.daemonOrigin);
  const qs = new URLSearchParams();
  if (filter.vessel_imo) qs.set('vessel_imo', filter.vessel_imo);
  if (filter.unlocode) qs.set('unlocode', filter.unlocode);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const resp = await fetch(`${base}/api/v1/sof${suffix}`, {
    headers: {
      Accept: 'application/json',
      ...resolveDaemonAuthHeaders(options.authToken),
    },
  });
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`GET /api/v1/sof failed (${resp.status}): ${errText}`);
  }
  return assertContract(
    SofListResponseSchema,
    await parseJsonFromDaemon(resp, 'GET /api/v1/sof'),
    'GET /api/v1/sof'
  );
}

/**
 * `GET /api/v1/sof/{sof_id}/export?format=csv|json` — Exports SOF in RFC 4180 CSV or RFC 8785 JCS JSON.
 */
export async function exportBimcoSof(
  sofId: string,
  format: 'csv' | 'json',
  options: { daemonOrigin?: string; authToken?: string } = {}
): Promise<{ contentType: string; body: string }> {
  if (options.daemonOrigin === undefined && isBrowserVaultMode()) {
    const { exportBrowserSof } = await import('./browserAgencySofStore');
    return exportBrowserSof(sofId, format);
  }
  const base = resolveDaemonBaseUrl(options.daemonOrigin);
  const resp = await fetch(
    `${base}/api/v1/sof/${encodeURIComponent(sofId)}/export?format=${format}`,
    { headers: resolveDaemonAuthHeaders(options.authToken) }
  );
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`GET /api/v1/sof/${sofId}/export failed (${resp.status}): ${errText}`);
  }
  return {
    contentType: resp.headers.get('content-type') || '',
    body: await resp.text(),
  };
}

/**
 * `GET /api/v1/invariants` — Verifies SQLite `integrity_check`, `foreign_key_check`, provenance & scorecards.
 */
export async function verifyDaemonCarbonInvariants(
  options: { daemonOrigin?: string; authToken?: string } = {}
): Promise<CarbonInvariantsReport> {
  const base = resolveDaemonBaseUrl(options.daemonOrigin);
  const resp = await fetch(`${base}/api/v1/invariants`, {
    headers: resolveDaemonAuthHeaders(options.authToken),
  });
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`GET /api/v1/invariants failed (${resp.status}): ${errText}`);
  }
  return assertContract(
    CarbonInvariantsReportSchema,
    await parseJsonFromDaemon(resp, 'GET /api/v1/invariants'),
    'GET /api/v1/invariants'
  );
}

/** Found on the map (OpenStreetMap) near the port. */
export function isMappedSource(sources: readonly string[] | undefined | null): boolean {
  return Boolean(sources?.some((s) => s.startsWith('OPENSTREETMAP')));
}

/** Found in an official national company register under a port-services activity code. */
export function isOfficialRegisterSource(sources: readonly string[] | undefined | null): boolean {
  return Boolean(sources?.some((s) => s.startsWith('FR_SIRENE') || s.startsWith('UK_COMPANIES_HOUSE')));
}
