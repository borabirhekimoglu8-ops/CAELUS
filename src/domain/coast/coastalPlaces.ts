/**
 * Every named facility at the water, from container port to village pier, and the ship agents
 * nearest to it. The facilities come from Overture Maps (scripts/extract-overture-coast.py, built by
 * scripts/build-coastal-places.ts). Nearness is a distance and nothing more: only a ship at the
 * facility's own berth shows that an agent works there.
 */
import { foldFirm, OFFICE_CELL_DEG, type Office } from '../agents/officeRules';
import { haversineNm } from '../math/geo';

export const PLACE_KINDS = ['port', 'shipyard', 'terminal', 'marina', 'ferry', 'quay', 'pier'] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

export interface CoastalPlace {
  readonly name: string;
  readonly kind: PlaceKind;
  readonly lat: number;
  readonly lon: number;
  readonly operator?: string;
  readonly web?: string;
  readonly tel?: string;
}

/** One line of scripts/extract-overture-coast.py. Without a name: a pier's position only. */
export interface CoastRecord {
  readonly lat: number;
  readonly lon: number;
  readonly name?: string;
  readonly kind?: string;
  readonly use?: string;
  readonly harbour?: string;
  readonly operator?: string;
  readonly web?: string;
  readonly tel?: string;
  /** From a business directory rather than the map itself. */
  readonly listed?: true;
}

const YARD = /shipyard|tersane|astillero|estaleiro|chantiers? naval|cantiere? naval|\bwerft\b|stocznia|skipsverft|\bvarv\b|telakka|ship ?repair|ναυπηγ|судострои|судоремонт|верф|造船|조선소/u;
const TERMINAL = /\bterminal|tank farm|\blng\b|\blpg\b|jetty|oil depot|терминал|码头|碼頭|埠頭|부두|terminale|dermaga/u;
const PORT = /\b(sea|dry )?ports?\b|\bliman[ıi]?\b|\bpuertos?\b|\bportos?\b|harbou?r|\bhavn\b|\bhamn\b|\bhafen\b|\w+hafen\b|\w*haven\b|\bsatama\b|pelabuhan|\bluka\b|λιμ[αε]ν|\bпорт\b|港区|港區|港$|\bcang\b|ميناء|항만|dockyard|\bnaval base\b/u;
/** "Port" and "terminal" on land: airports, buses, freight yards, estates. */
const ASHORE = /air ?port|aero|heliport|\bbus\b|otogar|\brail|railway|trucks?\b|logistics park|industrial (park|estate)|sanayi|business park|power (plant|station)|battery|dry port|container park|self storage|cement works|空港|机场|автовокзал/u;
const PONTOON = /^(\p{L}{1,2}|\p{L}{1,2}[- ]?\d{1,3}|\d{1,3}\p{L}?|(alfa|alpha|bravo|charlie|delta|echo|foxtrot|golf|hotel|india|juliett?|kilo|lima|mike|november|oscar|oskar|papa|quebec|romeo|sierra|tango|uniform|victor|whiskey|x-?ray|yankee|zulu)|(dock|pier|steg|ponton|pontoon|brygga|jetty|t-?dock) ?\p{L}?\d{0,2}|\p{L}?\d{0,3}[- ]?(dock|pier|steg|ponton|pontoon|brygga))$/u;
/** The map draws some passenger and fishing harbours as marinas. */
const WORKING_HARBOUR = /passenger|cruise|yolcu|kruvaziyer|επιβατικ|κρουαζι|fishing (port|harbou?r)|bal[ıi]k[çc][ıi]|pesquero|port de peche|peschereccio|fischereihafen|fiskehamn|fiskerihavn|αλιευτικ|漁港|渔港/u;
const NOT_A_PLACE = /private|toilet|parking|restaurant|yacht (sales|broker)|boat (sales|rental|hire)|charter|fishing trip/u;

const SHORE_WORD = /marin|yat liman|iskele|\bpiers?\b|jetty|wharf|\bquay|\bmuelle|embarcadero|\bponton|yacht|boat|dock|darsena|\bcais\b|\bmolo\b|barinag|molen|steiger|brygg|μαριν|приста|марина|причал|マリーナ|碼頭|码头|ท่า|ميناء/u;
/** Whether the name itself says that the place is at the water. */
export const saysItIsShore = (name: string): boolean => {
  const folded = foldFirm(name);
  return SHORE_WORD.test(folded) || PORT.test(folded);
};

