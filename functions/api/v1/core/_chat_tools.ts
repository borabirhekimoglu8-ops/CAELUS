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
import { onRequestGet as weatherGet } from '../weather';
import { onRequestGet as agenciesGet } from '../agencies';
import { onRequestGet as countryRulesGet } from '../regulations/country';
import { onRequestGet as identityGet } from '../fleet/imo/[imo]/identity';
import { CORRIDOR_REGIONS, rankCorridors, type CorridorRegion } from './_corridor_ranking';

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
    name: 'rank_ferry_corridors',
    description:
      'Ranks the ferry corridors CAELUS models by estimated daily margin, using live wave and wind. Fares, load and costs are planning assumptions, not live data.',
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
      },
      required: [],
    },
  },
];

const TOOL_NAMES = new Set(CHAT_TOOLS.map((t) => t.name));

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

export async function runChatTool(base: PagesContext, name: string, args: Record<string, unknown>): Promise<ToolResult> {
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
      const { status, body } = await callHandler(base, agenciesGet, '/api/v1/agencies', { unlocode: code, limit: 10 });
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

    case 'rank_ferry_corridors': {
      const pick = (v: unknown): CorridorRegion[] =>
        (Array.isArray(v) ? v : []).map((x) => str(x).toUpperCase()).filter((x): x is CorridorRegion => (CORRIDOR_REGIONS as string[]).includes(x));
      const result = await rankCorridors({ included: pick(args.include_regions), excluded: pick(args.exclude_regions) });
      return {
        ok: result.ranked.length > 0,
        data: {
          ranked: result.ranked.map(({ weatherSourceUrl: _w, ...r }) => r),
          skippedNoLiveWeather: result.skippedNoLiveWeather,
          assumptionsNote: result.assumptions.note,
          bunkerEurPerMt: result.assumptions.bunkerEurPerMt,
        },
        sources: result.sources,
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
