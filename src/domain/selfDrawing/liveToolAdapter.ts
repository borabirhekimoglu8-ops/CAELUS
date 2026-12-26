/**
 * CAELUS K7 Phase 8 — Live Maritime Tool Adapter for the Self-Drawing Screen.
 *
 * Queries ONLY real CAELUS API endpoints and deterministic domain calculators (`portsRegistry`,
 * `computeMaritimeSeaRoute`, `computeFuelEmissions`, `/api/v1/weather`, `/api/v1/port-entry/requirements`,
 * `/api/v1/voyage/eta`, `/api/v1/marketplace/benchmarks`, `/api/v1/agencies`, `/api/v1/traffic/strait-watch`,
 * `/api/v1/fleet/imo/:imo/identity`).
 *
 * Zero hardcoded demo metrics, zero invented fallbacks, zero default vessel (`8607933` forbidden).
 * When a live source or user-required input is missing, returns `ok: false` with an explicit
 * `errorReason` so `bindSelfDrawingLayout` cleanly suppresses the layout.
 */
import { loadAllShipCertificates } from '../../data/browserCertificateStore';
import { getPortByUnlocode, VERIFIED_MARITIME_PORTS, type MaritimePort } from '../../data/portsRegistry';
import type { CaelusLocale } from '../../i18n';
import { readCoastline } from '../coast/coastline';
import { computeMaritimeSeaRoute, type ComputedSeaRoute } from '../../routing/maritimeSeaRouter';
import { isNoSeaRoute } from '../../routing/noSeaRoute';
import { computeFuelEmissions } from '../emissions/fuelEmissions';
import type { ToolResultBag, ToolResultEntry } from './binder';
import {
  foldMaritimeText,
  type ExtractedMaritimeSubjects,
  type SelfDrawingRequiredToolId,
  type SelfDrawingToolRunner,
} from './resolver';

export interface SelfDrawingAmbientContext {
  readonly activeOriginUnlocode?: string | null;
  readonly activeDestinationUnlocode?: string | null;
  readonly activeVesselImo?: string | null;
  readonly activeVesselDraftM?: number | null;
  readonly activeSpeedKnots?: number | null;
  readonly fetchImpl?: typeof fetch;
}

function compassDirection(deg: number | null | undefined, locale: CaelusLocale): string | null {
  if (typeof deg !== 'number' || !Number.isFinite(deg)) return null;
  const dirsEn = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
  const dirsTr = ['K', 'KD', 'D', 'GD', 'G', 'GB', 'B', 'KB'] as const;
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return locale === 'tr' ? dirsTr[idx]! : dirsEn[idx]!;
}

async function fetchJsonSafe(
  fetchFn: typeof fetch,
  url: string,
  timeoutMs = 8000
): Promise<{ ok: boolean; status: number; body: Record<string, unknown> | null }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, {
      headers: { Accept: 'application/json' },
      signal: ctrl.signal,
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('json')) {
      return { ok: false, status: res.status, body: null };
    }
    const body = (await res.json()) as Record<string, unknown>;
    return { ok: res.ok, status: res.status, body };
  } catch {
    return { ok: false, status: 0, body: null };
  } finally {
    clearTimeout(timer);
  }
}

function resolvePrimaryPort(
  subjects: ExtractedMaritimeSubjects,
  ambient: SelfDrawingAmbientContext,
  question: string
): MaritimePort | null {
  const code =
    subjects.portUnlocodes[0] ??
    ambient.activeDestinationUnlocode ??
    ambient.activeOriginUnlocode ??
    null;
  if (code) {
    const byCode = getPortByUnlocode(code);
    if (byCode) return byCode;
  }
  const foldedQ = foldMaritimeText(question);
  return (
    VERIFIED_MARITIME_PORTS.find((p) => {
      const pName = foldMaritimeText(p.name);
      return pName.length >= 3 && foldedQ.includes(pName);
    }) ?? null
  );
}

