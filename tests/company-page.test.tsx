import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAELUS_FLAGS } from '../src/domain/flags/featureFlags';
import { I18nProvider } from '../src/i18n';
import { CompanyPage } from '../src/screens/horizon/CompanyPage';
import { companyAnswer, MEMBERS } from './e2e/companyFixture';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
let sent: { method: string; path: string; body: unknown }[];

const show = (fixture: Parameters<typeof companyAnswer>[1] & { answers?: Record<string, [number, unknown]> } = {}) => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).split('?')[0];
    const method = init?.method ?? 'GET';
    if (method !== 'GET') sent.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const said = fixture.answers?.[`${method} ${path}`];
    if (said) return json(said[1], said[0]);
    const answer = method === 'GET' ? companyAnswer(path, fixture) : { members: MEMBERS, invites: [] };
    return answer ? json(answer) : json({ ok: false, error: 'NOT_FOUND' }, 404);
  }));
  render(<I18nProvider initialLocale="tr"><CompanyPage place={null} flags={{ ...DEFAULT_CAELUS_FLAGS, fleet_drafts: false, public_showcase: false }} onBack={vi.fn()} /></I18nProvider>);
};
const title = () => screen.getByTestId('work-page-title');
const press = (id: string) => fireEvent.click(screen.getByTestId(id));
const write = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });

beforeEach(() => {
  sent = [];
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('company page', () => {
  it('signs in with the email and password typed, and says what is wrong in words', async () => {
    show({ signedIn: false, answers: { 'POST /api/v1/auth/login': [401, { ok: false, error: 'WRONG_EMAIL_OR_PASSWORD' }] } });
    write(await screen.findByTestId('company-auth-email').then(() => 'company-auth-email'), 'owner@shipping.test');
    write('company-auth-password', 'not-a-real-one');
    fireEvent.submit(screen.getByTestId('company-auth-form'));
    await waitFor(() => expect(screen.getByTestId('company-workspace-error')).toHaveTextContent('E-posta ya da parola yanlış.'));
    expect(sent).toEqual([{ method: 'POST', path: '/api/v1/auth/login', body: { email: 'owner@shipping.test', password: 'not-a-real-one' } }]);
    press('company-auth-tab-register');
    expect(screen.queryByTestId('company-workspace-error')).toBeNull();
    expect(screen.getByTestId('company-auth-password')).toHaveAttribute('minlength', '10');
  });

  it('opens a company by its name alone, or joins one with a code', async () => {
    show({ member: false, answers: { 'POST /api/v1/invites/accept': [400, { ok: false, error: 'INVITE_NOT_VALID' }], 'POST /api/v1/companies': [200, { company: { id: 'cmp_1', legal_name: 'New Line' }, role: 'owner' }] } });
    await waitFor(() => expect(title()).toHaveTextContent('Şirketinizi açın'));
    press('company-start-code');
    write('company-join-code', ' CAE-TEST ');
    fireEvent.submit(screen.getByTestId('company-join-form'));
    await waitFor(() => expect(screen.getByTestId('company-workspace-error')).toHaveTextContent('Davet kodu yanlış'));
    expect(sent.at(-1)!.body).toEqual({ code: 'CAE-TEST' });
    press('company-start-new');
    write('company-field-legal_name', 'New Line');
    fireEvent.submit(screen.getByTestId('company-create-form'));
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ path: '/api/v1/companies', body: { legal_name: 'New Line' } }));
  });

  it('leads with the company and what its profile lacks, counting only what was entered', async () => {
    show();
    await waitFor(() => expect(title()).toHaveTextContent('Test Shipping'));
    await waitFor(() => expect(screen.getByTestId('company-lead')).toHaveTextContent('2 geminin sertifikaları'));
    const fleet = screen.getByTestId('company-fleet-showcase');
    expect(fleet).toHaveTextContent('5.000 t');
    expect(fleet).toHaveTextContent('2 geminin 1 tanesinde girilmiş');
    expect(within(fleet).getAllByText('bilinmiyor').length).toBeGreaterThan(1);
  });

  it('saves the profile, leaves an unchosen colour unchosen and names the fields that were refused', async () => {
    show({ answers: { 'PATCH /api/v1/companies/cmp_1': [422, { ok: false, error: 'VALIDATION_FAILED', errors: { website: 'bad' } }] } });
    await screen.findByTestId('company-edit-form');
    expect(screen.getByTestId('company-edit-form-submit')).toBeDisabled();
    write('company-field-website', 'https://shipping.test');
    fireEvent.submit(screen.getByTestId('company-edit-form'));
    await waitFor(() => expect(screen.getByTestId('company-workspace-error')).toHaveTextContent('Şu alanlara yeniden bakın: Web adresi'));
    expect(sent.at(-1)!.body).toMatchObject({ legal_name: 'Test Shipping', website: 'https://shipping.test', brand_color: '' });
    // What was typed stays to be put right.
    expect(screen.getByTestId('company-field-website')).toHaveValue('https://shipping.test');
  });

  it('gives a role and ships, asks twice before removing someone, and invites', async () => {
    show({ answers: { 'POST /api/v1/companies/cmp_1/invites': [200, { invite: { id: 'inv_2', code: 'CAE-TEST-CODE', role: 'viewer', note: null, expires_at: '2027-01-05T00:00:00Z' } }] } });
    await screen.findByTestId('company-member-role-fleet@shipping.test');
    write('company-member-role-fleet@shipping.test', 'viewer');
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ method: 'PATCH', path: '/api/v1/companies/cmp_1/members/usr_2', body: { role: 'viewer' } }));
    fireEvent.click(await screen.findByTestId('company-assign-fleet@shipping.test-9000003'));
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ method: 'PUT', body: { ship_ids: ['shp_1', 'shp_2'] } }));
    const before = sent.length;
    press('company-member-remove-fleet@shipping.test');
    expect(screen.getByTestId('company-member-remove-fleet@shipping.test')).toHaveTextContent('Emin misiniz?');
    expect(sent).toHaveLength(before);
    press('company-member-remove-fleet@shipping.test');
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ method: 'DELETE', path: '/api/v1/companies/cmp_1/members/usr_2' }));
    write('company-invite-role', 'viewer');
    press('company-invite-create');
    expect(await screen.findByTestId('company-invite-code')).toHaveTextContent('CAE-TEST-CODE');
    press('company-logout-btn');
    await waitFor(() => expect(title()).toHaveTextContent('Filonuz ekibinizle'));
  });

  it('lets a viewer look and leave, and nothing else', async () => {
    show({ role: 'viewer' });
    await screen.findByTestId('company-member-owner@shipping.test');
    expect(screen.queryByTestId('company-edit-form')).toBeNull();
    expect(screen.queryByTestId('company-invites')).toBeNull();
    expect(screen.queryByTestId('company-member-remove-fleet@shipping.test')).toBeNull();
    expect(screen.getByTestId('company-member-remove-owner@shipping.test')).toHaveTextContent('Şirketten ayrıl');
  });
});
