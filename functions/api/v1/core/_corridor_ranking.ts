/**
 * Ferry corridor ranking used by CAELUS Core (`/api/v1/core/chat`).
 *
 * Live inputs: Open-Meteo marine (wave height) and forecast (10 m wind) at each corridor's mid-point.
 * When neither answers, that corridor is left out of the ranking and listed as skipped; no weather
 * value is ever made up.
 *
 * Planning inputs: fares, average load, port dues, round trips and the bunker price have no keyless
 * live source. They are kept as planning assumptions, returned under `assumptions`, and the answer
 * text says so; callers may override them per request.
 */

export type CorridorRegion =
  | 'AEGEAN'
  | 'ADRIATIC'
  | 'MARMARA'
  | 'BLACK_SEA'
  | 'BALTIC'
  | 'WEST_MED'
  | 'CHANNEL'
  | 'LEVANTE';

export const CORRIDOR_REGIONS: CorridorRegion[] = [
  'AEGEAN', 'ADRIATIC', 'MARMARA', 'BLACK_SEA', 'BALTIC', 'WEST_MED', 'CHANNEL', 'LEVANTE',
];

export interface CorridorSpec {
  id: string;
  name: string;
  region: CorridorRegion;
  regionLabelTr: string;
  regionLabelEn: string;
  distanceNm: number;
  midLat: number;
  midLon: number;
  /** Planning assumptions (not live). */
  typicalSpeedKn: number;
  avgLoadPax: number;
  avgFareEur: number;
  portFeePerCallEur: number;
  dailyRoundTrips: number;
  demandStability: number; // 0.65 - 0.96
}

/** Planning assumption: MGO 0.1% S bunker price, EUR per tonne. Not a live price. */
export const ASSUMED_BUNKER_EUR_PER_MT = 585;
/** Planning assumption: daily crew and maintenance cost per vessel, EUR. */
export const ASSUMED_DAILY_CREW_MAINT_EUR = 2400;

