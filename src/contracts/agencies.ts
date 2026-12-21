/**
 * Prompt 18.2 / 26.5: single shared Zod contract for maritime agencies, scorecards, and BIMCO SOF.
 * Consolidates `src/schemas/agencySof.zod.ts` (which re-exports from here) and shares one schema
 * between Cloudflare Edge (`functions/api/v1/agencies.ts`), local daemon clients
 * (`src/data/globalAgencySofClient.ts`), and port-agent clients (`src/data/portAgentsClient.ts`).
 */
import { z } from 'zod';

export class ContractMismatchError extends Error {
  readonly code = 'CONTRACT_MISMATCH';
  readonly issues: ReadonlyArray<z.core.$ZodIssue>;

  constructor(issues: ReadonlyArray<z.core.$ZodIssue>, endpoint?: string) {
    super(endpoint ? `CONTRACT_MISMATCH (${endpoint})` : 'CONTRACT_MISMATCH');
    this.name = 'ContractMismatchError';
    this.issues = issues.slice(0, 5);
  }
}

export function assertContract<T>(schema: z.ZodType<T>, raw: unknown, endpoint?: string): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ContractMismatchError(parsed.error.issues, endpoint);
  }
  return parsed.data;
}

export const Sha256Schema = z.string().regex(/^[a-f0-9]{64}$/);
export const UnlocodeSchema = z.string().regex(/^[A-Z]{2}[A-Z2-9]{3}$/);
export const UnlocodeLooseSchema = z.string().regex(/^[A-Z]{2}[A-Z0-9]{3}$/);
export const Imo7Schema = z.string().regex(/^[0-9]{7}$/);
export const Iso2Schema = z.string().regex(/^[A-Z]{2}$/);

export const AgencyAccreditationCodeSchema = z.enum([
  'FONASBA_QUALITY_STANDARD',
  'ISO_9001',
  'ISO_14001',
  'ISO_45001',
  'ISO_28000',
  'BIMCO_MEMBER',
  'INTERTANKO_ASSOCIATE',
  'NATIONAL_MARITIME_LICENSE',
]);

export const AgencyServiceCodeSchema = z.enum([
  'PORT_AGENCY',
  'HUSBANDRY',
  'PROTECTING_AGENCY',
  'CHARTERERS_AGENCY',
  'BUNKERING_COORDINATION',
  'CREW_CHANGE',
  'CUSTOMS_IMMIGRATION',
  'ROPAX_PASSENGER_OPS',
  'CARGO_DOCUMENTATION',
  'OFFSHORE_SUPPORT',
  'DRYDOCK_REPAIR_AGENCY',
  'CANAL_TRANSIT_AGENCY',
]);

export const SofEventCodeSchema = z.enum([
  'EOSP',
  'ARRIVED_ANCHORAGE',
  'NOR_TENDERED',
  'NOR_ACCEPTED',
  'PILOT_ON_BOARD',
  'TUGS_MADE_FAST',
  'FIRST_LINE_ASHORE',
  'ALL_FAST',
  'FREE_PRATIQUE_GRANTED',
  'CUSTOMS_IMMIGRATION_CLEARED',
  'OPS_COMMENCED',
  'OPS_SUSPENDED_WEATHER',
  'OPS_SUSPENDED_PORT',
  'OPS_SUSPENDED_VESSEL',
  'OPS_RESUMED',
  'OPS_COMPLETED',
  'BUNKERING_COMMENCED',
  'BUNKERING_COMPLETED',
  'DOCUMENTS_ON_BOARD',
  'UNBERTHED',
  'PILOT_AWAY',
  'COSP',
]);

