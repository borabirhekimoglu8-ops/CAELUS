// What the sea is drawn from. Every value may be unknown; the drawing then takes a quiet stand-in, which
// shapes the picture only and is never written on the screen.
import { clamp, skyAt, type Sky, type Vec3 } from './sky';

export interface SeaForecast {
  /** Significant wave height in metres. */
  waveM: number | null;
  /** Peak period in seconds. */
  periodS: number | null;
  /** Degrees the waves come from. */
  waveFromDeg: number | null;
  windMs: number | null;
  windFromDeg: number | null;
  /** Cloud cover in percent, low, middle and high. */
  cloud: [number, number, number] | null;
  /** The place and time the light is taken from. Without them it is dusk. */
  place: { lat: number; lon: number } | null;
  timeMs: number | null;
}

export const UNKNOWN_SEA: SeaForecast = {
  waveM: null, periodS: null, waveFromDeg: null, windMs: null, windFromDeg: null, cloud: null, place: null, timeMs: null,
};

/** The sun just under the western horizon. */
const DUSK: Sky = { sun: [-0.94, -0.035, -0.34], moon: [0.3, -0.5, 0.81], moonLit: 0 };

const G = 9.81;
const known = (x: number | null, otherwise: number) => (x !== null && Number.isFinite(x) ? x : otherwise);

/** A JONSWAP spectrum: scale, peak frequency, peak sharpening and directional spread. */
export type Spectrum = [number, number, number, number];

/** The scale at which the spectrum's significant wave height (four sigma) is `height`. */
export function spectrumScale(height: number, period: number, sharp: number): number {
  const wp = (2 * Math.PI) / period;
  let area = 0;
  for (let w = wp * 0.5; w < wp * 8; w += wp * 0.01) {
    const sg = w < wp ? 0.07 : 0.09;
    area += Math.pow(w, -5) * Math.exp(-1.25 * Math.pow(wp / w, 4)) * Math.pow(sharp, Math.exp(-Math.pow(w / wp - 1, 2) / (2 * sg * sg))) * wp * 0.01;
  }
  return (height * height) / 16 / area;
}

/** The wave height and periods the two wave systems are built from: an old swell and the sea the wind makes. */
export function waveSystems(f: SeaForecast) {
  const height = clamp(known(f.waveM, 0.7), 0.05, 18);
  const period = clamp(known(f.periodS, 4 + 2.2 * Math.sqrt(height)), 2, 25);
  const wind = clamp(known(f.windMs, 2 + 3.2 * height), 0, 45);
  const windHeight = Math.min((0.21 * wind * wind) / G, height * 0.92);
  const windPeriod = Math.min(Math.max(0.785 * wind, 1.6), period);
  const swellHeight = Math.sqrt(Math.max(height * height - windHeight * windHeight, 1e-4));
  return { height, period, wind, windHeight, windPeriod, swellHeight };
}

export function seaInputs(f: SeaForecast) {
  const w = waveSystems(f);
  const toward = (deg: number): [number, number] => [-Math.sin((deg * Math.PI) / 180), -Math.cos((deg * Math.PI) / 180)];
  const from = known(f.waveFromDeg, 280);
  const swell: Spectrum = [spectrumScale(w.swellHeight, w.period, 2.2), (2 * Math.PI) / w.period, 2.2, w.wind > 12 ? 9 : 16];
  const windSea: Spectrum = [spectrumScale(Math.max(w.windHeight, 0.01), w.windPeriod, 3.3), (2 * Math.PI) / w.windPeriod, 3.3, 8];
  const sky = f.place && f.timeMs !== null ? skyAt(f.timeMs, f.place.lat, f.place.lon) : DUSK;
  const cloud = (f.cloud ?? [0, 0, 0]).map((x) => clamp(x, 0, 100) / 100) as Vec3;
  return {
    swell, windSea,
    swellDir: toward(from),
    windDir: toward(known(f.windFromDeg, from)),
    wind: w.wind,
    height: w.height,
    sky, cloud,
    timeS: (known(f.timeMs, 0) / 1000) % 864000,
  };
}

export type SeaInputs = ReturnType<typeof seaInputs>;
