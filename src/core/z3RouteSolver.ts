/**
 * Real Z3 5.5.0 SMT-LIB2 Route Safety & Feasibility Solver (`z3-solver`, MIT).
 *
 * Runs the real Z3 WebAssembly engine in both Node (Vitest) and live browsers
 * (`https://app.caelusmaritime.dev`, served from `/wasm/z3-built.js` + gzipped
 * `/wasm/z3-built.wasm.data` < 25 MiB under strict `'self'` CSP + COOP/COEP).
 *
 * Fail-closed contract:
 * - Never falls back to hand-written JS/TS comparison arithmetic.
 * - Any load error, missing SharedArrayBuffer, timeout, `unknown` verdict,
 *   malformed response, or non-finite numeric input returns `UNKNOWN_REJECTED`.
 */
import { sha256HexSync } from './provenance';

export type RouteZ3Verdict = 'SAT' | 'UNSAT' | 'UNKNOWN_REJECTED';

export type RouteSafetyRuleId =
  | 'ukc_clearance'
  | 'berth_loa'
  | 'solas_wave_envelope'
  | 'border_customs_gate'
  | 'ukc_advisory_buffer';

export interface RouteSafetyZ3Input {
  minChannelDepthMeters: number;
  draftMeters: number;
  blockCoeff: number;
  speedKnots: number;
  waveHeightMeters: number;
  requiredMinUkcMeters: number;
  loaMeters: number;
  originMaxLoaMeters: number;
  destMaxLoaMeters: number;
  maxWaveLimitMeters: number;
  originCustoms24h: boolean;
  destCustoms24h: boolean;
}

export interface RouteSafetyZ3Proof {
  verdict: RouteZ3Verdict;
  hardSafe: boolean;
  solverVersion: string | null;
  backend: 'z3_wasm_node' | 'z3_wasm_browser' | 'z3_test_override' | 'z3_unavailable';
  unsatCore: string[];
  advisoryUnsatCore: string[];
  smt2Script: string;
  smt2Sha256: string;
  elapsedMs: number;
  reason?: string;
}

export const ROUTE_Z3_DEFAULT_TIMEOUT_MS = 4500;
const Z3_INTERNAL_RLIMIT = 10_000_000;

interface Z3LowLevelHandle {
  Z3: {
    mk_config: () => unknown;
    del_config: (cfg: unknown) => void;
    mk_context: (cfg: unknown) => unknown;
    del_context: (ctx: unknown) => void;
    get_full_version: () => string;
    eval_smtlib2_string: (ctx: unknown, smt2: string) => Promise<string>;
  };
  em?: {
    _malloc?: (bytes: number) => number;
    _free?: (ptr: number) => void;
    _async_Z3_eval_smtlib2_string?: (ctx: unknown, strPtr: number) => void;
    async_call?: <T>(fn: () => void) => Promise<T>;
    HEAPU8?: Uint8Array;
    PThread?: {
      unusedWorkers?: Array<{ unref?: () => void }>;
      runningWorkers?: Array<{ unref?: () => void }>;
    };
  };
  backend: 'z3_wasm_node' | 'z3_wasm_browser';
  version: string;
}

type Z3TestOverrideFn = (
  input: RouteSafetyZ3Input,
  smt2Script: string
) => Promise<RouteSafetyZ3Proof>;

interface Z3RuntimeSingletonState {
  runtimePromise: Promise<Z3LowLevelHandle> | null;
  solveQueue: Promise<unknown>;
}

const Z3_NODE_SINGLETON_SYM = Symbol.for('caelus.z3.nodeSingleton.v1');
const moduleRuntimeState: Z3RuntimeSingletonState = {
  runtimePromise: null,
  solveQueue: Promise.resolve(),
};

let testOverrideFn: Z3TestOverrideFn | null = null;
let browserScriptPromise: Promise<void> | null = null;

function getZ3RuntimeState(): Z3RuntimeSingletonState {
  if (isNodeRuntime()) {
    const proc = process as unknown as Record<symbol, Z3RuntimeSingletonState | undefined>;
    let existing = proc[Z3_NODE_SINGLETON_SYM];
    if (!existing) {
      existing = { runtimePromise: null, solveQueue: Promise.resolve() };
      proc[Z3_NODE_SINGLETON_SYM] = existing;
    }
    return existing;
  }
  return moduleRuntimeState;
}

