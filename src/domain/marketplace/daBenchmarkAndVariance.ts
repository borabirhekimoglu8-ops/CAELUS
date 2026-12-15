/**
 * CAELUS Task 10 — Port-Call RFQ Validation, Anonymised Port Cost Benchmark,
 * and Proforma-vs-Final Disbursement Account (DA) Variance Engine.
 *
 * Pure, deterministic, zero-network TypeScript shared by Edge Workers, UI, and tests.
 */
import {
  categorizeShipType,
  evaluatePortEntryRequirements,
  type PortFacts,
  type RequirementItem,
  type ShipCategory,
  type VesselFacts,
} from '../portEntry/requirementsEngine';

export const DA_LINE_CODES = [
  'port_dues',
  'pilotage',
  'towage',
  'mooring',
  'agency_fee',
  'light_dues',
  'customs_health',
  'launch_boat',
  'waste_marpol',
  'other',
] as const;

export type DaLineCode = (typeof DA_LINE_CODES)[number];

export const RFQ_SERVICE_CODES = [
  'husbandry',
  'crew_change',
  'bunkers',
  'provisions',
  'fresh_water',
  'sludge_disposal',
  'spares_customs',
] as const;

export type RfqServiceCode = (typeof RFQ_SERVICE_CODES)[number];

export const BENCHMARK_MIN_SAMPLES = 5;

export interface DaLineItem {
  line_code: DaLineCode;
  description: string;
  amount: number;
  currency: string;
}

export interface FlaggedCertificateItem {
  id: string;
  group: RequirementItem['group'];
  scope: RequirementItem['scope'];
  title_tr: string;
  title_en: string;
  basis: string;
  status: 'missing_required' | 'unknown_vessel_spec';
  missing_specs: RequirementItem['missing'];
  source_url: string;
}

export interface RfqCertificateCheckResult {
  ship_category: ShipCategory;
  required_count: number;
  missing_required: FlaggedCertificateItem[];
  unknown_specs: FlaggedCertificateItem[];
  eca_area: string | null;
}

export interface ConsentedDaSample {
  unlocode: string;
  ship_category: string;
  gross_tonnage: number | null;
  currency: string;
  total_amount: number;
  consent_benchmark: boolean;
  lines?: readonly DaLineItem[];
}

export interface PortCostBenchmark {
  status: 'ready' | 'insufficient_data';
  label: string;
  unlocode: string;
  currency: string;
  sample_count: number;
  min_samples_required: number;
  median_total: number | null;
  p25_total: number | null;
  p75_total: number | null;
  line_medians: Partial<Record<DaLineCode, number>>;
  anonymised_consented_only: true;
}

export interface DaLineVariance {
  line_code: DaLineCode;
  proforma_amount: number;
  final_amount: number;
  delta_amount: number;
  delta_pct: number | null;
  flag: 'match' | 'overrun' | 'underrun' | 'unplanned_line';
}

export interface DaVarianceReport {
  currency: string;
  proforma_total: number;
  final_total: number;
  delta_amount: number;
  delta_pct: number | null;
  lines: DaLineVariance[];
}

export function isDaLineCode(v: unknown): v is DaLineCode {
  return typeof v === 'string' && (DA_LINE_CODES as readonly string[]).includes(v);
}

export function isRfqServiceCode(v: unknown): v is RfqServiceCode {
  return typeof v === 'string' && (RFQ_SERVICE_CODES as readonly string[]).includes(v);
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function quantile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const frac = idx - lo;
  return sorted[lo] + (sorted[hi] - sorted[lo]) * frac;
}

/**
 * Validates a ship + target port through the deterministic port-entry requirements engine
 * before an RFQ is published, flagging required statutory certificates not declared held
 * and unknown rules caused by missing ship specs.
 */
