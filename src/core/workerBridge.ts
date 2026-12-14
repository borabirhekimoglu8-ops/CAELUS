import {
  evaluateDeterministicQuadCore,
  type QuadCoreEvaluationBundle,
  type QuadCoreEvaluationInput,
} from './deterministicQuadEngine';
import { getActiveLocale } from '../i18n/activeLocale';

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

export async function runQuadCoreViaWorker(
  input: QuadCoreEvaluationInput
): Promise<QuadCoreEvaluationBundle> {
  const w = ensureWorker();
  if (!w) {
    return evaluateDeterministicQuadCore(input);
  }

  return new Promise((resolve) => {
    const id = `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const timeout = window.setTimeout(async () => {
      if (pendingCallbacks.has(id)) {
        pendingCallbacks.delete(id);
        resolve(await evaluateDeterministicQuadCore(input));
      }
    }, 3200);

    pendingCallbacks.set(id, {
      resolve: (res) => {
        window.clearTimeout(timeout);
        resolve(res);
      },
      reject: async () => {
        window.clearTimeout(timeout);
        resolve(await evaluateDeterministicQuadCore(input));
      },
    });

    // Web Worker kendi modül kopyasını kullanır; arayüz dilini iletmezsek metinler İngilizce kalır.
    w.postMessage({ id, type: 'EVALUATE_QUAD_CORE', payload: input, locale: getActiveLocale() });
  });
}
