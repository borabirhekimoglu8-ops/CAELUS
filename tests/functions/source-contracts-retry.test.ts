import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain ESM script without types
import { runAll } from '../../scripts/source-contracts.mjs';

const source = { id: 's', name: 'S', url: 'https://example.org', check: (b: { ok?: boolean }) => (b.ok ? [] : ['ok missing']) };
const good = () => new Response('{"ok":true}');
const down = () => new Response('', { status: 502 });

describe('source contracts: a source that does not answer', () => {
  const fetchMock = vi.fn();
  const sleep = vi.fn(async () => undefined);
  const run = async () => (await runAll([source], { sleep }))[0];

  beforeEach(() => {
    fetchMock.mockReset();
    sleep.mockClear();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('passes after a short hiccup and says so', async () => {
    fetchMock.mockResolvedValueOnce(down()).mockResolvedValueOnce(good());
    const r = await run();
    expect(r.status).toBe('ok');
    expect(r.problems).toEqual(['answered on try 2, first try: HTTP 502']);
  });

  it('fails when the outage lasts', async () => {
    fetchMock.mockImplementation(async () => down());
    const r = await run();
    expect(r.status).toBe('failed');
    expect(r.problems).toEqual(['HTTP 502', '3 tries']);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['a changed shape', () => new Response('{}')],
    ['an answer that is not JSON', () => new Response('<html>')],
    ['a removed address', () => new Response('', { status: 404 })],
  ])('fails at once on %s', async (_name, answer) => {
    fetchMock.mockImplementation(async () => answer());
    expect((await run()).status).toBe('failed');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
