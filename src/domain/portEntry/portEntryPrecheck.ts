/**
 * Pure TypeScript deterministic Port-Entry Situation Engine Pre-Check.
 *
 * Safe for Cloudflare Workers, browsers, and Node/Vitest (ZERO `z3-solver` import).
 * Mirrors `crates/caelus_core/src/situation_engine.rs` rule applicability, missing-fact
 * detection (`UNKNOWN_INPUT`), and plain-language bilingual (TR/EN) reason formatting over
 * the shared `crates/caelus_core/rules/port_entry_rules.toml` catalog.
 */
import { sha256HexSync } from '../../core/provenance';
import {
  findPortEntryRule,
  getPortEntryRuleCatalog,
  paramBool,
  paramNumber,
  paramStrings,
  ruleLegalSource,
  type PortEntryRuleDefinition,
} from './ruleCatalog';

export const CUBIC_FUEL_LAW_ASSUMPTION =
  'Cubic propeller speed-power law (hourly burn ~ v^3; voyage fuel F(v) = f_service * D * (v / v_service)^2)';

export type PortEntryDecisionVerdict =
  | 'ALLOWED'
  | 'NOT_ALLOWED'
  | 'UNKNOWN_INPUT'
  | 'UNKNOWN_REJECTED';

export interface EnteredCertificateFact {
  kind: string;
  present?: boolean;
  expires_on?: string | null;
}

export interface PortEntryVesselInput {
  imo?: string | null;
  name?: string | null;
  loa_m?: number | null;
  beam_m?: number | null;
  draft_m?: number | null;
  ship_type?: string | null;
  gross_tonnage?: number | null;
  flag_iso2?: string | null;
  block_coeff?: number | null;
  approach_speed_kn?: number | null;
  fuel_sulphur_pct?: number | null;
  certificates?: EnteredCertificateFact[] | null;
}

export interface PortEntryPortInput {
  unlocode?: string | null;
  name?: string | null;
  country_iso2?: string | null;
  in_eca?: boolean | null;
  berth_max_loa_m?: number | null;
  berth_max_beam_m?: number | null;
  depth_m?: number | null;
  tide_m?: number | null;
  required_min_ukc_m?: number | null;
}

export interface PortEntryForecastInput {
  hs_m?: number | null;
  wind_kn?: number | null;
}

export interface PortEntrySituationInput {
  vessel: PortEntryVesselInput;
  port: PortEntryPortInput;
  eta_date?: string | null;
  eta_epoch_ms?: number | null;
  days_in_port?: number | null;
  forecast_at_eta: PortEntryForecastInput;
}

export interface PortEntryReason {
  rule_id: string;
  detail_en: string;
  detail_tr: string;
  rule_text_en: string;
  rule_text_tr: string;
  legal_source: string;
  legal_url: string;
}

export interface PortEntryDecisionResult {
  verdict: PortEntryDecisionVerdict;
  allowed: boolean;
  solver_ran: boolean;
  solver_version: string;
  backend?: 'rust_daemon' | 'z3_wasm_browser' | 'z3_wasm_node' | 'ts_precheck';
  unsat_core_ids: string[];
  missing_facts: string[];
  reasons: PortEntryReason[];
  summary_en: string;
  summary_tr: string;
  assumptions: string[];
  witness_model: Record<string, string>;
  elapsed_micros: number;
  smt2_proof_script: string;
  proof_sha256: string;
  input_sha256?: string;
}

export interface ArrivalCertExpiryInput {
  rule_id: string;
  expiry_ms: number;
}

export interface ArrivalOptimizationInput {
  distance_nm: number;
  departure_earliest_ms: number;
  departure_latest_ms?: number | null;
  min_speed_kn: number;
  max_speed_kn: number;
  service_speed_kn: number;
  fuel_t_per_nm_at_service_speed: number;
  berth_window_open_ms: number;
  berth_window_close_ms: number;
  tide_window_open_ms?: number | null;
  tide_window_close_ms?: number | null;
  port_depth_m: number;
  tide_m: number;
  vessel_draft_m: number;
  block_coeff: number;
  required_min_ukc_m: number;
  forecast_hs_m: number;
  forecast_wind_kn: number;
  ship_type: string;
  in_eca: boolean;
  fuel_sulphur_pct: number;
  compliant_fuel_on_board_t: number;
  days_in_port: number;
  required_certificates?: ArrivalCertExpiryInput[];
}

