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
    expect(screen.getByTestId('iacs-count').textContent).toContain('12 kuruluş');
    expect(screen.getAllByText(/1 Kasım 2023/).length).toBeGreaterThan(0);
    // kanıt
    fireEvent.click(screen.getAllByRole('button', { name: 'Hesabı göster' })[0]);
    expect(screen.getAllByRole('region').length).toBeGreaterThan(0);
    // arama
    fireEvent.change(screen.getByLabelText(/Ara \(ad/), { target: { value: 'japonya' } });
    expect(screen.getByTestId('iacs-count').textContent).toContain('1 kuruluş');
    // beş klastan biri seçilince ücret katsayısı görünür
    fireEvent.change(screen.getByLabelText(/Ara \(ad/), { target: { value: 'dnv' } });
    fireEvent.click(screen.getByRole('button', { name: 'DNV ayrıntısını göster' }));
    expect(screen.getByTestId('iacs-fee-profile')).toBeInTheDocument();
    // eski üye kapsamı
    fireEvent.change(screen.getByLabelText(/Ara \(ad/), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Eski üye/ }));
    expect(screen.getByTestId('iacs-count').textContent).toContain('1 kuruluş');
  });
});

describe('Sertifika takvimi ekranı', () => {
  it('sade dil, rozet, örnek kayıt etiketi, kanıt ve tarih düzenleme kovaları değiştirir', () => {
    const { container } = renderScreen(<CertsScreen />);
    expect(findForbiddenJargon(container.textContent ?? '')).toEqual([]);
    expect(screen.getAllByTestId('freshness-badge').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Kasa Kaydı Bekleniyor/).length).toBeGreaterThan(0);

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
    expect(within(screen.getByTestId('cert-bucket-class')).getByText('≤60 gün')).toBeInTheDocument();
    // dolmuş
    fireEvent.change(screen.getByTestId('cert-date-class'), { target: { value: dayToIso(today - 1) } });
    expect(screen.getByTestId('bucket-count-expired').textContent).toBe(String(before.expired + 1));

    // kanıt
    fireEvent.click(screen.getAllByRole('button', { name: 'Hesabı göster' })[0]);
    expect(screen.getAllByText(/Kalan gün/).length).toBeGreaterThan(0);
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
    const eng = ctx.maintenance.totalAnnualMaintenanceEur.toLocaleString('tr-TR');
    expect(screen.getByTestId('drydock-annual-total').textContent).toContain(eng);
    expect(screen.getByTestId('drydock-scenarios').querySelectorAll('tr.has-meta')).toHaveLength(5);

    fireEvent.change(screen.getByLabelText('Senaryo'), { target: { value: 'defer' } });
    expect(screen.getByLabelText('Erteleme süresi')).toBeInTheDocument();
    expect(screen.getByTestId('drydock-risk').textContent).toMatch(/Sörvey penceresi aşılıyor/);
    fireEvent.change(screen.getByLabelText('Erteleme süresi'), { target: { value: '2' } });
    expect(screen.getByTestId('drydock-risk').textContent).toMatch(/Sörvey penceresi içinde/);

    fireEvent.click(screen.getAllByRole('button', { name: 'Hesabı göster' })[0]);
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
    expect(screen.getByTestId('fit-count').textContent).toContain('20 liman');
    // ilk sıralar rota limanları
    const first = screen.getByTestId('fit-table').querySelectorAll('tr.has-meta')[0];
    expect(first.textContent).toContain('Seferihisar');

    fireEvent.click(screen.getByRole('button', { name: 'Rota' }));
    expect(screen.getByTestId('fit-count').textContent).toContain('2 liman');
    fireEvent.click(screen.getByRole('button', { name: 'Tümü' }));

    // aktif gemi seçici mevcut ve sıfır sabit katalog ile çalışır
    const select = screen.getByLabelText('Gemi') as HTMLSelectElement;
    expect(select.options.length).toBeGreaterThanOrEqual(1);
    const before = Number(within(screen.getByTestId('fit-kpis')).getByText('Uyumsuz').nextSibling?.textContent);
    expect(before).toBeGreaterThanOrEqual(0);

    fireEvent.click(screen.getAllByRole('button', { name: 'Hesabı göster' })[0]);
    expect(screen.getAllByText(/LOA marjı/).length).toBeGreaterThan(0);
  });
});
