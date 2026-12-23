import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ALL_LOCALES, I18nProvider, I18N_DICTIONARIES, loadLocale, translate, useI18n } from '../src/i18n';
import { EXTRA_LOCALES, loadExtraWords } from '../src/i18n/extraLocales';
import { formatFluent } from '../src/i18n/fluentEngine';
import enFtl from '../src/i18n/locales/en-US.ftl?raw';

afterEach(cleanup);

const ids = (ftl: string) => [...ftl.matchAll(/^([a-z0-9-]+) = /gm)].map((m) => m[1]);
const vars = (ftl: string, id: string) => (ftl.match(new RegExp(`^${id} = .*$`, 'm'))?.[0].match(/\$[a-z]+/g) ?? []).sort();

function Probe() {
  const { tf, t, locale, uiLocale, setLocale } = useI18n();
  return (
    <>
      <button type="button" onClick={() => setLocale('ar')}>ar</button>
      <p>{`${uiLocale}|${locale}|${tf('caelus-sea-listen')}|${t('nav.agencies')}`}</p>
    </>
  );
}

describe('the languages added after the first four', () => {
  it('offers fourteen languages', () => {
    expect(ALL_LOCALES).toHaveLength(14);
  });

  it('has the same words in each, with the same blanks, all known to English', async () => {
    const first = ids((await loadExtraWords('es')).ftl);
    for (const code of EXTRA_LOCALES) {
      const { ftl, dictionary } = await loadExtraWords(code);
      expect(ids(ftl), code).toEqual(first);
      for (const id of ids(ftl)) {
        expect(ids(enFtl), id).toContain(id);
        expect(vars(ftl, id), `${code} ${id}`).toEqual(vars(enFtl, id));
      }
      for (const [group, words] of Object.entries(dictionary)) {
        for (const key of Object.keys(words)) expect((I18N_DICTIONARIES.en as unknown as Record<string, Record<string, string>>)[group][key], `${group}.${key}`).toBeTruthy();
      }
    }
  });

  it('shows English for what is not translated yet', async () => {
    await loadLocale('de');
    expect(formatFluent('de-DE' as 'en-US', 'home-ask-submit')).toBe('Fragen');
    expect(translate('de', 'app.heroTitle')).toMatch(/Seeroute/);
    expect(translate('de', 'nav.passage')).toBe('Routenplanung');
  });

  it('switches to Arabic, right to left, and keeps four-language text in English', async () => {
    render(
      <I18nProvider initialLocale="en">
        <Probe />
      </I18nProvider>
    );
    await act(async () => void fireEvent.click(screen.getByRole('button')));
    await waitFor(() => expect(screen.getByText('ar|en|استمع|الموانئ والسلطات')).toBeInTheDocument());
    expect(document.documentElement.dir).toBe('rtl');
  });
});