export const CORRIDORS: CorridorSpec[] = [
  {
    id: 'tallinn-helsinki',
    name: 'Tallinn – Helsinki',
    region: 'BALTIC',
    regionLabelTr: 'Baltık Denizi',
    regionLabelEn: 'Baltic Sea',
    distanceNm: 44,
    midLat: 59.8,
    midLon: 24.85,
    typicalSpeedKn: 22,
    avgLoadPax: 420,
    avgFareEur: 29,
    portFeePerCallEur: 1450,
    dailyRoundTrips: 3,
    demandStability: 0.95,
  },
  {
    id: 'algeciras-tanger',
    name: 'Algeciras – Tanger Med',
    region: 'WEST_MED',
    regionLabelTr: 'Batı Akdeniz / Cebelitarık',
    regionLabelEn: 'Western Med / Gibraltar',
    distanceNm: 16,
    midLat: 35.98,
    midLon: -5.47,
    typicalSpeedKn: 24,
    avgLoadPax: 360,
    avgFareEur: 31,
    portFeePerCallEur: 1200,
    dailyRoundTrips: 4,
    demandStability: 0.93,
  },
  {
    id: 'dover-calais',
    name: 'Dover – Calais',
    region: 'CHANNEL',
    regionLabelTr: 'Manş Denizi',
    regionLabelEn: 'English Channel',
    distanceNm: 22,
    midLat: 51.04,
    midLon: 1.58,
    typicalSpeedKn: 21,
    avgLoadPax: 410,
    avgFareEur: 33,
    portFeePerCallEur: 1650,
    dailyRoundTrips: 4,
    demandStability: 0.94,
  },
  {
    id: 'split-ancona',
    name: 'Split – Ancona',
    region: 'ADRIATIC',
    regionLabelTr: 'Adriyatik Denizi',
    regionLabelEn: 'Adriatic Sea',
    distanceNm: 128,
    midLat: 43.58,
    midLon: 14.95,
    typicalSpeedKn: 20,
    avgLoadPax: 310,
    avgFareEur: 62,
    portFeePerCallEur: 1550,
    dailyRoundTrips: 1,
    demandStability: 0.86,
  },
  {
    id: 'bari-durres',
    name: 'Bari – Durrës',
    region: 'ADRIATIC',
    regionLabelTr: 'Adriyatik Denizi',
    regionLabelEn: 'Adriatic Sea',
    distanceNm: 112,
    midLat: 41.22,
    midLon: 18.16,
    typicalSpeedKn: 19,
    avgLoadPax: 340,
    avgFareEur: 54,
    portFeePerCallEur: 1300,
    dailyRoundTrips: 1,
    demandStability: 0.89,
  },
  {
    id: 'yenikapi-bandirma',
    name: 'İstanbul Yenikapı – Bandırma',
    region: 'MARMARA',
    regionLabelTr: 'Marmara Denizi',
    regionLabelEn: 'Sea of Marmara',
    distanceNm: 62,
    midLat: 40.66,
    midLon: 28.45,
    typicalSpeedKn: 26,
    avgLoadPax: 380,
    avgFareEur: 19,
    portFeePerCallEur: 720,
    dailyRoundTrips: 3,
    demandStability: 0.91,
  },
  {
    id: 'tasucu-girne',
    name: 'Taşucu – Girne',
    region: 'LEVANTE',
    regionLabelTr: 'Doğu Akdeniz',
    regionLabelEn: 'Eastern Mediterranean',
    distanceNm: 66,
    midLat: 35.82,
    midLon: 33.6,
    typicalSpeedKn: 24,
    avgLoadPax: 290,
    avgFareEur: 38,
    portFeePerCallEur: 950,
    dailyRoundTrips: 2,
    demandStability: 0.87,
  },
  {
    id: 'constanta-batumi',
    name: 'Constanța – Batumi (Ro-Pax)',
    region: 'BLACK_SEA',
    regionLabelTr: 'Karadeniz',
    regionLabelEn: 'Black Sea',
    distanceNm: 590,
    midLat: 42.9,
    midLon: 35.1,
    typicalSpeedKn: 17,
    avgLoadPax: 190,
    avgFareEur: 145,
    portFeePerCallEur: 2200,
    dailyRoundTrips: 0.5,
    demandStability: 0.78,
  },
  {
    id: 'cesme-chios',
    name: 'Çeşme – Sakız (Chios)',
    region: 'AEGEAN',
    regionLabelTr: 'Ege Denizi',
    regionLabelEn: 'Aegean Sea',
    distanceNm: 9,
    midLat: 38.34,
    midLon: 26.22,
    typicalSpeedKn: 20,
    avgLoadPax: 260,
    avgFareEur: 38,
    portFeePerCallEur: 680,
    dailyRoundTrips: 3,
    demandStability: 0.88,
  },
  {
    id: 'bodrum-kos',
    name: 'Bodrum – Kos',
    region: 'AEGEAN',
    regionLabelTr: 'Ege Denizi',
    regionLabelEn: 'Aegean Sea',
    distanceNm: 11,
    midLat: 36.96,
    midLon: 27.36,
    typicalSpeedKn: 22,
    avgLoadPax: 310,
    avgFareEur: 33,
    portFeePerCallEur: 720,
    dailyRoundTrips: 4,
    demandStability: 0.91,
  },
  {
    id: 'kusadasi-samos',
    name: 'Kuşadası – Samos (Vathy)',
    region: 'AEGEAN',
    regionLabelTr: 'Ege Denizi',
    regionLabelEn: 'Aegean Sea',
    distanceNm: 21,
    midLat: 37.81,
    midLon: 27.11,
    typicalSpeedKn: 21,
    avgLoadPax: 240,
    avgFareEur: 42,
    portFeePerCallEur: 740,
    dailyRoundTrips: 2,
    demandStability: 0.86,
  },
  {
    id: 'marmaris-rhodes',
    name: 'Marmaris – Rodos',
    region: 'AEGEAN',
    regionLabelTr: 'Ege Denizi',
    regionLabelEn: 'Aegean Sea',
    distanceNm: 26,
    midLat: 36.64,
    midLon: 28.25,
    typicalSpeedKn: 28,
    avgLoadPax: 290,
    avgFareEur: 46,
    portFeePerCallEur: 860,
    dailyRoundTrips: 2,
    demandStability: 0.89,
  },
  {
    id: 'sigacik-samos',
    name: 'Sığacık – Samos (Karlovasi)',
    region: 'AEGEAN',
    regionLabelTr: 'Ege Denizi',
    regionLabelEn: 'Aegean Sea',
    distanceNm: 31,
    midLat: 37.98,
    midLon: 26.76,
    typicalSpeedKn: 24,
    avgLoadPax: 210,
    avgFareEur: 40,
    portFeePerCallEur: 620,
    dailyRoundTrips: 2,
    demandStability: 0.84,
  },
  {
    id: 'ayvalik-lesvos',
    name: 'Ayvalık – Midilli (Lesvos)',
    region: 'AEGEAN',
    regionLabelTr: 'Ege Denizi',
    regionLabelEn: 'Aegean Sea',
    distanceNm: 18,
    midLat: 39.2,
    midLon: 26.62,
    typicalSpeedKn: 20,
    avgLoadPax: 230,
    avgFareEur: 36,
    portFeePerCallEur: 640,
    dailyRoundTrips: 2,
    demandStability: 0.85,
  },
];