export function validateRfqPortEntry(params: {
  ship: {
    imo: string;
    name: string | null;
    flag_iso2: string | null;
    gross_tonnage: number | null;
    loa_m: number | null;
    build_year: number | null;
    ship_type: string | null;
  };
  port: {
    unlocode: string;
    name?: string | null;
    lat?: number | null;
    lon?: number | null;
  };
  heldCertificateIds?: readonly string[];
  todayIsoDate?: string;
}): RfqCertificateCheckResult {
  const unlocode = params.port.unlocode.trim().toUpperCase();
  const category = categorizeShipType(params.ship.ship_type);
  const vessel: VesselFacts = {
    imo: params.ship.imo,
    name: params.ship.name,
    flagIso2: params.ship.flag_iso2 ? params.ship.flag_iso2.trim().toUpperCase() : null,
    grossTonnage: params.ship.gross_tonnage,
    lengthMeters: params.ship.loa_m,
    buildYear: params.ship.build_year,
    category,
  };
  const port: PortFacts = {
    unlocode,
    name: params.port.name ?? null,
    countryIso2: unlocode.slice(0, 2),
    lat: params.port.lat ?? null,
    lon: params.port.lon ?? null,
  };
  const today = (params.todayIsoDate ?? new Date().toISOString()).slice(0, 10);
  const evaluated = evaluatePortEntryRequirements({ vessel, port, today });
  const held = new Set((params.heldCertificateIds ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean));

  const missingRequired: FlaggedCertificateItem[] = [];
  const unknownSpecs: FlaggedCertificateItem[] = [];
  let requiredCount = 0;

  for (const item of evaluated.items) {
    const isCertOrDoc = item.group === 'certificate' || item.group === 'document' || item.group === 'insurance';
    if (!isCertOrDoc) continue;
    if (item.status === 'required') {
      requiredCount += 1;
      if (!held.has(item.id.toLowerCase())) {
        missingRequired.push({
          id: item.id,
          group: item.group,
          scope: item.scope,
          title_tr: item.title.tr,
          title_en: item.title.en,
          basis: item.basis,
          status: 'missing_required',
          missing_specs: [],
          source_url: item.sourceUrl,
        });
      }
    } else if (item.status === 'unknown') {
      unknownSpecs.push({
        id: item.id,
        group: item.group,
        scope: item.scope,
        title_tr: item.title.tr,
        title_en: item.title.en,
        basis: item.basis,
        status: 'unknown_vessel_spec',
        missing_specs: item.missing,
        source_url: item.sourceUrl,
      });
    }
  }

  return {
    ship_category: category,
    required_count: requiredCount,
    missing_required: missingRequired,
    unknown_specs: unknownSpecs,
    eca_area: evaluated.eca.inside ? evaluated.eca.area : null,
  };
}

/**
 * Computes an anonymised port cost benchmark strictly from consented historical DAs for
 * similar ships at the same port. Returns "not enough data" below 5 matching samples.
 */
