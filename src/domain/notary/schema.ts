/**
 * Port-call Notary (Deniz Noteri, prompt 31 Phase 6): the record that gets sealed.
 *
 * Units are whole numbers where a threshold or an amount depends on them: minutes, kilograms and cents.
 * Instants are UTC. The port's clock is stored as the offset that was used, so a sealed record gives the
 * same amount later even if the time-zone tables of the computer that checks it have changed.
 * Nothing here has a default: a value nobody read stays unread and is asked about (see laytime.ts).
 */
import { z } from 'zod';

const Id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
/** Unpaired surrogates have no UTF-8 form, so two different texts could share one hash. */
const wellFormed = (s: string) => !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);
const text = (max: number) => z.string().min(1).max(max).refine(wellFormed, 'NOT_WELL_FORMED');

/** A UTC instant on a whole minute, always written the same way. */
export const UtcMinuteSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/)
  .refine((s) => {
    const ms = Date.parse(s);
    return Number.isFinite(ms) && new Date(ms).toISOString() === s;
  }, 'NOT_A_CALENDAR_TIME');

const Sha256Hex = z.string().regex(/^[0-9a-f]{64}$/);
const Cents = z.number().int().min(0).max(1_000_000_000_000);
const Minutes = z.number().int().min(0).max(600_000);
const Kilograms = z.number().int().min(1).max(1_000_000_000_000);

// ─────────────────────────────── Timeline ───────────────────────────────

export const NotarySourceSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('ais'), provider: text(60) }),
  z.strictObject({ kind: z.literal('weather'), provider: text(60), url: z.url().max(500).nullable() }),
  /** A document the user read and confirmed: its own hash and the line the value came from. */
  z.strictObject({ kind: z.literal('document'), title: text(160), sha256: Sha256Hex, line: text(200).nullable() }),
  z.strictObject({ kind: z.literal('manual'), entered_by: text(80) }),
]);
export type NotarySource = z.infer<typeof NotarySourceSchema>;

/**
 * measured: a receiver or a weather model step says so.
 * confirmed: a person checked it against the document or typed it.
 * none: only for `no_data`, where there is nothing to be confident about.
 */
export const NotaryConfidenceSchema = z.enum(['measured', 'confirmed', 'none']);

export const NotaryEventSchema = z
  .strictObject({
    id: Id,
    /** A SOF event code, or one of: ais_arrival, ais_departure, ais_moving, ais_stopped, weather_over_limit, no_data. */
    code: z.string().regex(/^[A-Za-z_]{2,60}$/),
    at_utc: UtcMinuteSchema,
    /** null for a moment; set for a period. */
    end_utc: UtcMinuteSchema.nullable(),
    time_zone: text(60),
    utc_offset_minutes: z.number().int().min(-840).max(840),
    source: NotarySourceSchema,
    confidence: NotaryConfidenceSchema,
    detail: z.record(z.string().regex(/^[a-z_]{1,40}$/), z.union([z.number(), text(200), z.null()])),
  })
  .refine((e) => e.end_utc === null || e.end_utc > e.at_utc, 'END_NOT_AFTER_START')
  .refine((e) => (e.code === 'no_data') === (e.confidence === 'none'), 'CONFIDENCE_DOES_NOT_MATCH_CODE');
export type NotaryEvent = z.infer<typeof NotaryEventSchema>;

// ─────────────────────────────── Laytime ───────────────────────────────

export const NotaryPartySchema = z.enum(['owner', 'charterer']);
export type NotaryParty = z.infer<typeof NotaryPartySchema>;

export const NotaryClauseSchema = z.strictObject({ id: Id, number: text(40), text: text(4000) });
export type NotaryClause = z.infer<typeof NotaryClauseSchema>;

/** A term as one side reads it. `unread` and `ambiguous` are never replaced by an assumption. */
const term = <T extends z.ZodType>(value: T) =>
  z.discriminatedUnion('state', [
    z.strictObject({ state: z.literal('read'), value, clause_id: Id.nullable() }),
    z.strictObject({ state: z.literal('ambiguous'), clause_id: Id }),
    z.strictObject({ state: z.literal('unread') }),
  ]);

