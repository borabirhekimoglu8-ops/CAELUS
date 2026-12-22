/**
 * Daily check of the official sources behind the coded port-entry rules.
 *
 *   npx tsx scripts/build-rule-sources-pack.ts --out <file> [--previous <file>]
 *
 * Reads only version dates (eCFR versioner API, EU Publications Office SPARQL). No rule text is
 * copied and no rule is changed. A source that fails keeps its last known version and its old
 * `checked_utc`, so the app turns it into "unknown" after three days instead of hiding the failure.
 */
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  AUTOMATIC_CHECKS,
  isRuleSourcesPack,
  type RuleSourceCheck,
  type RuleSourceId,
  type RuleSourceObservation,
  type RuleSourcesPack,
} from '../src/domain/regulations/ruleSources';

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

export async function buildRuleSourcesPack(
  previous: RuleSourcesPack | null,
  fetchFn: typeof fetch = fetch,
  now: Date = new Date()
): Promise<RuleSourcesPack> {
  const nowUtc = now.toISOString();
  const entries = Object.entries(AUTOMATIC_CHECKS) as Array<[RuleSourceId, RuleSourceCheck]>;
  const sources = await Promise.all(
    entries.map(async ([id, check]): Promise<RuleSourceObservation> => {
      const old = previous?.sources.find((s) => s.id === id) ?? null;
      const history = old?.history ?? [];
      try {
        const seen = check.kind === 'ecfr' ? await readEcfr(check, fetchFn) : await readEu(check, fetchFn);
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
  const failed = pack.sources.filter((s) => s.reason);
  if (failed.length > 0) {
    console.error(`${failed.length} source(s) could not be read: ${failed.map((s) => s.id).join(', ')}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
