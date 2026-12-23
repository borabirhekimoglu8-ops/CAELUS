/**
 * Daily check of the official sources behind the coded port-entry rules.
 *
 *   npx tsx scripts/build-rule-sources-pack.ts --out <file> [--previous <file>]
 *
 * Reads only version dates (eCFR versioner API, EU Publications Office SPARQL). No rule text is
 * copied and no rule is changed. A source that fails keeps its last known version and its old
 * `checked_utc`, so the app turns it into "unknown" after three days instead of hiding the failure.
 *
 * One server is asked one thing at a time, and a source that is slow is asked again. A source that
 * stays unreachable is a warning; the job fails when it has not been read for three days, or when the
 * address itself is refused or no longer holds the act.
 */
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  AUTOMATIC_CHECKS,
  isRuleSourcesPack,
  RULE_PACK_MAX_AGE_MS,
  type RuleSourceCheck,
  type RuleSourceId,
  type RuleSourceObservation,
  type RuleSourcesPack,
} from '../src/domain/regulations/ruleSources';

const TRIES = 3;
const RETRY_WAIT_MS = 5_000;
/** The source answered, but refused us or does not hold the act: waiting does not help. */
const LASTING = /^HTTP 4(?!08|29)|in the answer$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SPARQL = 'https://publications.europa.eu/webapi/rdf/sparql';

type Seen = { version: string; in_force: boolean | null };

