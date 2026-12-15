/**
 * CAELUS Receiver Network AIS Provider interface (reserved for Task 08).
 *
 * Returns an empty list cleanly until community receiver ingestion is deployed; never fabricates data.
 */

import type { AisPosition, AisProvider, AisQuery, BBox } from './types';

export function createCaelusNetworkProvider(): AisProvider {
  return {
    id: 'caelus-network',
    covers(_bbox: BBox): boolean {
      return false;
    },
    async fetchPositions(_q: AisQuery, _signal: AbortSignal): Promise<AisPosition[]> {
      return [];
    },
  };
}
