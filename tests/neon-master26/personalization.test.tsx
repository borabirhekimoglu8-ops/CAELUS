/**
 * CAELUS OS — Master-26 Doğrulama Testleri (Kişiselleştirme: Görev 16, 21, 27)
 *
 * - Görev 16: WorkspacePresets ("Benim Masam", EUR/USD/TRY, favori liman/gemi, 4 KPI)
 * - Görev 21: BrandThemeEngine (WCAG 2.1 AAA >= 7:1 kontrast garantisi & white-label başlık)
 * - Görev 27: DecisionAccuracyCard (Karar hafızası, ±%15 isabet oranı, sapma koçluğu)
 */

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  BUILTIN_BRAND_THEMES,
  DecisionAccuracyCard,
  INITIAL_DECISION_OUTCOMES,
  auditBrandThemeContrast,
  buildWhiteLabelReportHeaderHtml,
  contrastRatio,
  convertFromEur,
  createCustomWhiteLabelTheme,
  createDefaultWorkspacePreset,
  enforceAaaContrastTheme,
  evaluateDecisionAccuracy,
  formatWorkspaceCurrency,
  loadWorkspacePreset,
  resetWorkspacePreset,
  saveWorkspacePreset,
  toggleFavoritePortInPreset,
  toggleFavoriteVesselInPreset,
} from '../../src/ui/personalization';
import { findForbiddenJargon } from '../../src/utils/jargonGuard';

afterEach(() => {
  cleanup();
  resetWorkspacePreset();
});

describe('Görev 16 — WorkspacePresets ("Benim Masam")', () => {
  it('varsayılan masada sıfır sahte favori gemi/liman ile başlar ve 4 KPI sabitler', () => {
    const def = createDefaultWorkspacePreset();
    expect(def.favoritePorts).toEqual([]);
    expect(def.favoriteVesselImos).toEqual([]);
    expect(def.currency).toBe('EUR');
    expect(def.pinnedKpis).toHaveLength(4);
  });

  it('favori liman, 7 haneli IMO, para birimi ve rol seçimini kaydedip geri okur', () => {
    saveWorkspacePreset({
      presetName: 'Kaptan Masası',
      currency: 'TRY',
      defaultRole: 'operations_captain',
      pinnedKpis: ['ukc_safety_margin', 'weather_operability', 'fuel_ets_per_rt', 'annual_ebitda'],
    });
    toggleFavoritePortInPreset('trsef');
    toggleFavoritePortInPreset('grsmi');
    toggleFavoriteVesselInPreset('IMO 9123456');

    const loaded = loadWorkspacePreset();
    expect(loaded.presetName).toBe('Kaptan Masası');
    expect(loaded.currency).toBe('TRY');
    expect(loaded.defaultRole).toBe('operations_captain');
    expect(loaded.favoritePorts).toEqual(['TRSEF', 'GRSMI']);
    expect(loaded.favoriteVesselImos).toEqual(['9123456']);

    // Tekrar çağrıldığında kaldırır
    const afterRemove = toggleFavoritePortInPreset('TRSEF');
    expect(afterRemove.favoritePorts).toEqual(['GRSMI']);
  });

  it('EUR/USD/TRY döviz dönüşüm ve biçimlendirmesini deterministik hesaplar', () => {
    expect(convertFromEur(1000, 'EUR')).toBe(1000);
    expect(convertFromEur(1000, 'USD')).toBe(1090);
    expect(convertFromEur(1000, 'TRY')).toBe(38500);
    expect(formatWorkspaceCurrency(1000, 'EUR')).toContain('€');
    expect(formatWorkspaceCurrency(1000, 'USD')).toContain('$');
    expect(formatWorkspaceCurrency(1000, 'TRY')).toContain('₺');
  });
});

