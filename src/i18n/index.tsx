/**
 * CAELUS OS — Compile-Time Zero-Leak 4-Locale i18n Engine (TR / EN / EL / FR)
 *
 * Enforces strict TypeScript `CustomTypeOptions` + deep `I18nKey` parity across all target locales,
 * maritime enum/code routing (`tEnum` / `tCode`), and `Intl.NumberFormat` / `Intl.DateTimeFormat`.
 */

import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { FluentVariable } from '@fluent/bundle';
import trDict from '../locales/tr.json';
import enDict from '../locales/en.json';
import elDict from '../locales/el.json';
import frDict from '../locales/fr.json';
import { setActiveLocale, setActiveUiLocale } from './activeLocale';
import { EXTRA_LOCALES, EXTRA_METADATA, isExtraLocale, loadExtraWords, type ExtraLocale } from './extraLocales';
import {
  addFluentLocale,
  BCP47_TO_SHORT,
  formatCaelusDiagnostic,
  formatFluent,
  formatMaritimeCoord,
  formatMaritimeNumber,
  SHORT_TO_BCP47,
  type Bcp47Locale,
  type CaelusDiagnosticPayload,
} from './fluentEngine';

export type { Bcp47Locale, CaelusDiagnosticPayload } from './fluentEngine';
export {
  BCP47_LOCALES,
  BCP47_TO_SHORT,
  SHORT_TO_BCP47,
  formatCaelusDiagnostic,
  formatFluent,
  formatMaritimeCoord,
  formatMaritimeNumber,
} from './fluentEngine';

export {
  getActiveLocale,
  setActiveLocale,
  getActiveIntlLocale,
  pickLocaleText,
} from './activeLocale';
export {
  localizeFeedModeLabel,
  localizeFeedName,
  localizeStraitName,
  localizeStraitTreaty,
  localizeSparkGateRegulation,
  localizeImoStageLabel,
  localizeBrainTierRole,
  localizeResearchCitationText,
  localizePortRegionLabel,
  localizeV7HypothesisTitle,
  localizeV7AgentPurpose,
  localizeV7CoreName,
  localizeV7OnnxSlotState,
  localizeV7StrategyTitle,
  localizeV7PolicyCode,
  localizeV7SelfCritique,
} from './runtimeLocalizer';
/** The four languages the whole app is written in. */
export type CaelusLocale = 'tr' | 'en' | 'el' | 'fr';
/** Every language the list offers. */
export type UiLocale = CaelusLocale | ExtraLocale;

export const SUPPORTED_LOCALES: readonly CaelusLocale[] = ['tr', 'en', 'el', 'fr'] as const;
/** Everything the language list offers. */
export const ALL_LOCALES: readonly UiLocale[] = [...SUPPORTED_LOCALES, ...EXTRA_LOCALES];

/** For text that is written in the four languages only. */
export const baseLocale = (locale: UiLocale): CaelusLocale => (isExtraLocale(locale) ? 'en' : locale);
export const USER_LOCALE_STORAGE_KEY = 'caelus.user.locale.v1';

export function readStoredUserLocale(
  storage?: Pick<Storage, 'getItem'> | null
): UiLocale | null {
  try {
    const st = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    const saved = st?.getItem(USER_LOCALE_STORAGE_KEY);
    const found = ALL_LOCALES.find((code) => code === saved);
    if (found) return found;
  } catch {
    // ignore storage restrictions
  }
  return null;
}

export function writeStoredUserLocale(
  locale: UiLocale,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  try {
    const st = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    st?.setItem(USER_LOCALE_STORAGE_KEY, locale);
  } catch {
    // ignore storage restrictions
  }
}

export const LOCALE_METADATA: Record<
  UiLocale,
  { code: UiLocale; shortLabel: string; nativeLabel: string; speechLang: string; intlLocale: string }
> = {
  tr: { code: 'tr', shortLabel: 'TR', nativeLabel: 'Türkçe', speechLang: 'tr-TR', intlLocale: 'tr-TR' },
  en: { code: 'en', shortLabel: 'EN', nativeLabel: 'English', speechLang: 'en-US', intlLocale: 'en-US' },
  el: { code: 'el', shortLabel: 'EL', nativeLabel: 'Ελληνικά', speechLang: 'el-GR', intlLocale: 'el-GR' },
  fr: { code: 'fr', shortLabel: 'FR', nativeLabel: 'Français', speechLang: 'fr-FR', intlLocale: 'fr-FR' },
  ...(Object.fromEntries(
    EXTRA_LOCALES.map((code) => [
      code,
      { code, shortLabel: code.toUpperCase(), nativeLabel: EXTRA_METADATA[code].nativeLabel, speechLang: EXTRA_METADATA[code].bcp47, intlLocale: EXTRA_METADATA[code].bcp47 },
    ])
  ) as Record<ExtraLocale, { code: ExtraLocale; shortLabel: string; nativeLabel: string; speechLang: string; intlLocale: string }>),
};

