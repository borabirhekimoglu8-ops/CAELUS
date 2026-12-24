/**
 * CAELUS Task 09 — Core Evidence Chain, Verification Rules, AIS Dwell Detection,
 * Line-Up Extractor, Trust Mechanisms (DNS/Meta Claim + Port-Call Rating Gate),
 * Local-Language Search, and Derived Views Engine.
 *
 * Core Verification Invariant:
 *  - Verified = >= 2 independent evidence kinds, at least one of `'activity'` or `'document'`,
 *    and newest evidence observed within 180 days.
 *  - Older than 180 days -> `status: 'stale'`, `faded: true`, `"last evidence N days ago"`.
 *  - Map-only (`'map'`) is NEVER verified.
 */

export type EntityKind =
  | 'agent'
  | 'authority'
  | 'operator'
  | 'tug'
  | 'pilot'
  | 'terminal'
  | 'chandler';

export type EvidenceKind =
  | 'registry'
  | 'map'
  | 'activity'
  | 'document'
  | 'association'
  | 'claimed'
  | 'radio_licence';

export interface LocalizedTextRecord {
  originalText: string;
  language: string;
  englishTranslation: string;
}

export interface EvidenceItem {
  id: string;
  entity_id: string;
  kind: EvidenceKind;
  source_url: string;
  observed_utc: string;
  detail: Record<string, unknown> & {
    localized?: LocalizedTextRecord;
  };
}

export interface ClaimedContactEdits {
  website?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  updated_at?: string;
  source_label: 'provided by the company';
}

export interface PortEntityRecord {
  id: string;
  kind: EntityKind;
  name: string;
  country: string;
  unlocode: string | null;
  website: string | null;
  lei: string | null;
  registry_ids: Record<string, string>;
  claimed_by_company_id: string | null;
  claimed_edits?: ClaimedContactEdits | null;
  evidence: EvidenceItem[];
}

export interface EvidenceVerdict {
  verified: boolean;
  status: 'verified' | 'stale' | 'unverified';
  faded: boolean;
  distinctKinds: EvidenceKind[];
  hasActivityOrDocument: boolean;
  newestObservedUtc: string | null;
  daysSinceNewest: number | null;
  decayLabel: string | null;
  reason: string;
}

export interface EvaluatedPortEntity extends PortEntityRecord {
  verdict: EvidenceVerdict;
}

export const EVIDENCE_FRESHNESS_MAX_DAYS = 180;
export const COMPANY_PROVIDED_LABEL = 'provided by the company' as const;

export function normalizeEntityKey(name: string): string {
  return (name || '')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(ltd|llc|inc|corp|gmbh|bv|nv|oy|oyj|ab|as|sa|spa|srl|ltda|pte|co|limited|anonim|sirketi|ticaret|ve|tic|san|sti)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Evaluates an entity's evidence chain strictly against the core rule:
 *  - Verified = >= 2 independent evidence kinds, one of `'activity'` or `'document'`, newest <= 180 days.
 *  - Older than 180 days -> faded `"last evidence N days ago"`, never verified.
 *  - Map-only -> never verified.
 */
export function evaluateEntityEvidence(
  evidence: readonly EvidenceItem[],
  nowMs: number = Date.now()
): EvidenceVerdict {
  const validItems = evidence
    .map((ev) => ({ ev, ts: Date.parse(ev.observed_utc) }))
    .filter((x) => Number.isFinite(x.ts));

  if (validItems.length === 0) {
    return {
      verified: false,
      status: 'unverified',
      faded: false,
      distinctKinds: [],
      hasActivityOrDocument: false,
      newestObservedUtc: null,
      daysSinceNewest: null,
      decayLabel: null,
      reason: 'no_valid_evidence',
    };
  }

  validItems.sort((a, b) => b.ts - a.ts);
  const newestTs = validItems[0].ts;
  const newestObservedUtc = new Date(newestTs).toISOString();
  const daysSinceNewest = Math.max(0, Math.floor((nowMs - newestTs) / 86_400_000));

  const distinctKinds = Array.from(new Set(validItems.map((x) => x.ev.kind)));
  const hasActivityOrDocument = distinctKinds.includes('activity') || distinctKinds.includes('document');
  const stale = daysSinceNewest > EVIDENCE_FRESHNESS_MAX_DAYS;

  if (stale) {
    return {
      verified: false,
      status: 'stale',
      faded: true,
      distinctKinds,
      hasActivityOrDocument,
      newestObservedUtc,
      daysSinceNewest,
      decayLabel: `last evidence ${daysSinceNewest} days ago`,
      reason: 'evidence_older_than_180_days',
    };
  }

  if (distinctKinds.length === 1 && distinctKinds[0] === 'map') {
    return {
      verified: false,
      status: 'unverified',
      faded: false,
      distinctKinds,
      hasActivityOrDocument: false,
      newestObservedUtc,
      daysSinceNewest,
      decayLabel: null,
      reason: 'map_only_never_verified',
    };
  }

  const verified = distinctKinds.length >= 2 && hasActivityOrDocument;
  return {
    verified,
    status: verified ? 'verified' : 'unverified',
    faded: false,
    distinctKinds,
    hasActivityOrDocument,
    newestObservedUtc,
    daysSinceNewest,
    decayLabel: null,
    reason: verified
      ? 'verified_multi_source_active'
      : distinctKinds.length < 2
        ? 'needs_second_independent_kind'
        : 'needs_activity_or_document_evidence',
  };
}

// ---------------------------------------------------------------------------
// 1. AIS Service Vessel Dwell Detector (Types 50/51/52/53/55, >= 5 days in 30)
// ---------------------------------------------------------------------------

export const AIS_PORT_SERVICE_TYPES: Readonly<Record<number, { entityKind: EntityKind; roleLabel: string }>> = {
  50: { entityKind: 'pilot', roleLabel: 'pilot' },
  51: { entityKind: 'authority', roleLabel: 'SAR' },
  52: { entityKind: 'tug', roleLabel: 'tug' },
  53: { entityKind: 'terminal', roleLabel: 'port tender' },
  55: { entityKind: 'authority', roleLabel: 'coast guard / law enforcement' },
};

export interface AisDwellObservation {
  mmsi: string;
  imo?: string | null;
  vesselName: string;
  shipType: number;
  lat: number;
  lon: number;
  observedUtc: string;
  operatorName?: string | null;
  operatorSourceUrl?: string | null;
  sourceUrl: string;
}

export interface DwellDetectionResult {
  mmsi: string;
  vesselName: string;
  shipType: number;
  entityKind: EntityKind;
  entityName: string;
  operatorKnown: boolean;
  distinctDays: number;
  newestObservedUtc: string;
  evidence: EvidenceItem;
}

function haversineKmPure(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(bLat - aLat);
  const dLon = rad(bLon - aLon);
  const x =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(x));
}