/** Test-only hook for injecting deterministic Z3 load failures, timeouts, or unknown responses. */
export function __setZ3SolverOverrideForTests(fn: Z3TestOverrideFn | null): void {
  testOverrideFn = fn;
}

function isNodeRuntime(): boolean {
  return (
    typeof process !== 'undefined' &&
    typeof process.versions === 'object' &&
    Boolean(process.versions?.node)
  );
}

/**
 * Exact SMT-LIB2 rational literal for a finite IEEE-754 `number` (`null` for NaN/Infinity).
 * Matches `crates/caelus_core/src/z3_formal.rs::smt_real`.
 */
export function toSmtReal(value: number): string | null {
  if (!Number.isFinite(value)) return null;
  if (value === 0) return '0.0';
  const buf = new ArrayBuffer(8);
  const view = new DataView(buf);
  view.setFloat64(0, value, false);
  const bits = view.getBigUint64(0, false);
  const negative = (bits >> 63n) !== 0n;
  const rawExp = Number((bits >> 52n) & 0x7ffn);
  const frac = bits & 0x000f_ffff_ffff_ffffn;

  let mantissa = rawExp === 0 ? frac : frac | (1n << 52n);
  let exp = rawExp === 0 ? -1074 : rawExp - 1075;

  while (mantissa % 2n === 0n && exp < 0) {
    mantissa /= 2n;
    exp += 1;
  }

  let magnitude: string;
  if (exp >= 0) {
    magnitude = `${(mantissa << BigInt(exp)).toString()}.0`;
  } else {
    const denom = 1n << BigInt(-exp);
    magnitude = `(/ ${mantissa.toString()}.0 ${denom.toString()}.0)`;
  }
  return negative ? `(- ${magnitude})` : magnitude;
}

function unrefNodePthreads(em: Z3LowLevelHandle['em']): void {
  const workers = [
    ...(em?.PThread?.unusedWorkers ?? []),
    ...(em?.PThread?.runningWorkers ?? []),
  ];
  for (const w of workers) {
    if (typeof w?.unref === 'function') {
      w.unref();
    }
  }
}

const UTF8_ENCODER = new TextEncoder();

/**
 * Evaluates an SMT-LIB2 snippet against Z3 WASM using a heap-allocated UTF-8 buffer.
 *
 * `z3-solver`'s generated `Z3.eval_smtlib2_string` calls `Mod.ccall('async_Z3_eval_smtlib2_string',
 * 'void', ['number', 'string'], [c, str])`, which allocates `str` on Emscripten's stack and runs
 * `stackRestore` as soon as the pthread is dispatched — causing intermittent stack use-after-free
 * corruption (`Z3_SCRIPT_ERROR` / `Z3_UNKNOWN_FAIL_CLOSED` / `Z3_EMPTY_UNSAT_CORE`) when the
 * pthread reads the buffer after the main thread reuses the stack. Pinning the NUL-terminated
 * UTF-8 bytes on the WASM heap until `async_call` settles eliminates that race completely.
 */
async function evalSmtSerialized(
  runtime: Z3LowLevelHandle,
  ctx: unknown,
  smt2: string,
  timeoutMs: number
): Promise<string> {
  const em = runtime.em;
  let evalPromise: Promise<string>;
  if (
    em &&
    typeof em._malloc === 'function' &&
    typeof em._free === 'function' &&
    typeof em.async_call === 'function' &&
    typeof em._async_Z3_eval_smtlib2_string === 'function' &&
    em.HEAPU8
  ) {
    const bytes = UTF8_ENCODER.encode(smt2);
    const ptr = em._malloc(bytes.length + 1);
    if (!ptr) {
      throw new Error('Z3_WASM_MALLOC_FAILED');
    }
    // Re-read em.HEAPU8 after _malloc in case WebAssembly linear memory grew during allocation.
    const heap = em.HEAPU8;
    heap.set(bytes, ptr);
    heap[ptr + bytes.length] = 0;
    const freeFn = em._free;
    const asyncEval = em._async_Z3_eval_smtlib2_string;
    evalPromise = em
      .async_call<string>(() => {
        asyncEval(ctx, ptr);
      })
      .finally(() => {
        try {
          freeFn(ptr);
        } catch {
          // Ignore cleanup error if WASM runtime aborted
        }
      });
  } else {
    evalPromise = runtime.Z3.eval_smtlib2_string(ctx, smt2);
  }
  const out = await withTimeout(evalPromise, timeoutMs, 'Z3_TIMEOUT_FAIL_CLOSED');
  unrefNodePthreads(runtime.em);
  return out;
}

