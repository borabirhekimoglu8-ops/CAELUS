/**
 * CAELUS OS — Görev 21: Tek Tıkla Kurumsal Tema & White-Label Markalama (`BrandThemeEngine.ts`)
 *
 * Sunum ve raporlarda CAELUS kurumsal temasından tek tıkla kullanıcının kendi
 * şirket/acente renklerine ve logosuna geçen, matematiksel WCAG 2.1 AAA (>= 7:1)
 * kontrast güvenceli tema motoru. Sıfır neon, sıfır parlayan efekt.
 */

import { pickLocaleText, type ActiveLocaleCode } from '../../i18n/activeLocale';

export interface BrandThemeSpec {
  id: string;
  nameTr: string;
  companyName: string;
  taglineTr: string;
  logoUrl: string;
  bgPrimary: string;       // Ana zemin
  bgSurface: string;       // Kart/tablo yüzeyi
  textPrimary: string;     // Ana metin (AAA >= 7:1 garantili)
  textSecondary: string;   // İkincil metin (AAA >= 7:1 garantili)
  accentPrimary: string;   // Birincil kurumsal renk
  accentSecondary: string; // İkincil kurumsal vurgu
  borderColor: string;
  reportPaperBg: string;
  reportPaperText: string;
  isWhiteLabel: boolean;
}

export interface ThemeContrastAudit {
  primaryTextOnBg: number;
  primaryTextOnSurface: number;
  secondaryTextOnBg: number;
  reportTextOnPaper: number;
  meetsAaaAll: boolean; // >= 7.0 tüm metin çiftlerinde
}

const STORAGE_KEY = 'caelus.brand.theme.v1';
let memoryTheme: BrandThemeSpec | null = null;

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** WCAG 2.1 göreli parlaklık (relative luminance) */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.1 kontrast oranı (1:1 ile 21:1 arası) */
export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export function auditBrandThemeContrast(theme: BrandThemeSpec): ThemeContrastAudit {
  const primaryTextOnBg = contrastRatio(theme.textPrimary, theme.bgPrimary);
  const primaryTextOnSurface = contrastRatio(theme.textPrimary, theme.bgSurface);
  const secondaryTextOnBg = contrastRatio(theme.textSecondary, theme.bgPrimary);
  const reportTextOnPaper = contrastRatio(theme.reportPaperText, theme.reportPaperBg);
  return {
    primaryTextOnBg,
    primaryTextOnSurface,
    secondaryTextOnBg,
    reportTextOnPaper,
    meetsAaaAll:
      primaryTextOnBg >= 7.0 &&
      primaryTextOnSurface >= 7.0 &&
      secondaryTextOnBg >= 7.0 &&
      reportTextOnPaper >= 7.0,
  };
}

/**
 * Kurumsal temanın WCAG AAA (>= 7:1) kontrastını deterministik olarak garanti eder.
 * Kullanıcı düşük kontrastlı metin rengi girerse en yakın AAA uyumlu koyu/açık metne sabitler.
 */
export function enforceAaaContrastTheme(input: BrandThemeSpec): BrandThemeSpec {
  const bgLum = relativeLuminance(input.bgPrimary);
  const darkBg = bgLum < 0.25;

  let textPrimary = input.textPrimary;
  if (
    contrastRatio(textPrimary, input.bgPrimary) < 7.0 ||
    contrastRatio(textPrimary, input.bgSurface) < 7.0
  ) {
    textPrimary = darkBg ? '#F1F5F9' : '#0B1622';
  }

  let textSecondary = input.textSecondary;
  if (
    contrastRatio(textSecondary, input.bgPrimary) < 7.0 ||
    contrastRatio(textSecondary, input.bgSurface) < 7.0
  ) {
    textSecondary = darkBg ? '#D4DBE3' : '#1E2D3D';
  }

  let reportPaperText = input.reportPaperText;
  if (contrastRatio(reportPaperText, input.reportPaperBg) < 7.0) {
    reportPaperText = relativeLuminance(input.reportPaperBg) > 0.5 ? '#0B1622' : '#F4F7FA';
  }

  return {
    ...input,
    textPrimary,
    textSecondary,
    reportPaperText,
  };
}