const HhMm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const LocalDate = z.iso.date();
const Dow = z.number().int().min(0).max(6);

export const NotaryBasisSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('SHINC') }),
  z.strictObject({
    kind: z.enum(['SHEX', 'FHEX']),
    /** true = time worked in an excepted period counts (unless used); false = it does not (even if used). */
    unless_used: z.boolean(),
    /** The excepted periods as the clause gives them, in port time. 0 = Sunday. */
    windows: z.array(z.strictObject({ from_dow: Dow, from_time: HhMm, to_dow: Dow, to_time: HhMm })).min(1).max(7),
  }),
]);

const PeriodSchema = z
  .strictObject({ from_utc: UtcMinuteSchema, to_utc: UtcMinuteSchema })
  .refine((p) => p.to_utc > p.from_utc, 'END_NOT_AFTER_START');

/** What one side says an interruption does to the clock. */
export const InterruptionReadingSchema = z.strictObject({
  interruption_id: Id,
  stops_laytime: z.boolean(),
  stops_demurrage: z.boolean(),
  clause_id: Id.nullable(),
});

export const NotaryPositionSchema = z.strictObject({
  nor_tendered_utc: term(UtcMinuteSchema),
  completed_utc: term(UtcMinuteSchema),
  cargo_kg: term(Kilograms),
  allowance: term(
    z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('rate'), kg_per_day: Kilograms }),
      z.strictObject({ kind: z.literal('fixed'), minutes: Minutes.min(1) }),
    ])
  ),
  commencement: term(
    z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('gencon94') }),
      z.strictObject({ kind: z.literal('turn_time'), minutes: Minutes }),
      z.strictObject({ kind: z.literal('immediate') }),
    ])
  ),
  basis: term(NotaryBasisSchema),
  holidays: term(z.array(LocalDate).max(60)),
  /** Periods worked inside excepted time; only asked for on "unless used" terms. */
  worked_in_excepted: term(z.array(PeriodSchema).max(200)),
  demurrage_cents_per_day: term(Cents),
  demurrage_basis: term(z.enum(['pro_rata', 'per_day_or_part_thereof'])),
  always_on_demurrage: term(z.boolean()),
  /** 0 when the charter party gives no despatch. */
  despatch_cents_per_day: term(Cents),
  despatch_basis: term(z.enum(['WTS', 'ATS'])),
  interruptions: z.array(InterruptionReadingSchema).max(200),
});
export type NotaryPosition = z.infer<typeof NotaryPositionSchema>;

export const NotaryInterruptionSchema = z
  .strictObject({
    id: Id,
    kind: z.enum(['weather', 'shifting', 'strike', 'breakdown_owner', 'breakdown_charterer', 'port_closure', 'other']),
    from_utc: UtcMinuteSchema,
    to_utc: UtcMinuteSchema,
    /** Timeline events that show it. */
    event_ids: z.array(Id).max(50),
  })
  .refine((p) => p.to_utc > p.from_utc, 'END_NOT_AFTER_START');
export type NotaryInterruption = z.infer<typeof NotaryInterruptionSchema>;

export const LaytimeCaseSchema = z.strictObject({
  operation: z.enum(['loading', 'discharging']),
  currency: z.string().regex(/^[A-Z]{3}$/),
  /** One clock for the whole calculation; see resolvePortClock for ports that change their clocks meanwhile. */
  utc_offset_minutes: z.number().int().min(-840).max(840),
  clauses: z.array(NotaryClauseSchema).max(200),
  interruptions: z.array(NotaryInterruptionSchema).max(200),
  /** null when that side's reading has not been entered. */
  owner: NotaryPositionSchema.nullable(),
  charterer: NotaryPositionSchema.nullable(),
});
export type LaytimeCase = z.infer<typeof LaytimeCaseSchema>;

const SegmentCauseSchema = z
  .strictObject({
    kind: z.enum(['interruption', 'excepted_period', 'holiday']),
    interruption_id: Id.nullable(),
    clause_id: Id.nullable(),
  })
  .nullable();

