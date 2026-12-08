import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { buildTestContext, WithCaelus } from './helpers/caelusTestContext';
import { findForbiddenJargon } from '../src/utils/jargonGuard';
import { IacsScreen } from '../src/screens/classFleet/IacsScreen';
import { CertsScreen } from '../src/screens/classFleet/CertsScreen';
import { DrydockScreen } from '../src/screens/classFleet/DrydockScreen';
import { FitScreen } from '../src/screens/classFleet/FitScreen';
import {
  bucketCounts,
  dayToIso,
  evaluateAllCertificates,
  todayIstanbulDay,
} from '../src/engines/classFleet/certificates';
import { TEST_NOW } from './helpers/caelusTestContext';

afterEach(cleanup);

const renderScreen = (ui: React.ReactElement) => render(<WithCaelus>{ui}</WithCaelus>);

describe('IACS ekranı', () => {
  it('sade dil, rozet, kanıt, arama ve Türk Loydu statüsü', () => {
    const { container } = renderScreen(<IacsScreen />);
    expect(findForbiddenJargon(container.textContent ?? '')).toEqual([]);
    expect(screen.getAllByTestId('freshness-badge').length).toBeGreaterThan(0);
    expect(screen.getByTestId('iacs-count').textContent).toContain('12 / 13 societies');
    expect(screen.getAllByText(/1 November 2023/).length).toBeGreaterThan(0);
    // kanıt
    fireEvent.click(screen.getAllByRole('button', { name: 'Show calculation' })[0]);
    expect(screen.getAllByRole('region').length).toBeGreaterThan(0);
    // arama
    fireEvent.change(screen.getByLabelText(/Search \(name/), { target: { value: 'japan' } });
    expect(screen.getByTestId('iacs-count').textContent).toContain('1 / 13 societies');
    // beş klastan biri seçilince ücret katsayısı görünür
    fireEvent.change(screen.getByLabelText(/Search \(name/), { target: { value: 'dnv' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show DNV details' }));
    expect(screen.getByTestId('iacs-fee-profile')).toBeInTheDocument();
    // eski üye kapsamı
    fireEvent.change(screen.getByLabelText(/Search \(name/), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Former member/ }));
    expect(screen.getByTestId('iacs-count').textContent).toContain('1 / 13 societies');
  });
});

describe('Sertifika takvimi ekranı', () => {
  it('sade dil, rozet, örnek kayıt etiketi, kanıt ve tarih düzenleme kovaları değiştirir', () => {
    const { container } = renderScreen(<CertsScreen />);
    expect(findForbiddenJargon(container.textContent ?? '')).toEqual([]);
    expect(screen.getAllByTestId('freshness-badge').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Awaiting Vault Record/).length).toBeGreaterThan(0);

    const before = bucketCounts(evaluateAllCertificates(TEST_NOW));
    expect(screen.getByTestId('bucket-count-d30').textContent).toBe(String(before.d30));
    expect(screen.getByTestId('bucket-count-expired').textContent).toBe(String(before.expired));

    // Klas sertifikasını tam 30. güne çek → ≤30 kovası +1
    const today = todayIstanbulDay(TEST_NOW);
    fireEvent.change(screen.getByTestId('cert-date-class'), { target: { value: dayToIso(today + 30) } });
    expect(screen.getByTestId('bucket-count-d30').textContent).toBe(String(before.d30 + 1));
    expect(screen.getByTestId('cert-days-class').textContent).toContain('30');
    // 31. gün → ≤60
    fireEvent.change(screen.getByTestId('cert-date-class'), { target: { value: dayToIso(today + 31) } });
    expect(screen.getByTestId('bucket-count-d30').textContent).toBe(String(before.d30));
    expect(within(screen.getByTestId('cert-bucket-class')).getByText('≤60 days')).toBeInTheDocument();
    // dolmuş
    fireEvent.change(screen.getByTestId('cert-date-class'), { target: { value: dayToIso(today - 1) } });
    expect(screen.getByTestId('bucket-count-expired').textContent).toBe(String(before.expired + 1));

    // kanıt
    fireEvent.click(screen.getAllByRole('button', { name: 'Show calculation' })[0]);
    expect(screen.getAllByText(/Days remaining/).length).toBeGreaterThan(0);
    // 12 aylık şerit
    expect(screen.getByTestId('cert-calendar').children).toHaveLength(12);
  });
});

describe('Havuzlama ekranı', () => {
  it('sade dil, rozet, senaryo değişimi ve motorla tutarlı yıllık toplam', () => {
    const ctx = buildTestContext();
    const { container } = render(
      <WithCaelus ctx={ctx}>
        <DrydockScreen />
      </WithCaelus>
    );
    expect(findForbiddenJargon(container.textContent ?? '')).toEqual([]);
    expect(screen.getAllByTestId('freshness-badge').length).toBeGreaterThan(0);
    const eng = ctx.maintenance.totalAnnualMaintenanceEur.toLocaleString('en-US');
    expect(screen.getByTestId('drydock-annual-total').textContent).toContain(eng);
    expect(screen.getByTestId('drydock-scenarios').querySelectorAll('tr.has-meta')).toHaveLength(5);

    fireEvent.change(screen.getByLabelText('Scenario'), { target: { value: 'defer' } });
    expect(screen.getByLabelText('Deferral period')).toBeInTheDocument();
    expect(screen.getByTestId('drydock-risk').textContent).toMatch(/Survey window exceeded/);
    fireEvent.change(screen.getByLabelText('Deferral period'), { target: { value: '2' } });
    expect(screen.getByTestId('drydock-risk').textContent).toMatch(/Within survey window/);

    fireEvent.click(screen.getAllByRole('button', { name: 'Show calculation' })[0]);
    expect(screen.getAllByRole('region').length).toBeGreaterThan(0);
  });
});

describe('Gemi–liman uyum ekranı', () => {
  it('sade dil, rozet, rota vurgusu, süzgeç, gemi seçici ve kanıt', () => {
    const { container } = renderScreen(<FitScreen />);
    expect(findForbiddenJargon(container.textContent ?? '')).toEqual([]);
    expect(screen.getAllByTestId('freshness-badge').length).toBeGreaterThan(0);
    expect(screen.getByTestId('fit-port-TRSEF').getAttribute('data-route')).toBe('true');
    expect(screen.getByTestId('fit-port-GRSMI').getAttribute('data-route')).toBe('true');
    expect(screen.getByTestId('fit-count').textContent).toContain('20 / 20 ports');
    // ilk sıralar rota limanları
    const first = screen.getByTestId('fit-table').querySelectorAll('tr.has-meta')[0];
    expect(first.textContent).toContain('Seferihisar');

    fireEvent.click(screen.getByRole('button', { name: 'Route' }));
    expect(screen.getByTestId('fit-count').textContent).toContain('2 / 20 ports');
    fireEvent.click(screen.getByRole('button', { name: 'All' }));

    // aktif gemi seçici mevcut ve sıfır sabit katalog ile çalışır
    const select = screen.getByLabelText('Vessel') as HTMLSelectElement;
    expect(select.options.length).toBeGreaterThanOrEqual(1);
    const before = Number(within(screen.getByTestId('fit-kpis')).getByText('Incompatible').nextSibling?.textContent);
    expect(before).toBeGreaterThanOrEqual(0);

    fireEvent.click(screen.getAllByRole('button', { name: 'Show calculation' })[0]);
    expect(screen.getAllByText(/LOA margin/).length).toBeGreaterThan(0);
  });
});