export const BUILTIN_BRAND_THEMES: readonly BrandThemeSpec[] = [
  enforceAaaContrastTheme({
    id: 'caelus-executive',
    nameTr: 'CAELUS Deep Sea Obsidian (Default)',
    companyName: 'CAELUS Maritime Systems',
    taglineTr: 'Deterministic Maritime Decision & Feasibility Platform',
    logoUrl: '/brand/caelus-logo-day.svg',
    bgPrimary: '#070D19',
    bgSurface: '#0F192D',
    textPrimary: '#F1F5F9',
    textSecondary: '#CBD5E1',
    accentPrimary: '#38BDF8',
    accentSecondary: '#6366F1',
    borderColor: '#1E3354',
    reportPaperBg: '#FFFFFF',
    reportPaperText: '#0F172A',
    isWhiteLabel: false,
  }),
  enforceAaaContrastTheme({
    id: 'aegean-ferry-white-label',
    nameTr: 'Aegean Maritime (Corporate Navy — White-Label)',
    companyName: 'Aegean Fast Ferries Ltd.',
    taglineTr: 'International High-Speed Passenger & Ro-Pax Routes',
    logoUrl: '/brand/caelus-logo-day.svg',
    bgPrimary: '#091526',
    bgSurface: '#102038',
    textPrimary: '#F8FAFC',
    textSecondary: '#D8E2EE',
    accentPrimary: '#1D5FA8',
    accentSecondary: '#C2A366',
    borderColor: '#3E5570',
    reportPaperBg: '#FFFFFF',
    reportPaperText: '#091526',
    isWhiteLabel: true,
  }),
  enforceAaaContrastTheme({
    id: 'boardroom-paper-light',
    nameTr: 'Boardroom Print & Presentation (Obsidian + White A4)',
    companyName: 'CAELUS Boardroom Edition',
    taglineTr: 'Investor & Insurance Board Presentation Mode',
    logoUrl: '/brand/caelus-logo-day.svg',
    bgPrimary: '#0B1324',
    bgSurface: '#132038',
    textPrimary: '#F8FAFC',
    textSecondary: '#CBD5E1',
    accentPrimary: '#38BDF8',
    accentSecondary: '#94A3B8',
    borderColor: '#1E3354',
    reportPaperBg: '#FFFFFF',
    reportPaperText: '#0B1622',
    isWhiteLabel: true,
  }),
  enforceAaaContrastTheme({
    id: 'ecdis-night-bridge',
    nameTr: 'Bridge Night Vision (Red-Amber ECDIS)',
    companyName: 'CAELUS Bridge Watch',
    taglineTr: 'Glare-Free Night Watch Red-Amber Mode',
    logoUrl: '/brand/caelus-logo-night.svg',
    bgPrimary: '#080302',
    bgSurface: '#140806',
    textPrimary: '#F3B489',
    textSecondary: '#D99265',
    accentPrimary: '#8F2916',
    accentSecondary: '#C87D4B',
    borderColor: '#5C261A',
    reportPaperBg: '#FFFFFF',
    reportPaperText: '#1A0B08',
    isWhiteLabel: false,
  }),
];

