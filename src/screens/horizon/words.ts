/**
 * Words of all promoted Horizon pages in the ten languages added after the first four.
 * One lazy-loaded file per language (`words/<lang>.ts`), fetched on demand when a page opens
 * in that language; the main entry bundle stays untouched and <= 250 KB gzip.
 */
import { useEffect, useState } from 'react';
import { useI18n, type CaelusLocale } from '../../i18n';
import { isExtraLocale, type ExtraLocale } from '../../i18n/extraLocales';
import type { AgentsCopy } from './agentsCopy';
import type { CompanyCopy } from './companyCopy';
import type { CrewCopy } from './crewCopy';
import type { DataStatusCopy } from './dataStatusCopy';
import type { DayEndCopy } from './dayEndCopy';
import type { DeckLogCopy } from './deckLogCopy';
import type { DemoCopy } from './demoCopy';
import type { DesignSystemCopy } from './designSystemCopy';
import type { ExportsCopy } from './exportsCopy';
import type { FieldModeCopy } from './fieldModeCopy';
import type { GaugesCopy } from './gaugesCopy';
import type { GazetteCopy } from './gazetteCopy';
import type { HowItWorksCopy } from './howItWorksCopy';
import type { LettersCopy } from './lettersCopy';
import type { MarketCopy } from './marketCopy';
import type { ModuleScreensCopy } from './moduleCopy';
import type { PageCopy } from './pageCopy';
import type { PassageCopy } from './passageCopy';
import type { SeaMapCopy } from './seaMapCopy';
import type { SettingsCopy } from './settingsCopy';
import type { StraitsPageCopy } from './straitsPageCopy';
import type { VaultCopy } from './vaultCopy';
import type { VerificationCopy } from './verificationCopy';
import type { VoyageStartCopy } from './voyageStartCopy';
import type { VoyageToolCopy } from './voyageToolCopy';

export interface HorizonWords {
  readonly page: PageCopy;
  readonly vault: VaultCopy;
  readonly letters: LettersCopy;
  readonly deckLog: DeckLogCopy;
  readonly dayEnd: DayEndCopy;
  readonly gauges: GaugesCopy;
  readonly gazette: GazetteCopy;
  readonly settings: SettingsCopy;
  readonly market: MarketCopy;
  readonly company: CompanyCopy;
  readonly voyageStart: VoyageStartCopy;
  readonly crew: CrewCopy;
  readonly voyageTool: VoyageToolCopy;
  readonly agents: AgentsCopy;
  readonly dataStatus: DataStatusCopy;
  readonly verification: VerificationCopy;
  readonly exports: ExportsCopy;
  readonly fieldMode: FieldModeCopy;
  readonly demo: DemoCopy;
  readonly howItWorks: HowItWorksCopy;
  readonly designSystem: DesignSystemCopy;
  readonly straitsPage: StraitsPageCopy;
  readonly seaMap: SeaMapCopy;
  readonly passage: PassageCopy;
  readonly modules: ModuleScreensCopy;
}

export type HorizonPagesWords = Omit<HorizonWords, 'page' | 'vault' | 'letters' | 'deckLog' | 'dayEnd'>;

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

export const loadHorizonWords = async (code: ExtraLocale): Promise<HorizonWords> =>
  (loaded[code] ??= (await LOADERS[code]()).words);

/** The words of one page in the language on the screen; `base` holds the first four. */
export function useHorizonWords<K extends keyof HorizonWords>(
  part: K,
  base: Record<CaelusLocale, HorizonWords[K]>
): HorizonWords[K] {
  const { locale, uiLocale } = useI18n();
  const extra = isExtraLocale(uiLocale) ? uiLocale : null;
  const [, arrived] = useState<ExtraLocale | null>(null);
  useEffect(() => {
    if (!extra || loaded[extra]) return;
    let live = true;
    loadHorizonWords(extra).then(
      () => live && arrived(extra),
      () => undefined
    );
    return () => {
      live = false;
    };
  }, [extra]);
  return (extra && loaded[extra]?.[part]) || (base[locale] ?? base.en);
}
