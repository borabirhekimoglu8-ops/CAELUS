/**
 * Real sea state for a position, and the ship motion it causes.
 *
 * Data: CAELUS self-hosted Open-Meteo (synced from keyless AWS Open Data `s3://openmeteo`,
 * CC BY 4.0 — NOAA GFS/WaveWatch III + ECMWF IFS/WAM), hourly fallback tiles, and last cached
 * observations. Every value is nullable: a value the model does not give stays null and is shown
 * as unknown, nothing is filled in.
 *
 * Motion: linear (Airy) wave theory. Deep-water wave length from the period, wave slope from height
 * and length, then the part of that slope a hull of the given length and beam follows when meeting
 * the waves at the given angle, at the encounter period for its speed. This is a rule estimate for
 * the animation, not a seakeeping calculation: it has no GM, roll damping or resonance.
 */

export const DEFAULT_SELFHOST_WEATHER_ORIGIN = 'https://wx.caelusmaritime.dev';
export const WEATHER_ATTRIBUTION =
  'Weather data by Open-Meteo.com (CC BY 4.0), ECMWF (CC BY 4.0) & NOAA NCEP (Public Domain)';

export type WeatherSourcePath = 'self-host' | 'fallback' | 'cache';
export type WeatherTrustDot = 'green' | 'amber' | 'grey';

export interface WeatherEvidenceMeta {
  model_name: string;
  model_run_utc: string;
  valid_utc: string;
  fetched_utc: string;
  source_path: WeatherSourcePath;
  trust_dot: WeatherTrustDot;
  attribution: string;
  source_url: string;
  /** Only when the wave comes from a grid cell of the open sea: how far its middle lies from the point. */
  wave_cell?: { lat: number; lon: number; distance_nm: number };
}

export interface SeaStateSample {
  timeUtc: string;
  waveHeightM: number | null;
  waveFromDeg: number | null;
  wavePeriodS: number | null;
  swellHeightM: number | null;
  swellFromDeg: number | null;
  swellPeriodS: number | null;
  windWaveHeightM: number | null;
  windKn: number | null;
  windFromDeg: number | null;
  gustKn: number | null;
  visibilityNm: number | null;
  weatherCode: number | null;
  seaTempC: number | null;
  airTempC: number | null;
  currentKn: number | null;
  currentToDeg: number | null;
}

export interface SeaStateSeries {
  lat: number;
  lon: number;
  current: SeaStateSample | null;
  hourly: SeaStateSample[];
}

type Num = number | null | undefined;
interface OmBlock {
  time?: string | string[];
  [k: string]: unknown;
}
export interface OpenMeteoMarineJson {
  latitude?: number;
  longitude?: number;
  current?: OmBlock;
  hourly?: OmBlock;
}
export type OpenMeteoForecastJson = OpenMeteoMarineJson;

const n = (v: unknown, digits = 2): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(digits)) : null;
const KMH_TO_KN = 1 / 1.852;

/** Open-Meteo with timezone=GMT returns "2026-12-10T14:00" (UTC, no zone). */
export function omTimeToIso(t: string): string {
  return /Z$|[+-]\d\d:\d\d$/.test(t) ? new Date(t).toISOString() : new Date(`${t}:00Z`).toISOString();
}

function sampleFrom(marine: OmBlock | undefined, wx: OmBlock | undefined, i: number | null, timeUtc: string): SeaStateSample {
  const get = (b: OmBlock | undefined, key: string): Num => {
    if (!b) return null;
    const v = b[key];
    if (i === null) return typeof v === 'number' ? v : null;
    return Array.isArray(v) ? (v[i] as Num) : null;
  };
  const curKmh = get(marine, 'ocean_current_velocity');
  const visM = get(wx, 'visibility');
  return {
    timeUtc,
    waveHeightM: n(get(marine, 'wave_height')),
    waveFromDeg: n(get(marine, 'wave_direction'), 0),
    wavePeriodS: n(get(marine, 'wave_period'), 1),
    swellHeightM: n(get(marine, 'swell_wave_height')),
    swellFromDeg: n(get(marine, 'swell_wave_direction'), 0),
    swellPeriodS: n(get(marine, 'swell_wave_period'), 1),
    windWaveHeightM: n(get(marine, 'wind_wave_height')),
    windKn: n(get(wx, 'wind_speed_10m'), 1),
    windFromDeg: n(get(wx, 'wind_direction_10m'), 0),
    gustKn: n(get(wx, 'wind_gusts_10m'), 1),
    visibilityNm: typeof visM === 'number' && Number.isFinite(visM) ? Number((visM / 1852).toFixed(1)) : null,
    weatherCode: n(get(wx, 'weather_code'), 0),
    seaTempC: n(get(marine, 'sea_surface_temperature'), 1),
    airTempC: n(get(wx, 'temperature_2m'), 1),
    currentKn: typeof curKmh === 'number' && Number.isFinite(curKmh) ? Number((curKmh * KMH_TO_KN).toFixed(2)) : null,
    currentToDeg: n(get(marine, 'ocean_current_direction'), 0),
  };
}

