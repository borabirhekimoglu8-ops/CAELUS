import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchPortSea, seaAreaOf } from '../../src/world/data/portSea';
import { portView } from '../../src/world/data/portShape';

const port = (unlocode: string, lat: number, lon: number) => portView({ unlocode, lat, lon });

describe('waiting ships and weather window at a port', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('finds the measured area of the three drawn harbours and none elsewhere', () => {
    expect(seaAreaOf(port('NLRTM', 51.92, 4.48))?.id).toBe('rotterdam_approaches');
    expect(seaAreaOf(port('SGSIN', 1.28, 103.85))?.id).toBe('singapore_malacca');
    expect(seaAreaOf(port('USHOU', 29.75, -95.35))?.id).toBe('houston_ship_channel');
    expect(seaAreaOf(port('BRSSZ', -23.95, -46.33))).toBeNull();
  });

  it('says nothing was read when the measurements are not there', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: false, error: 'NOT_MEASURED_YET' }), { status: 503 }));
    await expect(fetchPortSea('gibraltar', new AbortController().signal)).resolves.toEqual({ queue: null, window: null });
  });
});
