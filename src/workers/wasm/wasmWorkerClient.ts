import {
  runMonteCarloRisk,
  type MonteCarloInput,
  type MonteCarloResult,
} from './montecarlo.worker';
import {
  runCompoundShock,
  type CompoundShockInput,
  type CompoundShockResult,
} from './compound-shock.worker';
import {
  respondToPriceCut,
  solveSlotGame,
  type MarketModel,
  type OperatorProfile,
  type PriceCutResponse,
  type SlotGameResult,
} from './nash-gametheory.worker';
import {
  solveFleetAssignment,
  type FleetMilpInput,
  type FleetMilpResult,
} from './highs-fleet-milp.worker';
import {
  runCompoundShockMonteCarlo,
  type CompoundShockInput as FinanceCompoundShockInput,
  type MonteCarloResult as FinanceMonteCarloResult,
} from '../../engines/finance/compoundShock';
import { serveWorkerAssetRequests } from '../../platform/workerWasmAsset';
import type { WorkerRequest, WorkerResponse } from './worker-rpc';

type WorkerSlotKey = 'montecarlo' | 'compound' | 'nash' | 'milp';

interface WorkerChannel {
  worker: Worker;
  pending: Map<string, { resolve: (v: unknown) => void; reject: (e: unknown) => void; timer: number }>;
}

const channels = new Map<WorkerSlotKey, WorkerChannel>();

function canUseWebWorkers(): boolean {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') return false;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '')) return false;
  return true;
}

function createWorkerInstance(slot: WorkerSlotKey): Worker {
  switch (slot) {
    case 'montecarlo':
      return new Worker(new URL('./montecarlo.worker.ts', import.meta.url), { type: 'module' });
    case 'compound':
      return new Worker(new URL('./compound-shock.worker.ts', import.meta.url), { type: 'module' });
    case 'nash':
      return new Worker(new URL('./nash-gametheory.worker.ts', import.meta.url), { type: 'module' });
    case 'milp':
      return new Worker(new URL('./highs-fleet-milp.worker.ts', import.meta.url), { type: 'module' });
  }
}

function getChannel(slot: WorkerSlotKey): WorkerChannel | null {
  if (!canUseWebWorkers()) return null;
  const existing = channels.get(slot);
  if (existing) return existing;

  try {
    const worker = createWorkerInstance(slot);
    serveWorkerAssetRequests(worker);
    const pending = new Map<
      string,
      { resolve: (v: unknown) => void; reject: (e: unknown) => void; timer: number }
    >();

    worker.onmessage = (ev: MessageEvent<WorkerResponse<unknown>>) => {
      const msg = ev.data;
      if (!msg || typeof msg.id !== 'string') return;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      window.clearTimeout(entry.timer);
      if (msg.ok) {
        entry.resolve(msg.result);
      } else {
        entry.reject(new Error(msg.error));
      }
    };

    worker.onerror = () => {
      for (const [reqId, entry] of pending.entries()) {
        pending.delete(reqId);
        window.clearTimeout(entry.timer);
        entry.reject(new Error(`Worker failure on ${slot}`));
      }
      channels.delete(slot);
      worker.terminate();
    };

    const channel: WorkerChannel = { worker, pending };
    channels.set(slot, channel);
    return channel;
  } catch {
    return null;
  }
}

async function callWorkerRpc<TType extends string, TPayload, TResult>(
  slot: WorkerSlotKey,
  type: TType,
  payload: TPayload,
  fallback: () => TResult | Promise<TResult>,
  timeoutMs = 15_000
): Promise<TResult> {
  const ch = getChannel(slot);
  if (!ch) {
    return fallback();
  }

  const id = `${slot}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    return await new Promise<TResult>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        if (ch.pending.delete(id)) {
          reject(new Error(`Worker RPC timeout: ${slot}.${type}`));
        }
      }, timeoutMs);
      ch.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
        timer,
      });
      const req: WorkerRequest<TType, TPayload> = { id, type, payload };
      ch.worker.postMessage(req);
    });
  } catch {
    return fallback();
  }
}

export async function runMonteCarloRiskWorker(input: MonteCarloInput): Promise<MonteCarloResult> {
  const res = await callWorkerRpc<
    'RUN_MONTE_CARLO',
    MonteCarloInput,
    Omit<MonteCarloResult, 'profits'> & { profitsLength?: number }
  >('montecarlo', 'RUN_MONTE_CARLO', input, () => runMonteCarloRisk(input));
  return {
    ...res,
    profits:
      res && 'profits' in res && (res as MonteCarloResult).profits instanceof Float64Array
        ? (res as MonteCarloResult).profits
        : new Float64Array(res.profitsLength ?? 0),
  };
}

export async function runCompoundShockWorker(input: CompoundShockInput): Promise<CompoundShockResult> {
  return callWorkerRpc<'RUN_COMPOUND_SHOCK', CompoundShockInput, CompoundShockResult>(
    'compound',
    'RUN_COMPOUND_SHOCK',
    input,
    () => runCompoundShock(input)
  );
}

export async function runFinanceMonteCarloWorker(
  input: FinanceCompoundShockInput
): Promise<FinanceMonteCarloResult> {
  return callWorkerRpc<
    'RUN_FINANCE_MONTE_CARLO',
    FinanceCompoundShockInput,
    FinanceMonteCarloResult
  >('compound', 'RUN_FINANCE_MONTE_CARLO', input, () => runCompoundShockMonteCarlo(input));
}

export async function solveSlotGameWorker(
  us: OperatorProfile,
  rival: OperatorProfile,
  market: MarketModel
): Promise<SlotGameResult> {
  return callWorkerRpc<
    'SOLVE_SLOT_GAME',
    { us: OperatorProfile; rival: OperatorProfile; market: MarketModel },
    SlotGameResult
  >('nash', 'SOLVE_SLOT_GAME', { us, rival, market }, () => solveSlotGame(us, rival, market));
}

export async function respondToPriceCutWorker(
  us: OperatorProfile,
  rival: OperatorProfile,
  market: MarketModel,
  sailingsUs: number,
  sailingsRival: number,
  rivalNewPriceEur: number
): Promise<PriceCutResponse> {
  return callWorkerRpc<
    'PRICE_CUT_RESPONSE',
    {
      us: OperatorProfile;
      rival: OperatorProfile;
      market: MarketModel;
      sailingsUs: number;
      sailingsRival: number;
      rivalNewPriceEur: number;
    },
    PriceCutResponse
  >(
    'nash',
    'PRICE_CUT_RESPONSE',
    { us, rival, market, sailingsUs, sailingsRival, rivalNewPriceEur },
    () => respondToPriceCut(us, rival, market, sailingsUs, sailingsRival, rivalNewPriceEur)
  );
}

export async function solveFleetAssignmentWorker(
  input: FleetMilpInput
): Promise<FleetMilpResult> {
  return callWorkerRpc<'SOLVE_FLEET_MILP', FleetMilpInput, FleetMilpResult>(
    'milp',
    'SOLVE_FLEET_MILP',
    input,
    () => solveFleetAssignment(input),
    30_000
  );
}