export const MaritimeAgencySchema = z.object({
  agency_id: z.string().uuid(),
  legal_name: z.string().min(1),
  iso_country_code: Iso2Schema,
  headquarters_unlocode: UnlocodeSchema.nullable(),
  imo_company_number: Imo7Schema.nullable(),
  website_url: z.string().url().nullable(),
  ops_email: z.string().email().nullable(),
  ops_phone_24_7: z.string().nullable(),
  accreditations: z.array(AgencyAccreditationCodeSchema),
  services: z.array(AgencyServiceCodeSchema).optional(),
  source_url: z.string().url(),
  verified_at_utc: z.string().datetime(),
  sha256_provenance: Sha256Schema,
});

export const AgencyPortCoverageSchema = z.object({
  agency_id: z.string().uuid(),
  unlocode: UnlocodeSchema,
  services: z.array(AgencyServiceCodeSchema),
  is_branch_office: z.boolean(),
  local_ops_email: z.string().email().nullable(),
  local_ops_phone_24_7: z.string().nullable(),
});

export const AgencyScorecardSchema = z.object({
  scorecard_id: z.string().uuid(),
  agency_id: z.string().uuid(),
  unlocode: UnlocodeSchema.nullable(),
  accreditation_score: z.number().min(0).max(100).nullable(),
  service_breadth_score: z.number().min(0).max(100).nullable(),
  port_network_score: z.number().min(0).max(100).nullable(),
  operational_reliability_score: z.number().min(0).max(100).nullable(),
  composite_score: z.number().min(0).max(100).nullable(),
  methodology_version: z.string().min(1),
  calculated_at_utc: z.string().datetime(),
  source_provenance: z.array(z.string()),
});

export const PortCallSofEventSchema = z.object({
  event_id: z.string().uuid(),
  sof_id: z.string().uuid(),
  event_code: SofEventCodeSchema,
  timestamp_utc: z.string().datetime(),
  duration_minutes: z.number().min(0).nullable(),
  is_deductible: z.boolean(),
  remarks_i18n_key: z.string().nullable(),
  recorded_by: z.string().nullable(),
});

export const PortCallSofSchema = z.object({
  sof_id: z.string().uuid(),
  vessel_imo: Imo7Schema,
  unlocode: UnlocodeSchema,
  agency_id: z.string().uuid().nullable(),
  voyage_number: z.string().nullable(),
  berth_or_terminal: z.string().nullable(),
  nor_tendered_utc: z.string().datetime().nullable(),
  all_fast_utc: z.string().datetime().nullable(),
  atd_utc: z.string().datetime().nullable(),
  total_turnaround_minutes: z.number().min(0).nullable(),
  deductible_delay_minutes: z.number().min(0),
  net_laytime_minutes: z.number().min(0).nullable(),
  created_at_utc: z.string().datetime(),
  sha256_seal: Sha256Schema,
  events: z.array(PortCallSofEventSchema),
});

export const MaritimeAgencyListSchema = z.union([
  z.array(MaritimeAgencySchema),
  z.object({ items: z.array(MaritimeAgencySchema) }).transform((v) => v.items),
  z.object({ agencies: z.array(MaritimeAgencySchema) }).transform((v) => v.agencies),
]);

export const PortCallSofListSchema = z.union([
  z.array(PortCallSofSchema),
  z.object({ items: z.array(PortCallSofSchema) }).transform((v) => v.items),
  z.object({ records: z.array(PortCallSofSchema) }).transform((v) => v.records),
]);

// ---------------------------------------------------------------------------
// Edge + Daemon `/api/v1/agencies` & `/api/v1/sof` shared HTTP contracts
// ---------------------------------------------------------------------------

export const AgencySourceIdSchema = z.enum([
  'OPENSTREETMAP_OVERPASS_30KM',
  'FR_SIRENE_NAF_5222Z',
  'UK_COMPANIES_HOUSE_SIC_52220',
  'GLEIF_LEI_API_V1',
]);

export const AgenciesQueryInputSchema = z.object({
  unlocode: z.string().trim().max(12).optional(),
  country: z.string().trim().max(4).optional(),
  q: z.string().trim().max(120).optional(),
  city: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).max(5000).optional(),
  lat: z.string().trim().max(32).optional(),
  lon: z.string().trim().max(32).optional(),
  geocode: z.enum(['0', '1']).optional(),
});

