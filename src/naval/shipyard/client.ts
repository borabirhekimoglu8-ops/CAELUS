/** Runs the shipyard in a worker; where workers are missing or fail, on the page itself. Nothing leaves the device. */
import { buildShip, outlineShip, type BuildResult, type OutlineResult } from './index';
import type { PhotoPixels, ShipyardInput } from './types';

type OutlineInput = PhotoPixels & Pick<ShipyardInput, 'waterline'>;
interface Answers {
  build: BuildResult;
  outline: OutlineResult;
}
export type YardJob = { readonly task: 'build'; readonly input: ShipyardInput } | { readonly task: 'outline'; readonly input: OutlineInput };
export type YardAnswer<T extends keyof Answers> = Answers[T];

type WorkerLike = Pick<Worker, 'postMessage' | 'terminate' | 'onmessage' | 'onerror'>;

const startWorker = (): WorkerLike =>
  new Worker(new URL('../../workers/shipyard.worker.ts', import.meta.url), { type: 'module' });

/**
 * Persistent pre-warmed worker in real browser sessions so once Fleet Studio loads,
 * subsequent offline `outline` and `build` jobs never fetch the worker script over the network.
 */
let sharedWorker: WorkerLike | null = null;
let sharedWorkerBroken = false;
let workerTurn: Promise<void> = Promise.resolve();

function acquireSharedWorker(): WorkerLike | null {
  if (sharedWorkerBroken) return null;
  if (sharedWorker) return sharedWorker;
  if (typeof Worker === 'undefined' || typeof window === 'undefined') return null;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent ?? '')) return null;
  try {
    sharedWorker = startWorker();
    return sharedWorker;
  } catch {
    sharedWorkerBroken = true;
    return null;
  }
}

// Pre-warm as soon as the Fleet Studio bundle loads in a browser tab.
acquireSharedWorker();

/** Lets the page paint its "building" line before the work takes the thread. */
const onPage = <R,>(work: () => R): Promise<R> =>
  new Promise((resolve, reject) => {
    setTimeout(() => {
      try {
        resolve(work());
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    }, 30);
  });

async function inCustomWorker<R>(job: YardJob, start: () => WorkerLike, signal?: AbortSignal): Promise<R> {
  const worker = start();
  try {
    return await new Promise<R>((resolve, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
      worker.onmessage = (e: MessageEvent<R>) => resolve(e.data);
      worker.onerror = () => reject(new Error('shipyard worker failed'));
      worker.postMessage(job);
    });
  } finally {
    worker.terminate();
  }
}

function inSharedWorker<R>(job: YardJob, signal?: AbortSignal): Promise<R> {
  const worker = acquireSharedWorker();
  if (!worker) return Promise.reject(new Error('shipyard worker unavailable'));

  return new Promise<R>((resolveCaller, rejectCaller) => {
    let callerDone = false;
    const onAbort = () => {
      if (callerDone) return;
      callerDone = true;
      rejectCaller(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
    };
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });

    workerTurn = workerTurn.then(
      () =>
        new Promise<void>((releaseTurn) => {
          if (signal?.aborted) {
            signal.removeEventListener('abort', onAbort);
            releaseTurn();
            return;
          }
          if (sharedWorkerBroken || !sharedWorker) {
            signal?.removeEventListener('abort', onAbort);
            if (!callerDone) {
              callerDone = true;
              rejectCaller(new Error('shipyard worker failed'));
            }
            releaseTurn();
            return;
          }
          const active = sharedWorker;
          active.onmessage = (e: MessageEvent<R>) => {
            signal?.removeEventListener('abort', onAbort);
            if (!callerDone) {
              callerDone = true;
              resolveCaller(e.data);
            }
            releaseTurn();
          };
          active.onerror = () => {
            signal?.removeEventListener('abort', onAbort);
            sharedWorkerBroken = true;
            try {
              active.terminate();
            } catch {
              // ignore
            }
            sharedWorker = null;
            if (!callerDone) {
              callerDone = true;
              rejectCaller(new Error('shipyard worker failed'));
            }
            releaseTurn();
          };
          active.postMessage(job);
        }),
    );
  });
}

export async function buildShipOffPage(input: ShipyardInput, start?: () => WorkerLike): Promise<BuildResult> {
  try {
    return start ? await inCustomWorker({ task: 'build', input }, start) : await inSharedWorker({ task: 'build', input });
  } catch {
    return onPage(() => buildShip(input));
  }
}

/** Rejects when `signal` aborts, which it does as soon as the line moves again. */
export async function outlineShipOffPage(input: OutlineInput, signal: AbortSignal, start?: () => WorkerLike): Promise<OutlineResult> {
  try {
    return start
      ? await inCustomWorker({ task: 'outline', input }, start, signal)
      : await inSharedWorker({ task: 'outline', input }, signal);
  } catch (error) {
    if (signal.aborted) throw error;
    return onPage(() => outlineShip(input));
  }
}