const Z3_WASM_CACHE_NAME = 'caelus-ai-models-z3-v5.5.0';
const Z3_WASM_PROXY_URL = '/api/v1/ai-models/z3-solver-wasm';
const Z3_WASM_STATIC_URL = '/wasm/z3-built.wasm.data';
const Z3_JS_PROXY_URL = '/api/v1/ai-models/z3-solver-js';
const Z3_JS_STATIC_URL = '/wasm/z3-built.js';

function loadBrowserZ3Script(): Promise<void> {
  if (typeof (globalThis as Record<string, unknown>).initZ3 === 'function') {
    return Promise.resolve();
  }
  if (!browserScriptPromise) {
    browserScriptPromise = new Promise<void>((resolve, reject) => {
      if (typeof document === 'undefined') {
        reject(new Error('Z3_BROWSER_DOCUMENT_UNAVAILABLE'));
        return;
      }
      const existing = document.querySelector<HTMLScriptElement>('script[data-caelus-z3="1"]');
      if (existing) {
        if (typeof (globalThis as Record<string, unknown>).initZ3 === 'function') {
          resolve();
          return;
        }
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error('Z3_SCRIPT_LOAD_FAILED')), {
          once: true,
        });
        return;
      }
      const attach = (src: string, fallbackSrc: string | null) => {
        const script = document.createElement('script');
        script.src = src;
        script.async = true;
        script.dataset.caelusZ3 = '1';
        script.onload = () => {
          if (typeof (globalThis as Record<string, unknown>).initZ3 === 'function') {
            resolve();
          } else if (fallbackSrc) {
            script.remove();
            attach(fallbackSrc, null);
          } else {
            reject(new Error('Z3_INIT_SYMBOL_MISSING'));
          }
        };
        script.onerror = () => {
          if (fallbackSrc) {
            script.remove();
            attach(fallbackSrc, null);
          } else {
            reject(new Error('Z3_SCRIPT_LOAD_FAILED'));
          }
        };
        document.head.appendChild(script);
      };
      attach(Z3_JS_PROXY_URL, Z3_JS_STATIC_URL);
    }).catch((err) => {
      browserScriptPromise = null;
      throw err;
    });
  }
  return browserScriptPromise;
}

async function fetchZ3WasmResponseWithCache(): Promise<Response> {
  const hasCacheStorage =
    typeof caches !== 'undefined' && typeof caches?.open === 'function';
  let cache: Cache | null = null;
  if (hasCacheStorage) {
    try {
      cache = await caches.open(Z3_WASM_CACHE_NAME);
      const cached = await cache.match(Z3_WASM_PROXY_URL);
      if (cached && cached.ok) {
        return cached;
      }
    } catch {
      cache = null;
    }
  }

  for (const url of [Z3_WASM_PROXY_URL, Z3_WASM_STATIC_URL]) {
    try {
      const resp = await fetch(url, { credentials: 'same-origin' });
      const ct = (resp.headers.get('content-type') || '').toLowerCase();
      if (resp.ok && !ct.includes('text/html')) {
        if (cache) {
          try {
            await cache.put(Z3_WASM_PROXY_URL, resp.clone());
          } catch {
            // Quota or private-mode Cache Storage error: proceed with fetched bytes.
          }
        }
        return resp;
      }
    } catch {
      // Try next URL candidate
    }
  }
  throw new Error('Z3_WASM_FETCH_FAILED');
}

