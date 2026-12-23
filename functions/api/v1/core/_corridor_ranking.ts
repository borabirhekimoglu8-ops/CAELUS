/**
 * Ferry corridor ranking used by CAELUS Core (`/api/v1/core/chat`).
 *
 * Live inputs: Open-Meteo marine (wave height) and forecast (10 m wind) at each corridor's mid-point.
 * When neither answers, that corridor is left out of the ranking and listed as skipped; no weather
 * value is ever made up.
 *
 * Fares, load, port dues and bunker prices have no keyless live source, so none are assumed. Without
 * the caller's own figures the corridors are ordered by how calm the sea is now and no profit is
 * stated; with all of them, a daily margin is worked out from those figures only.
 */

export type CorridorRegion =
  | 'AEGEAN'
  | 'ADRIATIC'
  | 'MARMARA'
  | 'BLACK_SEA'
  | 'BALTIC'
  | 'WEST_MED'
  | 'CHANNEL'
  | 'LEVANTE'
  | 'NORTH_SEA'
  | 'GULF'
  | 'SOUTHEAST_ASIA'
  | 'EAST_ASIA'
  | 'OCEANIA'
  | 'NORTH_AMERICA'
  | 'CARIBBEAN'
  | 'SOUTH_AMERICA'
  | 'AFRICA';

const REGION_LABELS: Record<CorridorRegion, { tr: string; en: string }> = {
  AEGEAN: { tr: 'Ege Denizi', en: 'Aegean Sea' },
  ADRIATIC: { tr: 'Adriyatik Denizi', en: 'Adriatic Sea' },
  MARMARA: { tr: 'Marmara Denizi', en: 'Sea of Marmara' },
  BLACK_SEA: { tr: 'Karadeniz', en: 'Black Sea' },
  BALTIC: { tr: 'Baltık Denizi', en: 'Baltic Sea' },
  WEST_MED: { tr: 'Batı Akdeniz / Cebelitarık', en: 'Western Med / Gibraltar' },
  CHANNEL: { tr: 'Manş Denizi', en: 'English Channel' },
  LEVANTE: { tr: 'Doğu Akdeniz', en: 'Eastern Mediterranean' },
  NORTH_SEA: { tr: 'Kuzey Denizi', en: 'North Sea' },
  GULF: { tr: 'Basra Körfezi', en: 'Persian Gulf' },
  SOUTHEAST_ASIA: { tr: 'Güneydoğu Asya', en: 'Southeast Asia' },
  EAST_ASIA: { tr: 'Doğu Asya', en: 'East Asia' },
  OCEANIA: { tr: 'Okyanusya', en: 'Oceania' },
  NORTH_AMERICA: { tr: 'Kuzey Amerika', en: 'North America' },
  CARIBBEAN: { tr: 'Karayipler', en: 'Caribbean' },
  SOUTH_AMERICA: { tr: 'Güney Amerika', en: 'South America' },
  AFRICA: { tr: 'Afrika', en: 'Africa' },
};

export const CORRIDOR_REGIONS = Object.keys(REGION_LABELS) as CorridorRegion[];

export interface CorridorSpec {
  id: string;
  name: string;
  region: CorridorRegion;
  /** Approximate distance between the two ports. */
  distanceNm: number;
  midLat: number;
  midLon: number;
}

