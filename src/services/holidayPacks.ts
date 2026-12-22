/** Per-country holiday calendars written by `scripts/build-holidays-pack.ts`, read on demand. */

import { isHolidayCalendarCheck, type HolidayCalendarCheck } from '../domain/holidayCalendarCheck';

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

/** The last daily check of the calendar's version; null when it cannot be read. */
export async function loadHolidayCalendarCheck(): Promise<HolidayCalendarCheck | null> {
  try {
    const res = await fetch('/api/v1/holidays/source');
    const body = res.ok ? ((await res.json()) as { check?: unknown } | null) : null;
    return isHolidayCalendarCheck(body?.check) ? body.check : null;
  } catch {
    return null;
  }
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

/** Calendar version and the countries it covers; null when the list cannot be read. */
export async function loadHolidayIndex(): Promise<Pick<HolidayPackIndex, 'source' | 'countries'> | null> {
  try {
    const res = await fetch('/data/holidays/index.json');
    const body = res.ok ? ((await res.json()) as Partial<HolidayPackIndex> | null) : null;
    if (!isText(body?.source) || !Array.isArray(body.countries)) return null;
    return { source: body.source, countries: body.countries.filter((c) => /^[A-Z]{2}$/.test(String(c))) };
  } catch {
    return null;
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
