/**
 * CAELUS OS — Project Fluent (@fluent/bundle) + ICU4X-Aligned Localization Engine
 * Zero-missing translation runtime across tr-TR, en-US, el-GR, and fr-FR.
 */
import { FluentBundle, FluentResource, type FluentVariable } from '@fluent/bundle';
import trFtlRaw from './locales/tr-TR.ftl?raw';
import enFtlRaw from './locales/en-US.ftl?raw';
import elFtlRaw from './locales/el-GR.ftl?raw';
import frFtlRaw from './locales/fr-FR.ftl?raw';

export type Bcp47Locale = 'tr-TR' | 'en-US' | 'el-GR' | 'fr-FR';
export type ShortLocale = 'tr' | 'en' | 'el' | 'fr';

export const BCP47_LOCALES: readonly Bcp47Locale[] = ['tr-TR', 'en-US', 'el-GR', 'fr-FR'] as const;

export const SHORT_TO_BCP47: Record<ShortLocale, Bcp47Locale> = {
  tr: 'tr-TR',
  en: 'en-US',
  el: 'el-GR',
  fr: 'fr-FR',
};

export const BCP47_TO_SHORT: Record<Bcp47Locale, ShortLocale> = {
  'tr-TR': 'tr',
  'en-US': 'en',
  'el-GR': 'el',
  'fr-FR': 'fr',
};

const RAW_FTL_BY_LOCALE: Record<Bcp47Locale, string> = {
  'tr-TR': trFtlRaw,
  'en-US': enFtlRaw,
  'el-GR': elFtlRaw,
  'fr-FR': frFtlRaw,
};

function buildBundle(locale: Bcp47Locale, source: string): FluentBundle {
  const bundle = new FluentBundle(locale, { useIsolating: false });
  const resource = new FluentResource(source);
  bundle.addResource(resource, { allowOverrides: false });
  return bundle;
}

const FLUENT_BUNDLES: Record<Bcp47Locale, FluentBundle> & Partial<Record<string, FluentBundle>> = {
  'tr-TR': buildBundle('tr-TR', RAW_FTL_BY_LOCALE['tr-TR']),
  'en-US': buildBundle('en-US', RAW_FTL_BY_LOCALE['en-US']),
  'el-GR': buildBundle('el-GR', RAW_FTL_BY_LOCALE['el-GR']),
  'fr-FR': buildBundle('fr-FR', RAW_FTL_BY_LOCALE['fr-FR']),
};

/** Adds the words of a language fetched after start. */
export function addFluentLocale(bcp47: string, source: string): void {
  FLUENT_BUNDLES[bcp47] ??= buildBundle(bcp47 as Bcp47Locale, source);
}

export function normalizeBcp47Locale(locale: ShortLocale | Bcp47Locale): Bcp47Locale {
  if (locale in FLUENT_BUNDLES) return locale as Bcp47Locale;
  return SHORT_TO_BCP47[locale as ShortLocale] ?? 'en-US';
}

export function getFluentBundle(locale: ShortLocale | Bcp47Locale): FluentBundle {
  return FLUENT_BUNDLES[normalizeBcp47Locale(locale)];
}

/**
 * Formats a Project Fluent message ID with typed variables and grammatical plural/case agreement.
 */
export function formatFluent(
  locale: ShortLocale | Bcp47Locale,
  id: string,
  args?: Record<string, FluentVariable>
): string {
  const bcp = normalizeBcp47Locale(locale);
  const candidateOrder: Bcp47Locale[] = [bcp];
  if (!candidateOrder.includes('en-US')) candidateOrder.push('en-US');
  if (!candidateOrder.includes('tr-TR')) candidateOrder.push('tr-TR');

  for (const candidate of candidateOrder) {
    const bundle = FLUENT_BUNDLES[candidate];
    const msg = bundle?.getMessage(id);
    if (bundle && msg?.value) {
      const errors: Error[] = [];
      const formatted = bundle.formatPattern(msg.value, args, errors);
      if (formatted.trim().length > 0) return formatted;
    }
  }

  for (const candidate of candidateOrder) {
    const bundle = FLUENT_BUNDLES[candidate];
    const noData = bundle?.getMessage('status-no-data');
    if (bundle && noData?.value) {
      return bundle.formatPattern(noData.value);
    }
  }
  return '—';
}

export interface CaelusDiagnosticPayload {
  readonly key?: string;
  readonly i18nKey?: string;
  readonly params?: Record<string, FluentVariable>;
  readonly diagnostic?: {
    readonly i18nKey: string;
    readonly params?: Record<string, FluentVariable>;
  };
}

/**
 * Renders CARBON's typed CaelusDiagnostic keys directly through Project Fluent.
 * Accepts both NEON `{ key, params }` and CARBON wire `{ i18nKey, params }` / `DiagnosticEvent`.
 */
export function formatCaelusDiagnostic(
  locale: ShortLocale | Bcp47Locale,
  diagnostic: string | CaelusDiagnosticPayload,
  params?: Record<string, FluentVariable>
): string {
  if (typeof diagnostic === 'string') {
    return formatFluent(locale, diagnostic, params);
  }
  const inner = diagnostic.diagnostic;
  const key = inner?.i18nKey ?? diagnostic.i18nKey ?? diagnostic.key ?? 'diag-fail-closed-data-missing';
  const mergedParams: Record<string, FluentVariable> = {
    ...inner?.params,
    ...diagnostic.params,
    ...params,
  };
  // Maritime identifiers (IMO / MMSI) must never be formatted with locale thousands separators (e.g. 9.552.071)
  for (const idField of ['imo_candidate', 'vessel_imo', 'imo', 'mmsi']) {
    if (typeof mergedParams[idField] === 'number') {
      mergedParams[idField] = String(mergedParams[idField]);
    }
  }
  return formatFluent(locale, key, mergedParams);
}

/**
 * ICU4X-aligned locale-aware maritime number formatter (tabular-safe Latin digits).
 */
export function formatMaritimeNumber(
  locale: ShortLocale | Bcp47Locale,
  value: number | null | undefined,
  decimals = 0
): string {
  const bcp = normalizeBcp47Locale(locale);
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return formatFluent(bcp, 'status-no-data');
  }
  return new Intl.NumberFormat(bcp, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    numberingSystem: 'latn',
  }).format(value);
}

/**
 * ICU4X-aligned WGS84 maritime coordinate formatter (e.g. 38.4237° N, 026.8542° E).
 */
export function formatMaritimeCoord(
  locale: ShortLocale | Bcp47Locale,
  valueDeg: number | null | undefined,
  axis: 'lat' | 'lon'
): string {
  const bcp = normalizeBcp47Locale(locale);
  if (valueDeg === null || valueDeg === undefined || !Number.isFinite(valueDeg)) {
    return formatFluent(bcp, 'status-no-data');
  }
  const hemi = axis === 'lat' ? (valueDeg >= 0 ? 'N' : 'S') : valueDeg >= 0 ? 'E' : 'W';
  const absNum = new Intl.NumberFormat(bcp, {
    minimumIntegerDigits: axis === 'lat' ? 2 : 3,
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
    numberingSystem: 'latn',
  }).format(Math.abs(valueDeg));
  return `${absNum}° ${hemi}`;
}
