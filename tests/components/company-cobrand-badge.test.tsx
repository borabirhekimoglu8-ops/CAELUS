import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { I18nProvider } from '../../src/i18n';
import { CompanyCoBrandBadge } from '../../src/components/brand/CompanyCoBrandBadge';

afterEach(() => cleanup());

describe('CompanyCoBrandBadge component', () => {
  it('renders company logo and short code next to CAELUS without replacing the CAELUS emblem', () => {
    render(
      <I18nProvider initialLocale="en">
        <CompanyCoBrandBadge
          brand={{
            companyId: 'cmp_1',
            legalName: 'Aegean Shipping A.S.',
            shortCode: 'AEG',
            brandColor: '#0F4C81',
            accentColor: '#C4A66F',
            logoUrl: '/api/v1/companies/cmp_1/logo',
          }}
        />
      </I18nProvider>
    );

    expect(screen.getByTestId('header-company-cobrand')).toHaveAttribute('data-company-id', 'cmp_1');
    expect(screen.getByTestId('header-company-cobrand-logo')).toHaveAttribute(
      'src',
      '/api/v1/companies/cmp_1/logo'
    );
    expect(screen.getByTestId('header-company-cobrand-name')).toHaveTextContent('AEG');
  });

  it('falls back gracefully to legal name when no logo is uploaded', () => {
    render(
      <I18nProvider initialLocale="tr">
        <CompanyCoBrandBadge
          brand={{
            companyId: 'cmp_2',
            legalName: 'Marmara Denizcilik',
            shortCode: null,
            brandColor: '#1E6F5C',
            accentColor: null,
            logoUrl: null,
          }}
        />
      </I18nProvider>
    );

    expect(screen.queryByTestId('header-company-cobrand-logo')).toBeNull();
    expect(screen.getByTestId('header-company-cobrand-name')).toHaveTextContent('Marmara Denizcilik');
  });
});