async function getJson(url: string, fetchFn: typeof fetch, accept: string): Promise<unknown> {
  const res = await fetchFn(url, { headers: { Accept: accept }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function readEcfr(check: Extract<RuleSourceCheck, { kind: 'ecfr' }>, fetchFn: typeof fetch): Promise<Seen> {
  const query = new URLSearchParams({ part: String(check.part) });
  if (check.subpart) query.set('subpart', check.subpart);
  const body = (await getJson(
    `https://www.ecfr.gov/api/versioner/v1/versions/title-${check.title}.json?${query}`,
    fetchFn,
    'application/json'
  )) as { meta?: { latest_amendment_date?: string } };
  const version = body.meta?.latest_amendment_date ?? '';
  if (!DATE.test(version)) throw new Error('no amendment date in the answer');
  return { version, in_force: null };
}

export function euQuery(celex: string): string {
  return [
    'PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>',
    'PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>',
    'SELECT ?date ?inForce ?consolidated WHERE {',
    `  ?act cdm:resource_legal_id_celex "${celex}"^^xsd:string .`,
    '  ?act cdm:work_date_document ?date .',
    '  OPTIONAL { ?act cdm:resource_legal_in-force ?inForce }',
    '  OPTIONAL {',
    '    ?text cdm:act_consolidated_consolidates_resource_legal ?act .',
    '    ?text cdm:resource_legal_id_celex ?consolidated',
    '  }',
    '} LIMIT 200',
  ].join('\n');
}

/** The date is the last part of a consolidated CELEX number, e.g. 02015R0757-20240101. */
export function consolidatedDate(celex: string): string | null {
  const m = /-(\d{4})(\d{2})(\d{2})$/.exec(celex);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

async function readEu(check: Extract<RuleSourceCheck, { kind: 'eu' }>, fetchFn: typeof fetch): Promise<Seen> {
  const url = `${SPARQL}?${new URLSearchParams({ query: euQuery(check.celex), format: 'application/sparql-results+json' })}`;
  type Row = Record<'date' | 'inForce' | 'consolidated', { value: string } | undefined>;
  const body = (await getJson(url, fetchFn, 'application/sparql-results+json')) as { results?: { bindings?: Row[] } };
  const rows = body.results?.bindings ?? [];
  const dates = rows
    .flatMap((r) => [r.date?.value.slice(0, 10), consolidatedDate(r.consolidated?.value ?? '')])
    .filter((d): d is string => Boolean(d) && DATE.test(d ?? ''))
    .sort();
  const version = dates.at(-1);
  if (!version) throw new Error('act not found in the answer');
  const flag = rows.find((r) => r.inForce)?.inForce?.value;
  return { version, in_force: flag === undefined ? null : flag === 'true' || flag === '1' };
}

async function readSource(check: RuleSourceCheck, fetchFn: typeof fetch, waitMs: number): Promise<Seen> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return check.kind === 'ecfr' ? await readEcfr(check, fetchFn) : await readEu(check, fetchFn);
    } catch (err) {
      if (attempt >= TRIES || LASTING.test(err instanceof Error ? err.message : '')) throw err;
      await new Promise((done) => setTimeout(done, waitMs * attempt));
    }
  }
}

export interface SourceProblem {
  id: RuleSourceId;
  reason: string;
  /** When the source was last read, or null when it never was. */
  lastRead: string | null;
  /** Not read for longer than the app trusts an old check. */
  tooLong: boolean;
  /** The source refuses us or no longer holds the act. */
  lasting: boolean;
}

export function sourceProblems(pack: RuleSourcesPack, now: Date): SourceProblem[] {
  return pack.sources.flatMap((s) =>
    s.reason
      ? [{
          id: s.id,
          reason: s.reason,
          lastRead: s.status === 'ok' ? s.checked_utc : null,
          // For a source that never answered, checked_utc is the day of the first try.
          tooLong: now.getTime() - Date.parse(s.checked_utc) > RULE_PACK_MAX_AGE_MS,
          lasting: LASTING.test(s.reason),
        }]
      : []
  );
}

export async function buildRuleSourcesPack(
  previous: RuleSourcesPack | null,
  fetchFn: typeof fetch = fetch,
  now: Date = new Date(),
  retryWaitMs: number = RETRY_WAIT_MS
): Promise<RuleSourcesPack> {
  const nowUtc = now.toISOString();
  const entries = Object.entries(AUTOMATIC_CHECKS) as Array<[RuleSourceId, RuleSourceCheck]>;
  const queues: Record<RuleSourceCheck['kind'], Promise<unknown>> = { ecfr: Promise.resolve(), eu: Promise.resolve() };
  const inTurn = (check: RuleSourceCheck): Promise<Seen> => {
    const turn = queues[check.kind].then(() => readSource(check, fetchFn, retryWaitMs));
    queues[check.kind] = turn.catch(() => undefined);
    return turn;
  };
  const sources = await Promise.all(
    entries.map(async ([id, check]): Promise<RuleSourceObservation> => {
      const old = previous?.sources.find((s) => s.id === id) ?? null;
      const history = old?.history ?? [];
      try {
        const seen = await inTurn(check);
        const known = history[0]?.version === seen.version;
        return {
          id,
          status: 'ok',
          ...seen,
          reason: null,
          checked_utc: nowUtc,
          history: known ? history : [{ version: seen.version, first_seen_utc: nowUtc }, ...history].slice(0, 50),
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        return old
          ? { ...old, reason }
          : { id, status: 'error', version: null, in_force: null, reason, checked_utc: nowUtc, history };
      }
    })
  );
  return { schema: 1, generated_utc: nowUtc, sources };
}

function argValue(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? (process.argv[i + 1] ?? null) : null;
}

function readPrevious(file: string | null): RuleSourcesPack | null {
  if (!file || !fs.existsSync(file)) return null;
  const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
  return isRuleSourcesPack(parsed) ? parsed : null;
}

async function main(): Promise<void> {
  const out = argValue('out');
  if (!out) throw new Error('--out is required');
  const pack = await buildRuleSourcesPack(readPrevious(argValue('previous')));
  console.log('| Source | Official version | In force | Problem |\n| --- | --- | --- | --- |');
  for (const s of pack.sources) console.log(`| ${s.id} | ${s.version ?? 'unknown'} | ${s.in_force ?? 'not stated'} | ${s.reason ?? ''} |`);
  fs.writeFileSync(out, JSON.stringify(pack, null, 1));
  for (const p of sourceProblems(pack, new Date())) {
    const fails = p.tooLong || p.lasting;
    // stderr, so that the annotation stays out of the summary table.
    console.error(
      `::${fails ? 'error' : 'warning'} title=Rule source ${p.id} not read::${p.reason}. Last read: ${p.lastRead ?? 'never'}.`
    );
    if (fails) process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
