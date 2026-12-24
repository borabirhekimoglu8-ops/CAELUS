/**
 * Source Module 3 — Open Port Line-Up Extractor Runner
 *
 * Loads approved per-port declarative configs from `data/lineups/<UNLOCODE>.json`,
 * fetches the public vessel schedule/port-call table, and turns every row into
 * `'activity'` evidence for the shipping agent and vessel operator.
 */

import {
  extractLineupRows,
  normalizeEntityKey,
  type ExtractedLineupCall,
  type LineupExtractorConfig,
  type PortEntityRecord,
} from '../../../../../src/domain/entities/evidenceChain';
import { getApprovedLineupConfig } from '../../../../../src/domain/entities/lineupConfigs';
import { CAELUS_EDGE_UA } from '../../_live_maritime_edge';

export interface LineupSourceResult {
  ok: boolean;
  hasConfig: boolean;
  config: LineupExtractorConfig | null;
  calls: ExtractedLineupCall[];
  entities: PortEntityRecord[];
}

export function buildEntitiesFromLineupCalls(
  calls: readonly ExtractedLineupCall[],
  countryIso2: string,
  unlocode: string,
  sourceName: string
): PortEntityRecord[] {
  const byKey = new Map<string, PortEntityRecord>();

  const upsert = (
    kind: 'agent' | 'operator',
    rawName: string,
    call: ExtractedLineupCall
  ) => {
    const clean = rawName.trim();
    const key = normalizeEntityKey(clean);
    if (!key || key.length < 2) return;
    const mapKey = `${kind}:${key}`;
    const entityId = `lineup:${unlocode}:${kind}:${key}`;
    const ev = {
      id: `ev:lineup:${unlocode}:${kind}:${key}:${call.imo || normalizeEntityKey(call.vesselName)}:${(call.etaUtc || call.observedUtc).slice(0, 10)}`,
      entity_id: entityId,
      kind: 'activity' as const,
      source_url: call.sourceUrl,
      observed_utc: call.observedUtc,
      detail: {
        source: sourceName,
        unlocode,
        vessel_name: call.vesselName,
        imo: call.imo,
        mmsi: call.mmsi,
        eta_utc: call.etaUtc,
        terminal: call.terminal,
        role_in_lineup: kind,
      },
    };
    const existing = byKey.get(mapKey);
    if (!existing) {
      byKey.set(mapKey, {
        id: entityId,
        kind,
        name: clean,
        country: countryIso2.toUpperCase(),
        unlocode: unlocode.toUpperCase(),
        website: null,
        lei: null,
        registry_ids: {},
        claimed_by_company_id: null,
        evidence: [ev],
      });
    } else if (!existing.evidence.some((e) => e.id === ev.id)) {
      existing.evidence.push(ev);
    }
  };

  for (const call of calls) {
    if (call.agentName) upsert('agent', call.agentName, call);
    if (call.operatorName) upsert('operator', call.operatorName, call);
  }

  return Array.from(byKey.values());
}

export async function fetchPortLineupEvidence(
  unlocode: string,
  options: { fetchFn?: typeof fetch; nowIso?: string; configOverride?: LineupExtractorConfig } = {}
): Promise<LineupSourceResult> {
  const code = (unlocode || '').trim().toUpperCase();
  const config = options.configOverride ?? getApprovedLineupConfig(code);
  const nowIso = options.nowIso ?? new Date().toISOString();
  if (!config || !config.approved) {
    return { ok: false, hasConfig: false, config: null, calls: [], entities: [] };
  }

  const fetchFn = options.fetchFn ?? fetch;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    try {
      const resp = await fetchFn(config.sourceUrl, {
        method: 'GET',
        signal: ctrl.signal,
        headers: {
          'User-Agent': CAELUS_EDGE_UA,
          Accept: { json: 'application/json', csv: 'text/csv', html_table: 'text/html' }[config.format],
        },
      });
      if (!resp.ok) {
        return { ok: false, hasConfig: true, config, calls: [], entities: [] };
      }
      const rawText = await resp.text();
      const calls = extractLineupRows(config, rawText, nowIso);
      const entities = buildEntitiesFromLineupCalls(calls, config.country, code, config.sourceName);
      return {
        ok: calls.length > 0,
        hasConfig: true,
        config,
        calls,
        entities,
      };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return { ok: false, hasConfig: true, config, calls: [], entities: [] };
  }
}
