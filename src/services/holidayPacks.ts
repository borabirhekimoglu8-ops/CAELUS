/** Per-country holiday calendars written by `scripts/build-holidays-pack.ts`, read on demand. */

export interface HolidayPackDay {
  date: string;
  /** `own` is the name in the country's language; the others are present only when they differ. */
  names: { own: string; tr?: string; en?: string; el?: string; fr?: string };
  half: boolean;
  /** The calendar follows the sighted moon, so the official date can move. */
  estimated: boolean;
}

export interface HolidayPack {
  country: string;
  years: number[];
  source: string;
  source_url: string;
  license: string;
  days: HolidayPackDay[];
}

export interface HolidayPackIndex {
  source: string;
  years: number[];
  countries: string[];
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

export function isHolidayPack(value: unknown): value is HolidayPack {
  const p = value as Partial<HolidayPack> | null;
  return (
    !!p &&
    typeof p === 'object' &&
    /^[A-Z]{2}$/.test(String(p.country)) &&
    isText(p.source) &&
    isText(p.source_url) &&
    isText(p.license) &&
    Array.isArray(p.years) &&
    p.years.every(Number.isInteger) &&
    Array.isArray(p.days) &&
    p.days.every(
      (d) =>
        /^\d{4}-\d{2}-\d{2}$/.test(String(d?.date)) &&
        isText(d.names?.own) &&
        typeof d.half === 'boolean' &&
        typeof d.estimated === 'boolean'
    )
  );
}

const loaded = new Map<string, HolidayPack>();
const pending = new Map<string, Promise<HolidayPack | null>>();
const prefetched = new Set<string>();

export function peekHolidayPack(country: string): HolidayPack | null {
  return loaded.get(country) ?? null;
}

/** Resolves to null when the calendar cannot be read; the next call tries again. */
export function loadHolidayPack(country: string): Promise<HolidayPack | null> {
  const known = loaded.get(country);
  if (known) return Promise.resolve(known);
  const running = pending.get(country);
  if (running) return running;
  const request = (async () => {
    try {
      const res = await fetch(`/data/holidays/${country}.json`);
      const body: unknown = res.ok ? await res.json() : null;
      if (!isHolidayPack(body) || body.country !== country) return null;
      loaded.set(country, body);
      return body;
    } catch {
      return null;
    } finally {
      pending.delete(country);
    }
  })();
  pending.set(country, request);
  return request;
}

/** Countries that have a calendar; empty when the list cannot be read. */
export async function loadHolidayCountries(): Promise<string[]> {
  try {
    const res = await fetch('/data/holidays/index.json');
    const body = res.ok ? ((await res.json()) as Partial<HolidayPackIndex> | null) : null;
    return Array.isArray(body?.countries) ? body.countries.filter((c) => /^[A-Z]{2}$/.test(String(c))) : [];
  } catch {
    return [];
  }
}

/** For summaries that are computed in one pass: reads what is loaded and asks once for the rest. */
export function peekOrPrefetchHolidayPacks(countries: readonly string[]): HolidayPack[] {
  return countries.flatMap((country) => {
    const pack = peekHolidayPack(country);
    if (pack) return [pack];
    if (!prefetched.has(country)) {
      prefetched.add(country);
      void loadHolidayPack(country);
    }
    return [];
  });
}

export function resetHolidayPacksForTests(): void {
  loaded.clear();
  pending.clear();
  prefetched.clear();
}