export const PortCoverageItemSchema = z.object({
  unlocode: z.string().length(5),
  services: z.array(z.string()),
  is_branch_office: z.boolean(),
  local_ops_email: z.string().nullable(),
  local_ops_phone_24_7: z.string().nullable(),
});

export const EdgeAgencyItemSchema = z.object({
  agency_id: z.string().uuid(),
  legal_name: z.string().min(1),
  iso_country_code: Iso2Schema,
  headquarters_unlocode: z.string().length(5).nullable(),
  imo_company_number: Imo7Schema.nullable(),
  website_url: z.string().nullable(),
  ops_email: z.string().nullable(),
  ops_phone_24_7: z.string().nullable(),
  accreditations: z.array(z.string()),
  port_coverage: z.array(PortCoverageItemSchema),
  source_url: z.string().min(1),
  verified_at_utc: z.string().min(20),
  sha256_provenance: Sha256Schema,
  lei_code: z.string().nullable(),
  national_registry_id: z.string().nullable(),
  registration_authority: z.string().nullable(),
  registry_sources: z.array(AgencySourceIdSchema),
  founded_year: z.number().int().nullable(),
  legal_status: z.string().nullable(),
  physical_address: z.string().nullable(),
  distance_km: z.number().nullable(),
  in_port_area: z.boolean(),
  activity_label: z.string().nullable(),
  lat: z.number().nullable(),
  lon: z.number().nullable(),
  geo_source: z.enum(['source_position', 'address_geocoded']).nullable(),
  geo_provider: z.string().nullable(),
  geo_precision: z.string().nullable(),
});

export const AgenciesRegistrySourceQueriedSchema = z.object({
  id: z.string().min(1),
  url: z.string().nullable(),
  records: z.number().int().nonnegative(),
  needs_key: z.boolean().optional(),
});

export const EdgeAgenciesReplySchema = z.object({
  items: z.array(EdgeAgencyItemSchema),
  next_cursor: z.string().nullable(),
  count: z.number().int().nonnegative(),
  in_port_area_count: z.number().int().nonnegative(),
  placed_count: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
  unlocode: z.string().nullable(),
  country: Iso2Schema,
  port: z
    .object({
      name: z.string().nullable(),
      lat: z.number().nullable(),
      lon: z.number().nullable(),
    })
    .nullable(),
  mode: z.literal('CANLI'),
  registry_sources_queried: z.array(AgenciesRegistrySourceQueriedSchema),
  note: z.string(),
  zero_fake_enforced: z.literal(true),
  fetched_at: z.string().min(20),
  timestamp_utc: z.string().min(20),
});

/** Daemon + edge compatible agency record for `globalAgencySofClient.ts`. */
export const AgencyRecordSchema = z.object({
  agency_id: z.string().uuid(),
  legal_name: z.string().min(1),
  iso_country_code: Iso2Schema,
  headquarters_unlocode: z.string().length(5).nullable(),
  imo_company_number: Imo7Schema.nullable(),
  website_url: z.string().nullable(),
  ops_email: z.string().nullable(),
  ops_phone_24_7: z.string().nullable(),
  accreditations: z.array(z.string()),
  port_coverage: z.array(PortCoverageItemSchema),
  source_url: z.string().min(1),
  verified_at_utc: z.string().min(20),
  sha256_provenance: Sha256Schema,
  lei_code: z.string().nullable().optional(),
  national_registry_id: z.string().nullable().optional(),
  registration_authority: z.string().nullable().optional(),
  registry_sources: z.array(z.string()).optional(),
  distance_km: z.number().nullable().optional(),
  in_port_area: z.boolean().optional(),
  activity_label: z.string().nullable().optional(),
  founded_year: z.number().int().nullable().optional(),
  legal_status: z.string().nullable().optional(),
  physical_address: z.string().nullable().optional(),
});

