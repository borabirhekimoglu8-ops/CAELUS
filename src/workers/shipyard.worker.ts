/** Builds the ship off the page, so the screen never freezes while it does. */
import { buildShip, shipBuffers, type BuildResult } from '../naval/shipyard';
import type { ShipyardInput } from '../naval/shipyard/types';

declare const self: DedicatedWorkerGlobalScope;

self.onmessage = (e: MessageEvent<ShipyardInput>) => {
  const result: BuildResult = buildShip(e.data);
  self.postMessage(result, result.ok ? shipBuffers(result.ship) : []);
};
