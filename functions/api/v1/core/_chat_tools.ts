/**
 * Tools CAELUS Core can call while answering in `/api/v1/core/chat`.
 *
 * Each tool runs one of the app's own API handlers in-process (same Worker, same env), so the model
 * answers from the data the rest of CAELUS already shows: UN/LOCODE port index, official ship
 * particulars, port-entry requirements, live Open-Meteo weather, port agents and national rules.
 * Every result carries the sources it came from; results are trimmed to keep the prompt small.
 */
import type { PagesContext } from '../../_shared';
import { onRequestGet as portsGet } from '../../ports';
import { onRequestGet as vesselsIndexGet } from '../../vessels';
import { onRequestGet as portEntryGet } from '../port-entry/requirements';
import { onRequestPost as portEntryDecidePost } from '../port-entry/decide';
import { onRequestGet as weatherGet } from '../weather';
import { onRequestGet as agenciesGet } from '../agencies';
import { onRequestGet as countryRulesGet } from '../regulations/country';
import { onRequestGet as identityGet } from '../fleet/imo/[imo]/identity';
import { onRequestGet as etaGet } from '../voyage/eta';
import { handleCompanyApi } from '../company/router';
import {
  assessCertificates,
  certificateKind,
  certificateState,
  isIsoDate,
  type ShipCertificate,
} from '../../../../src/domain/portEntry/certificateTracker';
import type { RequirementItem } from '../../../../src/domain/portEntry/requirementsEngine';
import type {
  PortEntryDecisionResult,
  PortEntrySituationInput,
} from '../../../../src/domain/portEntry/portEntryPrecheck';
import { CORRIDOR_REGIONS, rankCorridors, type CorridorRegion } from './_corridor_ranking';

/** Screens CAELUS Core may open in the app (passage drawers). */
export const APP_SCREENS = [
  'operations_ports',
  'port_dossier',
  'class_fleet',
  'route_safety',
  'finance_cash',
  'crew_stcw',
  'season_calendar',
  'emergency_cards',
  'deck_logbook',
  'correspondence',
  'executive_report',
  'commercial_class',
] as const;

export type UiAction =
  | { type: 'open_route'; origin: string; destination: string }
  | { type: 'select_vessel'; imo: string }
  | { type: 'open_screen'; screen: (typeof APP_SCREENS)[number] };

/** Per-request data the tools can use besides the env: browser-held certificates, verified Z3 decisions and UI actions. */
export interface ChatToolExtras {
  certificates: ShipCertificate[];
  z3PortEntryDecisions: PortEntryDecisionResult[];
  pendingSolverRequest: PortEntrySituationInput | null;
  uiActions: UiAction[];
}

export function emptyExtras(): ChatToolExtras {
  return {
    certificates: [],
    z3PortEntryDecisions: [],
    pendingSolverRequest: null,
    uiActions: [],
  };
}

/** Parses client-verified Z3 port-entry decisions returned after a `needs_solver` handshake. */
export function parseClientZ3Decisions(raw: unknown): PortEntryDecisionResult[] {
  if (!Array.isArray(raw)) return [];
  const out: PortEntryDecisionResult[] = [];
  for (const item of raw.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const d = item as Partial<PortEntryDecisionResult>;
    if (
      (d.verdict === 'ALLOWED' || d.verdict === 'NOT_ALLOWED' || d.verdict === 'UNKNOWN_REJECTED') &&
      d.solver_ran === true &&
      typeof d.solver_version === 'string' &&
      typeof d.proof_sha256 === 'string' &&
      /^[a-f0-9]{64}$/i.test(d.proof_sha256) &&
      typeof d.input_sha256 === 'string' &&
      /^[a-f0-9]{64}$/i.test(d.input_sha256)
    ) {
      out.push({
        verdict: d.verdict,
        allowed: d.verdict === 'ALLOWED',
        solver_ran: true,
        solver_version: d.solver_version.slice(0, 40),
        backend: d.backend,
        unsat_core_ids: Array.isArray(d.unsat_core_ids) ? d.unsat_core_ids.map(String).slice(0, 32) : [],
        missing_facts: Array.isArray(d.missing_facts) ? d.missing_facts.map(String).slice(0, 32) : [],
        reasons: Array.isArray(d.reasons) ? d.reasons.slice(0, 24) : [],
        summary_en: typeof d.summary_en === 'string' ? d.summary_en.slice(0, 600) : '',
        summary_tr: typeof d.summary_tr === 'string' ? d.summary_tr.slice(0, 600) : '',
        assumptions: Array.isArray(d.assumptions) ? d.assumptions.map(String).slice(0, 12) : [],
        witness_model: {},
        elapsed_micros: typeof d.elapsed_micros === 'number' && Number.isFinite(d.elapsed_micros) ? d.elapsed_micros : 0,
        smt2_proof_script: '',
        proof_sha256: d.proof_sha256,
        input_sha256: d.input_sha256,
      });
    }
  }
  return out;
}