/** What the place is; `null` when it is no facility a ship or boat could call at. */
export function placeKind(r: CoastRecord): PlaceKind | null {
  if (!r.name) return null;
  const name = foldFirm(r.name);
  if (name.length < 3 || PONTOON.test(name) || NOT_A_PLACE.test(name)) return null;
  if (r.kind === 'ferry_terminal') return 'ferry';
  if (r.kind === 'marina') return WORKING_HARBOUR.test(name) || (!r.listed && r.harbour && /cargo|container|bulk|roro|fishing|tanker|naval/.test(r.harbour)) ? 'port' : 'marina';
  if (r.kind === 'pier' || r.kind === 'quay') return YARD.test(name) ? 'shipyard' : TERMINAL.test(name) && r.kind === 'pier' ? 'terminal' : r.kind;
  if (r.kind !== 'industrial') return null;
  const use = r.use ?? '';
  if (/shipyard/.test(use)) return 'shipyard';
  if (/port|harbour/.test(use)) return TERMINAL.test(name) ? 'terminal' : 'port';
  if (/petroleum_terminal|oil_terminal/.test(use)) return 'terminal';
  if (ASHORE.test(name)) return null;
  return YARD.test(name) ? 'shipyard' : TERMINAL.test(name) ? 'terminal' : PORT.test(name) ? 'port' : null;
}

/** As shipped: `[name, kind, lat, lon, operator, web, tel]`, the empty end left out. */
export type PlaceRow = readonly [string, number, number, number, ...(string | null)[]];

export function toRow(p: CoastalPlace): PlaceRow {
  const rest = [p.operator ?? null, p.web ?? null, p.tel ?? null];
  while (rest.length > 0 && rest[rest.length - 1] === null) rest.pop();
  return [p.name, PLACE_KINDS.indexOf(p.kind), p.lat, p.lon, ...rest];
}

export function fromRow(row: unknown): CoastalPlace | null {
  if (!Array.isArray(row)) return null;
  const [name, kind, lat, lon, operator, web, tel] = row as unknown[];
  const known = typeof kind === 'number' ? PLACE_KINDS[kind] : undefined;
  if (typeof name !== 'string' || !known || typeof lat !== 'number' || typeof lon !== 'number') return null;
  return {
    name, kind: known, lat, lon,
    ...(typeof operator === 'string' ? { operator } : {}),
    ...(typeof web === 'string' && /^https?:\/\//i.test(web) ? { web } : {}),
    ...(typeof tel === 'string' ? { tel } : {}),
  };
}

/** Words that every second facility carries; they say nothing about which one is meant. */
const COMMON = new Set('port porto puerto liman limani marina muelle iskele iskelesi pier dock docks quay quai harbor harbour haven hafen havn hamn terminal ferry de la le the of du del di da do and san saint sant st jetty wharf embarcadero anlegestelle boat club yacht feribot vapur'.split(' '));

/** The words a facility is looked up by, and the search file each is in. */
export function searchWords(name: string): string[] {
  const words = foldFirm(name).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
  const telling = words.filter((w) => !COMMON.has(w));
  return [...new Set(telling.length > 0 ? telling : words)];
}
export const searchFile = (word: string): string => [...word].slice(0, 2).map((c) => (/[a-z0-9]/.test(c) ? c : `u${c.codePointAt(0)!.toString(16)}`)).join('');

/** The file names among `known` that can hold a point within `nm` of the place. */
export function cellsWithin(known: readonly string[], at: { lat: number; lon: number }, nm: number): string[] {
  return known.filter((cell) => {
    const [south, west] = cell.split('_').map(Number) as [number, number];
    const lat = Math.min(Math.max(at.lat, south), south + OFFICE_CELL_DEG);
    const turn = ((((at.lon - west) % 360) + 360) % 360);
    const lon = turn <= OFFICE_CELL_DEG ? at.lon : turn - OFFICE_CELL_DEG < 360 - turn ? west + OFFICE_CELL_DEG : west;
    return haversineNm(at.lat, at.lon, lat, lon) <= nm;
  });
}

/** How far to look, step by step, until there are agents enough to choose from. */
export const REACH_NM = [60, 200, 600, 2000, 11_000] as const;
export const ENOUGH_AGENTS = 3;

export type Near<T> = T & { readonly nm: number };

/** The nearest offices whose own name says ship agency; weak listings only when nothing better is as near. */
export function nearestAgents<T extends Pick<Office, 'lat' | 'lon' | 'role' | 'unsure'>>(offices: readonly T[], at: { lat: number; lon: number }, count: number): Near<T>[] {
  return offices
    .filter((o) => o.role === 'agent')
    .map((o) => ({ ...o, nm: haversineNm(at.lat, at.lon, o.lat, o.lon) }))
    .sort((a, b) => a.nm + (a.unsure ? 5 : 0) - (b.nm + (b.unsure ? 5 : 0)))
    .slice(0, count);
}
