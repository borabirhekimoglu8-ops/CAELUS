/**
 * Agent 2: Trafik (`traffic`)
 *
 * Schedule: every 10 min (`scheduleCadenceMin: 10`) for tracked straits & company fleet; on demand for a vessel/strait.
 * Keyless fallback chain powered by Task 02's multi-provider AIS router (`functions/api/v1/ais/_providers/router.ts`):
 *   1. OpenWaters Community AIS (`openwaters`)
 *   2. Fintraffic Digitraffic Marine AIS (`digitraffic`)
 *   3. Kystverket BarentsWatch/NAIS (`kystverket`)
 *   4. IMF PortWatch Daily Chokepoints (`imf-portwatch-chokepoints`) — transit baseline when regional AIS has no coverage
 * Writes: `vessel_position` (TTL 600 s) and `strait_queue` (TTL 600 s live AIS / 3600 s chokepoint estimate).
 * Deterministic only (`dailyNeuronBudget = 0`).
 */
import {
  createCaelusNetworkProvider,
  createDigitrafficProvider,
  createKystverketProvider,
  createOpenWatersProvider,
  routeAisPositions,
  type AisPositionWithFreshness,
} from '../ais/_providers';
import { loadChokepointsPackPayload } from '../traffic/chokepoints';
import {
  findTopAttentionStrait,
  loadAttentionScope,
  selectRotatingSlice,
  type AttentionStrait,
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

export const TRAFFIC_AIS_TTL_S = 600;
export const TRAFFIC_CHOKEPOINT_TTL_S = 3600;

export const TRAFFIC_SOURCES: readonly AgentSourceDescriptor[] = [
  {
    id: 'ais-openwaters',
    label: 'OpenWaters AIS (Keyless)',
    url: 'https://ais.openwaters.io/v1/vessels',
  },
  {
    id: 'ais-digitraffic',
    label: 'Fintraffic Digitraffic AIS',
    url: 'https://meri.digitraffic.fi/api/ais/v1/locations',
  },
  {
    id: 'ais-kystverket',
    label: 'Kystverket NAIS',
    url: 'https://nais.kystverket.no',
  },
  {
    id: 'imf-portwatch-chokepoints',
    label: 'IMF PortWatch Chokepoints',
    url: 'https://portwatch.imf.org',
  },
];

interface TrafficStraitResult {
  positions: AisPositionWithFreshness[];
  in_transit: number;
  queue_total: number;
  avg_sog_kn: number | null;
  observed_utc: string;
  source_url: string;
  ttl_s: number;
  estimated: boolean;
}

function summarizeStraitPositions(
  positions: AisPositionWithFreshness[],
  fallbackUrl: string,
  nowIso: string
): TrafficStraitResult {
  let inTransit = 0;
  let queueTotal = 0;
  let sogSum = 0;
  let sogCount = 0;
  let newestMs = 0;
  let newestUtc = nowIso;
  for (const p of positions) {
    const sog = typeof p.sogKn === 'number' && Number.isFinite(p.sogKn) ? p.sogKn : 0;
    if (sog >= 1.5) {
      inTransit += 1;
      sogSum += sog;
      sogCount += 1;
    } else {
      queueTotal += 1;
    }
    const ts = Date.parse(p.reportedAtUtc);
    if (Number.isFinite(ts) && ts > newestMs) {
      newestMs = ts;
      newestUtc = p.reportedAtUtc;
    }
  }
  return {
    positions,
    in_transit: inTransit,
    queue_total: queueTotal,
    avg_sog_kn: sogCount > 0 ? Math.round((sogSum / sogCount) * 10) / 10 : null,
    observed_utc: newestUtc,
    source_url: positions[0]?.sourceUrl || fallbackUrl,
    ttl_s: TRAFFIC_AIS_TTL_S,
    estimated: false,
  };
}

export const trafficAgent: CaelusAgent = {
  id: 'traffic',
  legacySpecialistId: 'caelus-traffic-agent',
  labelTr: 'Trafik',
  labelEn: 'Traffic',
  labelEl: 'Κυκλοφορία AIS',
  labelFr: 'Trafic AIS',
  schedule: 'every 10 min (*/10 * * * *) + on_demand',
  scheduleCadenceMin: 10,
  modelTier: 'deterministic',
  maxSteps: 3,
  dailyNeuronBudget: 0,
  sources: TRAFFIC_SOURCES,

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
      const scope = await loadAttentionScope(db);
      const slot10Min = Math.floor(nowMs / 600_000);

      // 1. Determine target straits (either on_demand strait or rotating 2-strait slice per 10-min tick)
      const straits: AttentionStrait[] = [];
      if (trigger.subject?.kind === 'strait') {
        const found = findTopAttentionStrait(trigger.subject.id);
        if (found) straits.push(found);
      } else if (trigger.subject?.kind !== 'vessel') {
        straits.push(...selectRotatingSlice(scope.straits, 2, slot10Min * 2));
      }

      for (const strait of straits) {
        const [minLat, minLon, maxLat, maxLon] = strait.bbox;
        const bbox = { minLat, minLon, maxLat, maxLon };
        const res = await executeWithFallbackChain<TrafficStraitResult>(
          db,
          this.id,
          [
            {
              source: TRAFFIC_SOURCES[0],
              execute: async () => {
                const r = await routeAisPositions(
                  { bbox },
                  {
                    providers: [
                      createCaelusNetworkProvider({ db, nowFn: () => nowMs }),
                      createOpenWatersProvider({ fetchFn }),
                    ],
                    fetchFn,
                    nowFn: () => nowMs,
                    timeoutMs: 3500,
                  }
                );
                if (r.positions.length === 0) return null;
                return summarizeStraitPositions(r.positions, TRAFFIC_SOURCES[0].url, nowIso);
              },
            },
            {
              source: TRAFFIC_SOURCES[1],
              execute: async () => {
                const prov = createDigitrafficProvider({ fetchFn, nowFn: () => nowMs });
                if (!prov.covers(bbox)) return null;
                const r = await routeAisPositions(
                  { bbox },
                  { providers: [prov], fetchFn, nowFn: () => nowMs, timeoutMs: 3500 }
                );
                if (r.positions.length === 0) return null;
                return summarizeStraitPositions(r.positions, TRAFFIC_SOURCES[1].url, nowIso);
              },
            },
            {
              source: TRAFFIC_SOURCES[2],
              execute: async () => {
                const prov = createKystverketProvider({ fetchFn });
                if (!prov.covers(bbox)) return null;
                const r = await routeAisPositions(
                  { bbox },
                  { providers: [prov], fetchFn, nowFn: () => nowMs, timeoutMs: 3500 }
                );
                if (r.positions.length === 0) return null;
                return summarizeStraitPositions(r.positions, TRAFFIC_SOURCES[2].url, nowIso);
              },
            },
            {
              source: TRAFFIC_SOURCES[3],
              execute: async () => {
                const pw = await loadChokepointsPackPayload(strait.id, {
                  env: ctx.env,
                  fetchFn,
                  nowFn: () => nowMs,
                });
                const cp = pw.chokepoints[0];
                const latestTransits = cp?.daily30d?.[cp.daily30d.length - 1]?.transits ?? cp?.avg7d ?? null;
                if (!pw.ok || !cp || latestTransits === null) return null;
                return {
                  positions: [],
                  in_transit: Math.round(latestTransits),
                  queue_total: 0,
                  avg_sog_kn: null,
                  observed_utc: cp.latestDate ? `${cp.latestDate}T00:00:00.000Z` : nowIso,
                  source_url: cp.sourceUrl || pw.source_url,
                  ttl_s: TRAFFIC_CHOKEPOINT_TTL_S,
                  estimated: true,
                };
              },
            },
          ],
          nowMs
        );

        eventsEmitted += res.eventsEmitted;
        if (!res.ok || !res.value || !res.source) {
          lastError = res.lastError ?? 'TRAFFIC_UPSTREAM_UNAVAILABLE';
          continue;
        }
        sourcesUsed.add(res.source.id);

        if (db) {
          const val = res.value;
          const qWrite = await writeFact(
            db,
            {
              subject_kind: 'strait',
              subject_id: strait.id,
              predicate: 'strait_queue',
              value: {
                strait_name: strait.name,
                in_transit: val.in_transit,
                queue_total: val.queue_total,
                avg_sog_kn: val.avg_sog_kn,
                vessel_sample_count: val.positions.length,
                estimated: val.estimated,
              },
              unit: 'vessels',
              source_id: res.source.id,
              source_url: val.source_url,
              observed_utc: val.observed_utc,
              fetched_utc: nowIso,
              ttl_s: val.ttl_s,
              confidence: val.estimated ? 0.55 : 0.6,
              agent_id: this.id,
            },
            nowMs
          );
          if (qWrite.inserted) itemsWritten += 1;
          writtenKeys.push({ subject_kind: 'strait', subject_id: strait.id, predicate: 'strait_queue' });

          // Also store up to 5 tracked vessel positions (prioritizing company fleet ships if present)
          const companyImos = new Set(scope.vessels.map((v) => v.imo));
          const sortedPos = [...val.positions].sort((a, b) => {
            const aMine = a.imo && companyImos.has(a.imo) ? 0 : 1;
            const bMine = b.imo && companyImos.has(b.imo) ? 0 : 1;
            return aMine - bMine;
          });
          for (const p of sortedPos.slice(0, 5)) {
            const vesselId = p.imo && /^\d{7}$/.test(p.imo) ? p.imo : p.mmsi;
            if (!vesselId) continue;
            const pWrite = await writeFact(
              db,
              {
                subject_kind: 'vessel',
                subject_id: vesselId,
                predicate: 'vessel_position',
                value: {
                  mmsi: p.mmsi,
                  imo: p.imo ?? null,
                  name: p.name ?? null,
                  lat: p.lat,
                  lon: p.lon,
                  sog_kn: p.sogKn,
                  cog_deg: p.cogDeg,
                  heading_deg: p.headingDeg,
                  destination: p.destination ?? null,
                  freshness: p.freshness,
                },
                unit: 'deg',
                source_id: res.source.id,
                source_url: p.sourceUrl || val.source_url,
                observed_utc: p.reportedAtUtc,
                fetched_utc: nowIso,
                ttl_s: TRAFFIC_AIS_TTL_S,
                confidence: 0.6,
                agent_id: this.id,
              },
              nowMs
            );
            if (pWrite.inserted) itemsWritten += 1;
            writtenKeys.push({ subject_kind: 'vessel', subject_id: vesselId, predicate: 'vessel_position' });
          }
        }
      }

      // 2. On-demand single vessel lookup by MMSI (or IMO match inside returned positions)
      if (trigger.subject?.kind === 'vessel' && trigger.subject.id) {
        const cleanId = trigger.subject.id.replace(/\D/g, '');
        const query = cleanId.length === 9 ? { mmsi: [cleanId] } : {};
        const matchPos = (positions: AisPositionWithFreshness[]): AisPositionWithFreshness | null =>
          positions.find((p) => p.mmsi === cleanId || p.imo === cleanId) ?? positions[0] ?? null;
        const res = await executeWithFallbackChain<AisPositionWithFreshness>(
          db,
          this.id,
          [
            {
              source: TRAFFIC_SOURCES[0],
              execute: async () => {
                const r = await routeAisPositions(query, {
                  providers: [createOpenWatersProvider({ fetchFn })],
                  fetchFn,
                  nowFn: () => nowMs,
                  timeoutMs: 3500,
                });
                return matchPos(r.positions);
              },
            },
            {
              source: TRAFFIC_SOURCES[1],
              execute: async () => {
                const r = await routeAisPositions(query, {
                  providers: [createDigitrafficProvider({ fetchFn, nowFn: () => nowMs })],
                  fetchFn,
                  nowFn: () => nowMs,
                  timeoutMs: 3500,
                });
                return matchPos(r.positions);
              },
            },
          ],
          nowMs
        );
        eventsEmitted += res.eventsEmitted;
        if (res.ok && res.value && res.source && db) {
          sourcesUsed.add(res.source.id);
          const p = res.value;
          const vWrite = await writeFact(
            db,
            {
              subject_kind: 'vessel',
              subject_id: trigger.subject.id,
              predicate: 'vessel_position',
              value: {
                mmsi: p.mmsi,
                imo: p.imo ?? null,
                name: p.name ?? null,
                lat: p.lat,
                lon: p.lon,
                sog_kn: p.sogKn,
                cog_deg: p.cogDeg,
                heading_deg: p.headingDeg,
                destination: p.destination ?? null,
                freshness: p.freshness,
              },
              unit: 'deg',
              source_id: res.source.id,
              source_url: p.sourceUrl || res.source.url,
              observed_utc: p.reportedAtUtc,
              fetched_utc: nowIso,
              ttl_s: TRAFFIC_AIS_TTL_S,
              confidence: 0.6,
              agent_id: this.id,
            },
            nowMs
          );
          if (vWrite.inserted) itemsWritten += 1;
          writtenKeys.push({ subject_kind: 'vessel', subject_id: trigger.subject.id, predicate: 'vessel_position' });
        } else if (!res.ok) {
          lastError = res.lastError ?? 'VESSEL_AIS_NOT_FOUND';
        }
      }

      const status = sourcesUsed.size > 0 ? (lastError ? 'degraded' : 'ok') : lastError ? 'error' : 'ok';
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