export interface ArrivalOptimizationResult {
  verdict: PortEntryDecisionVerdict;
  solver_version: string;
  backend?: 'rust_daemon' | 'z3_wasm_browser' | 'z3_wasm_node';
  optimal_speed_kn: number | null;
  optimal_departure_ms: number | null;
  optimal_eta_ms: number | null;
  expected_fuel_t: number | null;
  binding_constraints: string[];
  unsat_core_ids: string[];
  fuel_model_assumption: string;
  elapsed_micros: number;
  smt2_proof_script: string;
  proof_sha256: string;
}

export interface NormalizedPortEntryFacts {
  loaM: number;
  beamM: number;
  draftM: number;
  category: string;
  grossTonnage: number;
  flagIso2: string;
  berthMaxLoaM: number;
  berthMaxBeamM: number;
  portDepthM: number;
  tideM: number;
  portCountryIso2: string;
  arrivalDay: number;
  departureDay: number;
  daysInPort: number;
  hsM: number;
  windKn: number;
  blockCoeff: number;
  approachSpeedKn: number;
  requiredMinUkcM: number;
  squatM: number;
  waveHeaveM: number;
  availableMaxDraftM: number;
  maxHsM: number;
  maxWindKn: number;
  fuelSulphurPct: number | null;
  maxSulphurPct: number | null;
  inEca: boolean;
  assumptions: string[];
  applicableCerts: Array<{
    rule: PortEntryRuleDefinition;
    kind: string;
    present: boolean;
    expiryDay: number | null;
    requiresExpiry: boolean;
  }>;
}

export interface PortEntryPrecheckOutcome {
  verdict: 'ALLOWED' | 'NOT_ALLOWED' | 'UNKNOWN_INPUT';
  needsSolver: boolean;
  missingFacts: string[];
  violatedRuleIds: string[];
  reasons: PortEntryReason[];
  summaryEn: string;
  summaryTr: string;
  assumptions: string[];
  normalized: NormalizedPortEntryFacts | null;
  inputSha256: string;
}

const MS_PER_DAY = 86_400_000;
const TOL = 1e-6;

export function normalizeShipCategory(raw: string | null | undefined): string | null {
  const s = (raw ?? '').trim().toLowerCase();
  if (!s) return null;
  switch (s) {
    case 'hsc':
    case 'catamaran_hsc':
    case 'high_speed_craft':
    case 'high speed craft':
      return 'hsc';
    case 'passenger':
    case 'ferry':
    case 'ro-pax':
    case 'ropax':
    case 'cruise':
      return 'passenger';
    case 'oil_tanker':
    case 'oil tanker':
    case 'crude':
    case 'product tanker':
      return 'oil_tanker';
    case 'chemical_tanker':
    case 'chemical tanker':
      return 'chemical_tanker';
    case 'gas_carrier':
    case 'gas carrier':
    case 'lng':
    case 'lpg':
      return 'gas_carrier';
    case 'tanker':
      return 'tanker';
    case 'bulk_carrier':
    case 'bulk carrier':
    case 'bulk':
      return 'bulk_carrier';
    case 'container':
    case 'container ship':
      return 'container';
    case 'ro_ro_cargo':
    case 'ro-ro':
    case 'roro':
    case 'vehicle carrier':
      return 'ro_ro_cargo';
    case 'offshore':
    case 'supply vessel':
      return 'offshore';
    case 'general_cargo':
    case 'general cargo':
    case 'cargo':
      return 'general_cargo';
    case 'other_cargo':
    case 'cargo ship':
      return 'other_cargo';
    default:
      if (s.includes('hsc') || s.includes('high speed') || s.includes('catamaran')) return 'hsc';
      if (s.includes('passenger') || s.includes('cruise') || s.includes('ferry')) return 'passenger';
      if (s.includes('lng') || s.includes('lpg') || s.includes('gas')) return 'gas_carrier';
      if (s.includes('chemical')) return 'chemical_tanker';
      if (s.includes('oil') || s.includes('crude')) return 'oil_tanker';
      if (s.includes('tanker')) return 'tanker';
      if (s.includes('bulk')) return 'bulk_carrier';
      if (s.includes('container')) return 'container';
      if (s.includes('ro-ro') || s.includes('roro') || s.includes('vehicle')) return 'ro_ro_cargo';
      if (s.includes('offshore')) return 'offshore';
      if (s.includes('cargo')) return 'general_cargo';
      return null;
  }
}