/** Certificates come from the user's browser (localStorage); keep only well-formed records. */
export function parseClientCertificates(raw: unknown): ShipCertificate[] {
  if (!Array.isArray(raw)) return [];
  const out: ShipCertificate[] = [];
  for (const c of raw.slice(0, 300) as Array<Record<string, unknown>>) {
    if (!c || typeof c !== 'object') continue;
    const imo = String(c.imo ?? '').replace(/\D/g, '');
    const kind = typeof c.kind === 'string' ? c.kind.slice(0, 40) : '';
    if (imo.length !== 7 || !kind) continue;
    const s = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);
    out.push({
      id: s(c.id, 60) ?? `${imo}-${kind}-${out.length}`,
      imo,
      kind,
      customTitle: s(c.customTitle, 80),
      number: s(c.number, 60),
      issuedBy: s(c.issuedBy, 80),
      issuedOn: isIsoDate(s(c.issuedOn, 10)) ? s(c.issuedOn, 10) : null,
      expiresOn: isIsoDate(s(c.expiresOn, 10)) ? s(c.expiresOn, 10) : null,
      createdAtUtc: s(c.createdAtUtc, 30) ?? '',
    });
  }
  return out;
}

export interface ToolSource {
  label: string;
  url: string;
}

export interface ToolResult {
  ok: boolean;
  data: unknown;
  sources: ToolSource[];
}

type Handler = (ctx: PagesContext) => Promise<Response>;

export interface ChatToolDefinition {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, { type: string; description: string; enum?: string[]; items?: { type: string; enum?: string[] } }>;
    required: string[];
  };
}

