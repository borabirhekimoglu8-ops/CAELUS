/**
 * What the port page reads, source by source. Every reader returns `null` when the source did not
 * answer, so that the page can say "unknown" and never shows a silent source as zero.
 */
import { haversineNm } from '../../domain/math/geo';
import { parseWorldShips, type StageShip } from '../../world/data/ships';
import { cellsInView, regionCounts, type Box } from '../../world/region';

export interface PagePort {
  readonly unlocode: string;
  readonly name: string;
  readonly country: string;
  readonly lat: number;
  readonly lon: number;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? (v.filter((x) => obj(x)) as Obj[]) : []);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
/** Only web addresses become links: the names and addresses come from other people's registers. */
const webUrl = (v: unknown): string | null => {
  const s = text(v);
  return s && /^https?:\/\//i.test(s) ? s : null;
};

export interface ShipsInFront {
  readonly ships: readonly StageShip[];
  readonly moving: number;
  readonly waiting: number;
  readonly unknownSpeed: number;
  readonly newest: string | null;
  /** Some of the water was not asked or its list was cut. */
  readonly partial: boolean;
}

export function shipsInFront(body: unknown, box: Box): ShipsInFront | null {
  const reply = parseWorldShips(body);
  if (reply.status !== 'ok') return null;
  const cells = cellsInView(box, reply.cells);
  const answered = cells.filter((c) => c.status === 'seen' || c.status === 'no_reports');
  if (answered.length === 0) return null;
  const counts = regionCounts(box, reply);
  return {
    ships: counts.ships,
    moving: counts.moving,
    waiting: counts.waiting,
    unknownSpeed: counts.unknown,
    newest: counts.newest,
    partial: answered.length < cells.length || cells.some((c) => c.truncated),
  };
}

export interface SeaHour {
  readonly timeUtc: string | null;
  readonly waveM: number | null;
  readonly windKn: number | null;
  readonly visibilityNm: number | null;
  /** Where the waves and the wind come from, degrees. */
  readonly waveFrom: number | null;
  readonly wavePeriodS: number | null;
  readonly windFrom: number | null;
}

export interface PortSea {
  readonly now: SeaHour;
  readonly hours: readonly SeaHour[];
  readonly source: string | null;
  readonly at: string | null;
}

const seaHour = (raw: unknown): SeaHour => {
  const o = obj(raw) ?? {};
  return { timeUtc: text(o.timeUtc), waveM: num(o.waveHeightM), windKn: num(o.windKn), visibilityNm: num(o.visibilityNm), waveFrom: num(o.waveFromDeg), wavePeriodS: num(o.wavePeriodS), windFrom: num(o.windFromDeg) };
};

export function parseSea(body: unknown): PortSea | null {
  const o = obj(body);
  if (!o || o.ok !== true) return null;
  const now = seaHour(o.current);
  const hours = list(o.hourly).map(seaHour);
  if (now.waveM === null && now.windKn === null && hours.length === 0) return null;
  const evidence = obj(o.evidence);
  return { now, hours, source: text(evidence?.model_name) ?? text(o.attribution), at: text(o.fetchedAtUtc) };
}

/** The hour a day after the first one, or `null` when the forecast does not reach that far. */
export const dayLater = (sea: PortSea | null): SeaHour | null => sea?.hours[24] ?? null;

export interface NamedBody {
  readonly name: string;
  readonly url: string | null;
}

export interface EntryDocument {
  readonly id: string;
  readonly title: { readonly tr: string; readonly en: string };
  readonly basis: string | null;
  readonly url: string | null;
  readonly status: string;
}

export interface PortEntry {
  readonly authority: NamedBody | null;
  readonly psc: NamedBody | null;
  /** `null` when no ship was named: what a port asks for depends on the ship. */
  readonly required: number | null;
  readonly conditional: number | null;
  readonly documents: readonly EntryDocument[];
  readonly at: string | null;
}

const named = (v: unknown): NamedBody | null => {
  const o = obj(v);
  const name = text(o?.name);
  return name ? { name, url: webUrl(o?.url) } : null;
};

export function parseRequirements(body: unknown): PortEntry | null {
  const o = obj(body);
  if (!o || o.ok !== true) return null;
  const port = obj(o.port);
  const summary = obj(o.summary);
  return {
    authority: named(port?.authority),
    psc: named(port?.pscRegime),
    required: num(summary?.required),
    conditional: num(summary?.conditional),
    documents: list(o.requirements).flatMap((r) => {
      const id = text(r.id);
      const title = obj(r.title);
      const en = text(title?.en);
      return id && en ? [{ id, title: { en, tr: text(title?.tr) ?? en }, basis: text(r.basis), url: webUrl(r.sourceUrl), status: text(r.status) ?? 'unknown' }] : [];
    }),
    at: text(o.fetchedAtUtc),
  };
}

