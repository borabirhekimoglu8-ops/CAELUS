import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { I18nProvider } from '../../src/i18n';
import { FuelEmissionsDrawer, FuelEmissionsPanel } from '../../src/components/emissions/FuelEmissionsDrawer';

afterEach(() => cleanup());

describe('FuelEmissionsPanel (Prompt 27 A.6)', () => {
  it('shows no result until the user enters fuel', () => {
    render(
      <I18nProvider initialLocale="tr">
        <FuelEmissionsPanel initialYear={2026} />
      </I18nProvider>
    );
    expect(screen.getByTestId('fuel-emissions-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('fuel-emissions-lines')).toBeNull();
    fireEvent.change(screen.getByTestId('fuel-emissions-tonnes-0'), { target: { value: '100' } });
    expect(screen.queryByTestId('fuel-emissions-empty')).toBeNull();
    expect(screen.getByTestId('fuel-emissions-total-co2').textContent).toBe('311,4');
    expect(screen.getByTestId('fuel-emissions-cii-missing').textContent).toContain('mesafe');
  });

  it('shows the CII grade once distance, ship type and capacity are entered, with IMO sources', () => {
    render(
      <I18nProvider initialLocale="en">
        <FuelEmissionsPanel
          initialYear={2026}
          initialDistanceNm="60000"
          initialShipType="bulk_carrier"
          initialCapacity="50000"
          initialRows={[{ fuel: 'HFO', tonnes: '6000' }]}
        />
      </I18nProvider>
    );
    expect(screen.getByTestId('fuel-emissions-grade').textContent).toMatch(/^Grade: [A-E]$/);
    expect(screen.getByTestId('fuel-emissions-sources').textContent).toContain('MEPC.364(79)');
  });

  it('adds and removes fuel rows', () => {
    render(
      <I18nProvider initialLocale="en">
        <FuelEmissionsPanel initialYear={2026} />
      </I18nProvider>
    );
    fireEvent.click(screen.getByTestId('fuel-emissions-add'));
    expect(screen.getByTestId('fuel-emissions-tonnes-1')).toBeInTheDocument();
    fireEvent.click(screen.getAllByLabelText('Remove this fuel row')[1]);
    expect(screen.queryByTestId('fuel-emissions-tonnes-1')).toBeNull();
  });

  it('closes the drawer from its close button', () => {
    let closed = 0;
    render(
      <I18nProvider initialLocale="en">
        <FuelEmissionsDrawer onClose={() => (closed += 1)} />
      </I18nProvider>
    );
    fireEvent.click(screen.getByTestId('fuel-emissions-close'));
    expect(closed).toBe(1);
  });
});