export const LaytimeSegmentSchema = z.strictObject({
  from_utc: UtcMinuteSchema,
  to_utc: UtcMinuteSchema,
  minutes: z.number().int().positive(),
  state: z.enum(['notice', 'laytime', 'laytime_stopped', 'demurrage', 'demurrage_stopped']),
  cause: SegmentCauseSchema,
});
export type LaytimeSegment = z.infer<typeof LaytimeSegmentSchema>;

export const SideCalculationSchema = z.strictObject({
  commenced_utc: UtcMinuteSchema,
  allowed_minutes: z.number().int().positive(),
  used_minutes: z.number().int().nonnegative(),
  expired_utc: UtcMinuteSchema.nullable(),
  demurrage_minutes: z.number().int().nonnegative(),
  saved_minutes: z.number().int().nonnegative(),
  demurrage_cents: z.number().int().nonnegative(),
  despatch_cents: z.number().int().nonnegative(),
  /** Positive: charterer owes owner. Negative: owner owes charterer. */
  net_to_owner_cents: z.number().int(),
  segments: z.array(LaytimeSegmentSchema),
});
export type SideCalculation = z.infer<typeof SideCalculationSchema>;

const ClockSchema = z.enum(['off', 'laytime', 'demurrage']);

export const LaytimeComparisonSchema = z.strictObject({
  /** The first minute in which the two clocks differ; null when they never do. */
  parts_at_utc: UtcMinuteSchema.nullable(),
  differences: z.array(
    z.strictObject({
      from_utc: UtcMinuteSchema,
      to_utc: UtcMinuteSchema,
      minutes: z.number().int().positive(),
      owner: z.strictObject({ clock: ClockSchema, cause: SegmentCauseSchema }),
      charterer: z.strictObject({ clock: ClockSchema, cause: SegmentCauseSchema }),
    })
  ),
  /** Terms the two sides read differently, which can move the amount without moving a clock. */
  terms: z.array(z.string()),
  /** Owner's net amount minus charterer's net amount. */
  difference_cents: z.number().int(),
});
export type LaytimeComparison = z.infer<typeof LaytimeComparisonSchema>;

export const LaytimeCalculationSchema = z.strictObject({
  owner: SideCalculationSchema.nullable(),
  charterer: SideCalculationSchema.nullable(),
  comparison: LaytimeComparisonSchema.nullable(),
});
export type LaytimeCalculation = z.infer<typeof LaytimeCalculationSchema>;

// ─────────────────────────────── Record and seal ───────────────────────────────

export const NOTARY_RECORD_SCHEMA_ID = 'caelus.notary.port-call/1';
export const NOTARY_SEAL_SCHEMA_ID = 'caelus.notary.sealed/1';

export const NotaryRecordSchema = z.strictObject({
  schema: z.literal(NOTARY_RECORD_SCHEMA_ID),
  vessel: z.strictObject({
    name: text(80),
    imo: z.string().regex(/^\d{7}$/).nullable(),
    mmsi: z.string().regex(/^\d{9}$/).nullable(),
  }),
  port: z.strictObject({
    name: text(120),
    unlocode: z.string().regex(/^[A-Z]{2}[A-Z0-9]{3}$/).nullable(),
    time_zone: text(60),
  }),
  events: z.array(NotaryEventSchema).max(2000),
  laytime: z.strictObject({ case: LaytimeCaseSchema, calculation: LaytimeCalculationSchema }).nullable(),
  /** Hash of the sealed record this one corrects. */
  corrects_sha256: Sha256Hex.nullable(),
});
export type NotaryRecord = z.infer<typeof NotaryRecordSchema>;

export const SealedNotaryFileSchema = z.strictObject({
  schema: z.literal(NOTARY_SEAL_SCHEMA_ID),
  record: NotaryRecordSchema,
  seal: z.strictObject({
    algorithm: z.literal('Ed25519'),
    canonicalization: z.literal('RFC8785'),
    record_sha256: Sha256Hex,
    sealed_at_utc: z.iso.datetime({ precision: 3 }),
    key_id: z.string().regex(/^cnk_[0-9a-f]{24}$/),
    signature_hex: z.string().regex(/^[0-9a-f]{128}$/),
  }),
});
export type SealedNotaryFile = z.infer<typeof SealedNotaryFileSchema>;