export function computePortCostBenchmark(
  samples: readonly ConsentedDaSample[],
  query: {
    unlocode: string;
    currency: string;
    ship_category?: string | null;
    gross_tonnage?: number | null;
  }
): PortCostBenchmark {
  const targetPort = query.unlocode.trim().toUpperCase();
  const targetCurrency = query.currency.trim().toUpperCase();
  const targetCat = (query.ship_category ?? '').trim().toLowerCase();
  const targetGt = typeof query.gross_tonnage === 'number' && Number.isFinite(query.gross_tonnage) && query.gross_tonnage > 0
    ? query.gross_tonnage
    : null;

  const matched = samples.filter((s) => {
    if (!s.consent_benchmark) return false;
    if (s.unlocode.trim().toUpperCase() !== targetPort) return false;
    if (s.currency.trim().toUpperCase() !== targetCurrency) return false;
    if (!Number.isFinite(s.total_amount) || s.total_amount <= 0) return false;
    const sCat = (s.ship_category ?? '').trim().toLowerCase();
    if (targetCat && targetCat !== 'unknown' && sCat && sCat !== 'unknown' && sCat !== targetCat) {
      return false;
    }
    if (targetGt !== null && s.gross_tonnage !== null && Number.isFinite(s.gross_tonnage) && s.gross_tonnage > 0) {
      const ratio = s.gross_tonnage / targetGt;
      if (ratio < 0.5 || ratio > 1.5) return false;
    }
    return true;
  });

  if (matched.length < BENCHMARK_MIN_SAMPLES) {
    return {
      status: 'insufficient_data',
      label: 'not enough data',
      unlocode: targetPort,
      currency: targetCurrency,
      sample_count: matched.length,
      min_samples_required: BENCHMARK_MIN_SAMPLES,
      median_total: null,
      p25_total: null,
      p75_total: null,
      line_medians: {},
      anonymised_consented_only: true,
    };
  }

  const totals = matched.map((m) => m.total_amount).sort((a, b) => a - b);
  const lineBuckets = new Map<DaLineCode, number[]>();
  for (const sample of matched) {
    if (!sample.lines) continue;
    const perCode = new Map<DaLineCode, number>();
    for (const line of sample.lines) {
      if (!isDaLineCode(line.line_code) || !Number.isFinite(line.amount)) continue;
      perCode.set(line.line_code, (perCode.get(line.line_code) ?? 0) + line.amount);
    }
    for (const [code, amt] of perCode.entries()) {
      const arr = lineBuckets.get(code) ?? [];
      arr.push(amt);
      lineBuckets.set(code, arr);
    }
  }

  const lineMedians: Partial<Record<DaLineCode, number>> = {};
  for (const [code, vals] of lineBuckets.entries()) {
    if (vals.length >= BENCHMARK_MIN_SAMPLES) {
      vals.sort((a, b) => a - b);
      lineMedians[code] = round2(quantile(vals, 0.5));
    }
  }

  return {
    status: 'ready',
    label: `median of ${matched.length} consented DAs`,
    unlocode: targetPort,
    currency: targetCurrency,
    sample_count: matched.length,
    min_samples_required: BENCHMARK_MIN_SAMPLES,
    median_total: round2(quantile(totals, 0.5)),
    p25_total: round2(quantile(totals, 0.25)),
    p75_total: round2(quantile(totals, 0.75)),
    line_medians: lineMedians,
    anonymised_consented_only: true,
  };
}

/**
 * Compares structured Final DA lines against the accepted Proforma DA lines automatically.
 */
export function compareFinalDaToProforma(
  proformaLines: readonly DaLineItem[],
  finalLines: readonly DaLineItem[],
  currency: string
): DaVarianceReport {
  const pMap = new Map<DaLineCode, number>();
  const fMap = new Map<DaLineCode, number>();

  for (const l of proformaLines) {
    pMap.set(l.line_code, round2((pMap.get(l.line_code) ?? 0) + l.amount));
  }
  for (const l of finalLines) {
    fMap.set(l.line_code, round2((fMap.get(l.line_code) ?? 0) + l.amount));
  }

  const allCodes = Array.from(new Set([...pMap.keys(), ...fMap.keys()]));
  const lines: DaLineVariance[] = [];
  let proformaTotal = 0;
  let finalTotal = 0;

  for (const code of allCodes) {
    const pAmt = pMap.get(code) ?? 0;
    const fAmt = fMap.get(code) ?? 0;
    proformaTotal = round2(proformaTotal + pAmt);
    finalTotal = round2(finalTotal + fAmt);
    const delta = round2(fAmt - pAmt);
    const deltaPct = pAmt > 0 ? round2((delta / pAmt) * 100) : null;
    const flag: DaLineVariance['flag'] =
      pAmt === 0 && fAmt > 0
        ? 'unplanned_line'
        : Math.abs(delta) < 0.01
          ? 'match'
          : delta > 0
            ? 'overrun'
            : 'underrun';
    lines.push({
      line_code: code,
      proforma_amount: pAmt,
      final_amount: fAmt,
      delta_amount: delta,
      delta_pct: deltaPct,
      flag,
    });
  }

  const totalDelta = round2(finalTotal - proformaTotal);
  const totalDeltaPct = proformaTotal > 0 ? round2((totalDelta / proformaTotal) * 100) : null;

  return {
    currency: currency.trim().toUpperCase(),
    proforma_total: proformaTotal,
    final_total: finalTotal,
    delta_amount: totalDelta,
    delta_pct: totalDeltaPct,
    lines,
  };
}