export type I18nDictionary = typeof trDict;

/**
 * Compile-time `CustomTypeOptions` contract mirroring strict typed i18n registries
 * (100% key parity guaranteed by `scripts/audit-i18n.mjs` + TypeScript `satisfies`).
 */
export interface CustomTypeOptions {
  defaultNS: 'translation';
  returnNull: false;
  resources: {
    translation: I18nDictionary;
  };
}

type JoinKey<K, P> = K extends string
  ? P extends string
    ? `${K}.${P}`
    : never
  : never;

type DotPaths<T> = {
  [K in keyof T & string]: T[K] extends Record<string, unknown>
    ? JoinKey<K, DotPaths<T[K]>>
    : K;
}[keyof T & string];

export type I18nKey = DotPaths<I18nDictionary>;

export type EnumDomain = keyof I18nDictionary['enums'];

export const I18N_DICTIONARIES: Record<CaelusLocale, I18nDictionary> = {
  tr: trDict,
  en: enDict,
  el: elDict,
  fr: frDict,
};

/** Filled as languages are fetched; each holds only what has been translated. */
const EXTRA_DICTIONARIES: Partial<Record<ExtraLocale, Record<string, unknown>>> = {};
const PENDING_LOADS = new Map<ExtraLocale, Promise<boolean>>();

/** Fetches an extra language chunk on demand; returns false if offline/unavailable so English stays active. */
export async function loadLocale(
  locale: UiLocale,
  loader: (code: ExtraLocale) => Promise<{ ftl: string; dictionary: Record<string, Record<string, string>> }> = loadExtraWords
): Promise<boolean> {
  if (!isExtraLocale(locale) || EXTRA_DICTIONARIES[locale]) return true;
  if (loader === loadExtraWords) {
    const pending = PENDING_LOADS.get(locale);
    if (pending) return pending;
  }
  const task = loader(locale)
    .then((words) => {
      addFluentLocale(EXTRA_METADATA[locale].bcp47, words.ftl);
      EXTRA_DICTIONARIES[locale] = words.dictionary;
      return true;
    })
    .catch(() => false)
    .finally(() => {
      if (loader === loadExtraWords) PENDING_LOADS.delete(locale);
    });
  if (loader === loadExtraWords) PENDING_LOADS.set(locale, task);
  return task;
}

function dictionaryOf(locale: UiLocale): Record<string, unknown> {
  const own = isExtraLocale(locale) ? EXTRA_DICTIONARIES[locale] : I18N_DICTIONARIES[locale];
  return (own ?? I18N_DICTIONARIES.en) as Record<string, unknown>;
}

function resolvePath(dict: Record<string, unknown>, key: string): string | undefined {
  const parts = key.split('.');
  let cur: unknown = dict;
  for (const part of parts) {
    if (cur && typeof cur === 'object' && part in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return typeof cur === 'string' && cur.trim().length > 0 ? cur : undefined;
}

/**
 * Translates a compile-time checked key (or dynamic path) with `{{var}}` interpolation.
 */
export function translate(
  locale: UiLocale,
  key: I18nKey | (string & {}),
  vars?: Record<string, string | number>
): string {
  const dict = dictionaryOf(locale);
  let template =
    resolvePath(dict, key) ??
    resolvePath(I18N_DICTIONARIES.en as unknown as Record<string, unknown>, key) ??
    resolvePath(I18N_DICTIONARIES.tr as unknown as Record<string, unknown>, key) ??
    key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      template = template.replace(new RegExp(`\\{\\{${k}\\}\\}`, 'g'), String(v));
    }
  }
  return template;
}

/**
 * Translates an API, solver (Z3/HiGHS), agency accreditation/service, or BIMCO SOF enum code.
 */
export function tEnum(locale: UiLocale, domain: EnumDomain, code: string | null | undefined): string {
  if (!code) return '—';
  const pathKey = `enums.${domain}.${code}`;
  const dict = dictionaryOf(locale);
  return (
    resolvePath(dict, pathKey) ??
    resolvePath(I18N_DICTIONARIES.en as unknown as Record<string, unknown>, pathKey) ??
    code
  );
}

/**
 * Translates a generic solver/API status code across all `enums.*` namespaces.
 */
