/**
 * CAELUS K7 Phase 9 — Bilateral Port-Call Negotiation Room Schemas ("Two sides, one room").
 *
 * Built on merged marketplace PRs #202 & #214 (`DA_LINE_CODES`, `RFQ_SERVICE_CODES`, `DaLineItem`, `round2`).
 * All schemas are closed (`.strict()`) and keep private party limits structurally separated from
 * public room state so Party A's private limits can never serialize into Party B's payload.
 */
import { z } from 'zod';
import {
  DA_LINE_CODES,
  RFQ_SERVICE_CODES,
  round2,
  type DaLineCode,
  type DaLineItem,
  type RfqServiceCode,
} from '../marketplace/daBenchmarkAndVariance';

export const NEGOTIATION_CURRENCIES = ['USD', 'EUR', 'GBP', 'TRY'] as const;
export type NegotiationCurrency = (typeof NEGOTIATION_CURRENCIES)[number];

export type NegotiationPartyRole = 'party_a' | 'party_b';
export type NegotiationRoomStatus = 'open' | 'locked' | 'expired';

const UNLOCODE_RE = /^[A-Z]{2}[A-Z0-9]{3}$/;
const IMO_RE = /^\d{7}$/;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/;

const consumedNavigationInvites = new Set<string>();
let navigationTabConsumed = false;

function readInitialNavigationUrlParts(): { search: string; hash: string } | null {
  if (typeof window === 'undefined') return null;
  try {
    const entries = window.performance?.getEntriesByType?.('navigation');
    const first = entries && entries.length > 0 ? entries[0] : null;
    if (!first || typeof first.name !== 'string' || !first.name) return null;
    const u = new URL(first.name, window.location.origin);
    return { search: u.search || '', hash: u.hash || '' };
  } catch {
    return null;
  }
}

export function consumeNavigationInviteToken(token: string | null | undefined): void {
  if (token && token.trim()) {
    consumedNavigationInvites.add(token.trim());
  }
}

export function readInviteTokenFromLocationStrings(search: string, hash: string): string | null {
  const hashQuery = hash.includes('?') ? hash.slice(hash.indexOf('?')) : '';
  for (const part of [search, hashQuery]) {
    if (!part) continue;
    const qs = new URLSearchParams(part);
    const tok = qs.get('negotiation_invite')?.trim();
    if (tok && /^neg_inv_[A-Za-z0-9_-]{24,120}$/.test(tok)) {
      return tok;
    }
  }
  return null;
}

export function readInviteTokenFromWindowLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const live = readInviteTokenFromLocationStrings(window.location.search || '', window.location.hash || '');
  if (live) return live;
  const nav = readInitialNavigationUrlParts();
  if (nav) {
    const fromNav = readInviteTokenFromLocationStrings(nav.search, nav.hash);
    if (fromNav && !consumedNavigationInvites.has(fromNav)) {
      return fromNav;
    }
  }
  return null;
}

export function isNegotiationTabRequestedInWindowLocation(): boolean {
  if (typeof window === 'undefined') return false;
  if (readInviteTokenFromWindowLocation()) return true;
  if (/[?&]tab=negotiation\b/.test(window.location.hash) || /[?&]tab=negotiation\b/.test(window.location.search)) {
    return true;
  }
  if (!navigationTabConsumed) {
    const nav = readInitialNavigationUrlParts();
    if (nav && (/[?&]tab=negotiation\b/.test(nav.hash) || /[?&]tab=negotiation\b/.test(nav.search))) {
      navigationTabConsumed = true;
      return true;
    }
  }
  return false;
}

export function parseIsoUtcOrNull(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined || raw.trim() === '') return null;
  const ms = Date.parse(raw.trim());
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

const IsoUtcTimestampSchema = z
  .string()
  .min(10)
  .max(64)
  .refine((s) => Number.isFinite(Date.parse(s)), { message: 'INVALID_ISO_UTC_TIMESTAMP' })
  .transform((s) => new Date(Date.parse(s)).toISOString());

const LineAmountValueSchema = z.number().finite().min(0).max(100_000_000).optional();

