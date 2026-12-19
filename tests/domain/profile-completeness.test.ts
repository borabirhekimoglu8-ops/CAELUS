import { describe, expect, it } from 'vitest';
import { computeProfileCompleteness } from '../../src/domain/company/profileCompleteness';

const fullCompany = {
  legal_name: 'Ege Denizcilik A.Ş.',
  country_iso2: 'TR',
  city: 'İzmir',
  address: 'Alsancak',
  home_port_unlocode: 'TRIZM',
  website: 'https://example.org',
  email: 'ops@example.org',
  phone: '+90 232 000 00 00',
};
const fullShip = { imo: '9074729', flag_iso2: 'MT', ship_type: 'Ro-Pax', build_year: 1995, gross_tonnage: 12000, deadweight_t: 3000, loa_m: 140, draft_m: 5.6 };

describe('Prompt 22.6: profile completeness', () => {
  it('is 100% when every field, the logo, ship data and certificates are there', () => {
    const r = computeProfileCompleteness({ company: fullCompany, hasLogo: true, ships: [fullShip], imosWithCertificates: new Set(['9074729']) });
    expect(r.percent).toBe(100);
    expect(r.gaps).toEqual([]);
  });

  it('counts ships whose certificates are missing, like "3 geminin sertifikası eksik"', () => {
    const ships = ['9074729', '9357597', '9811000'].map((imo) => ({ ...fullShip, imo }));
    const r = computeProfileCompleteness({ company: fullCompany, hasLogo: true, ships, imosWithCertificates: new Set() });
    expect(r.gaps).toEqual([{ kind: 'ship_certificates', count: 3 }]);
    expect(r.percent).toBe(Math.round((13 / 16) * 100));
  });

  it('lists empty company fields, the logo and an empty fleet without guessing', () => {
    const r = computeProfileCompleteness({ company: { legal_name: 'X', city: '  ' }, hasLogo: false, ships: [], imosWithCertificates: new Set() });
    expect(r.gaps.filter((g) => g.kind === 'company_field').map((g) => (g as { field: string }).field)).toContain('city');
    expect(r.gaps).toContainEqual({ kind: 'logo' });
    expect(r.gaps).toContainEqual({ kind: 'no_ships' });
    expect(r.percent).toBe(Math.round((1 / 10) * 100));
  });

  it('treats a zero or missing number as not entered', () => {
    const r = computeProfileCompleteness({ company: fullCompany, hasLogo: true, ships: [{ ...fullShip, deadweight_t: 0 }], imosWithCertificates: new Set(['9074729']) });
    expect(r.gaps).toEqual([{ kind: 'ship_data', count: 1 }]);
  });
});

describe('Prompt 22.6: completeness meter on the company profile', () => {
  it('shows the percentage and the fleet gap first', async () => {
    const React = await import('react');
    const { render, screen } = await import('@testing-library/react');
    const { I18nProvider } = await import('../../src/i18n');
    const { ProfileCompletenessMeter, useCompanyCopy } = await import('../../src/views/FleetStudio/CompanyWorkspace');
    window.localStorage.clear();
    const Probe = () =>
      React.createElement(ProfileCompletenessMeter, {
        company: { ...fullCompany, phone: '' },
        hasLogo: true,
        ships: [{ ...fullShip, imo: '9074729' }, { ...fullShip, imo: '9357597' }] as never,
        copy: useCompanyCopy(),
      });
    render(React.createElement(I18nProvider, { initialLocale: 'tr', children: React.createElement(Probe) }));
    const meter = screen.getByTestId('company-profile-completeness');
    expect(meter.getAttribute('data-percent')).toBe(String(Math.round((11 / 14) * 100)));
    expect(meter.textContent).toContain('Profil %79');
    expect(meter.textContent).toMatch(/2 geminin sertifikası eksik · Telefon boş/);
  });
});