/** Which passenger corridors to look at, on every continent. Carries no fare, demand or cost figure. */
export const CORRIDORS: CorridorSpec[] = [
  { id: 'tallinn-helsinki', name: 'Tallinn – Helsinki', region: 'BALTIC', distanceNm: 44, midLat: 59.8, midLon: 24.85 },
  { id: 'algeciras-tanger', name: 'Algeciras – Tanger Med', region: 'WEST_MED', distanceNm: 16, midLat: 35.98, midLon: -5.47 },
  { id: 'dover-calais', name: 'Dover – Calais', region: 'CHANNEL', distanceNm: 22, midLat: 51.04, midLon: 1.58 },
  { id: 'split-ancona', name: 'Split – Ancona', region: 'ADRIATIC', distanceNm: 128, midLat: 43.58, midLon: 14.95 },
  { id: 'bari-durres', name: 'Bari – Durrës', region: 'ADRIATIC', distanceNm: 112, midLat: 41.22, midLon: 18.16 },
  { id: 'yenikapi-bandirma', name: 'İstanbul Yenikapı – Bandırma', region: 'MARMARA', distanceNm: 62, midLat: 40.66, midLon: 28.45 },
  { id: 'tasucu-girne', name: 'Taşucu – Girne', region: 'LEVANTE', distanceNm: 66, midLat: 35.82, midLon: 33.6 },
  { id: 'constanta-batumi', name: 'Constanța – Batumi (Ro-Pax)', region: 'BLACK_SEA', distanceNm: 590, midLat: 42.9, midLon: 35.1 },
  { id: 'cesme-chios', name: 'Çeşme – Sakız (Chios)', region: 'AEGEAN', distanceNm: 9, midLat: 38.34, midLon: 26.22 },
  { id: 'bodrum-kos', name: 'Bodrum – Kos', region: 'AEGEAN', distanceNm: 11, midLat: 36.96, midLon: 27.36 },
  { id: 'kusadasi-samos', name: 'Kuşadası – Samos (Vathy)', region: 'AEGEAN', distanceNm: 21, midLat: 37.81, midLon: 27.11 },
  { id: 'marmaris-rhodes', name: 'Marmaris – Rodos', region: 'AEGEAN', distanceNm: 26, midLat: 36.64, midLon: 28.25 },
  { id: 'sigacik-samos', name: 'Sığacık – Samos (Karlovasi)', region: 'AEGEAN', distanceNm: 31, midLat: 37.98, midLon: 26.76 },
  { id: 'ayvalik-lesvos', name: 'Ayvalık – Midilli (Lesvos)', region: 'AEGEAN', distanceNm: 18, midLat: 39.2, midLon: 26.62 },
  { id: 'hook-harwich', name: 'Hoek van Holland – Harwich', region: 'NORTH_SEA', distanceNm: 105, midLat: 51.96, midLon: 2.7 },
  { id: 'dubai-doha', name: 'Dubai – Doha', region: 'GULF', distanceNm: 202, midLat: 25.35, midLon: 53.4 },
  { id: 'singapore-batam', name: 'Singapore – Batam', region: 'SOUTHEAST_ASIA', distanceNm: 16, midLat: 1.18, midLon: 103.94 },
  { id: 'fukuoka-busan', name: 'Fukuoka – Busan', region: 'EAST_ASIA', distanceNm: 114, midLat: 34.37, midLon: 129.73 },
  { id: 'hongkong-macau', name: 'Hong Kong – Macau', region: 'EAST_ASIA', distanceNm: 36, midLat: 22.26, midLon: 113.85 },
  { id: 'wellington-picton', name: 'Wellington – Picton', region: 'OCEANIA', distanceNm: 35, midLat: -41.3, midLon: 174.55 },
  { id: 'miami-nassau', name: 'Miami – Nassau', region: 'CARIBBEAN', distanceNm: 159, midLat: 25.43, midLon: -78.77 },
  { id: 'sanjuan-santodomingo', name: 'San Juan – Santo Domingo', region: 'CARIBBEAN', distanceNm: 217, midLat: 18.46, midLon: -67.99 },
  { id: 'buenosaires-montevideo', name: 'Buenos Aires – Montevideo', region: 'SOUTH_AMERICA', distanceNm: 108, midLat: -34.75, midLon: -57.29 },
  { id: 'seattle-victoria', name: 'Seattle – Victoria', region: 'NORTH_AMERICA', distanceNm: 65, midLat: 48.2, midLon: -122.9 },
  { id: 'daressalaam-zanzibar', name: 'Dar es Salaam – Zanzibar', region: 'AFRICA', distanceNm: 38, midLat: -6.48, midLon: 39.23 },
];

import { fetchRoutedWeatherAndMarine } from '../_weather_router';

export interface CorridorWeather {
  waveHeightM: number | null;
  windKnots: number | null;
  sourceUrl: string;
}

