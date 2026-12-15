/**
 * Lazy-loaded Z3 Port-Entry & Arrival Optimisation Solver (Browser WebAssembly + Local Daemon).
 *
 * NEVER imported from Cloudflare Workers or the initial app entry bundle — always loaded via
 * dynamic `import()` on demand when the user opens Port Entry or CAELUS Core receives
 * `needs_solver: true`.
 *
 * Execution order:
 *  1. Missing-fact gate (`UNKNOWN_INPUT`, never guesses).
 *  2. Native Rust `caelus_daemon` (`127.0.0.1:8787/api/v1/situation/...`) when available.
 *  3. Real Z3 5.5.0 WebAssembly (`z3-solver`, served via `/api/v1/ai-models/z3-solver-wasm`
 *     and cached in browser Cache Storage).
 *  4. Fail-closed (`UNKNOWN_REJECTED`) on any timeout, unknown verdict, or solver error.
 */
import { sha256HexSync } from '../../core/provenance';
import { runZ3ContextSession, toSmtReal } from '../../core/z3RouteSolver';
import {
  CUBIC_FUEL_LAW_ASSUMPTION,
  computePortEntryInputHash,
  evaluatePortEntryPrecheck,
  formatPortEntryReasons,
  maxHsForCategory,
  maxWindForCategory,
  normalizeShipCategory,
  type ArrivalOptimizationInput,
  type ArrivalOptimizationResult,
  type NormalizedPortEntryFacts,
  type PortEntryDecisionResult,
  type PortEntrySituationInput,
} from './portEntryPrecheck';
import { findPortEntryRule, paramNumber } from './ruleCatalog';

const DEFAULT_DAEMON_ORIGIN = 'http://127.0.0.1:8787';
const TOL_SMT = '(/ 1 1000000)';
const MS_PER_HOUR = 3_600_000;

function smtInt(n: number): string {
  const i = Math.trunc(n);
  return i < 0 ? `(- ${Math.abs(i)})` : String(i);
}

function smtIdent(raw: string): string {
  return raw.replace(/[^A-Za-z0-9_]/g, '_');
}

function isBrowserWithoutVitest(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof process !== 'undefined' && (process as { env?: Record<string, string> }).env?.VITEST) {
    return false;
  }
  return true;
}

function parseUnsatCoreTokens(raw: string): string[] {
  const m = raw.match(/\(([^()]*)\)/);
  if (!m) return [];
  return m[1]
    .trim()
    .split(/\s+/)
    .filter((tok) => tok.length > 0);
}

function parseZ3RealExpr(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) {
    const v = Number(s);
    return Number.isFinite(v) ? v : null;
  }
  if (s.startsWith('(- ') && s.endsWith(')')) {
    const inner = parseZ3RealExpr(s.slice(3, -1));
    return inner == null ? null : -inner;
  }
  if (s.startsWith('(/ ') && s.endsWith(')')) {
    const inner = s.slice(3, -1).trim();
    const parts = splitTopLevelSexpr(inner);
    if (parts.length === 2) {
      const a = parseZ3RealExpr(parts[0]);
      const b = parseZ3RealExpr(parts[1]);
      if (a != null && b != null && b !== 0) return a / b;
    }
    return null;
  }
  const slash = s.indexOf('/');
  if (slash > 0) {
    const a = Number(s.slice(0, slash).trim());
    const b = Number(s.slice(slash + 1).trim());
    if (Number.isFinite(a) && Number.isFinite(b) && b !== 0) return a / b;
  }
  return null;
}

function splitTopLevelSexpr(input: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === '(') {
      depth += 1;
      cur += ch;
    } else if (ch === ')') {
      depth -= 1;
      cur += ch;
    } else if (/\s/.test(ch) && depth === 0) {
      if (cur.length > 0) {
        out.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0) out.push(cur);
  return out;
}

function parseGetValuePairs(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  const trimmed = raw.trim();
  if (!trimmed.startsWith('(') || !trimmed.endsWith(')')) return out;
  const inner = trimmed.slice(1, -1).trim();
  const pairs = splitTopLevelSexpr(inner);
  for (const pair of pairs) {
    if (!pair.startsWith('(') || !pair.endsWith(')')) continue;
    const elems = splitTopLevelSexpr(pair.slice(1, -1).trim());
    if (elems.length >= 2) {
      out[elems[0]] = elems.slice(1).join(' ');
    }
  }
  return out;
}

