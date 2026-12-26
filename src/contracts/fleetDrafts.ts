/**
 * Prompt 27 (Part B.2 / 24.2): contract for the fleet draft review list, shared by the Worker
 * (functions/api/v1/company/_fleet_drafts.ts) and the browser (src/data/companyApi.ts).
 */
import { z } from 'zod';

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Id = z.string().regex(/^[A-Za-z0-9_-]{4,64}$/);

export const CertRenewalPayloadSchema = z.object({
  /** Certificate kind id from the certificate tracker, or 'other'. */
  certificate_kind: z.string().min(1).max(60),
  certificate_title: z.string().trim().min(1).max(120).nullable(),
  expires_on: IsoDate,
});

export const AgencyRequestPayloadSchema = z.object({
  port_unlocode: z.string().regex(/^[A-Z]{2}[A-Z0-9]{3}$/),
  /** The destination text exactly as the ship's AIS message carried it. */
  ais_destination: z.string().trim().min(1).max(40),
  reported_at: z.string().min(10).max(40),
  source: z.string().max(60),
});

const Unlocode = z.string().regex(/^[A-Z]{2}[A-Z0-9]{3}$/);

/** A next leg read from the ship's own recorded port calls. */
export const RouteProposalPayloadSchema = z.object({
  /** Port of the ship's last recorded call. */
  origin_unlocode: Unlocode,
  destination_unlocode: Unlocode,
  last_call_at: z.string().min(10).max(40),
  /** `ais`: the ship's AIS message names the destination; `own_calls`: where it usually went next. */
  basis: z.enum(['ais', 'own_calls']),
  /** How often its records show this very leg, out of all its legs that began at the origin. */
  times_sailed: z.number().int().nonnegative(),
  legs_from_origin: z.number().int().nonnegative(),
});

export const PortCallsReplySchema = z.object({
  ok: z.literal(true),
  calls: z.array(z.object({ mmsi: z.string(), unlocode: z.string(), arrived_utc: z.string(), departed_utc: z.string().nullable() })),
});
export type PortCallsReply = z.infer<typeof PortCallsReplySchema>;

export const FleetDraftCandidateSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('cert_renewal'), ship_id: Id, payload: CertRenewalPayloadSchema }),
  z.object({ kind: z.literal('agency_request'), ship_id: Id, payload: AgencyRequestPayloadSchema }),
  z.object({ kind: z.literal('route_proposal'), ship_id: Id, payload: RouteProposalPayloadSchema }),
]);
export type FleetDraftCandidate = z.infer<typeof FleetDraftCandidateSchema>;

export const SubmitFleetDraftsBodySchema = z.object({ drafts: z.array(FleetDraftCandidateSchema).max(100) });

export const ApproveFleetDraftBodySchema = z.object({
  /** For a certificate renewal: the task title, in the approving member's language. */
  task_title: z.string().trim().min(1).max(160).optional(),
});

export const FleetDraftSchema = z.object({
  id: Id,
  ship_id: Id,
  ship_name: z.string().nullable(),
  ship_imo: z.string().nullable(),
  kind: z.enum(['cert_renewal', 'agency_request', 'route_proposal']),
  payload: z.record(z.string(), z.unknown()),
  status: z.enum(['pending', 'approved', 'dismissed']),
  created_at: z.string(),
  decided_by_name: z.string().nullable(),
  decided_at: z.string().nullable(),
  task_id: z.string().nullable(),
});
export type FleetDraft = z.infer<typeof FleetDraftSchema>;

export const FleetDraftsReplySchema = z.object({ ok: z.literal(true), drafts: z.array(FleetDraftSchema), added: z.number().int().nonnegative().optional() });
export type FleetDraftsReply = z.infer<typeof FleetDraftsReplySchema>;
