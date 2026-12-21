import {
  evaluateDeterministicQuadCore,
  evaluateOntologyImpactGraph,
  optimizeSpeedAndScheduleHighs,
  proveMaritimeSafetyRules,
  type OntologyImpactReport,
  type QuadCoreEvaluationBundle,
  type QuadCoreEvaluationInput,
  type SpeedCostOptimumReport,
} from './deterministicQuadEngine';
import { getActiveLocale } from '../i18n/activeLocale';
import { serveWorkerAssetRequests } from '../platform/workerWasmAsset';

let workerInstance: Worker | null = null;
const pendingCallbacks = new Map<
  string,
  { resolve: (val: any) => void; reject: (err: any) => void }
>();

function ensureWorker(): Worker | null {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    return null;
  }
  if (!workerInstance) {
    try {
      workerInstance = new Worker(
        new URL('../workers/deterministicCore.worker.ts', import.meta.url),
        { type: 'module' }
      );
      serveWorkerAssetRequests(workerInstance);
      workerInstance.onmessage = (ev) => {
        const { id, ok, result, error } = ev.data || {};
        const entry = pendingCallbacks.get(id);
        if (!entry) return;
        pendingCallbacks.delete(id);
        if (ok) entry.resolve(result);
        else entry.reject(new Error(error || 'Solver error'));
      };
    } catch {
      workerInstance = null;
    }
  }
  return workerInstance;
}

function runOptAndImpactViaWorker(
  w: Worker,
  input: QuadCoreEvaluationInput
): Promise<{ optimization: SpeedCostOptimumReport; impactGraph: OntologyImpactReport }> {
  return new Promise((resolve) => {
    const id = `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const fallbackMain = async () => {
      const optimization = await optimizeSpeedAndScheduleHighs(input);
      const impactGraph = evaluateOntologyImpactGraph(input, optimization);
      resolve({ optimization, impactGraph });
    };
    const timeout = window.setTimeout(() => {
      if (pendingCallbacks.has(id)) {
        pendingCallbacks.delete(id);
        void fallbackMain();
      }
    }, 3200);

    pendingCallbacks.set(id, {
      resolve: (res) => {
        window.clearTimeout(timeout);
        resolve(res);
      },
      reject: () => {
        window.clearTimeout(timeout);
        void fallbackMain();
      },
    });

    // Web Worker kendi modül kopyasını kullanır; arayüz dilini iletmezsek metinler İngilizce kalır.
    w.postMessage({ id, type: 'EVALUATE_OPT_AND_IMPACT', payload: input, locale: getActiveLocale() });
  });
}

export async function runQuadCoreViaWorker(
  input: QuadCoreEvaluationInput
): Promise<QuadCoreEvaluationBundle> {
  const w = ensureWorker();
  if (!w) {
    return evaluateDeterministicQuadCore(input);
  }

  // Z3 WASM loads via `<script src="/wasm/z3-built.js">` on the window context under strict 'self' CSP
  // and executes SMT-LIB2 asynchronously on its own Emscripten pthread worker; run HiGHS in the core worker in parallel.
  const [safety, optAndImpact] = await Promise.all([
    proveMaritimeSafetyRules(input),
    runOptAndImpactViaWorker(w, input),
  ]);
  return {
    safety,
    optimization: optAndImpact.optimization,
    impactGraph: optAndImpact.impactGraph,
  };
}
