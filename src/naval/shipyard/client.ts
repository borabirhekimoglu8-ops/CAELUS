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

async function inWorker<R>(job: YardJob, start: () => WorkerLike, signal?: AbortSignal): Promise<R> {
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

export async function buildShipOffPage(input: ShipyardInput, start = startWorker): Promise<BuildResult> {
  try {
    return await inWorker({ task: 'build', input }, start);
  } catch {
    return onPage(() => buildShip(input));
  }
}

/** Rejects when `signal` aborts, which it does as soon as the line moves again. */
export async function outlineShipOffPage(input: OutlineInput, signal: AbortSignal, start = startWorker): Promise<OutlineResult> {
  try {
    return await inWorker({ task: 'outline', input }, start, signal);
  } catch (error) {
    if (signal.aborted) throw error;
    return onPage(() => outlineShip(input));
  }
}