export const CHAT_TOOLS: ChatToolDefinition[] = [
  {
    name: 'find_port',
    description:
      'Find seaports by name in the UN/LOCODE index. Use the local or English town name (e.g. "Piraeus" for Pire, "Chios" for Sakız, "Cesme", "Rotterdam"); accents do not matter. Returns UN/LOCODE, country and coordinates. Use it first whenever the user names a port.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Port or town name, in English if possible.' },
        country: { type: 'string', description: 'Optional ISO 3166-1 alpha-2 country code, e.g. GR.' },
      },
      required: ['name'],
    },
  },
  {
    name: 'vessel_lookup',
    description:
      'Official particulars of a ship (name, flag, gross tonnage, length, build year, type, MMSI) by its 7-digit IMO number, or a search of the CAELUS ship index by name.',
    parameters: {
      type: 'object',
      properties: {
        imo: { type: 'string', description: '7-digit IMO number.' },
        name: { type: 'string', description: 'Ship name, when the IMO is not known.' },
      },
      required: [],
    },
  },
  {
    name: 'port_entry_requirements',
    description:
      'Certificates, documents, notifications and crew qualifications a specific ship needs to enter a specific port, with legal basis and source. Needs the ship IMO and the port UN/LOCODE.',
    parameters: {
      type: 'object',
      properties: {
        imo: { type: 'string', description: '7-digit IMO number.' },
        unlocode: { type: 'string', description: '5-character UN/LOCODE of the port, e.g. GRPIR.' },
      },
      required: ['imo', 'unlocode'],
    },
  },
  {
    name: 'marine_weather',
    description:
      'Current live weather and sea state (wind, waves, swell period, visibility, sea temperature) at a port or position, from Open-Meteo.',
    parameters: {
      type: 'object',
      properties: {
        unlocode: { type: 'string', description: 'UN/LOCODE of the port.' },
        lat: { type: 'number', description: 'Latitude, when no port code is known.' },
        lon: { type: 'number', description: 'Longitude, when no port code is known.' },
      },
      required: [],
    },
  },
  {
    name: 'port_agents',
    description:
      'Ship agents and maritime service firms found at a port in open registries (OpenStreetMap, GLEIF, national registers).',
    parameters: {
      type: 'object',
      properties: {
        unlocode: { type: 'string', description: 'UN/LOCODE of the port.' },
      },
      required: ['unlocode'],
    },
  },
  {
    name: 'country_maritime_rules',
    description:
      'Maritime authority, port state control regime and the national regulations and filings that apply in a country (by ISO country code or port UN/LOCODE).',
    parameters: {
      type: 'object',
      properties: {
        country: { type: 'string', description: 'ISO 3166-1 alpha-2 country code, e.g. TR.' },
        unlocode: { type: 'string', description: 'UN/LOCODE of a port in that country.' },
      },
      required: [],
    },
  },
  {
    name: 'my_fleet',
    description:
      "Ships the signed-in user's company entered in CAELUS (name, IMO, type, flag, tonnage, status). Use for questions about 'my ships', 'our fleet' or a ship the company owns.",
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'certificate_status',
    description:
      'Expiry state of the certificates the user entered for a ship (expired, expires before arrival, expires soon, valid, missing). With a port UN/LOCODE and an optional arrival date it checks them against that port\'s requirements.',
    parameters: {
      type: 'object',
      properties: {
        imo: { type: 'string', description: '7-digit IMO number.' },
        unlocode: { type: 'string', description: 'Optional UN/LOCODE of the port of call.' },
        arrival_date: { type: 'string', description: 'Optional arrival date, YYYY-MM-DD.' },
      },
      required: ['imo'],
    },
  },
  {
    name: 'voyage_eta',
    description:
      "A ship's last AIS position, speed, sea-lane distance and ETA to a port, with the sea state at the ship and the forecast at the port for the arrival hour.",
    parameters: {
      type: 'object',
      properties: {
        imo: { type: 'string', description: '7-digit IMO number.' },
        unlocode: { type: 'string', description: 'UN/LOCODE of the destination port.' },
      },
      required: ['imo', 'unlocode'],
    },
  },
  {
    name: 'app_action',
    description:
      'Do something in the CAELUS app for the user when they ask for it: open a route between two ports on the map, select a ship by IMO, or open a screen. Only call it when the user asks to open, show or select something.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', description: 'What to do.', enum: ['open_route', 'select_vessel', 'open_screen'] },
        origin_unlocode: { type: 'string', description: 'open_route: UN/LOCODE of the departure port.' },
        destination_unlocode: { type: 'string', description: 'open_route: UN/LOCODE of the arrival port.' },
        imo: { type: 'string', description: 'select_vessel: 7-digit IMO number.' },
        screen: { type: 'string', description: 'open_screen: which screen.', enum: [...APP_SCREENS] },
      },
      required: ['action'],
    },
  },
  {
    name: 'rank_ferry_corridors',
    description:
      'Lists passenger corridors worldwide, calmest sea first, using live wave and wind. Profit is unknown unless the user gives every cost figure; pass only figures the user stated, never your own.',
    parameters: {
      type: 'object',
      properties: {
        include_regions: {
          type: 'array',
          description: 'Only these regions.',
          items: { type: 'string', enum: CORRIDOR_REGIONS },
        },
        exclude_regions: {
          type: 'array',
          description: 'Leave these regions out.',
          items: { type: 'string', enum: CORRIDOR_REGIONS },
        },
        fare_eur: { type: 'number', description: "User's one-way fare per passenger, EUR." },
        load_pax: { type: 'number', description: "User's passengers per leg." },
        port_dues_per_call_eur: { type: 'number', description: "User's port dues per call, EUR." },
        daily_round_trips: { type: 'number', description: "User's round trips per day." },
        fuel_tonnes_per_day: { type: 'number', description: "User's fuel use per day, tonnes." },
        bunker_eur_per_mt: { type: 'number', description: "User's fuel price, EUR per tonne." },
        other_daily_cost_eur: { type: 'number', description: "User's other daily cost (crew, maintenance), EUR." },
      },
      required: [],
    },
  },
  {
    name: 'check_port_entry',
    description:
      'Deterministic Z3 port-entry situation check (M19 berth LOA/beam, M40 UKC with squat & wave heave, weather limits, ECA sulphur, and statutory certificates valid through ETA + days_in_port). Returns verdict, rule reasons, or missing_inputs. Always call this for port-entry allowance questions; never decide port entry yourself.',
    parameters: {
      type: 'object',
      properties: {
        imo: { type: 'string', description: '7-digit IMO number.' },
        unlocode: { type: 'string', description: '5-character UN/LOCODE of destination port (call find_port first).' },
        eta_date: { type: 'string', description: 'Planned arrival date YYYY-MM-DD.' },
        days_in_port: { type: 'number', description: 'Planned days alongside in port.' },
        draft_m: { type: 'number', description: 'Vessel arrival draft in metres.' },
        loa_m: { type: 'number', description: 'Vessel LOA in metres (if not in public registry).' },
        beam_m: { type: 'number', description: 'Vessel beam in metres.' },
        gross_tonnage: { type: 'number', description: 'Vessel gross tonnage (GT).' },
        ship_type: { type: 'string', description: 'Vessel category (container, passenger, oil_tanker, bulk_carrier, etc.).' },
        flag_iso2: { type: 'string', description: 'Flag state ISO 3166-1 alpha-2 code.' },
        berth_max_loa_m: { type: 'number', description: 'Berth maximum allowed LOA in metres.' },
        berth_max_beam_m: { type: 'number', description: 'Berth maximum allowed beam in metres.' },
        port_depth_m: { type: 'number', description: 'Charted depth at berth/approach in metres.' },
        tide_m: { type: 'number', description: 'Optional tidal height at ETA in metres.' },
        forecast_hs_m: { type: 'number', description: 'Optional forecast significant wave height Hs (m) at ETA.' },
        forecast_wind_kn: { type: 'number', description: 'Optional forecast wind speed (kn) at ETA.' },
        fuel_sulphur_pct: { type: 'number', description: 'Optional fuel sulphur percentage.' },
      },
      required: ['unlocode'],
    },
  },
];