export function tCode(locale: UiLocale, code: string | null | undefined): string {
  if (!code) return '—';
  const domains: EnumDomain[] = ['solver', 'sofEvent', 'accreditation', 'service'];
  const dict = dictionaryOf(locale);
  const enDictRaw = I18N_DICTIONARIES.en as unknown as Record<string, unknown>;
  for (const domain of domains) {
    const resolved = resolvePath(dict, `enums.${domain}.${code}`);
    if (resolved) return resolved;
  }
  if (dict !== enDictRaw) {
    for (const domain of domains) {
      const fallback = resolvePath(enDictRaw, `enums.${domain}.${code}`);
      if (fallback) return fallback;
    }
  }
  return code;
}

export function getSpeechLangCode(locale: UiLocale): string {
  return LOCALE_METADATA[locale]?.speechLang ?? 'en-US';
}

export function getIntlLocale(locale: UiLocale): string {
  return LOCALE_METADATA[locale]?.intlLocale ?? 'en-US';
}

/**
 * Locale-aware numeric formatter returning `'—'` strictly for `null` / `undefined` / non-finite values.
 */
export function formatNumber(
  locale: UiLocale,
  value: number | null | undefined,
  options?: Intl.NumberFormatOptions
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat(getIntlLocale(locale), options).format(value);
}

/**
 * Locale-aware UTC timestamp formatter returning `'—'` strictly for `null` / invalid timestamps.
 */
export function formatDateTimeUtc(locale: UiLocale, isoString: string | null | undefined): string {
  if (!isoString) return '—';
  const ts = Date.parse(isoString);
  if (!Number.isFinite(ts)) return '—';
  return new Intl.DateTimeFormat(getIntlLocale(locale), {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  }).format(new Date(ts));
}

/**
 * Formats a verified duration in minutes via `Intl.NumberFormat` + localized unit, or `'—'` when null.
 */
export function formatDurationMinutes(
  locale: UiLocale,
  minutes: number | null | undefined
): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '—';
  const roundedTotal = Math.round(minutes);
  const sign = roundedTotal < 0 ? '-' : '';
  const absTotal = Math.abs(roundedTotal);
  const hrs = Math.floor(absTotal / 60);
  const rem = absTotal % 60;
  const unitMin = translate(locale, 'sof.minutesUnit');
  const unitHr = locale === 'tr' ? 'sa' : locale === 'el' ? 'ω' : 'h';
  const unitShortMin = locale === 'tr' ? 'dk' : locale === 'el' ? 'λ' : locale === 'fr' ? 'min' : 'm';
  if (hrs === 0) {
    return `${sign}${formatNumber(locale, rem, { maximumFractionDigits: 0 })} ${unitMin}`;
  }
  return `${sign}${formatNumber(locale, hrs, { maximumFractionDigits: 0 })}${unitHr} ${formatNumber(locale, rem, {
    minimumIntegerDigits: 2,
    maximumFractionDigits: 0,
  })}${unitShortMin}`;
}

export function getLocalizedReportStrings(locale: CaelusLocale, operatingDays: number) {
  return {
    title: translate(locale, 'report.title'),
    kpiEbitda: translate(locale, 'report.kpiEbitda'),
    kpiBreakeven: translate(locale, 'report.kpiBreakeven'),
    kpiPaybackNpv: translate(locale, 'report.kpiPaybackNpv'),
    kpiSafetyClass: translate(locale, 'report.kpiSafetyClass'),
    sectionChannels: translate(locale, 'report.sectionChannels', { days: operatingDays }),
    colChannel: translate(locale, 'report.colChannel'),
    colShare: translate(locale, 'report.colShare'),
    colAnnualPax: translate(locale, 'report.colAnnualPax'),
    colCommission: translate(locale, 'report.colCommission'),
    colNetRevenue: translate(locale, 'report.colNetRevenue'),
    sectionMaintenance: translate(locale, 'report.sectionMaintenance'),
    rowClassSurvey: translate(locale, 'report.rowClassSurvey'),
    rowDryDock: translate(locale, 'report.rowDryDock'),
    rowMainEngine: translate(locale, 'report.rowMainEngine'),
    rowWaterjet: translate(locale, 'report.rowWaterjet'),
    rowSafetyCert: translate(locale, 'report.rowSafetyCert'),
    rowTotalMaint: translate(locale, 'report.rowTotalMaint'),
    intlLocale: getIntlLocale(locale),
  };
}

