/**
 * Prompt 18.2: the reply contract of POST /api/v1/port-entry/decide, shared by the Worker
 * (functions/api/v1/port-entry/decide.ts) and the port-entry card (PortEntrySituationCard.tsx).
 * The Worker never decides entry itself; it either names the missing facts or hands a normalised
 * input to the Z3 solver on the client. A reply outside this contract is not used: the card then
 * solves from the user's own input, as it does offline.
 */
import { z } from 'zod';
import type { PortEntrySituationInput } from '../domain/portEntry/portEntryPrecheck';

/** The Worker's normalised situation, handed to the client-side Z3 solver as is. */
const NormalizedInputSchema = z.custom<PortEntrySituationInput>((v) => v !== null && typeof v === 'object' && !Array.isArray(v));

const SourceSchema = z.looseObject({ label: z.string(), url: z.string() });

export const PortEntryUnknownInputReplySchema = z.looseObject({
  ok: z.literal(true),
  status: z.literal('UNKNOWN_INPUT'),
  needs_solver: z.literal(false),
  solver_ran: z.literal(false),
  missing_facts: z.array(z.string()),
  summary_en: z.string(),
  summary_tr: z.string(),
  normalized_input: NormalizedInputSchema,
  input_sha256: z.string(),
  sources: z.array(SourceSchema),
});

export const PortEntryNeedsSolverReplySchema = z.looseObject({
  ok: z.literal(true),
  status: z.literal('NEEDS_SOLVER'),
  needs_solver: z.literal(true),
  solver_ran: z.literal(false),
  precheck: z.looseObject({
    candidate_verdict: z.string(),
    violated_rule_ids: z.array(z.string()),
    reasons: z.array(z.unknown()),
    summary_en: z.string(),
    summary_tr: z.string(),
  }),
  normalized_input: NormalizedInputSchema,
  input_sha256: z.string(),
  sources: z.array(SourceSchema),
});

export const PortEntryDecideReplySchema = z.discriminatedUnion('status', [
  PortEntryUnknownInputReplySchema,
  PortEntryNeedsSolverReplySchema,
]);

export type PortEntryDecideReply = z.infer<typeof PortEntryDecideReplySchema>;
