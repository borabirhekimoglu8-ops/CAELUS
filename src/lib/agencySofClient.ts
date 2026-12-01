/**
 * CAELUS OS — Fail-Closed Adapter & Deterministic SOF Helpers over CARBON's Typed Client
 *
 * Delegates ALL network calls exclusively to CARBON's typed `src/data/globalAgencySofClient.ts`
 * (`queryGlobalAgencies`, `fetchAgencyScorecard`, `createBimcoSof`, `listBimcoSof`, `exportBimcoSof`).
 * Zero raw `fetch()` calls and zero synthetic fallback rows.
 */

import { ZodError } from 'zod';
export type {
  AgencyAccreditationCode,
  AgencyScorecard,
  AgencyServiceCode,
  MaritimeAgency,
  SofEventCode,
} from '../types/agencySof';
import {
  queryGlobalAgencies,
  fetchAgencyScorecard as fetchCarbonAgencyScorecard,
  createBimcoSof,
  listBimcoSof,
  exportBimcoSof,
  type BimcoSofRecord,
  type CreateBimcoSofPayload,
  type GlobalAgencyRecord,
  type GlobalAgencyScorecard,
  type QueryGlobalAgenciesParams,
} from '../data/globalAgencySofClient';

export {
  queryGlobalAgencies,
  createBimcoSof,
  listBimcoSof,
  exportBimcoSof,
  type BimcoSofRecord,
  type CreateBimcoSofPayload,
  type GlobalAgencyRecord,
  type GlobalAgencyScorecard,
  type QueryGlobalAgenciesParams,
};

export type CarbonQueryStatus = 'OK' | 'EMPTY' | 'OFFLINE' | 'VALIDATION_ERROR';

export interface AgencyDirectoryFilters {
  unlocode?: string;
  country?: string;
  accreditation?: string;
  service?: string;
  query?: string;
  cursor?: string;
  limit?: number;
}

export interface AgencyDirectoryResponse {
  status: CarbonQueryStatus;
  agencies: GlobalAgencyRecord[];
  nextCursor: string | null;
  count: number;
  etag: string | null;
  notModified: boolean;
  errorCode: string | null;
}

export interface AgencyScorecardResponse {
  status: CarbonQueryStatus;
  scorecard: GlobalAgencyScorecard | null;
  errorCode: string | null;
}

export interface SofListResponse {
  status: CarbonQueryStatus;
  records: BimcoSofRecord[];
  count: number;
  errorCode: string | null;
}

/**
 * Classifies an error thrown by CARBON's typed `globalAgencySofClient` into
 * fail-closed UI status + translated status code (`HTTP_404`, `SCHEMA_MISMATCH`, `DAEMON_UNREACHABLE`).
 */
export function classifyCarbonClientError(err: unknown): {
  status: 'OFFLINE' | 'VALIDATION_ERROR';
  errorCode: string;
} {
  if (err instanceof ZodError) {
    return { status: 'VALIDATION_ERROR', errorCode: 'SCHEMA_MISMATCH' };
  }
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const httpMatch = msg.match(/\((\d{3})\)/);
  if (httpMatch) {
    return { status: 'OFFLINE', errorCode: `HTTP_${httpMatch[1]}` };
  }
  return { status: 'OFFLINE', errorCode: 'DAEMON_UNREACHABLE' };
}

export async function fetchGlobalAgencies(
  filters: AgencyDirectoryFilters = {},
  ifNoneMatch?: string
): Promise<AgencyDirectoryResponse> {
  try {
    const res = await queryGlobalAgencies(
      {
        unlocode: filters.unlocode?.trim().toUpperCase() || undefined,
        country: filters.country?.trim().toUpperCase() || undefined,
        accreditation: filters.accreditation || undefined,
        service: filters.service || undefined,
        q: filters.query?.trim() || undefined,
        cursor: filters.cursor || undefined,
        limit: filters.limit,
      },
      ifNoneMatch ? { ifNoneMatch } : {}
    );
    if (res.status === 304 || !res.data) {
      return {
        status: 'OK',
        agencies: [],
        nextCursor: null,
        count: 0,
        etag: res.etag,
        notModified: true,
        errorCode: null,
      };
    }
    return {
      status: res.data.items.length > 0 ? 'OK' : 'EMPTY',
      agencies: res.data.items,
      nextCursor: res.data.next_cursor,
      count: res.data.count,
      etag: res.etag,
      notModified: false,
      errorCode: null,
    };
  } catch (err) {
    const classified = classifyCarbonClientError(err);
    return {
      status: classified.status,
      agencies: [],
      nextCursor: null,
      count: 0,
      etag: null,
      notModified: false,
      errorCode: classified.errorCode,
    };
  }
}