export function parseIsoDateToEpochDays(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const s = raw.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1800 || y > 2200 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== mo - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return Math.floor(dt.getTime() / MS_PER_DAY);
}

export function maxHsForCategory(category: string): number {
  const r = findPortEntryRule('WEATHER_WAVE_LIMIT');
  if (category === 'hsc') return paramNumber(r, 'hsc_max_hs_m', 2.5);
  if (category === 'passenger') return paramNumber(r, 'passenger_max_hs_m', 3.5);
  if (['oil_tanker', 'chemical_tanker', 'gas_carrier', 'tanker'].includes(category)) {
    return paramNumber(r, 'tanker_max_hs_m', 4.0);
  }
  return paramNumber(r, 'cargo_max_hs_m', 4.5);
}

export function maxWindForCategory(category: string): number {
  const r = findPortEntryRule('WEATHER_WIND_LIMIT');
  if (category === 'hsc') return paramNumber(r, 'hsc_max_wind_kn', 28.0);
  if (category === 'passenger') return paramNumber(r, 'passenger_max_wind_kn', 30.0);
  if (['oil_tanker', 'chemical_tanker', 'gas_carrier', 'tanker'].includes(category)) {
    return paramNumber(r, 'tanker_max_wind_kn', 30.0);
  }
  if (category === 'ro_ro_cargo') return paramNumber(r, 'ro_ro_max_wind_kn', 30.0);
  if (category === 'container') return paramNumber(r, 'container_max_wind_kn', 32.0);
  return paramNumber(r, 'cargo_max_wind_kn', 35.0);
}

export function requiredUkcForCategory(category: string): number {
  const r = findPortEntryRule('M40_UKC');
  return category === 'hsc'
    ? paramNumber(r, 'hsc_required_ukc_m', 1.2)
    : paramNumber(r, 'default_required_ukc_m', 1.0);
}

function isTanker(cat: string): boolean {
  return ['oil_tanker', 'chemical_tanker', 'gas_carrier', 'tanker'].includes(cat);
}

function isPassenger(cat: string): boolean {
  return cat === 'passenger' || cat === 'hsc';
}

export function certificateRuleApplies(
  rule: PortEntryRuleDefinition,
  loaM: number,
  gt: number,
  category: string,
  portCountryIso2: string
): boolean {
  if (rule.category !== 'certificate') return false;
  const countries = paramStrings(rule, 'applies_countries');
  if (countries.length > 0 && !countries.some((c) => c.toUpperCase() === portCountryIso2.toUpperCase())) {
    return false;
  }
  const cats = paramStrings(rule, 'applies_categories');
  if (cats.length > 0 && !cats.includes(category)) return false;

  if (typeof rule.parameters.min_loa_m === 'number' && loaM < rule.parameters.min_loa_m) {
    return false;
  }
  if (paramBool(rule, 'passenger_exempt_gt') && isPassenger(category)) return true;
  if (paramBool(rule, 'tanker_exempt_gt') && isTanker(category)) return true;
  if (
    typeof rule.parameters.oil_tanker_min_gt === 'number' &&
    category === 'oil_tanker' &&
    gt >= rule.parameters.oil_tanker_min_gt
  ) {
    return true;
  }
  if (typeof rule.parameters.min_gt === 'number' && gt < rule.parameters.min_gt) return false;
  if (typeof rule.parameters.min_gt_exclusive === 'number' && gt <= rule.parameters.min_gt_exclusive) {
    return false;
  }
  return true;
}

function certShortName(kind: string): string {
  switch (kind) {
    case 'iopp': return 'IOPP';
    case 'iapp': return 'IAPP';
    case 'smc': return 'SMC';
    case 'issc': return 'ISSC';
    case 'bwm': return 'BWM';
    case 'mlc': return 'MLC';
    case 'pssc': return 'PSSC';
    case 'csscc': return 'CSSCC';
    case 'csse': return 'CSSE';
    case 'cssr': return 'CSSR';
    case 'load-line': return 'Load Line';
    case 'bunkers': return 'Bunker CLC';
    case 'wreck': return 'Nairobi WRC';
    case 'clc': return 'CLC 1992';
    case 'ibc-cof': return 'IBC CoF';
    case 'igc-cof': return 'IGC CoF';
    case 'us-cofr': return 'USCG COFR';
    case 'eu-ihm': return 'EU IHM';
    default: return kind.toUpperCase();
  }
}