export interface CorridorWeather {
  waveHeightM: number | null;
  windKnots: number | null;
  sourceUrl: string;
}

export async function fetchLiveCorridorWeather(lat: number, lon: number): Promise<CorridorWeather> {
  const marineUrl = `https://marine-api.open-meteo.com/v1/marine?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&current=wave_height`;
  const windUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&current=wind_speed_10m&wind_speed_unit=kn`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  try {
    const [mRes, wRes] = await Promise.all([
      fetch(marineUrl, { signal: ctrl.signal }).catch(() => null),
      fetch(windUrl, { signal: ctrl.signal }).catch(() => null),
    ]);
    const mJson = mRes?.ok ? ((await mRes.json()) as { current?: { wave_height?: number } }) : null;
    const wJson = wRes?.ok ? ((await wRes.json()) as { current?: { wind_speed_10m?: number } }) : null;
    return {
      waveHeightM: num(mJson?.current?.wave_height),
      windKnots: num(wJson?.current?.wind_speed_10m),
      sourceUrl: marineUrl,
    };
  } catch {
    return { waveHeightM: null, windKnots: null, sourceUrl: marineUrl };
  } finally {
    clearTimeout(timer);
  }
}

export function detectExcludedRegions(query: string): Set<CorridorRegion> {
  const q = query.toLowerCase();
  const excluded = new Set<CorridorRegion>();
  const negNear = (pattern: RegExp) => pattern.test(q);

  if (negNear(/(ege|aegean|αιγαί|égée).{0,25}(olmayan|dışında|hariç|haric|değil|degil|outside|except|excluding|non-aegean|sans|hors)/i) ||
      negNear(/(olmayan|dışında|hariç|haric|outside|except|excluding|non-aegean|hors).{0,25}(ege|aegean|αιγαί|égée)/i)) {
    excluded.add('AEGEAN');
  }
  if (negNear(/(marmara).{0,25}(olmayan|dışında|hariç|outside|except)/i)) excluded.add('MARMARA');
  if (negNear(/(karadeniz|black sea).{0,25}(olmayan|dışında|hariç|outside|except)/i)) excluded.add('BLACK_SEA');
  if (negNear(/(adriyatik|adriatic).{0,25}(olmayan|dışında|hariç|outside|except)/i)) excluded.add('ADRIATIC');
  if (negNear(/(baltık|baltik|baltic).{0,25}(olmayan|dışında|hariç|outside|except)/i)) excluded.add('BALTIC');
  return excluded;
}

export function detectIncludedRegions(query: string, excluded: Set<CorridorRegion>): Set<CorridorRegion> {
  const q = query.toLowerCase();
  const included = new Set<CorridorRegion>();
  if (!excluded.has('AEGEAN') && /(ege|aegean|αιγαί|égée)/i.test(q)) included.add('AEGEAN');
  if (!excluded.has('MARMARA') && /(marmara)/i.test(q)) included.add('MARMARA');
  if (!excluded.has('BLACK_SEA') && /(karadeniz|black sea)/i.test(q)) included.add('BLACK_SEA');
  if (!excluded.has('ADRIATIC') && /(adriyatik|adriatic)/i.test(q)) included.add('ADRIATIC');
  if (!excluded.has('BALTIC') && /(baltık|baltik|baltic)/i.test(q)) included.add('BALTIC');
  if (!excluded.has('WEST_MED') && /(batı akdeniz|cebelitarık|gibraltar|western med)/i.test(q)) included.add('WEST_MED');
  if (!excluded.has('CHANNEL') && /(manş|english channel|dover|calais)/i.test(q)) included.add('CHANNEL');
  if (!excluded.has('LEVANTE') && /(doğu akdeniz|kıbrıs|girne|cyprus|levant)/i.test(q)) included.add('LEVANTE');
  return included;
}

export function isCorridorProfitabilityQuery(query: string): boolean {
  return /(en\s*karl[ıi]|en\s*kârl[ıi]|karl[ıi]\s*hat|kârl[ıi]\s*hat|most\s*profitable|best\s*route|best\s*corridor|profitable\s*corridor|hangi\s*hat|neresi\s*karl|koridor\s*sırala|rank\s*corridor|route\s*profit)/i.test(
    query
  );
}

export interface CorridorOverrides {
  bunkerEurPerMt?: number;
  fareEur?: number;
  loadPax?: number;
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
  dailyFuelMt: number;
  dailyNetMarginEur: number;
  cvar95RiskAdjustedEur: number;
}

export interface CorridorRankingResult {
  ranked: RankedCorridor[];
  skippedNoLiveWeather: string[];
  included: CorridorRegion[];
  excluded: CorridorRegion[];
  assumptions: {
    live: false;
    bunkerEurPerMt: number;
    dailyCrewAndMaintEur: number;
    perCorridor: Array<{ id: string; avgFareEur: number; avgLoadPax: number; portFeePerCallEur: number; dailyRoundTrips: number; typicalSpeedKn: number }>;
    note: string;
  };
  sources: Array<{ label: string; url: string }>;
}

function positive(v: unknown, max: number): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n <= max ? n : null;
}

export async function rankCorridors(opts: {
  included?: Iterable<CorridorRegion>;
  excluded?: Iterable<CorridorRegion>;
  overrides?: CorridorOverrides;
  limit?: number;
  fetchWeather?: typeof fetchLiveCorridorWeather;
}): Promise<CorridorRankingResult> {
  const included = new Set(opts.included ?? []);
  const excluded = new Set(opts.excluded ?? []);
  const bunker = positive(opts.overrides?.bunkerEurPerMt, 5000) ?? ASSUMED_BUNKER_EUR_PER_MT;
  const fareOverride = positive(opts.overrides?.fareEur, 2000);
  const loadOverride = positive(opts.overrides?.loadPax, 5000);
  const getWeather = opts.fetchWeather ?? fetchLiveCorridorWeather;

  const candidates = CORRIDORS.filter((c) => {
    if (excluded.has(c.region)) return false;
    if (included.size > 0 && !included.has(c.region)) return false;
    return true;
  });

  const skipped: string[] = [];
  const evaluated: RankedCorridor[] = [];
  const weather = await Promise.all(candidates.map((c) => getWeather(c.midLat, c.midLon)));

  candidates.forEach((c, i) => {
    const wx = weather[i];
    if (wx.waveHeightM == null && wx.windKnots == null) {
      skipped.push(c.name);
      return;
    }
    // A missing single channel counts as calm for that channel only and is reported as null.
    const wave = wx.waveHeightM ?? 0;
    const wind = wx.windKnots ?? 0;
    const fare = fareOverride ?? c.avgFareEur;
    const load = loadOverride ?? c.avgLoadPax;
    const legHours = c.distanceNm / c.typicalSpeedKn;
    const speedRatio = c.typicalSpeedKn / 14.0;
    const calmFuelMt = 0.44 * Math.pow(speedRatio, 3) * legHours;
    const seaAddedFuelMt =
      (0.048 * Math.pow(wave, 1.45) * Math.pow(speedRatio, 2) + 0.00022 * wind * wind) * legHours;
    const fuelPerLegMt = calmFuelMt + seaAddedFuelMt + 0.04 * legHours;
    const dailyLegs = c.dailyRoundTrips * 2;
    const dailyFuelMt = fuelPerLegMt * dailyLegs;
    const dailyFuelCostEur = dailyFuelMt * bunker;
    const dailyPortCostEur = c.portFeePerCallEur * dailyLegs;
    const waveDisruptionFactor = wave > 2.5 ? 0.72 : wave > 1.8 ? 0.88 : 1.0;
    const dailyGrossRevEur = load * fare * dailyLegs * waveDisruptionFactor;
    const dailyNetMarginEur = dailyGrossRevEur - dailyFuelCostEur - dailyPortCostEur - ASSUMED_DAILY_CREW_MAINT_EUR;
    const cvar95PenaltyEur = Math.max(0, (1 - c.demandStability) * dailyGrossRevEur * 0.45 + wave * 1450);

    evaluated.push({
      id: c.id,
      name: c.name,
      region: c.region,
      regionLabelTr: c.regionLabelTr,
      regionLabelEn: c.regionLabelEn,
      distanceNm: c.distanceNm,
      waveHeightM: wx.waveHeightM == null ? null : Number(wx.waveHeightM.toFixed(2)),
      windKnots: wx.windKnots == null ? null : Number(wx.windKnots.toFixed(1)),
      weatherSourceUrl: wx.sourceUrl,
      dailyFuelMt: Number(dailyFuelMt.toFixed(1)),
      dailyNetMarginEur: Math.round(dailyNetMarginEur),
      cvar95RiskAdjustedEur: Math.round(dailyNetMarginEur - cvar95PenaltyEur),
    });
  });

  evaluated.sort((a, b) => b.cvar95RiskAdjustedEur - a.cvar95RiskAdjustedEur);
  const ranked = evaluated.slice(0, Math.max(1, Math.min(10, opts.limit ?? 3)));

  return {
    ranked,
    skippedNoLiveWeather: skipped,
    included: Array.from(included),
    excluded: Array.from(excluded),
    assumptions: {
      live: false,
      bunkerEurPerMt: bunker,
      dailyCrewAndMaintEur: ASSUMED_DAILY_CREW_MAINT_EUR,
      perCorridor: candidates.map((c) => ({
        id: c.id,
        avgFareEur: fareOverride ?? c.avgFareEur,
        avgLoadPax: loadOverride ?? c.avgLoadPax,
        portFeePerCallEur: c.portFeePerCallEur,
        dailyRoundTrips: c.dailyRoundTrips,
        typicalSpeedKn: c.typicalSpeedKn,
      })),
      note:
        'Fares, load, port dues, round trips, speed and bunker price are planning assumptions, not live data. Only wave and wind are live.',
    },
    sources: [
      { label: 'Open-Meteo Marine API (live wave height)', url: 'https://open-meteo.com/en/docs/marine-weather-api' },
      { label: 'Open-Meteo Forecast API (live 10 m wind)', url: 'https://open-meteo.com/en/docs' },
    ],
  };
}

export function formatCorridorAnswer(result: CorridorRankingResult, language: 'tr' | 'en' | 'el' | 'fr'): string {
  const en = language !== 'tr';
  if (result.ranked.length === 0) {
    return en
      ? 'Live wave and wind data could not be fetched for any matching corridor right now, so no ranking is given.'
      : 'Eşleşen hatların hiçbiri için şu an canlı dalga ve rüzgâr verisi alınamadı, bu yüzden sıralama veremiyorum.';
  }
  const scope: string[] = [];
  if (result.included.length > 0) scope.push(en ? `region: ${result.included.join(', ')}` : `bölge: ${result.included.join(', ')}`);
  if (result.excluded.length > 0) scope.push(en ? `excluding ${result.excluded.join(', ')}` : `${result.excluded.join(', ')} hariç`);
  const scopeNote = scope.length > 0 ? ` (${scope.join('; ')})` : '';
  const fmt = (n: number) => n.toLocaleString(en ? 'en-US' : 'tr-TR');
  const wx = (r: RankedCorridor) =>
    en
      ? `live wave ${r.waveHeightM ?? 'n/a'} m, wind ${r.windKnots ?? 'n/a'} kn`
      : `canlı dalga ${r.waveHeightM ?? 'yok'} m, rüzgâr ${r.windKnots ?? 'yok'} kn`;
  const lines = result.ranked.map((r, i) =>
    en
      ? `${i + 1}. ${r.name} (${r.regionLabelEn}, ${r.distanceNm} NM): ${wx(r)} | est. fuel ${r.dailyFuelMt} t/day | net margin €${fmt(r.dailyNetMarginEur)}/day (risk-adjusted €${fmt(r.cvar95RiskAdjustedEur)}/day).`
      : `${i + 1}. ${r.name} (${r.regionLabelTr}, ${r.distanceNm} NM): ${wx(r)} | tahmini yakıt ${r.dailyFuelMt} t/gün | günlük net marj ${fmt(r.dailyNetMarginEur)} € (risk ayarlı ${fmt(r.cvar95RiskAdjustedEur)} €/gün).`
  );
  const caveat = en
    ? `Only wave and wind are live. Fares, load, port dues and bunker price (€${result.assumptions.bunkerEurPerMt}/t) are planning assumptions; give your own figures for a real comparison.`
    : `Yalnızca dalga ve rüzgâr canlı. Bilet fiyatı, doluluk, liman ücreti ve yakıt fiyatı (${result.assumptions.bunkerEurPerMt} €/t) planlama varsayımıdır; gerçek karşılaştırma için kendi rakamlarını ver.`;
  const skipped =
    result.skippedNoLiveWeather.length > 0
      ? en
        ? `\nLeft out (no live weather): ${result.skippedNoLiveWeather.join(', ')}.`
        : `\nCanlı hava alınamadığı için dışarıda kalanlar: ${result.skippedNoLiveWeather.join(', ')}.`
      : '';
  const head = en
    ? `Corridor ranking with live Open-Meteo sea state${scopeNote}:`
    : `Canlı Open-Meteo deniz durumuyla hat sıralaması${scopeNote}:`;
  return `${head}\n${lines.join('\n')}\n${caveat}${skipped}`;
}