export function detectPortServiceDwell(
  observations: readonly AisDwellObservation[],
  port: { unlocode: string; lat: number; lon: number; radiusKm?: number },
  options: { nowMs?: number; minDistinctDays?: number; windowDays?: number } = {}
): DwellDetectionResult[] {
  const nowMs = options.nowMs ?? Date.now();
  const minDistinctDays = options.minDistinctDays ?? 5;
  const windowDays = options.windowDays ?? 30;
  const radiusKm = port.radiusKm ?? 15;
  const cutoffMs = nowMs - windowDays * 86_400_000;

  const grouped = new Map<
    string,
    {
      mmsi: string;
      imo: string | null;
      vesselName: string;
      shipType: number;
      operatorName: string | null;
      operatorSourceUrl: string | null;
      sourceUrl: string;
      days: Set<string>;
      newestTs: number;
    }
  >();

  for (const obs of observations) {
    if (!AIS_PORT_SERVICE_TYPES[obs.shipType]) continue;
    const ts = Date.parse(obs.observedUtc);
    if (!Number.isFinite(ts) || ts < cutoffMs || ts > nowMs + 86_400_000) continue;
    if (haversineKmPure(port.lat, port.lon, obs.lat, obs.lon) > radiusKm) continue;

    const day = new Date(ts).toISOString().slice(0, 10);
    const existing = grouped.get(obs.mmsi);
    if (!existing) {
      grouped.set(obs.mmsi, {
        mmsi: obs.mmsi,
        imo: obs.imo ?? null,
        vesselName: (obs.vesselName || `MMSI ${obs.mmsi}`).trim(),
        shipType: obs.shipType,
        operatorName: obs.operatorName?.trim() || null,
        operatorSourceUrl: obs.operatorSourceUrl ?? null,
        sourceUrl: obs.sourceUrl,
        days: new Set([day]),
        newestTs: ts,
      });
    } else {
      existing.days.add(day);
      if (ts > existing.newestTs) existing.newestTs = ts;
      if (!existing.operatorName && obs.operatorName?.trim()) {
        existing.operatorName = obs.operatorName.trim();
        existing.operatorSourceUrl = obs.operatorSourceUrl ?? existing.operatorSourceUrl;
      }
    }
  }

  const results: DwellDetectionResult[] = [];
  for (const g of grouped.values()) {
    if (g.days.size < minDistinctDays) continue;
    const typeInfo = AIS_PORT_SERVICE_TYPES[g.shipType];
    const operatorKnown = Boolean(g.operatorName);
    const entityName = g.operatorName
      ? g.operatorName
      : `${typeInfo.roleLabel} operator unknown, vessel name ${g.vesselName}`;
    const entityId = `ais-dwell:${port.unlocode}:${typeInfo.entityKind}:${normalizeEntityKey(entityName) || g.mmsi}`;
    const newestObservedUtc = new Date(g.newestTs).toISOString();

    results.push({
      mmsi: g.mmsi,
      vesselName: g.vesselName,
      shipType: g.shipType,
      entityKind: typeInfo.entityKind,
      entityName,
      operatorKnown,
      distinctDays: g.days.size,
      newestObservedUtc,
      evidence: {
        id: `ev:ais-dwell:${port.unlocode}:${g.mmsi}:${newestObservedUtc.slice(0, 10)}`,
        entity_id: entityId,
        kind: 'activity',
        source_url: g.sourceUrl,
        observed_utc: newestObservedUtc,
        detail: {
          method: 'ais_service_dwell',
          unlocode: port.unlocode,
          mmsi: g.mmsi,
          imo: g.imo,
          vessel_name: g.vesselName,
          ais_ship_type: g.shipType,
          role: typeInfo.roleLabel,
          distinct_days_in_30d: g.days.size,
          operator_known: operatorKnown,
          operator_source_url: g.operatorSourceUrl,
        },
      },
    });
  }

  return results.sort((a, b) => b.distinctDays - a.distinctDays || a.entityName.localeCompare(b.entityName));
}

// ---------------------------------------------------------------------------
// 2. Configurable Port Line-Up Extractor + Proposal Generator
// ---------------------------------------------------------------------------