export async function fetchAgencyScorecard(
  agencyId: string,
  unlocode?: string | null
): Promise<AgencyScorecardResponse> {
  try {
    const scorecard = await fetchCarbonAgencyScorecard(
      agencyId,
      unlocode && unlocode.trim().length === 5 ? unlocode.trim().toUpperCase() : undefined
    );
    return { status: 'OK', scorecard, errorCode: null };
  } catch (err) {
    const classified = classifyCarbonClientError(err);
    return {
      status: classified.status,
      scorecard: null,
      errorCode: classified.errorCode,
    };
  }
}

export async function fetchPortCallSofs(
  filters: { unlocode?: string; vesselImo?: string } = {}
): Promise<SofListResponse> {
  try {
    const res = await listBimcoSof({
      unlocode: filters.unlocode?.trim().toUpperCase() || undefined,
      vessel_imo: filters.vesselImo?.replace(/\D/g, '') || undefined,
    });
    return {
      status: res.items.length > 0 ? 'OK' : 'EMPTY',
      records: res.items,
      count: res.count,
      errorCode: null,
    };
  } catch (err) {
    const classified = classifyCarbonClientError(err);
    return {
      status: classified.status,
      records: [],
      count: 0,
      errorCode: classified.errorCode,
    };
  }
}

/**
 * Deterministic BIMCO Statement of Facts turnaround & laytime summary calculator.
 * Preserves `null` where start/end timestamps are unverified (never fabricates zero durations).
 */
export function computeDeterministicSofSummary(sof: BimcoSofRecord): {
  totalTurnaroundMinutes: number | null;
  deductibleDelayMinutes: number;
  netLaytimeMinutes: number | null;
  eventCount: number;
} {
  let totalTurnaround = sof.total_turnaround_minutes;
  if (totalTurnaround === null && sof.all_fast_utc && sof.atd_utc) {
    const diffMs = Date.parse(sof.atd_utc) - Date.parse(sof.all_fast_utc);
    if (Number.isFinite(diffMs) && diffMs >= 0) {
      totalTurnaround = Math.round(diffMs / 60_000);
    }
  }

  const eventDeductible = sof.events
    .filter((e) => e.is_deductible && typeof e.duration_minutes === 'number')
    .reduce((acc, e) => acc + (e.duration_minutes ?? 0), 0);
  const deductibleDelayMinutes = Math.max(sof.deductible_delay_minutes, eventDeductible);

  const netLaytimeMinutes =
    sof.net_laytime_minutes !== null
      ? sof.net_laytime_minutes
      : totalTurnaround !== null
        ? Math.max(0, totalTurnaround - deductibleDelayMinutes)
        : null;

  return {
    totalTurnaroundMinutes: totalTurnaround,
    deductibleDelayMinutes,
    netLaytimeMinutes,
    eventCount: sof.events.length,
  };
}

/**
 * RFC 4180 compliant CSV cell escaper & fallback BIMCO SOF exporter (CRLF line endings).
 */
export function escapeRfc4180Cell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function serializeSofToRfc4180Csv(
  sof: BimcoSofRecord,
  resolveEventLabel: (code: string) => string
): string {
  const header = [
    'sof_id',
    'vessel_imo',
    'unlocode',
    'voyage_number',
    'berth_or_terminal',
    'event_id',
    'event_code',
    'event_label',
    'timestamp_utc',
    'duration_minutes',
    'is_deductible',
    'recorded_by',
    'sha256_seal',
  ];
  const rows: string[] = [header.map(escapeRfc4180Cell).join(',')];

  for (const ev of sof.events) {
    rows.push(
      [
        sof.sof_id,
        sof.vessel_imo,
        sof.unlocode,
        sof.voyage_number ?? '',
        sof.berth_or_terminal ?? '',
        ev.event_id,
        ev.event_code,
        resolveEventLabel(ev.event_code),
        ev.timestamp_utc,
        ev.duration_minutes ?? '',
        ev.is_deductible ? 'true' : 'false',
        ev.recorded_by ?? '',
        sof.sha256_seal,
      ]
        .map(escapeRfc4180Cell)
        .join(',')
    );
  }

  return `${rows.join('\r\n')}\r\n`;
}
