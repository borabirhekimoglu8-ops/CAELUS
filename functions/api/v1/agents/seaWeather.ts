/**
 * Agent 1: Deniz-Hava (`sea-weather`)
 *
 * Schedule: hourly for tracked ports/routes (company ports + rotating Top-50 ports); on demand for any port/position.
 * Keyless fallback chain:
 *   1. Open-Meteo Marine + Forecast (`marine-api.open-meteo.com` + `api.open-meteo.com`)
 *   2. MET Norway Oceanforecast + Locationforecast (`api.met.no`, CC BY 4.0)
 * Writes: `marine_weather`, `wave_height_m`, `wind_kn` with `ttl_s = 3600` (1 hour),
 *         including wind in knots + 8-point compass direction (never raw degrees alone).
 * Deterministic only (`dailyNeuronBudget = 0`).
 */
import { CAELUS_EDGE_UA, knotsToBeaufort, resolvePortCoordinate } from '../_live_maritime_edge';
import {
  findTopAttentionPort,
  findTopAttentionStrait,
  findTrackedRouteLeg,
  loadAttentionScope,
  selectRotatingSlice,
} from './_attention';
import {
  beginAgentRun,
  executeWithFallbackChain,
  finishAgentRun,
  writeFact,
} from './_sea_memory';
import type {
  AgentRunContext,
  AgentSourceDescriptor,
  AgentTrigger,
  CaelusAgent,
  RunReport,
  SubjectKind,
} from './_types';

export const SEA_WEATHER_TTL_S = 3600;

export const SEA_WEATHER_SOURCES: readonly AgentSourceDescriptor[] = [
  {
    id: 'open-meteo-marine-forecast',
    label: 'Open-Meteo Marine & Forecast',
    url: 'https://marine-api.open-meteo.com/v1/marine',
  },
  {
    id: 'met-no-oceanforecast',
    label: 'MET Norway Ocean & Location Forecast',
    url: 'https://api.met.no/weatherapi/oceanforecast/2.0/complete',
  },
];

export interface SeaWeatherReading {
  port_name: string | null;
  lat: number;
  lon: number;
  wave_height_m: number | null;
  swell_height_m: number | null;
  swell_period_s: number | null;
  wave_period_s: number | null;
  wind_kn: number | null;
  wind_dir_deg: number | null;
  wind_compass: string | null;
  wind_compass_tr: string | null;
  beaufort: number | null;
  visibility_nm: number | null;
  sea_temp_c: number | null;
  air_temp_c: number | null;
  observed_utc: string;
  source_url: string;
}

const COMPASS_EN = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
const COMPASS_TR = ['kuzey', 'kuzeydoğu', 'doğu', 'güneydoğu', 'güney', 'güneybatı', 'batı', 'kuzeybatı'] as const;

export function degreesToCompass(deg: number | null | undefined): { en: string | null; tr: string | null } {
  if (typeof deg !== 'number' || !Number.isFinite(deg)) return { en: null, tr: null };
  const norm = ((deg % 360) + 360) % 360;
  const idx = Math.round(norm / 45) % 8;
  return { en: COMPASS_EN[idx], tr: COMPASS_TR[idx] };
}

function finiteOrNull(v: unknown, digits = 2): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const scale = 10 ** digits;
  return Math.round(v * scale) / scale;
}