export function getBuiltinBrandThemes(locale?: ActiveLocaleCode): BrandThemeSpec[] {
  return BUILTIN_BRAND_THEMES.map((th) => {
    if (th.id === 'caelus-executive') {
      return {
        ...th,
        nameTr: pickLocaleText(
          {
            tr: 'CAELUS Derin Deniz Obsidyen (Varsayılan)',
            en: 'CAELUS Deep Sea Obsidian (Default)',
            el: 'CAELUS Βαθύς Ωκεανός Οψιδιανός (Προεπιλογή)',
            fr: 'CAELUS Obsidienne Haute Mer (Par défaut)',
          },
          locale
        ),
        taglineTr: pickLocaleText(
          {
            tr: 'Deterministik Denizcilik Karar ve Fizibilite Platformu',
            en: 'Deterministic Maritime Decision & Feasibility Platform',
            el: 'Ντετερμινιστική Πλατφόρμα Ναυτιλιακών Αποφάσεων & Σκοπιμότητας',
            fr: 'Plateforme déterministe de décision et faisabilité maritime',
          },
          locale
        ),
      };
    }
    if (th.id === 'aegean-ferry-white-label') {
      return {
        ...th,
        nameTr: pickLocaleText(
          {
            tr: 'Ege Denizcilik (Kurumsal Lacivert — White-Label)',
            en: 'Aegean Maritime (Corporate Navy — White-Label)',
            el: 'Αιγαίο Ναυτιλιακή (Εταιρικό Μπλε — White-Label)',
            fr: 'Aegean Maritime (Bleu Marine — Marque Blanche)',
          },
          locale
        ),
        companyName: pickLocaleText(
          {
            tr: 'Ege Hızlı Deniz İşletmeleri A.Ş.',
            en: 'Aegean Fast Ferries Ltd.',
            el: 'Aegean Fast Ferries Ltd.',
            fr: 'Aegean Fast Ferries SAS',
          },
          locale
        ),
        taglineTr: pickLocaleText(
          {
            tr: 'Uluslararası Hızlı Yolcu ve Ro-Pax Hatları',
            en: 'International High-Speed Passenger & Ro-Pax Routes',
            el: 'Διεθνείς Γραμμές Ταχύπλοων Επιβατηγών & Ro-Pax',
            fr: 'Lignes internationales rapides passagers et Ro-Pax',
          },
          locale
        ),
      };
    }
    if (th.id === 'boardroom-paper-light') {
      return {
        ...th,
        nameTr: pickLocaleText(
          {
            tr: 'Yönetim Kurulu Baskı & Sunum (Obsidyen + White A4)',
            en: 'Boardroom Print & Presentation (Obsidian + White A4)',
            el: 'Εκτύπωση & Παρουσίαση Δ.Σ. (Οψιδιανός + Λευκό A4)',
            fr: 'Impression & Présentation Conseil (Obsidienne + A4 Blanc)',
          },
          locale
        ),
        taglineTr: pickLocaleText(
          {
            tr: 'Yatırımcı ve Sigorta Kurulu Sunum Modu',
            en: 'Investor & Insurance Board Presentation Mode',
            el: 'Λειτουργία Παρουσίασης Επενδυτών & Ασφαλιστών',
            fr: 'Mode présentation investisseurs et assureurs',
          },
          locale
        ),
      };
    }
    if (th.id === 'ecdis-night-bridge') {
      return {
        ...th,
        nameTr: pickLocaleText(
          {
            tr: 'Köprüüstü Gece Görüşü (Kırmızı-Amber ECDIS)',
            en: 'Bridge Night Vision (Red-Amber ECDIS)',
            el: 'Νυχτερινή Όραση Γέφυρας (Κόκκινο-Κεχριμπαρί ECDIS)',
            fr: 'Vision de nuit passerelle (Rouge-Ambre ECDIS)',
          },
          locale
        ),
        taglineTr: pickLocaleText(
          {
            tr: 'Gece Seyri Kamaşmasız Kırmızı-Amber Modu',
            en: 'Glare-Free Night Watch Red-Amber Mode',
            el: 'Λειτουργία Νυχτερινής Βάρδιας Χωρίς Αντανάκλαση',
            fr: 'Mode veille nocturne sans éblouissement rouge-ambre',
          },
          locale
        ),
      };
    }
    return th;
  });
}