export interface LineupExtractorConfig {
  unlocode: string;
  portName: string;
  country: string;
  sourceName: string;
  sourceUrl: string;
  termsNote: string;
  licence: string;
  /** Where the licence text is, when the licence asks for a link to it. */
  licenceUrl?: string;
  /** The page about the source, for people; `sourceUrl` is what the program reads. */
  pageUrl?: string;
  format: 'json' | 'html_table' | 'csv';
  approved: boolean;
  /** JSON array path (e.g. "portCalls") when format === 'json'. */
  jsonArrayPath?: string;
  /** Field selectors (JSON dot/array paths, CSV column names, or HTML table column header aliases / zero-based indexes). */
  fields: {
    vesselName: string | number;
    imo?: string | number;
    mmsi?: string | number;
    agentName: string | number;
    operatorName?: string | number;
    etaUtc?: string | number;
    terminal?: string | number;
    prevPort?: string | number;
    nextPort?: string | number;
  };
  minCellsPerRow?: number;
}

export interface ExtractedLineupCall {
  unlocode: string;
  vesselName: string;
  imo: string | null;
  mmsi: string | null;
  agentName: string | null;
  operatorName: string | null;
  etaUtc: string | null;
  terminal: string | null;
  prevPort: string | null;
  nextPort: string | null;
  sourceUrl: string;
  observedUtc: string;
}

function getJsonPathValue(obj: unknown, pathSpec: string | number | undefined): string | null {
  if (pathSpec == null || typeof pathSpec === 'number') return null;
  const parts = pathSpec.split('.');
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur == null) return null;
    if (Array.isArray(cur)) {
      const idx = /^\d+$/.test(part) ? Number(part) : 0;
      cur = cur[idx];
      if (/^\d+$/.test(part)) continue;
    }
    if (typeof cur === 'object' && cur !== null) {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return null;
    }
  }
  if (Array.isArray(cur)) {
    const first = cur.find((x) => x != null && String(x).trim() !== '');
    return first != null ? String(first).trim() : null;
  }
  if (cur == null) return null;
  const s = String(cur).trim();
  return s.length > 0 ? s : null;
}

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeMaybeImo(raw: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 8 && digits.startsWith('0')) return digits.slice(1);
  return /^\d{7}$/.test(digits) ? digits : null;
}

function normalizeMaybeIsoDate(raw: string | null): string | null {
  if (!raw) return null;
  const s = raw.trim();
  // Brazilian/European dd/mm/yyyy[ HH:MM[:SS]]
  const dmy = /^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
  if (dmy) {
    const iso = `${dmy[3]}-${dmy[2]}-${dmy[1]}T${dmy[4] ?? '00'}:${dmy[5] ?? '00'}:${dmy[6] ?? '00'}Z`;
    const parsed = Date.parse(iso);
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
  }
  // A UTC column without a zone would otherwise be read in the zone of the machine.
  const bare = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}(?::\d{2})?)$/.exec(s);
  const ms = Date.parse(bare ? `${bare[1]}T${bare[2]}Z` : s);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** Rows of a comma-separated file; a quoted cell may hold commas, line breaks and doubled quotes. */
function csvRows(body: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  for (const m of body.replace(/^\uFEFF/, '').matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/g)) {
    row.push((m[1]?.replace(/""/g, '"') ?? m[2] ?? '').trim());
    if (m[3] === ',') continue;
    if (row.length > 1 || row[0]) rows.push(row);
    row = [];
  }
  return rows;
}

