import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain ESM script without types
import { CONTRACTS, runOne } from '../../scripts/source-contracts.mjs';

const dnsError = () => Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
const weather = () => CONTRACTS.find((c: { id: string }) => c.id === 'caelus-weather');

describe('source contracts: the weather machine that is not set up', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is skipped, not failed, when there is no token and the host does not exist', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(dnsError()));
    const result = await runOne({ ...weather(), optionalHost: true });
    expect(result.status).toBe('skipped');
    expect(result.problems).toEqual(['not set up: host name does not exist']);
  });

  it('fails on the same error once it is configured', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(dnsError()));
    expect((await runOne({ ...weather(), optionalHost: false })).status).toBe('failed');
  });

  it('still fails when the host exists but answers badly', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 502 })));
    expect((await runOne({ ...weather(), optionalHost: true })).status).toBe('failed');
  });

  it('is the only source allowed to be absent', () => {
    expect(CONTRACTS.filter((c: { optionalHost?: boolean }) => c.optionalHost !== undefined).map((c: { id: string }) => c.id)).toEqual(['caelus-weather']);
  });
});