async function fetchAndDecompressZ3Wasm(): Promise<Uint8Array> {
  if (typeof fetch !== 'function') {
    throw new Error('Z3_FETCH_UNAVAILABLE');
  }
  const resp = await fetchZ3WasmResponseWithCache();
  const raw = new Uint8Array(await resp.arrayBuffer());
  let wasmBytes = raw;

  // Decompress gzip if magic header 0x1f 0x8b is present
  if (raw.byteLength >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('Z3_DECOMPRESSION_STREAM_UNAVAILABLE');
    }
    const ds = new DecompressionStream('gzip');
    const decompressed = await new Response(new Blob([raw]).stream().pipeThrough(ds)).arrayBuffer();
    wasmBytes = new Uint8Array(decompressed);
  }

  // Verify WebAssembly binary magic (\0asm)
  if (
    wasmBytes.byteLength < 8 ||
    wasmBytes[0] !== 0x00 ||
    wasmBytes[1] !== 0x61 ||
    wasmBytes[2] !== 0x73 ||
    wasmBytes[3] !== 0x6d
  ) {
    throw new Error('Z3_WASM_MAGIC_INVALID');
  }
  return wasmBytes;
}

async function loadZ3Runtime(): Promise<Z3LowLevelHandle> {
  const state = getZ3RuntimeState();
  if (!state.runtimePromise) {
    state.runtimePromise = (async () => {
      if (isNodeRuntime()) {
        const modName = 'node:module';
        const { createRequire } = (await import(/* @vite-ignore */ modName)) as {
          createRequire: (metaUrl: string) => NodeRequire;
        };
        const req = createRequire(import.meta.url);
        const z3Node = req('z3-solver') as {
          init: () => Promise<{ Z3: Z3LowLevelHandle['Z3']; em?: Z3LowLevelHandle['em'] }>;
        };
        const initialized = await z3Node.init();
        unrefNodePthreads(initialized.em);
        const version = initialized.Z3.get_full_version();
        return {
          Z3: initialized.Z3,
          em: initialized.em,
          backend: 'z3_wasm_node' as const,
          version,
        };
      }

      if (typeof SharedArrayBuffer === 'undefined') {
        throw new Error('Z3_SHARED_ARRAY_BUFFER_UNAVAILABLE');
      }

      const [wasmBinary] = await Promise.all([
        fetchAndDecompressZ3Wasm(),
        loadBrowserZ3Script(),
      ]);

      // z3-solver/build/browser.js expects `global.initZ3`
      const g = globalThis as Record<string, unknown>;
      if (!g.global) {
        g.global = globalThis;
      }
      const z3Mod = (await import('z3-solver')) as unknown as {
        init: (overrides?: Record<string, unknown>) => Promise<{
          Z3: Z3LowLevelHandle['Z3'];
          em?: Z3LowLevelHandle['em'];
        }>;
      };
      const initialized = await z3Mod.init({
        wasmBinary,
        mainScriptUrlOrBlob: '/wasm/z3-built.js',
      });
      const version = initialized.Z3.get_full_version();
      return {
        Z3: initialized.Z3,
        em: initialized.em,
        backend: 'z3_wasm_browser' as const,
        version,
      };
    })().catch((err) => {
      state.runtimePromise = null;
      throw err;
    });
  }
  return state.runtimePromise;
}

interface BuiltRouteSmt {
  prelude: string;
  fullScript: string;
  trackers: Array<{ tracker: string; ruleId: RouteSafetyRuleId; hard: boolean }>;
}

/**
 * Builds the exact SMT-LIB2 constraint system for maritime route safety verification.
 * Returns `null` if any numeric field is non-finite (fail-closed).
 */
