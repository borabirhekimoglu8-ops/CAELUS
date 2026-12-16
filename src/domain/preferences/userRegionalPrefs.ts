/**
 * CAELUS Task 11 PR 6 — Unified User Regional Preferences (`units`, `timeZone`, `currency`).
 *
 * Unifies with `portLocaleUnits.ts` (`caelus_unit_prefs_v1` & offline CC0 `tz-lookup`)
 * while keeping the entry bundle lean (dynamically loading `tz-lookup` only when
 * `ship_port` time zone mode is selected; synchronous maritime Zone Description fallback).
 *
 * Zero-Fake-FX Guarantee:
 *   Currency conversion ONLY uses real European Central Bank reference rates retrieved
 *   from same-origin `GET /api/v1/market/gazette` (or the last cached real ECB snapshot).
 *   When no live ECB rate is available, the original EUR amount is formatted explicitly
 *   as EUR — exchange rates are never invented.
 */
import type { CaelusLocale } from '../../i18n';
import type {
  CurrencyCode,
  DepthUnit,
  DistanceUnit,
  SpeedUnit,
  TempUnit,
  UserUnitPrefs,
} from '../ports/portLocaleUnits';
import type { TimeZoneMode, UnitSystemPreset } from '../mobile/mobileBridgeCopy';

const INTL_BY_LOCALE: Record<CaelusLocale, string> = {
  tr: 'tr-TR',
  en: 'en-US',
  el: 'el-GR',
  fr: 'fr-FR',
};

function intlForLocale(locale: CaelusLocale): string {
  return INTL_BY_LOCALE[locale] ?? 'en-US';
}

export const REGIONAL_PREFS_STORAGE_KEY = 'caelus_regional_prefs_v1';
export const UNIT_PREFS_STORAGE_KEY = 'caelus_unit_prefs_v1';
export const LIVE_ECB_FX_STORAGE_KEY = 'caelus_live_ecb_fx_v1';
export const REGIONAL_PREFS_CHANGE_EVENT = 'caelus:regional-prefs-change';

export interface UserRegionalPrefs {
  readonly unitPreset: UnitSystemPreset;
  readonly distance: DistanceUnit;
  readonly speed: SpeedUnit;
  readonly depth: DepthUnit;
  readonly temp: TempUnit;
  readonly timeZoneMode: TimeZoneMode;
  readonly currency: CurrencyCode;
}

export interface LiveEcbFxSnapshot {
  readonly base: 'EUR';
  readonly date: string;
  readonly rates: Readonly<Partial<Record<CurrencyCode, number>>>;
  readonly sourceUrl: string;
}

export const DEFAULT_REGIONAL_PREFS: UserRegionalPrefs = {
  unitPreset: 'nautical',
  distance: 'nm',
  speed: 'kn',
  depth: 'm',
  temp: 'C',
  timeZoneMode: 'utc',
  currency: 'EUR',
};

export function unitPresetToUnits(
  preset: UnitSystemPreset
): Pick<UserUnitPrefs, 'distance' | 'speed' | 'depth' | 'temp'> {
  if (preset === 'metric') {
    return { distance: 'km', speed: 'kmh', depth: 'm', temp: 'C' };
  }
  if (preset === 'imperial_depth') {
    return { distance: 'nm', speed: 'kn', depth: 'ft', temp: 'F' };
  }
  return { distance: 'nm', speed: 'kn', depth: 'm', temp: 'C' };
}

export function inferUnitPreset(
  units: Pick<UserUnitPrefs, 'distance' | 'speed' | 'depth' | 'temp'>
): UnitSystemPreset {
  if (units.distance === 'km' || units.speed === 'kmh') return 'metric';
  if (units.depth === 'ft' || units.temp === 'F') return 'imperial_depth';
  return 'nautical';
}

function normalizeCurrency(raw: unknown): CurrencyCode {
  return raw === 'USD' || raw === 'EUR' || raw === 'GBP' || raw === 'TRY' ? raw : 'EUR';
}

function normalizeTimeZoneMode(raw: unknown): TimeZoneMode {
  return raw === 'local' || raw === 'ship_port' ? raw : 'utc';
}

function parseUnitRecord(raw: string): Partial<UserUnitPrefs> {
  try {
    return JSON.parse(raw) as Partial<UserUnitPrefs>;
  } catch {
    return {};
  }
}

