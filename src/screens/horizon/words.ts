/**
 * Words of the horizon pages in the ten languages added after the first four. One file per language,
 * fetched when a page opens in it; until it arrives, or without a connection, the page is in English.
 */
import { useEffect, useState } from 'react';
import { useI18n, type CaelusLocale } from '../../i18n';
import { isExtraLocale, type ExtraLocale } from '../../i18n/extraLocales';
import type { DayEndCopy } from './dayEndCopy';
import type { DeckLogCopy } from './deckLogCopy';
import type { LettersCopy } from './lettersCopy';
import type { PageCopy } from './pageCopy';
import type { VaultCopy } from './vaultCopy';

export interface HorizonWords {
  readonly page: PageCopy;
  readonly vault: VaultCopy;
  readonly letters: LettersCopy;
  readonly deckLog: DeckLogCopy;
  readonly dayEnd: DayEndCopy;
}

const LOADERS: Record<ExtraLocale, () => Promise<{ words: HorizonWords }>> = {
  es: () => import('./words/es'),
  de: () => import('./words/de'),
  it: () => import('./words/it'),
  pl: () => import('./words/pl'),
  nb: () => import('./words/nb'),
  hr: () => import('./words/hr'),
  ru: () => import('./words/ru'),
  uk: () => import('./words/uk'),
  zh: () => import('./words/zh'),
  ar: () => import('./words/ar'),
};

const loaded: Partial<Record<ExtraLocale, HorizonWords>> = {};

export const loadHorizonWords = async (code: ExtraLocale): Promise<HorizonWords> => (loaded[code] ??= (await LOADERS[code]()).words);

/** The words of one page in the language on the screen; `base` holds the first four. */
export function useHorizonWords<K extends keyof HorizonWords>(part: K, base: Record<CaelusLocale, HorizonWords[K]>): HorizonWords[K] {
  const { locale, uiLocale } = useI18n();
  const extra = isExtraLocale(uiLocale) ? uiLocale : null;
  const [, arrived] = useState<ExtraLocale | null>(null);
  useEffect(() => {
    if (!extra || loaded[extra]) return;
    let live = true;
    loadHorizonWords(extra).then(() => live && arrived(extra), () => undefined);
    return () => {
      live = false;
    };
  }, [extra]);
  return (extra && loaded[extra]?.[part]) || (base[locale] ?? base.en);
}
