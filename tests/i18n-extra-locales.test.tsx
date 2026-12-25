import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALL_LOCALES,
  I18nProvider,
  I18N_DICTIONARIES,
  LOCALE_METADATA,
  loadLocale,
  readStoredUserLocale,
  tCode,
  tEnum,
  translate,
  useI18n,
  writeStoredUserLocale,
} from '../src/i18n';
import { EXTRA_LOCALES, loadExtraWords } from '../src/i18n/extraLocales';
import { addFluentLocale, formatFluent } from '../src/i18n/fluentEngine';
import enFtl from '../src/i18n/locales/en-US.ftl?raw';
import { KAHIN_TEXT, spokenDuration, whatToSay, type Lang } from '../src/views/PortEntry/kahin/words';
import { HorizonFrame } from '../src/components/frame/HorizonFrame';
import type { WorkScreenId } from '../src/domain/navigation/workScreens';

afterEach(() => {
  cleanup();
  document.documentElement.dir = 'ltr';
  document.documentElement.lang = 'en-US';
});

const ids = (ftl: string) => [...ftl.matchAll(/^([a-z0-9-]+) = /gm)].map((m) => m[1]);
const vars = (ftl: string, id: string) =>
  (ftl.match(new RegExp(`^${id} = .*$`, 'm'))?.[0].match(/\$[a-z]+/g) ?? []).sort();

const BANNED_UI_WORD_RE = /\b(asistan|assistant|assistent|asistente|assistente|asystent)\b/i;

function Probe() {
  const { tf, t, locale, uiLocale, setLocale, cycleLocale } = useI18n();
  return (
    <>
      <button type="button" onClick={() => setLocale('ar')}>ar</button>
      <button type="button" onClick={() => setLocale('de')}>de</button>
      <button type="button" onClick={cycleLocale}>cycle</button>
      <p data-testid="probe-out">{`${uiLocale}|${locale}|${tf('caelus-sea-listen')}|${t('nav.agencies')}`}</p>
    </>
  );
}