function posFinite(v: number | null | undefined): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

function nonNegFinite(v: number | null | undefined): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
}

function resolveCountry(port: PortEntryPortInput): string | null {
  const c = (port.country_iso2 ?? '').trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(c)) return c;
  const u = (port.unlocode ?? '').trim().toUpperCase();
  if (/^[A-Z]{2}[A-Z0-9]{3}$/.test(u)) return u.slice(0, 2);
  return null;
}

export function computePortEntryInputHash(input: PortEntrySituationInput): string {
  const canonical = JSON.stringify({
    vessel: {
      imo: input.vessel.imo ?? null,
      loa_m: input.vessel.loa_m ?? null,
      beam_m: input.vessel.beam_m ?? null,
      draft_m: input.vessel.draft_m ?? null,
      ship_type: normalizeShipCategory(input.vessel.ship_type) ?? null,
      gross_tonnage: input.vessel.gross_tonnage ?? null,
      flag_iso2: (input.vessel.flag_iso2 ?? '').trim().toUpperCase() || null,
      block_coeff: input.vessel.block_coeff ?? null,
      approach_speed_kn: input.vessel.approach_speed_kn ?? null,
      fuel_sulphur_pct: input.vessel.fuel_sulphur_pct ?? null,
      certificates: Array.isArray(input.vessel.certificates)
        ? [...input.vessel.certificates]
            .map((c) => ({
              kind: c.kind.toLowerCase(),
              present: c.present !== false,
              expires_on: c.expires_on ?? null,
            }))
            .sort((a, b) => a.kind.localeCompare(b.kind))
        : null,
    },
    port: {
      unlocode: (input.port.unlocode ?? '').trim().toUpperCase() || null,
      country_iso2: resolveCountry(input.port),
      in_eca: input.port.in_eca ?? null,
      berth_max_loa_m: input.port.berth_max_loa_m ?? null,
      berth_max_beam_m: input.port.berth_max_beam_m ?? null,
      depth_m: input.port.depth_m ?? null,
      tide_m: input.port.tide_m ?? null,
      required_min_ukc_m: input.port.required_min_ukc_m ?? null,
    },
    eta_date: input.eta_date ?? null,
    eta_epoch_ms: input.eta_epoch_ms ?? null,
    days_in_port: input.days_in_port ?? 0,
    forecast_at_eta: {
      hs_m: input.forecast_at_eta.hs_m ?? null,
      wind_kn: input.forecast_at_eta.wind_kn ?? null,
    },
  });
  return sha256HexSync(canonical);
}

