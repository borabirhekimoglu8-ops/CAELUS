import { z } from 'zod';

export const Sha256Schema = z.string().regex(/^[a-f0-9]{64}$/);
export const UnlocodeSchema = z.string().regex(/^[A-Z]{2}[A-Z2-9]{3}$/);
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
