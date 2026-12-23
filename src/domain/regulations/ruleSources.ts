/**
 * Which official source each coded rule rests on, and whether that source has changed since a
 * person last looked at the rule.
 *
 * A daily job (`scripts/build-rule-sources-pack.ts`) reads only the version date of each source.
 * Nothing here rewrites a rule: a newer official version marks it `needs_review`, and it returns to
 * `current` only when a person adds an entry to `ruleReviews.json` through a pull request.
 */
import { RULE_SOURCE_URLS } from '../portEntry/requirementsEngine';
import reviewsJson from './ruleReviews.json';

/** The day the rule list was written (PR 40). Changes before it were visible to its author. */
export const RULES_WRITTEN_ON = '2026-12-10';
/** A pack older than this says nothing about today. */
export const RULE_PACK_MAX_AGE_MS = 3 * 86_400_000;
export const RULE_PACK_URL =
  'https://github.com/borabirhekimoglu8-ops/CAELUS/releases/download/world-data-latest/rule-sources.json';

export type RuleSourceId = keyof typeof RULE_SOURCE_URLS;

export type RuleSourceCheck =
  | { kind: 'ecfr'; title: number; part: number; subpart: string | null }
  | { kind: 'eu'; celex: string };

/** Sources that publish a machine-readable version date. The rest have to be read by a person. */
export const AUTOMATIC_CHECKS: Partial<Record<RuleSourceId, RuleSourceCheck>> = {
  usNoa: { kind: 'ecfr', title: 33, part: 160, subpart: 'C' },
  usCofr: { kind: 'ecfr', title: 33, part: 138, subpart: null },
  usVrp: { kind: 'ecfr', title: 33, part: 155, subpart: 'D' },
  usBallast: { kind: 'ecfr', title: 33, part: 151, subpart: 'D' },
  euMrv: { kind: 'eu', celex: '32015R0757' },
  fuelEu: { kind: 'eu', celex: '32023R1805' },
  euWaste: { kind: 'eu', celex: '32019L0883' },
  euPsc: { kind: 'eu', celex: '32009L0016' },
  euVts: { kind: 'eu', celex: '32002L0059' },
  euSulphur: { kind: 'eu', celex: '32016L0802' },
  euSrr: { kind: 'eu', celex: '32013R1257' },
};

export interface RuleSourceVersion {
  /** Date of the latest official text (YYYY-MM-DD). */
  version: string;
  first_seen_utc: string;
}

export interface RuleSourceObservation {
  id: RuleSourceId;
  status: 'ok' | 'error';
  version: string | null;
  /** False when the source says the act is no longer in force; null when it does not say. */
  in_force: boolean | null;
  reason: string | null;
  checked_utc: string;
  /** Versions seen by the job, newest first. */
  history: RuleSourceVersion[];
}

export interface RuleSourcesPack {
  schema: 1;
  generated_utc: string;
  sources: RuleSourceObservation[];
}

export interface RuleReview {
  source: string;
  version: string;
  reviewed_on: string;
  reviewed_by: string;
  note: string;
}

export type RuleCheckState = 'current' | 'needs_review' | 'manual_only' | 'unknown';

export interface RuleSourceState {
  state: RuleCheckState;
  officialVersion: string | null;
  /** The version a person last compared the rule with. */
  reviewedVersion: string;
  /** When the source was last read; kept when that is too long ago to say anything about today. */
  checkedUtc: string | null;
}

const REVIEWS = reviewsJson as RuleReview[];
const ID_BY_URL = new Map<string, RuleSourceId>(
  Object.entries(RULE_SOURCE_URLS).map(([id, url]) => [url, id as RuleSourceId])
);

export function isRuleSourcesPack(value: unknown): value is RuleSourcesPack {
  const v = value as RuleSourcesPack | null;
  return Boolean(v) && v?.schema === 1 && typeof v.generated_utc === 'string' && Array.isArray(v.sources);
}

export function ruleSourceState(
  sourceUrl: string,
  pack: RuleSourcesPack | null,
  nowMs: number,
  reviews: readonly RuleReview[] = REVIEWS
): RuleSourceState {
  const id = ID_BY_URL.get(sourceUrl);
  const reviewedVersion = reviews
    .filter((r) => r.source === id)
    .reduce((latest, r) => (r.version > latest ? r.version : latest), RULES_WRITTEN_ON);
  const base = { officialVersion: null, reviewedVersion, checkedUtc: null };
  if (!id || !AUTOMATIC_CHECKS[id]) return { state: 'manual_only', ...base };

  const seen = pack?.sources.find((s) => s.id === id);
  const checkedMs = Date.parse(seen?.checked_utc ?? '');
  if (!seen || seen.status !== 'ok' || !seen.version || !(nowMs - checkedMs <= RULE_PACK_MAX_AGE_MS)) {
    return { state: 'unknown', ...base, checkedUtc: seen?.status === 'ok' ? seen.checked_utc : null };
  }
  const changed = seen.version > reviewedVersion || seen.in_force === false;
  return {
    state: changed ? 'needs_review' : 'current',
    officialVersion: seen.version,
    reviewedVersion,
    checkedUtc: seen.checked_utc,
  };
}
