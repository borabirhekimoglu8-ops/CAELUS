import { describe, expect, it, afterEach } from 'vitest';
import {
  activeCompanyBrandStore,
  applyWhiteLabelToDom,
  clearWhiteLabelFromDom,
  computeWhiteLabelCssVars,
  normalizeBrandHex,
  pickAccessibleForeground,
  type CompanyWhiteLabelBrand,
} from '../../src/domain/company/whiteLabelTheme';
import { WHITE_LABEL_COPY } from '../../src/domain/company/whiteLabelCopy';
import { findForbiddenJargon } from '../../src/utils/jargonGuard';

afterEach(() => {
  clearWhiteLabelFromDom();
  activeCompanyBrandStore.set(null);
});

describe('Prompt 27 (Part A.5): Company white-label theme engine', () => {
  it('validates 6-digit hex colours strictly and rejects unsafe CSS values', () => {
    expect(normalizeBrandHex('#1e3a5f')).toBe('#1E3A5F');
    expect(normalizeBrandHex('  #C4A66F  ')).toBe('#C4A66F');
    expect(normalizeBrandHex('#fff')).toBeNull();
    expect(normalizeBrandHex('red; background:url(x)')).toBeNull();
    expect(normalizeBrandHex('')).toBeNull();
    expect(normalizeBrandHex(null)).toBeNull();
  });

  it('picks high-contrast foreground text based on WCAG relative luminance', () => {
    expect(pickAccessibleForeground('#0B1D39')).toBe('#FFFFFF');
    expect(pickAccessibleForeground('#F5E7C6')).toBe('#040B14');
  });

  it('applies and clears CSS custom properties and data attribute on root element', () => {
    const brand: CompanyWhiteLabelBrand = {
      companyId: 'cmp_1',
      legalName: 'Aegean Lines',
      shortCode: 'AGL',
      brandColor: '#0F4C81',
      accentColor: '#D4AF37',
      logoUrl: '/api/v1/companies/cmp_1/logo',
    };

    expect(computeWhiteLabelCssVars(brand)).toEqual({
      '--caelus-company-brand': '#0F4C81',
      '--caelus-company-accent': '#D4AF37',
      '--caelus-company-brand-fg': '#FFFFFF',
    });

    applyWhiteLabelToDom(brand);
    expect(document.documentElement.getAttribute('data-company-whitelabel')).toBe('true');
    expect(document.documentElement.style.getPropertyValue('--caelus-company-brand')).toBe('#0F4C81');
    expect(document.documentElement.style.getPropertyValue('--caelus-company-accent')).toBe('#D4AF37');

    clearWhiteLabelFromDom();
    expect(document.documentElement.getAttribute('data-company-whitelabel')).toBeNull();
    expect(document.documentElement.style.getPropertyValue('--caelus-company-brand')).toBe('');
  });

  it('notifies subscribers when activeCompanyBrandStore changes and has clean 4-locale copy', () => {
    const seen: Array<string | null> = [];
    const unsub = activeCompanyBrandStore.subscribe((b) => seen.push(b?.companyId ?? null));
    activeCompanyBrandStore.set({
      companyId: 'cmp_99',
      legalName: 'Nordic Bulk',
      shortCode: 'NBK',
      brandColor: '#123456',
      accentColor: null,
      logoUrl: null,
    });
    activeCompanyBrandStore.set(null);
    unsub();
    expect(seen).toEqual(['cmp_99', null]);

    for (const locale of ['tr', 'en', 'el', 'fr'] as const) {
      for (const value of Object.values(WHITE_LABEL_COPY[locale])) {
        expect(value.trim().length).toBeGreaterThan(0);
        expect(findForbiddenJargon(value)).toEqual([]);
      }
    }
  });
});
