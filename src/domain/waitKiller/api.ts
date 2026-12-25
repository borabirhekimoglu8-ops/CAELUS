/**
 * Shared contract & browser client for `/api/v1/wait-killer/*` (Phase 7.6).
 *
 * Pure module (reads no clock and no random number).
 * Strict Zod schemas reject any unexpected field so confidential charter-party clause text
 * can never enter the company savings ledger.
 */
import { z } from 'zod';
import type { LedgerEntry, LedgerError, LedgerItem, LedgerSummary, LedgerVerification } from './ledger';

export const WAIT_KILLER_LEDGER_MAX_BYTES = 128 * 1024;

const Sha256Hex = z.string().regex(/^[0-9a-f]{64}$/);
const IsoTime = z.string().min(10).max(40).refine((s) => Number.isFinite(Date.parse(s)), 'INVALID_UTC');
const AreaIdSchema = z.enum([
  'bosphorus_approaches',
  'gibraltar',
  'singapore_malacca',
  'suez_approaches',
  'rotterdam_approaches',
  'houston_ship_channel',
]);
const HorizonSchema = z.union([z.literal(1), z.literal(6), z.literal(24)]);
const SafetyRuleIdSchema = z.enum([
  'speed_not_below_minimum',
  'speed_not_above_maximum',
  'sailing_time_is_enough',
  'arrives_in_time',
  'route_wave',
  'route_wind',
  'arrival_wave',
  'arrival_wind',
  'bunker_reserve',
]);
const AdviceLimitSchema = z.enum([
  'fuel_unknown',
  'price_unknown',
  'anchor_fuel_unknown',
  'bunker_not_checked',
  'start_is_an_estimate',
  'speed_over_ground',
  'bills_of_lading_not_checked',
]);

const SpeedOptionSchema = z.strictObject({
  id: z.enum(['keep', 'halfway', 'just_in_time']),
  speedCkn: z.number().int().positive(),
  sailSec: z.number().int().positive(),
  arrivalUtc: IsoTime,
  waitSec: z.number().int(),
  burnKg: z.number().int().nonnegative().nullable(),
});

const SavingSchema = z.strictObject({
  seaFuelKg: z.number().int().nullable(),
  anchorFuelKg: z.number().int().nullable(),
  totalFuelKg: z.number().int().nullable(),
  cents: z.number().int().nullable(),
  currency: z.string().regex(/^[A-Z]{3}$/).nullable(),
  waitingSec: z.number().int(),
});

const SafetyVerdictSchema = z.strictObject({
  verdict: z.enum(['safe', 'unsafe', 'no_verdict']),
  broken: z.array(SafetyRuleIdSchema),
  notChecked: z.array(SafetyRuleIdSchema),
  solver: z.string().max(120).nullable(),
  smt2Sha256: Sha256Hex.nullable(),
  reason: z.string().max(300).nullable(),
});

const CheckedOptionSchema = SpeedOptionSchema.extend({
  saving: SavingSchema,
  safety: SafetyVerdictSchema,
});

const GateComparisonSchema = z.strictObject({
  area: AreaIdSchema,
  horizonH: HorizonSchema,
  forecastN: z.number().int().nonnegative(),
  noChangeN: z.number().int().nonnegative(),
  forecastP50Ships: z.number().nullable(),
  noChangeP50Ships: z.number().nullable(),
  forecastP90Ships: z.number().nullable(),
  noChangeP90Ships: z.number().nullable(),
  beatsNoChange: z.boolean(),
});

const GateResultSchema = z.strictObject({
  open: z.boolean(),
  reason: z
    .enum(['queue_unavailable', 'area_not_measured', 'queue_stale', 'forecast_not_better_here', 'too_few_areas'])
    .nullable(),
  horizonsH: z.array(HorizonSchema),
  comparisons: z.array(GateComparisonSchema),
  areasPassing: z.array(z.strictObject({ horizonH: HorizonSchema, areas: z.array(AreaIdSchema) })),
  queueNow: z.strictObject({ ships: z.number().int().nonnegative(), atUtc: IsoTime }).nullable(),
});

const ContractVerdictSchema = z.discriminatedUnion('verdict', [
  z.strictObject({ verdict: z.literal('no_charterer') }),
  z.strictObject({ verdict: z.literal('clause_allows'), clauseNumber: z.string().max(60).nullable() }),
  z.strictObject({
    verdict: z.literal('needs_consent'),
    reason: z.enum(['no_clause', 'clause_needs_request', 'clause_not_in_text']),
    clauseNumber: z.string().max(60).nullable(),
  }),
]);

