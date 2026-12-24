/**
 * The agents of one port, small and large, in one list. Three kinds of evidence meet here:
 * the port's own ship list (who is handling which ship, for which firm), the offices around the port
 * (public/data/agency-offices, rebuilt monthly) and the offices on OpenStreetMap and in the open
 * national registers. A name alone never becomes "works here": only a ship on the port's list does.
 */
import { firmKey, foldFirm, officeCellsAround, officeRole, type Office, type OfficeRole } from '../../domain/agents/officeRules';
import { haversineNm } from '../../domain/math/geo';
import type { PagePort } from './portLive';

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? (v.filter((x) => obj(x)) as Obj[]) : []);
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const NEAR_KM = 30;

export interface AgentShip {
  readonly name: string;
  readonly imo: string | null;
  readonly mmsi: string | null;
  readonly at: string | null;
  readonly berth: string | null;
}

interface Handled {
  readonly agent: string;
  readonly firm: string | null;
  readonly ship: AgentShip;
}

/** Whom to name for the ship list, as its licence asks. */
export interface Credit {
  readonly name: string;
  readonly url: string | null;
  readonly licence: string | null;
  readonly licenceUrl: string | null;
}

export interface Working {
  /** `false`: this port does not publish which agent handles which ship. */
  readonly published: boolean;
  readonly calls: readonly Handled[];
  readonly url: string | null;
  readonly at: string | null;
  readonly credit: Credit | null;
}

export function parseWorking(body: unknown): Working | null {
  const o = obj(body);
  const source = list(o?.sources).find((s) => s.id === 'PORT_LINEUP_EXTRACTOR');
  if (!o || o.ok !== true || !source) return null;
  if (source.has_config === false) return { published: false, calls: [], url: null, at: null, credit: null };
  if (source.ok !== true) return null;
  const rows = list(o.lineup_calls);
  const publisher = text(source.name);
  return {
    published: true,
    calls: rows.flatMap((c) => {
      const agent = text(c.agentName);
      const name = text(c.vesselName);
      const mmsi = text(c.mmsi);
      return agent && name ? [{ agent, firm: text(c.operatorName), ship: { name, imo: text(c.imo), mmsi: mmsi && /^\d{9}$/.test(mmsi) ? mmsi : null, at: text(c.etaUtc), berth: text(c.terminal) } }] : [];
    }),
    url: text(source.page_url) ?? text(rows[0]?.sourceUrl),
    at: text(o.fetched_at),
    credit: publisher ? { name: publisher, url: text(source.page_url), licence: text(source.licence), licenceUrl: text(source.licence_url) } : null,
  };
}

export interface OfficeList {
  readonly offices: readonly Office[];
  /** Overture release the list was built from, for example `2026-12-16.0`. */
  readonly release: string;
}

export async function fetchOffices(port: PagePort, signal: AbortSignal): Promise<OfficeList | null> {
  try {
    const read = async (file: string): Promise<unknown> => {
      const r = await fetch(`/data/agency-offices/${file}.json`, { signal });
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    };
    const index = obj(await read('index'));
    const release = text(index?.release);
    const known = Array.isArray(index?.cells) ? (index.cells as unknown[]) : null;
    if (!release || !known) return null;
    const cells = officeCellsAround(port.lat, port.lon, NEAR_KM).filter((c) => known.includes(c));
    return { release, offices: (await Promise.all(cells.map(read))).flat() as Office[] };
  } catch {
    return null;
  }
}