interface I18nContextValue {
  /** The language for text written in the four base languages; 'en' under any other. */
  locale: CaelusLocale;
  /** The language the user chose. */
  uiLocale: UiLocale;
  bcp47Locale: Bcp47Locale;
  setLocale: (next: UiLocale) => void;
  setBcp47Locale: (next: Bcp47Locale) => void;
  cycleLocale: () => void;
  t: (key: I18nKey | (string & {}), vars?: Record<string, string | number>) => string;
  tf: (id: string, args?: Record<string, FluentVariable>) => string;
  tDiag: (
    diagnostic: string | CaelusDiagnosticPayload,
    params?: Record<string, FluentVariable>
  ) => string;
  tEnum: (domain: EnumDomain, code: string | null | undefined) => string;
  tCode: (code: string | null | undefined) => string;
  fmtNum: (value: number | null | undefined, options?: Intl.NumberFormatOptions) => string;
  fmtMaritimeNum: (value: number | null | undefined, decimals?: number) => string;
  fmtCoord: (valueDeg: number | null | undefined, axis: 'lat' | 'lon') => string;
  fmtUtc: (isoString: string | null | undefined) => string;
  fmtDuration: (minutes: number | null | undefined) => string;
  speechLang: string;
  intlLocale: string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'en',
  uiLocale: 'en',
  bcp47Locale: 'en-US',
  setLocale: () => {},
  setBcp47Locale: () => {},
  cycleLocale: () => {},
  t: (key, vars) => translate('en', key, vars),
  tf: (id, args) => formatFluent('en-US', id, args),
  tDiag: (diag, params) => formatCaelusDiagnostic('en-US', diag, params),
  tEnum: (domain, code) => tEnum('en', domain, code),
  tCode: (code) => tCode('en', code),
  fmtNum: (v, opts) => formatNumber('en', v, opts),
  fmtMaritimeNum: (v, dec) => formatMaritimeNumber('en-US', v, dec),
  fmtCoord: (v, axis) => formatMaritimeCoord('en-US', v, axis),
  fmtUtc: (iso) => formatDateTimeUtc('en', iso),
  fmtDuration: (m) => formatDurationMinutes('en', m),
  speechLang: 'en-US',
  intlLocale: 'en-US',
});

const bcp47Of = (locale: UiLocale): Bcp47Locale => (isExtraLocale(locale) ? (EXTRA_METADATA[locale].bcp47 as Bcp47Locale) : SHORT_TO_BCP47[locale]);

function markDocument(locale: UiLocale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = bcp47Of(locale);
  document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
}

export const I18nProvider: React.FC<{
  initialLocale?: UiLocale;
  children: React.ReactNode;
}> = ({ initialLocale = 'en', children }) => {
  const [locale, setLocaleState] = useState<UiLocale>(() => {
    setActiveLocale(baseLocale(initialLocale));
    setActiveUiLocale(initialLocale);
    return initialLocale;
  });

  const [loadedRev, setLoadedRev] = useState(0);

  useEffect(() => {
    setActiveLocale(baseLocale(locale));
    setActiveUiLocale(locale);
    markDocument(locale);
    let gone = false;
    // Until its words arrive, a newly chosen language shows English.
    if (isExtraLocale(locale)) {
      void loadLocale(locale).then((ok) => {
        if (!gone && ok) setLoadedRev((n) => n + 1);
      });
    }
    return () => {
      gone = true;
    };
  }, [locale]);

  const value = useMemo<I18nContextValue>(() => {
    const bcp47Locale = bcp47Of(locale);
    const applyLocale = (next: UiLocale) => {
      setActiveLocale(baseLocale(next));
      setActiveUiLocale(next);
      writeStoredUserLocale(next);
      setLocaleState(next);
      markDocument(next);
    };
    return {
      locale: baseLocale(locale),
      uiLocale: locale,
      bcp47Locale,
      setLocale: applyLocale,
      setBcp47Locale: (nextBcp) => applyLocale(BCP47_TO_SHORT[nextBcp] ?? 'en'),
      cycleLocale: () => {
        setLocaleState((prev) => {
          const idx = SUPPORTED_LOCALES.indexOf(baseLocale(prev));
          const next = SUPPORTED_LOCALES[(idx + 1) % SUPPORTED_LOCALES.length];
          setActiveLocale(baseLocale(next));
          setActiveUiLocale(next);
          writeStoredUserLocale(next);
          markDocument(next);
          return next;
        });
      },
      t: (key, vars) => translate(locale, key, vars),
      tf: (id, args) => formatFluent(bcp47Locale, id, args),
      tDiag: (diag, params) => formatCaelusDiagnostic(bcp47Locale, diag, params),
      tEnum: (domain, code) => tEnum(locale, domain, code),
      tCode: (code) => tCode(locale, code),
      fmtNum: (v, opts) => formatNumber(locale, v, opts),
      fmtMaritimeNum: (v, dec) => formatMaritimeNumber(bcp47Locale, v, dec),
      fmtCoord: (v, axis) => formatMaritimeCoord(bcp47Locale, v, axis),
      fmtUtc: (iso) => formatDateTimeUtc(locale, iso),
      fmtDuration: (m) => formatDurationMinutes(locale, m),
      speechLang: getSpeechLangCode(locale),
      intlLocale: getIntlLocale(locale),
    };
  }, [locale, loadedRev]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