export const WaitKillerAdviceSchema = z.strictObject({
  schema: z.literal('caelus.wait-killer.advice.v1'),
  madeAtUtc: IsoTime,
  validUntilUtc: IsoTime,
  ship: z.strictObject({
    imo: z.string().regex(/^\d{7}$/).nullable(),
    name: z.string().max(120).nullable(),
  }),
  area: AreaIdSchema,
  gate: GateResultSchema,
  start: z.strictObject({
    kind: z.enum(['terminal', 'queue']),
    source: z.string().min(1).max(160),
    expectedUtc: IsoTime,
    errorP90Sec: z.number().int().nonnegative().nullable(),
    latestArrivalUtc: IsoTime,
  }),
  sources: z.record(
    z.string().max(60),
    z.strictObject({ source: z.string().min(1).max(160), atUtc: IsoTime.nullable() }),
  ),
  keep: SpeedOptionSchema,
  options: z.array(CheckedOptionSchema).max(10),
  recommended: CheckedOptionSchema,
  contract: ContractVerdictSchema,
  needsConsent: z.boolean(),
  limits: z.array(AdviceLimitSchema),
});

export const ConsentSchema = z.strictObject({
  adviceSha256: Sha256Hex,
  party: z.string().min(1).max(120),
  givenBy: z.string().min(1).max(120),
  givenAtUtc: IsoTime,
  evidence: z.string().min(1).max(300),
});

export const DecisionBodySchema = z.strictObject({
  adviceSha256: Sha256Hex,
  choice: z.enum(['accepted', 'declined']),
  decidedBy: z.string().min(1).max(120),
  consent: ConsentSchema.nullable(),
});

export const OutcomeBodySchema = z.strictObject({
  adviceSha256: Sha256Hex,
  actualArrivalUtc: IsoTime.nullable(),
  actualStartUtc: IsoTime.nullable(),
  seaFuelUsedKg: z.number().int().min(0).max(50_000_000).nullable(),
  source: z.string().min(1).max(160),
  corrects: z
    .strictObject({
      entrySha256: Sha256Hex,
      reason: z.string().min(1).max(400),
    })
    .nullable(),
});

export const LedgerItemSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('advice'), body: WaitKillerAdviceSchema }),
  z.strictObject({ kind: z.literal('decision'), body: DecisionBodySchema }),
  z.strictObject({ kind: z.literal('outcome'), body: OutcomeBodySchema }),
]);

export const LedgerAppendRequestSchema = z.strictObject({
  item: LedgerItemSchema,
});
export type LedgerAppendRequest = z.infer<typeof LedgerAppendRequestSchema>;

export interface WaitKillerLedgerReply {
  readonly ok: true;
  readonly entries: LedgerEntry[];
  readonly head: string | null;
  readonly verified: boolean;
  readonly verification: LedgerVerification;
  readonly summary: LedgerSummary;
}

export interface WaitKillerAppendReply {
  readonly ok: true;
  readonly entry: LedgerEntry;
  readonly head: string;
  readonly summary: LedgerSummary;
}

export class WaitKillerApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: LedgerError | string,
  ) {
    super(code);
  }
}

export async function fetchCompanyWaitKillerLedger(
  companyId: string,
  fetchFn: typeof fetch = fetch,
): Promise<WaitKillerLedgerReply> {
  const res = await fetchFn(`/api/v1/wait-killer/companies/${encodeURIComponent(companyId)}/ledger`, {
    method: 'GET',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  const body = (await res.json().catch(() => ({}))) as Partial<WaitKillerLedgerReply> & { error?: string };
  if (!res.ok || body.ok !== true) {
    throw new WaitKillerApiError(res.status, String(body.error ?? `HTTP_${res.status}`));
  }
  return body as WaitKillerLedgerReply;
}

export async function appendCompanyWaitKillerLedger(
  companyId: string,
  item: LedgerItem,
  fetchFn: typeof fetch = fetch,
): Promise<WaitKillerAppendReply> {
  const res = await fetchFn(`/api/v1/wait-killer/companies/${encodeURIComponent(companyId)}/ledger`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ item }),
  });
  const body = (await res.json().catch(() => ({}))) as Partial<WaitKillerAppendReply> & { error?: string };
  if (!res.ok || body.ok !== true) {
    throw new WaitKillerApiError(res.status, String(body.error ?? `HTTP_${res.status}`));
  }
  return body as WaitKillerAppendReply;
}
