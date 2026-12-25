/**
 * Lazy on-demand loader & synchronous cache for K7 Phases 6–10 extra languages
 * (`es`, `de`, `it`, `pl`, `nb`, `hr`, `ru`, `uk`, `zh`, `ar`).
 *
 * Keeps zero static references to domain core maps so each screen only bundles its own
 * 4-language core copy while each extra language emits as its own lazy chunk.
 */
import { useEffect, useState } from 'react';
import { getActiveUiLocale } from '../../activeLocale';
import { isExtraLocale, type ExtraLocale } from '../../extraLocales';
import { useI18n, type CaelusLocale, type UiLocale } from '../../index';
import type { K7ExtraLocaleBundle } from './types';

const EXTRA_K7_LOADERS: Record<ExtraLocale, () => Promise<{ k7Copy: K7ExtraLocaleBundle }>> = {
  es: () => import('./es'),
  de: () => import('./de'),
  it: () => import('./it'),
  pl: () => import('./pl'),
  nb: () => import('./nb'),
  hr: () => import('./hr'),
  ru: () => import('./ru'),
  uk: () => import('./uk'),
  zh: () => import('./zh'),
  ar: () => import('./ar'),
};

const EXTRA_K7_CACHE: Partial<Record<ExtraLocale, K7ExtraLocaleBundle>> = {};
const PENDING_K7_LOADS = new Map<ExtraLocale, Promise<K7ExtraLocaleBundle | null>>();

/** Loads the K7 extra locale bundle on demand and caches it synchronously. */
export async function loadK7LocaleBundle(locale: UiLocale): Promise<K7ExtraLocaleBundle | null> {
  if (!isExtraLocale(locale)) return null;
  const cached = EXTRA_K7_CACHE[locale];
  if (cached) return cached;
  const pending = PENDING_K7_LOADS.get(locale);
  if (pending) return pending;

  const task = EXTRA_K7_LOADERS[locale]()
    .then((mod) => {
      EXTRA_K7_CACHE[locale] = mod.k7Copy;
      return mod.k7Copy;
    })
    .catch(() => null)
    .finally(() => {
      PENDING_K7_LOADS.delete(locale);
    });

  PENDING_K7_LOADS.set(locale, task);
  return task;
}

/** Synchronous cache lookup for an extra K7 locale bundle (null if core or not yet loaded). */
export function getCachedK7LocaleBundle(locale: UiLocale): K7ExtraLocaleBundle | null {
  if (!isExtraLocale(locale)) return null;
  return EXTRA_K7_CACHE[locale] ?? null;
}

/** Resolves domain copy synchronously, falling back to English while an extra locale chunk loads. */
export function getK7DomainCopy<K extends keyof K7ExtraLocaleBundle>(
  locale: UiLocale,
  domain: K,
  coreMap: Readonly<Record<CaelusLocale, K7ExtraLocaleBundle[K]>>,
): K7ExtraLocaleBundle[K] {
  if (!isExtraLocale(locale)) {
    return coreMap[locale] ?? coreMap.en;
  }
  const cached = EXTRA_K7_CACHE[locale];
  return cached ? cached[domain] : coreMap.en;
}

/**
 * Resolves the active 14-language UI locale from `I18nProvider` context, falling back to the
 * runtime `getActiveUiLocale()` signal when a component is mounted standalone without a provider.
 */
export function useK7UiLocale(): UiLocale {
  const { uiLocale } = useI18n();
  return uiLocale !== 'en' ? uiLocale : getActiveUiLocale();
}

/**
 * React hook returning domain copy for any of the 14 UI languages.
 * Core languages (`tr`, `en`, `el`, `fr`) resolve synchronously; extra languages fall back
 * safely to English until their lazy chunk resolves and then re-render immediately from cache.
 */
export function useK7DomainCopy<K extends keyof K7ExtraLocaleBundle>(
  domain: K,
  coreMap: Readonly<Record<CaelusLocale, K7ExtraLocaleBundle[K]>>,
  explicitLocale?: UiLocale,
): K7ExtraLocaleBundle[K] {
  const activeUiLocale = useK7UiLocale();
  const locale = explicitLocale ?? activeUiLocale;
  const [, setLoadedRev] = useState(0);

  useEffect(() => {
    if (!isExtraLocale(locale) || EXTRA_K7_CACHE[locale]) return;
    let alive = true;
    void loadK7LocaleBundle(locale).then((loaded) => {
      if (alive && loaded) setLoadedRev((n) => n + 1);
    });
    return () => {
      alive = false;
    };
  }, [locale]);

  return getK7DomainCopy(locale, domain, coreMap);
}
