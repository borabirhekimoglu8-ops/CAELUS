import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/i18n';
import { PublicShowcaseSettings } from '../../src/components/company/PublicShowcaseSettings';
import { PublicShowcasePage } from '../../src/views/PublicShowcase/PublicShowcasePage';
import { CompanyApiError } from '../../src/data/companyApi';
import type { PublicPageSettings, PublicShowcaseReply } from '../../src/contracts/publicShowcase';

afterEach(() => cleanup());

const OFF: PublicPageSettings = { enabled: false, slug: null, ship_fields: [], updated_at: null };

describe('PublicShowcaseSettings (Prompt 27 B.5 / 24.7)', () => {
  it('suggests an address, keeps the name always public and saves what the admin picked', async () => {
    const save = vi.fn(async (_cid: string, body: { enabled: boolean; slug: string; ship_fields: string[] }) => ({
      page: { enabled: body.enabled, slug: body.slug, ship_fields: body.ship_fields, updated_at: '2026-12-21T19:00:00Z' },
    }));
    render(
      <I18nProvider initialLocale="en">
        <PublicShowcaseSettings companyId="cmp_1234" companyName="Ege Denizcilik A.Ş." role="admin" load={async () => ({ page: OFF })} save={save} />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getByTestId('public-showcase-settings')).toBeInTheDocument());
    expect((screen.getByTestId('public-showcase-slug') as HTMLInputElement).value).toBe('ege-denizcilik-a-s');
    expect((screen.getByTestId('public-showcase-field-name') as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByTestId('public-showcase-off')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('public-showcase-enabled'));
    fireEvent.click(screen.getByTestId('public-showcase-field-gross_tonnage'));
    fireEvent.click(screen.getByTestId('public-showcase-field-flag_iso2'));
    fireEvent.click(screen.getByTestId('public-showcase-save'));
    await waitFor(() => expect(screen.getByTestId('public-showcase-saved')).toBeInTheDocument());
    expect(save).toHaveBeenCalledWith('cmp_1234', { enabled: true, slug: 'ege-denizcilik-a-s', ship_fields: ['flag_iso2', 'gross_tonnage'] });
    expect(screen.getByTestId('public-showcase-link').textContent).toContain('/#/vitrin/ege-denizcilik-a-s');
  });

  it('says when the address is taken, and is read-only for a viewer', async () => {
    const save = vi.fn(async () => {
      throw new CompanyApiError(409, 'SLUG_TAKEN', {});
    });
    const { unmount } = render(
      <I18nProvider initialLocale="en">
        <PublicShowcaseSettings companyId="cmp_1234" companyName="Ege" role="owner" load={async () => ({ page: { ...OFF, slug: 'ege-line' } })} save={save} />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getByTestId('public-showcase-save')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('public-showcase-save'));
    await waitFor(() => expect(screen.getByTestId('public-showcase-slug-taken')).toBeInTheDocument());
    unmount();

    render(
      <I18nProvider initialLocale="en">
        <PublicShowcaseSettings companyId="cmp_1234" companyName="Ege" role="viewer" load={async () => ({ page: OFF })} />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getByTestId('public-showcase-read-only')).toBeInTheDocument());
    expect(screen.queryByTestId('public-showcase-save')).toBeNull();
    expect((screen.getByTestId('public-showcase-enabled') as HTMLInputElement).disabled).toBe(true);
  });
});

const REPLY: PublicShowcaseReply = {
  ok: true,
  showcase: {
    companyName: 'Ege Denizcilik A.Ş.',
    ships: [{ imo: '9074729', fields: { name: 'EGE KARA', flag_iso2: 'MT', gross_tonnage: 12000 } }],
    figures: { shipCount: 1, totalGrossTonnage: 12000, grossTonnageKnownFor: 1, averageAgeYears: null, ageKnownFor: 0, flags: [{ iso2: 'MT', count: 1 }], shipTypes: [] },
    lastUpdatedUtc: '2026-12-21T09:00:00Z',
  },
};

describe('PublicShowcasePage (Prompt 27 B.5 / 24.7)', () => {
  it('shows the company, its verified ships, the figures and the last update date', async () => {
    render(
      <I18nProvider initialLocale="en">
        <PublicShowcasePage slug="ege-denizcilik" fetchShowcase={async () => REPLY} />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getByTestId('public-showcase-page')).toBeInTheDocument());
    expect(screen.getByText('Ege Denizcilik A.Ş.')).toBeInTheDocument();
    expect(screen.getByTestId('public-showcase-last-updated').textContent).toBe('Last updated: December 21, 2026');
    expect(screen.getByTestId('public-showcase-ship-9074729').textContent).toContain('EGE KARA');
    expect(screen.getByTestId('public-showcase-total-gt').textContent).toContain('12,000');
    expect(screen.getByTestId('public-showcase-average-age').textContent).toContain('unknown');
  });

  it('says the page does not exist when the address is unknown or switched off', async () => {
    render(
      <I18nProvider initialLocale="en">
        <PublicShowcasePage
          slug="nobody"
          fetchShowcase={async () => {
            throw new CompanyApiError(404, 'PUBLIC_PAGE_NOT_FOUND', {});
          }}
        />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getByTestId('public-showcase-not-found')).toBeInTheDocument());
  });
});
