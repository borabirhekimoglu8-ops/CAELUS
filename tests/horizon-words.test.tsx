import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider, type UiLocale } from '../src/i18n';
import { EXTRA_LOCALES, EXTRA_METADATA } from '../src/i18n/extraLocales';
import { DAY_END_COPY } from '../src/screens/horizon/dayEndCopy';
import { DECK_LOG_COPY } from '../src/screens/horizon/deckLogCopy';
import { LETTERS_COPY } from '../src/screens/horizon/lettersCopy';
import { PAGE_COPY } from '../src/screens/horizon/pageCopy';
import { VAULT_COPY } from '../src/screens/horizon/vaultCopy';
import { VaultPage } from '../src/screens/horizon/VaultPage';
import { loadHorizonWords, type HorizonWords } from '../src/screens/horizon/words';
import { createEd25519DeckLogEntry } from '../src/voice/OfflineVoiceDeckLogbook';

afterEach(cleanup);

type CoreFiveWords = Pick<HorizonWords, 'page' | 'vault' | 'letters' | 'deckLog' | 'dayEnd'>;
const EN: CoreFiveWords = { page: PAGE_COPY.en, vault: VAULT_COPY.en, letters: LETTERS_COPY.en, deckLog: DECK_LOG_COPY.en, dayEnd: DAY_END_COPY.en };

/** Every text of a page by its path; a text with blanks is filled with numbers first. */
function texts(words: unknown, path = ''): Record<string, string> {
  if (typeof words === 'string') return { [path]: words };
  if (typeof words === 'function') {
    return Object.fromEntries([1, 2, 5, 21].map((n) => [`${path}(${n})`, String((words as (...a: unknown[]) => string)(n, n, 'K', 'S'))]));
  }
  return Object.assign({}, ...Object.entries(words as object).map(([k, v]) => texts(v, path ? `${path}.${k}` : k)));
}

/** File names, sample input for readers that know English and Turkish, and words the languages share. */
const SAME_AS_ENGLISH = /pastedFile|Example|\.types\.P_AND_I|\.(planned|route)$/;
const BANNED = /\b(asistan|assistant|assistent|asistente|assistente|asystent)\b/i;

describe('the horizon pages in the ten added languages', () => {
  it.each(EXTRA_LOCALES)('%s has every text of the four pages, in its own words', async (code) => {
    const full = await loadHorizonWords(code);
    const core: CoreFiveWords = { page: full.page, vault: full.vault, letters: full.letters, deckLog: full.deckLog, dayEnd: full.dayEnd };
    const own = texts(core);
    const en = texts(EN);
    expect(Object.keys(own).sort()).toEqual(Object.keys(en).sort());
    for (const [path, text] of Object.entries(own)) {
      expect(text.trim(), path).not.toBe('');
      expect(text, path).not.toMatch(/undefined|NaN|\[object/);
      expect(text, path).not.toMatch(BANNED);
      if (path.endsWith('.locale')) expect(text).toBe(EXTRA_METADATA[code].bcp47);
      const count = /\((2|5|21)\)$/.exec(path)?.[1];
      if (count) expect(text, path).toContain(count);
    }
    const english = Object.keys(own).filter((path) => own[path] === en[path] && !SAME_AS_ENGLISH.test(path));
    expect(english).toEqual([]);
  });

  it('counts in the forms of the language', async () => {
    const [ru, pl, de] = await Promise.all((['ru', 'pl', 'de'] as const).map(loadHorizonWords));
    expect([1, 2, 5, 21].map((n) => ru!.vault.left(n))).toEqual(['осталось 1 день', 'осталось 2 дня', 'осталось 5 дней', 'осталось 21 день']);
    expect([1, 2, 5].map((n) => pl!.deckLog.today(n))).toEqual(['Dziś 1 wpis', 'Dziś 2 wpisy', 'Dziś 5 wpisów']);
    expect([-1, -3, 0, null].map((n) => de!.vault.left(n))).toEqual(['vor 1 Tag abgelaufen', 'vor 3 Tagen abgelaufen', 'läuft heute ab', 'kein Ablaufdatum']);
  });

  it.each([['de', 'Welches Dokument läuft ab?'], ['ar', 'أي مستند تنتهي صلاحيته؟'], ['tr', 'Hangi belge bitiyor?']] as const)('shows the vault in %s', async (code, title) => {
    render(<I18nProvider initialLocale={code as UiLocale}><VaultPage place={null} onVerify={() => {}} onBack={() => {}} /></I18nProvider>);
    await waitFor(() => expect(screen.getByTestId('work-page-title')).toHaveTextContent(title));
  });

  it('promises to pick out only the wind and waves the reader understands', async () => {
    const example = /wind 12, wave 1\.5 m/;
    for (const text of [DECK_LOG_COPY.el.writeNote, DECK_LOG_COPY.fr.writeNote, ...(await Promise.all(EXTRA_LOCALES.map(loadHorizonWords))).map((w) => w.deckLog.writeNote)]) expect(text).toMatch(example);
    expect(createEd25519DeckLogEntry({ rawTranscript: 'wind 12, wave 1.5 m', sequenceNumber: 1, previousHash: '' }).weather).toMatchObject({ windSpeedKnots: 12, waveHeightMeters: 1.5 });
  });
});
