/**
 * Edge helpers for live sea state and live ship position.
 *
 *  - Sea state: Open-Meteo Marine + Forecast (free, no key), current conditions and hourly forecast
 *    for 8 days. Nothing is estimated here: a value the model does not return stays null.
 *  - Ship position by IMO: MMSI from Wikidata (P587) or the Fintraffic Digitraffic AIS registry, then
 *    the last AIS position report and voyage data (destination, reported ETA) from Digitraffic. Ships
 *    outside Digitraffic's coverage are looked up in the Aegean/Marmara open AIS feed the map uses.
 */
import {
  parseOpenMeteoSeaState,
  type SeaStateSeries,
  type WeatherEvidenceMeta,
} from '../../../src/domain/seaState/seaState';
import { decodeAisEta } from '../../../src/domain/voyage/eta';
import { fetchJsonWithTimeout, fetchOpenWatersAegeanMarmaraAis } from './_live_maritime_edge';
import { fetchRoutedWeatherAndMarine, type WeatherRouterOptions } from './_weather_router';
import { queryWikidataImo } from './fleet/imo/[imo]/harvest-and-forge';
import { queryDigitrafficByImo } from './fleet/imo/[imo]/_extra_sources';

export interface SeaStateFetchResult {
  series: SeaStateSeries;
  sources: string[];
  fetchedAtUtc: string;
  evidence: WeatherEvidenceMeta;
}

export async function fetchSeaStateSeries(
  lat: number,
  lon: number,
  opts: WeatherRouterOptions = {}
): Promise<SeaStateFetchResult | null> {
  const routed = await fetchRoutedWeatherAndMarine(lat, lon, {
    forecastDays: 8,
    ...opts,
  });
  if (!routed) return null;
  const series = parseOpenMeteoSeaState(lat, lon, routed.marine, routed.weather);
  if (!series.current && series.hourly.length === 0) return null;
  return {
    series,
    sources: routed.sources,
    fetchedAtUtc: routed.evidence.fetched_utc,
    evidence: routed.evidence,
  };
}

export type PositionSource = 'digitraffic-ais' | 'openwaters-ais' | 'manual' | 'none';

export interface LivePosition {
  lat: number;
  lon: number;
  sogKn: number | null;
  cogDeg: number | null;
  headingDeg: number | null;
  reportedAtUtc: string | null;
  source: PositionSource;
  sourceUrl: string | null;
}

export interface AisVoyageData {
  mmsi: number | null;
  name: string | null;
  destination: string | null;
  reportedEtaUtc: string | null;
  draughtM: number | null;
}

interface DtFeature {
  geometry?: { coordinates?: number[] };
  properties?: { sog?: number; cog?: number; heading?: number; timestampExternal?: number };
}
interface DtVesselMeta {
  mmsi?: number;
  imo?: number;
  name?: string;
  destination?: string;
  eta?: number;
  draught?: number;
}

const DT_HEADERS = { 'Digitraffic-User': 'CAELUS-Maritime/7.0' };

const validDeg = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < max ? v : null);

export async function findLivePosition(
  imo: number,
  /** A Wikidata lookup already under way for this ship, so it is not asked twice. */
  wikidata: ReturnType<typeof queryWikidataImo> = queryWikidataImo(imo)
): Promise<{ position: LivePosition | null; voyage: AisVoyageData }> {
  const voyage: AisVoyageData = { mmsi: null, name: null, destination: null, reportedEtaUtc: null, draughtM: null };
  const wd = await wikidata.catch(() => null);
  let mmsi = wd?.mmsi ?? null;
  if (!mmsi) {
    const dt = await queryDigitrafficByImo(String(imo)).catch(() => null);
    mmsi = dt?.mmsi ?? null;
  }
  voyage.mmsi = mmsi;

  if (mmsi) {
    const locUrl = `https://meri.digitraffic.fi/api/ais/v1/locations?mmsi=${mmsi}`;
    const metaUrl = `https://meri.digitraffic.fi/api/ais/v1/vessels/${mmsi}`;
    const [fc, meta] = await Promise.all([
      fetchJsonWithTimeout<{ features?: DtFeature[] }>(locUrl, 5000, DT_HEADERS, 60),
      fetchJsonWithTimeout<DtVesselMeta>(metaUrl, 5000, DT_HEADERS, 300),
    ]);
    if (meta && (!meta.imo || meta.imo === imo)) {
      voyage.name = meta.name?.trim() || null;
      voyage.destination = meta.destination?.trim() || null;
      voyage.reportedEtaUtc = decodeAisEta(meta.eta, new Date());
      voyage.draughtM = typeof meta.draught === 'number' && meta.draught > 0 ? meta.draught / 10 : null;
    }
    const f = fc?.features?.[0];
    const c = f?.geometry?.coordinates;
    if (Array.isArray(c) && c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1])) {
      const p = f?.properties ?? {};
      const sog = typeof p.sog === 'number' && p.sog >= 0 && p.sog < 102.3 ? p.sog : null;
      return {
        voyage,
        position: {
          lat: c[1],
          lon: c[0],
          sogKn: sog,
          cogDeg: validDeg(p.cog, 360),
          headingDeg: validDeg(p.heading, 360),
          reportedAtUtc: typeof p.timestampExternal === 'number' ? new Date(p.timestampExternal).toISOString() : null,
          source: 'digitraffic-ais',
          sourceUrl: locUrl,
        },
      };
    }
  }

  const ow = await fetchOpenWatersAegeanMarmaraAis(400).catch(() => []);
  const hit = ow.find((v) => v.imo === String(imo));
  if (hit) {
    voyage.mmsi = voyage.mmsi ?? (Number(hit.mmsi) || null);
    voyage.name = voyage.name ?? hit.name ?? null;
    return {
      voyage,
      position: {
        lat: hit.lat,
        lon: hit.lon,
        sogKn: Number.isFinite(hit.sog_knots) ? hit.sog_knots : null,
        cogDeg: validDeg(hit.cog_deg, 360),
        headingDeg: validDeg(hit.heading_deg, 360),
        reportedAtUtc: hit.fetched_at ?? null,
        source: 'openwaters-ais',
        sourceUrl: hit.source_url ?? null,
      },
    };
  }
  return { position: null, voyage };
}
