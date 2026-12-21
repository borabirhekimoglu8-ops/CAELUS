import { describe, expect, it } from 'vitest';
import type { KvNamespaceLike, PagesContext } from '../../functions/api/_shared';
import { GITHUB_RELEASE_BASE, releaseMirrorKey, withReleaseMirror } from '../../functions/api/v1/_release_mirror';
import { SEA_TWIN_ACCURACY_URL, onRequestGet as accuracyGet } from '../../functions/api/v1/sea-twin/accuracy';

function memoryKv(entries: Record<string, string>, failing = false): KvNamespaceLike {
  return {
    async get(key: string) {
      if (failing) throw new Error('kv down');
      const v = entries[key];
      return v === undefined ? null : (new TextEncoder().encode(v).buffer as ArrayBuffer);
    },
    async put() {},
    async delete() {},
  };
}

describe('release mirror key', () => {
  it('maps a release asset URL to files:<tag>/<file>', () => {
    expect(releaseMirrorKey(`${GITHUB_RELEASE_BASE}sea-twin-latest/sea_twin_accuracy.json`)).toBe('files:sea-twin-latest/sea_twin_accuracy.json');
  });

  it('ignores other URLs and odd paths', () => {
    expect(releaseMirrorKey('https://example.com/a.json')).toBeNull();
    expect(releaseMirrorKey(`${GITHUB_RELEASE_BASE}..//x.json`)).toBeNull();
    expect(releaseMirrorKey(`${GITHUB_RELEASE_BASE}tag/sub/x.json`)).toBeNull();
  });
});

describe('withReleaseMirror', () => {
  const url = `${GITHUB_RELEASE_BASE}sea-layers-latest/sea_layers_cyclones.json`;

  it('answers from KV when a mirrored copy exists, without fetching', async () => {
    const f = withReleaseMirror({ CAELUS_FLAGS: memoryKv({ 'files:sea-layers-latest/sea_layers_cyclones.json': '{"v":1}' }) }, async () => {
      throw new Error('must not fetch');
    });
    const res = await f(url);
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Caelus-Source')).toBe('kv-mirror');
    expect(await res.json()).toEqual({ v: 1 });
  });

  it('falls back to the release URL when the key is missing or KV fails', async () => {
    const asked: string[] = [];
    const fetchFn = (async (u: RequestInfo | URL) => {
      asked.push(String(u));
      return new Response('{"from":"release"}');
    }) as typeof fetch;
    expect(await (await withReleaseMirror({ CAELUS_FLAGS: memoryKv({}) }, fetchFn)(url)).json()).toEqual({ from: 'release' });
    expect(await (await withReleaseMirror({ CAELUS_FLAGS: memoryKv({}, true) }, fetchFn)(url)).json()).toEqual({ from: 'release' });
    expect(await (await withReleaseMirror(undefined, fetchFn)(url)).json()).toEqual({ from: 'release' });
    expect(asked).toEqual([url, url, url]);
  });

  it('leaves non-release URLs to the wrapped fetch', async () => {
    let asked = '';
    const f = withReleaseMirror({ CAELUS_FLAGS: memoryKv({}) }, (async (u: RequestInfo | URL) => {
      asked = String(u);
      return new Response('ok');
    }) as typeof fetch);
    await f('https://example.com/x');
    expect(asked).toBe('https://example.com/x');
  });
});

describe('sea twin accuracy reads the KV mirror first', () => {
  it('serves the mirrored summary when the flag is on', async () => {
    const kv = memoryKv({
      'flags:v1': JSON.stringify({ sea_twin_beta: true }),
      'files:sea-twin-latest/sea_twin_accuracy.json': JSON.stringify({ runs: 7, measuredHorizons: {} }),
    });
    const ctx = { request: new Request('https://x.test/api/v1/sea-twin/accuracy?flags=sea_twin_beta'), env: { CAELUS_FLAGS: kv } } as unknown as PagesContext;
    const res = await accuracyGet(ctx, async () => {
      throw new Error('must not fetch');
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, runs: 7, source_url: SEA_TWIN_ACCURACY_URL });
  });
});