export function extractLineupRows(
  config: LineupExtractorConfig,
  rawBody: string | Record<string, unknown>,
  nowIso: string = new Date().toISOString()
): ExtractedLineupCall[] {
  if (!config.approved) return [];
  const calls: ExtractedLineupCall[] = [];

  if (config.format === 'json') {
    const parsed = typeof rawBody === 'string' ? (JSON.parse(rawBody) as unknown) : rawBody;
    let arr: unknown[] = [];
    if (Array.isArray(parsed)) {
      arr = parsed;
    } else if (config.jsonArrayPath && parsed && typeof parsed === 'object') {
      const target = (parsed as Record<string, unknown>)[config.jsonArrayPath];
      if (Array.isArray(target)) arr = target;
    }
    for (const row of arr) {
      const vesselName = getJsonPathValue(row, config.fields.vesselName);
      if (!vesselName) continue;
      // Digitraffic puts multiple agentInfo roles (1=agent, 2=operator/shipping line)
      let agentName = getJsonPathValue(row, config.fields.agentName);
      let operatorName = getJsonPathValue(row, config.fields.operatorName);
      if (
        row &&
        typeof row === 'object' &&
        Array.isArray((row as Record<string, unknown>).agentInfo)
      ) {
        const infos = (row as { agentInfo: Array<{ name?: string; role?: number }> }).agentInfo;
        const role1 = infos.find((i) => i.role === 1 && i.name?.trim());
        const role2 = infos.find((i) => i.role === 2 && i.name?.trim());
        if (role1?.name) agentName = role1.name.trim();
        if (role2?.name) operatorName = role2.name.trim();
      }
      calls.push({
        unlocode: config.unlocode,
        vesselName,
        imo: normalizeMaybeImo(getJsonPathValue(row, config.fields.imo)),
        mmsi: getJsonPathValue(row, config.fields.mmsi),
        agentName: agentName || null,
        operatorName: operatorName || null,
        etaUtc: normalizeMaybeIsoDate(getJsonPathValue(row, config.fields.etaUtc)),
        terminal: getJsonPathValue(row, config.fields.terminal),
        prevPort: getJsonPathValue(row, config.fields.prevPort),
        nextPort: getJsonPathValue(row, config.fields.nextPort),
        sourceUrl: config.sourceUrl,
        observedUtc: nowIso,
      });
    }
    return calls;
  }

  if (config.format === 'csv') {
    const [header, ...rows] = csvRows(typeof rawBody === 'string' ? rawBody : '');
    const column = (spec: string | number | undefined): number => (typeof spec === 'number' ? spec : spec ? (header?.indexOf(spec) ?? -1) : -1);
    // Without these two columns it is another file, or an error page.
    if (column(config.fields.vesselName) < 0 || column(config.fields.agentName) < 0) return [];
    for (const row of rows) {
      const cell = (spec: string | number | undefined): string | null => row[column(spec)] || null;
      const vesselName = cell(config.fields.vesselName);
      if (!vesselName) continue;
      calls.push({
        unlocode: config.unlocode,
        vesselName,
        imo: normalizeMaybeImo(cell(config.fields.imo)),
        mmsi: cell(config.fields.mmsi),
        agentName: cell(config.fields.agentName),
        operatorName: cell(config.fields.operatorName),
        etaUtc: normalizeMaybeIsoDate(cell(config.fields.etaUtc)),
        terminal: cell(config.fields.terminal),
        prevPort: cell(config.fields.prevPort),
        nextPort: cell(config.fields.nextPort),
        sourceUrl: config.sourceUrl,
        observedUtc: nowIso,
      });
    }
    return calls;
  }

  // HTML table extractor
  const html = typeof rawBody === 'string' ? rawBody : '';
  const minCells = config.minCellsPerRow ?? 5;
  const headerIdxMap = new Map<string, number>();

  for (const trMatch of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const trBody = trMatch[1];
    const ths = [...trBody.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((m) =>
      stripHtmlTags(m[1]).toLowerCase()
    );
    if (ths.length >= minCells) {
      headerIdxMap.clear();
      ths.forEach((h, i) => headerIdxMap.set(h, i));
      continue;
    }
    const tds = [...trBody.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => stripHtmlTags(m[1]));
    if (tds.length < minCells) continue;

    const pickCell = (spec: string | number | undefined): string | null => {
      if (spec == null) return null;
      if (typeof spec === 'number') {
        const val = tds[spec]?.trim();
        return val ? val : null;
      }
      const key = spec.toLowerCase();
      for (const [hdr, idx] of headerIdxMap.entries()) {
        if (hdr.includes(key)) {
          const val = tds[idx]?.trim();
          return val ? val : null;
        }
      }
      return null;
    };

    const vesselName = pickCell(config.fields.vesselName);
    if (!vesselName || /^(navio|vessel|ship)/i.test(vesselName)) continue;

    calls.push({
      unlocode: config.unlocode,
      vesselName,
      imo: normalizeMaybeImo(pickCell(config.fields.imo)),
      mmsi: pickCell(config.fields.mmsi),
      agentName: pickCell(config.fields.agentName),
      operatorName: pickCell(config.fields.operatorName),
      etaUtc: normalizeMaybeIsoDate(pickCell(config.fields.etaUtc)),
      terminal: pickCell(config.fields.terminal),
      prevPort: pickCell(config.fields.prevPort),
      nextPort: pickCell(config.fields.nextPort),
      sourceUrl: config.sourceUrl,
      observedUtc: nowIso,
    });
  }

  return calls;
}

export interface LineupExtractorProposal {
  status: 'pending_approval';
  requiresHumanApproval: true;
  config: LineupExtractorConfig;
  detectedColumns: string[];
  samplePreviewRows: number;
}

/**
 * Heuristic / LLM-assisted extractor proposer: inspects a port's published HTML table or JSON
 * payload and builds a candidate `LineupExtractorConfig` with `approved: false` so a human MUST
 * review and approve it before activation.
 */
export function proposeLineupExtractor(input: {
  unlocode: string;
  portName: string;
  country: string;
  sourceUrl: string;
  sampleBody: string;
}): LineupExtractorProposal {
  const trimmed = input.sampleBody.trim();
  const isJson = trimmed.startsWith('{') || trimmed.startsWith('[');
  if (isJson) {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      parsed = null;
    }
    let arrayPath: string | undefined;
    let firstRow: Record<string, unknown> = {};
    if (Array.isArray(parsed) && parsed[0] && typeof parsed[0] === 'object') {
      firstRow = parsed[0] as Record<string, unknown>;
    } else if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (Array.isArray(v) && v[0] && typeof v[0] === 'object') {
          arrayPath = k;
          firstRow = v[0] as Record<string, unknown>;
          break;
        }
      }
    }
    const keys = Object.keys(firstRow);
    const findKey = (re: RegExp, fallback: string) => keys.find((k) => re.test(k)) ?? fallback;
    const candidate: LineupExtractorConfig = {
      unlocode: input.unlocode.toUpperCase(),
      portName: input.portName,
      country: input.country.toUpperCase(),
      sourceName: `${input.portName} public line-up (proposed)`,
      sourceUrl: input.sourceUrl,
      termsNote: 'Pending human review of port publication terms before activation.',
      licence: 'Pending review',
      format: 'json',
      approved: false,
      jsonArrayPath: arrayPath,
      fields: {
        vesselName: findKey(/vessel|ship|name/i, 'vesselName'),
        imo: findKey(/imo/i, 'imo'),
        agentName: findKey(/agent|agenc|broker|consign/i, 'agent'),
        operatorName: findKey(/operat|line|owner|carrier/i, 'operator'),
        etaUtc: findKey(/eta|arriv|timestamp|date/i, 'eta'),
        terminal: findKey(/berth|terminal|quai|wharf/i, 'terminal'),
      },
    };
    const preview = extractLineupRows({ ...candidate, approved: true }, trimmed);
    return {
      status: 'pending_approval',
      requiresHumanApproval: true,
      config: candidate,
      detectedColumns: keys,
      samplePreviewRows: preview.length,
    };
  }

  // HTML table detection
  const headers = [...trimmed.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((m) => stripHtmlTags(m[1]));
  const matchIdx = (re: RegExp, fallback: number) => {
    const idx = headers.findIndex((h) => re.test(h));
    return idx >= 0 ? idx : fallback;
  };
  const candidate: LineupExtractorConfig = {
    unlocode: input.unlocode.toUpperCase(),
    portName: input.portName,
    country: input.country.toUpperCase(),
    sourceName: `${input.portName} public line-up (proposed)`,
    sourceUrl: input.sourceUrl,
    termsNote: 'Pending human review of port publication terms before activation.',
    licence: 'Pending review',
    format: 'html_table',
    approved: false,
    minCellsPerRow: Math.max(3, Math.min(headers.length || 4, 6)),
    fields: {
      vesselName: matchIdx(/vessel|ship|navio|gemi|navire/i, 0),
      imo: matchIdx(/\bimo\b/i, 1),
      agentName: matchIdx(/agent|ag[eê]ncia|acente|broker|consign/i, 2),
      etaUtc: matchIdx(/eta|arrival|cheg|var[ıi][şs]/i, 3),
      terminal: matchIdx(/berth|terminal|r[ıi]ht[ıi]m|pier|quai/i, 4),
    },
  };
  const preview = extractLineupRows({ ...candidate, approved: true }, trimmed);
  return {
    status: 'pending_approval',
    requiresHumanApproval: true,
    config: candidate,
    detectedColumns: headers,
    samplePreviewRows: preview.length,
  };
}

