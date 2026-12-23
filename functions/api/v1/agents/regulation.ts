/**
 * Agent 3: Mevzuat (`regulation`)
 *
 * Schedule: daily (`scheduleCadenceMin: 1440`) for tracked flag/port jurisdictions + on_demand.
 * Keyless robots-respecting sources (official gazettes, IMO/MoU feeds, national APIs):
 *   1. UK National Archives `legislation.gov.uk` Maritime Atom Feed
 *   2. US eCFR Official REST API (Title 33/46 USCG)
 *   3. EUR-Lex Official Maritime Feed / SPARQL
 *   4. CAELUS Country Maritime Rules aggregator (`/api/v1/regulations/country`)
 *
 * Rules:
 * - Deterministic XML/Atom/JSON parsing FIRST (0 neurons).
 * - Optional fast LLM (`@cf/meta/llama-3.1-8b-instruct-fast`) ONLY to summarise unstructured
 *   regulatory notice text when a diff is detected, strictly enforced within `dailyNeuronBudget` (1,500 neurons/day).
 * - Emits `regulation_change` events into `events` with explicit diffs whenever rules change.
 */
import { CAELUS_EDGE_UA } from '../_live_maritime_edge';
import { onRequestGet as countryRulesGet } from '../regulations/country';
import { chooseDailyCountries, loadAttentionScope } from './_attention';
import {
  beginAgentRun,
  canSpendNeurons,
  emitEvent,
  executeWithFallbackChain,
  finishAgentRun,
  getLatestFact,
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

export const REGULATION_TTL_S = 86_400;
export const REGULATION_DAILY_NEURON_BUDGET = 1500;
export const REGULATION_FAST_LLM_MODEL = '@cf/meta/llama-3.1-8b-instruct-fast';
export const REGULATION_ESTIMATED_NEURONS_PER_DIFF = 120;

export const REGULATION_SOURCES: readonly AgentSourceDescriptor[] = [
  {
    id: 'uk-legislation-atom',
    label: 'UK legislation.gov.uk Maritime Atom',
    url: 'https://www.legislation.gov.uk/new/uksi/data.feed',
  },
  {
    id: 'us-ecfr-uscg',
    label: 'US eCFR Title 33/46 (USCG)',
    url: 'https://www.ecfr.gov/api/search/v1/results?query=maritime+vessel&per_page=8',
  },
  {
    id: 'caelus-country-rules',
    label: 'Official National Maritime Rules Registry',
    url: 'https://app.caelusmaritime.dev/api/v1/regulations/country',
  },
];

export interface RegulationItemSummary {
  id: string;
  title: string;
  effective_date: string | null;
  authority: string | null;
  source_url: string;
  raw_excerpt?: string;
}

export interface RegulationSnapshot {
  country: string;
  authority: string | null;
  psc_mou: string | null;
  items: RegulationItemSummary[];
  diff_summary_llm?: string | null;
}

function stripXmlTags(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseAtomMaritimeNotices(xml: string, fallbackUrl: string): RegulationItemSummary[] {
  const entries = xml.match(/<entry[\s\S]*?<\/entry>/gi) ?? [];
  const maritimePattern = /\b(merchant shipping|maritime|vessel|port|harbour|harbor|pilotage|ballast|solas|marpol|stcw|seafarer|coastguard|navigation)\b/i;
  const out: RegulationItemSummary[] = [];
  for (const entry of entries) {
    const title = stripXmlTags((entry.match(/<title[^>]*>([\s\S]*?)<\/title>/i) ?? [])[1] ?? '');
    const summary = stripXmlTags((entry.match(/<(?:summary|content)[^>]*>([\s\S]*?)<\/(?:summary|content)>/i) ?? [])[1] ?? '');
    if (!title || !maritimePattern.test(`${title} ${summary}`)) continue;
    const id = stripXmlTags((entry.match(/<id[^>]*>([\s\S]*?)<\/id>/i) ?? [])[1] ?? title).slice(0, 120);
    const updated = stripXmlTags((entry.match(/<(?:updated|published)[^>]*>([\s\S]*?)<\/(?:updated|published)>/i) ?? [])[1] ?? '');
    const hrefMatch = entry.match(/<link[^>]*href=["']([^"']+)["']/i);
    out.push({
      id,
      title: title.slice(0, 220),
      effective_date: updated ? updated.slice(0, 10) : null,
      authority: 'UK National Archives / MCA',
      source_url: hrefMatch?.[1] || fallbackUrl,
      raw_excerpt: summary ? summary.slice(0, 360) : undefined,
    });
    if (out.length >= 12) break;
  }
  return out;
}

export function computeRegulationDiff(
  previous: RegulationItemSummary[],
  current: RegulationItemSummary[]
): {
  changed: boolean;
  added: RegulationItemSummary[];
  removed: RegulationItemSummary[];
  updated: Array<{ id: string; title: string; before_date: string | null; after_date: string | null }>;
} {
  const prevById = new Map(previous.map((p) => [p.id, p]));
  const currById = new Map(current.map((c) => [c.id, c]));
  const added: RegulationItemSummary[] = [];
  const removed: RegulationItemSummary[] = [];
  const updated: Array<{ id: string; title: string; before_date: string | null; after_date: string | null }> = [];

  for (const item of current) {
    const old = prevById.get(item.id);
    if (!old) {
      added.push(item);
    } else if (old.title !== item.title || old.effective_date !== item.effective_date) {
      updated.push({
        id: item.id,
        title: item.title,
        before_date: old.effective_date,
        after_date: item.effective_date,
      });
    }
  }
  for (const item of previous) {
    if (!currById.has(item.id)) removed.push(item);
  }
  return {
    changed: added.length > 0 || removed.length > 0 || updated.length > 0,
    added,
    removed,
    updated,
  };
}

/**
 * RFC 9309 robots.txt path evaluator (longest matching Allow/Disallow prefix for `userAgentToken` or `*`).
 */
export function isPathAllowedByRobotsTxt(
  robotsBody: string,
  userAgentToken: string,
  pathname: string
): boolean {
  const uaLower = userAgentToken.trim().toLowerCase();
  const targetPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const groups: Array<{ agents: string[]; rules: Array<{ allow: boolean; prefix: string }> }> = [];
  let current: { agents: string[]; rules: Array<{ allow: boolean; prefix: string }> } | null = null;
  let seenRuleInGroup = false;

  for (const rawLine of robotsBody.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (field === 'user-agent') {
      if (!current || seenRuleInGroup) {
        current = { agents: [], rules: [] };
        groups.push(current);
        seenRuleInGroup = false;
      }
      current.agents.push(value.toLowerCase());
    } else if ((field === 'disallow' || field === 'allow') && current) {
      seenRuleInGroup = true;
      if (value) {
        current.rules.push({ allow: field === 'allow', prefix: value });
      }
    }
  }

  const specific = groups.filter((g) => g.agents.some((a) => a !== '*' && uaLower.includes(a)));
  const matchedGroups = specific.length > 0 ? specific : groups.filter((g) => g.agents.includes('*'));
  if (matchedGroups.length === 0) return true;

  let bestLen = -1;
  let bestAllow = true;
  for (const g of matchedGroups) {
    for (const r of g.rules) {
      const cleanPrefix = r.prefix.replace(/\*.*$/, '');
      if (!cleanPrefix || !targetPath.startsWith(cleanPrefix)) continue;
      if (cleanPrefix.length > bestLen || (cleanPrefix.length === bestLen && r.allow)) {
        bestLen = cleanPrefix.length;
        bestAllow = r.allow;
      }
    }
  }
  return bestAllow;
}

export async function checkRobotsTxtAllowed(
  targetUrl: string,
  fetchFn: typeof fetch,
  cache?: Map<string, string | null>
): Promise<boolean> {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return false;
  }
  const origin = parsed.origin;
  let body: string | null | undefined = cache?.get(origin);
  if (body === undefined) {
    body = await fetchTextSafe(`${origin}/robots.txt`, fetchFn, 2500);
    cache?.set(origin, body);
  }
  if (!body) return true; // RFC 9309: missing/404 robots.txt permits automated access
  return isPathAllowedByRobotsTxt(body, 'caelus', parsed.pathname);
}

async function fetchTextSafe(url: string, fetchFn: typeof fetch, timeoutMs = 4500): Promise<string | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetchFn(url, {
      method: 'GET',
      signal: ctrl.signal,
      headers: {
        'User-Agent': CAELUS_EDGE_UA,
        Accept: 'application/atom+xml, application/xml, text/xml, application/json',
      },
    });
    if (!resp.ok) return null;
    return await resp.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export const regulationAgent: CaelusAgent = {
  id: 'regulation',
  legacySpecialistId: 'caelus-web-research-agent',
  labelTr: 'Mevzuat',
  labelEn: 'Regulation',
  labelEl: 'Νομοθεσία',
  labelFr: 'Réglementation',
  schedule: 'daily (0 4 * * *) + on_demand',
  scheduleCadenceMin: 1440,
  modelTier: 'reasoning',
  maxSteps: 4,
  dailyNeuronBudget: REGULATION_DAILY_NEURON_BUDGET,
  sources: REGULATION_SOURCES,

  async run(ctx: AgentRunContext, trigger: AgentTrigger): Promise<RunReport> {
    const nowMs = (ctx.nowFn ?? Date.now)();
    const nowIso = new Date(nowMs).toISOString();
    const fetchFn = ctx.fetchFn ?? fetch;
    const db = ctx.db ?? ctx.env.DB;
    const { runId, startedUtc } = await beginAgentRun(db, this.id, nowMs);

    const sourcesUsed = new Set<string>();
    const writtenKeys: Array<{ subject_kind: SubjectKind; subject_id: string; predicate: string }> = [];
    let itemsWritten = 0;
    let neuronsUsed = 0;
    let eventsEmitted = 0;
    let budgetStopped = false;
    let lastError: string | null = null;

    try {
      const targetCountries: string[] = [];
      if (trigger.subject?.kind === 'country' && trigger.subject.id) {
        targetCountries.push(trigger.subject.id.trim().toUpperCase().slice(0, 2));
      } else {
        const scope = await loadAttentionScope(db);
        targetCountries.push(...chooseDailyCountries(scope, 4, Math.floor(nowMs / 86_400_000)));
      }

      const robotsCache = new Map<string, string | null>();
      for (const country of targetCountries) {
        const candidates = [];

        if (country === 'GB') {
          candidates.push({
            source: REGULATION_SOURCES[0],
            execute: async (): Promise<RegulationSnapshot | null> => {
              const allowed = await checkRobotsTxtAllowed(REGULATION_SOURCES[0].url, fetchFn, robotsCache);
              if (!allowed) return null;
              const xml = await fetchTextSafe(REGULATION_SOURCES[0].url, fetchFn);
              if (!xml) return null;
              const items = parseAtomMaritimeNotices(xml, REGULATION_SOURCES[0].url);
              return {
                country,
                authority: 'Maritime and Coastguard Agency (MCA)',
                psc_mou: 'Paris MoU',
                items,
              };
            },
          });
        }

        if (country === 'US') {
          candidates.push({
            source: REGULATION_SOURCES[1],
            execute: async (): Promise<RegulationSnapshot | null> => {
              const allowed = await checkRobotsTxtAllowed(REGULATION_SOURCES[1].url, fetchFn, robotsCache);
              if (!allowed) return null;
              const raw = await fetchTextSafe(REGULATION_SOURCES[1].url, fetchFn);
              if (!raw) return null;
              const parsed = JSON.parse(raw) as {
                results?: Array<{
                  hierarchy_headings?: { title?: string; part?: string };
                  full_text_excerpt?: string;
                  starts_on?: string;
                  structure_index?: number;
                }>;
              };
              const list = Array.isArray(parsed.results) ? parsed.results : [];
              const items: RegulationItemSummary[] = list.slice(0, 10).map((r, idx) => ({
                id: `ecfr-${r.structure_index ?? idx}`,
                title: [r.hierarchy_headings?.title, r.hierarchy_headings?.part].filter(Boolean).join(' — ') || `eCFR maritime notice ${idx + 1}`,
                effective_date: r.starts_on ?? null,
                authority: 'USCG / eCFR',
                source_url: 'https://www.ecfr.gov',
                raw_excerpt: typeof r.full_text_excerpt === 'string' ? stripXmlTags(r.full_text_excerpt).slice(0, 320) : undefined,
              }));
              return {
                country,
                authority: 'United States Coast Guard (USCG)',
                psc_mou: 'USCG Port State Control',
                items,
              };
            },
          });
        }

        // Always include the multi-country official aggregator in the fallback chain
        candidates.push({
          source: REGULATION_SOURCES[2],
          execute: async (): Promise<RegulationSnapshot | null> => {
            const origin = ctx.origin || 'https://app.caelusmaritime.dev';
            const resp = await countryRulesGet({
              request: new Request(`${origin}/api/v1/regulations/country?country=${encodeURIComponent(country)}`),
              env: ctx.env,
              params: {},
            });
            if (!resp.ok) return null;
            const body = (await resp.json()) as Record<string, unknown>;
            const regs = Array.isArray(body.regulations)
              ? (body.regulations as Array<Record<string, unknown>>)
              : [];
            const items: RegulationItemSummary[] = regs.slice(0, 15).map((r, idx) => ({
              id: String(r.regulation_id || `${country}-${idx}`),
              title: String(r.title || '').slice(0, 220),
              effective_date: typeof r.effective_date === 'string' ? r.effective_date : null,
              authority: typeof r.authority_name === 'string' ? r.authority_name : null,
              source_url: typeof r.source_url === 'string' ? r.source_url : REGULATION_SOURCES[2].url,
              raw_excerpt:
                typeof r.applicability_notes === 'string' ? r.applicability_notes.slice(0, 320) : undefined,
            }));
            return {
              country,
              authority: typeof body.primary_authority_name === 'string' ? body.primary_authority_name : null,
              psc_mou: typeof body.regional_psc_mou === 'string' ? body.regional_psc_mou : null,
              items,
            };
          },
        });

        const res = await executeWithFallbackChain<RegulationSnapshot>(db, this.id, candidates, nowMs);
        eventsEmitted += res.eventsEmitted;
        if (!res.ok || !res.value || !res.source) {
          lastError = res.lastError ?? 'REGULATION_SOURCES_UNAVAILABLE';
          continue;
        }
        sourcesUsed.add(res.source.id);

        const snapshot = res.value;
        const prevFact = db
          ? await getLatestFact<RegulationSnapshot>(db, 'country', country, 'country_regulations', nowMs)
          : null;
        const diff = prevFact?.value?.items
          ? computeRegulationDiff(prevFact.value.items, snapshot.items)
          : { changed: false, added: [], removed: [], updated: [] };

        // Optional unstructured-text LLM summary ONLY when actual diffs contain unstructured notice excerpts,
        // strictly bounded by `dailyNeuronBudget`.
        const aiInvoker = ctx.aiRun ?? (ctx.env.AI ? (m, inp) => ctx.env.AI!.run(m, inp) : null);
        if (diff.changed && aiInvoker && diff.added.some((a) => a.raw_excerpt)) {
          const budget = await canSpendNeurons(
            db,
            this.id,
            this.dailyNeuronBudget,
            REGULATION_ESTIMATED_NEURONS_PER_DIFF,
            nowMs
          );
          if (!budget.allowed) {
            budgetStopped = true;
          } else {
            const excerptText = diff.added
              .slice(0, 3)
              .map((a) => `- ${a.title}: ${a.raw_excerpt ?? ''}`)
              .join('\n')
              .slice(0, 1200);
            try {
              const rawAi = await aiInvoker(REGULATION_FAST_LLM_MODEL, {
                messages: [
                  {
                    role: 'system',
                    content:
                      'Summarize concrete maritime regulatory changes in at most 2 concise plain sentences. Do not invent dates or rules.',
                  },
                  { role: 'user', content: `Country: ${country}\nChanges:\n${excerptText}` },
                ],
                max_tokens: 160,
                temperature: 0.1,
              });
              neuronsUsed += REGULATION_ESTIMATED_NEURONS_PER_DIFF;
              if (rawAi && typeof rawAi === 'object' && typeof (rawAi as { response?: unknown }).response === 'string') {
                snapshot.diff_summary_llm = String((rawAi as { response: string }).response).trim().slice(0, 400);
              }
            } catch {
              // Deterministic diff still proceeds without LLM text.
            }
          }
        }

        if (db) {
          const w = await writeFact(
            db,
            {
              subject_kind: 'country',
              subject_id: country,
              predicate: 'country_regulations',
              value: snapshot,
              unit: null,
              source_id: res.source.id,
              source_url: res.source.url,
              observed_utc: nowIso,
              fetched_utc: nowIso,
              ttl_s: REGULATION_TTL_S,
              confidence: 0.6,
              agent_id: this.id,
            },
            nowMs
          );
          if (w.inserted) itemsWritten += 1;
          writtenKeys.push({ subject_kind: 'country', subject_id: country, predicate: 'country_regulations' });

          if (diff.changed) {
            const ev = await emitEvent(
              db,
              {
                kind: 'regulation_change',
                subject_kind: 'country',
                subject_id: country,
                payload: {
                  country,
                  source_id: res.source.id,
                  added_count: diff.added.length,
                  removed_count: diff.removed.length,
                  updated_count: diff.updated.length,
                  added_titles: diff.added.map((a) => a.title).slice(0, 5),
                  updated: diff.updated.slice(0, 5),
                  llm_summary: snapshot.diff_summary_llm ?? null,
                },
                dedupeKey: `${country}:${diff.added.map((a) => a.id).join(',')}:${diff.updated.map((u) => u.id).join(',')}`,
              },
              nowMs
            );
            if (ev.inserted) eventsEmitted += 1;
          }
        }

        if (budgetStopped) break;
      }

      const status = budgetStopped
        ? 'budget_stopped'
        : sourcesUsed.size > 0
          ? lastError
            ? 'degraded'
            : 'ok'
          : lastError
            ? 'error'
            : 'ok';
      const endedUtc = await finishAgentRun(db, {
        runId,
        status,
        itemsWritten,
        neuronsUsed,
        error: budgetStopped ? 'DAILY_NEURON_BUDGET_REACHED' : status === 'ok' ? null : lastError,
        nowMs: (ctx.nowFn ?? Date.now)(),
      });
      return {
        run_id: runId,
        agent_id: this.id,
        started_utc: startedUtc,
        ended_utc: endedUtc,
        status,
        items_written: itemsWritten,
        neurons_used: neuronsUsed,
        sources_used: Array.from(sourcesUsed),
        events_emitted: eventsEmitted,
        written_keys: writtenKeys,
        error: budgetStopped ? 'DAILY_NEURON_BUDGET_REACHED' : status === 'ok' ? null : lastError,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const endedUtc = await finishAgentRun(db, {
        runId,
        status: 'error',
        itemsWritten,
        neuronsUsed,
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
        neurons_used: neuronsUsed,
        sources_used: Array.from(sourcesUsed),
        events_emitted: eventsEmitted,
        written_keys: writtenKeys,
        error: msg,
      };
    }
  },
};