const LineLimitMapSchema = z
  .object({
    port_dues: LineAmountValueSchema,
    pilotage: LineAmountValueSchema,
    towage: LineAmountValueSchema,
    mooring: LineAmountValueSchema,
    agency_fee: LineAmountValueSchema,
    light_dues: LineAmountValueSchema,
    customs_health: LineAmountValueSchema,
    launch_boat: LineAmountValueSchema,
    waste_marpol: LineAmountValueSchema,
    other: LineAmountValueSchema,
  })
  .strict()
  .optional();

/**
 * Private negotiation bounds for ONE party. Stored in a dedicated per-party D1 record and NEVER
 * included in shared room rows, counterparty responses, model prompts, or audit logs.
 */
export const PrivatePartyLimitsInputSchema = z
  .object({
    max_total_amount: z.number().finite().min(0).max(100_000_000).nullable().optional(),
    min_total_amount: z.number().finite().min(0).max(100_000_000).nullable().optional(),
    earliest_eta_utc: IsoUtcTimestampSchema.nullable().optional(),
    latest_eta_utc: IsoUtcTimestampSchema.nullable().optional(),
    max_days_alongside: z.number().finite().gt(0).max(120).nullable().optional(),
    max_line_amounts: LineLimitMapSchema,
    min_line_amounts: LineLimitMapSchema,
  })
  .strict()
  .superRefine((val, ctx) => {
    if (
      typeof val.min_total_amount === 'number' &&
      typeof val.max_total_amount === 'number' &&
      val.min_total_amount > val.max_total_amount
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['min_total_amount'],
        message: 'MIN_TOTAL_EXCEEDS_MAX_TOTAL',
      });
    }
    if (
      val.earliest_eta_utc &&
      val.latest_eta_utc &&
      Date.parse(val.earliest_eta_utc) > Date.parse(val.latest_eta_utc)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['earliest_eta_utc'],
        message: 'EARLIEST_ETA_AFTER_LATEST_ETA',
      });
    }
  });

export interface PrivatePartyLimits {
  readonly max_total_amount: number | null;
  readonly min_total_amount: number | null;
  readonly earliest_eta_utc: string | null;
  readonly latest_eta_utc: string | null;
  readonly max_days_alongside: number | null;
  readonly max_line_amounts: Partial<Record<DaLineCode, number>>;
  readonly min_line_amounts: Partial<Record<DaLineCode, number>>;
}

export function normalizePrivatePartyLimits(
  input?: z.infer<typeof PrivatePartyLimitsInputSchema> | null
): PrivatePartyLimits {
  const normMap = (m?: Partial<Record<DaLineCode, number>>): Partial<Record<DaLineCode, number>> => {
    const out: Partial<Record<DaLineCode, number>> = {};
    if (!m) return out;
    for (const code of DA_LINE_CODES) {
      const v = m[code];
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        out[code] = round2(v);
      }
    }
    return out;
  };
  return {
    max_total_amount: typeof input?.max_total_amount === 'number' ? round2(input.max_total_amount) : null,
    min_total_amount: typeof input?.min_total_amount === 'number' ? round2(input.min_total_amount) : null,
    earliest_eta_utc: input?.earliest_eta_utc ?? null,
    latest_eta_utc: input?.latest_eta_utc ?? null,
    max_days_alongside: typeof input?.max_days_alongside === 'number' ? round2(input.max_days_alongside) : null,
    max_line_amounts: normMap(input?.max_line_amounts),
    min_line_amounts: normMap(input?.min_line_amounts),
  };
}

export const NegotiationOfferLineInputSchema = z
  .object({
    line_code: z.enum(DA_LINE_CODES),
    description: z.string().trim().min(1).max(140),
    amount: z.number().finite().min(0).max(100_000_000),
    currency: z.enum(NEGOTIATION_CURRENCIES).optional(),
  })
  .strict();

export const NegotiationOfferInputSchema = z
  .object({
    proposed_eta_utc: IsoUtcTimestampSchema,
    days_alongside: z.number().finite().gt(0).max(120),
    currency: z.enum(NEGOTIATION_CURRENCIES),
    lines: z.array(NegotiationOfferLineInputSchema).min(1).max(40),
    notes: z.string().max(600).nullable().optional(),
  })
  .strict();

export type NegotiationOfferInput = z.infer<typeof NegotiationOfferInputSchema>;