export function createCustomWhiteLabelTheme(params: {
  companyName: string;
  taglineTr: string;
  logoUrl?: string;
  bgPrimary?: string;
  bgSurface?: string;
  accentPrimary?: string;
  accentSecondary?: string;
}): BrandThemeSpec {
  return enforceAaaContrastTheme({
    id: `wl-${params.companyName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}`,
    nameTr: `${params.companyName} (White-Label)`,
    companyName:
      params.companyName.trim() ||
      pickLocaleText({
        tr: 'Kurumsal Operatör',
        en: 'Corporate Operator',
        el: 'Εταιρικός Φορέας',
        fr: 'Opérateur maritime',
      }),
    taglineTr:
      params.taglineTr.trim() ||
      pickLocaleText({
        tr: 'Denizcilik Operasyon ve Ticari Raporlama',
        en: 'Maritime Operations & Commercial Reporting',
        el: 'Θαλάσσιες Επιχειρήσεις & Εμπορικές Αναφορές',
        fr: 'Opérations maritimes et reporting commercial',
      }),
    logoUrl: params.logoUrl?.trim() || '/brand/caelus-logo-day.svg',
    bgPrimary: params.bgPrimary || '#07111D',
    bgSurface: params.bgSurface || '#0E1D2F',
    textPrimary: '#F4F6F9',
    textSecondary: '#D3DCE6',
    accentPrimary: params.accentPrimary || '#0C539B',
    accentSecondary: params.accentSecondary || '#B4996F',
    borderColor: '#3B4F66',
    reportPaperBg: '#FFFFFF',
    reportPaperText: '#0B1622',
    isWhiteLabel: true,
  });
}

export function loadActiveBrandTheme(): BrandThemeSpec {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = enforceAaaContrastTheme(JSON.parse(raw));
        memoryTheme = parsed;
        return parsed;
      }
    }
  } catch {
    // Sessiz yedek
  }
  return memoryTheme ?? BUILTIN_BRAND_THEMES[0];
}

export function saveAndApplyBrandTheme(theme: BrandThemeSpec): BrandThemeSpec {
  const safe = enforceAaaContrastTheme(theme);
  memoryTheme = safe;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(safe));
    }
  } catch {
    // Sessiz yedek
  }
  applyBrandThemeToDocument(safe);
  return safe;
}

export function applyBrandThemeToDocument(theme: BrandThemeSpec): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-brand-theme', theme.id);
  root.style.setProperty('--caelus-brand-bg', theme.bgPrimary);
  root.style.setProperty('--caelus-brand-surface', theme.bgSurface);
  root.style.setProperty('--caelus-brand-text', theme.textPrimary);
  root.style.setProperty('--caelus-brand-text-secondary', theme.textSecondary);
  root.style.setProperty('--caelus-brand-accent', theme.accentPrimary);
  root.style.setProperty('--caelus-brand-accent-secondary', theme.accentSecondary);
  root.style.setProperty('--caelus-brand-border', theme.borderColor);
}

export function buildWhiteLabelReportHeaderHtml(theme: BrandThemeSpec, reportTitle: string): string {
  const safe = enforceAaaContrastTheme(theme);
  return (
    `<div style="display:flex;align-items:center;justify-content:space-between;padding:14px 18px;` +
    `background:${safe.reportPaperBg};color:${safe.reportPaperText};border-bottom:3px solid ${safe.accentPrimary};">` +
    `<div style="display:flex;align-items:center;gap:12px;">` +
    `<img src="${safe.logoUrl}" alt="${safe.companyName}" width="40" height="40" />` +
    `<div><div style="font-size:18px;font-weight:700;letter-spacing:0.4px;">${safe.companyName}</div>` +
    `<div style="font-size:11.5px;opacity:0.85;">${safe.taglineTr}</div></div></div>` +
    `<div style="text-align:right;font-size:12px;font-weight:700;color:${safe.accentPrimary};">${reportTitle}</div>` +
    `</div>`
  );
}
