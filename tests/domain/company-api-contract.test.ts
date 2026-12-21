import { afterEach, describe, expect, it, vi } from 'vitest';
import { CompanyApiError, companyApi } from '../../src/data/companyApi';

// Prompt 18.2: the browser client refuses a reply that does not match the shared contract.
describe('company API client checks replies against the contract', () => {
  afterEach(() => vi.unstubAllGlobals());

  const reply = (body: unknown) =>
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })));

  it('passes a reply that matches', async () => {
    reply({ ok: true, members: [{ user_id: 'user1', email: 'a@x.dev', display_name: 'A', role: 'viewer', created_at: '2026-12-20', ships: [] }] });
    const r = await companyApi.members('comp1');
    expect(r.members[0].email).toBe('a@x.dev');
  });

  it('throws CONTRACT_MISMATCH for an unknown role or a missing ships list', async () => {
    reply({ ok: true, members: [{ user_id: 'user1', email: 'a@x.dev', display_name: 'A', role: 'captain', created_at: '2026-12-20' }] });
    await expect(companyApi.members('comp1')).rejects.toMatchObject({ code: 'CONTRACT_MISMATCH' });
    await expect(companyApi.members('comp1')).rejects.toBeInstanceOf(CompanyApiError);
  });
});