export async function fetchLiveCorridorWeather(lat: number, lon: number): Promise<CorridorWeather> {
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  try {
    const routed = await fetchRoutedWeatherAndMarine(lat, lon, { forecastDays: 1, tunnelTimeoutMs: 4000 });
    return {
      waveHeightM: num(routed?.marine?.current?.wave_height),
      windKnots: num(routed?.weather?.current?.wind_speed_10m),
      sourceUrl: routed?.evidence.source_url ?? 'https://wx.caelusmaritime.dev/v1/marine',
    };
  } catch {
    return { waveHeightM: null, windKnots: null, sourceUrl: 'https://wx.caelusmaritime.dev/v1/marine' };
  }
}

/** How each region is named in a question (Turkish, English, Greek, French). */
const REGION_WORDS: Record<CorridorRegion, string> = {
  AEGEAN: '(?<![a-zçğıöşü])ege|aegean|αιγαί|égée',
  ADRIATIC: 'adriyatik|adriatic',
  MARMARA: 'marmara',
  BLACK_SEA: 'karadeniz|black sea',
  BALTIC: 'baltık|baltik|baltic',
  WEST_MED: 'batı akdeniz|cebelitarık|gibraltar|western med',
  CHANNEL: 'manş|english channel|dover|calais',
  LEVANTE: 'doğu akdeniz|kıbrıs|girne|cyprus|levant',
  NORTH_SEA: 'kuzey denizi|north sea',
  GULF: 'basra|(?<![a-zçğıöşü])körfez|persian gulf|arabian gulf|dubai|katar|qatar',
  SOUTHEAST_ASIA: 'güneydoğu asya|southeast asia|singapur|singapore|endonezya|indonesia',
  EAST_ASIA: '(?<!güney)doğu asya|uzak doğu|(?<!south)east asia|japonya|japan|kore|korea|hong kong',
  OCEANIA: 'okyanusya|oceania|avustralya|australia|yeni zelanda|new zealand',
  NORTH_AMERICA: 'kuzey amerika|north america|kanada|canada',
  CARIBBEAN: 'karayip|caribbean|bahama',
  SOUTH_AMERICA: 'güney amerika|south america|arjantin|argentina|uruguay',
  AFRICA: 'afrika|africa|tanzanya|tanzania',
};
const NOT_AFTER = 'olmayan|dışında|hariç|haric|değil|degil|outside|except|excluding|sans|hors';
const NOT_BEFORE = 'outside|except|excluding|non-|sans|hors';

export function detectExcludedRegions(query: string): Set<CorridorRegion> {
  const q = query.toLowerCase();
  return new Set(
    CORRIDOR_REGIONS.filter(
      (r) =>
        new RegExp(`(${REGION_WORDS[r]}).{0,25}(${NOT_AFTER})`, 'i').test(q) ||
        new RegExp(`(${NOT_BEFORE}).{0,25}(${REGION_WORDS[r]})`, 'i').test(q)
    )
  );
}

export function detectIncludedRegions(query: string, excluded: Set<CorridorRegion>): Set<CorridorRegion> {
  const q = query.toLowerCase();
  return new Set(CORRIDOR_REGIONS.filter((r) => !excluded.has(r) && new RegExp(REGION_WORDS[r], 'i').test(q)));
}

export function isCorridorProfitabilityQuery(query: string): boolean {
  return /(en\s*karl[ıi]|en\s*kârl[ıi]|karl[ıi]\s*hat|kârl[ıi]\s*hat|most\s*profitable|best\s*route|best\s*corridor|profitable\s*corridor|hangi\s*hat|neresi\s*karl|koridor\s*sırala|rank\s*corridor|route\s*profit)/i.test(
    query
  );
}

/** The caller's own planning figures. A margin is worked out only when every one of them is given. */
export interface CorridorFigures {
  fareEur: number;
  loadPax: number;
  portDuesPerCallEur: number;
  dailyRoundTrips: number;
  fuelTonnesPerDay: number;
  bunkerEurPerMt: number;
  otherDailyCostEur: number;
}