export function formatPortEntryReasons(
  ruleIds: string[],
  facts: NormalizedPortEntryFacts
): PortEntryReason[] {
  const sorted = [...new Set(ruleIds)].sort();
  return sorted.map((ruleId) => {
    const def = findPortEntryRule(ruleId);
    let detailEn = `rule ${ruleId} violated`;
    let detailTr = `${ruleId} kuralı ihlal edildi`;

    if (ruleId === 'M19_BERTH_LOA') {
      detailEn = `LOA ${facts.loaM.toFixed(1)} m exceeds berth max ${facts.berthMaxLoaM.toFixed(1)} m (${ruleId})`;
      detailTr = `gemi boyu ${facts.loaM.toFixed(1)} m rıhtım azami boyunu (${facts.berthMaxLoaM.toFixed(1)} m) aşıyor (${ruleId})`;
    } else if (ruleId === 'M19_BERTH_BEAM') {
      detailEn = `beam ${facts.beamM.toFixed(1)} m exceeds berth max ${facts.berthMaxBeamM.toFixed(1)} m (${ruleId})`;
      detailTr = `gemi genişliği ${facts.beamM.toFixed(1)} m rıhtım azami genişliğini (${facts.berthMaxBeamM.toFixed(1)} m) aşıyor (${ruleId})`;
    } else if (ruleId === 'M40_UKC') {
      detailEn = `draft ${facts.draftM.toFixed(1)} m vs available ${facts.availableMaxDraftM.toFixed(1)} m (${ruleId})`;
      detailTr = `su çekimi ${facts.draftM.toFixed(1)} m / kullanılabilir sınır ${facts.availableMaxDraftM.toFixed(1)} m (${ruleId})`;
    } else if (ruleId === 'WEATHER_WAVE_LIMIT') {
      detailEn = `forecast wave Hs ${facts.hsM.toFixed(1)} m exceeds limit ${facts.maxHsM.toFixed(1)} m for ${facts.category} (${ruleId})`;
      detailTr = `varış dalga yüksekliği ${facts.hsM.toFixed(1)} m, ${facts.category} sınırı ${facts.maxHsM.toFixed(1)} m üzerinde (${ruleId})`;
    } else if (ruleId === 'WEATHER_WIND_LIMIT') {
      detailEn = `forecast wind ${facts.windKn.toFixed(1)} kn exceeds limit ${facts.maxWindKn.toFixed(1)} kn for ${facts.category} (${ruleId})`;
      detailTr = `varış rüzgarı ${facts.windKn.toFixed(1)} kn, ${facts.category} sınırı ${facts.maxWindKn.toFixed(1)} kn üzerinde (${ruleId})`;
    } else if (ruleId === 'ECA_FUEL_SULPHUR' && facts.fuelSulphurPct != null && facts.maxSulphurPct != null) {
      const area = facts.inEca ? 'ECA' : 'MARPOL global';
      detailEn = `fuel sulphur ${facts.fuelSulphurPct.toFixed(2)}% exceeds ${area} limit ${facts.maxSulphurPct.toFixed(2)}% (${ruleId})`;
      detailTr = `yakıt kükürt oranı %${facts.fuelSulphurPct.toFixed(2)}, ${area} sınırı %${facts.maxSulphurPct.toFixed(2)} üzerinde (${ruleId})`;
    } else {
      const cert = facts.applicableCerts.find((c) => c.rule.id === ruleId);
      if (cert) {
        const label = certShortName(cert.kind);
        if (!cert.present) {
          detailEn = `${label} certificate is missing (${ruleId})`;
          detailTr = `${label} sertifikası eksik (${ruleId})`;
        } else if (cert.expiryDay != null) {
          if (cert.expiryDay < facts.arrivalDay) {
            const daysBefore = facts.arrivalDay - cert.expiryDay;
            detailEn = `${label} expires ${daysBefore} days before arrival (${ruleId})`;
            detailTr = `${label} varıştan ${daysBefore} gün önce doluyor (${ruleId})`;
          } else {
            const daysShort = facts.departureDay - cert.expiryDay;
            detailEn = `${label} expires ${daysShort} days before port departure (${ruleId})`;
            detailTr = `${label} liman kalkışından ${daysShort} gün önce doluyor (${ruleId})`;
          }
        }
      }
    }

    return {
      rule_id: ruleId,
      detail_en: detailEn,
      detail_tr: detailTr,
      rule_text_en: def?.textEn ?? '',
      rule_text_tr: def?.textTr ?? '',
      legal_source: def ? ruleLegalSource(def) : '',
      legal_url: def?.legalUrl ?? '',
    };
  });
}

/**
 * Deterministic TS pre-check (never guesses missing facts; never runs Z3).
 * Used both by Cloudflare Worker `/api/v1/port-entry/decide` (which returns `needs_solver: true`)
 * and as the reference comparator in the property test against real Z3.
 */
