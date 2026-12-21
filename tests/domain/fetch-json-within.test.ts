import { describe, expect, it, vi } from 'vitest';
import { fetchJsonWithin } from '../../src/data/fetchJsonWithin';

const never: typeof fetch = (_url, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  });

describe('fetchJsonWithin', () => {
  it('answers null once the time is up, so one slow source does not hold the page', async () => {
    vi.useFakeTimers();
    const p = fetchJsonWithin('/slow', 3500, undefined, never);
    await vi.advanceTimersByTimeAsync(3500);
    await expect(p).resolves.toBeNull();
    vi.useRealTimers();
  });

  it('stops when the page aborts', async () => {
    const parent = new AbortController();
    const p = fetchJsonWithin('/slow', 60_000, parent.signal, never);
    parent.abort();
    await expect(p).resolves.toBeNull();
  });

  it('returns the JSON of a source that answers in time, and null for an error status', async () => {
    const ok: typeof fetch = async () => new Response(JSON.stringify({ a: 1 }), { status: 200 });
    const bad: typeof fetch = async () => new Response('x', { status: 503 });
    await expect(fetchJsonWithin('/ok', 1000, undefined, ok)).resolves.toEqual({ a: 1 });
    await expect(fetchJsonWithin('/bad', 1000, undefined, bad)).resolves.toBeNull();
  });
});