export function buildRouteSafetySmt2(input: RouteSafetyZ3Input): BuiltRouteSmt | null {
  const depth = toSmtReal(input.minChannelDepthMeters);
  const draft = toSmtReal(input.draftMeters);
  const cb = toSmtReal(input.blockCoeff);
  const speed = toSmtReal(input.speedKnots);
  const wave = toSmtReal(input.waveHeightMeters);
  const minUkc = toSmtReal(input.requiredMinUkcMeters);
  const loa = toSmtReal(input.loaMeters);
  const origLoa = toSmtReal(input.originMaxLoaMeters);
  const destLoa = toSmtReal(input.destMaxLoaMeters);
  const maxWave = toSmtReal(input.maxWaveLimitMeters);

  if (
    !depth ||
    !draft ||
    !cb ||
    !speed ||
    !wave ||
    !minUkc ||
    !loa ||
    !origLoa ||
    !destLoa ||
    !maxWave
  ) {
    return null;
  }

  // Round squat & wave allowance to exact centimeter rationals matching maritime display precision
  const squatRounded = toSmtReal(Number(((input.blockCoeff * input.speedKnots * input.speedKnots) / 1000).toFixed(2)));
  const waveAllowRounded = toSmtReal(Number((input.waveHeightMeters * 0.35).toFixed(2)));
  if (!squatRounded || !waveAllowRounded) return null;

  const trackers: BuiltRouteSmt['trackers'] = [
    { tracker: 'trk_ukc_clearance', ruleId: 'ukc_clearance', hard: true },
    { tracker: 'trk_berth_loa', ruleId: 'berth_loa', hard: true },
    { tracker: 'trk_solas_wave_envelope', ruleId: 'solas_wave_envelope', hard: true },
    { tracker: 'trk_border_customs_gate', ruleId: 'border_customs_gate', hard: false },
    { tracker: 'trk_ukc_advisory_buffer', ruleId: 'ukc_advisory_buffer', hard: false },
  ];

  const lines: string[] = [
    '; CAELUS Route Safety Verification — Z3 SMT-LIB2 (fail-closed)',
    '(set-option :produce-unsat-cores true)',
    `(set-option :rlimit ${Z3_INTERNAL_RLIMIT})`,
    '(declare-const squat Real)',
    '(declare-const wave_allow Real)',
    '(declare-const eff_ukc Real)',
    `(assert (= squat ${squatRounded}))`,
    `(assert (= wave_allow ${waveAllowRounded}))`,
    `(assert (= eff_ukc (- ${depth} (+ ${draft} squat wave_allow))))`,
    '(declare-const trk_ukc_clearance Bool)',
    `(assert (=> trk_ukc_clearance (>= eff_ukc ${minUkc})))`,
    '(declare-const trk_berth_loa Bool)',
    `(assert (=> trk_berth_loa (and (<= ${loa} ${origLoa}) (<= ${loa} ${destLoa}))))`,
    '(declare-const trk_solas_wave_envelope Bool)',
    `(assert (=> trk_solas_wave_envelope (<= ${wave} ${maxWave})))`,
    '(declare-const trk_border_customs_gate Bool)',
    `(assert (=> trk_border_customs_gate (and ${input.originCustoms24h ? 'true' : 'false'} ${input.destCustoms24h ? 'true' : 'false'})))`,
    '(declare-const trk_ukc_advisory_buffer Bool)',
    `(assert (=> trk_ukc_advisory_buffer (>= eff_ukc (+ ${minUkc} (/ 3.0 5.0)))))`,
  ];

  const prelude = lines.join('\n') + '\n';
  const allNames = trackers.map((t) => t.tracker).join(' ');
  const fullScript = `${prelude}(check-sat-assuming (${allNames}))\n(get-unsat-core)\n`;
  return { prelude, fullScript, trackers };
}