export const AgencyListResponseSchema = z.object({
  items: z.array(AgencyRecordSchema),
  next_cursor: z.string().nullable(),
  count: z.number().int().nonnegative(),
});

const NullableBoundedScore = z.number().min(0).max(100).nullable();

export const DaemonAgencyScorecardSchema = z.object({
  scorecard_id: z.string().uuid(),
  agency_id: z.string().uuid(),
  unlocode: z.string().length(5).nullable(),
  accreditation_score: NullableBoundedScore,
  service_breadth_score: NullableBoundedScore,
  port_network_score: NullableBoundedScore,
  operational_reliability_score: NullableBoundedScore,
  composite_score: NullableBoundedScore,
  methodology_version: z.string().min(1),
  calculated_at_utc: z.string().min(20),
  source_provenance: z.array(Sha256Schema),
});

export const SofEventSchema = z.object({
  event_id: z.string().uuid(),
  sof_id: z.string().uuid(),
  event_code: z.string().min(1),
  timestamp_utc: z.string().min(20),
  duration_minutes: z.number().int().nonnegative().nullable(),
  is_deductible: z.boolean(),
  remarks_i18n_key: z.string().nullable(),
  recorded_by: z.string().nullable(),
});

export const SofRecordSchema = z.object({
  sof_id: z.string().uuid(),
  vessel_imo: Imo7Schema,
  unlocode: z.string().length(5),
  agency_id: z.string().uuid().nullable(),
  voyage_number: z.string().nullable(),
  berth_or_terminal: z.string().nullable(),
  nor_tendered_utc: z.string().nullable(),
  all_fast_utc: z.string().nullable(),
  atd_utc: z.string().nullable(),
  total_turnaround_minutes: z.number().int().nonnegative().nullable(),
  deductible_delay_minutes: z.number().int().nonnegative(),
  net_laytime_minutes: z.number().int().nonnegative().nullable(),
  created_at_utc: z.string().min(20),
  sha256_seal: Sha256Schema,
  events: z.array(SofEventSchema),
});

export const SofListResponseSchema = z.object({
  items: z.array(SofRecordSchema),
  count: z.number().int().nonnegative(),
});

export const BatchIngestReportSchema = z.object({
  accepted_count: z.number().int().nonnegative(),
  rejected_count: z.number().int().nonnegative(),
  upserted_agency_ids: z.array(z.string().uuid()),
  dead_letter_ids: z.array(z.string().uuid()),
});

export const CarbonInvariantsReportSchema = z.object({
  ok: z.boolean(),
  integrity_check: z.string(),
  foreign_key_violations: z.number().int().nonnegative(),
  invalid_provenance_count: z.number().int().nonnegative(),
  invalid_scorecard_count: z.number().int().nonnegative(),
});

export type AgencySourceIdContract = z.infer<typeof AgencySourceIdSchema>;
export type EdgeAgencyItemContract = z.infer<typeof EdgeAgencyItemSchema>;
export type EdgeAgenciesReply = z.infer<typeof EdgeAgenciesReplySchema>;
export type AgenciesQueryInput = z.infer<typeof AgenciesQueryInputSchema>;
export type GlobalAgencyRecord = z.infer<typeof AgencyRecordSchema>;
export type GlobalAgencyListResponse = z.infer<typeof AgencyListResponseSchema>;
export type GlobalAgencyScorecard = z.infer<typeof DaemonAgencyScorecardSchema>;
export type BimcoSofRecord = z.infer<typeof SofRecordSchema>;
export type BimcoSofEvent = z.infer<typeof SofEventSchema>;
export type BatchIngestReport = z.infer<typeof BatchIngestReportSchema>;
export type CarbonInvariantsReport = z.infer<typeof CarbonInvariantsReportSchema>;