export interface BuiltPortEntrySmt {
  prelude: string;
  fullScript: string;
  trackers: Array<{ tracker: string; ruleId: string }>;
  varNames: string[];
}

export function buildPortEntrySmt2(facts: NormalizedPortEntryFacts): BuiltPortEntrySmt | null {
  const lines: string[] = [
    '; CAELUS Port-Entry Situation Engine — Real Z3 Proof Script',
    '(set-option :produce-unsat-cores true)',
    '(set-option :rlimit 10000000)',
  ];
  const varNames: string[] = [];

  const realDecls: Array<[string, number]> = [
    ['vessel_loa_m', facts.loaM],
    ['berth_max_loa_m', facts.berthMaxLoaM],
    ['vessel_beam_m', facts.beamM],
    ['berth_max_beam_m', facts.berthMaxBeamM],
    ['vessel_draft_m', facts.draftM],
    ['port_depth_m', facts.portDepthM],
    ['port_tide_m', facts.tideM],
    ['squat_m', facts.squatM],
    ['wave_heave_m', facts.waveHeaveM],
    ['required_min_ukc_m', facts.requiredMinUkcM],
    ['forecast_hs_m', facts.hsM],
    ['max_hs_m', facts.maxHsM],
    ['forecast_wind_kn', facts.windKn],
    ['max_wind_kn', facts.maxWindKn],
  ];

  for (const [name, val] of realDecls) {
    const lit = toSmtReal(val);
    if (!lit) return null;
    lines.push(`(declare-const ${name} Real)`);
    lines.push(`(assert (= ${name} ${lit}))`);
    varNames.push(name);
  }

  lines.push(`(declare-const arrival_day Int)`);
  lines.push(`(assert (= arrival_day ${smtInt(facts.arrivalDay)}))`);
  lines.push(`(declare-const departure_day Int)`);
  lines.push(`(assert (= departure_day ${smtInt(facts.departureDay)}))`);
  varNames.push('arrival_day', 'departure_day');

  const ruleSpecs: Array<{ ruleId: string; expr: string }> = [
    { ruleId: 'M19_BERTH_LOA', expr: `(<= vessel_loa_m (+ berth_max_loa_m ${TOL_SMT}))` },
    { ruleId: 'M19_BERTH_BEAM', expr: `(<= vessel_beam_m (+ berth_max_beam_m ${TOL_SMT}))` },
    {
      ruleId: 'M40_UKC',
      expr: `(>= (- (+ port_depth_m port_tide_m) (+ vessel_draft_m (+ squat_m wave_heave_m))) (- required_min_ukc_m ${TOL_SMT}))`,
    },
    { ruleId: 'WEATHER_WAVE_LIMIT', expr: `(<= forecast_hs_m (+ max_hs_m ${TOL_SMT}))` },
    { ruleId: 'WEATHER_WIND_LIMIT', expr: `(<= forecast_wind_kn (+ max_wind_kn ${TOL_SMT}))` },
  ];

  if (facts.fuelSulphurPct != null && facts.maxSulphurPct != null) {
    const sLit = toSmtReal(facts.fuelSulphurPct);
    const mLit = toSmtReal(facts.maxSulphurPct);
    if (!sLit || !mLit) return null;
    lines.push(`(declare-const fuel_sulphur_pct Real)`);
    lines.push(`(assert (= fuel_sulphur_pct ${sLit}))`);
    lines.push(`(declare-const max_sulphur_pct Real)`);
    lines.push(`(assert (= max_sulphur_pct ${mLit}))`);
    varNames.push('fuel_sulphur_pct', 'max_sulphur_pct');
    ruleSpecs.push({
      ruleId: 'ECA_FUEL_SULPHUR',
      expr: `(<= fuel_sulphur_pct (+ max_sulphur_pct ${TOL_SMT}))`,
    });
  }

  for (const cert of facts.applicableCerts) {
    const sym = smtIdent(cert.kind);
    const pVar = `cert_${sym}_present`;
    const eVar = `cert_${sym}_expiry_day`;
    const eVal = cert.expiryDay ?? facts.arrivalDay - 1;
    lines.push(`(declare-const ${pVar} Bool)`);
    lines.push(`(assert (= ${pVar} ${cert.present ? 'true' : 'false'}))`);
    lines.push(`(declare-const ${eVar} Int)`);
    lines.push(`(assert (= ${eVar} ${smtInt(eVal)}))`);
    varNames.push(pVar, eVar);
    ruleSpecs.push({
      ruleId: cert.rule.id,
      expr: cert.requiresExpiry ? `(and ${pVar} (>= ${eVar} departure_day))` : pVar,
    });
  }

  const trackers: BuiltPortEntrySmt['trackers'] = [];
  for (const spec of ruleSpecs) {
    const trk = `trk_${smtIdent(spec.ruleId)}`;
    lines.push(`(declare-const ${trk} Bool)`);
    lines.push(`(assert (=> ${trk} ${spec.expr}))`);
    trackers.push({ tracker: trk, ruleId: spec.ruleId });
  }

  const prelude = `${lines.join('\n')}\n`;
  const fullScript = `${prelude}(check-sat-assuming (${trackers.map((t) => t.tracker).join(' ')}))\n(get-unsat-core)\n`;
  return { prelude, fullScript, trackers, varNames };
}

