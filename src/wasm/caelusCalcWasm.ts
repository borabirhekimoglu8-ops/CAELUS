/**
 * Prompt 26.6 (18.6) — Lazy browser/Worker/Node loader for `crates/caelus_calc_wasm`.
 *
 * Fetches `/generated/caelus-calc/caelus_calc_wasm_bg.wasm` on first use via
 * `fetchWasmBytes` (`src/platform/workerWasmAsset.ts`) and dynamic-imports the
 * `wasm-bindgen` ESM glue (`./generated/caelus_calc_wasm.js`) so the main JS entry
 * bundle gains 0 KB. Works in browser main thread, Web Workers, Tauri desktop, and Node tests.
 */
import { fetchWasmBytes, type FetchWasmDeps } from '../platform/workerWasmAsset';

export const CAELUS_CALC_WASM_URL = '/generated/caelus-calc/caelus_calc_wasm_bg.wasm';

type CaelusCalcWasmModule = typeof import('./generated/caelus_calc_wasm');

export interface RouteFeasibilityPlanLeg {
  leg_id: string;
  speed_kn: number;
  transit_h: number;
  squat_m: number;
  ukc_m: number;
  fuel_t: number;
}

export interface RouteFeasibilityWitness {
  departure_ms: number;
  arrival_ms: number;
  total_fuel_t: number;
  legs: RouteFeasibilityPlanLeg[];
  rechecked_in_rust: boolean;
}

export interface RouteEnvelopeEvaluation {
  feasible: boolean;
  violated_rules: string[];
  plan: RouteFeasibilityWitness | null;
}

export interface HydromechEtaResponse {
  distance_nm: number;
  heading_deg: number;
  stw_knots: number;
  current_assist_knots: number;
  wave_speed_loss_knots: number;
  sog_knots: number;
  eta_hours: number;
  fuel_rate_mt_per_hr: number;
  total_fuel_mt: number;
  co2_mt: number;
  calibrated_hs_m: number;
}

export interface FourGateSuitabilityResponse {
  imo: number;
  mmsi: number;
  gate1_legal_class_pi: boolean;
  gate2_physical_ukc_air: boolean;
  gate3_strait_eca_cabotage: boolean;
  gate4_net_tce_profitable: boolean;
  all_gates_passed: boolean;
  primary_failure: string;
  squat_mm: number;
  ukc_margin_mm: number;
  air_draft_margin_mm: number;
  voyage_hours_milli: number;
  fuel_burn_kg: number;
  co2_kg: number;
  ets_cost_cents: number;
  net_voyage_cashflow_cents: number;
  net_tce_per_day_cents: number;
  composite_score_bp: number;
}

export interface RuleCatalogWasmSummary {
  schema_version: string;
  updated_utc: string;
  rules: Array<{
    id: string;
    category: string;
    cert_kind: string | null;
    text_tr: string;
    text_en: string;
    legal_convention: string;
    legal_article: string;
    legal_url: string;
    parameters: Record<string, unknown>;
    tests: Array<{ name: string; expected: string; inputs: Record<string, unknown> }>;
  }>;
}

let loadedModulePromise: Promise<CaelusCalcWasmModule> | null = null;

/** Initializes the WASM module from explicit bytes (used by Node/Vitest parity tests). */
export async function initCaelusCalcWasmWithBytes(
  wasmBytes: BufferSource
): Promise<CaelusCalcWasmModule> {
  const mod = await import('./generated/caelus_calc_wasm');
  mod.initSync({ module: wasmBytes });
  loadedModulePromise = Promise.resolve(mod);
  return mod;
}

/** Lazily loads and caches `caelus_calc_wasm` in browser, Web Worker, or Tauri desktop. */
export async function loadCaelusCalcWasm(deps: FetchWasmDeps = {}): Promise<CaelusCalcWasmModule> {
  if (!loadedModulePromise) {
    loadedModulePromise = (async () => {
      const [mod, wasmBytes] = await Promise.all([
        import('./generated/caelus_calc_wasm'),
        fetchWasmBytes(CAELUS_CALC_WASM_URL, deps),
      ]);
      await mod.default({ module_or_path: wasmBytes });
      return mod;
    })().catch((err) => {
      loadedModulePromise = null;
      throw err;
    });
  }
  return loadedModulePromise;
}

export async function getCaelusCalcWasmVersion(deps?: FetchWasmDeps): Promise<string> {
  const mod = await loadCaelusCalcWasm(deps);
  return mod.caelus_calc_wasm_version();
}

export async function evaluateRouteFeasibilityWasm(
  input: Record<string, unknown>,
  deps?: FetchWasmDeps
): Promise<RouteEnvelopeEvaluation> {
  const mod = await loadCaelusCalcWasm(deps);
  return JSON.parse(mod.eval_route_feasibility_json(JSON.stringify(input))) as RouteEnvelopeEvaluation;
}

export async function evaluateHydromechEtaWasm(
  input: Record<string, unknown>,
  deps?: FetchWasmDeps
): Promise<HydromechEtaResponse> {
  const mod = await loadCaelusCalcWasm(deps);
  return JSON.parse(mod.eval_hydromech_eta_json(JSON.stringify(input))) as HydromechEtaResponse;
}

export async function evaluateVesselRouteMatchWasm(
  input: Record<string, unknown>,
  deps?: FetchWasmDeps
): Promise<FourGateSuitabilityResponse> {
  const mod = await loadCaelusCalcWasm(deps);
  return JSON.parse(
    mod.eval_vessel_route_match_json(JSON.stringify(input))
  ) as FourGateSuitabilityResponse;
}

export async function loadPortEntryRuleCatalogWasm(
  deps?: FetchWasmDeps
): Promise<RuleCatalogWasmSummary> {
  const mod = await loadCaelusCalcWasm(deps);
  return JSON.parse(mod.port_entry_rule_catalog_json()) as RuleCatalogWasmSummary;
}