// ---------------------------------------------------------------------------
// 3. Trust Mechanisms: DNS TXT / Meta Claim Verification + Rating Gate
// ---------------------------------------------------------------------------

export function buildClaimVerificationToken(entityId: string, companyId: string, nonce: string): string {
  const clean = `${entityId}-${companyId}-${nonce}`.replace(/[^a-zA-Z0-9]/g, '').slice(0, 32);
  return `caelus-verify=${clean}`;
}

export function verifyClaimTokenInDnsTxt(txtRecords: readonly string[], expectedToken: string): boolean {
  const needle = expectedToken.trim();
  if (!needle) return false;
  return txtRecords.some((raw) => {
    const unquoted = raw.replace(/^"+|"+$/g, '').replace(/"\s*"/g, '').trim();
    return unquoted === needle || unquoted.includes(needle);
  });
}

export function verifyClaimTokenInHtmlMeta(html: string, expectedToken: string): boolean {
  const needle = expectedToken.trim();
  if (!needle || !html) return false;
  const metaTags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of metaTags) {
    const nameMatch = /\bname\s*=\s*["']([^"']+)["']/i.exec(tag);
    const contentMatch = /\bcontent\s*=\s*["']([^"']+)["']/i.exec(tag);
    if (
      nameMatch?.[1]?.trim().toLowerCase() === 'caelus-verify' &&
      contentMatch?.[1]?.trim() === needle
    ) {
      return true;
    }
  }
  return false;
}

export function applyClaimedContactEdits(
  entity: PortEntityRecord,
  companyId: string,
  edits: { website?: string | null; phone?: string | null; email?: string | null; address?: string | null },
  nowIso: string = new Date().toISOString()
): PortEntityRecord {
  if (entity.claimed_by_company_id !== companyId) {
    throw new Error('ENTITY_NOT_CLAIMED_BY_COMPANY');
  }
  return {
    ...entity,
    website: edits.website ?? entity.website,
    claimed_edits: {
      website: edits.website ?? entity.claimed_edits?.website ?? null,
      phone: edits.phone ?? entity.claimed_edits?.phone ?? null,
      email: edits.email ?? entity.claimed_edits?.email ?? null,
      address: edits.address ?? entity.claimed_edits?.address ?? null,
      updated_at: nowIso,
      source_label: COMPANY_PROVIDED_LABEL,
    },
  };
}

export interface PortCallProof {
  unlocode: string;
  agentEntityId?: string;
  agentName?: string;
  portCallRef: string;
  evidenceKind: 'document' | 'activity';
}

export function canUserRateAgent(params: {
  agentEntityId: string;
  agentName: string;
  unlocode: string;
  userDocumentCalls: readonly PortCallProof[];
  lineupCalls: readonly PortCallProof[];
}): { allowed: boolean; matchedCallRef: string | null; evidenceKind: 'document' | 'activity' | null; reason: string } {
  const targetPort = params.unlocode.trim().toUpperCase();
  const targetNameKey = normalizeEntityKey(params.agentName);

  const matches = (call: PortCallProof) => {
    if (call.unlocode.trim().toUpperCase() !== targetPort) return false;
    if (call.agentEntityId && call.agentEntityId === params.agentEntityId) return true;
    if (call.agentName && targetNameKey && normalizeEntityKey(call.agentName) === targetNameKey) return true;
    return false;
  };

  const docHit = params.userDocumentCalls.find((c) => c.evidenceKind === 'document' && matches(c));
  if (docHit) {
    return {
      allowed: true,
      matchedCallRef: docHit.portCallRef,
      evidenceKind: 'document',
      reason: 'verified_by_uploaded_document',
    };
  }

  const lineupHit = params.lineupCalls.find((c) => c.evidenceKind === 'activity' && matches(c));
  if (lineupHit) {
    return {
      allowed: true,
      matchedCallRef: lineupHit.portCallRef,
      evidenceKind: 'activity',
      reason: 'verified_by_port_lineup',
    };
  }

  return {
    allowed: false,
    matchedCallRef: null,
    evidenceKind: null,
    reason: 'RATING_REQUIRES_VERIFIED_PORT_CALL',
  };
}