function parseZ3CheckResponse(
  raw: string
): { status: 'sat' | 'unsat' | 'unknown' | 'error'; coreTokens: string[]; detail?: string } {
  const trimmed = raw.trim();
  if (!trimmed || /\(error\b/i.test(trimmed)) {
    return { status: 'error', coreTokens: [], detail: trimmed || 'empty z3 output' };
  }
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const first = lines[0];
  if (first === 'sat') {
    return { status: 'sat', coreTokens: [] };
  }
  if (first === 'unsat') {
    const rest = lines.slice(1).join(' ').trim();
    const match = rest.match(/\(([^)]*)\)/);
    if (!match) {
      return { status: 'error', coreTokens: [], detail: `missing unsat core: ${rest}` };
    }
    const coreTokens = match[1]
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    return { status: 'unsat', coreTokens };
  }
  if (first === 'unknown') {
    return { status: 'unknown', coreTokens: [], detail: lines.slice(1).join(' ') || 'unknown' };
  }
  return { status: 'error', coreTokens: [], detail: `unexpected z3 output: ${trimmed}` };
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(label)), timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function enqueueZ3<T>(fn: () => Promise<T>): Promise<T> {
  const state = getZ3RuntimeState();
  const next = state.solveQueue.then(fn, fn);
  state.solveQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function failClosed(
  reason: string,
  smt2Script: string,
  elapsedMs: number,
  solverVersion: string | null = null,
  backend: RouteSafetyZ3Proof['backend'] = 'z3_unavailable'
): RouteSafetyZ3Proof {
  return {
    verdict: 'UNKNOWN_REJECTED',
    hardSafe: false,
    solverVersion,
    backend,
    unsatCore: [reason],
    advisoryUnsatCore: [],
    smt2Script,
    smt2Sha256: sha256HexSync(smt2Script || reason),
    elapsedMs,
    reason,
  };
}

/**
 * Evaluates maritime route safety rules strictly via Z3 5.5.0.
 * Never falls back to hand-written JavaScript comparison arithmetic.
 */
export async function solveRouteSafetyWithZ3(
  input: RouteSafetyZ3Input,
  timeoutMs: number = ROUTE_Z3_DEFAULT_TIMEOUT_MS
): Promise<RouteSafetyZ3Proof> {
  const t0 = Date.now();
  const built = buildRouteSafetySmt2(input);
  if (!built) {
    return failClosed('Z3_INPUT_NON_FINITE', '', Date.now() - t0);
  }

  if (testOverrideFn) {
    try {
      const overrideRes = await withTimeout(
        testOverrideFn(input, built.fullScript),
        timeoutMs,
        'Z3_TIMEOUT_FAIL_CLOSED'
      );
      if (overrideRes.verdict !== 'SAT' && overrideRes.verdict !== 'UNSAT') {
        return {
          ...overrideRes,
          verdict: 'UNKNOWN_REJECTED',
          hardSafe: false,
        };
      }
      return overrideRes;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const code = msg.includes('TIMEOUT') ? 'Z3_TIMEOUT_FAIL_CLOSED' : `Z3_LOAD_OR_SOLVE_FAILED:${msg}`;
      return failClosed(code, built.fullScript, Date.now() - t0, null, 'z3_test_override');
    }
  }

  return enqueueZ3(async () => {
    let runtime: Z3LowLevelHandle;
    try {
      runtime = await withTimeout(loadZ3Runtime(), Math.max(timeoutMs, 15000), 'Z3_LOAD_TIMEOUT');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return failClosed(`Z3_LOAD_FAILED:${msg}`, built.fullScript, Date.now() - t0);
    }

    const cfg = runtime.Z3.mk_config();
    const ctx = runtime.Z3.mk_context(cfg);
    runtime.Z3.del_config(cfg);

    try {
      // Load declarations and assertions once into this fresh Z3 context
      const loadOut = await evalSmtSerialized(runtime, ctx, built.prelude, timeoutMs);
      if (/\(error\b/i.test(loadOut)) {
        return failClosed(
          `Z3_SCRIPT_ERROR:${loadOut.trim()}`,
          built.fullScript,
          Date.now() - t0,
          runtime.version,
          runtime.backend
        );
      }

      const trackerMap = new Map(built.trackers.map((t) => [t.tracker, t]));
      let active = built.trackers.map((t) => t.tracker);
      const violatedHard = new Set<RouteSafetyRuleId>();
      const violatedAdvisory = new Set<RouteSafetyRuleId>();

      // Iteratively extract all violated clauses from Z3's unsat cores
      for (let iter = 0; iter < built.trackers.length + 1; iter++) {
        const checkQuery = `(check-sat-assuming (${active.join(' ')}))\n`;
        const rawCheck = await evalSmtSerialized(runtime, ctx, checkQuery, timeoutMs);
        const checkStatus = rawCheck.trim().split(/\r?\n/)[0]?.trim();
        if (checkStatus === 'sat') {
          break;
        }
        if (checkStatus === 'unsat') {
          const rawCore = await evalSmtSerialized(runtime, ctx, '(get-unsat-core)\n', timeoutMs);
          const parsed = parseZ3CheckResponse(`unsat\n${rawCore}`);
          if (parsed.status !== 'unsat') {
            return failClosed(
              `Z3_UNSAT_CORE_ERROR:${parsed.detail ?? rawCore.trim()}`,
              built.fullScript,
              Date.now() - t0,
              runtime.version,
              runtime.backend
            );
          }
          const matched = parsed.coreTokens.filter((tok) => trackerMap.has(tok));
          if (matched.length === 0) {
            return failClosed(
              'Z3_EMPTY_UNSAT_CORE',
              built.fullScript,
              Date.now() - t0,
              runtime.version,
              runtime.backend
            );
          }
          for (const tok of matched) {
            const entry = trackerMap.get(tok)!;
            if (entry.hard) violatedHard.add(entry.ruleId);
            else violatedAdvisory.add(entry.ruleId);
          }
          active = active.filter((t) => !matched.includes(t));
          continue;
        }
        const parsed = parseZ3CheckResponse(rawCheck);
        const failReason =
          parsed.status === 'unknown'
            ? `Z3_UNKNOWN_FAIL_CLOSED:${parsed.detail ?? 'unknown'}`
            : `Z3_SOLVER_ERROR:${parsed.detail ?? rawCheck.trim()}`;
        return failClosed(
          failReason,
          built.fullScript,
          Date.now() - t0,
          runtime.version,
          runtime.backend
        );
      }

      unrefNodePthreads(runtime.em);

      const hardUnsat = Array.from(violatedHard).sort();
      const advisoryUnsat = Array.from(violatedAdvisory).sort();
      const hardSafe = hardUnsat.length === 0;
      const verdict: RouteZ3Verdict = hardSafe ? 'SAT' : 'UNSAT';
      const finalScript = `${built.fullScript}; verdict=${verdict}\n`;

      return {
        verdict,
        hardSafe,
        solverVersion: runtime.version,
        backend: runtime.backend,
        unsatCore: hardUnsat,
        advisoryUnsatCore: advisoryUnsat,
        smt2Script: finalScript,
        smt2Sha256: sha256HexSync(finalScript),
        elapsedMs: Date.now() - t0,
      };
    } catch (err) {
      // Discard cached runtime on unexpected crash/timeout so subsequent calls can recover cleanly
      getZ3RuntimeState().runtimePromise = null;
      const msg = err instanceof Error ? err.message : String(err);
      const code = msg.includes('TIMEOUT') ? 'Z3_TIMEOUT_FAIL_CLOSED' : `Z3_EXEC_ERROR:${msg}`;
      return failClosed(code, built.fullScript, Date.now() - t0, runtime.version, runtime.backend);
    } finally {
      try {
        runtime.Z3.del_context(ctx);
      } catch {
        // Ignore cleanup errors if WASM aborted
      }
      unrefNodePthreads(runtime.em);
    }
  });
}

export interface Z3ContextSession {
  evalSmt: (smt2: string) => Promise<string>;
  version: string;
  backend: 'z3_wasm_node' | 'z3_wasm_browser';
}

/**
 * Runs a fresh serialized Z3 5.5.0 SMT-LIB2 context session (shared between route safety,
 * port-entry situation engine, and browser Z3 Optimize arrival planner).
 */
export async function runZ3ContextSession<T>(
  fn: (session: Z3ContextSession) => Promise<T>,
  timeoutMs: number = ROUTE_Z3_DEFAULT_TIMEOUT_MS
): Promise<T> {
  return enqueueZ3(async () => {
    const runtime = await withTimeout(
      loadZ3Runtime(),
      Math.max(timeoutMs, 15000),
      'Z3_LOAD_TIMEOUT'
    );
    const cfg = runtime.Z3.mk_config();
    const ctx = runtime.Z3.mk_context(cfg);
    runtime.Z3.del_config(cfg);
    try {
      const result = await fn({
        evalSmt: (smt2: string) => evalSmtSerialized(runtime, ctx, smt2, timeoutMs),
        version: runtime.version,
        backend: runtime.backend,
      });
      unrefNodePthreads(runtime.em);
      return result;
    } catch (err) {
      if (err instanceof Error && err.message.includes('TIMEOUT')) {
        getZ3RuntimeState().runtimePromise = null;
      }
      throw err;
    } finally {
      try {
        runtime.Z3.del_context(ctx);
      } catch {
        // Ignore cleanup error on aborted WASM runtime
      }
      unrefNodePthreads(runtime.em);
    }
  });
}
