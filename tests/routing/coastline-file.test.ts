import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MaritimePort } from '../../src/data/portsRegistry';

const file = new Uint8Array(readFileSync('public/geo/coast-pack.json'));
const answer = (ok: boolean) => (ok ? new Response(file) : new Response('', { status: 503 }));

// A fresh copy of the modules: tests/setup.ts has already handed the coastline to the shared one.
beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

describe('the coastline is read from the site on the first route', () => {
  it('gives no coastline before it is read, and tries again after a failed read', async () => {
    const answers = [false, true];
    const fetchMock = vi.fn(async () => answer(answers.shift()!));
    vi.stubGlobal('fetch', fetchMock);
    const { coastline, hasCoastline, readCoastline } = await import('../../src/domain/coast/coastline');

    expect(() => coastline()).toThrow('COASTLINE_NOT_READ');
    await expect(readCoastline()).rejects.toThrow('COASTLINE_HTTP_503');
    expect(hasCoastline()).toBe(false);

    await Promise.all([readCoastline(), readCoastline()]);
    await readCoastline();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(coastline().onLand([26.8, 37.75])).toBe(true); // Samos
    expect(coastline().onLand([25.5, 38.5])).toBe(false); // the open Aegean
  });

  it('hands the coastline to the route worker before the first question, once', async () => {
    const sent: Array<Record<string, unknown>> = [];
    class RouteWorker {
      onmessage: ((ev: { data: unknown }) => void) | null = null;
      postMessage(message: Record<string, unknown>): void {
        sent.push(message);
        if ('id' in message) queueMicrotask(() => this.onmessage?.({ data: { id: message.id, ok: true, result: { distanceNm: 1 } } }));
      }
    }
    const answers = [false, true];
    const fetchMock = vi.fn(async () => answer(answers.shift()!));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('Worker', RouteWorker);
    vi.stubGlobal('navigator', { userAgent: 'browser' });
    const { computeMaritimeSeaRouteAsync, seaDistanceNmAsync } = await import('../../src/routing/seaRouteWorkerBridge');
    const port = (unlocode: string) => ({ unlocode, maxDepthMeters: null, maxLoaMeters: null }) as unknown as MaritimePort;

    // Without the coastline nothing is asked: the route could not be checked.
    await expect(computeMaritimeSeaRouteAsync(port('GRSMI'), port('GRVOL'))).rejects.toThrow('COASTLINE_HTTP_503');
    expect(sent).toEqual([]);

    await seaDistanceNmAsync([26.9, 37.8], [22.9, 39.3]);
    await computeMaritimeSeaRouteAsync(port('GRSMI'), port('GRVOL'));
    expect(sent.map((m) => ('coast' in m ? 'coast' : 'question'))).toEqual(['coast', 'question', 'question']);
    expect((sent[0].coast as ArrayBuffer).byteLength).toBe(file.byteLength);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