// ---------------------------------------------------------------------------
// 4. Local-Language Search Terms (Original + English Translation)
// ---------------------------------------------------------------------------

export function buildLocalLanguageSearchTerms(iso2: string, portName?: string | null): LocalizedTextRecord[] {
  const code = (iso2 || '').trim().toUpperCase();
  const portSuffix = portName ? ` ${portName}` : '';
  const map: Record<string, Array<{ originalText: string; language: string; englishTranslation: string }>> = {
    TR: [
      { originalText: `gemi acentesi${portSuffix}`, language: 'tr', englishTranslation: `ship agency${portSuffix}` },
      { originalText: `liman başkanlığı${portSuffix}`, language: 'tr', englishTranslation: `harbour master${portSuffix}` },
    ],
    GR: [
      { originalText: `ναυτιλιακό πρακτορείο${portSuffix}`, language: 'el', englishTranslation: `shipping agency${portSuffix}` },
      { originalText: `λιμεναρχείο${portSuffix}`, language: 'el', englishTranslation: `port authority${portSuffix}` },
    ],
    NL: [
      { originalText: `cargadoor scheepsagent${portSuffix}`, language: 'nl', englishTranslation: `shipbroker ship agent${portSuffix}` },
      { originalText: `havenbedrijf${portSuffix}`, language: 'nl', englishTranslation: `port authority${portSuffix}` },
    ],
    SG: [
      { originalText: `shipping agency${portSuffix}`, language: 'en', englishTranslation: `shipping agency${portSuffix}` },
      { originalText: `海事代理${portSuffix}`, language: 'zh', englishTranslation: `maritime agency${portSuffix}` },
    ],
    BR: [
      { originalText: `agência marítima${portSuffix}`, language: 'pt', englishTranslation: `maritime agency${portSuffix}` },
      { originalText: `capitania dos portos${portSuffix}`, language: 'pt', englishTranslation: `port captaincy${portSuffix}` },
    ],
    CN: [
      { originalText: `国际船舶代理${portSuffix}`, language: 'zh', englishTranslation: `international shipping agency${portSuffix}` },
      { originalText: `海事局${portSuffix}`, language: 'zh', englishTranslation: `maritime safety administration${portSuffix}` },
    ],
    SA: [
      { originalText: `وكالة ملاحية${portSuffix}`, language: 'ar', englishTranslation: `shipping agency${portSuffix}` },
      { originalText: `هيئة الموانئ${portSuffix}`, language: 'ar', englishTranslation: `ports authority${portSuffix}` },
    ],
    FI: [
      { originalText: `laivanselvitys${portSuffix}`, language: 'fi', englishTranslation: `ship clearance agency${portSuffix}` },
    ],
    NO: [
      { originalText: `skipsagentur${portSuffix}`, language: 'no', englishTranslation: `ship agency${portSuffix}` },
    ],
    FR: [
      { originalText: `consignataire de navires${portSuffix}`, language: 'fr', englishTranslation: `ship agent${portSuffix}` },
    ],
  };

  return (
    map[code] ?? [
      { originalText: `shipping agency${portSuffix}`, language: 'en', englishTranslation: `shipping agency${portSuffix}` },
    ]
  );
}

// ---------------------------------------------------------------------------
// 5. Derived Views (Computed from Evidence & Calls — Never Typed Manually)
// ---------------------------------------------------------------------------

export interface RankedPortAgent {
  entity: EvaluatedPortEntity;
  activityCount90d: number;
  lineupCalls90d: number;
  marketSharePct: number | null;
  weightedScore: number;
}

export interface PortCustomerSummary {
  operatorName: string;
  calls90d: number;
  vessels: string[];
  nextExpectedArrivalUtc: string | null;
  knownAgentName: string | null;
}

export interface SalesRadarAlert {
  operatorName: string;
  vesselName: string;
  imo: string | null;
  unlocode: string;
  etaUtc: string;
  daysUntilArrival: number;
  message: string;
}

export interface CompetitorEntry {
  perspective: 'agent' | 'ferry' | 'owner';
  name: string;
  basis: string;
  sharedPortOrRoute: string;
  evidenceCount: number;
}

export interface ShipAuthorityRequirement {
  authorityName: string;
  role: string;
  whenToNotify: string;
  formOrSystem: string;
  officialDomain: string | null;
  verified: boolean;
  evidenceKinds: EvidenceKind[];
  evidenceLinks: string[];
}

export interface DerivedPortViews {
  rankedAgents: RankedPortAgent[];
  customers: PortCustomerSummary[];
  salesRadar: SalesRadarAlert[];
  competitors: {
    forAgents: CompetitorEntry[];
    forFerries: CompetitorEntry[];
    forOwners: CompetitorEntry[];
  };
  authoritiesForShip: ShipAuthorityRequirement[];
}