export function readUserRegionalPrefs(
  storage?: Pick<Storage, 'getItem'> | null
): UserRegionalPrefs {
  try {
    const st = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    const raw = st?.getItem(REGIONAL_PREFS_STORAGE_KEY);
    if (!raw) {
      const unitRaw = st?.getItem(UNIT_PREFS_STORAGE_KEY);
      if (unitRaw) {
        const u = parseUnitRecord(unitRaw);
        const distance: DistanceUnit = u.distance === 'km' ? 'km' : 'nm';
        const speed: SpeedUnit = u.speed === 'ms' || u.speed === 'kmh' ? u.speed : 'kn';
        const depth: DepthUnit = u.depth === 'ft' ? 'ft' : 'm';
        const temp: TempUnit = u.temp === 'F' ? 'F' : 'C';
        return {
          unitPreset: inferUnitPreset({ distance, speed, depth, temp }),
          distance,
          speed,
          depth,
          temp,
          timeZoneMode: 'utc',
          currency: normalizeCurrency(u.currency),
        };
      }
      return DEFAULT_REGIONAL_PREFS;
    }
    const p = JSON.parse(raw) as Partial<UserRegionalPrefs>;
    const distance: DistanceUnit = p.distance === 'km' ? 'km' : 'nm';
    const speed: SpeedUnit = p.speed === 'ms' || p.speed === 'kmh' ? p.speed : 'kn';
    const depth: DepthUnit = p.depth === 'ft' ? 'ft' : 'm';
    const temp: TempUnit = p.temp === 'F' ? 'F' : 'C';
    const unitPreset: UnitSystemPreset =
      p.unitPreset === 'metric' || p.unitPreset === 'imperial_depth' || p.unitPreset === 'nautical'
        ? p.unitPreset
        : inferUnitPreset({ distance, speed, depth, temp });
    return {
      unitPreset,
      distance,
      speed,
      depth,
      temp,
      timeZoneMode: normalizeTimeZoneMode(p.timeZoneMode),
      currency: normalizeCurrency(p.currency),
    };
  } catch {
    return DEFAULT_REGIONAL_PREFS;
  }
}

export function writeUserRegionalPrefs(
  patch: Partial<UserRegionalPrefs>,
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
): UserRegionalPrefs {
  const current = readUserRegionalPrefs(storage);
  const presetUnits = patch.unitPreset ? unitPresetToUnits(patch.unitPreset) : null;
  const mergedUnits = {
    distance: patch.distance ?? presetUnits?.distance ?? current.distance,
    speed: patch.speed ?? presetUnits?.speed ?? current.speed,
    depth: patch.depth ?? presetUnits?.depth ?? current.depth,
    temp: patch.temp ?? presetUnits?.temp ?? current.temp,
  };
  const next: UserRegionalPrefs = {
    unitPreset: patch.unitPreset ?? inferUnitPreset(mergedUnits),
    distance: mergedUnits.distance,
    speed: mergedUnits.speed,
    depth: mergedUnits.depth,
    temp: mergedUnits.temp,
    timeZoneMode: patch.timeZoneMode ? normalizeTimeZoneMode(patch.timeZoneMode) : current.timeZoneMode,
    currency: patch.currency ? normalizeCurrency(patch.currency) : current.currency,
  };

  try {
    const st = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    st?.setItem(REGIONAL_PREFS_STORAGE_KEY, JSON.stringify(next));
    st?.setItem(
      UNIT_PREFS_STORAGE_KEY,
      JSON.stringify({
        distance: next.distance,
        speed: next.speed,
        depth: next.depth,
        temp: next.temp,
        currency: next.currency,
      })
    );
  } catch {
    // ignore storage quota errors
  }

  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent<UserRegionalPrefs>(REGIONAL_PREFS_CHANGE_EVENT, { detail: next }));
  }

  return next;
}

