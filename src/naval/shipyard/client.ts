/** Builds a ship in a worker; where workers are missing or fail, on the page itself. Nothing leaves the device. */
import { buildShip, type BuildResult } from './index';
import type { ShipyardInput } from './types';

type WorkerLike = Pick<Worker, 'postMessage' | 'terminate' | 'onmessage' | 'onerror'>;

const startWorker = (): WorkerLike =>
  new Worker(new URL('../../workers/shipyard.worker.ts', import.meta.url), { type: 'module' });

/** Lets the page paint its "building" line before the work takes the thread. */
const onPage = (input: ShipyardInput): Promise<BuildResult> =>
  new Promise((resolve, reject) => {
    setTimeout(() => {
      try {
        resolve(buildShip(input));
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    }, 30);
  });

export async function buildShipOffPage(input: ShipyardInput, start: () => WorkerLike = startWorker): Promise<BuildResult> {
  let worker: WorkerLike;
  try {
    worker = start();
  } catch {
    return onPage(input);
  }
  try {
    return await new Promise<BuildResult>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<BuildResult>) => resolve(e.data);
      worker.onerror = () => reject(new Error('shipyard worker failed'));
      worker.postMessage(input);
    });
  } catch {
    return onPage(input);
  } finally {
    worker.terminate();
  }
}