export function evaluatePortEntryPrecheck(input: PortEntrySituationInput): PortEntryPrecheckOutcome {
  const inputSha256 = computePortEntryInputHash(input);
  const missing = new Set<string>();

  const loaM = posFinite(input.vessel.loa_m);
  if (loaM == null) missing.add('vessel.loa_m');
  const beamM = posFinite(input.vessel.beam_m);
  if (beamM == null) missing.add('vessel.beam_m');
  const draftM = posFinite(input.vessel.draft_m);
  if (draftM == null) missing.add('vessel.draft_m');
  const category = normalizeShipCategory(input.vessel.ship_type);
  if (!category) missing.add('vessel.ship_type');
  const gt = posFinite(input.vessel.gross_tonnage);
  if (gt == null) missing.add('vessel.gross_tonnage');
  const flagRaw = (input.vessel.flag_iso2 ?? '').trim().toUpperCase();
  const flagIso2 = /^[A-Z]{2}$/.test(flagRaw) ? flagRaw : null;
  if (!flagIso2) missing.add('vessel.flag_iso2');
  const certs = Array.isArray(input.vessel.certificates) ? input.vessel.certificates : null;
  if (!certs) missing.add('vessel.certificates');

  const berthMaxLoaM = posFinite(input.port.berth_max_loa_m);
  if (berthMaxLoaM == null) missing.add('port.berth_max_loa_m');
  const berthMaxBeamM = posFinite(input.port.berth_max_beam_m);
  if (berthMaxBeamM == null) missing.add('port.berth_max_beam_m');
  const portDepthM = posFinite(input.port.depth_m);
  if (portDepthM == null) missing.add('port.depth_m');
  const portCountryIso2 = resolveCountry(input.port);
  if (!portCountryIso2) missing.add('port.country_iso2');

  const arrivalDay =
    parseIsoDateToEpochDays(input.eta_date) ??
    (typeof input.eta_epoch_ms === 'number' && Number.isFinite(input.eta_epoch_ms)
      ? Math.floor(input.eta_epoch_ms / MS_PER_DAY)
      : null);
  if (arrivalDay == null) missing.add('eta_date');

  const hsM = nonNegFinite(input.forecast_at_eta.hs_m);
  if (hsM == null) missing.add('forecast_at_eta.hs_m');
  const windKn = nonNegFinite(input.forecast_at_eta.wind_kn);
  if (windKn == null) missing.add('forecast_at_eta.wind_kn');

  const catalog = getPortEntryRuleCatalog();
  const applicableCerts: NormalizedPortEntryFacts['applicableCerts'] = [];

  if (loaM != null && gt != null && category && portCountryIso2 && certs) {
    for (const rule of catalog.rules) {
      if (rule.category !== 'certificate' || !rule.certKind) continue;
      if (!certificateRuleApplies(rule, loaM, gt, category, portCountryIso2)) continue;
      const matching = certs.filter(
        (c) => c.kind.toLowerCase() === rule.certKind!.toLowerCase() && c.present !== false
      );
      let bestExpiry: number | null = null;
      let hasMissingExpiry = false;
      const requiresExpiry = paramBool(rule, 'requires_expiry');
      if (matching.length > 0) {
        for (const m of matching) {
          const parsed = parseIsoDateToEpochDays(m.expires_on);
          if (parsed == null) {
            if (requiresExpiry) hasMissingExpiry = true;
          } else if (bestExpiry == null || parsed > bestExpiry) {
            bestExpiry = parsed;
          }
        }
        if (requiresExpiry && bestExpiry == null && hasMissingExpiry) {
          missing.add(`certificate.${rule.certKind}.expires_on`);
        }
      }
      applicableCerts.push({
        rule,
        kind: rule.certKind,
        present: matching.length > 0,
        expiryDay: bestExpiry,
        requiresExpiry,
      });
    }
  }

  if (missing.size > 0) {
    const missingFacts = Array.from(missing).sort();
    return {
      verdict: 'UNKNOWN_INPUT',
      needsSolver: false,
      missingFacts,
      violatedRuleIds: [],
      reasons: [],
      summaryEn: `Unknown input — missing facts: ${missingFacts.join(', ')}`,
      summaryTr: `Eksik veri — karar verilemedi: ${missingFacts.join(', ')}`,
      assumptions: [],
      normalized: null,
      inputSha256,
    };
  }

  const assumptions: string[] = [];
  const tideM =
    typeof input.port.tide_m === 'number' && Number.isFinite(input.port.tide_m)
      ? input.port.tide_m
      : (assumptions.push('port.tide_m unknown: chart datum 0.0 m used'), 0.0);

  const ukcRule = findPortEntryRule('M40_UKC');
  const squatDivisor = paramNumber(ukcRule, 'squat_divisor', 100.0);
  const heaveFactor = paramNumber(ukcRule, 'wave_heave_factor', 0.5);
  const blockCoeff =
    posFinite(input.vessel.block_coeff) ??
    (() => {
      const def = paramNumber(ukcRule, 'default_block_coeff', 0.75);
      assumptions.push(`vessel.block_coeff default ${def.toFixed(2)} applied for squat`);
      return def;
    })();
  const approachSpeedKn =
    nonNegFinite(input.vessel.approach_speed_kn) ??
    (() => {
      const def = paramNumber(ukcRule, 'default_approach_speed_kn', 6.0);
      assumptions.push(`vessel.approach_speed_kn default ${def.toFixed(1)} kn applied for squat`);
      return def;
    })();
  const requiredMinUkcM =
    nonNegFinite(input.port.required_min_ukc_m) ?? requiredUkcForCategory(category!);

  const squatM = (blockCoeff * approachSpeedKn * approachSpeedKn) / squatDivisor;
  const waveHeaveM = heaveFactor * hsM!;
  const availableMaxDraftM = portDepthM! + tideM - squatM - waveHeaveM - requiredMinUkcM;
  const maxHsM = maxHsForCategory(category!);
  const maxWindKn = maxWindForCategory(category!);
  const daysInPort = Math.max(0, Math.floor(input.days_in_port ?? 0));
  const departureDay = arrivalDay! + daysInPort;

  const fuelSulphurPct = nonNegFinite(input.vessel.fuel_sulphur_pct);
  const inEca = Boolean(input.port.in_eca);
  const ecaRule = findPortEntryRule('ECA_FUEL_SULPHUR');
  const maxSulphurPct =
    fuelSulphurPct != null
      ? inEca
        ? paramNumber(ecaRule, 'eca_max_sulphur_pct', 0.10)
        : paramNumber(ecaRule, 'global_max_sulphur_pct', 0.50)
      : null;

  const normalized: NormalizedPortEntryFacts = {
    loaM: loaM!,
    beamM: beamM!,
    draftM: draftM!,
    category: category!,
    grossTonnage: gt!,
    flagIso2: flagIso2!,
    berthMaxLoaM: berthMaxLoaM!,
    berthMaxBeamM: berthMaxBeamM!,
    portDepthM: portDepthM!,
    tideM,
    portCountryIso2: portCountryIso2!,
    arrivalDay: arrivalDay!,
    departureDay,
    daysInPort,
    hsM: hsM!,
    windKn: windKn!,
    blockCoeff,
    approachSpeedKn,
    requiredMinUkcM,
    squatM,
    waveHeaveM,
    availableMaxDraftM,
    maxHsM,
    maxWindKn,
    fuelSulphurPct,
    maxSulphurPct,
    inEca,
    assumptions,
    applicableCerts,
  };

  const violated: string[] = [];
  if (normalized.loaM > normalized.berthMaxLoaM + TOL) violated.push('M19_BERTH_LOA');
  if (normalized.beamM > normalized.berthMaxBeamM + TOL) violated.push('M19_BERTH_BEAM');
  if (
    normalized.portDepthM + normalized.tideM - (normalized.draftM + normalized.squatM + normalized.waveHeaveM) <
    normalized.requiredMinUkcM - TOL
  ) {
    violated.push('M40_UKC');
  }
  if (normalized.hsM > normalized.maxHsM + TOL) violated.push('WEATHER_WAVE_LIMIT');
  if (normalized.windKn > normalized.maxWindKn + TOL) violated.push('WEATHER_WIND_LIMIT');
  if (
    normalized.fuelSulphurPct != null &&
    normalized.maxSulphurPct != null &&
    normalized.fuelSulphurPct > normalized.maxSulphurPct + TOL
  ) {
    violated.push('ECA_FUEL_SULPHUR');
  }
  for (const cert of normalized.applicableCerts) {
    if (!cert.present || (cert.requiresExpiry && (cert.expiryDay == null || cert.expiryDay < normalized.departureDay))) {
      violated.push(cert.rule.id);
    }
  }
  violated.sort();

  const reasons = formatPortEntryReasons(violated, normalized);
  const verdict = violated.length === 0 ? 'ALLOWED' : 'NOT_ALLOWED';
  const summaryEn =
    verdict === 'ALLOWED'
      ? `Pre-check passed (${5 + (normalized.fuelSulphurPct != null ? 1 : 0) + normalized.applicableCerts.length} rules; Z3 solver proof required)`
      : `Not allowed: ${reasons.map((r) => r.detail_en).join(' and ')}`;
  const summaryTr =
    verdict === 'ALLOWED'
      ? `Ön kontrol geçti (${5 + (normalized.fuelSulphurPct != null ? 1 : 0) + normalized.applicableCerts.length} kural; Z3 ispatı gerekli)`
      : `Girişe uygun değil: ${reasons.map((r) => r.detail_tr).join(' ve ')}`;

  return {
    verdict,
    needsSolver: true,
    missingFacts: [],
    violatedRuleIds: violated,
    reasons,
    summaryEn,
    summaryTr,
    assumptions,
    normalized,
    inputSha256,
  };
}
