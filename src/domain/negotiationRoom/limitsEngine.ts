/**
 * CAELUS K7 Phase 9.1 — Pure Code-Enforced Private Negotiation Limits Engine.
 *
 * Security Invariant:
 *  - Private limits (max/min total amount, earliest/latest ETA, max days alongside, per-line caps/floors)
 *    are enforced strictly in deterministic TypeScript code — NEVER by LLM prompts.
 *  - Each party's limits are evaluated ONLY inside that party's own authenticated context (`ownLimits`),
 *    preventing binary-search oracle leaks to the counterparty.
 */
import { DA_LINE_CODES, round2, type DaLineCode, type DaLineItem } from '../marketplace/daBenchmarkAndVariance';
import type { PrivatePartyLimits } from './schema';

export interface OfferForLimitEvaluation {
  readonly proposed_eta_utc: string;
  readonly days_alongside: number;
  readonly currency: string;
  readonly lines: readonly DaLineItem[];
  readonly total_amount: number;
}

export type LimitViolationCode =
  | 'MAX_TOTAL_EXCEEDED'
  | 'MIN_TOTAL_UNDERRUN'
  | 'ETA_BEFORE_EARLIEST_LIMIT'
  | 'ETA_AFTER_LATEST_LIMIT'
  | 'MAX_DAYS_ALONGSIDE_EXCEEDED'
  | `LINE_MAX_EXCEEDED:${DaLineCode}`
  | `LINE_MIN_UNDERRUN:${DaLineCode}`;

export interface PrivateLimitEvaluation {
  readonly within_own_limits: boolean;
  readonly can_confirm: boolean;
  readonly violations: readonly LimitViolationCode[];
}

export function evaluateOfferAgainstPrivateLimits(
  offer: OfferForLimitEvaluation,
  ownLimits: PrivatePartyLimits
): PrivateLimitEvaluation {
  const violations: LimitViolationCode[] = [];
  const total = round2(offer.total_amount);

  if (ownLimits.max_total_amount !== null && total > round2(ownLimits.max_total_amount) + 1e-9) {
    violations.push('MAX_TOTAL_EXCEEDED');
  }

  if (ownLimits.min_total_amount !== null && total + 1e-9 < round2(ownLimits.min_total_amount)) {
    violations.push('MIN_TOTAL_UNDERRUN');
  }

  const etaMs = Date.parse(offer.proposed_eta_utc);
  if (ownLimits.earliest_eta_utc !== null) {
    const earliestMs = Date.parse(ownLimits.earliest_eta_utc);
    if (Number.isFinite(etaMs) && Number.isFinite(earliestMs) && etaMs < earliestMs) {
      violations.push('ETA_BEFORE_EARLIEST_LIMIT');
    }
  }

  if (ownLimits.latest_eta_utc !== null) {
    const latestMs = Date.parse(ownLimits.latest_eta_utc);
    if (Number.isFinite(etaMs) && Number.isFinite(latestMs) && etaMs > latestMs) {
      violations.push('ETA_AFTER_LATEST_LIMIT');
    }
  }

  if (
    ownLimits.max_days_alongside !== null &&
    round2(offer.days_alongside) > round2(ownLimits.max_days_alongside) + 1e-9
  ) {
    violations.push('MAX_DAYS_ALONGSIDE_EXCEEDED');
  }

  const sumByLine = new Map<DaLineCode, number>();
  for (const line of offer.lines) {
    sumByLine.set(line.line_code, round2((sumByLine.get(line.line_code) ?? 0) + line.amount));
  }

  for (const code of DA_LINE_CODES) {
    const lineMax = ownLimits.max_line_amounts[code];
    const actual = sumByLine.get(code) ?? 0;
    if (typeof lineMax === 'number' && actual > round2(lineMax) + 1e-9) {
      violations.push(`LINE_MAX_EXCEEDED:${code}`);
    }

    const lineMin = ownLimits.min_line_amounts[code];
    if (typeof lineMin === 'number' && actual + 1e-9 < round2(lineMin)) {
      violations.push(`LINE_MIN_UNDERRUN:${code}`);
    }
  }

  return {
    within_own_limits: violations.length === 0,
    can_confirm: violations.length === 0,
    violations,
  };
}
