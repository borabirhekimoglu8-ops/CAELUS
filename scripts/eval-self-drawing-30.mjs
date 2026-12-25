#!/usr/bin/env node
/**
 * CAELUS K7 Phase 8 — 30-Question Manual Evaluation Suite (`scripts/eval-self-drawing-30.mjs`).
 *
 * Manual evaluation script (intentionally NOT wired into `caelus-ci.yml`).
 * Bundles the real TypeScript Phase 8 engine (`src/domain/selfDrawing/index.ts`) via esbuild
 * and evaluates 30 realistic maritime operator questions against a deterministic maritime tool
 * harness (0 live Workers AI quota spent unless `--live-url` is explicitly passed).
 *
 * Hard Pass Criteria:
 *  1. Right screen archetype & approved domain components: >= 25 / 30
 *  2. Unsourced / hallucinated numbers across all 30 outputs: === 0
 *  3. Every rendered screen satisfies `world + 2 scenarios + 1 decision`
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AS_JSON = process.argv.includes('--json');

async function loadSelfDrawingEngine() {
  const { build } = await import('esbuild');
  const result = await build({
    entryPoints: [path.join(REPO_ROOT, 'src/domain/selfDrawing/index.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    logLevel: 'silent',
  });
  const tmpFile = path.join(
    os.tmpdir(),
    `caelus-self-drawing-eval-${crypto.randomBytes(6).toString('hex')}.mjs`
  );
  fs.writeFileSync(tmpFile, result.outputFiles[0].text, 'utf8');
  try {
    return await import(pathToFileURL(tmpFile).href);
  } finally {
    try {
      fs.unlinkSync(tmpFile);
    } catch {
      // ignore cleanup error on Windows file lock
    }
  }
}

const VERIFIED_TEST_SHIPS = {
  '9074729': {
    imo: '9074729',
    name: 'ANATOLIA STAR',
    flag_state: 'MT',
    ship_type: 'Bulk Carrier',
    gross_tonnage: 24180,
    loa_m: 179.9,
    beam_m: 28.4,
    build_year: 2018,
    source_count: 2,
    lat: 36.42,
    lon: 24.15,
    speed_kn: 13.4,
  },
  '9778791': {
    imo: '9778791',
    name: 'NORTHERN HORIZON',
    flag_state: 'NL',
    ship_type: 'Container Ship',
    gross_tonnage: 35800,
    loa_m: 221.5,
    beam_m: 32.2,
    build_year: 2020,
    source_count: 3,
    lat: 51.62,
    lon: 3.41,
    speed_kn: 16.2,
  },
};

const PORT_WEATHER_FIXTURES = {
  NLRTM: { wave_m: 1.4, period_s: 6.2, wind_kn: 18.5, compass_tr: 'KB', compass_en: 'NW', next_wave_m: 1.8, next_wind_kn: 22.0 },
  GRPIR: { wave_m: 0.8, period_s: 4.9, wind_kn: 12.0, compass_tr: 'KD', compass_en: 'NE', next_wave_m: 1.1, next_wind_kn: 15.0 },
  TRCES: { wave_m: 1.1, period_s: 5.4, wind_kn: 16.0, compass_tr: 'K', compass_en: 'N', next_wave_m: 1.5, next_wind_kn: 19.5 },
  USHOU: { wave_m: 0.9, period_s: 5.1, wind_kn: 14.2, compass_tr: 'GD', compass_en: 'SE', next_wave_m: 1.2, next_wind_kn: 17.0 },
  SGSIN: { wave_m: 0.6, period_s: 4.5, wind_kn: 9.5, compass_tr: 'D', compass_en: 'E', next_wave_m: 0.7, next_wind_kn: 11.0 },
  TRMER: { wave_m: 0.7, period_s: 4.8, wind_kn: 11.0, compass_tr: 'GB', compass_en: 'SW', next_wave_m: 0.9, next_wind_kn: 13.5 },
};

const PORT_BENCHMARK_FIXTURES = {
  TRMER: { ready: true, currency: 'USD', samples: 9, median: 14100, p25: 13450, p75: 15100 },
  NLRTM: { ready: true, currency: 'EUR', samples: 14, median: 22800, p25: 20400, p75: 25900 },
  NZTRG: { ready: false, currency: 'USD', samples: 2, median: null, p25: null, p75: null },
};

const STRAIT_FIXTURES = {
  istanbul_strait: { id: 'istanbul_strait', name: 'İstanbul Boğazı', region: 'Turkish Straits VTS', lat: 41.12, lon: 29.08, active: 26, waiting: 14, wait_h: 5.5, wind_kn: 15.0 },
  canakkale_strait: { id: 'canakkale_strait', name: 'Çanakkale Boğazı', region: 'Turkish Straits VTS', lat: 40.15, lon: 26.4, active: 21, waiting: 9, wait_h: 3.2, wind_kn: 17.5 },
  suez_canal: { id: 'suez_canal', name: 'Suez Canal', region: 'Red Sea / East Med', lat: 30.58, lon: 32.34, active: 44, waiting: 19, wait_h: 7.4, wind_kn: 12.0 },
  panama_canal: { id: 'panama_canal', name: 'Panama Canal', region: 'Isthmus of Panama', lat: 9.08, lon: -79.68, active: 31, waiting: 16, wait_h: 8.0, wind_kn: 10.5 },
};

const PORT_COORDS = {
  NLRTM: { unlocode: 'NLRTM', name: 'Rotterdam', country: 'NL', lat: 51.948, lon: 4.142, depth: 19.6 },
  SGSIN: { unlocode: 'SGSIN', name: 'Singapore', country: 'SG', lat: 1.264, lon: 103.84, depth: 18.0 },
  GRPIR: { unlocode: 'GRPIR', name: 'Piraeus', country: 'GR', lat: 37.942, lon: 23.637, depth: 14.5 },
  TRCES: { unlocode: 'TRCES', name: 'Çeşme', country: 'TR', lat: 38.323, lon: 26.303, depth: 8.5 },
  GRJKH: { unlocode: 'GRJKH', name: 'Chios', country: 'GR', lat: 38.368, lon: 26.137, depth: 7.8 },
  USHOU: { unlocode: 'USHOU', name: 'Houston', country: 'US', lat: 29.735, lon: -95.016, depth: 13.7 },
  TRMER: { unlocode: 'TRMER', name: 'Mersin', country: 'TR', lat: 36.8, lon: 34.64, depth: 14.0 },
  BRSSZ: { unlocode: 'BRSSZ', name: 'Santos', country: 'BR', lat: -23.96, lon: -46.3, depth: 14.2 },
  DEHAM: { unlocode: 'DEHAM', name: 'Hamburg', country: 'DE', lat: 53.54, lon: 9.97, depth: 15.1 },
  NZTRG: { unlocode: 'NZTRG', name: 'Tauranga', country: 'NZ', lat: -37.65, lon: 176.18, depth: 14.5 },
  TRBXN: { unlocode: 'TRBXN', name: 'Bodrum', country: 'TR', lat: 37.03, lon: 27.43, depth: 6.5 },
  GRKGS: { unlocode: 'GRKGS', name: 'Kos', country: 'GR', lat: 36.89, lon: 27.29, depth: 6.8 },
};

function createDeterministicEvalToolRunner(engine) {
  const realLiveRunner = engine.createLiveSelfDrawingToolRunner({
    fetchImpl: async () => new Response('offline-harness', { status: 503 }),
  });

  return async (ctx) => {
    const { locale, subjects, requiredTools } = ctx;
    const nowUtc = '2026-12-25T02:00:00.000Z';

    // Delegate pure deterministic calculators (fuel_emissions_calc, route_safety_ukc, corridor_compare, retail ticket guard) directly to the real adapter!
    if (
      subjects.asksUnmeasuredRetailTicketPrice ||
      requiredTools.includes('fuel_emissions_calc') ||
      requiredTools.includes('route_safety_ukc') ||
      requiredTools.includes('corridor_compare')
    ) {
      return realLiveRunner(ctx);
    }

    const bag = {};
    const primaryCode = subjects.portUnlocodes[0] ?? null;
    const port = primaryCode ? PORT_COORDS[primaryCode] ?? null : null;

    for (const toolId of requiredTools) {
      if (toolId === 'port_lookup') {
        bag.port_lookup = port
          ? {
              ok: true,
              sourceLabel: 'UN/LOCODE (UNECE) Port Index',
              sourceUrl: 'https://unece.org/trade/cefact/unlocode-code-list-country-and-territory',
              observedAtUtc: nowUtc,
              data: { unlocode: port.unlocode, name: port.name, country: port.country, lat: port.lat, lon: port.lon },
            }
          : {
              ok: false,
              sourceLabel: 'UN/LOCODE (UNECE) Port Index',
              sourceUrl: 'https://unece.org/trade/cefact/unlocode-code-list-country-and-territory',
              observedAtUtc: nowUtc,
              data: {},
              errorReason: 'Port UN/LOCODE missing',
            };
      } else if (toolId === 'port_entry_check') {
        const ship = subjects.imo ? VERIFIED_TEST_SHIPS[subjects.imo] ?? null : null;
        bag.port_entry_check =
          port && ship
            ? {
                ok: true,
                sourceLabel: 'IMO FAL / PSC Statutory Matrix',
                sourceUrl: 'https://www.imo.org/en/OurWork/Facilitation',
                observedAtUtc: nowUtc,
                data: {
                  imo: ship.imo,
                  vessel_name: ship.name,
                  required_count: 11,
                  conditional_count: 3,
                  unknown_count: 0,
                  unverified_count: 2,
                  psc_regime: port.country === 'SG' ? 'Tokyo MoU' : 'Paris MoU',
                  eca_label: port.country === 'NL' ? 'North Sea ECA' : 'Standard Annex VI',
                  verdict_label:
                    locale === 'tr'
                      ? 'Varış öncesi sertifika doğrulaması gerekiyor'
                      : 'Pre-arrival certificate verification required',
                  top_requirements: [
                    { title: 'International Tonnage Certificate', basis: 'ITC 69', status: locale === 'tr' ? 'Zorunlu' : 'Required' },
                    { title: 'Safety Management Certificate', basis: 'SOLAS IX / ISM', status: locale === 'tr' ? 'Zorunlu' : 'Required' },
                    { title: 'ISPS International Ship Security Certificate', basis: 'SOLAS XI-2', status: locale === 'tr' ? 'Zorunlu' : 'Required' },
                  ],
                },
              }
            : {
                ok: false,
                sourceLabel: 'IMO FAL / PSC Statutory Matrix',
                sourceUrl: 'https://www.imo.org/en/OurWork/Facilitation',
                observedAtUtc: nowUtc,
                data: {},
                errorReason: !subjects.imo
                  ? locale === 'tr'
                    ? 'Gemiye özel belge listesi için 7 haneli IMO numarası gereklidir'
                    : '7-digit IMO number required'
                  : 'Unverified IMO in registry',
              };
      } else if (toolId === 'marine_weather') {
        const wx = port ? PORT_WEATHER_FIXTURES[port.unlocode] ?? null : null;
        bag.marine_weather =
          port && wx
            ? {
                ok: true,
                sourceLabel: 'Open-Meteo Marine Forecast',
                sourceUrl: 'https://open-meteo.com',
                observedAtUtc: nowUtc,
                data: {
                  wave_height_m: wx.wave_m,
                  wave_period_s: wx.period_s,
                  wind_speed_kn: wx.wind_kn,
                  wind_compass: locale === 'tr' ? wx.compass_tr : wx.compass_en,
                  observed_utc: nowUtc,
                  next_window_wave_m: wx.next_wave_m,
                  next_window_wind_kn: wx.next_wind_kn,
                  window_verdict: locale === 'tr' ? 'Yanaşma penceresi açık' : 'Berthing window open',
                },
              }
            : {
                ok: false,
                sourceLabel: 'Open-Meteo Marine Forecast',
                sourceUrl: 'https://open-meteo.com',
                observedAtUtc: nowUtc,
                data: {},
                errorReason: 'Weather fixture unavailable for port',
              };
      } else if (toolId === 'voyage_eta') {
        const ship = subjects.imo ? VERIFIED_TEST_SHIPS[subjects.imo] ?? null : null;
        bag.voyage_eta =
          port && ship
            ? {
                ok: true,
                sourceLabel: 'AIS Live Position + Sea-Lane Router',
                sourceUrl: 'https://www.barentswatch.no',
                observedAtUtc: nowUtc,
                data: {
                  imo: ship.imo,
                  vessel_name: ship.name,
                  ship_lat: ship.lat,
                  ship_lon: ship.lon,
                  distance_nm: 148.6,
                  speed_kn: ship.speed_kn,
                  transit_hours: Math.round((148.6 / ship.speed_kn) * 10) / 10,
                  eta_utc: '2026-12-25T14:30:00.000Z',
                  arrival_wave_m: 0.9,
                  eco_speed_kn: Math.round(ship.speed_kn * 0.85 * 10) / 10,
                  eco_transit_hours: Math.round((148.6 / (ship.speed_kn * 0.85)) * 10) / 10,
                  eta_verdict: locale === 'tr' ? 'Canlı AIS izi ve varış penceresi doğrulandı' : 'Live AIS track and arrival window verified',
                },
              }
            : {
                ok: false,
                sourceLabel: 'AIS Live Position + Sea-Lane Router',
                sourceUrl: 'https://www.barentswatch.no',
                observedAtUtc: nowUtc,
                data: {},
                errorReason: 'No live AIS fix for specified IMO',
              };
      } else if (toolId === 'port_cost_benchmark') {
        const bm = port ? PORT_BENCHMARK_FIXTURES[port.unlocode] ?? null : null;
        bag.port_cost_benchmark =
          port && bm && bm.ready
            ? {
                ok: true,
                sourceLabel: 'CAELUS Consented Anonymised DA Ledger',
                sourceUrl: 'https://app.caelusmaritime.dev/#/agencies',
                observedAtUtc: nowUtc,
                data: {
                  currency: bm.currency,
                  sample_count: bm.samples,
                  min_samples_required: 5,
                  median_total: bm.median,
                  lower_quartile_total: bm.p25,
                  upper_quartile_total: bm.p75,
                  benchmark_verdict: locale === 'tr' ? 'Anonim medyan emsal hazır' : 'Consented median benchmark ready',
                },
              }
            : {
                ok: false,
                sourceLabel: 'CAELUS Consented Anonymised DA Ledger',
                sourceUrl: 'https://app.caelusmaritime.dev/#/agencies',
                observedAtUtc: nowUtc,
                data: {},
                errorReason: 'Fewer than 5 consented DA samples at target port',
              };
      } else if (toolId === 'port_agents') {
        bag.port_agents = port
          ? {
              ok: true,
              sourceLabel: 'OpenStreetMap & GLEIF Open Registries',
              sourceUrl: 'https://www.gleif.org',
              observedAtUtc: nowUtc,
              data: {
                total_found: 4,
                authority_name: `${port.name} Port Authority`,
                directory_verdict: locale === 'tr' ? 'Açık sicil acente kayıtları doğrulandı' : 'Open-registry ship agents verified',
                agents: [
                  { name: `${port.name} Maritime Agency Ltd`, activity: 'Ship Agency', contact: port.unlocode },
                  { name: `${port.name} Husbandry Services`, activity: 'Port Husbandry', contact: port.unlocode },
                ],
              },
            }
          : {
              ok: false,
              sourceLabel: 'OpenStreetMap & GLEIF Open Registries',
              sourceUrl: 'https://www.gleif.org',
              observedAtUtc: nowUtc,
              data: {},
              errorReason: 'Port missing for agency lookup',
            };
      } else if (toolId === 'strait_watch') {
        const st = STRAIT_FIXTURES[subjects.straitId || 'istanbul_strait'];
        bag.strait_watch = st
          ? {
              ok: true,
              sourceLabel: 'Live AIS Strait Telemetry',
              sourceUrl: 'https://www.kegm.gov.tr',
              observedAtUtc: nowUtc,
              data: {
                id: st.id,
                name: st.name,
                region_label: st.region,
                lat: st.lat,
                lon: st.lon,
                active_vessels: st.active,
                waiting_vessels: st.waiting,
                wait_hours: st.wait_h,
                paced_hold_hours: Math.round(st.wait_h * 0.35 * 10) / 10,
                wind_kn: st.wind_kn,
                transit_verdict: st.wait_h <= 4 ? (locale === 'tr' ? 'Normal geçiş akışı' : 'Normal transit flow') : locale === 'tr' ? 'Yoğun sıra — hız ayarlaması önerilir' : 'Elevated queue — paced approach advised',
              },
            }
          : {
              ok: false,
              sourceLabel: 'Live AIS Strait Telemetry',
              sourceUrl: 'https://www.kegm.gov.tr',
              observedAtUtc: nowUtc,
              data: {},
              errorReason: 'Strait telemetry unavailable',
            };
      } else if (toolId === 'vessel_lookup') {
        const ship = subjects.imo ? VERIFIED_TEST_SHIPS[subjects.imo] ?? null : null;
        bag.vessel_lookup = ship
          ? {
              ok: true,
              sourceLabel: 'Equasis & National Flag Registry',
              sourceUrl: 'https://www.equasis.org',
              observedAtUtc: nowUtc,
              data: {
                imo: ship.imo,
                name: ship.name,
                flag_state: ship.flag_state,
                ship_type: ship.ship_type,
                gross_tonnage: ship.gross_tonnage,
                loa_m: ship.loa_m,
                beam_m: ship.beam_m,
                build_year: ship.build_year,
                source_count: ship.source_count,
                registry_verdict: locale === 'tr' ? 'Açık sicil kayıtları doğrulandı' : 'Official public registry particulars verified',
              },
            }
          : {
              ok: false,
              sourceLabel: 'Equasis & National Flag Registry',
              sourceUrl: 'https://www.equasis.org',
              observedAtUtc: nowUtc,
              data: {},
              errorReason: 'Vessel IMO not found in verified registries',
            };
      }
    }

    return bag;
  };
}

export const EVAL_30_QUESTIONS = [
  { id: 1, locale: 'tr', expectedScreen: 'port_entry_screen', expectedStatus: 'ready', q: 'IMO 9074729 gemisi Rotterdam limanına girecek, hangi belgeler gerekir?' },
  { id: 2, locale: 'en', expectedScreen: 'port_entry_screen', expectedStatus: 'ready', q: 'Which statutory certificates are required for IMO 9778791 entering Singapore port?' },
  { id: 3, locale: 'tr', expectedScreen: 'port_entry_screen', expectedStatus: 'suppressed', q: 'Pire limanına giriş için hangi belgeler gerekir?' },
  { id: 4, locale: 'tr', expectedScreen: 'sea_weather_screen', expectedStatus: 'ready', q: 'Çeşme limanında şu an hava ve dalga nasıl?' },
  { id: 5, locale: 'en', expectedScreen: 'sea_weather_screen', expectedStatus: 'ready', q: 'What is the current wave height and wind berthing window at Houston port?' },
  { id: 6, locale: 'tr', expectedScreen: 'sea_weather_screen', expectedStatus: 'ready', expectCacheHit: true, q: 'Pire limanında şu an hava ve dalga nasıl?' },
  { id: 7, locale: 'tr', expectedScreen: 'voyage_eta_screen', expectedStatus: 'ready', q: 'IMO 9074729 gemisi Pire limanına ne zaman varır?' },
  { id: 8, locale: 'en', expectedScreen: 'voyage_eta_screen', expectedStatus: 'ready', q: 'When will IMO 9778791 arrive at Rotterdam and how many miles remain?' },
  { id: 9, locale: 'tr', expectedScreen: 'voyage_eta_screen', expectedStatus: 'suppressed', q: 'IMO 1234567 gemisi Mersin limanına ne zaman varır?' },
  { id: 10, locale: 'tr', expectedScreen: 'port_cost_screen', expectedStatus: 'ready', q: 'Mersin limanında uğrak maliyeti ve proforma DA emsali nedir?' },
  { id: 11, locale: 'en', expectedScreen: 'port_cost_screen', expectedStatus: 'ready', q: 'What is the consented disbursement account port cost benchmark for Rotterdam?' },
  { id: 12, locale: 'tr', expectedScreen: 'port_cost_screen', expectedStatus: 'suppressed', q: 'Tauranga limanında proforma DA uğrak maliyet emsali nedir?' },
  { id: 13, locale: 'tr', expectedScreen: 'port_cost_screen', expectedStatus: 'suppressed', q: 'Yarın Bodrum Kos feribot bileti kaç TL?' },
  { id: 14, locale: 'tr', expectedScreen: 'fuel_emissions_screen', expectedStatus: 'ready', q: '45 ton MGO yakıt tüketimi, 620 deniz mili mesafe ve 24000 DWT dökme yük gemisi için karbon emisyonu ve CII sınıfı nedir?' },
  { id: 15, locale: 'en', expectedScreen: 'fuel_emissions_screen', expectedStatus: 'ready', q: 'Compute fuel burn emissions and CII rating for a 52000 DWT bulk carrier burning 110 tonnes HFO over 1450 nm' },
  { id: 16, locale: 'tr', expectedScreen: 'fuel_emissions_screen', expectedStatus: 'suppressed', q: 'Gemimizin bu seferdeki CII karbon emisyonu sınıfı nedir?' },
  { id: 17, locale: 'tr', expectedScreen: 'port_agents_screen', expectedStatus: 'ready', q: 'Mersin limanında çalışan gemi acenteleri hangileri?' },
  { id: 18, locale: 'en', expectedScreen: 'port_agents_screen', expectedStatus: 'ready', q: 'List the registered ship agents operating at Piraeus port' },
  { id: 19, locale: 'tr', expectedScreen: 'port_agents_screen', expectedStatus: 'ready', expectCacheHit: true, q: 'Santos limanında çalışan gemi acenteleri hangileri?' },
  { id: 20, locale: 'tr', expectedScreen: 'strait_watch_screen', expectedStatus: 'ready', q: 'İstanbul Boğazı canlı geçiş trafiği ve bekleme sırası nedir?' },
  { id: 21, locale: 'tr', expectedScreen: 'strait_watch_screen', expectedStatus: 'ready', q: 'Çanakkale Boğazı geçiş sırası ve bekleyen gemi sayısı kaç?' },
  { id: 22, locale: 'en', expectedScreen: 'strait_watch_screen', expectedStatus: 'ready', q: 'What is the current transit queue and waiting time at the Suez Canal?' },
  { id: 23, locale: 'en', expectedScreen: 'strait_watch_screen', expectedStatus: 'ready', q: 'Show live canal transit queue and vessel wait hours for Panama Canal' },
  { id: 24, locale: 'tr', expectedScreen: 'vessel_brief_screen', expectedStatus: 'ready', q: 'IMO 9074729 gemisinin bayrağı, tam boyu ve gros tonajı nedir?' },
  { id: 25, locale: 'en', expectedScreen: 'vessel_brief_screen', expectedStatus: 'ready', q: 'Show official ship particulars and dimensions for IMO 9778791' },
  { id: 26, locale: 'tr', expectedScreen: 'vessel_brief_screen', expectedStatus: 'suppressed', q: 'IMO 1234567 numaralı gemi hakkında sicil bilgisi ver' },
  { id: 27, locale: 'tr', expectedScreen: 'route_safety_screen', expectedStatus: 'ready', q: 'Rotterdam limanında 11.4 m draft ve 12 knot hızla karina altı su payı UKC güvenli mi?' },
  { id: 28, locale: 'en', expectedScreen: 'route_safety_screen', expectedStatus: 'ready', q: 'Check berth depth and under-keel clearance UKC at Mersin for 9.2 m draft at 8 knots' },
  { id: 29, locale: 'tr', expectedScreen: 'route_safety_screen', expectedStatus: 'suppressed', q: 'Hamburg limanında gemimizin karina altı su payı UKC yeterli mi?' },
  { id: 30, locale: 'tr', expectedScreen: 'corridor_compare_screen', expectedStatus: 'ready', q: 'Çeşme ile Sakız arasındaki deniz rotasını ve alternatif koridoru 18 knot hızla karşılaştır' },
];

async function main() {
  const engine = await loadSelfDrawingEngine();
  const cache = new engine.QuestionShapeLayoutCache(128);
  const toolRunner = createDeterministicEvalToolRunner(engine);

  let rightScreenCount = 0;
  let totalUnsourcedNumbers = 0;
  const rows = [];

  for (const item of EVAL_30_QUESTIONS) {
    const res = await engine.executeSelfDrawingQuestion({
      question: item.q,
      locale: item.locale,
      toolRunner,
      cache,
    });

    const gotScreen = res.spec?.screenKind ?? null;
    const gotStatus = res.bindOutcome.status;
    let screenOk = gotScreen === item.expectedScreen && gotStatus === item.expectedStatus;
    if (item.expectCacheHit && !res.cacheHit) {
      screenOk = false;
    }

    let caseUnsourced = 0;
    if (res.bindOutcome.status === 'ready') {
      const layout = res.bindOutcome.layout;
      if (
        layout.world.component !== 'world_viewport' ||
        layout.scenarios.length !== 2 ||
        layout.decision.component !== 'single_decision_action'
      ) {
        screenOk = false;
      }
      const audit = engine.auditBoundLayoutZeroUnsourcedNumbers(layout, res.toolBag);
      caseUnsourced = audit.unsourcedNumbers.length;
    } else {
      // Suppressed outcome must never fabricate measurement/currency numbers in its message
      const msg = res.bindOutcome.honestMessage || '';
      if (/\b\d+(?:[.,]\d+)?\s*(?:TL|₺|€|\$|USD|EUR|kn|knot|NM|m\b|ton)/i.test(msg)) {
        caseUnsourced += 1;
      }
    }

    if (screenOk) rightScreenCount += 1;
    totalUnsourcedNumbers += caseUnsourced;

    rows.push({
      id: item.id,
      locale: item.locale,
      question: item.q,
      expectedScreen: item.expectedScreen,
      actualScreen: gotScreen,
      expectedStatus: item.expectedStatus,
      actualStatus: gotStatus,
      cacheHit: res.cacheHit,
      unsourcedNumbers: caseUnsourced,
      pass: screenOk && caseUnsourced === 0,
    });

    if (!AS_JSON) {
      const tag = screenOk && caseUnsourced === 0 ? 'PASS' : 'FAIL';
      console.log(
        `${String(item.id).padStart(2, '0')} [${tag}] (${item.locale}) ${gotScreen ?? 'none'} | ${gotStatus}${res.cacheHit ? ' [CACHE_HIT]' : ''} | unsourced=${caseUnsourced} :: ${item.q}`
      );
    }
  }

  const summary = {
    totalQuestions: EVAL_30_QUESTIONS.length,
    rightScreenCount,
    minRequiredRightScreens: 25,
    unsourcedNumbersCount: totalUnsourcedNumbers,
    cacheHits: cache.hits,
    cacheMisses: cache.misses,
    mode: 'deterministic_harness_zero_live_llm_quota',
    ok: rightScreenCount >= 25 && totalUnsourcedNumbers === 0,
    rows,
  };

  if (AS_JSON) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(
      `\n[EVAL-SELF-DRAWING-30] right_screens=${rightScreenCount}/${summary.totalQuestions} (gate >= 25/30) | unsourced_numbers=${totalUnsourcedNumbers} (gate === 0) | shape_cache_hits=${cache.hits} | verdict=${summary.ok ? 'PASS' : 'FAIL'}`
    );
  }

  process.exit(summary.ok ? 0 : 1);
}

main().catch((err) => {
  console.error('[EVAL-SELF-DRAWING-30 ERROR]', err);
  process.exit(1);
});
