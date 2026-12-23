/** Reads the coastal facilities around a place, and the ship agents nearest to any of them. */
import { foldFirm, type Office } from '../../domain/agents/officeRules';
import { cellsWithin, ENOUGH_AGENTS, fromRow, nearestAgents, PLACE_KINDS, REACH_NM, searchFile, searchWords, type CoastalPlace, type Near } from '../../domain/coast/coastalPlaces';
import { haversineNm } from '../../domain/math/geo';
import type { AgentShip, PortAgent } from './portAgents';

/** The water that belongs to one port page. */
export const AROUND_NM = 16;
type At = { readonly lat: number; readonly lon: number };

const files = new Map<string, Promise<unknown>>();
/** Each list is read once a visit, and asked for again only if it failed. */
function read(path: string): Promise<unknown> {
  let file = files.get(path);
  if (!file) {
    file = fetch(`/data/${path}.json`).then((r) => {
      if (!r.ok) throw new Error(`${path}: ${r.status}`);
      return r.json() as Promise<unknown>;
    });
    file.catch(() => files.delete(path));
    files.set(path, file);
  }
  return file;
}

const cellsOf = async (folder: string): Promise<readonly string[]> => {
  const cells = ((await read(`${folder}/index`)) as { cells?: unknown }).cells;
  if (!Array.isArray(cells)) throw new Error(`${folder}: no index`);
  return cells as string[];
};
const rows = (body: unknown): CoastalPlace[] => (Array.isArray(body) ? body.flatMap((r) => fromRow(r) ?? []) : []);

export type PlaceNear = Near<CoastalPlace>;
const byKind = (a: CoastalPlace, b: CoastalPlace) => PLACE_KINDS.indexOf(a.kind) - PLACE_KINDS.indexOf(b.kind);

export async function fetchPlaces(at: At): Promise<readonly PlaceNear[] | null> {
  try {
    const cells = cellsWithin(await cellsOf('coastal-places'), at, AROUND_NM);
    const all = (await Promise.all(cells.map((c) => read(`coastal-places/${c}`)))).flatMap(rows);
    return all
      .map((p) => ({ ...p, nm: haversineNm(at.lat, at.lon, p.lat, p.lon) }))
      .filter((p) => p.nm <= AROUND_NM)
      .sort((a, b) => byKind(a, b) || a.nm - b.nm);
  } catch {
    return null;
  }
}

/** Facilities of the whole world whose name holds every word that was typed. */
export async function findPlaces(query: string, limit: number): Promise<readonly CoastalPlace[]> {
  const asked = foldFirm(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const key = searchWords(query).sort((a, b) => b.length - a.length)[0];
  if (!key || [...key].length < 2) return [];
  const list = rows(await read(`coastal-places/find/${searchFile(key)}`).catch(() => []));
  const starts = (p: CoastalPlace) => Number(!foldFirm(p.name).startsWith(asked[0]!));
  return list
    .filter((p) => {
      const words = foldFirm(p.name).split(/[^\p{L}\p{N}]+/u);
      return asked.every((q) => words.some((w) => w.startsWith(q)));
    })
    .sort((a, b) => starts(a) - starts(b) || byKind(a, b) || a.name.length - b.name.length)
    .slice(0, limit);
}

export type NearAgent = Near<Office>;

/** The nearest ship agencies, however far away: the search widens until there are enough of them. */
export async function fetchAgentsNear(at: At, count: number): Promise<readonly NearAgent[] | null> {
  try {
    const known = await cellsOf('agency-offices');
    for (const reach of REACH_NM) {
      const offices = (await Promise.all(cellsWithin(known, at, reach).map((c) => read(`agency-offices/${c}`)))).flat() as Office[];
      const near = nearestAgents(offices, at, count).filter((a) => a.nm <= reach);
      if (near.length >= ENOUGH_AGENTS || reach === REACH_NM[REACH_NM.length - 1]) return near;
    }
    return [];
  } catch {
    return null;
  }
}

/** The country of an office that stands in another country than the port, in the reader's language. */
export function abroad(office: Pick<Office, 'country'>, portCountry: string, locale: string): string | null {
  if (!office.country || !portCountry || office.country === portCountry) return null;
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(office.country) ?? office.country;
  } catch {
    return office.country;
  }
}

/** Agents whose ship the port's own list puts at this very facility. */
export function agentsAtBerth(place: CoastalPlace, agents: readonly PortAgent[]): ReadonlyArray<{ readonly agent: PortAgent; readonly ships: readonly AgentShip[] }> {
  const words = searchWords(place.name).filter((w) => w.length > 2);
  if (words.length === 0) return [];
  return agents.flatMap((agent) => {
    const ships = agent.ships.filter((s) => {
      const berth = foldFirm(s.berth ?? '').split(/[^\p{L}\p{N}]+/u);
      return words.every((w) => berth.includes(w));
    });
    return ships.length > 0 ? [{ agent, ships }] : [];
  });
}

/** The middle of the port's working waterfront; an index often gives the town instead. */
export function waterfront(port: At, places: readonly PlaceNear[] | null): At {
  const near = (places ?? []).filter((p) => p.nm <= 8);
  const work = near.filter((p) => p.kind !== 'marina' && p.kind !== 'pier');
  const use = work.length > 0 ? work : near;
  if (use.length === 0) return port;
  const middle = (v: number[]) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)]!;
  const centre = { lat: middle(use.map((p) => p.lat)), lon: middle(use.map((p) => p.lon)) };
  // The one facility nearest to that middle, so that the view never rests on open water between two shores.
  const best = use.reduce((a, b) => (haversineNm(centre.lat, centre.lon, a.lat, a.lon) <= haversineNm(centre.lat, centre.lon, b.lat, b.lon) ? a : b));
  return { lat: best.lat, lon: best.lon };
}