export const CHAT_TOOL_NAMES = CHAT_TOOLS.map((t) => t.name);
const TOOL_NAMES = new Set(CHAT_TOOL_NAMES);

export function isKnownTool(name: string): boolean {
  return TOOL_NAMES.has(name);
}

async function callHandler(
  base: PagesContext,
  handler: Handler,
  path: string,
  query: Record<string, string | number | null | undefined>,
  params: Record<string, string> = {}
): Promise<{ status: number; body: Record<string, unknown> | null }> {
  const url = new URL(path, new URL(base.request.url).origin);
  for (const [k, v] of Object.entries(query)) {
    if (v !== null && v !== undefined && String(v).trim() !== '') url.searchParams.set(k, String(v));
  }
  const res = await handler({ request: new Request(url.toString()), env: base.env, params });
  let body: Record<string, unknown> | null = null;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

const STATUS_ORDER = ['required', 'conditional', 'upcoming', 'unknown'];
const statusRank = (v: unknown): number => {
  const i = STATUS_ORDER.indexOf(String(v));
  return i === -1 ? STATUS_ORDER.length : i;
};

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const unloc = (v: unknown): string => str(v).toUpperCase().replace(/\s+/g, '');
const digits = (v: unknown): string => str(v).replace(/\D/g, '');

async function portCoordinates(base: PagesContext, code: string): Promise<{ lat: number; lon: number; name: string | null } | null> {
  const { body } = await callHandler(base, portsGet, '/api/ports', { unlocode: code, limit: 1 });
  const row = (body?.ports as Array<{ lat?: number; lon?: number; name?: string }> | undefined)?.[0];
  if (row && typeof row.lat === 'number' && typeof row.lon === 'number') return { lat: row.lat, lon: row.lon, name: row.name ?? null };
  return null;
}

export async function runChatTool(
  base: PagesContext,
  name: string,
  args: Record<string, unknown>,
  extras: ChatToolExtras = emptyExtras()
): Promise<ToolResult> {
  switch (name) {
    case 'find_port': {
      const q = str(args.name).toLowerCase();
      if (!q) return { ok: false, data: { error: 'name is required' }, sources: [] };
      const { body } = await callHandler(base, portsGet, '/api/ports', { q, country: unloc(args.country), limit: 8 });
      const ports = ((body?.ports as Array<Record<string, unknown>> | undefined) ?? []).map((p) => ({
        unlocode: p.unlocode,
        name: p.name,
        country: p.country,
        lat: p.lat,
        lon: p.lon,
      }));
      return {
        ok: ports.length > 0,
        data: ports.length > 0 ? { ports, total: body?.total ?? ports.length } : { ports: [], note: 'No port with that name in the UN/LOCODE index. Try the English name.' },
        sources: [{ label: 'UN/LOCODE (UNECE) port index', url: 'https://unece.org/trade/cefact/unlocode-code-list-country-and-territory' }],
      };
    }

    case 'vessel_lookup': {
      const imo = digits(args.imo);
      if (imo.length === 7) {
        const { status, body } = await callHandler(base, identityGet, `/api/v1/fleet/imo/${imo}/identity`, {}, { imo });
        if (status !== 200 || !body) return { ok: false, data: { error: body?.error ?? 'IMO lookup failed', imo }, sources: [] };
        const sources = ((body.sources as Array<{ id: string; url: string }> | undefined) ?? []).map((s) => ({ label: s.id, url: s.url }));
        const { sources: _s, ...rest } = body;
        return { ok: Boolean(body.found), data: rest, sources };
      }
      const nm = str(args.name);
      if (!nm) return { ok: false, data: { error: 'imo or name is required' }, sources: [] };
      const { body } = await callHandler(base, vesselsIndexGet, '/api/vessels', { q: nm, limit: 5 });
      const vessels = ((body?.vessels as Array<Record<string, unknown>> | undefined) ?? []).map((v) => ({
        imo: v.imo,
        name: v.name,
        flag: v.flag,
        mmsi: v.mmsi,
        shipType: v.shipType,
      }));
      return {
        ok: vessels.length > 0,
        data: vessels.length > 0 ? { vessels, note: 'Matches from the CAELUS ship index; call vessel_lookup with an IMO for official particulars.' } : { vessels: [], note: 'No ship with that name in the CAELUS index.' },
        sources: [],
      };
    }

    case 'port_entry_requirements': {
      const imo = digits(args.imo);
      const code = unloc(args.unlocode);
      const { status, body } = await callHandler(base, portEntryGet, '/api/v1/port-entry/requirements', { imo, unlocode: code });
      if (status !== 200 || !body?.ok) return { ok: false, data: { error: body?.error ?? `HTTP ${status}`, imo, unlocode: code }, sources: [] };
      const vessel = body.vessel as Record<string, unknown>;
      const port = body.port as Record<string, unknown>;
      const items = (body.requirements as Array<Record<string, unknown>>) ?? [];
      const sources: ToolSource[] = ((vessel?.sources as Array<{ id: string; url: string }> | undefined) ?? []).map((s) => ({ label: s.id, url: s.url }));
      const authority = port?.authority as { name?: string; url?: string } | null;
      if (authority?.url) sources.push({ label: authority.name ?? 'Maritime authority', url: authority.url });
      const seen = new Set(sources.map((s) => s.url));
      for (const it of items) {
        const u = str(it.sourceUrl);
        if (u && !seen.has(u) && seen.size < 10) {
          seen.add(u);
          sources.push({ label: str(it.basis) || 'Legal basis', url: u });
        }
      }
      const val = (f: unknown) => (f && typeof f === 'object' ? (f as { value?: unknown }).value ?? null : null);
      return {
        ok: true,
        data: {
          vessel: {
            name: val(vessel?.name),
            flag: val(vessel?.flagIso2),
            grossTonnage: val(vessel?.grossTonnage),
            lengthMeters: val(vessel?.lengthMeters),
            buildYear: val(vessel?.buildYear),
            category: val(vessel?.category),
          },
          port: { unlocode: port?.unlocode, name: port?.name, authority: authority?.name ?? null, pscRegime: (port?.pscRegime as { name?: string } | null)?.name ?? null },
          eca: body.eca,
          summary: body.summary,
          // Required first, then conditional/upcoming/unknown; items that do not apply are left out.
          requirements: items
            .filter((it) => it.status !== 'not_required')
            .sort((a, b) => statusRank(a.status) - statusRank(b.status))
            .slice(0, 45)
            .map((it) => ({
              title: (it.title as { en?: string; tr?: string } | undefined)?.en,
              title_tr: (it.title as { en?: string; tr?: string } | undefined)?.tr,
              status: it.status,
              basis: it.basis,
              missing: Array.isArray(it.missing) && it.missing.length > 0 ? it.missing : undefined,
            })),
          notes: body.notes,
        },
        sources,
      };
    }

    case 'marine_weather': {
      const code = unloc(args.unlocode);
      let lat = Number(args.lat);
      let lon = Number(args.lon);
      let portName: string | null = null;
      if (code && /^[A-Z]{2}[A-Z0-9]{3}$/.test(code)) {
        const c = await portCoordinates(base, code);
        if (c) {
          lat = c.lat;
          lon = c.lon;
          portName = c.name;
        }
      }
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return { ok: false, data: { error: 'Unknown position. Call find_port first to get the UN/LOCODE.' }, sources: [] };
      }
      const { status, body } = await callHandler(base, weatherGet, '/api/v1/weather', { lat, lon, unlocode: code || null });
      if (status !== 200 || !body) return { ok: false, data: { error: 'Live weather is unavailable right now.' }, sources: [] };
      const { sha256: _h, airgap_strict: _a, ...rest } = body;
      return {
        ok: true,
        data: { port: portName, ...rest },
        sources: [{ label: 'Open-Meteo (live marine and forecast)', url: str(body.source_url) || 'https://open-meteo.com' }],
      };
    }

    case 'port_agents': {
      const code = unloc(args.unlocode);
      // geocode=0: the chat lists firms and needs no map positions; geocoding addresses one by one
      // can take longer than the chat's answer budget.
      const { status, body } = await callHandler(base, agenciesGet, '/api/v1/agencies', { unlocode: code, limit: 10, geocode: 0 });
      if (status !== 200 || !body) return { ok: false, data: { error: body?.error ?? `HTTP ${status}` }, sources: [] };
      const items = ((body.items as Array<Record<string, unknown>> | undefined) ?? []).map((a) => ({
        name: a.legal_name,
        activity: a.activity_label,
        address: a.physical_address,
        distance_km: typeof a.distance_km === 'number' ? Math.round(a.distance_km * 10) / 10 : null,
        website: a.website_url,
        phone: a.ops_phone_24_7,
        email: a.ops_email,
        source: a.source_url,
      }));
      const sources: ToolSource[] = ((body.registry_sources_queried as Array<{ id: string; url: string | null }> | undefined) ?? [])
        .filter((s) => s.url)
        .map((s) => ({ label: s.id, url: String(s.url) }));
      return { ok: items.length > 0, data: { port: body.port, total: body.total, agents: items, note: body.note }, sources };
    }

    case 'country_maritime_rules': {
      const { status, body } = await callHandler(base, countryRulesGet, '/api/v1/regulations/country', {
        country: unloc(args.country),
        unlocode: unloc(args.unlocode),
      });
      if (status !== 200 || !body) return { ok: false, data: { error: `HTTP ${status}` }, sources: [] };
      const regs = ((body.regulations as Array<Record<string, unknown>> | undefined) ?? []).slice(0, 15).map((r) => ({
        title: r.title,
        authority: r.authority_name,
        effective: r.effective_date,
        filings: r.mandatory_filings,
        notes: typeof r.applicability_notes === 'string' ? r.applicability_notes.slice(0, 240) : undefined,
        url: r.source_url,
      }));
      const sources: ToolSource[] = [];
      if (body.primary_authority_url) sources.push({ label: str(body.primary_authority_name) || 'Maritime authority', url: str(body.primary_authority_url) });
      for (const r of regs.slice(0, 6)) if (r.url) sources.push({ label: str(r.title).slice(0, 80), url: str(r.url) });
      return {
        ok: true,
        data: {
          country: body.country_name,
          authority: body.primary_authority_name,
          psc: body.regional_psc_mou,
          eu: body.is_eu_member,
          regulations: regs,
        },
        sources,
      };
    }

    case 'my_fleet': {
      const cookie = base.request.headers.get('cookie');
      if (!cookie) return { ok: false, data: { error: 'The user is not signed in, so no company fleet is available.', code: 'NOT_SIGNED_IN' }, sources: [] };
      const origin = new URL(base.request.url).origin;
      const get = async (path: string) => {
        const res = await handleCompanyApi(new Request(`${origin}${path}`, { headers: { cookie } }), base.env, path);
        if (!res) return { status: 404, body: null as Record<string, unknown> | null };
        let body: Record<string, unknown> | null = null;
        try {
          body = (await res.json()) as Record<string, unknown>;
        } catch {
          body = null;
        }
        return { status: res.status, body };
      };
      const list = await get('/api/v1/companies');
      if (list.status === 401) return { ok: false, data: { error: 'The user is not signed in, so no company fleet is available.', code: 'NOT_SIGNED_IN' }, sources: [] };
      if (list.status !== 200 || !list.body) return { ok: false, data: { error: `Company data unavailable (HTTP ${list.status}).` }, sources: [] };
      const companies = ((list.body.companies as Array<Record<string, unknown>> | undefined) ?? []).slice(0, 3);
      if (companies.length === 0) return { ok: false, data: { error: 'The user belongs to no company in CAELUS yet.', code: 'NO_COMPANY' }, sources: [] };
      const fleets = await Promise.all(
        companies.map(async (c) => {
          const id = str(c.id ?? c.company_id);
          const r = id ? await get(`/api/v1/companies/${id}/ships`) : { status: 400, body: null };
          const ships = ((r.body?.ships as Array<Record<string, unknown>> | undefined) ?? []).slice(0, 40).map((sh) => ({
            name: sh.name,
            imo: sh.imo,
            type: sh.ship_type,
            flag: sh.flag_iso2,
            gross_tonnage: sh.gross_tonnage,
            build_year: sh.build_year,
            loa_m: sh.loa_m,
            status: sh.status,
            class_society: sh.class_society,
          }));
          return { company: c.legal_name ?? c.name ?? id, role: c.role, ships };
        })
      );
      return { ok: true, data: { fleets }, sources: [] };
    }

    case 'certificate_status': {
      const imo = digits(args.imo);
      if (imo.length !== 7) return { ok: false, data: { error: 'imo is required' }, sources: [] };
      const certs = extras.certificates.filter((c) => c.imo === imo);
      if (certs.length === 0) {
        return { ok: false, data: { error: `No certificates entered in this browser for IMO ${imo}. They are added under Port entry > Certificates.` }, sources: [] };
      }
      const today = new Date().toISOString().slice(0, 10);
      const arrival = isIsoDate(str(args.arrival_date)) ? str(args.arrival_date) : null;
      const code = unloc(args.unlocode);
      const kindTitle = (k: string, custom: string | null) => custom ?? certificateKind(k)?.title.tr ?? k;
      if (code && /^[A-Z]{2}[A-Z0-9]{3}$/.test(code)) {
        const { status, body } = await callHandler(base, portEntryGet, '/api/v1/port-entry/requirements', { imo, unlocode: code });
        if (status === 200 && body?.ok) {
          const a = assessCertificates({ requirements: (body.requirements as RequirementItem[]) ?? [], certificates: certs, today, arrival });
          return {
            ok: true,
            data: {
              port: code,
              referenceDate: a.referenceDate,
              counts: a.counts,
              checks: a.checks
                .filter((c) => c.state !== 'valid')
                .map((c) => ({
                  requirement: c.requirementId,
                  state: c.state,
                  certificates: c.kinds.map((k) => ({ title: k.kind.title.tr, state: k.state, expiresOn: k.certificate?.expiresOn ?? null, daysLeft: k.daysLeft })),
                })),
              valid: a.checks.filter((c) => c.state === 'valid').map((c) => c.requirementId),
              other: a.other.map((o) => ({ title: kindTitle(o.certificate.kind, o.certificate.customTitle), state: o.state, expiresOn: o.certificate.expiresOn, daysLeft: o.daysLeft })),
            },
            sources: [],
          };
        }
      }
      return {
        ok: true,
        data: {
          referenceDate: arrival && arrival > today ? arrival : today,
          certificates: certs.map((c) => {
            const st = certificateState(c, certificateKind(c.kind), today, arrival);
            return { title: kindTitle(c.kind, c.customTitle), number: c.number, expiresOn: c.expiresOn, state: st.state, daysLeft: st.daysLeft };
          }),
        },
        sources: [],
      };
    }

    case 'voyage_eta': {
      const imo = digits(args.imo);
      const code = unloc(args.unlocode);
      const port = code ? await portCoordinates(base, code) : null;
      if (!port) return { ok: false, data: { error: 'Unknown port. Call find_port first to get the UN/LOCODE.' }, sources: [] };
      const { status, body } = await callHandler(base, etaGet, '/api/v1/voyage/eta', { imo, unlocode: code, toLat: port.lat, toLon: port.lon });
      if (status !== 200 || !body?.ok) return { ok: false, data: { error: body?.error ?? `HTTP ${status}` }, sources: [] };
      const route = body.route as Record<string, unknown> | null;
      const sources: ToolSource[] = [];
      for (const s of (body.sources as Array<{ id: string; url: string }> | undefined) ?? []) {
        if (!sources.some((x) => x.url === s.url)) sources.push({ label: s.id, url: s.url });
      }
      return {
        ok: Boolean(body.position),
        data: {
          port: port.name,
          position: body.position,
          positionAgeMinutes: body.positionAgeMinutes,
          aisVoyage: body.voyage,
          distanceNm: route?.distanceNm ?? null,
          routeMethod: route?.method ?? null,
          speed: body.speed,
          eta: body.eta,
          seaAtShip: body.seaAtShip,
          arrival: body.arrival,
        },
        sources,
      };
    }

    case 'app_action': {
      const action = str(args.action);
      if (action === 'open_route') {
        const o = unloc(args.origin_unlocode);
        const d = unloc(args.destination_unlocode);
        if (!/^[A-Z]{2}[A-Z0-9]{3}$/.test(o) || !/^[A-Z]{2}[A-Z0-9]{3}$/.test(d)) {
          return { ok: false, data: { error: 'Both origin_unlocode and destination_unlocode are needed; call find_port first.' }, sources: [] };
        }
        extras.uiActions.push({ type: 'open_route', origin: o, destination: d });
        return { ok: true, data: { done: `The app will open the route ${o} → ${d} on the map.` }, sources: [] };
      }
      if (action === 'select_vessel') {
        const imo = digits(args.imo);
        if (imo.length !== 7) return { ok: false, data: { error: 'A 7-digit IMO is needed.' }, sources: [] };
        extras.uiActions.push({ type: 'select_vessel', imo });
        return { ok: true, data: { done: `The app will select IMO ${imo}.` }, sources: [] };
      }
      if (action === 'open_screen') {
        const screen = str(args.screen) as (typeof APP_SCREENS)[number];
        if (!(APP_SCREENS as readonly string[]).includes(screen)) return { ok: false, data: { error: `screen must be one of ${APP_SCREENS.join(', ')}` }, sources: [] };
        extras.uiActions.push({ type: 'open_screen', screen });
        return { ok: true, data: { done: `The app will open ${screen}.` }, sources: [] };
      }
      return { ok: false, data: { error: 'action must be open_route, select_vessel or open_screen' }, sources: [] };
    }

    case 'rank_ferry_corridors': {
      const pick = (v: unknown): CorridorRegion[] =>
        (Array.isArray(v) ? v : []).map((x) => str(x).toUpperCase()).filter((x): x is CorridorRegion => (CORRIDOR_REGIONS as string[]).includes(x));
      const figure = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
      const result = await rankCorridors({
        included: pick(args.include_regions),
        excluded: pick(args.exclude_regions),
        figures: {
          fareEur: figure(args.fare_eur),
          loadPax: figure(args.load_pax),
          portDuesPerCallEur: figure(args.port_dues_per_call_eur),
          dailyRoundTrips: figure(args.daily_round_trips),
          fuelTonnesPerDay: figure(args.fuel_tonnes_per_day),
          bunkerEurPerMt: figure(args.bunker_eur_per_mt),
          otherDailyCostEur: figure(args.other_daily_cost_eur),
        },
      });
      return {
        ok: result.ranked.length > 0,
        data: {
          ranked: result.ranked.map(({ weatherSourceUrl: _w, ...r }) => r),
          skippedNoLiveWeather: result.skippedNoLiveWeather,
          profit: result.profit,
        },
        sources: result.sources,
      };
    }

    case 'check_port_entry': {
      const imo = digits(args.imo);
      const code = unloc(args.unlocode);
      const numArg = (v: unknown): number | null => {
        if (typeof v === 'number' && Number.isFinite(v)) return v;
        if (typeof v === 'string' && v.trim() !== '') {
          const n = Number(v);
          return Number.isFinite(n) ? n : null;
        }
        return null;
      };
      const vesselCerts = imo.length === 7
        ? extras.certificates.filter((c) => c.imo === imo).map((c) => ({
            kind: c.kind,
            present: true,
            expires_on: c.expiresOn,
          }))
        : [];
      const payload = {
        skip_enrichment: args.skip_enrichment === true,
        vessel: {
          imo: imo.length === 7 ? imo : null,
          loa_m: numArg(args.loa_m),
          beam_m: numArg(args.beam_m),
          draft_m: numArg(args.draft_m),
          ship_type: str(args.ship_type) || null,
          gross_tonnage: numArg(args.gross_tonnage),
          flag_iso2: str(args.flag_iso2).toUpperCase() || null,
          fuel_sulphur_pct: numArg(args.fuel_sulphur_pct),
          certificates: vesselCerts.length > 0 ? vesselCerts : null,
        },
        port: {
          unlocode: /^[A-Z]{2}[A-Z0-9]{3}$/.test(code) ? code : null,
          country_iso2: code.length >= 2 ? code.slice(0, 2) : null,
          in_eca: typeof args.in_eca === 'boolean' ? args.in_eca : null,
          berth_max_loa_m: numArg(args.berth_max_loa_m),
          berth_max_beam_m: numArg(args.berth_max_beam_m),
          depth_m: numArg(args.port_depth_m),
          tide_m: numArg(args.tide_m),
        },
        eta_date: str(args.eta_date) || null,
        days_in_port: numArg(args.days_in_port),
        forecast_at_eta: {
          hs_m: numArg(args.forecast_hs_m),
          wind_kn: numArg(args.forecast_wind_kn),
        },
      };

      const origin = new URL(base.request.url).origin;
      const decideResp = await portEntryDecidePost({
        ...base,
        request: new Request(`${origin}/api/v1/port-entry/decide`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
        params: {},
      });
      const body = (await decideResp.json().catch(() => null)) as Record<string, unknown> | null;
      if (!decideResp.ok || !body?.ok) {
        return { ok: false, data: { error: body?.error ?? `HTTP ${decideResp.status}` }, sources: [] };
      }

      const sources: ToolSource[] = [];
      for (const s of (body.sources as ToolSource[] | undefined) ?? []) {
        if (s?.url && !sources.some((x) => x.url === s.url)) sources.push(s);
      }

      if (body.status === 'UNKNOWN_INPUT') {
        return {
          ok: true,
          data: {
            verdict: 'UNKNOWN_INPUT',
            needs_solver: false,
            missing_inputs: body.missing_facts ?? [],
            reasons: [],
            summary_en: body.summary_en,
            summary_tr: body.summary_tr,
          },
          sources,
        };
      }

      const inputHash = typeof body.input_sha256 === 'string' ? body.input_sha256 : '';
      const matched = extras.z3PortEntryDecisions.find((d) => d.input_sha256 === inputHash);
      if (matched) {
        for (const r of matched.reasons) {
          if (r.legal_url && !sources.some((x) => x.url === r.legal_url)) {
            sources.push({ label: r.legal_source || r.rule_id, url: r.legal_url });
          }
        }
        return {
          ok: true,
          data: {
            verdict: matched.verdict,
            allowed: matched.allowed,
            needs_solver: false,
            solver_version: matched.solver_version,
            elapsed_ms: Math.round((matched.elapsed_micros / 1000) * 10) / 10,
            unsat_core_ids: matched.unsat_core_ids,
            reasons: matched.reasons.map((r) => ({
              rule_id: r.rule_id,
              detail_en: r.detail_en,
              detail_tr: r.detail_tr,
              legal_source: r.legal_source,
            })),
            missing_inputs: [],
            summary_en: matched.summary_en,
            summary_tr: matched.summary_tr,
            proof_sha256: matched.proof_sha256,
          },
          sources,
        };
      }

      // Worker never runs Z3: request client Z3 solver execution before finalising verdict.
      extras.pendingSolverRequest = (body.normalized_input as PortEntrySituationInput | undefined) ?? null;
      const pre = (body.precheck as Record<string, unknown> | undefined) ?? {};
      return {
        ok: true,
        data: {
          verdict: 'NEEDS_SOLVER',
          needs_solver: true,
          missing_inputs: [],
          precheck_reasons: pre.reasons ?? [],
          note: 'Client Z3 solver execution required to confirm verdict.',
        },
        sources,
      };
    }

    default:
      return { ok: false, data: { error: `Unknown tool ${name}` }, sources: [] };
  }
}

/** Keep one tool result small enough for the prompt. */
export function compactToolResult(result: ToolResult, maxChars = 3500): string {
  const json = JSON.stringify({ ok: result.ok, data: result.data, sources: result.sources.map((s) => s.label) });
  return json.length <= maxChars ? json : `${json.slice(0, maxChars)}…(truncated)`;
}