const hasAny = (s: SeaStateSample) =>
  Object.entries(s).some(([k, v]) => k !== 'timeUtc' && v !== null);

/** Merges the Marine and Forecast answers (either may be missing) into one series. */
export function parseOpenMeteoSeaState(
  lat: number,
  lon: number,
  marine: OpenMeteoMarineJson | null,
  weather: OpenMeteoForecastJson | null
): SeaStateSeries {
  const curTime =
    (typeof marine?.current?.time === 'string' && marine.current.time) ||
    (typeof weather?.current?.time === 'string' && weather.current.time) ||
    null;
  const current = curTime ? sampleFrom(marine?.current, weather?.current, null, omTimeToIso(curTime)) : null;

  const times = new Map<string, { m: number | null; w: number | null }>();
  const mt = Array.isArray(marine?.hourly?.time) ? (marine!.hourly!.time as string[]) : [];
  const wt = Array.isArray(weather?.hourly?.time) ? (weather!.hourly!.time as string[]) : [];
  mt.forEach((t, i) => times.set(omTimeToIso(t), { m: i, w: null }));
  wt.forEach((t, i) => {
    const iso = omTimeToIso(t);
    const row = times.get(iso);
    if (row) row.w = i;
    else times.set(iso, { m: null, w: i });
  });
  const hourly: SeaStateSample[] = [];
  for (const iso of [...times.keys()].sort()) {
    const { m, w } = times.get(iso)!;
    const ms = m === null ? undefined : marine?.hourly;
    const ws = w === null ? undefined : weather?.hourly;
    const a = sampleFrom(ms, undefined, m ?? 0, iso);
    const b = sampleFrom(undefined, ws, w ?? 0, iso);
    const merged: SeaStateSample = { ...a };
    for (const k of Object.keys(b) as Array<keyof SeaStateSample>) {
      if (k !== 'timeUtc' && b[k] !== null) (merged as unknown as Record<string, unknown>)[k] = b[k];
    }
    if (hasAny(merged)) hourly.push(merged);
  }
  return { lat, lon, current: current && hasAny(current) ? current : null, hourly };
}