describe('the languages added after the first four', () => {
  it('offers fourteen languages and persists every one of them', () => {
    expect(ALL_LOCALES).toHaveLength(14);
    const bag = new Map<string, string>();
    const storage = {
      getItem: (k: string) => bag.get(k) ?? null,
      setItem: (k: string, v: string) => {
        bag.set(k, v);
      },
    };
    for (const code of ALL_LOCALES) {
      writeStoredUserLocale(code, storage);
      expect(readStoredUserLocale(storage)).toBe(code);
    }
    bag.set('caelus.user.locale.v1', 'xx-unknown');
    expect(readStoredUserLocale(storage)).toBeNull();
    bag.set('caelus.user.locale.v1', '');
    expect(readStoredUserLocale(storage)).toBeNull();
  });

  it('has the same words in each, with the same blanks, non-empty values, and zero banned assistant labels', async () => {
    const loaded = await Promise.all(EXTRA_LOCALES.map(async (code) => ({ code, words: await loadExtraWords(code) })));
    const first = ids(loaded[0].words.ftl);
    for (const { code, words: { ftl, dictionary } } of loaded) {
      expect(ids(ftl), code).toEqual(first);
      for (const id of ids(ftl)) {
        expect(ids(enFtl), id).toContain(id);
        expect(vars(ftl, id), `${code} ${id}`).toEqual(vars(enFtl, id));
        const val = ftl.match(new RegExp(`^${id} = (.*)$`, 'm'))?.[1]?.trim() ?? '';
        expect(val.length, `${code} ${id} non-empty`).toBeGreaterThan(0);
        expect(val, `${code} ${id} banned word`).not.toMatch(BANNED_UI_WORD_RE);
      }
      for (const [group, words] of Object.entries(dictionary)) {
        for (const [key, val] of Object.entries(words)) {
          expect(
            (I18N_DICTIONARIES.en as unknown as Record<string, Record<string, string>>)[group][key],
            `${group}.${key}`
          ).toBeTruthy();
          expect(val.trim().length, `${code} ${group}.${key} non-empty`).toBeGreaterThan(0);
          expect(val, `${code} ${group}.${key} banned word`).not.toMatch(BANNED_UI_WORD_RE);
        }
      }
    }
  });

  it('shows English for what is not translated yet, including enums, tCode, and empty strings', async () => {
    await loadLocale('de');
    expect(formatFluent('de-DE' as 'en-US', 'home-ask-submit')).toBe('Fragen');
    expect(translate('de', 'app.heroTitle')).toMatch(/Seeroute/);
    expect(translate('de', 'nav.passage')).toBe('Routenplanung');

    // Keys not yet translated in extra locales fall back to English, never empty or raw enum codes.
    expect(translate('de', 'sof.minutesUnit')).toBe(translate('en', 'sof.minutesUnit'));
    expect(translate('de', 'sof.minutesUnit').length).toBeGreaterThan(0);
    expect(tEnum('de', 'solver', 'SAT')).toBe(tEnum('en', 'solver', 'SAT'));
    expect(tCode('de', 'SAT')).toBe(tCode('en', 'SAT'));
    expect(tCode('de', 'SAT')).not.toBe('SAT');
    expect(formatFluent('de-DE' as 'en-US', 'header-brand-wordmark')).toBe(
      formatFluent('en-US', 'header-brand-wordmark')
    );
    // Unknown FTL key falls back to status-no-data, never throws or returns empty.
    expect(formatFluent('de-DE' as 'en-US', 'nonexistent-key-xyz').trim().length).toBeGreaterThan(0);

    // An empty Fluent message in a synthetic extra bundle must fall back to English, never "".
    addFluentLocale('zz-ZZ', 'home-ask-submit = { "" }\n');
    expect(formatFluent('zz-ZZ' as 'en-US', 'home-ask-submit')).toBe(formatFluent('en-US', 'home-ask-submit'));
  });

  it('handles offline / failed dynamic locale chunk loads gracefully and stays on English fallback', async () => {
    const failingLoader = vi.fn(async () => {
      throw new Error('Network offline');
    });
    const ok = await loadLocale('hr', failingLoader);
    expect(ok).toBe(false);
    expect(translate('hr', 'nav.passage')).toBe(translate('en', 'nav.passage'));
    expect(formatFluent('hr-HR' as 'en-US', 'home-ask-submit')).toBe(formatFluent('en-US', 'home-ask-submit'));

    // Once back online, the real loader succeeds.
    expect(await loadLocale('hr')).toBe(true);
    expect(translate('hr', 'nav.passage')).toBe('Planiranje ruta');
  });

  it('switches to Arabic right-to-left, keeps four-language text in English, and restores LTR when leaving Arabic', async () => {
    render(
      <I18nProvider initialLocale="en">
        <Probe />
      </I18nProvider>
    );
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'ar' })));
    await waitFor(() =>
      expect(screen.getByTestId('probe-out')).toHaveTextContent('ar|en|استمع|الموانئ والسلطات')
    );
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('ar-AE');

    // Switching from Arabic to German restores LTR.
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'de' })));
    await waitFor(() =>
      expect(screen.getByTestId('probe-out')).toHaveTextContent('de|en|Anhören|Häfen und Behörden')
    );
    expect(document.documentElement.dir).toBe('ltr');
    expect(document.documentElement.lang).toBe('de-DE');

    // Switching back to Arabic then cycling restores LTR on a base locale.
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'ar' })));
    expect(document.documentElement.dir).toBe('rtl');
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'cycle' })));
    expect(document.documentElement.dir).toBe('ltr');
  });

  it('offers all 14 languages in the Horizon menu selector and switches cleanly between LTR and RTL', async () => {
    const mode = () => ({ on: false, toggle: () => {} });
    render(
      <I18nProvider initialLocale="en">
        <HorizonFrame
          activeDomain="globe"
          inPassage={false}
          page={null}
          badgeCounts={{ fleetCount: 0, activeVoyageCount: 0, openIngestCount: 0, warningCount: 0 }}
          companyBrand={null}
          current={null}
          persona="fleet_manager"
          ship={null}
          voyage={null}
          recents={[]}
          hidden={new Set<WorkScreenId>()}
          redaction={mode()}
          board={mode()}
          bridgeNight={mode()}
          exportHandlers={{ onPrintA4: () => {}, onPrintAuthority: () => {}, onCopySummary: () => {}, onOpenStudio3d: () => {} }}
          onOpen={() => {}}
          onRecent={() => {}}
          onShipPapers={() => {}}
          onShipRoute={() => {}}
          onSearch={() => {}}
          onAsk={() => {}}
          onHome={() => {}}
          onPlace={() => {}}
          onEmergency={() => {}}
        />
      </I18nProvider>
    );
    fireEvent.click(screen.getByTestId('frame-menu-btn'));
    const select = screen.getByTestId('frame-language-select') as HTMLSelectElement;
    expect(select.options).toHaveLength(14);

    await act(async () => {
      fireEvent.change(select, { target: { value: 'de' } });
    });
    await waitFor(() => expect(screen.getByTestId('nav-heading-filo')).toHaveTextContent('Flotte'));
    expect(select.value).toBe('de');

    await act(async () => {
      fireEvent.change(select, { target: { value: 'ar' } });
    });
    await waitFor(() => expect(screen.getByTestId('nav-heading-filo')).toHaveTextContent('الأسطول'));
    expect(document.documentElement.dir).toBe('rtl');
    expect(LOCALE_METADATA.ar.nativeLabel).toBe('العربية');
  });

  it('provides complete, non-empty Kâhin maritime wording and spoken durations in all 14 languages', () => {
    const sampleAnswer = {
      windowDelayMin: 120,
      certificateDelayMin: 360,
      certificateStayMin: 240,
      waterLossCm: 50,
      waveRiseCm: 80,
      leastDelayMin: 120,
      leastDelayRule: 'window' as const,
      delayRulesKnown: 2 as const,
      firstCertificate: 0,
    };
    for (const code of ALL_LOCALES) {
      const text = KAHIN_TEXT[code as Lang];
      expect(text, code).toBeDefined();
      expect(spokenDuration(1501, code as Lang).trim().length, `${code} spokenDuration`).toBeGreaterThan(0);
      const speech = whatToSay(
        {
          answer: sampleAnswer,
          arrival: '10 Jan 08:00 UTC',
          waveKnown: true,
          certificateCount: 1,
          certificatesDated: true,
          certificate: 'SMC',
          last: null,
          next: null,
        },
        code as Lang
      );
      expect(speech.trim().length, `${code} verdict speech`).toBeGreaterThan(10);
      expect(text.say.waterFalls('0.50 m').trim().length, `${code} waterFalls`).toBeGreaterThan(5);
      expect(text.say.breaksAtCertificate('2 h', 'SMC').trim().length, `${code} breaksAtCertificate`).toBeGreaterThan(5);
    }
    // Verify maritime regression fixes (no Norwegian "Vannfall"/waterfall, no Chinese duplicate "在在").
    expect(KAHIN_TEXT.nb.copy.water).not.toMatch(/vannfall/i);
    expect(KAHIN_TEXT.zh.say.certLate('2 小时', 'SMC')).not.toContain('在在');
  });
});