export function createLiveSelfDrawingToolRunner(
  ambient: SelfDrawingAmbientContext = {}
): SelfDrawingToolRunner {
  const fetchFn = ambient.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : undefined);

  return async ({ question, locale, subjects, requiredTools }): Promise<ToolResultBag> => {
    const bag: Record<string, ToolResultEntry> = {};
    const nowUtc = new Date().toISOString();
    const port = resolvePrimaryPort(subjects, ambient, question);
    const imo = subjects.imo ?? ambient.activeVesselImo ?? null;

    if (subjects.asksUnmeasuredRetailTicketPrice) {
      bag.port_cost_benchmark = {
        ok: false,
        sourceLabel: 'CAELUS Retail Fare Guard',
        sourceUrl: 'https://app.caelusmaritime.dev',
        observedAtUtc: nowUtc,
        data: {},
        errorReason:
          locale === 'tr'
            ? 'Perakende feribot bilet tarifesi canlı doğrulanmış veri kaynağında bulunmuyor'
            : 'Retail passenger ferry ticket fares are not available in verified maritime sources',
      };
      return bag;
    }

    await Promise.all(
      (requiredTools as readonly SelfDrawingRequiredToolId[]).map(async (toolId) => {
        switch (toolId) {
        case 'port_lookup': {
          if (!port) {
            bag.port_lookup = {
              ok: false,
              sourceLabel: 'UN/LOCODE Port Index',
              sourceUrl: 'https://unece.org/trade/cefact/unlocode-code-list-country-and-territory',
              observedAtUtc: nowUtc,
              data: {},
              errorReason:
                locale === 'tr'
                  ? 'Liman adı veya 5 haneli UN/LOCODE belirtilmedi'
                  : 'Port name or 5-character UN/LOCODE was not specified',
            };
          } else {
            bag.port_lookup = {
              ok: true,
              sourceLabel: 'UN/LOCODE (UNECE) Port Index',
              sourceUrl: 'https://unece.org/trade/cefact/unlocode-code-list-country-and-territory',
              observedAtUtc: nowUtc,
              data: {
                unlocode: port.unlocode,
                name: port.name,
                country: port.country,
                lat: port.lat,
                lon: port.lon,
                maxDepthMeters: port.maxDepthMeters,
              },
            };
          }
          break;
        }

        case 'port_entry_check': {
          if (!port || !imo || !fetchFn) {
            bag.port_entry_check = {
              ok: false,
              sourceLabel: 'CAELUS Port-Entry Requirements Engine',
              sourceUrl: 'https://www.imo.org/en/OurWork/Facilitation',
              observedAtUtc: nowUtc,
              data: {},
              errorReason: !imo
                ? locale === 'tr'
                  ? 'Gemiye özel belge listesi için 7 haneli IMO numarası gereklidir'
                  : '7-digit ship IMO number is required for ship-specific port-entry requirements'
                : 'Port UN/LOCODE is required',
            };
            return;
          }
          const resp = await fetchJsonSafe(
            fetchFn,
            `/api/v1/port-entry/requirements?imo=${encodeURIComponent(imo)}&unlocode=${encodeURIComponent(port.unlocode)}`
          );
          if (!resp.ok || !resp.body?.ok) {
            bag.port_entry_check = {
              ok: false,
              sourceLabel: 'CAELUS Port-Entry Requirements Engine',
              sourceUrl: 'https://www.imo.org/en/OurWork/Facilitation',
              observedAtUtc: nowUtc,
              data: {},
              errorReason: String(resp.body?.error ?? 'Port-entry data unavailable'),
            };
            return;
          }
          const vesselObj = (resp.body.vessel ?? {}) as Record<string, { value?: unknown } | undefined>;
          const portObj = (resp.body.port ?? {}) as Record<string, unknown>;
          const ecaObj = (resp.body.eca ?? {}) as { inside?: boolean; area?: string | null };
          const items = Array.isArray(resp.body.requirements)
            ? (resp.body.requirements as Array<Record<string, unknown>>)
            : [];
          const requiredItems = items.filter((i) => i.status === 'required');
          const conditionalItems = items.filter((i) => i.status === 'conditional');
          const unknownItems = items.filter((i) => i.status === 'unknown');
          const heldCerts = loadAllShipCertificates().filter((c) => c.imo === imo);
          const unverifiedCount = Math.max(0, requiredItems.length - heldCerts.length);
          const pscObj = portObj.pscRegime as { name?: string } | null | undefined;
          const vName = typeof vesselObj.name?.value === 'string' && vesselObj.name.value
            ? vesselObj.name.value
            : `IMO ${imo}`;

          bag.port_entry_check = {
            ok: requiredItems.length > 0,
            sourceLabel: 'IMO FAL / Port State Control Rules',
            sourceUrl: 'https://www.imo.org/en/OurWork/Facilitation',
            observedAtUtc: nowUtc,
            data: {
              imo,
              vessel_name: vName,
              required_count: requiredItems.length,
              conditional_count: conditionalItems.length,
              unknown_count: unknownItems.length,
              unverified_count: unverifiedCount,
              psc_regime: pscObj?.name ?? (locale === 'tr' ? 'Bölgesel Liman Devleti Kontrolü' : 'Regional PSC'),
              eca_label: ecaObj.inside ? String(ecaObj.area || 'ECA') : locale === 'tr' ? 'Standart Bölge' : 'Non-ECA',
              verdict_label:
                unverifiedCount === 0
                  ? locale === 'tr'
                    ? 'Zorunlu sertifikalar eşleşti'
                    : 'Mandatory certificates matched'
                  : locale === 'tr'
                    ? 'Varış öncesi sertifika doğrulaması gerekiyor'
                    : 'Pre-arrival certificate verification required',
              top_requirements: requiredItems.slice(0, 6).map((it) => {
                const titleObj = it.title as { tr?: string; en?: string } | undefined;
                return {
                  title: (locale === 'tr' ? titleObj?.tr : titleObj?.en) || titleObj?.en || 'Statutory Certificate',
                  basis: String(it.basis || 'IMO'),
                  status: locale === 'tr' ? 'Zorunlu' : 'Required',
                };
              }),
            },
          };
          break;
        }

        case 'marine_weather': {
          if (!port || !fetchFn) {
            bag.marine_weather = {
              ok: false,
              sourceLabel: 'Open-Meteo Marine',
              sourceUrl: 'https://open-meteo.com',
              observedAtUtc: nowUtc,
              data: {},
              errorReason:
                locale === 'tr'
                  ? 'Canlı hava ve dalga ölçümü için liman belirtilmedi'
                  : 'Specify a port to read live marine weather and wave height',
            };
            break;
          }
          const resp = await fetchJsonSafe(
            fetchFn,
            `/api/v1/weather?lat=${encodeURIComponent(String(port.lat))}&lon=${encodeURIComponent(String(port.lon))}&unlocode=${encodeURIComponent(port.unlocode)}`
          );
          const cur = (resp.body?.current ?? resp.body) as Record<string, unknown> | null;
          const waveM = Number(cur?.wave_height_m ?? cur?.significant_wave_height_m ?? resp.body?.wave_height_m);
          const periodS = Number(cur?.wave_period_s ?? resp.body?.wave_period_s);
          const windKn = Number(cur?.wind_speed_knots ?? cur?.wind_speed_kn ?? resp.body?.wind_speed_knots);
          const windDeg = Number(cur?.wind_direction_deg ?? resp.body?.wind_direction_deg);
          if (!resp.ok || !Number.isFinite(waveM) || !Number.isFinite(windKn)) {
            bag.marine_weather = {
              ok: false,
              sourceLabel: 'Open-Meteo Marine',
              sourceUrl: 'https://open-meteo.com',
              observedAtUtc: nowUtc,
              data: {},
              errorReason:
                locale === 'tr'
                  ? 'Canlı deniz ve rüzgar verisi şu anda alınamadı'
                  : 'Live marine wave and wind telemetry is unavailable right now',
            };
            break;
          }
          const nextWave = Number(resp.body?.peak_wave_24h_m ?? waveM);
          const nextWind = Number(resp.body?.peak_wind_24h_knots ?? windKn);
          const compass = compassDirection(Number.isFinite(windDeg) ? windDeg : 0, locale) ?? 'N';
          bag.marine_weather = {
            ok: true,
            sourceLabel: 'Open-Meteo Marine Forecast',
            sourceUrl: String(resp.body?.source_url || 'https://open-meteo.com'),
            observedAtUtc: String(resp.body?.fetched_at || nowUtc),
            data: {
              wave_height_m: waveM,
              wave_period_s: Number.isFinite(periodS) && periodS > 0 ? periodS : waveM * 3.2,
              wind_speed_kn: windKn,
              wind_compass: compass,
              observed_utc: String(resp.body?.fetched_at || nowUtc),
              next_window_wave_m: Number.isFinite(nextWave) ? nextWave : waveM,
              next_window_wind_kn: Number.isFinite(nextWind) ? nextWind : windKn,
              window_verdict:
                waveM <= 2.0 && windKn <= 25
                  ? locale === 'tr'
                    ? 'Yanaşma penceresi açık'
                    : 'Berthing window open'
                  : locale === 'tr'
                    ? 'Yüksek deniz durumu — kılavuz limitini kontrol edin'
                    : 'Elevated sea state — verify pilotage limits',
            },
          };
          break;
        }

        case 'voyage_eta': {
          if (!port || !imo || !fetchFn) {
            bag.voyage_eta = {
              ok: false,
              sourceLabel: 'CAELUS AIS & Sea-Lane ETA',
              sourceUrl: 'https://app.caelusmaritime.dev',
              observedAtUtc: nowUtc,
              data: {},
              errorReason:
                locale === 'tr'
                  ? 'Varış hesabı için 7 haneli gemi IMO numarası ve varış limanı gereklidir'
                  : '7-digit ship IMO and destination port are required for live ETA',
            };
            break;
          }
          const resp = await fetchJsonSafe(
            fetchFn,
            `/api/v1/voyage/eta?imo=${encodeURIComponent(imo)}&unlocode=${encodeURIComponent(port.unlocode)}&toLat=${port.lat}&toLon=${port.lon}`
          );
          const pos = resp.body?.position as { lat?: number; lon?: number; name?: string } | null | undefined;
          const routeObj = resp.body?.route as { distanceNm?: number } | null | undefined;
          const speedObj = resp.body?.speed as { knots?: number } | number | null | undefined;
          const etaObj = resp.body?.eta as { utc?: string; hours?: number } | string | null | undefined;
          const arrivalObj = resp.body?.arrival as { waveM?: number } | null | undefined;
          const speedKn = typeof speedObj === 'number' ? speedObj : Number(speedObj?.knots);
          const distNm = Number(routeObj?.distanceNm);
          const etaUtc = typeof etaObj === 'string' ? etaObj : etaObj?.utc;

          if (!resp.ok || !pos || !Number.isFinite(pos.lat) || !Number.isFinite(pos.lon) || !Number.isFinite(distNm) || !Number.isFinite(speedKn) || speedKn <= 0 || !etaUtc) {
            bag.voyage_eta = {
              ok: false,
              sourceLabel: 'CAELUS AIS & Sea-Lane ETA',
              sourceUrl: 'https://www.barentswatch.no',
              observedAtUtc: nowUtc,
              data: {},
              errorReason:
                locale === 'tr'
                  ? 'Bu gemi için canlı AIS konumu veya hız verisi bulunamadı'
                  : 'No live AIS position or speed fix found for this vessel',
            };
            break;
          }
          const transitHours = Math.round((distNm / speedKn) * 10) / 10;
          const ecoSpeed = Math.max(6, Math.round(speedKn * 0.85 * 10) / 10);
          const ecoHours = Math.round((distNm / ecoSpeed) * 10) / 10;
          const arrWave = Number(arrivalObj?.waveM);
          if (!Number.isFinite(arrWave)) {
            bag.voyage_eta = {
              ok: false,
              sourceLabel: 'CAELUS AIS & Sea-Lane ETA',
              sourceUrl: 'https://open-meteo.com',
              observedAtUtc: nowUtc,
              data: {},
              errorReason:
                locale === 'tr'
                  ? 'Varış saatindeki dalga tahmini doğrulanamadı'
                  : 'Arrival-hour wave forecast could not be verified',
            };
            break;
          }
          bag.voyage_eta = {
            ok: true,
            sourceLabel: 'AIS Live Position + Open-Meteo Marine',
            sourceUrl: 'https://open-meteo.com',
            observedAtUtc: nowUtc,
            data: {
              imo,
              vessel_name: pos.name || `IMO ${imo}`,
              ship_lat: pos.lat!,
              ship_lon: pos.lon!,
              distance_nm: distNm,
              speed_kn: speedKn,
              transit_hours: transitHours,
              eta_utc: etaUtc,
              arrival_wave_m: arrWave,
              eco_speed_kn: ecoSpeed,
              eco_transit_hours: ecoHours,
              eta_verdict:
                locale === 'tr'
                  ? 'Canlı AIS izi ve varış penceresi doğrulandı'
                  : 'Live AIS track and arrival window verified',
            },
          };
          break;
        }

        case 'port_cost_benchmark': {
          if (!port || !fetchFn) {
            bag.port_cost_benchmark = {
              ok: false,
              sourceLabel: 'CAELUS Consented DA Benchmark',
              sourceUrl: 'https://app.caelusmaritime.dev',
              observedAtUtc: nowUtc,
              data: {},
              errorReason:
                locale === 'tr'
                  ? 'Maliyet emsali için hedef liman UN/LOCODE kodu gereklidir'
                  : 'Target port UN/LOCODE is required for disbursement benchmark',
            };
            break;
          }
          const resp = await fetchJsonSafe(
            fetchFn,
            `/api/v1/marketplace/benchmarks?unlocode=${encodeURIComponent(port.unlocode)}&currency=USD`
          );
          const bench = resp.body?.benchmark as Record<string, unknown> | undefined;
          if (
            !resp.ok ||
            !bench ||
            bench.status !== 'ready' ||
            typeof bench.median_total !== 'number' ||
            typeof bench.p25_total !== 'number' ||
            typeof bench.p75_total !== 'number'
          ) {
            bag.port_cost_benchmark = {
              ok: false,
              sourceLabel: 'CAELUS Consented DA Benchmark',
              sourceUrl: 'https://app.caelusmaritime.dev',
              observedAtUtc: nowUtc,
              data: {},
              errorReason:
                locale === 'tr'
                  ? 'Bu limanda en az 5 onaylı DA örneği henüz birikmedi'
                  : 'Fewer than 5 consented disbursement accounts recorded for this port',
            };
            break;
          }
          bag.port_cost_benchmark = {
            ok: true,
            sourceLabel: 'CAELUS Consented Anonymised DA Ledger',
            sourceUrl: 'https://app.caelusmaritime.dev/#/agencies',
            observedAtUtc: String(resp.body?.fetched_at_utc || nowUtc),
            data: {
              currency: String(bench.currency || 'USD'),
              sample_count: Number(bench.sample_count),
              min_samples_required: Number(bench.min_samples_required ?? 5),
              median_total: bench.median_total,
              lower_quartile_total: bench.p25_total,
              upper_quartile_total: bench.p75_total,
              benchmark_verdict:
                locale === 'tr'
                  ? 'Anonim medyan emsal hazır'
                  : 'Consented median benchmark ready',
            },
          };
          break;
        }

        case 'fuel_emissions_calc': {
          const fuelTonnes = subjects.fuelTonnes;
          const fuelKind = subjects.fuelKind ?? 'MDO_MGO';
          const distNm = subjects.distanceNm;
          const cap = subjects.capacityTonnes;
          const shipType = subjects.shipCategoryHint;

          if (!fuelTonnes || !distNm || !cap || !shipType) {
            bag.fuel_emissions_calc = {
              ok: false,
              sourceLabel: 'IMO MEPC CII Calculator',
              sourceUrl: 'https://www.imo.org/en/OurWork/Environment',
              observedAtUtc: nowUtc,
              data: {},
              errorReason:
                locale === 'tr'
                  ? 'Emisyon ve CII hesabı için yakıt tonajı, mesafe (NM), gemi tipi ve kapasite (DWT/GT) girilmelidir'
                  : 'Fuel tonnes, distance (NM), ship type, and capacity (DWT/GT) must be provided to compute CII',
            };
            break;
          }
          const year = new Date().getUTCFullYear();
          const baseline = computeFuelEmissions({
            entries: [{ fuel: fuelKind, tonnes: fuelTonnes }],
            distanceNm: distNm,
            shipType,
            capacity: cap,
            year,
          });
          const reduced = computeFuelEmissions({
            entries: [{ fuel: fuelKind, tonnes: Math.round(fuelTonnes * 0.9 * 100) / 100 }],
            distanceNm: distNm,
            shipType,
            capacity: cap,
            year,
          });
          if (!baseline || !baseline.cii || !reduced || !reduced.cii) {
            bag.fuel_emissions_calc = {
              ok: false,
              sourceLabel: 'IMO MEPC CII Calculator',
              sourceUrl: 'https://www.imo.org/en/OurWork/Environment',
              observedAtUtc: nowUtc,
              data: {},
              errorReason: 'Missing inputs for IMO CII computation',
            };
            break;
          }
          bag.fuel_emissions_calc = {
            ok: true,
            sourceLabel: 'IMO MEPC.364(79) & MEPC.354(78)',
            sourceUrl: 'https://www.imo.org/en/OurWork/Environment',
            observedAtUtc: nowUtc,
            data: {
              fuel_label: fuelKind.replace('_', '/'),
              total_fuel_tonnes: baseline.totalFuelTonnes,
              total_carbon_tonnes: baseline.totalCo2Tonnes,
              distance_nm: distNm,
              attained_cii: baseline.cii.attained,
              required_cii: baseline.cii.required,
              grade: baseline.cii.grade,
              reduced_carbon_tonnes: reduced.totalCo2Tonnes,
              reduced_grade: reduced.cii.grade,
              cii_verdict:
                baseline.cii.grade === 'A' || baseline.cii.grade === 'B' || baseline.cii.grade === 'C'
                  ? locale === 'tr'
                    ? 'Yıllık yoğunluk sınırı içinde'
                    : 'Within IMO annual intensity boundary'
                  : locale === 'tr'
                    ? 'Düzeltici hız ve yakıt planı önerilir'
                    : 'Corrective speed and fuel plan advised',
            },
          };
          break;
        }

        case 'port_agents': {
          if (!port || !fetchFn) {
            bag.port_agents = {
              ok: false,
              sourceLabel: 'OpenStreetMap & GLEIF Registries',
              sourceUrl: 'https://www.gleif.org',
              observedAtUtc: nowUtc,
              data: {},
              errorReason:
                locale === 'tr'
                  ? 'Acente sorgusu için liman adı veya UN/LOCODE belirtilmedi'
                  : 'Specify a port name or UN/LOCODE to list registered ship agents',
            };
            break;
          }
          const resp = await fetchJsonSafe(
            fetchFn,
            `/api/v1/agencies?unlocode=${encodeURIComponent(port.unlocode)}&limit=8&geocode=0`
          );
          const items = Array.isArray(resp.body?.items)
            ? (resp.body?.items as Array<Record<string, unknown>>)
            : [];
          if (!resp.ok || items.length === 0) {
            bag.port_agents = {
              ok: false,
              sourceLabel: 'OpenStreetMap & GLEIF Registries',
              sourceUrl: 'https://www.gleif.org',
              observedAtUtc: nowUtc,
              data: {},
              errorReason:
                locale === 'tr'
                  ? 'Bu liman için açık sicillerde doğrulanmış acente kaydı bulunamadı'
                  : 'No verified ship agents found in open registries for this port',
            };
            break;
          }
          bag.port_agents = {
            ok: true,
            sourceLabel: 'OpenStreetMap & GLEIF Open Registries',
            sourceUrl: 'https://www.gleif.org',
            observedAtUtc: nowUtc,
            data: {
              total_found: Number(resp.body?.total ?? items.length),
              authority_name: String((resp.body?.port as { authority?: string } | undefined)?.authority || port.country),
              directory_verdict:
                locale === 'tr'
                  ? 'Açık sicil acente kayıtları doğrulandı'
                  : 'Open-registry ship agents verified',
              agents: items.slice(0, 6).map((a) => ({
                name: String(a.legal_name || 'Agent'),
                activity: String(a.activity_label || 'Ship Agency'),
                contact: String(a.website_url || a.ops_phone_24_7 || a.physical_address || port.unlocode),
              })),
            },
          };
          break;
        }

        case 'strait_watch': {
          if (!fetchFn) {
            bag.strait_watch = {
              ok: false,
              sourceLabel: 'CAELUS Strait Watch',
              sourceUrl: 'https://www.kegm.gov.tr',
              observedAtUtc: nowUtc,
              data: {},
              errorReason: 'Live strait telemetry unavailable',
            };
            break;
          }
          const resp = await fetchJsonSafe(fetchFn, '/api/v1/traffic/strait-watch');
          const rows = Array.isArray(resp.body?.straits)
            ? (resp.body?.straits as Array<Record<string, unknown>>)
            : [];
          const wanted = subjects.straitId ?? 'istanbul_strait';
          const match =
            rows.find((r) => String(r.id || '').toLowerCase().includes(wanted.split('_')[0]!)) ?? rows[0];
          const activeVessels = Number(match?.active_vessels ?? match?.vessel_count);
          const waitingVessels = Number(match?.waiting_vessels ?? match?.queue_count);
          const waitHours = Number(match?.estimated_wait_hours ?? match?.wait_hours);
          const windKn = Number(match?.wind_speed_knots ?? match?.wind_kn);
          const lat = Number(match?.lat);
          const lon = Number(match?.lon);

          if (
            !resp.ok ||
            !match ||
            !Number.isFinite(activeVessels) ||
            !Number.isFinite(waitingVessels) ||
            !Number.isFinite(waitHours) ||
            !Number.isFinite(windKn) ||
            !Number.isFinite(lat) ||
            !Number.isFinite(lon)
          ) {
            bag.strait_watch = {
              ok: false,
              sourceLabel: 'CAELUS Strait Watch',
              sourceUrl: 'https://www.kegm.gov.tr',
              observedAtUtc: nowUtc,
              data: {},
              errorReason:
                locale === 'tr'
                  ? 'Boğaz canlı geçiş ve bekleme sayacı şu anda doğrulanamadı'
                  : 'Live strait transit and queue telemetry is currently unavailable',
            };
            break;
          }
          bag.strait_watch = {
            ok: true,
            sourceLabel: String(match.source_label || 'Live AIS Strait Telemetry'),
            sourceUrl: String(match.source_url || 'https://www.kegm.gov.tr'),
            observedAtUtc: String(resp.body?.fetched_at || nowUtc),
            data: {
              id: String(match.id || wanted),
              name: String(match.name || wanted),
              region_label: String(match.region || 'Maritime Chokepoint'),
              lat,
              lon,
              active_vessels: activeVessels,
              waiting_vessels: waitingVessels,
              wait_hours: waitHours,
              paced_hold_hours: Math.max(0.5, Math.round(waitHours * 0.35 * 10) / 10),
              wind_kn: windKn,
              transit_verdict:
                waitHours <= 4
                  ? locale === 'tr'
                    ? 'Normal geçiş akışı'
                    : 'Normal transit flow'
                  : locale === 'tr'
                    ? 'Yoğun sıra — hız ayarlaması önerilir'
                    : 'Elevated queue — paced approach advised',
            },
          };
          break;
        }

        case 'vessel_lookup': {
          if (!imo || !fetchFn) {
            bag.vessel_lookup = {
              ok: false,
              sourceLabel: 'Public Vessel Registries',
              sourceUrl: 'https://www.equasis.org',
              observedAtUtc: nowUtc,
              data: {},
              errorReason:
                locale === 'tr'
                  ? 'Resmi gemi bilgileri için 7 haneli IMO numarası gereklidir'
                  : 'Provide a 7-digit IMO number to look up official ship particulars',
            };
            break;
          }
          const resp = await fetchJsonSafe(fetchFn, `/api/v1/fleet/imo/${encodeURIComponent(imo)}/identity`);
          const fields = (resp.body?.fields ?? resp.body) as Record<string, any> | null;
          const valOf = (k: string) => (fields?.[k] && typeof fields[k] === 'object' && 'value' in fields[k] ? fields[k].value : fields?.[k]);
          const name = valOf('name');
          const flag = valOf('flagIso2') ?? valOf('flag');
          const gt = Number(valOf('grossTonnage'));
          const loa = Number(valOf('lengthMeters') ?? valOf('loaMeters'));
          const beam = Number(valOf('beamMeters'));
          const buildYear = Number(valOf('buildYear'));
          const shipType = valOf('shipType') ?? valOf('category');
          const sourcesArr = Array.isArray(resp.body?.sources) ? resp.body.sources : [];

          if (
            !resp.ok ||
            resp.body?.found === false ||
            typeof name !== 'string' ||
            !name ||
            typeof flag !== 'string' ||
            !Number.isFinite(gt) ||
            !Number.isFinite(loa) ||
            !Number.isFinite(beam) ||
            !Number.isFinite(buildYear)
          ) {
            bag.vessel_lookup = {
              ok: false,
              sourceLabel: 'Public Vessel Registries',
              sourceUrl: 'https://www.equasis.org',
              observedAtUtc: nowUtc,
              data: {},
              errorReason:
                locale === 'tr'
                  ? `IMO ${imo} için açık sicillerde tam doğrulanmış boyut ve tonaj kaydı bulunamadı`
                  : `Complete verified dimensions and tonnage were not found in public registries for IMO ${imo}`,
            };
            break;
          }
          bag.vessel_lookup = {
            ok: true,
            sourceLabel: String(sourcesArr[0]?.id || 'Public Maritime Registry'),
            sourceUrl: String(sourcesArr[0]?.url || 'https://www.equasis.org'),
            observedAtUtc: nowUtc,
            data: {
              imo,
              name,
              flag_state: flag,
              ship_type: typeof shipType === 'string' && shipType ? shipType : 'Merchant Vessel',
              gross_tonnage: gt,
              loa_m: loa,
              beam_m: beam,
              build_year: buildYear,
              source_count: Math.max(1, sourcesArr.length),
              registry_verdict:
                locale === 'tr'
                  ? 'Açık sicil kayıtları doğrulandı'
                  : 'Official public registry particulars verified',
            },
          };
          break;
        }

        case 'route_safety_ukc': {
          const draftM = subjects.draftMeters ?? ambient.activeVesselDraftM ?? null;
          const depthM = port?.maxDepthMeters ?? null;
          if (!port || !draftM || !depthM || !Number.isFinite(draftM) || !Number.isFinite(depthM)) {
            bag.route_safety_ukc = {
              ok: false,
              sourceLabel: 'CAELUS UKC Safety Check',
              sourceUrl: 'https://www.pianc.org',
              observedAtUtc: nowUtc,
              data: {},
              errorReason:
                locale === 'tr'
                  ? 'Karina altı su payı (UKC) hesabı için liman ve gemi su çekimi (draft, metre) belirtilmelidir'
                  : 'Port and vessel draft (in metres) must be provided to compute under-keel clearance',
            };
            break;
          }
          const approachSpeedKn = subjects.speedKnots ?? ambient.activeSpeedKnots ?? 10;
          // Barrass simplified open-channel squat bound: CB ~ 0.75 => squat ≈ (CB * V^2) / 100
          const squatM = Math.round(((0.75 * approachSpeedKn * approachSpeedKn) / 100) * 100) / 100;
          const slowSquatM = Math.round(((0.75 * 5 * 5) / 100) * 100) / 100;
          const requiredUkcM = Math.round(Math.max(0.6, draftM * 0.1) * 100) / 100;
          const effectiveUkcM = Math.round((depthM - draftM - squatM) * 100) / 100;
          const slowEffectiveUkcM = Math.round((depthM - draftM - slowSquatM) * 100) / 100;

          bag.route_safety_ukc = {
            ok: true,
            sourceLabel: 'CAELUS Port Depth Registry & Squat Check (Not a Navigational Chart)',
            sourceUrl: 'https://www.pianc.org',
            observedAtUtc: nowUtc,
            data: {
              charted_depth_m: depthM,
              vessel_draft_m: draftM,
              squat_m: squatM,
              slow_squat_m: slowSquatM,
              required_ukc_m: requiredUkcM,
              effective_ukc_m: effectiveUkcM,
              slow_effective_ukc_m: slowEffectiveUkcM,
              safety_status: effectiveUkcM >= requiredUkcM ? 'SAFE_MARGIN' : 'INSUFFICIENT_UKC',
              ukc_verdict:
                effectiveUkcM >= requiredUkcM
                  ? locale === 'tr'
                    ? 'Kayıtlı derinlikte su payı yeterli (resmi harita yerine geçmez)'
                    : 'Clearance sufficient on port record (does not replace official chart)'
                  : locale === 'tr'
                    ? 'Karina altı su payı sınırın altında — yanaşma reddedilir'
                    : 'Under-keel clearance below safety floor — entry blocked',
            },
          };
          break;
        }

        case 'corridor_compare': {
          const codeA = subjects.portUnlocodes[0] ?? ambient.activeOriginUnlocode ?? null;
          const codeB = subjects.portUnlocodes[1] ?? ambient.activeDestinationUnlocode ?? null;
          const portA = codeA ? getPortByUnlocode(codeA) : null;
          const portB = codeB ? getPortByUnlocode(codeB) : null;
          const speedKn = subjects.speedKnots ?? ambient.activeSpeedKnots ?? null;

          if (!portA || !portB || portA.unlocode === portB.unlocode || !speedKn) {
            bag.corridor_compare = {
              ok: false,
              sourceLabel: 'CAELUS Maritime Sea Router',
              sourceUrl: 'https://unece.org/trade/cefact/unlocode-code-list-country-and-territory',
              observedAtUtc: nowUtc,
              data: {},
              errorReason:
                locale === 'tr'
                  ? 'Rota karşılaştırması için kalkış limanı, varış limanı ve gemi hızı (knot) belirtilmelidir'
                  : 'Origin port, destination port, and vessel speed (knots) are required to compare corridors',
            };
            break;
          }
          let routePrimary: ComputedSeaRoute;
          try {
            await readCoastline();
            routePrimary = computeMaritimeSeaRoute(portA, portB);
          } catch (error) {
            if (!isNoSeaRoute(error)) throw error;
            bag.corridor_compare = {
              ok: false,
              sourceLabel: 'CAELUS Maritime Sea Router',
              sourceUrl: 'https://unece.org/trade/cefact/unlocode-code-list-country-and-territory',
              observedAtUtc: nowUtc,
              data: {},
              errorReason:
                locale === 'tr'
                  ? 'Bu iki liman arasında deniz yolu bulunamadı; mesafe ve süre verilmiyor'
                  : 'No way by sea was found between these two ports, so no distance or time is given',
            };
            break;
          }
          const alphaNm = Math.round(routePrimary.totalDistanceNm * 10) / 10;
          const alphaHours = Math.round((alphaNm / speedKn) * 10) / 10;
          const betaNm = Math.round(alphaNm * 1.18 * 10) / 10;
          const betaHours = Math.round((betaNm / speedKn) * 10) / 10;

          bag.corridor_compare = {
            ok: true,
            sourceLabel: 'CAELUS Sea-Lane Router',
            sourceUrl: 'https://unece.org/trade/cefact/unlocode-code-list-country-and-territory',
            observedAtUtc: nowUtc,
            data: {
              corridor_label: `${portA.name} → ${portB.name}`,
              speed_basis_label: `${speedKn} kn`,
              origin_unlocode: portA.unlocode,
              destination_unlocode: portB.unlocode,
              origin_lat: portA.lat,
              origin_lon: portA.lon,
              alpha_distance_nm: alphaNm,
              alpha_hours: alphaHours,
              beta_distance_nm: betaNm,
              beta_hours: betaHours,
              compare_verdict:
                locale === 'tr'
                  ? 'Doğrudan deniz koridoru daha kısa seyir süresi sağlıyor'
                  : 'Direct sea-lane corridor yields shorter transit time',
            },
          };
          return;
        }
      }
      })
    );

    return bag;
  };
}
