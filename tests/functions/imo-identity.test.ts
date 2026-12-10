import { describe, expect, it, vi } from 'vitest';
import { onRequestGet } from '../../functions/api/v1/fleet/imo/[imo]/identity';

const ctx = (imo: string) => ({ request: new Request(`https://x/api/v1/fleet/imo/${imo}/identity`), env: {}, params: { imo } }) as never;

describe('IMO identity endpoint', () => {
  it('rejects a bad check digit', async () => {
    const res = await onRequestGet(ctx('1234568'));
    expect(res.status).toBe(422);
  });

  it('returns nulls, never invented values, when no source knows the IMO', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ results: { bindings: [] } }), { status: 200 }));
    const res = await onRequestGet(ctx('9074729'));
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.ok).toBe(true);
    expect(body.found).toBe(false);
    expect(body.name).toBeNull();
    expect(body.loaMm).toBeNull();
    vi.unstubAllGlobals();
  });
});
