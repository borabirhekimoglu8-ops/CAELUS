/**
 * CAELUS Track 0 — Compact Hourly Weather & Sea-State Fallback Tile Pack Schema
 * and 20 Global 5-Continent Benchmark Points (+ Global Maritime Chokepoints).
 *
 * Tiles are generated hourly by GitHub Actions (`.github/workflows/weather-fallback-tiles.yml`)
 * from keyless AWS Open Data `s3://openmeteo` (CC BY 4.0) / NOAA GFS & WaveWatch III / ECMWF
 * with zero payment card and zero R2 dependency.
 */
import type { OpenMeteoForecastJson, OpenMeteoMarineJson } from './seaState';

export type GlobalContinent = 'Europe' | 'Americas' | 'Africa' | 'Asia' | 'Oceania' | 'OpenOcean';

export interface GlobalWeatherNodeSpec {
  id: string;
  label: string;
  continent: GlobalContinent;
  kind: 'port' | 'chokepoint' | 'open_sea';
  lat: number;
  lon: number;
}

/**
 * 20 canonical global validation points across 5 continents + open ocean
 * (used by both the hourly fallback tile generator and the 48 h side-by-side validator).
 */
export const TWENTY_GLOBAL_VALIDATION_POINTS: readonly GlobalWeatherNodeSpec[] = [
  // Europe (4)
  { id: 'NLRTM', label: 'Rotterdam (North Sea)', continent: 'Europe', kind: 'port', lat: 51.985, lon: 3.92 },
  { id: 'GRPIR', label: 'Piraeus (Aegean Sea)', continent: 'Europe', kind: 'port', lat: 37.9, lon: 23.62 },
  { id: 'TRIST', label: 'Istanbul Bosphorus Approach', continent: 'Europe', kind: 'chokepoint', lat: 41.24, lon: 29.12 },
  { id: 'ESALG', label: 'Strait of Gibraltar / Algeciras', continent: 'Europe', kind: 'chokepoint', lat: 36.02, lon: -5.42 },
  // Americas (4)
  { id: 'USHOU', label: 'Houston Ship Channel (Gulf)', continent: 'Americas', kind: 'port', lat: 29.32, lon: -94.68 },
  { id: 'BRSSZ', label: 'Santos (South Atlantic)', continent: 'Americas', kind: 'port', lat: -24.05, lon: -46.32 },
  { id: 'PABLB', label: 'Panama Canal Pacific Approach', continent: 'Americas', kind: 'chokepoint', lat: 8.85, lon: -79.55 },
  { id: 'CAVAN', label: 'Vancouver / Juan de Fuca', continent: 'Americas', kind: 'port', lat: 48.42, lon: -124.75 },
  // Africa (4)
  { id: 'EGPSD', label: 'Port Said / Suez North', continent: 'Africa', kind: 'chokepoint', lat: 31.34, lon: 32.35 },
  { id: 'ZACPT', label: 'Cape Town / Cape of Good Hope', continent: 'Africa', kind: 'port', lat: -33.9, lon: 18.25 },
  { id: 'SNDKR', label: 'Dakar (West Africa)', continent: 'Africa', kind: 'port', lat: 14.68, lon: -17.35 },
  { id: 'KEMBA', label: 'Mombasa (Indian Ocean)', continent: 'Africa', kind: 'port', lat: -4.1, lon: 39.72 },
  // Asia (4)
  { id: 'SGSIN', label: 'Singapore Strait', continent: 'Asia', kind: 'chokepoint', lat: 1.18, lon: 103.85 },
  { id: 'AEFJR', label: 'Fujairah / Strait of Hormuz', continent: 'Asia', kind: 'chokepoint', lat: 25.2, lon: 56.5 },
  { id: 'JPTOK', label: 'Tokyo Bay Entrance', continent: 'Asia', kind: 'port', lat: 35.15, lon: 139.78 },
  { id: 'KRPUS', label: 'Busan (Korea Strait)', continent: 'Asia', kind: 'port', lat: 35.02, lon: 129.1 },
  // Oceania (2)
  { id: 'AUSYD', label: 'Sydney / Tasman Sea', continent: 'Oceania', kind: 'port', lat: -33.85, lon: 151.35 },
  { id: 'NZAKL', label: 'Auckland / Hauraki Gulf', continent: 'Oceania', kind: 'port', lat: -36.68, lon: 175.05 },
  // Open Ocean (2)
  { id: 'NATL_MID', label: 'North Atlantic Mid-Ocean', continent: 'OpenOcean', kind: 'open_sea', lat: 42.5, lon: -35.0 },
  { id: 'IND_MID', label: 'Central Indian Ocean Route', continent: 'OpenOcean', kind: 'open_sea', lat: 6.0, lon: 76.5 },
];

export interface WeatherFallbackTileNode {
  id: string;
  label: string;
  continent: GlobalContinent;
  lat: number;
  lon: number;
  marine: OpenMeteoMarineJson | null;
  weather: OpenMeteoForecastJson | null;
}

export interface WeatherFallbackTilePack {
  version: 1;
  generated_utc: string;
  model_run_utc: string;
  model_name: string;
  attribution: string;
  source_url: string;
  nodes: WeatherFallbackTileNode[];
}

function haversineNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 3440.065;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function lookupFallbackTileNode(
  pack: WeatherFallbackTilePack | null | undefined,
  lat: number,
  lon: number,
  maxDistanceNm = 600
): { node: WeatherFallbackTileNode; distanceNm: number } | null {
  if (!pack || !Array.isArray(pack.nodes) || pack.nodes.length === 0) return null;
  let best: WeatherFallbackTileNode | null = null;
  let bestDist = Infinity;
  for (const node of pack.nodes) {
    if (!node.marine && !node.weather) continue;
    const d = haversineNm(lat, lon, node.lat, node.lon);
    if (d < bestDist) {
      bestDist = d;
      best = node;
    }
  }
  if (!best || bestDist > maxDistanceNm) return null;
  return { node: best, distanceNm: Number(bestDist.toFixed(1)) };
}