/** The forecast hour nearest to `isoTime`, if the forecast reaches it (within 90 minutes). */
export function sampleAt(series: SeaStateSeries, isoTime: string): SeaStateSample | null {
  const t = Date.parse(isoTime);
  if (!Number.isFinite(t) || series.hourly.length === 0) return null;
  let best: SeaStateSample | null = null;
  let bestD = Infinity;
  for (const s of series.hourly) {
    const d = Math.abs(Date.parse(s.timeUtc) - t);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return bestD <= 90 * 60 * 1000 ? best : null;
}

export function knotsToBeaufort(kn: number): number {
  const limits = [1, 4, 7, 11, 17, 22, 28, 34, 41, 48, 56, 64];
  const i = limits.findIndex((l) => kn < l);
  return i === -1 ? 12 : i;
}

/** Douglas sea state code from significant wave height. */
export function douglasSeaState(hs: number): number {
  const limits = [0, 0.1, 0.5, 1.25, 2.5, 4, 6, 9, 14];
  const i = limits.findIndex((l) => hs <= l);
  return i === -1 ? 9 : i;
}

export interface WaveMotion {
  rollAmpRad: number;
  pitchAmpRad: number;
  heaveAmpM: number;
  encounterPeriodS: number;
  waveLengthM: number;
  /** Angle between the ship's bow and where the waves come from: 0 head seas, 90 beam, 180 following. */
  relativeWaveDeg: number;
  headingKnown: boolean;
}

const G = 9.80665;

/**
 * Rule estimate of the amplitudes and period of a hull's motion in a measured sea.
 * When the heading is unknown the waves are taken 45° off the bow and `headingKnown` is false.
 */
export function computeWaveMotion(p: {
  waveHeightM: number;
  wavePeriodS: number;
  waveFromDeg: number;
  headingDeg: number | null;
  loaMeters: number;
  beamMeters: number;
  speedKn?: number | null;
}): WaveMotion {
  const hs = Math.max(0, Math.min(16, p.waveHeightM));
  const T = Math.max(1.5, Math.min(25, p.wavePeriodS));
  const L = Math.max(10, p.loaMeters);
  const B = Math.max(3, p.beamMeters);
  const lambda = (G * T * T) / (2 * Math.PI);
  const k = (2 * Math.PI) / lambda;
  const slope = k * (hs / 2);
  const headingKnown = typeof p.headingDeg === 'number' && Number.isFinite(p.headingDeg);
  const rel = headingKnown ? (((p.waveFromDeg - (p.headingDeg as number)) % 360) + 540) % 360 - 180 : 45;
  const mu = (rel * Math.PI) / 180;
  const along = Math.abs(Math.cos(mu));
  const across = Math.abs(Math.sin(mu));
  const att = (x: number) => 1 / Math.sqrt(1 + x * x);

  const pitch = Math.min(0.15, slope * along * att((k * L * along) / 2));
  const roll = Math.min(0.35, slope * across * att((k * B * across) / 2));
  const heave = (hs / 2) * att((k * L * along) / 2) * att((k * B * across) / 2);

  // Encounter frequency: waves travel opposite to where they come from.
  const omega = (2 * Math.PI) / T;
  const v = Math.max(0, Math.min(40, p.speedKn ?? 0)) * 0.514444;
  const omegaE = Math.abs(omega + ((omega * omega) / G) * v * Math.cos(mu));
  const Te = omegaE > 0.05 ? Math.min(40, (2 * Math.PI) / omegaE) : T;

  return {
    rollAmpRad: roll,
    pitchAmpRad: pitch,
    heaveAmpM: heave,
    encounterPeriodS: Number(Te.toFixed(2)),
    waveLengthM: Number(lambda.toFixed(1)),
    relativeWaveDeg: Math.round(Math.abs(rel)),
    headingKnown,
  };
}

/** Attitude at time t for a motion estimate (pitch and heave lag roll by a quarter period). */
export function waveMotionAttitude(m: WaveMotion, timeSec: number): { rollRad: number; pitchRad: number; heaveMeters: number } {
  const w = (2 * Math.PI) / Math.max(1, m.encounterPeriodS);
  return {
    rollRad: m.rollAmpRad * Math.sin(w * timeSec),
    pitchRad: m.pitchAmpRad * Math.cos(w * timeSec),
    heaveMeters: m.heaveAmpM * Math.sin(w * timeSec + Math.PI / 4),
  };
}

export const OPEN_METEO_MARINE_HOURLY =
  'wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_direction,swell_wave_period,wind_wave_height,sea_surface_temperature,ocean_current_velocity,ocean_current_direction';
export const OPEN_METEO_WEATHER_HOURLY = 'wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility,weather_code,temperature_2m';

/**
 * Models the self-host tier syncs (deploy/weather/caelus-weather-sync.service). The router names
 * them explicitly: with Open-Meteo's default best match the self-host answers 200 with empty
 * series, because best match picks models the selective sync does not hold (measured by
 * .github/workflows/weather-selfhost-measure.yml on 2026-12-16).
 */
export const SELFHOST_FORECAST_MODEL = 'ecmwf_ifs025';
export const SELFHOST_MARINE_MODEL = 'ncep_gfswave025';

/** The URLs the router sends to the self-host tier: the shared URLs with the synced models named. */
export function selfHostOpenMeteoUrls(
  lat: number,
  lon: number,
  forecastDays = 8,
  baseOrigin: string = DEFAULT_SELFHOST_WEATHER_ORIGIN
): { marine: string; weather: string } {
  const u = openMeteoUrls(lat, lon, forecastDays, baseOrigin);
  return {
    marine: `${u.marine}&models=${SELFHOST_MARINE_MODEL}`,
    weather: `${u.weather}&models=${SELFHOST_FORECAST_MODEL}`,
  };
}

/** True when an hourly series holds at least one real number in its first `hours` slots. */
export function hasHourlyValues(json: { hourly?: Record<string, unknown> } | null | undefined, key: string, hours = 24): boolean {
  const arr = json?.hourly?.[key];
  return Array.isArray(arr) && arr.slice(0, hours).some((v) => typeof v === 'number' && Number.isFinite(v));
}

export function openMeteoUrls(
  lat: number,
  lon: number,
  forecastDays = 8,
  baseOrigin: string = DEFAULT_SELFHOST_WEATHER_ORIGIN
): { marine: string; weather: string } {
  const origin = baseOrigin.replace(/\/+$/, '');
  const ll = `latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}`;
  return {
    marine: `${origin}/v1/marine?${ll}&current=${OPEN_METEO_MARINE_HOURLY}&hourly=${OPEN_METEO_MARINE_HOURLY}&forecast_days=${forecastDays}&timezone=GMT&cell_selection=sea`,
    weather: `${origin}/v1/forecast?${ll}&current=${OPEN_METEO_WEATHER_HOURLY}&hourly=${OPEN_METEO_WEATHER_HOURLY}&forecast_days=${forecastDays}&timezone=GMT&wind_speed_unit=kn`,
  };
}
