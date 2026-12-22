/**
 * Agent 4: Liman (`port`)
 *
 * Schedule: 6-hourly (`scheduleCadenceMin: 360`) for tracked ports; on demand for any UN/LOCODE.
 * Keyless fallback chain reusing `functions/api/v1/navwarnings.ts` parsers:
 *   1. NGA MSI Broadcast Warnings (`msi.nga.mil`)
 *   2. SeaLagom WWNWS JSON Feed (`sealagom.com/feeds/warnings.json`)
 * Writes: `port_nav_warnings` (TTL 21,600 s = 6 h) per tracked port with active warnings inside 120 NM.
 * Deterministic only (`dailyNeuronBudget = 0`).
 */
import type { NavWarningItem } from '../../../../src/domain/navwarnings/parser';
import { haversineNm, resolvePortCoordinate } from '../_live_maritime_edge';
import {
  NAVWARNING_SOURCES,
  NAVWARNINGS_LIVE_TIMEOUT_MS,
  NGA_BROADCAST_WARN_URL,
  SEALAGOM_WARNINGS_JSON_URL,
  probeNavWarningSource,
} from '../navwarnings';
import { findTopAttentionPort, loadAttentionScope, selectRotatingSlice } from './_attention';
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

export const PORT_WARNINGS_TTL_S = 21_600;
const PORT_WARNING_RADIUS_NM = 120;

export const PORT_AGENT_SOURCES: readonly AgentSourceDescriptor[] = [
  {
    id: 'nga-msi-broadcast',
    label: 'NGA Maritime Safety Information (MSI)',
    url: NGA_BROADCAST_WARN_URL,
  },
  {
    id: 'sealagom-wwnws',
    label: 'SeaLagom WWNWS NAVAREA Feed',
    url: SEALAGOM_WARNINGS_JSON_URL,
  },
];

export const portAgent: CaelusAgent = {
  id: 'port',
  legacySpecialistId: 'caelus-port-docs-agent',
  labelTr: 'Liman',
  labelEn: 'Port Notices',
  labelEl: 'Ειδοποιήσεις Λιμένα',
  labelFr: 'Avis Portuaires',
  schedule: 'every 6 hours (0 */6 * * *) + on_demand',
  scheduleCadenceMin: 360,
  modelTier: 'deterministic',
  maxSteps: 4,
  dailyNeuronBudget: 0,
  sources: PORT_AGENT_SOURCES,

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
      const feedRes = await executeWithFallbackChain<NavWarningItem[]>(
        db,
        this.id,
        [
          {
            source: PORT_AGENT_SOURCES[0],
            execute: async () => {
              const res = await probeNavWarningSource(
                NAVWARNING_SOURCES[0],
                fetchFn,
                NAVWARNINGS_LIVE_TIMEOUT_MS,
                () => nowMs
              );
              return res.status.ok ? res.items : null;
            },
          },
          {
            source: PORT_AGENT_SOURCES[1],
            execute: async () => {
              const res = await probeNavWarningSource(
                NAVWARNING_SOURCES[1],
                fetchFn,
                NAVWARNINGS_LIVE_TIMEOUT_MS,
                () => nowMs
              );
              return res.status.ok ? res.items : null;
            },
          },
        ],
        nowMs
      );
      eventsEmitted += feedRes.eventsEmitted;

      if (!feedRes.ok || !feedRes.value || !feedRes.source) {
        lastError = feedRes.lastError ?? 'NAVWARNINGS_UPSTREAM_UNAVAILABLE';
        const endedUtc = await finishAgentRun(db, {
          runId,
          status: 'error',
          itemsWritten: 0,
          neuronsUsed: 0,
          error: lastError,
          nowMs: (ctx.nowFn ?? Date.now)(),
        });
        return {
          run_id: runId,
          agent_id: this.id,
          started_utc: startedUtc,
          ended_utc: endedUtc,
          status: 'error',
          items_written: 0,
          neurons_used: 0,
          sources_used: [],
          events_emitted: eventsEmitted,
          written_keys: [],
          error: lastError,
        };
      }

      sourcesUsed.add(feedRes.source.id);
      const warnings = feedRes.value;

      const ports: Array<{ unlocode: string; name: string; lat: number; lon: number }> = [];
      if (trigger.subject?.kind === 'port') {
        const top = findTopAttentionPort(trigger.subject.id);
        const coord =
          typeof trigger.subject.lat === 'number' && typeof trigger.subject.lon === 'number'
            ? { lat: trigger.subject.lat, lon: trigger.subject.lon }
            : top
              ? { lat: top.lat, lon: top.lon }
              : resolvePortCoordinate(null, null, trigger.subject.id);
        if (coord) {
          ports.push({
            unlocode: trigger.subject.id.toUpperCase(),
            name: trigger.subject.label ?? top?.name ?? trigger.subject.id.toUpperCase(),
            lat: coord.lat,
            lon: coord.lon,
          });
        }
      } else {
        const scope = await loadAttentionScope(db);
        const slot6h = Math.floor(nowMs / (6 * 3_600_000));
        const chosen = selectRotatingSlice(scope.ports, 12, slot6h * 6);
        for (const p of chosen) {
          ports.push({ unlocode: p.unlocode, name: p.name, lat: p.lat, lon: p.lon });
        }
      }

      if (db) {
        for (const port of ports) {
          const nearby = warnings
            .filter(
              (w) =>
                w.positions.length > 0 &&
                w.positions.some((pos) => haversineNm(port.lat, port.lon, pos.lat, pos.lon) <= PORT_WARNING_RADIUS_NM)
            )
            .slice(0, 8)
            .map((w) => ({
              number: w.number,
              navarea: w.navarea,
              issuer: w.issuer,
              issued_utc: w.issuedUtc,
              summary: w.rawText.slice(0, 220),
              source_url: w.rawTextUrl,
            }));

          const w = await writeFact(
            db,
            {
              subject_kind: 'port',
              subject_id: port.unlocode,
              predicate: 'port_nav_warnings',
              value: {
                port_name: port.name,
                radius_nm: PORT_WARNING_RADIUS_NM,
                warning_count: nearby.length,
                warnings: nearby,
              },
              unit: 'warnings',
              source_id: feedRes.source.id,
              source_url: feedRes.source.url,
              observed_utc: nowIso,
              fetched_utc: nowIso,
              ttl_s: PORT_WARNINGS_TTL_S,
              confidence: 0.6,
              agent_id: this.id,
            },
            nowMs
          );
          if (w.inserted) itemsWritten += 1;
          writtenKeys.push({ subject_kind: 'port', subject_id: port.unlocode, predicate: 'port_nav_warnings' });
        }
      }

      const endedUtc = await finishAgentRun(db, {
        runId,
        status: 'ok',
        itemsWritten,
        neuronsUsed: 0,
        error: null,
        nowMs: (ctx.nowFn ?? Date.now)(),
      });
      return {
        run_id: runId,
        agent_id: this.id,
        started_utc: startedUtc,
        ended_utc: endedUtc,
        status: 'ok',
        items_written: itemsWritten,
        neurons_used: 0,
        sources_used: Array.from(sourcesUsed),
        events_emitted: eventsEmitted,
        written_keys: writtenKeys,
        error: null,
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