export interface RankedCorridor {
  id: string;
  name: string;
  region: CorridorRegion;
  regionLabelTr: string;
  regionLabelEn: string;
  distanceNm: number;
  waveHeightM: number | null;
  windKnots: number | null;
  weatherSourceUrl: string;
}

export interface CorridorRankingResult {
  /** Calmest sea first. */
  ranked: RankedCorridor[];
  skippedNoLiveWeather: string[];
  included: CorridorRegion[];
  excluded: CorridorRegion[];
  profit: { dailyMarginEur: number | null; missing: Array<keyof CorridorFigures>; note: string };
  sources: Array<{ label: string; url: string }>;
}

const FIGURE_LIMITS: Record<keyof CorridorFigures, number> = {
  fareEur: 5000,
  loadPax: 10000,
  portDuesPerCallEur: 1_000_000,
  dailyRoundTrips: 50,
  fuelTonnesPerDay: 1000,
  bunkerEurPerMt: 5000,
  otherDailyCostEur: 1_000_000,
};
/** Weather is read once per corridor; this keeps one question within the Worker's request budget. */
const MAX_CORRIDORS = 17;

function dailyMargin(figures: Partial<CorridorFigures>): CorridorRankingResult['profit'] {
  const keys = Object.keys(FIGURE_LIMITS) as Array<keyof CorridorFigures>;
  const missing = keys.filter((k) => {
    const n = figures[k];
    return typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > FIGURE_LIMITS[k];
  });
  if (missing.length > 0) {
    return {
      dailyMarginEur: null,
      missing,
      note: 'Profit is unknown: there is no live source for fares, load, port dues or fuel price. Ask the user for the missing figures; never estimate them.',
    };
  }
  const f = figures as CorridorFigures;
  const legs = f.dailyRoundTrips * 2;
  return {
    dailyMarginEur: Math.round(
      legs * (f.fareEur * f.loadPax - f.portDuesPerCallEur) - f.fuelTonnesPerDay * f.bunkerEurPerMt - f.otherDailyCostEur
    ),
    missing: [],
    note: "Worked out only from the user's own figures.",
  };
}

/** One corridor of each region in turn, so a limited list still covers the whole world. */
function spreadOverRegions(list: CorridorSpec[]): CorridorSpec[] {
  const queues = CORRIDOR_REGIONS.map((r) => list.filter((c) => c.region === r));
  const out: CorridorSpec[] = [];
  for (let i = 0; out.length < list.length; i++) for (const q of queues) if (q[i]) out.push(q[i]);
  return out;
}

export async function rankCorridors(opts: {
  included?: Iterable<CorridorRegion>;
  excluded?: Iterable<CorridorRegion>;
  figures?: Partial<CorridorFigures>;
  limit?: number;
  fetchWeather?: typeof fetchLiveCorridorWeather;
}): Promise<CorridorRankingResult> {
  const included = new Set(opts.included ?? []);
  const excluded = new Set(opts.excluded ?? []);
  const getWeather = opts.fetchWeather ?? fetchLiveCorridorWeather;

  const candidates = spreadOverRegions(
    CORRIDORS.filter((c) => !excluded.has(c.region) && (included.size === 0 || included.has(c.region)))
  ).slice(0, MAX_CORRIDORS);

  const skipped: string[] = [];
  const evaluated: RankedCorridor[] = [];
  const weather = await Promise.all(candidates.map((c) => getWeather(c.midLat, c.midLon)));
  candidates.forEach((c, i) => {
    const wx = weather[i];
    // Without a wave height there is nothing to order by; an unknown wave is not a calm sea.
    if (wx.waveHeightM == null) {
      skipped.push(c.name);
      return;
    }
    evaluated.push({
      id: c.id,
      name: c.name,
      region: c.region,
      regionLabelTr: REGION_LABELS[c.region].tr,
      regionLabelEn: REGION_LABELS[c.region].en,
      distanceNm: c.distanceNm,
      waveHeightM: Number(wx.waveHeightM.toFixed(2)),
      windKnots: wx.windKnots == null ? null : Number(wx.windKnots.toFixed(1)),
      weatherSourceUrl: wx.sourceUrl,
    });
  });
  evaluated.sort(
    (a, b) => a.waveHeightM! - b.waveHeightM! || (a.windKnots ?? Infinity) - (b.windKnots ?? Infinity) || a.id.localeCompare(b.id)
  );

  return {
    ranked: evaluated.slice(0, Math.max(1, Math.min(10, opts.limit ?? 3))),
    skippedNoLiveWeather: skipped,
    included: Array.from(included),
    excluded: Array.from(excluded),
    profit: dailyMargin(opts.figures ?? {}),
    sources: [
      { label: 'CAELUS Weather Service — Open-Meteo (CC BY 4.0) / NOAA WaveWatch III / ECMWF', url: 'https://wx.caelusmaritime.dev/v1/marine' },
      { label: 'CAELUS Weather Service — Open-Meteo (CC BY 4.0) / NOAA GFS / ECMWF IFS', url: 'https://wx.caelusmaritime.dev/v1/forecast' },
    ],
  };
}