describe('Görev 21 — BrandThemeEngine (WCAG 2.1 AAA >= 7:1 & White-Label)', () => {
  it('tüm dahili kurumsal ve ECDIS temaları WCAG AAA (>= 7:1) kontrast denetiminden geçer', () => {
    expect(BUILTIN_BRAND_THEMES.length).toBeGreaterThanOrEqual(4);
    for (const theme of BUILTIN_BRAND_THEMES) {
      const audit = auditBrandThemeContrast(theme);
      expect(audit.meetsAaaAll, `${theme.id} AAA kontrast ihlali: ${JSON.stringify(audit)}`).toBe(true);
      expect(audit.primaryTextOnBg).toBeGreaterThanOrEqual(7.0);
      expect(audit.primaryTextOnSurface).toBeGreaterThanOrEqual(7.0);
      expect(audit.secondaryTextOnBg).toBeGreaterThanOrEqual(7.0);
      expect(audit.reportTextOnPaper).toBeGreaterThanOrEqual(7.0);
      expect(findForbiddenJargon(theme.nameTr)).toEqual([]);
    }
  });

  it('düşük kontrastlı özel tema girişini otomatik olarak AAA (>= 7:1) seviyesine düzeltir', () => {
    const broken = {
      ...BUILTIN_BRAND_THEMES[0],
      id: 'low-contrast-input',
      bgPrimary: '#111827',
      bgSurface: '#1F2937',
      textPrimary: '#374151', // çok düşük kontrast
      textSecondary: '#4B5563', // çok düşük kontrast
      reportPaperBg: '#FFFFFF',
      reportPaperText: '#CBD5E1', // çok düşük kontrast
    };
    expect(contrastRatio(broken.textPrimary, broken.bgPrimary)).toBeLessThan(3.0);

    const fixed = enforceAaaContrastTheme(broken);
    const audit = auditBrandThemeContrast(fixed);
    expect(audit.meetsAaaAll).toBe(true);
  });

  it('özel white-label tema ve logolu rapor anteti HTML çıktısını sıfır jargonla üretir', () => {
    const wl = createCustomWhiteLabelTheme({
      companyName: 'Ege Deniz Taşımacılığı A.Ş.',
      taglineTr: 'Hızlı Yolcu ve Ro-Pax İşletmesi',
      accentPrimary: '#0E4D92',
    });
    expect(wl.isWhiteLabel).toBe(true);
    expect(auditBrandThemeContrast(wl).meetsAaaAll).toBe(true);

    const html = buildWhiteLabelReportHeaderHtml(wl, 'YÖNETİM KURULU FİZİBİLİTE RAPORU');
    expect(html).toContain('Ege Deniz Taşımacılığı A.Ş.');
    expect(html).toContain('YÖNETİM KURULU FİZİBİLİTE RAPORU');
    expect(findForbiddenJargon(html)).toEqual([]);
  });
});

describe('Görev 27 — DecisionAccuracyCard (Karar Hafızası & Tahmin Karnesi)', () => {
  it('tahmin isabet oranını (±%15) ve iyimser/temkinli sapma yönünü doğru hesaplar', () => {
    const metrics = evaluateDecisionAccuracy(INITIAL_DECISION_OUTCOMES);
    expect(metrics.totalDecisions).toBe(4);
    expect(metrics.hitCount).toBe(3); // 3/4 karar ±%15 bandında
    expect(metrics.hitRatePct).toBe(75);
    expect(metrics.meanAbsoluteErrorPct).toBeGreaterThan(0);
    expect(findForbiddenJargon(metrics.coachingAdviceTr)).toEqual([]);

    // İyimser sapma senaryosu (gerçekleşen tahminden çok düşük)
    const optimistic = evaluateDecisionAccuracy([
      {
        id: 'opt-1',
        dateIso: '2026-07-01',
        category: 'Yeni Hat / Frekans',
        titleTr: 'Ek akşam seferi',
        corridorCode: 'TRSEF-GRSMI',
        predictedNetImpactEur: 50000,
        actualNetImpactEur: 30000,
        predictedLoadPct: 75,
        actualLoadPct: 52,
      },
    ]);
    expect(optimistic.biasClassificationTr).toBe('İyimser Sapma');
    expect(optimistic.meanSignedBiasEur).toBe(-20000);
  });

  it('bileşen sıfır console.error ve sıfır yasaklı jargon ile render edilir ve yeni karar ekler', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = render(<DecisionAccuracyCard />);

    expect(screen.getByText(/Karar Hafızası/i)).toBeTruthy();
    expect(findForbiddenJargon(container.textContent ?? '')).toEqual([]);

    // Yeni karar ekleme formuna bir kayıt ekle
    const titleInput = screen.getByTestId('decision-title-input');
    fireEvent.change(titleInput, { target: { value: 'Çarşamba sabah +2 € tarife testi' } });
    const saveBtn = screen.getByTestId('decision-add-btn');
    fireEvent.click(saveBtn);

    expect(screen.getByText(/Çarşamba sabah \+2 € tarife testi/i)).toBeTruthy();
    expect(errSpy).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });
});