export interface CompanyRecord extends NamedBody {
  readonly id: string;
  readonly verified: boolean;
}

export interface PortAgents {
  readonly agents: readonly CompanyRecord[];
  readonly authorities: readonly CompanyRecord[];
  /** How many of the agents are confirmed by two independent kinds of evidence. */
  readonly verified: number;
  readonly at: string | null;
}

/** Registers keep companies that are being closed; those go to the end of the list. */
const CLOSING = /in liquidat|liquidation|tasfiye|υπό εκκαθάριση/i;

export function parseAgents(body: unknown): PortAgents | null {
  const o = obj(body);
  if (!o || o.ok !== true || !Array.isArray(o.entities)) return null;
  const rows = list(o.entities).flatMap((e) => {
    const name = text(e.name);
    if (!name) return [];
    return [{
      id: text(e.id) ?? name,
      kind: text(e.kind),
      name,
      url: webUrl(e.website) ?? webUrl(list(e.evidence)[0]?.source_url),
      verified: obj(e.verdict)?.verified === true,
    }];
  });
  const rank = (r: CompanyRecord) => (r.verified ? 0 : CLOSING.test(r.name) ? 2 : 1);
  const agents = rows.filter((r) => r.kind === 'agent').sort((a, b) => rank(a) - rank(b));
  return {
    agents,
    authorities: rows.filter((r) => r.kind === 'authority'),
    verified: agents.filter((a) => a.verified).length,
    at: text(o.fetched_at),
  };
}

export interface PortActivity {
  readonly covered: boolean;
  readonly calls7d: number | null;
  readonly calls30d: number | null;
  readonly at: string | null;
}

export function parseActivity(body: unknown): PortActivity | null {
  const o = obj(body);
  if (!o || o.ok !== true) return null;
  const a = obj(o.activity);
  return {
    covered: o.covered === true,
    calls7d: num(a?.avg7dCalls) ?? num(a?.calls_7d_avg),
    calls30d: num(a?.avg30dCalls) ?? num(a?.calls_30d_avg),
    at: text(o.fetched_at),
  };
}

export interface NearStrait {
  readonly name: string;
  readonly lat: number;
  readonly lon: number;
  /** Ships a day over the last week (IMF PortWatch estimate). */
  readonly daily: number | null;
}

export function parseStraits(body: unknown): readonly NearStrait[] | null {
  const o = obj(body);
  if (!o || o.ok !== true || !Array.isArray(o.chokepoints)) return null;
  return list(o.chokepoints).flatMap((c) => {
    const name = text(c.name_en) ?? text(c.name);
    const lat = num(c.lat);
    const lon = num(c.lon);
    return name && lat !== null && lon !== null ? [{ name, lat, lon, daily: num(c.avg7d) }] : [];
  });
}

export function nearestStrait(straits: readonly NearStrait[], port: { lat: number; lon: number }): (NearStrait & { readonly nm: number }) | null {
  let best: (NearStrait & { nm: number }) | null = null;
  for (const s of straits) {
    const nm = haversineNm(port.lat, port.lon, s.lat, s.lon);
    if (!best || nm < best.nm) best = { ...s, nm };
  }
  return best;
}

export interface PortWarning {
  readonly id: string;
  readonly title: string;
  readonly body: string | null;
  readonly url: string | null;
  readonly points: ReadonlyArray<{ readonly lat: number; readonly lon: number }>;
}

export interface PortWarnings {
  readonly count: number;
  /** One of the publishers did not answer: there may be more. */
  readonly partial: boolean;
  readonly items: readonly PortWarning[];
  readonly at: string | null;
}

export function parseWarnings(body: unknown): PortWarnings | null {
  const o = obj(body);
  if (!o || o.ok !== true || o.completeness === 'unknown' || !Array.isArray(o.warnings)) return null;
  const items = list(o.warnings).flatMap((w, i) => {
    const title = text(w.title) ?? text(w.number);
    if (!title) return [];
    return [{
      id: text(w.id) ?? `${title}-${i}`,
      title,
      body: text(w.rawText),
      url: webUrl(w.rawTextUrl),
      points: list(w.positions).flatMap((p) => {
        const lat = num(p.lat);
        const lon = num(p.lon);
        return lat !== null && lon !== null ? [{ lat, lon }] : [];
      }),
    }];
  });
  return { count: num(o.count) ?? items.length, partial: o.partial === true, items, at: text(o.observed_at) ?? text(o.fetched_at) };
}