/** Offices from `/api/v1/agencies`: the map and the open national registers, never the bare LEI index. */
export function parseMappedOffices(body: unknown): readonly Office[] | null {
  const o = obj(body);
  if (!o || !Array.isArray(o.items)) return null;
  return list(o.items).flatMap((i): Office[] => {
    const name = text(i.legal_name);
    const lat = num(i.lat);
    const lon = num(i.lon);
    const sources = Array.isArray(i.registry_sources) ? i.registry_sources : [];
    if (!name || lat === null || lon === null || i.in_port_area !== true || sources.includes('GLEIF_LEI_API_V1')) return [];
    const activity = text(i.activity_label) ?? '';
    const role: OfficeRole = activity.includes('shipping_agent') ? 'agent' : activity.includes('chandler') ? 'supply' : (officeRole({ name, kind: null, country: null }) ?? 'maritime');
    const web = text(i.website_url);
    const tel = text(i.ops_phone_24_7);
    const address = text(i.physical_address);
    const seen = text(i.verified_at_utc);
    return [{ id: text(i.agency_id) ?? name, name, role, lat, lon, ...(web && /^https?:\/\//i.test(web) ? { web } : {}), ...(tel ? { tel } : {}), ...(address ? { address } : {}), ...(seen ? { seen } : {}) }];
  });
}

export interface PortAgent {
  readonly id: string;
  readonly name: string;
  readonly role: OfficeRole;
  /** Ships this agent has on the port's own list. Empty: not on the list, or the port has none. */
  readonly ships: readonly AgentShip[];
  /** Firms those ships belong to, where the port names them. */
  readonly firms: readonly string[];
  readonly lat: number | null;
  readonly lon: number | null;
  readonly nm: number | null;
  readonly tel: string | null;
  readonly web: string | null;
  readonly address: string | null;
  readonly seen: string | null;
  readonly unsure: boolean;
}

/** The port's own name in a firm's name ("…, Helsinki") does not make it another firm. */
const keyAt = (name: string, port: PagePort): string => {
  const places = foldFirm(port.name).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3);
  const key = firmKey(name);
  return key.split(' ').filter((w) => !places.includes(w)).join(' ') || key;
};

const ROLE_ORDER: Record<OfficeRole, number> = { agent: 0, maritime: 1, supply: 2 };

export function mergeAgents(port: PagePort, working: Working | null, ...lists: ReadonlyArray<readonly Office[]>): PortAgent[] {
  const found = new Map<string, PortAgent>();
  const ships = new Map<string, Map<string, AgentShip>>();
  const firms = new Map<string, Map<string, string>>();

  for (const c of working?.calls ?? []) {
    const key = keyAt(c.agent, port);
    if (!found.has(key)) {
      found.set(key, { id: `call:${key}`, name: c.agent, role: 'agent', ships: [], firms: [], lat: null, lon: null, nm: null, tel: null, web: null, address: null, seen: working?.at ?? null, unsure: false });
      ships.set(key, new Map());
      firms.set(key, new Map());
    }
    ships.get(key)?.set(c.ship.imo ?? foldFirm(c.ship.name), c.ship);
    if (c.firm && keyAt(c.firm, port) !== key) firms.get(key)?.set(firmKey(c.firm), c.firm);
  }
  for (const [key, a] of found) found.set(key, { ...a, ships: [...(ships.get(key)?.values() ?? [])], firms: [...(firms.get(key)?.values() ?? [])] });

  for (const o of lists.flat()) {
    const nm = haversineNm(port.lat, port.lon, o.lat, o.lon);
    if (nm > NEAR_KM / 1.852) continue;
    const key = keyAt(o.name, port);
    const had = found.get(key);
    const place = { lat: o.lat, lon: o.lon, nm, address: o.address ?? null };
    if (!had) {
      found.set(key, { id: o.id, name: o.name, role: o.role, ships: [], firms: [], ...place, tel: o.tel ?? null, web: o.web ?? null, seen: o.seen ?? null, unsure: o.unsure === true });
    } else {
      found.set(key, { ...had, ...(had.lat === null ? place : {}), tel: had.tel ?? o.tel ?? null, web: had.web ?? o.web ?? null, unsure: had.unsure && o.unsure === true });
    }
  }
  return [...found.values()].sort(
    (a, b) => b.ships.length - a.ships.length || ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || Number(a.unsure) - Number(b.unsure) || (a.nm ?? 99) - (b.nm ?? 99)
  );
}

export type AgentView = 'working' | 'agent' | 'all';

export function filterAgents(agents: readonly PortAgent[], view: AgentView, query: string): readonly PortAgent[] {
  const q = foldFirm(query);
  return agents.filter(
    (a) =>
      (view === 'all' || (view === 'working' ? a.ships.length > 0 : a.role === 'agent')) &&
      (!q || [a.name, a.address ?? '', ...a.firms, ...a.ships.map((s) => s.name)].some((t) => foldFirm(t).includes(q)))
  );
}