async function fetchJsonSafe(
  url: string,
  fetchFn: typeof fetch,
  timeoutMs = 4500
): Promise<Record<string, unknown> | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetchFn(url, {
      method: 'GET',
      signal: ctrl.signal,
      headers: {
        'User-Agent': CAELUS_EDGE_UA,
        Accept: 'application/json',
      },
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as Record<string, unknown>;
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchOpenMeteoReading(
  lat: number,
  lon: number,
  portName: string | null,
  fetchFn: typeof fetch,
  nowIso: string
): Promise<SeaWeatherReading | null> {
  const latStr = lat.toFixed(4);
  const lonStr = lon.toFixed(4);
  const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${latStr}&longitude=${lonStr}&current=temperature_2m,wind_speed_10m,wind_direction_10m,visibility&wind_speed_unit=kn&timezone=GMT`;
  const marineUrl = `https://marine-api.open-meteo.com/v1/marine?latitude=${latStr}&longitude=${lonStr}&current=wave_height,wave_period,swell_wave_height,swell_wave_period,sea_surface_temperature&timezone=GMT`;

  const [wx, mar] = await Promise.all([
    fetchJsonSafe(weatherUrl, fetchFn),
    fetchJsonSafe(marineUrl, fetchFn),
  ]);
  if (!wx && !mar) return null;

  const wCur = (wx?.current as Record<string, unknown> | undefined) ?? {};
  const mCur = (mar?.current as Record<string, unknown> | undefined) ?? {};

  const windKn = finiteOrNull(wCur.wind_speed_10m, 1);
  const windDirDeg = finiteOrNull(wCur.wind_direction_10m, 0);
  const compass = degreesToCompass(windDirDeg);
  const waveHeightM = finiteOrNull(mCur.wave_height, 1);
  const swellHeightM = finiteOrNull(mCur.swell_wave_height, 1);
  const swellPeriodS = finiteOrNull(mCur.swell_wave_period, 1);
  const wavePeriodS = finiteOrNull(mCur.wave_period, 1);
  const visM = typeof wCur.visibility === 'number' && Number.isFinite(wCur.visibility) ? wCur.visibility : null;
  const visibilityNm = visM !== null ? finiteOrNull(visM / 1852, 1) : null;
  const seaTempC = finiteOrNull(mCur.sea_surface_temperature, 1);
  const airTempC = finiteOrNull(wCur.temperature_2m, 1);

  if (windKn === null && waveHeightM === null && airTempC === null) return null;

  const rawObs = typeof wCur.time === 'string' ? wCur.time : typeof mCur.time === 'string' ? mCur.time : null;
  const observedUtc = rawObs ? (rawObs.endsWith('Z') ? rawObs : `${rawObs}:00Z`).replace(':00:00Z', ':00Z') : nowIso;
  const obsIso = Number.isFinite(Date.parse(observedUtc)) ? new Date(Date.parse(observedUtc)).toISOString() : nowIso;

  return {
    port_name: portName,
    lat,
    lon,
    wave_height_m: waveHeightM,
    swell_height_m: swellHeightM,
    swell_period_s: swellPeriodS,
    wave_period_s: wavePeriodS,
    wind_kn: windKn,
    wind_dir_deg: windDirDeg,
    wind_compass: compass.en,
    wind_compass_tr: compass.tr,
    beaufort: windKn !== null ? knotsToBeaufort(windKn) : null,
    visibility_nm: visibilityNm,
    sea_temp_c: seaTempC,
    air_temp_c: airTempC,
    observed_utc: obsIso,
    source_url: mar ? marineUrl : weatherUrl,
  };
}

export async function fetchMetNoReading(
  lat: number,
  lon: number,
  portName: string | null,
  fetchFn: typeof fetch,
  nowIso: string
): Promise<SeaWeatherReading | null> {
  const latStr = lat.toFixed(4);
  const lonStr = lon.toFixed(4);
  const locUrl = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${latStr}&lon=${lonStr}`;
  const oceanUrl = `https://api.met.no/weatherapi/oceanforecast/2.0/complete?lat=${latStr}&lon=${lonStr}`;

  const [loc, ocean] = await Promise.all([
    fetchJsonSafe(locUrl, fetchFn),
    fetchJsonSafe(oceanUrl, fetchFn),
  ]);
  if (!loc && !ocean) return null;

  const locSeries = (
    (loc?.properties as { timeseries?: Array<{ time?: string; data?: { instant?: { details?: Record<string, number> } } }> } | undefined)
      ?.timeseries ?? []
  )[0];
  const oceanSeries = (
    (ocean?.properties as { timeseries?: Array<{ time?: string; data?: { instant?: { details?: Record<string, number> } } }> } | undefined)
      ?.timeseries ?? []
  )[0];

  const ld = locSeries?.data?.instant?.details ?? {};
  const od = oceanSeries?.data?.instant?.details ?? {};

  const windMs = typeof ld.wind_speed === 'number' && Number.isFinite(ld.wind_speed) ? ld.wind_speed : null;
  const windKn = windMs !== null ? finiteOrNull(windMs * 1.943844, 1) : null;
  const windDirDeg = finiteOrNull(ld.wind_from_direction, 0);
  const compass = degreesToCompass(windDirDeg);
  const waveHeightM = finiteOrNull(od.sea_surface_wave_height, 1);
  const airTempC = finiteOrNull(ld.air_temperature, 1);
  const seaTempC = finiteOrNull(od.sea_water_temperature, 1);

  if (windKn === null && waveHeightM === null && airTempC === null) return null;

  const rawTime = oceanSeries?.time ?? locSeries?.time ?? nowIso;
  const obsIso = Number.isFinite(Date.parse(rawTime)) ? new Date(Date.parse(rawTime)).toISOString() : nowIso;

  return {
    port_name: portName,
    lat,
    lon,
    wave_height_m: waveHeightM,
    swell_height_m: null,
    swell_period_s: null,
    wave_period_s: null,
    wind_kn: windKn,
    wind_dir_deg: windDirDeg,
    wind_compass: compass.en,
    wind_compass_tr: compass.tr,
    beaufort: windKn !== null ? knotsToBeaufort(windKn) : null,
    visibility_nm: null,
    sea_temp_c: seaTempC,
    air_temp_c: airTempC,
    observed_utc: obsIso,
    source_url: ocean ? oceanUrl : locUrl,
  };
}

export const seaWeatherAgent: CaelusAgent = {
  id: 'sea-weather',
  legacySpecialistId: 'caelus-vault-voice-agent',
  labelTr: 'Deniz-Hava',
  labelEn: 'Sea Weather',
  labelEl: 'Θαλάσσιος Καιρός',
  labelFr: 'Météo Marine',
  schedule: 'hourly (0 * * * *) + on_demand',
  scheduleCadenceMin: 60,
  modelTier: 'deterministic',
  maxSteps: 6,
  dailyNeuronBudget: 0,
  sources: SEA_WEATHER_SOURCES,

  async run(ctx: AgentRunContext, trigger: AgentTrigger): Promise<RunReport> {
    const nowMs = (ctx.nowFn ?? Date.now)();
    const nowIso = new Date(nowMs).toISOString();
    const fetchFn = ctx.fetchFn ?? fetch;
    const db = ctx.db ?? ctx.env.DB;
    const { runId, startedUtc } = await beginAgentRun(db, this.id, nowMs);

    const sourcesUsed = new Set<string>();
    const writtenKeys: Array<{ subject_kind: SubjectKind; subject_id: string; predicate: string }> = [];
    let itemsWritten = 0;
    let eventsEmitted = 0;
    let lastError: string | null = null;

    try {
      const targets: Array<{ kind: SubjectKind; id: string; name: string | null; lat: number; lon: number }> = [];

      if (trigger.subject) {
        const sub = trigger.subject;
        let lat = sub.lat;
        let lon = sub.lon;
        let name = sub.label ?? null;
        if ((typeof lat !== 'number' || typeof lon !== 'number') && sub.kind === 'port') {
          const top = findTopAttentionPort(sub.id);
          if (top) {
            lat = top.lat;
            lon = top.lon;
            name = name ?? top.name;
          } else {
            const coord = resolvePortCoordinate(null, null, sub.id);
            if (coord) {
              lat = coord.lat;
              lon = coord.lon;
            }
          }
        } else if ((typeof lat !== 'number' || typeof lon !== 'number') && sub.kind === 'strait') {
          const st = findTopAttentionStrait(sub.id);
          if (st) {
            lat = st.lat;
            lon = st.lon;
            name = name ?? st.name;
          }
        } else if ((typeof lat !== 'number' || typeof lon !== 'number') && sub.kind === 'route') {
          const leg = findTrackedRouteLeg(sub.id);
          if (leg) {
            lat = leg.lat;
            lon = leg.lon;
            name = name ?? leg.name;
          } else {
            const pair = sub.id.split(':')[0].split('-');
            if (pair.length === 2) {
              const p1 = findTopAttentionPort(pair[0]) ?? resolvePortCoordinate(null, null, pair[0]);
              const p2 = findTopAttentionPort(pair[1]) ?? resolvePortCoordinate(null, null, pair[1]);
              if (p1 && p2) {
                lat = Number(((p1.lat + p2.lat) / 2).toFixed(4));
                lon = Number(((p1.lon + p2.lon) / 2).toFixed(4));
                name = name ?? `${pair[0]} – ${pair[1]}`;
              }
            }
          }
        }
        if (typeof lat === 'number' && typeof lon === 'number' && Number.isFinite(lat) && Number.isFinite(lon)) {
          targets.push({ kind: sub.kind, id: sub.id, name, lat, lon });
        }
      } else {
        const scope = await loadAttentionScope(db);
        const companyPorts = scope.ports.filter((p) => p.priority === 'company');
        const topPorts = scope.ports.filter((p) => p.priority !== 'company');
        const hourSlot = Math.floor(nowMs / 3_600_000);
        // Up to 4 rotating ports + 2 rotating tracked route legs per hourly tick (stays inside D1 free-plan cap)
        const chosenPorts = [
          ...companyPorts.slice(0, 2),
          ...selectRotatingSlice(topPorts, Math.max(1, 4 - Math.min(2, companyPorts.length)), hourSlot * 4),
        ];
        for (const p of chosenPorts) {
          targets.push({ kind: 'port', id: p.unlocode, name: p.name, lat: p.lat, lon: p.lon });
        }
        const companyRoutes = scope.routes.filter((r) => r.priority === 'company');
        const otherRoutes = scope.routes.filter((r) => r.priority !== 'company');
        const chosenRoutes = [
          ...companyRoutes.slice(0, 1),
          ...selectRotatingSlice(otherRoutes, Math.max(1, 2 - Math.min(1, companyRoutes.length)), hourSlot * 2),
        ];
        for (const leg of chosenRoutes) {
          targets.push({ kind: 'route', id: leg.id, name: leg.name, lat: leg.lat, lon: leg.lon });
        }
      }

      for (const target of targets.slice(0, Math.max(this.maxSteps, 6))) {
        const res = await executeWithFallbackChain<SeaWeatherReading>(
          db,
          this.id,
          [
            {
              source: SEA_WEATHER_SOURCES[0],
              execute: () => fetchOpenMeteoReading(target.lat, target.lon, target.name, fetchFn, nowIso),
            },
            {
              source: SEA_WEATHER_SOURCES[1],
              execute: () => fetchMetNoReading(target.lat, target.lon, target.name, fetchFn, nowIso),
            },
          ],
          nowMs
        );
        eventsEmitted += res.eventsEmitted;
        if (!res.ok || !res.value || !res.source) {
          lastError = res.lastError ?? 'SEA_WEATHER_SOURCES_FAILED';
          continue;
        }
        sourcesUsed.add(res.source.id);

        if (db) {
          const reading = res.value;
          const mainWrite = await writeFact(
            db,
            {
              subject_kind: target.kind,
              subject_id: target.id,
              predicate: 'marine_weather',
              value: reading,
              unit: null,
              source_id: res.source.id,
              source_url: reading.source_url,
              observed_utc: reading.observed_utc,
              fetched_utc: nowIso,
              ttl_s: SEA_WEATHER_TTL_S,
              confidence: 0.6,
              agent_id: this.id,
            },
            nowMs
          );
          if (mainWrite.inserted) itemsWritten += 1;
          writtenKeys.push({ subject_kind: target.kind, subject_id: target.id, predicate: 'marine_weather' });

          if (reading.wave_height_m !== null) {
            const wv = await writeFact(
              db,
              {
                subject_kind: target.kind,
                subject_id: target.id,
                predicate: 'wave_height_m',
                value: reading.wave_height_m,
                unit: 'm',
                source_id: res.source.id,
                source_url: reading.source_url,
                observed_utc: reading.observed_utc,
                fetched_utc: nowIso,
                ttl_s: SEA_WEATHER_TTL_S,
                confidence: 0.6,
                agent_id: this.id,
              },
              nowMs
            );
            if (wv.inserted) itemsWritten += 1;
            writtenKeys.push({ subject_kind: target.kind, subject_id: target.id, predicate: 'wave_height_m' });
          }

          if (reading.wind_kn !== null) {
            const wd = await writeFact(
              db,
              {
                subject_kind: target.kind,
                subject_id: target.id,
                predicate: 'wind_kn',
                value: reading.wind_kn,
                unit: 'kn',
                source_id: res.source.id,
                source_url: reading.source_url,
                observed_utc: reading.observed_utc,
                fetched_utc: nowIso,
                ttl_s: SEA_WEATHER_TTL_S,
                confidence: 0.6,
                agent_id: this.id,
              },
              nowMs
            );
            if (wd.inserted) itemsWritten += 1;
            writtenKeys.push({ subject_kind: target.kind, subject_id: target.id, predicate: 'wind_kn' });
          }
        }
      }

      const status =
        targets.length === 0
          ? 'ok'
          : sourcesUsed.size > 0
            ? lastError
              ? 'degraded'
              : 'ok'
            : 'error';
      const endedUtc = await finishAgentRun(db, {
        runId,
        status,
        itemsWritten,
        neuronsUsed: 0,
        error: status === 'ok' ? null : lastError,
        nowMs: (ctx.nowFn ?? Date.now)(),
      });
      return {
        run_id: runId,
        agent_id: this.id,
        started_utc: startedUtc,
        ended_utc: endedUtc,
        status,
        items_written: itemsWritten,
        neurons_used: 0,
        sources_used: Array.from(sourcesUsed),
        events_emitted: eventsEmitted,
        written_keys: writtenKeys,
        error: status === 'ok' ? null : lastError,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const endedUtc = await finishAgentRun(db, {
        runId,
        status: 'error',
        itemsWritten,
        neuronsUsed: 0,
        error: msg,
        nowMs: (ctx.nowFn ?? Date.now)(),
      });
      return {
        run_id: runId,
        agent_id: this.id,
        started_utc: startedUtc,
        ended_utc: endedUtc,
        status: 'error',
        items_written: itemsWritten,
        neurons_used: 0,
        sources_used: Array.from(sourcesUsed),
        events_emitted: eventsEmitted,
        written_keys: writtenKeys,
        error: msg,
      };
    }
  },
};
