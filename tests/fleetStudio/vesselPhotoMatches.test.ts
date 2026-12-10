import { describe, expect, it, vi } from 'vitest';
import { enqueueVesselPhoto } from '../../src/views/FleetStudio/useVesselPhotoMatches';

describe('vessel photo match queue', () => {
  it('runs at most 3 agent calls at once and dedupes by IMO', async () => {
    let inflight = 0;
    let peak = 0;
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(url);
      inflight += 1;
      peak = Math.max(peak, inflight);
      await new Promise((r) => setTimeout(r, 10));
      inflight -= 1;
      return { ok: true, json: async () => ({ ok: true, verified: [] }) };
    });
    const imos = ['9753193', '9208679', '9161560', '9074729', '9232412'];
    for (const i of imos) enqueueVesselPhoto(i, 'X');
    enqueueVesselPhoto('9753193', 'X');
    await new Promise((r) => setTimeout(r, 120));
    expect(calls).toHaveLength(5);
    expect(peak).toBeLessThanOrEqual(3);
    vi.unstubAllGlobals();
  });
});
