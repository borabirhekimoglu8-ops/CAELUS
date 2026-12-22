import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { WithCaelus, buildTestContext } from './helpers/caelusTestContext';
import { findForbiddenJargon } from '../src/utils/jargonGuard';
import {
  compareSupplierQuotes,
  evaluateSupplierScorecard,
  normalizeWeights,
  type QuoteInput,
} from '../src/engines/suppliersLegal/quotes';
import { filterAuthorities } from '../src/engines/suppliersLegal/authorities';
import {
  assessEu1177Compensation,
  renderLegalCorrespondence,
} from '../src/engines/suppliersLegal/legalDesk';
import { QuotesScreen } from '../src/screens/suppliersLegal/QuotesScreen';
import { AuthoritiesScreen } from '../src/screens/suppliersLegal/AuthoritiesScreen';
import { LegalDeskScreen } from '../src/screens/suppliersLegal/LegalDeskScreen';

describe('Tedarikçi, Otorite ve Hukuk motorları', () => {
  it('ağırlık toplamı ≠100 normalize edilir; tek teklif ve eşit fiyatta sıfıra bölme olmaz', () => {
    const w = normalizeWeights({ price: 20, leadTime: 10, quality: 10, terms: 10 });
    expect(w.price + w.leadTime + w.quality + w.terms).toBeCloseTo(1, 6);

    const single: QuoteInput[] = [
      { id: '1', labelTr: 'A', category: 'bunkering', amount: 800, currency: 'EUR', paymentTermDays: 30, leadTimeDays: 2, qualityScore: 80 },
    ];
    const r1 = compareSupplierQuotes({ quotes: single, weights: { price: 50, leadTime: 20, quality: 20, terms: 10 }, eurTryRate: 38 });
    expect(r1.rows[0].weightedScore).toBe(100);

    const tied: QuoteInput[] = [
      single[0],
      { ...single[0], id: '2', labelTr: 'B' },
    ];
    const r2 = compareSupplierQuotes({ quotes: tied, weights: { price: 50, leadTime: 20, quality: 20, terms: 10 }, eurTryRate: 38 });
    expect(Number.isFinite(r2.rows[0].weightedScore)).toBe(true);
    expect(r2.savingsVsHighestEur).toBe(0);
  });

  it('karne eşikleri: Güçlü (≥80), İzlemede (60–79), Riskli (<60)', () => {
    const res = evaluateSupplierScorecard([
      { id: '1', labelTr: 'A', category: 'bunkering', onTimeDeliveryPct: 95, qualityPct: 95, priceVariancePct: 0, incidentCount: 0 },
      { id: '2', labelTr: 'B', category: 'towage', onTimeDeliveryPct: 75, qualityPct: 75, priceVariancePct: 2, incidentCount: 0 },
      { id: '3', labelTr: 'C', category: 'spares', onTimeDeliveryPct: 60, qualityPct: 60, priceVariancePct: 5, incidentCount: 3 },
    ]);
    expect(res.map((x) => x.status)).toEqual(['strong', 'watch', 'risky']);
  });

  it('liman otoriteleri ülke ve arama filtresi çalışır', () => {
    const tr = filterAuthorities({ country: 'TR', query: '' });
    const gr = filterAuthorities({ country: 'GR', query: '' });
    expect(tr.length).toBeGreaterThan(0);
    expect(gr.length).toBeGreaterThan(0);
    expect(tr.every((a) => a.country === 'TR')).toBe(true);
    expect(filterAuthorities({ country: 'GR', query: 'Λιμενικό' }).length).toBeGreaterThanOrEqual(1);

    // Dünya: Türkiye ve Yunanistan dışındaki ülkeler de kaynağı ve tarihiyle listelenir.
    const all = filterAuthorities({ country: 'ALL', query: '' });
    expect(new Set(all.map((a) => a.country)).size).toBeGreaterThanOrEqual(140);
    expect(filterAuthorities({ country: 'SG', query: '' })[0].officialDomain).toBe('mpa.gov.sg');
    expect(filterAuthorities({ country: 'KE', query: '' })).toHaveLength(1);
    expect(all.every((a) => a.officialDomain && /^\d{4}-/.test(a.asOfIso))).toBe(true);
  });

  it('AB 1177/2010 eşikleri ve 4 dilli resmi yazışma dilleri karışmadan üretilir', () => {
    const c25 = assessEu1177Compensation({ ticketFareEur: 40, delayMinutes: 75, scheduledDurationHours: 1.5 });
    expect(c25.compensationPct).toBe(25);
    expect(c25.compensationEur).toBe(10);
    expect(c25.refundEligible).toBe(false);

    const c50 = assessEu1177Compensation({ ticketFareEur: 40, delayMinutes: 130, scheduledDurationHours: 1.5 });
    expect(c50.compensationPct).toBe(50);
    expect(c50.compensationEur).toBe(20);
    expect(c50.refundEligible).toBe(true);

    const fields = {
      vesselName: 'İDO EGE',
      vesselImo: '8607933',
      portName: 'Samos (Vathy)',
      dateIso: '2026-12-01',
      referenceNo: 'REF-1',
      counterpartyName: '',
      amountEur: 40,
      delayMinutes: 130,
      voyageDurationHours: 1.5,
    };
    const tr = renderLegalCorrespondence('passenger_refund_1177', 'tr', fields);
    const en = renderLegalCorrespondence('passenger_refund_1177', 'en', fields);
    const el = renderLegalCorrespondence('passenger_refund_1177', 'el', fields);
    const fr = renderLegalCorrespondence('passenger_refund_1177', 'fr', fields);

    expect(tr.fullText).toContain('[DOLDURULACAK]');
    expect(tr.fullText).toContain('hukuk müşavirince onaylanmalıdır');
    expect(en.fullText).toContain('Regulation (EU) No 1177/2010');
    expect(el.fullText).toMatch(/[Α-Ωα-ω]{5,}/);
    expect(fr.fullText).toContain('Madame, Monsieur');
  });
});

describe('Tedarikçi, Otorite ve Hukuk ekranları', () => {
  for (const [name, Comp] of [
    ['QuotesScreen', QuotesScreen],
    ['AuthoritiesScreen', AuthoritiesScreen],
    ['LegalDeskScreen', LegalDeskScreen],
  ] as const) {
    it(`${name}: sıfır jargon, tazelik rozeti ve tıklanabilir kanıt`, () => {
      const { container } = render(
        <WithCaelus ctx={buildTestContext()}>
          <Comp />
        </WithCaelus>
      );
      expect(findForbiddenJargon(container.textContent || '')).toEqual([]);
      expect(screen.getAllByTestId('freshness-badge').length).toBeGreaterThanOrEqual(1);
      fireEvent.click(screen.getAllByText('Show calculation')[0]);
      expect(screen.getByText('Hide calculation')).toBeInTheDocument();
    });
  }

  it('LegalDeskScreen: dil seçimi Yunanca ve Fransızca metin üretir', () => {
    render(
      <WithCaelus ctx={buildTestContext()}>
        <LegalDeskScreen />
      </WithCaelus>
    );
    fireEvent.click(screen.getByText('French (FR)'));
    const ta = screen.getByTestId('legal-output-textarea') as HTMLTextAreaElement;
    expect(ta.value).toContain('Madame, Monsieur');
    fireEvent.click(screen.getByText('Greek (EL)'));
    expect(ta.value).toMatch(/[Α-Ωα-ω]{5,}/);
  });
});
