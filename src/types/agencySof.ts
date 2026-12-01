export type AgencyAccreditationCode =
  | 'FONASBA_QUALITY_STANDARD'
  | 'ISO_9001'
  | 'ISO_14001'
  | 'ISO_45001'
  | 'ISO_28000'
  | 'BIMCO_MEMBER'
  | 'INTERTANKO_ASSOCIATE'
  | 'NATIONAL_MARITIME_LICENSE';

export type AgencyServiceCode =
  | 'PORT_AGENCY'
  | 'HUSBANDRY'
  | 'PROTECTING_AGENCY'
  | 'CHARTERERS_AGENCY'
  | 'BUNKERING_COORDINATION'
  | 'CREW_CHANGE'
  | 'CUSTOMS_IMMIGRATION'
  | 'ROPAX_PASSENGER_OPS'
  | 'CARGO_DOCUMENTATION'
  | 'OFFSHORE_SUPPORT'
  | 'DRYDOCK_REPAIR_AGENCY'
  | 'CANAL_TRANSIT_AGENCY';

export type SofEventCode =
  | 'EOSP'
  | 'ARRIVED_ANCHORAGE'
  | 'NOR_TENDERED'
  | 'NOR_ACCEPTED'
  | 'PILOT_ON_BOARD'
  | 'TUGS_MADE_FAST'
  | 'FIRST_LINE_ASHORE'
  | 'ALL_FAST'
  | 'FREE_PRATIQUE_GRANTED'
  | 'CUSTOMS_IMMIGRATION_CLEARED'
  | 'OPS_COMMENCED'
  | 'OPS_SUSPENDED_WEATHER'
  | 'OPS_SUSPENDED_PORT'
  | 'OPS_SUSPENDED_VESSEL'
  | 'OPS_RESUMED'
  | 'OPS_COMPLETED'
  | 'BUNKERING_COMMENCED'
  | 'BUNKERING_COMPLETED'
  | 'DOCUMENTS_ON_BOARD'
  | 'UNBERTHED'
  | 'PILOT_AWAY'
  | 'COSP';

export interface MaritimeAgency {
  agency_id: string;
  legal_name: string;
  iso_country_code: string;
  headquarters_unlocode: string | null;
  imo_company_number: string | null;
  website_url: string | null;
  ops_email: string | null;
  ops_phone_24_7: string | null;
  accreditations: AgencyAccreditationCode[];
  services?: AgencyServiceCode[];
  source_url: string;
  verified_at_utc: string;
  sha256_provenance: string;
}

export interface AgencyPortCoverage {
  agency_id: string;
  unlocode: string;
  services: AgencyServiceCode[];
  is_branch_office: boolean;
  local_ops_email: string | null;
  local_ops_phone_24_7: string | null;
}

export interface AgencyScorecard {
  scorecard_id: string;
  agency_id: string;
  unlocode: string | null;
  accreditation_score: number | null;
  service_breadth_score: number | null;
  port_network_score: number | null;
  operational_reliability_score: number | null;
  composite_score: number | null;
  methodology_version: string;
  calculated_at_utc: string;
  source_provenance: string[];
}

export interface PortCallSofEvent {
  event_id: string;
  sof_id: string;
  event_code: SofEventCode;
  timestamp_utc: string;
  duration_minutes: number | null;
  is_deductible: boolean;
  remarks_i18n_key: string | null;
  recorded_by: string | null;
}

export interface PortCallSof {
  sof_id: string;
  vessel_imo: string;
  unlocode: string;
  agency_id: string | null;
  voyage_number: string | null;
  berth_or_terminal: string | null;
  nor_tendered_utc: string | null;
  all_fast_utc: string | null;
  atd_utc: string | null;
  total_turnaround_minutes: number | null;
  deductible_delay_minutes: number;
  net_laytime_minutes: number | null;
  created_at_utc: string;
  sha256_seal: string;
  events: PortCallSofEvent[];
}