export function readCachedEcbFx(
  storage?: Pick<Storage, 'getItem'> | null
): LiveEcbFxSnapshot | null {
  try {
    const st = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    const raw = st?.getItem(LIVE_ECB_FX_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LiveEcbFxSnapshot>;
    if (
      parsed &&
      parsed.base === 'EUR' &&
      typeof parsed.date === 'string' &&
      parsed.date.length >= 8 &&
      parsed.rates &&
      typeof parsed.rates === 'object'
    ) {
      return {
        base: 'EUR',
        date: parsed.date,
        rates: { EUR: 1, ...parsed.rates },
        sourceUrl: typeof parsed.sourceUrl === 'string' ? parsed.sourceUrl : '/api/v1/market/gazette',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeCachedEcbFx(
  snapshot: LiveEcbFxSnapshot,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  try {
    const st = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    st?.setItem(LIVE_ECB_FX_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage errors
  }
}

let inFlightFxPromise: Promise<LiveEcbFxSnapshot | null> | null = null;

/**
 * Fetches live ECB reference rates from same-origin `/api/v1/market/gazette` once per session.
 * Never makes an external browser request and never invents fallback exchange rates.
 */
export async function fetchAndCacheLiveEcbFx(
  fetchImpl?: typeof fetch
): Promise<LiveEcbFxSnapshot | null> {
  if (!fetchImpl) {
    if (
      typeof fetch !== 'function' ||
      (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))
    ) {
      return readCachedEcbFx();
    }
    if (inFlightFxPromise) return inFlightFxPromise;
  }

  const doFetch = async (): Promise<LiveEcbFxSnapshot | null> => {
    try {
      const fn = fetchImpl ?? fetch;
      const res = await fn('/api/v1/market/gazette', {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return readCachedEcbFx();
      const body = (await res.json()) as {
        fx?: {
          base?: string;
          date?: string;
          pairs?: Array<{ code?: string; rate?: number }>;
          source_url?: string;
        } | null;
      };
      const fx = body?.fx;
      if (!fx || fx.base !== 'EUR' || !fx.date || !Array.isArray(fx.pairs)) {
        return readCachedEcbFx();
      }
      const rates: Partial<Record<CurrencyCode, number>> = { EUR: 1 };
      for (const pair of fx.pairs) {
        if (
          (pair.code === 'USD' || pair.code === 'TRY' || pair.code === 'GBP') &&
          typeof pair.rate === 'number' &&
          Number.isFinite(pair.rate) &&
          pair.rate > 0
        ) {
          rates[pair.code] = pair.rate;
        }
      }
      const snapshot: LiveEcbFxSnapshot = {
        base: 'EUR',
        date: fx.date,
        rates,
        sourceUrl: fx.source_url ?? '/api/v1/market/gazette',
      };
      writeCachedEcbFx(snapshot);
      return snapshot;
    } catch {
      return readCachedEcbFx();
    } finally {
      if (!fetchImpl) inFlightFxPromise = null;
    }
  };

  if (!fetchImpl) {
    inFlightFxPromise = doFetch();
    return inFlightFxPromise;
  }
  return doFetch();
}

export interface FormattedCurrencyResult {
  readonly formatted: string;
  readonly currencyUsed: CurrencyCode;
  readonly converted: boolean;
  readonly rateDate: string | null;
}

/**
 * Formats an EUR-denominated figure in the user's preferred currency when a real ECB rate
 * is available; otherwise formats honestly in EUR without inventing any static exchange rate.
 */
export function formatUserCurrencyFromEur(
  amountEur: number | null | undefined,
  preferredCurrency: CurrencyCode,
  locale: CaelusLocale,
  fx: LiveEcbFxSnapshot | null,
  maximumFractionDigits = 0
): FormattedCurrencyResult {
  if (amountEur === null || amountEur === undefined || !Number.isFinite(amountEur)) {
    return { formatted: '—', currencyUsed: 'EUR', converted: false, rateDate: null };
  }
  const intlLocale = intlForLocale(locale);
  if (preferredCurrency === 'EUR') {
    return {
      formatted: new Intl.NumberFormat(intlLocale, {
        style: 'currency',
        currency: 'EUR',
        maximumFractionDigits,
      }).format(amountEur),
      currencyUsed: 'EUR',
      converted: false,
      rateDate: null,
    };
  }
  const rate = fx?.rates[preferredCurrency];
  if (typeof rate === 'number' && Number.isFinite(rate) && rate > 0) {
    return {
      formatted: new Intl.NumberFormat(intlLocale, {
        style: 'currency',
        currency: preferredCurrency,
        maximumFractionDigits,
      }).format(amountEur * rate),
      currencyUsed: preferredCurrency,
      converted: true,
      rateDate: fx?.date ?? null,
    };
  }
  // Honest fallback: no live/cached ECB rate available -> stay in original EUR, zero invented FX
  return {
    formatted: new Intl.NumberFormat(intlLocale, {
      style: 'currency',
      currency: 'EUR',
      maximumFractionDigits,
    }).format(amountEur),
    currencyUsed: 'EUR',
    converted: false,
    rateDate: null,
  };
}

export function formatUserDistance(nm: number | null | undefined, prefs: Pick<UserRegionalPrefs, 'distance'>): string {
  if (nm === null || nm === undefined || !Number.isFinite(nm)) return '—';
  if (prefs.distance === 'km') return `${(nm * 1.852).toFixed(1)} km`;
  return `${nm.toFixed(1)} nm`;
}

export function formatUserSpeed(kn: number | null | undefined, prefs: Pick<UserRegionalPrefs, 'speed'>): string {
  if (kn === null || kn === undefined || !Number.isFinite(kn)) return '—';
  if (prefs.speed === 'ms') return `${(kn * 0.514444).toFixed(1)} m/s`;
  if (prefs.speed === 'kmh') return `${(kn * 1.852).toFixed(1)} km/h`;
  return `${kn.toFixed(1)} kn`;
}

export function formatUserDepth(meters: number | null | undefined, prefs: Pick<UserRegionalPrefs, 'depth'>): string {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) return '—';
  if (prefs.depth === 'ft') return `${(meters * 3.28084).toFixed(1)} ft`;
  return `${meters.toFixed(1)} m`;
}

export function formatUserTemp(celsius: number | null | undefined, prefs: Pick<UserRegionalPrefs, 'temp'>): string {
  if (celsius === null || celsius === undefined || !Number.isFinite(celsius)) return '—';
  if (prefs.temp === 'F') return `${((celsius * 9) / 5 + 32).toFixed(1)} °F`;
  return `${celsius.toFixed(1)} °C`;
}

export interface UserTimeZoneCoords {
  readonly lat?: number | null;
  readonly lon?: number | null;
  readonly ianaOverride?: string | null;
}

const ianaCoordCache = new Map<string, string>();
let tzLookupResolver: ((lat: number, lon: number) => string | null) | null = null;

function coordCacheKey(lat: number, lon: number): string {
  return `${lat.toFixed(2)},${lon.toFixed(2)}`;
}

/**
 * Lazily loads the offline CC0 `tz-lookup` database via `portLocaleUnits.ts` (separate Vite chunk)
 * so exact IANA time zones resolve without adding `tz-lookup` to the synchronous entry bundle.
 */
export async function resolveShipPortIanaAsync(
  lat: number | null | undefined,
  lon: number | null | undefined
): Promise<string | null> {
  if (
    typeof lat !== 'number' ||
    typeof lon !== 'number' ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon)
  ) {
    return null;
  }
  const key = coordCacheKey(lat, lon);
  const cached = ianaCoordCache.get(key);
  if (cached) return cached;
  try {
    const mod = await import('../ports/portLocaleUnits');
    tzLookupResolver = (la, lo) => mod.resolvePortTimeZone(la, lo)?.iana ?? null;
    const iana = tzLookupResolver(lat, lon);
    if (iana) ianaCoordCache.set(key, iana);
    return iana;
  } catch {
    return null;
  }
}

/**
 * Standard maritime Zone Description (ZD = round(lon / 15)) fallback for immediate synchronous
 * formatting before lazy IANA resolution completes.
 */
export function resolveMaritimeZoneFromCoords(
  coords?: UserTimeZoneCoords | null
): { readonly timeZone: string; readonly label: string } | null {
  if (!coords) return null;
  if (coords.ianaOverride) {
    return { timeZone: coords.ianaOverride, label: coords.ianaOverride };
  }
  if (
    typeof coords.lat !== 'number' ||
    typeof coords.lon !== 'number' ||
    !Number.isFinite(coords.lat) ||
    !Number.isFinite(coords.lon)
  ) {
    return null;
  }
  const key = coordCacheKey(coords.lat, coords.lon);
  const cachedIana = ianaCoordCache.get(key) ?? (tzLookupResolver ? tzLookupResolver(coords.lat, coords.lon) : null);
  if (cachedIana) {
    ianaCoordCache.set(key, cachedIana);
    return { timeZone: cachedIana, label: cachedIana };
  }
  const offsetHours = Math.max(-12, Math.min(12, Math.round(coords.lon / 15)));
  if (offsetHours === 0) {
    return { timeZone: 'UTC', label: 'UTC' };
  }
  // POSIX Etc/GMT sign is inverted: UTC+3 == Etc/GMT-3
  const etcZone = offsetHours > 0 ? `Etc/GMT-${offsetHours}` : `Etc/GMT+${Math.abs(offsetHours)}`;
  const signLabel = offsetHours > 0 ? `UTC+${offsetHours}` : `UTC${offsetHours}`;
  return { timeZone: etcZone, label: signLabel };
}

/**
 * Formats an ISO timestamp according to the user's time zone preference:
 *   - `utc`: UTC
 *   - `local`: Device/browser IANA timezone
 *   - `ship_port`: Ship/port IANA timezone (or maritime Zone Description fallback)
 */
export function formatUserTimestamp(
  isoUtc: string | null | undefined,
  locale: CaelusLocale,
  mode: TimeZoneMode,
  coords?: UserTimeZoneCoords | null
): string {
  if (!isoUtc) return '—';
  const ts = Date.parse(isoUtc);
  if (!Number.isFinite(ts)) return '—';
  const date = new Date(ts);
  const intlLocale = intlForLocale(locale);

  if (mode === 'ship_port') {
    const resolved = resolveMaritimeZoneFromCoords(coords);
    if (resolved) {
      try {
        const formatted = new Intl.DateTimeFormat(intlLocale, {
          timeZone: resolved.timeZone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).format(date);
        const offsetPart =
          new Intl.DateTimeFormat('en-US', {
            timeZone: resolved.timeZone,
            timeZoneName: 'shortOffset',
          })
            .formatToParts(date)
            .find((p) => p.type === 'timeZoneName')?.value ?? resolved.label;
        return `${formatted} ${offsetPart.replace('GMT', 'UTC')}`;
      } catch {
        // fall through to UTC
      }
    }
  }

  if (mode === 'local') {
    try {
      const formatted = new Intl.DateTimeFormat(intlLocale, {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(date);
      const offsetPart =
        new Intl.DateTimeFormat('en-US', { timeZoneName: 'shortOffset' })
          .formatToParts(date)
          .find((p) => p.type === 'timeZoneName')?.value ?? 'LOCAL';
      return `${formatted} ${offsetPart.replace('GMT', 'UTC')}`;
    } catch {
      // fall through to UTC
    }
  }

  const utcFormatted = new Intl.DateTimeFormat(intlLocale, {
    timeZone: 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
  return `${utcFormatted} UTC`;
}

export function formatClockForTimeZone(
  now: Date,
  locale: CaelusLocale,
  mode: TimeZoneMode,
  coords?: UserTimeZoneCoords | null
): { readonly timeText: string; readonly zoneLabel: string } {
  const intlLocale = intlForLocale(locale);
  if (mode === 'ship_port') {
    const resolved = resolveMaritimeZoneFromCoords(coords);
    if (resolved) {
      try {
        const timeText = new Intl.DateTimeFormat(intlLocale, {
          timeZone: resolved.timeZone,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        }).format(now);
        const offsetPart =
          new Intl.DateTimeFormat('en-US', {
            timeZone: resolved.timeZone,
            timeZoneName: 'shortOffset',
          })
            .formatToParts(now)
            .find((p) => p.type === 'timeZoneName')?.value ?? resolved.label;
        const zoneSuffix = resolved.label.includes('/') ? ` (${resolved.label})` : '';
        return { timeText, zoneLabel: `${offsetPart.replace('GMT', 'UTC')}${zoneSuffix}` };
      } catch {
        // fallback to UTC
      }
    }
  }
  if (mode === 'local') {
    try {
      const timeText = new Intl.DateTimeFormat(intlLocale, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(now);
      const offsetPart =
        new Intl.DateTimeFormat('en-US', { timeZoneName: 'shortOffset' })
          .formatToParts(now)
          .find((p) => p.type === 'timeZoneName')?.value ?? 'LOCAL';
      return { timeText, zoneLabel: offsetPart.replace('GMT', 'UTC') };
    } catch {
      // fallback to UTC
    }
  }
  const timeText = new Intl.DateTimeFormat(intlLocale, {
    timeZone: 'UTC',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now);
  return { timeText, zoneLabel: 'UTC' };
}