async function tryDaemonPost<T>(
  path: string,
  payload: unknown,
  daemonOrigin: string
): Promise<T | null> {
  if (typeof fetch !== 'function') return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 1400);
  try {
    const resp = await fetch(`${daemonOrigin}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) return null;
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('json')) return null;
    return (await resp.json()) as T;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

export interface PortEntrySolverOptions {
  preferDaemon?: boolean;
  daemonOrigin?: string;
  timeoutMs?: number;
}

/**
 * Solves a port-entry situation via native Rust `caelus_daemon` (if running) or real Z3 5.5.0
 * WebAssembly (`z3-solver` loaded lazily via `/api/v1/ai-models/z3-solver-wasm` + Cache Storage).
 */
export async function solvePortEntryWithZ3(
  input: PortEntrySituationInput,
  options?: PortEntrySolverOptions
): Promise<PortEntryDecisionResult> {
  const t0 = performance.now();
  const inputSha256 = computePortEntryInputHash(input);
  const precheck = evaluatePortEntryPrecheck(input);

  if (precheck.verdict === 'UNKNOWN_INPUT' || !precheck.normalized) {
    return {
      verdict: 'UNKNOWN_INPUT',
      allowed: false,
      solver_ran: false,
      solver_version: 'not_invoked',
      backend: 'ts_precheck',
      unsat_core_ids: [],
      missing_facts: precheck.missingFacts,
      reasons: [],
      summary_en: precheck.summaryEn,
      summary_tr: precheck.summaryTr,
      assumptions: [],
      witness_model: {},
      elapsed_micros: Math.round((performance.now() - t0) * 1000),
      smt2_proof_script: '',
      proof_sha256: '',
      input_sha256: inputSha256,
    };
  }

  const preferDaemon = options?.preferDaemon ?? isBrowserWithoutVitest();
  if (preferDaemon) {
    const daemonRes = await tryDaemonPost<PortEntryDecisionResult>(
      '/api/v1/situation/port-entry',
      input,
      options?.daemonOrigin ?? DEFAULT_DAEMON_ORIGIN
    );
    if (daemonRes && typeof daemonRes.verdict === 'string') {
      return { ...daemonRes, backend: 'rust_daemon', input_sha256: inputSha256 };
    }
  }

  const facts = precheck.normalized;
  const built = buildPortEntrySmt2(facts);
  if (!built) {
    const smt2 = '; non_finite_input\n; verdict=UNKNOWN_REJECTED\n';
    return {
      verdict: 'UNKNOWN_REJECTED',
      allowed: false,
      solver_ran: true,
      solver_version: 'unavailable',
      unsat_core_ids: ['NON_FINITE_INPUT'],
      missing_facts: [],
      reasons: [],
      summary_en: 'Rejected (fail-closed): NON_FINITE_INPUT',
      summary_tr: 'Reddedildi (güvenli kapanış): NON_FINITE_INPUT',
      assumptions: facts.assumptions,
      witness_model: {},
      elapsed_micros: Math.round((performance.now() - t0) * 1000),
      smt2_proof_script: smt2,
      proof_sha256: sha256HexSync(smt2),
      input_sha256: inputSha256,
    };
  }

  try {
    return await runZ3ContextSession(async ({ evalSmt, version, backend }) => {
      const loadOut = await evalSmt(built.prelude);
      if (/\(error\b/i.test(loadOut)) {
        const smt2 = `${built.fullScript}; error=${loadOut.trim()}\n; verdict=UNKNOWN_REJECTED\n`;
        return {
          verdict: 'UNKNOWN_REJECTED',
          allowed: false,
          solver_ran: true,
          solver_version: version,
          backend,
          unsat_core_ids: ['Z3_SCRIPT_ERROR'],
          missing_facts: [],
          reasons: [],
          summary_en: `Rejected (fail-closed): Z3 script error`,
          summary_tr: `Reddedildi (güvenli kapanış): Z3 betik hatası`,
          assumptions: facts.assumptions,
          witness_model: {},
          elapsed_micros: Math.round((performance.now() - t0) * 1000),
          smt2_proof_script: smt2,
          proof_sha256: sha256HexSync(smt2),
          input_sha256: inputSha256,
        };
      }

      const trackerMap = new Map(built.trackers.map((t) => [t.tracker, t.ruleId]));
      let active = built.trackers.map((t) => t.tracker);
      const violated = new Set<string>();

      for (let iter = 0; iter < built.trackers.length + 1; iter += 1) {
        const rawCheck = await evalSmt(`(check-sat-assuming (${active.join(' ')}))\n`);
        const status = rawCheck.trim().split(/\r?\n/)[0]?.trim();
        if (status === 'sat') break;
        if (status === 'unsat') {
          const rawCore = await evalSmt('(get-unsat-core)\n');
          const coreTokens = parseUnsatCoreTokens(rawCore).filter((tok) => trackerMap.has(tok));
          if (coreTokens.length === 0) {
            const smt2 = `${built.fullScript}; verdict=UNKNOWN_REJECTED\n`;
            return {
              verdict: 'UNKNOWN_REJECTED',
              allowed: false,
              solver_ran: true,
              solver_version: version,
              backend,
              unsat_core_ids: ['Z3_EMPTY_UNSAT_CORE'],
              missing_facts: [],
              reasons: [],
              summary_en: 'Rejected (fail-closed): Z3_EMPTY_UNSAT_CORE',
              summary_tr: 'Reddedildi (güvenli kapanış): Z3_EMPTY_UNSAT_CORE',
              assumptions: facts.assumptions,
              witness_model: {},
              elapsed_micros: Math.round((performance.now() - t0) * 1000),
              smt2_proof_script: smt2,
              proof_sha256: sha256HexSync(smt2),
              input_sha256: inputSha256,
            };
          }
          // Shrink multi-element core to strictly minimal unsat core.
          let minCore = [...coreTokens];
          if (minCore.length > 1) {
            let i = 0;
            while (i < minCore.length) {
              const cand = minCore.filter((_, idx) => idx !== i);
              const r = await evalSmt(`(check-sat-assuming (${cand.join(' ')}))\n`);
              if (r.trim().startsWith('unsat')) {
                minCore = cand;
              } else {
                i += 1;
              }
            }
          }
          for (const tok of minCore) {
            const rid = trackerMap.get(tok);
            if (rid) violated.add(rid);
          }
          active = active.filter((t) => !minCore.includes(t));
          continue;
        }
        const smt2 = `${built.fullScript}; status=${status ?? 'unknown'}\n; verdict=UNKNOWN_REJECTED\n`;
        return {
          verdict: 'UNKNOWN_REJECTED',
          allowed: false,
          solver_ran: true,
          solver_version: version,
          backend,
          unsat_core_ids: ['Z3_UNKNOWN_FAIL_CLOSED'],
          missing_facts: [],
          reasons: [],
          summary_en: 'Rejected (fail-closed): Z3_UNKNOWN_FAIL_CLOSED',
          summary_tr: 'Reddedildi (güvenli kapanış): Z3_UNKNOWN_FAIL_CLOSED',
          assumptions: facts.assumptions,
          witness_model: {},
          elapsed_micros: Math.round((performance.now() - t0) * 1000),
          smt2_proof_script: smt2,
          proof_sha256: sha256HexSync(smt2),
          input_sha256: inputSha256,
        };
      }

      const unsatCoreIds = Array.from(violated).sort();
      let witnessModel: Record<string, string> = {};
      if (unsatCoreIds.length === 0) {
        const rawValues = await evalSmt(`(get-value (${built.varNames.join(' ')}))\n`);
        witnessModel = parseGetValuePairs(rawValues);
      }

      const reasons = formatPortEntryReasons(unsatCoreIds, facts);
      const allowed = unsatCoreIds.length === 0;
      const verdict = allowed ? 'ALLOWED' : 'NOT_ALLOWED';
      const summaryEn = allowed
        ? `Allowed: all ${built.trackers.length} applicable port-entry rules satisfied (Z3 ${version}, GT ${Math.round(facts.grossTonnage)})`
        : `Not allowed: ${reasons.map((r) => r.detail_en).join(' and ')}`;
      const summaryTr = allowed
        ? `Girişe uygun: geçerli ${built.trackers.length} liman giriş kuralının tamamı sağlandı (Z3 ${version}, GT ${Math.round(facts.grossTonnage)})`
        : `Girişe uygun değil: ${reasons.map((r) => r.detail_tr).join(' ve ')}`;

      const finalScript = `${built.fullScript}; verdict=${verdict}\n`;
      return {
        verdict,
        allowed,
        solver_ran: true,
        solver_version: version,
        backend,
        unsat_core_ids: unsatCoreIds,
        missing_facts: [],
        reasons,
        summary_en: summaryEn,
        summary_tr: summaryTr,
        assumptions: facts.assumptions,
        witness_model: witnessModel,
        elapsed_micros: Math.round((performance.now() - t0) * 1000),
        smt2_proof_script: finalScript,
        proof_sha256: sha256HexSync(finalScript),
        input_sha256: inputSha256,
      };
    }, options?.timeoutMs ?? 4500);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const code = msg.includes('TIMEOUT') ? 'Z3_TIMEOUT_FAIL_CLOSED' : `Z3_EXEC_ERROR:${msg}`;
    const smt2 = `${built.fullScript}; error=${code}\n; verdict=UNKNOWN_REJECTED\n`;
    return {
      verdict: 'UNKNOWN_REJECTED',
      allowed: false,
      solver_ran: true,
      solver_version: 'unavailable',
      unsat_core_ids: [code],
      missing_facts: [],
      reasons: [],
      summary_en: `Rejected (fail-closed): ${code}`,
      summary_tr: `Reddedildi (güvenli kapanış): ${code}`,
      assumptions: facts.assumptions,
      witness_model: {},
      elapsed_micros: Math.round((performance.now() - t0) * 1000),
      smt2_proof_script: smt2,
      proof_sha256: sha256HexSync(smt2),
      input_sha256: inputSha256,
    };
  }
}

/**
 * Optimises arrival speed & ETA using real Z3 Optimize (daemon native `z3::Optimize` when online,
 * else real Z3 5.5.0 WebAssembly SMT-LIB2 `(maximize transit_h)`).
 */
export async function optimizeArrivalWithZ3(
  input: ArrivalOptimizationInput,
  options?: PortEntrySolverOptions
): Promise<ArrivalOptimizationResult> {
  const t0 = performance.now();
  const preferDaemon = options?.preferDaemon ?? isBrowserWithoutVitest();
  if (preferDaemon) {
    const daemonRes = await tryDaemonPost<ArrivalOptimizationResult>(
      '/api/v1/situation/optimize-arrival',
      input,
      options?.daemonOrigin ?? DEFAULT_DAEMON_ORIGIN
    );
    if (daemonRes && typeof daemonRes.verdict === 'string') {
      return { ...daemonRes, backend: 'rust_daemon' };
    }
  }

  const baseMs = input.departure_earliest_ms;
  const depLatestMs = input.departure_latest_ms ?? baseMs;
  if (
    !Number.isFinite(input.distance_nm) ||
    input.distance_nm <= 0 ||
    !Number.isFinite(input.min_speed_kn) ||
    input.min_speed_kn <= 0 ||
    !Number.isFinite(input.max_speed_kn) ||
    input.max_speed_kn <= 0 ||
    !Number.isFinite(input.service_speed_kn) ||
    input.service_speed_kn <= 0 ||
    !Number.isFinite(input.fuel_t_per_nm_at_service_speed) ||
    input.fuel_t_per_nm_at_service_speed <= 0 ||
    depLatestMs < baseMs
  ) {
    const smt2 = '; arrival_input_invalid\n; verdict=UNKNOWN_REJECTED\n';
    return {
      verdict: 'UNKNOWN_REJECTED',
      solver_version: 'unavailable',
      optimal_speed_kn: null,
      optimal_departure_ms: null,
      optimal_eta_ms: null,
      expected_fuel_t: null,
      binding_constraints: [],
      unsat_core_ids: ['ARRIVAL_INPUT_INVALID'],
      fuel_model_assumption: CUBIC_FUEL_LAW_ASSUMPTION,
      elapsed_micros: Math.round((performance.now() - t0) * 1000),
      smt2_proof_script: smt2,
      proof_sha256: sha256HexSync(smt2),
    };
  }

  const maxDepH = (depLatestMs - baseMs) / MS_PER_HOUR;
  const berthOpenH = (input.berth_window_open_ms - baseMs) / MS_PER_HOUR;
  const berthCloseH = (input.berth_window_close_ms - baseMs) / MS_PER_HOUR;
  const tideWin =
    input.tide_window_open_ms != null && input.tide_window_close_ms != null
      ? {
          openH: (input.tide_window_open_ms - baseMs) / MS_PER_HOUR,
          closeH: (input.tide_window_close_ms - baseMs) / MS_PER_HOUR,
        }
      : null;

  const category = normalizeShipCategory(input.ship_type) ?? 'other_cargo';
  const maxHsM = maxHsForCategory(category);
  const maxWindKn = maxWindForCategory(category);
  const ecaRule = findPortEntryRule('ECA_FUEL_SULPHUR');
  const maxSulphurPct = input.in_eca
    ? paramNumber(ecaRule, 'eca_max_sulphur_pct', 0.10)
    : paramNumber(ecaRule, 'global_max_sulphur_pct', 0.50);
  const ukcRule = findPortEntryRule('M40_UKC');
  const squatDivisor = paramNumber(ukcRule, 'squat_divisor', 100.0);
  const heaveFactor = paramNumber(ukcRule, 'wave_heave_factor', 0.5);

  const minTransitFromSpeed = input.distance_nm / input.max_speed_kn;
  const maxTransitFromSpeed = input.distance_nm / input.min_speed_kn;
  const netStaticUkc =
    input.port_depth_m +
    input.tide_m -
    input.vessel_draft_m -
    heaveFactor * input.forecast_hs_m -
    input.required_min_ukc_m;
  const ukcMinTransitH =
    netStaticUkc > 0
      ? input.distance_nm / Math.sqrt((squatDivisor * netStaticUkc) / input.block_coeff)
      : null;
  const baseServiceFuel = input.fuel_t_per_nm_at_service_speed * input.distance_nm;
  const fuelMinTransitH =
    input.compliant_fuel_on_board_t > 0
      ? input.distance_nm /
        (input.service_speed_kn * Math.sqrt(input.compliant_fuel_on_board_t / baseServiceFuel))
      : null;
  const portStayH = Math.max(0, input.days_in_port) * 24;

  const headerLines = [
    '; CAELUS Arrival Fuel Optimisation — Real Z3 Optimize',
    `; assumption: ${CUBIC_FUEL_LAW_ASSUMPTION}`,
    '(declare-const dep_h Real)',
    '(declare-const transit_h Real)',
    '(declare-const eta_h Real)',
    `(assert (and (>= dep_h 0.0) (<= dep_h ${toSmtReal(maxDepH)}) (> transit_h 0.0) (= eta_h (+ dep_h transit_h))))`,
  ];

  const named: Array<{ ruleId: string; expr: string }> = [
    {
      ruleId: 'SPEED_ENVELOPE',
      expr: `(and (>= transit_h ${toSmtReal(minTransitFromSpeed)}) (<= transit_h ${toSmtReal(maxTransitFromSpeed)}))`,
    },
    {
      ruleId: 'BERTH_WINDOW',
      expr: `(and (>= eta_h ${toSmtReal(berthOpenH)}) (<= eta_h ${toSmtReal(berthCloseH)}))`,
    },
  ];
  if (tideWin) {
    named.push({
      ruleId: 'TIDE_WINDOW',
      expr: `(and (>= eta_h ${toSmtReal(tideWin.openH)}) (<= eta_h ${toSmtReal(tideWin.closeH)}))`,
    });
  }
  named.push({
    ruleId: 'M40_UKC',
    expr: ukcMinTransitH != null ? `(>= transit_h ${toSmtReal(ukcMinTransitH)})` : 'false',
  });
  named.push({
    ruleId: 'WEATHER_WAVE_LIMIT',
    expr: `(<= ${toSmtReal(input.forecast_hs_m)} (+ ${toSmtReal(maxHsM)} ${TOL_SMT}))`,
  });
  named.push({
    ruleId: 'WEATHER_WIND_LIMIT',
    expr: `(<= ${toSmtReal(input.forecast_wind_kn)} (+ ${toSmtReal(maxWindKn)} ${TOL_SMT}))`,
  });
  named.push({
    ruleId: 'ECA_FUEL_SULPHUR',
    expr:
      fuelMinTransitH != null
        ? `(and (<= ${toSmtReal(input.fuel_sulphur_pct)} (+ ${toSmtReal(maxSulphurPct)} ${TOL_SMT})) (>= transit_h ${toSmtReal(fuelMinTransitH)}))`
        : 'false',
  });

  const certDeadlines: Array<{ ruleId: string; maxEtaH: number }> = [];
  for (const cert of input.required_certificates ?? []) {
    const maxEtaH = (cert.expiry_ms - baseMs) / MS_PER_HOUR - portStayH;
    certDeadlines.push({ ruleId: cert.rule_id, maxEtaH });
    named.push({ ruleId: cert.rule_id, expr: `(<= eta_h ${toSmtReal(maxEtaH)})` });
  }

  const optLines = [
    ...headerLines,
    ...named.map((c) => `(assert ${c.expr})`),
    '(maximize transit_h)',
    '(minimize dep_h)',
    '(check-sat)',
  ];
  const optScript = `${optLines.join('\n')}\n`;

  try {
    return await runZ3ContextSession(async ({ evalSmt, version, backend }) => {
      const checkOut = await evalSmt(optScript);
      const status = checkOut
        .trim()
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l === 'sat' || l === 'unsat' || l === 'unknown');

      if (status === 'sat') {
        const valOut = await evalSmt('(get-value (transit_h dep_h))\n');
        const pairs = parseGetValuePairs(valOut);
        const transitH = parseZ3RealExpr(pairs.transit_h ?? '');
        const depH = parseZ3RealExpr(pairs.dep_h ?? '');
        if (transitH == null || depH == null || transitH <= 0) {
          const smt2 = `${optScript}; verdict=UNKNOWN_REJECTED\n`;
          return {
            verdict: 'UNKNOWN_REJECTED',
            solver_version: version,
            backend,
            optimal_speed_kn: null,
            optimal_departure_ms: null,
            optimal_eta_ms: null,
            expected_fuel_t: null,
            binding_constraints: [],
            unsat_core_ids: ['Z3_MODEL_PARSE_FAILED'],
            fuel_model_assumption: CUBIC_FUEL_LAW_ASSUMPTION,
            elapsed_micros: Math.round((performance.now() - t0) * 1000),
            smt2_proof_script: smt2,
            proof_sha256: sha256HexSync(smt2),
          };
        }
        const speedKn = input.distance_nm / transitH;
        const etaH = depH + transitH;
        const expectedFuelT =
          baseServiceFuel * (speedKn / input.service_speed_kn) * (speedKn / input.service_speed_kn);
        const tol = 1e-4;
        const binding: string[] = [];
        if (Math.abs(speedKn - input.min_speed_kn) <= tol) binding.push('SPEED_MIN');
        if (Math.abs(speedKn - input.max_speed_kn) <= tol) binding.push('SPEED_MAX');
        if (Math.abs(etaH - berthOpenH) <= tol) binding.push('BERTH_WINDOW_OPEN');
        if (Math.abs(etaH - berthCloseH) <= tol) binding.push('BERTH_WINDOW_CLOSE');
        if (tideWin) {
          if (Math.abs(etaH - tideWin.openH) <= tol) binding.push('TIDE_WINDOW_OPEN');
          if (Math.abs(etaH - tideWin.closeH) <= tol) binding.push('TIDE_WINDOW_CLOSE');
        }
        if (ukcMinTransitH != null && Math.abs(transitH - ukcMinTransitH) <= tol) {
          binding.push('M40_UKC');
        }
        if (fuelMinTransitH != null && Math.abs(transitH - fuelMinTransitH) <= tol) {
          binding.push('ECA_FUEL_SULPHUR');
        }
        for (const c of certDeadlines) {
          if (Math.abs(etaH - c.maxEtaH) <= tol) binding.push(c.ruleId);
        }

        const finalScript = `${optScript}; verdict=ALLOWED\n`;
        return {
          verdict: 'ALLOWED',
          solver_version: version,
          backend,
          optimal_speed_kn: speedKn,
          optimal_departure_ms: baseMs + Math.round(depH * MS_PER_HOUR),
          optimal_eta_ms: baseMs + Math.round(etaH * MS_PER_HOUR),
          expected_fuel_t: expectedFuelT,
          binding_constraints: binding,
          unsat_core_ids: [],
          fuel_model_assumption: CUBIC_FUEL_LAW_ASSUMPTION,
          elapsed_micros: Math.round((performance.now() - t0) * 1000),
          smt2_proof_script: finalScript,
          proof_sha256: sha256HexSync(finalScript),
        };
      }

      if (status === 'unsat') {
        // Fresh reset for minimal unsat core extraction over tracked assumptions.
        const coreHeader = ['(reset)', '(set-option :produce-unsat-cores true)', ...headerLines];
        const trackers: Array<{ tracker: string; ruleId: string }> = [];
        for (let i = 0; i < named.length; i += 1) {
          const trk = `trk_${i}_${smtIdent(named[i].ruleId)}`;
          coreHeader.push(`(declare-const ${trk} Bool)`);
          coreHeader.push(`(assert (=> ${trk} ${named[i].expr}))`);
          trackers.push({ tracker: trk, ruleId: named[i].ruleId });
        }
        const corePrelude = `${coreHeader.join('\n')}\n`;
        await evalSmt(corePrelude);
        const r = await evalSmt(`(check-sat-assuming (${trackers.map((t) => t.tracker).join(' ')}))\n`);
        let coreIds: string[] = [];
        if (r.trim().startsWith('unsat')) {
          const rawCore = await evalSmt('(get-unsat-core)\n');
          const tMap = new Map(trackers.map((t) => [t.tracker, t.ruleId]));
          let minTokens = parseUnsatCoreTokens(rawCore).filter((tok) => tMap.has(tok));
          if (minTokens.length > 1) {
            let i = 0;
            while (i < minTokens.length) {
              const cand = minTokens.filter((_, idx) => idx !== i);
              const sub = await evalSmt(`(check-sat-assuming (${cand.join(' ')}))\n`);
              if (sub.trim().startsWith('unsat')) minTokens = cand;
              else i += 1;
            }
          }
          coreIds = Array.from(new Set(minTokens.map((tok) => tMap.get(tok)!))).sort();
        }
        const finalScript = `${corePrelude}; verdict=NOT_ALLOWED\n`;
        return {
          verdict: 'NOT_ALLOWED',
          solver_version: version,
          backend,
          optimal_speed_kn: null,
          optimal_departure_ms: null,
          optimal_eta_ms: null,
          expected_fuel_t: null,
          binding_constraints: [],
          unsat_core_ids: coreIds,
          fuel_model_assumption: CUBIC_FUEL_LAW_ASSUMPTION,
          elapsed_micros: Math.round((performance.now() - t0) * 1000),
          smt2_proof_script: finalScript,
          proof_sha256: sha256HexSync(finalScript),
        };
      }

      const failSmt = `${optScript}; verdict=UNKNOWN_REJECTED\n`;
      return {
        verdict: 'UNKNOWN_REJECTED',
        solver_version: version,
        backend,
        optimal_speed_kn: null,
        optimal_departure_ms: null,
        optimal_eta_ms: null,
        expected_fuel_t: null,
        binding_constraints: [],
        unsat_core_ids: ['Z3_OPTIMIZE_UNKNOWN_FAIL_CLOSED'],
        fuel_model_assumption: CUBIC_FUEL_LAW_ASSUMPTION,
        elapsed_micros: Math.round((performance.now() - t0) * 1000),
        smt2_proof_script: failSmt,
        proof_sha256: sha256HexSync(failSmt),
      };
    }, options?.timeoutMs ?? 4500);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const smt2 = `${optScript}; error=${msg}\n; verdict=UNKNOWN_REJECTED\n`;
    return {
      verdict: 'UNKNOWN_REJECTED',
      solver_version: 'unavailable',
      optimal_speed_kn: null,
      optimal_departure_ms: null,
      optimal_eta_ms: null,
      expected_fuel_t: null,
      binding_constraints: [],
      unsat_core_ids: [msg.includes('TIMEOUT') ? 'Z3_TIMEOUT_FAIL_CLOSED' : 'Z3_OPTIMIZE_FAILED'],
      fuel_model_assumption: CUBIC_FUEL_LAW_ASSUMPTION,
      elapsed_micros: Math.round((performance.now() - t0) * 1000),
      smt2_proof_script: smt2,
      proof_sha256: sha256HexSync(smt2),
    };
  }
}
