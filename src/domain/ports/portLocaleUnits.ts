/**
 * Offline IANA time zone resolution from coordinates (via CC0-1.0 `tz-lookup`)
 * and user-preferred maritime unit conversions (`nm`/`km`, `kn`/`m/s`/`km/h`, `m`/`ft`, `°C`/`°F`, currency).
 */
import tzlookup from 'tz-lookup';

export type DistanceUnit = 'nm' | 'km';
export type SpeedUnit = 'kn' | 'ms' | 'kmh';
export type DepthUnit = 'm' | 'ft';
export type TempUnit = 'C' | 'F';
export type CurrencyCode = 'USD' | 'EUR' | 'TRY' | 'GBP';

export interface UserUnitPrefs {
  distance: DistanceUnit;
  speed: SpeedUnit;
  depth: DepthUnit;
  temp: TempUnit;
  currency: CurrencyCode;
}

export const DEFAULT_UNIT_PREFS: UserUnitPrefs = {
  distance: 'nm',
  speed: 'kn',
  depth: 'm',
  temp: 'C',
  currency: 'USD',
};

const STORAGE_KEY = 'caelus_unit_prefs_v1';

export function loadUnitPrefs(): UserUnitPrefs {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return DEFAULT_UNIT_PREFS;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_UNIT_PREFS;
    const p = JSON.parse(raw) as Partial<UserUnitPrefs>;
    return {
      distance: p.distance === 'km' ? 'km' : 'nm',
      speed: p.speed === 'ms' || p.speed === 'kmh' ? p.speed : 'kn',
      depth: p.depth === 'ft' ? 'ft' : 'm',
      temp: p.temp === 'F' ? 'F' : 'C',
      currency: p.currency === 'EUR' || p.currency === 'TRY' || p.currency === 'GBP' ? p.currency : 'USD',
    };
  } catch {
    return DEFAULT_UNIT_PREFS;
  }
}

export function saveUnitPrefs(prefs: UserUnitPrefs): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    }
  } catch {
    // ignore storage quota errors
  }
}

export interface PortTimeZoneInfo {
  iana: string;
  localTimeFormatted: string;
  utcOffsetLabel: string;
}

export function resolvePortTimeZone(
  lat: number | null | undefined,
  lon: number | null | undefined,
  now: Date = new Date(),
  locale = 'en-GB'
): PortTimeZoneInfo | null {
  if (
    typeof lat !== 'number' ||
    typeof lon !== 'number' ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return null;
  }
  try {
    const iana = tzlookup(lat, lon);
    if (!iana) return null;
    const localTimeFormatted = new Intl.DateTimeFormat(locale, {
      timeZone: iana,
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: 'short',
      hour12: false,
    }).format(now);
    const offsetPart =
      new Intl.DateTimeFormat('en-US', {
        timeZone: iana,
        timeZoneName: 'shortOffset',
      })
        .formatToParts(now)
        .find((p) => p.type === 'timeZoneName')?.value ?? 'UTC';
    return {
      iana,
      localTimeFormatted,
      utcOffsetLabel: offsetPart.replace('GMT', 'UTC'),
    };
  } catch {
    return null;
  }
}

export function formatDistance(nm: number, unit: DistanceUnit): string {
  if (unit === 'km') return `${(nm * 1.852).toFixed(1)} km`;
  return `${nm.toFixed(1)} nm`;
}

export function formatSpeed(kn: number, unit: SpeedUnit): string {
  if (unit === 'ms') return `${(kn * 0.514444).toFixed(1)} m/s`;
  if (unit === 'kmh') return `${(kn * 1.852).toFixed(1)} km/h`;
  return `${kn.toFixed(1)} kn`;
}

export function formatDepth(meters: number, unit: DepthUnit): string {
  if (unit === 'ft') return `${(meters * 3.28084).toFixed(1)} ft`;
  return `${meters.toFixed(1)} m`;
}

export function formatTemp(celsius: number, unit: TempUnit): string {
  if (unit === 'F') return `${((celsius * 9) / 5 + 32).toFixed(1)} °F`;
  return `${celsius.toFixed(1)} °C`;
}

export function formatDepthBandForUnit(rangeM: string, unit: DepthUnit): string {
  if (unit === 'm') return rangeM;
  // Convert depth ranges like "14.0 – 15.2 m" or "14.0 - 15.2 m" as well as single values "23.2 m"
  const rangeConverted = rangeM.replace(
    /(\d+(?:\.\d+)?)\s*([–—-])\s*(\d+(?:\.\d+)?)\s*m\b/g,
    (_, loStr, dash, hiStr) => {
      const lo = Number(loStr);
      const hi = Number(hiStr);
      if (!Number.isFinite(lo) || !Number.isFinite(hi)) return `${loStr} ${dash} ${hiStr} m`;
      return `${(lo * 3.28084).toFixed(1)} ${dash} ${(hi * 3.28084).toFixed(1)} ft`;
    }
  );
  return rangeConverted.replace(/(\d+(?:\.\d+)?)\s*m\b/g, (_, numStr) => {
    const m = Number(numStr);
    return Number.isFinite(m) ? `${(m * 3.28084).toFixed(1)} ft` : `${numStr} m`;
  });
}
