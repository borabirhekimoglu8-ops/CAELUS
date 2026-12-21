import { describe, expect, it } from 'vitest';
import { computeFleetShowcase } from '../../src/domain/company/fleetShowcase';

const ships = [
  { imo: '9074729', name: 'A', deadweight_t: 1200, build_year: 2006, flag_iso2: 'tr', port_of_registry: 'İstanbul', ship_type: 'Ro-Pax', status: 'active' },
  { imo: '9176187', name: 'B', deadweight_t: null, build_year: 2016, flag_iso2: 'TR', port_of_registry: 'İzmir', ship_type: 'Ro-Pax', status: 'active' },
  { imo: '9357597', name: 'C', deadweight_t: 800, build_year: null, flag_iso2: 'MT', port_of_registry: '', ship_type: null, status: 'active' },
  { imo: '9000001', name: 'Sold', deadweight_t: 50000, build_year: 1990, flag_iso2: 'PA', status: 'sold' },
  { imo: '9000002', name: 'New', deadweight_t: null, build_year: 2027, flag_iso2: 'TR', status: 'under_construction' },
];

describe('Prompt 22.3: fleet showcase figures', () => {
  it('sums only what was entered and says how many ships it covers', () => {
    const f = computeFleetShowcase(ships, 2026);
    expect(f.shipCount).toBe(4);
    expect(f.totalDwt).toBe(2000);
    expect(f.dwtKnownFor).toBe(2);
    expect(f.averageAgeYears).toBe(15);
    expect(f.ageKnownFor).toBe(2);
    expect(f.flags).toEqual([{ iso2: 'TR', count: 3 }, { iso2: 'MT', count: 1 }]);
    expect(f.registryPorts.map((p) => p.name)).toEqual(['İstanbul', 'İzmir']);
    expect(f.shipTypes).toEqual([{ name: 'Ro-Pax', count: 2 }]);
  });

  it('reports unknown, never zero, when nothing was entered', () => {
    const f = computeFleetShowcase([{ imo: '9074729', name: 'A' }], 2026);
    expect(f.totalDwt).toBeNull();
    expect(f.averageAgeYears).toBeNull();
  });

  it('renders unknowns as "bilinmiyor" and partial totals with their coverage', async () => {
    const React = await import('react');
    const { render, screen } = await import('@testing-library/react');
    const { I18nProvider } = await import('../../src/i18n');
    const { FleetShowcaseCard, useCompanyCopy } = await import('../../src/views/FleetStudio/CompanyWorkspace');
    window.localStorage.clear();
    const Probe = () =>
      React.createElement(FleetShowcaseCard, { ships: ships as never, homePort: null, currentYear: 2026, copy: useCompanyCopy() });
    render(React.createElement(I18nProvider, { initialLocale: 'tr', children: React.createElement(Probe) }));
    expect(screen.getByTestId('showcase-total-dwt').textContent).toContain('2.000 t');
    expect(screen.getByTestId('showcase-total-dwt').textContent).toContain('2/4 gemide girilmiş');
    expect(screen.getByTestId('showcase-home-port').textContent).toContain('bilinmiyor');
    expect(screen.getByTestId('showcase-flags').textContent).toContain('TR ×3');
  });
});