export function computeDerivedPortViews(params: {
  unlocode: string;
  countryIso2: string;
  entities: readonly EvaluatedPortEntity[];
  lineupCalls: readonly ExtractedLineupCall[];
  ownerPeerVessels?: ReadonlyArray<{
    vesselName: string;
    ownerOrOperator: string;
    shipType: string;
    grossTonnage: number;
    ports: string[];
  }>;
  shipContext?: {
    shipType?: string | null;
    grossTonnage?: number | null;
    flagIso2?: string | null;
    cargoHazard?: boolean;
  };
  nowMs?: number;
}): DerivedPortViews {
  const nowMs = params.nowMs ?? Date.now();
  const cutoff90d = nowMs - 90 * 86_400_000;

  const calls90d = params.lineupCalls.filter((c) => {
    const t = Date.parse(c.etaUtc || c.observedUtc);
    return Number.isFinite(t) && t >= cutoff90d;
  });

  // 1. Ranked agents by evidence-weighted 90d activity + lineup market share
  const callsWithAgent = calls90d.filter((c) => Boolean(c.agentName));
  const agentCallCounts = new Map<string, number>();
  for (const call of callsWithAgent) {
    const key = normalizeEntityKey(call.agentName || '');
    if (!key) continue;
    agentCallCounts.set(key, (agentCallCounts.get(key) ?? 0) + 1);
  }
  const totalAgentCalls = callsWithAgent.length;

  const rankedAgents: RankedPortAgent[] = params.entities
    .filter((e) => e.kind === 'agent')
    .map((entity) => {
      const recentEvidence = entity.evidence.filter((ev) => {
        const ts = Date.parse(ev.observed_utc);
        return Number.isFinite(ts) && ts >= cutoff90d;
      });
      const activityEvidence90d = recentEvidence.filter(
        (ev) => ev.kind === 'activity' || ev.kind === 'document'
      ).length;
      const lineupCount = agentCallCounts.get(normalizeEntityKey(entity.name)) ?? 0;
      const activityCount90d = Math.max(activityEvidence90d, lineupCount);
      const marketSharePct =
        totalAgentCalls > 0 && lineupCount > 0
          ? Number(((lineupCount / totalAgentCalls) * 100).toFixed(1))
          : null;
      const weightedScore =
        (entity.verdict.verified ? 100 : entity.verdict.faded ? 5 : 20) +
        activityCount90d * 10 +
        entity.verdict.distinctKinds.length * 8 +
        (entity.claimed_by_company_id ? 5 : 0);

      return {
        entity,
        activityCount90d,
        lineupCalls90d: lineupCount,
        marketSharePct,
        weightedScore,
      };
    })
    .sort((a, b) => b.weightedScore - a.weightedScore || a.entity.name.localeCompare(b.entity.name));

  // 2. Customers & Sales Radar
  const customerMap = new Map<
    string,
    {
      operatorName: string;
      calls90d: number;
      vessels: Set<string>;
      nextEtaMs: number | null;
      knownAgentName: string | null;
    }
  >();
  const salesRadar: SalesRadarAlert[] = [];

  for (const call of calls90d) {
    const opName = (call.operatorName || `Vessel ${call.vesselName}`).trim();
    const opKey = normalizeEntityKey(opName) || call.vesselName.toLowerCase();
    const etaMs = call.etaUtc ? Date.parse(call.etaUtc) : Number.NaN;
    const rec = customerMap.get(opKey) ?? {
      operatorName: opName,
      calls90d: 0,
      vessels: new Set<string>(),
      nextEtaMs: null,
      knownAgentName: null,
    };
    rec.calls90d += 1;
    rec.vessels.add(call.vesselName);
    if (call.agentName && !rec.knownAgentName) rec.knownAgentName = call.agentName;
    if (Number.isFinite(etaMs) && etaMs >= nowMs && (rec.nextEtaMs === null || etaMs < rec.nextEtaMs)) {
      rec.nextEtaMs = etaMs;
    }
    customerMap.set(opKey, rec);

    // Sales radar: expected arrival within 7 days with no known agent
    if (!call.agentName && Number.isFinite(etaMs) && etaMs >= nowMs) {
      const daysUntil = Math.max(0, Math.ceil((etaMs - nowMs) / 86_400_000));
      if (daysUntil <= 7) {
        salesRadar.push({
          operatorName: opName,
          vesselName: call.vesselName,
          imo: call.imo,
          unlocode: call.unlocode,
          etaUtc: new Date(etaMs).toISOString(),
          daysUntilArrival: daysUntil,
          message: `${opName}'s ship (${call.vesselName}) arrives in ${daysUntil} days, no agent known`,
        });
      }
    }
  }

  const customers: PortCustomerSummary[] = Array.from(customerMap.values())
    .map((c) => ({
      operatorName: c.operatorName,
      calls90d: c.calls90d,
      vessels: Array.from(c.vessels),
      nextExpectedArrivalUtc: c.nextEtaMs !== null ? new Date(c.nextEtaMs).toISOString() : null,
      knownAgentName: c.knownAgentName,
    }))
    .sort((a, b) => b.calls90d - a.calls90d || a.operatorName.localeCompare(b.operatorName));

  salesRadar.sort((a, b) => a.daysUntilArrival - b.daysUntilArrival);

  // 3. Competitors (computed across agents, ferry routes, and same-band owners)
  const forAgents: CompetitorEntry[] = rankedAgents.slice(0, 15).map((r) => ({
    perspective: 'agent',
    name: r.entity.name,
    basis:
      r.marketSharePct !== null
        ? `${r.lineupCalls90d} calls (${r.marketSharePct}% share)`
        : `${r.entity.verdict.distinctKinds.length} evidence kinds`,
    sharedPortOrRoute: params.unlocode,
    evidenceCount: r.entity.evidence.length,
  }));

  const routeOperators = new Map<string, Set<string>>();
  for (const call of calls90d) {
    if (!call.prevPort || !call.operatorName) continue;
    const corridor = [call.prevPort.toUpperCase(), call.unlocode.toUpperCase()].sort().join(' <-> ');
    const ops = routeOperators.get(corridor) ?? new Set<string>();
    ops.add(call.operatorName);
    routeOperators.set(corridor, ops);
  }
  const forFerries: CompetitorEntry[] = [];
  for (const [corridor, ops] of routeOperators.entries()) {
    if (ops.size < 2) continue;
    for (const op of ops) {
      forFerries.push({
        perspective: 'ferry',
        name: op,
        basis: `${ops.size} operators active on corridor`,
        sharedPortOrRoute: corridor,
        evidenceCount: calls90d.filter((c) => c.operatorName === op).length,
      });
    }
  }

  const forOwners: CompetitorEntry[] = [];
  const targetType = (params.shipContext?.shipType || '').toLowerCase();
  const targetGt = params.shipContext?.grossTonnage ?? null;
  if (params.ownerPeerVessels && targetType && targetGt && targetGt > 0) {
    for (const peer of params.ownerPeerVessels) {
      if (peer.shipType.toLowerCase() !== targetType) continue;
      if (!peer.ports.map((p) => p.toUpperCase()).includes(params.unlocode.toUpperCase())) continue;
      const ratio = peer.grossTonnage / targetGt;
      if (ratio < 0.75 || ratio > 1.25) continue;
      forOwners.push({
        perspective: 'owner',
        name: `${peer.ownerOrOperator} (${peer.vesselName})`,
        basis: `${peer.shipType}, ${peer.grossTonnage.toLocaleString('en-US')} GT (±25% band)`,
        sharedPortOrRoute: params.unlocode,
        evidenceCount: 1,
      });
    }
  }

  // 4. Authorities for this ship (by ship type, cargo, flag + radio_licence/official evidence)
  const authoritiesEntities = params.entities.filter((e) => e.kind === 'authority' || e.kind === 'pilot');
  const isForeignFlag = Boolean(
    params.shipContext?.flagIso2 &&
      params.shipContext.flagIso2.toUpperCase() !== params.countryIso2.toUpperCase()
  );
  const authoritiesForShip: ShipAuthorityRequirement[] = authoritiesEntities.map((auth) => {
    const lower = auth.name.toLowerCase();
    const isVtsOrRadio =
      lower.includes('vts') ||
      lower.includes('radio') ||
      lower.includes('coast') ||
      auth.verdict.distinctKinds.includes('radio_licence');
    const isPilot = auth.kind === 'pilot' || lower.includes('pilot');
    const isCustoms = lower.includes('customs') || lower.includes('gümrük');

    let whenToNotify = '24h pre-arrival via National Maritime Single Window (IMO FAL 1–7)';
    let formOrSystem = 'IMO FAL Forms 1–7 / Pre-Arrival Notification';
    if (isVtsOrRadio) {
      whenToNotify = 'On VHF approach sector entry (typically 2h / 12 NM before port limits)';
      formOrSystem = 'VHF VTS / Coast Radio Check-in (ITU MARS licensed station)';
    } else if (isPilot) {
      whenToNotify = 'Confirm pilot boarding time 4h prior to pilot station ETA';
      formOrSystem = 'Pilotage Order & Master-Pilot Information Exchange (MPX)';
    } else if (isCustoms) {
      whenToNotify = isForeignFlag
        ? '24h prior to arrival (international voyage customs & crew/stores)'
        : 'Prior to cargo operations';
      formOrSystem = 'IMO FAL Form 2 (Cargo), Form 3 (Ship Stores), Form 4 (Crew Effects)';
    } else if (params.shipContext?.cargoHazard) {
      whenToNotify = '24h pre-arrival — Mandatory Dangerous Goods (IMDG) notification';
      formOrSystem = 'IMO FAL Form 7 (Dangerous Goods Manifest)';
    }

    return {
      authorityName: auth.name,
      role: isPilot ? 'Pilotage' : isVtsOrRadio ? 'Coast Radio / VTS / SAR' : 'Port / Maritime Authority',
      whenToNotify,
      formOrSystem,
      officialDomain: auth.website,
      verified: auth.verdict.verified,
      evidenceKinds: auth.verdict.distinctKinds,
      evidenceLinks: Array.from(new Set(auth.evidence.map((e) => e.source_url))),
    };
  });

  return {
    rankedAgents,
    customers,
    salesRadar,
    competitors: { forAgents, forFerries, forOwners },
    authoritiesForShip,
  };
}

/**
 * Prompt 22.1: verified agents (two independent sources, fresh) and the rest are shown as
 * two separate lists, never one list with the unverified ones sorted to the bottom.
 * Order inside each list stays as ranked.
 */
export function splitAgentsByVerification<T extends { entity: { verdict: { verified: boolean } } }>(
  rows: readonly T[]
): { verified: T[]; unverified: T[] } {
  const verified: T[] = [];
  const unverified: T[] = [];
  for (const r of rows) (r.entity.verdict.verified ? verified : unverified).push(r);
  return { verified, unverified };
}