export interface NegotiationOfferSnapshot {
  readonly offer_id: string;
  readonly seq: number;
  readonly proposer_role: NegotiationPartyRole;
  readonly proposer_name: string;
  readonly proposed_eta_utc: string;
  readonly days_alongside: number;
  readonly currency: NegotiationCurrency;
  readonly lines: readonly DaLineItem[];
  readonly total_amount: number;
  readonly notes: string | null;
  readonly untrusted_note_flagged: boolean;
  readonly created_at_utc: string;
}

export const CreateNegotiationRoomInputSchema = z
  .object({
    rfq_id: z.string().trim().min(3).max(80).nullable().optional(),
    company_id: z.string().trim().min(3).max(80).nullable().optional(),
    party_a_name: z.string().trim().min(2).max(120),
    vessel_imo: z.string().trim().regex(IMO_RE, { message: 'INVALID_VESSEL_IMO' }),
    vessel_name: z.string().trim().min(2).max(120),
    unlocode: z
      .string()
      .trim()
      .transform((s) => s.toUpperCase())
      .refine((s) => UNLOCODE_RE.test(s), { message: 'INVALID_UNLOCODE' }),
    currency: z.enum(NEGOTIATION_CURRENCIES),
    services: z.array(z.enum(RFQ_SERVICE_CODES)).max(12).optional(),
    ttl_minutes: z.number().int().min(5).max(10080).optional(),
    private_limits: PrivatePartyLimitsInputSchema.optional(),
    initial_offer: NegotiationOfferInputSchema.optional(),
  })
  .strict();

export type CreateNegotiationRoomInput = z.infer<typeof CreateNegotiationRoomInputSchema>;

export const ClaimNegotiationInviteInputSchema = z
  .object({
    invite_token: z
      .string()
      .trim()
      .regex(/^neg_inv_[A-Za-z0-9_-]{24,120}$/, { message: 'INVALID_INVITE_TOKEN_FORMAT' }),
    party_b_name: z.string().trim().min(2).max(120),
    private_limits: PrivatePartyLimitsInputSchema.optional(),
  })
  .strict();

export type ClaimNegotiationInviteInput = z.infer<typeof ClaimNegotiationInviteInputSchema>;

export const ConfirmAgreementHashInputSchema = z
  .object({
    confirmed_sha256: z
      .string()
      .trim()
      .toLowerCase()
      .regex(SHA256_HEX_RE, { message: 'INVALID_SHA256_DIGEST' }),
    confirmed_text: z.string().min(1).max(64_000).optional(),
  })
  .strict();

export type ConfirmAgreementHashInput = z.infer<typeof ConfirmAgreementHashInputSchema>;

export interface PublicNegotiationTurn {
  readonly turn_id: string;
  readonly seq: number;
  readonly kind: 'room_created' | 'counterparty_joined' | 'offer_submitted' | 'hash_confirmed' | 'agreement_locked';
  readonly actor_role: NegotiationPartyRole;
  readonly actor_name: string;
  readonly summary: string;
  readonly offer: NegotiationOfferSnapshot | null;
  readonly confirmed_sha256: string | null;
  readonly created_at_utc: string;
}

/**
 * Shared public state of a room. Contains ZERO private limit fields by construction.
 */
export interface PublicNegotiationRoomView {
  readonly room_id: string;
  readonly rfq_id: string | null;
  readonly status: NegotiationRoomStatus;
  readonly binding: boolean;
  readonly party_a_name: string;
  readonly party_b_name: string | null;
  readonly counterparty_joined: boolean;
  readonly vessel_imo: string;
  readonly vessel_name: string;
  readonly unlocode: string;
  readonly currency: NegotiationCurrency;
  readonly services: readonly RfqServiceCode[];
  readonly created_at_utc: string;
  readonly expires_at_utc: string;
  readonly current_offer: NegotiationOfferSnapshot | null;
  readonly candidate_agreement_text: string | null;
  readonly candidate_agreement_sha256: string | null;
  readonly confirmations: {
    readonly party_a_confirmed_sha256: string | null;
    readonly party_a_confirmed_at_utc: string | null;
    readonly party_b_confirmed_sha256: string | null;
    readonly party_b_confirmed_at_utc: string | null;
  };
  readonly locked_agreement_text: string | null;
  readonly locked_agreement_sha256: string | null;
  readonly locked_at_utc: string | null;
  readonly turns: readonly PublicNegotiationTurn[];
}
