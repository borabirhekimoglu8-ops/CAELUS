import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../src/i18n';
import { NegotiationRoomPanel } from '../src/components/marketplace/NegotiationRoomPanel';
import { handleNegotiationApi } from '../functions/api/v1/negotiation/router';
import { ensureMarketplaceSchema } from '../functions/api/v1/marketplace/_schema';
import { createD1 } from './helpers/d1Sqlite';

afterEach(() => {
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe('K7 Phase 9 — NegotiationRoomPanel React UI against real Edge Router + SQLite D1', () => {
  it('creates room with private ceiling, copies single-use invite link, joins as Party B, enforces private limit block in UI, and locks on dual SHA-256 confirmation', async () => {
    const db = createD1();
    await ensureMarketplaceSchema(db);
    const env = { DB: db };

    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const rawUrl = String(input);
      const fullUrl = rawUrl.startsWith('http') ? rawUrl : `https://app.caelusmaritime.dev${rawUrl}`;
      const pathname = new URL(fullUrl).pathname;
      const req = new Request(fullUrl, {
        method: init?.method ?? 'GET',
        headers: {
          Origin: 'https://app.caelusmaritime.dev',
          ...(init?.headers as Record<string, string> | undefined),
        },
        body: init?.body as BodyInit | undefined,
      });
      const resp = await handleNegotiationApi(req, env as never, pathname);
      if (!resp) return new Response(JSON.stringify({ ok: false }), { status: 404 });
      return resp;
    });

    const writeText = vi.fn(async () => undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    // 1. Render Party A panel
    const viewA = render(
      <I18nProvider initialLocale="en">
        <NegotiationRoomPanel initialUnlocode="NLRTM" />
      </I18nProvider>
    );

    fireEvent.change(screen.getByTestId('neg-party-a-name'), { target: { value: 'North Sea Bulk B.V.' } });
    fireEvent.change(screen.getByTestId('neg-vessel-imo'), { target: { value: '9778791' } });
    fireEvent.change(screen.getByTestId('neg-vessel-name'), { target: { value: 'NORTHERN HORIZON' } });
    fireEvent.change(screen.getByTestId('neg-own-max-total'), { target: { value: '14000' } });
    fireEvent.click(screen.getByTestId('neg-create-room-btn'));

    const inviteUrlInput = (await screen.findByTestId('neg-invite-url')) as HTMLInputElement;
    expect(inviteUrlInput.value).toContain('negotiation_invite=neg_inv_');
    const inviteToken = new URLSearchParams(inviteUrlInput.value.split('?')[1]).get('negotiation_invite')!;

    fireEvent.click(screen.getByTestId('neg-copy-invite-btn'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(inviteUrlInput.value));

    const partyASessionRaw = window.sessionStorage.getItem('caelus.negotiation.active_session.v1')!;
    viewA.unmount();
    window.sessionStorage.clear();

    // 2. Render Party B panel using the accountless single-use invite token
    const viewB = render(
      <I18nProvider initialLocale="en">
        <NegotiationRoomPanel initialInviteToken={inviteToken} />
      </I18nProvider>
    );

    fireEvent.change(screen.getByTestId('neg-party-b-name'), { target: { value: 'Europoort Maritime Agency' } });
    fireEvent.change(screen.getByTestId('neg-claim-min-total'), { target: { value: '13000' } });
    fireEvent.click(screen.getByTestId('neg-claim-invite-btn'));

    await screen.findByTestId('negotiation-active-room');
    // Party A's secret 14000 ceiling must NOT exist anywhere in Party B's DOM
    expect(document.body.textContent).not.toContain('14000');

    // Party B submits a $14,500 offer (above Party A's secret $14,000 ceiling)
    fireEvent.change(screen.getByTestId('neg-offer-eta'), { target: { value: '2026-12-28T10:00:00Z' } });
    fireEvent.change(screen.getByTestId('neg-offer-days'), { target: { value: '2' } });
    fireEvent.change(screen.getByTestId('neg-line-amount-0'), { target: { value: '12500' } });
    fireEvent.change(screen.getByTestId('neg-line-amount-1'), { target: { value: '2000' } });
    fireEvent.click(screen.getByTestId('neg-submit-offer-btn'));

    await screen.findByTestId('neg-canonical-sha256');
    // Party B's own floor ($13,000) passes, so Party B can confirm first
    fireEvent.click(screen.getByTestId('negotiation-confirm-hash-btn'));
    await waitFor(() =>
      expect(screen.getByTestId('neg-confirm-status-b')).toHaveTextContent('Party B Confirmed SHA-256')
    );

    const partyBSessionRaw = window.sessionStorage.getItem('caelus.negotiation.active_session.v1')!;
    viewB.unmount();

    // 3. Party A reloads their room -> code gate blocks confirmation because $14,500 > $14,000!
    window.sessionStorage.setItem('caelus.negotiation.active_session.v1', partyASessionRaw);
    const viewA2 = render(
      <I18nProvider initialLocale="en">
        <NegotiationRoomPanel />
      </I18nProvider>
    );

    const verdictEl = await screen.findByTestId('neg-own-limit-verdict');
    expect(verdictEl).toHaveAttribute('data-within-limits', 'false');
    // Gold confirmation button MUST NOT be rendered while own limit is violated
    expect(screen.queryByTestId('negotiation-confirm-hash-btn')).toBeNull();

    // Party A posts a counter-offer at $13,600 (within both $13,000..$14,000) and confirms SHA-256
    fireEvent.change(screen.getByTestId('neg-offer-eta'), { target: { value: '2026-12-28T10:00:00Z' } });
    fireEvent.change(screen.getByTestId('neg-offer-days'), { target: { value: '2' } });
    fireEvent.change(screen.getByTestId('neg-line-amount-0'), { target: { value: '11600' } });
    fireEvent.change(screen.getByTestId('neg-line-amount-1'), { target: { value: '2000' } });
    fireEvent.click(screen.getByTestId('neg-submit-offer-btn'));

    await waitFor(() =>
      expect(screen.getByTestId('neg-own-limit-verdict')).toHaveAttribute('data-within-limits', 'true')
    );
    const confirmBtnA = await screen.findByTestId('negotiation-confirm-hash-btn');
    fireEvent.click(confirmBtnA);
    await waitFor(() =>
      expect(screen.getByTestId('neg-confirm-status-a')).toHaveTextContent('Party A Confirmed SHA-256')
    );
    expect(screen.queryByTestId('neg-locked-binding-banner')).toBeNull();
    viewA2.unmount();

    // 4. Party B reloads room and confirms the IDENTICAL SHA-256 -> LOCKED!
    window.sessionStorage.setItem('caelus.negotiation.active_session.v1', partyBSessionRaw);
    render(
      <I18nProvider initialLocale="en">
        <NegotiationRoomPanel />
      </I18nProvider>
    );
    const confirmBtnB2 = await screen.findByTestId('negotiation-confirm-hash-btn');
    fireEvent.click(confirmBtnB2);
    const lockedBanner = await screen.findByTestId('neg-locked-binding-banner');
    expect(lockedBanner).toHaveTextContent('Final Agreement Immutably Locked');
  });
});