export function formatCorridorAnswer(result: CorridorRankingResult, language: 'tr' | 'en' | 'el' | 'fr'): string {
  const en = language !== 'tr';
  const name = (r: CorridorRegion) => REGION_LABELS[r][en ? 'en' : 'tr'];
  const { dailyMarginEur } = result.profit;
  const profit =
    dailyMarginEur != null
      ? en
        ? `With your figures the daily margin is €${dailyMarginEur.toLocaleString('en-US')}.`
        : `Verdiğin rakamlarla günlük marj ${dailyMarginEur.toLocaleString('tr-TR')} €.`
      : en
        ? 'Which corridor earns most is unknown: I have no live source for fares, load, port dues or fuel price, and I do not guess them. Give me your own figures and I will work out the margin.'
        : 'Hangi hattın en kârlı olduğu bilinmiyor: bilet fiyatı, doluluk, liman ücreti ve yakıt fiyatı için canlı kaynağım yok, tahmin de yürütmem. Kendi rakamlarını verirsen marjı hesaplarım.';
  const scope: string[] = [];
  if (result.included.length > 0) scope.push(result.included.map(name).join(', '));
  if (result.excluded.length > 0) {
    const list = result.excluded.map(name).join(', ');
    scope.push(en ? `without ${list}` : `${list} hariç`);
  }
  const skipped =
    result.skippedNoLiveWeather.length > 0
      ? en
        ? `\nLeft out (no live weather): ${result.skippedNoLiveWeather.join(', ')}.`
        : `\nCanlı hava alınamadığı için dışarıda kalanlar: ${result.skippedNoLiveWeather.join(', ')}.`
      : '';
  if (result.ranked.length === 0) {
    const asked = scope.length > 0 ? `${scope.join('; ')}: ` : '';
    return `${profit}\n${asked}${
      en
        ? 'Live wave data could not be fetched for any matching corridor right now, so no ranking is given.'
        : 'Eşleşen hatların hiçbiri için şu an canlı dalga verisi alınamadı, bu yüzden sıralama veremiyorum.'
    }${skipped}`;
  }
  const head = en
    ? `Calmest corridors right now (${scope.join('; ') || 'worldwide'}, live sea state):`
    : `Şu an denizi en sakin hatlar (${scope.join('; ') || 'dünya geneli'}, canlı deniz durumu):`;
  const lines = result.ranked.map((r, i) =>
    en
      ? `${i + 1}. ${r.name} (${r.regionLabelEn}, about ${r.distanceNm} NM): wave ${r.waveHeightM} m, wind ${r.windKnots ?? 'unknown'}${r.windKnots == null ? '' : ' kn'}.`
      : `${i + 1}. ${r.name} (${r.regionLabelTr}, yaklaşık ${r.distanceNm} NM): dalga ${r.waveHeightM} m, rüzgâr ${r.windKnots ?? 'bilinmiyor'}${r.windKnots == null ? '' : ' kn'}.`
  );
  return `${profit}\n${head}\n${lines.join('\n')}${skipped}`;
}
