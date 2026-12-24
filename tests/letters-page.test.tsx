import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import App from '../src/App';
import { FRAME_COPY } from '../src/components/frame/frameCopy';
import { readWorkPage, WORK_PAGES, workPageHash } from '../src/domain/navigation/workPage';
import { placeOfScreen, WORK_SCREENS } from '../src/domain/navigation/workScreens';
import { I18nProvider } from '../src/i18n';
import { LettersPage } from '../src/screens/horizon/LettersPage';
import { LETTERS_COPY } from '../src/screens/horizon/lettersCopy';
import type { TranslatedCorrespondenceResult } from '../src/operations/correspondenceTranslator';

const tr = LETTERS_COPY.tr;

const wrap = (ui: React.ReactNode) => render(<I18nProvider initialLocale="tr">{ui}</I18nProvider>);

/** The page with its result kept outside, as the app keeps it. */
function open(first: TranslatedCorrespondenceResult | null = null) {
  const onBack = vi.fn();
  const onResult = vi.fn();
  const page = (result: TranslatedCorrespondenceResult | null) => (
    <I18nProvider initialLocale="tr">
      <LettersPage vessel={null} route={null} place={null} latestResult={result} onBack={onBack} onResultReady={onResult} />
    </I18nProvider>
  );
  const view = render(page(first));
  const read = async () => {
    fireEvent.click(screen.getByTestId('correspondence-analyze-btn'));
    await vi.waitFor(() => expect(onResult).toHaveBeenCalled());
    const result = onResult.mock.lastCall![0] as TranslatedCorrespondenceResult;
    view.rerender(page(result));
    return result;
  };
  const type = (text: string) => fireEvent.change(screen.getByTestId('correspondence-textarea'), { target: { value: text } });
  return { onBack, onResult, read, type };
}

const clipboard = (writeText: (text: string) => Promise<void>) =>
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, 'clipboard');
});

describe('the address of a work page', () => {
  it('leads back to the same page, and nowhere for one that is not redrawn', () => {
    for (const id of WORK_PAGES) {
      expect(readWorkPage(workPageHash(id), true)).toBe(id);
      expect(WORK_SCREENS.some((s) => s.id === id)).toBe(true);
      expect(placeOfScreen(id)).not.toBeNull();
    }
    for (const hash of ['', '#/passage', '#/work/', '#/work/fleet', '#/work/correspondence-old', '#/world']) expect(readWorkPage(hash)).toBeNull();
  });
});

describe('the letters page', () => {
  it('asks for a letter first and reads nothing until there is one', () => {
    const { onBack, type } = open();
    expect(screen.getByTestId('work-page-title')).toHaveTextContent('Mektup ne istiyor?');
    expect(screen.getByTestId('letters-page')).toHaveTextContent(FRAME_COPY.tr.screens.correspondence[0]);
    expect(screen.getByTestId('correspondence-analyze-btn')).toBeDisabled();
    expect(screen.queryByTestId('correspondence-sample-list')).toBeNull();
    type('Dear Sirs');
    expect(screen.getByTestId('correspondence-analyze-btn')).toBeEnabled();
    fireEvent.click(screen.getByTestId('work-page-back'));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('says where the text goes before it is sent', () => {
    open();
    expect(screen.getByTestId('letters-page')).toHaveTextContent('CAELUS sunucusuna gider');
  });

  it('shows what the letter says, what to do and a reply that can be copied', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    clipboard(writeText);
    const { read, type } = open();
    type('From: survey@example.org\nSubject: Annual survey\n\nDear Sirs, please confirm the hull survey before 30 June 2026. The fee is EUR 18,500.');
    const result = await read();

    expect(screen.getByTestId('work-page-title')).toHaveTextContent(tr.found(result.actionItems.length));
    const card = screen.getByTestId('correspondence-result-card');
    expect(card).toHaveTextContent('30 June 2026');
    expect(card).toHaveTextContent('EUR 18,500');
    expect(card).toHaveTextContent('Cihazınızdaki denizcilik sözlüğü');
    expect(within(card).getAllByRole('listitem')).toHaveLength(result.actionItems.length);
    expect(screen.getByTestId('letters-reply')).toHaveTextContent(result.diplomaticReplySubject);

    fireEvent.click(screen.getByTestId('letters-copy'));
    expect(await screen.findByText('Kopyalandı')).toBeInTheDocument();
    expect(writeText.mock.calls[0]![0]).toContain(result.diplomaticReplyBody);
  });

  it('calls a date the letter does not hold a suggestion, and says when copying failed', async () => {
    clipboard(() => Promise.reject(new Error('no')));
    const { read, type } = open();
    type('Dear Sirs, please confirm the berth.');
    const result = await read();
    expect(result.extractedDeadlines).toEqual([]);
    const card = screen.getByTestId('correspondence-result-card');
    expect(card).toHaveTextContent('mektupta yazmıyor');
    expect(card).toHaveTextContent('Mektupta tarih yok. Önerim:');
    expect(card).not.toHaveTextContent('Son tarih:');
    fireEvent.click(screen.getByTestId('letters-copy'));
    expect(await screen.findByText(tr.copyFailed)).toBeInTheDocument();
  });

  it('reads a sample and a file, and says when a file is empty', async () => {
    const { onResult } = open();
    fireEvent.click(screen.getByTestId('correspondence-load-sample-toggle'));
    fireEvent.click(screen.getByTestId('correspondence-sample-el'));
    await vi.waitFor(() => expect(onResult).toHaveBeenCalledTimes(1));
    expect(onResult.mock.lastCall![0].detectedLanguage).toBe('el');

    const choose = (text: string) => fireEvent.change(screen.getByTestId('letters-file'), { target: { files: [{ name: 'notice.eml', text: () => Promise.resolve(text) }] } });
    choose('Dear Sirs, the berth is confirmed.');
    await vi.waitFor(() => expect(onResult).toHaveBeenCalledTimes(2));
    choose('  ');
    expect(await screen.findByRole('alert')).toHaveTextContent(tr.emptyFile);
    expect(onResult).toHaveBeenCalledTimes(2);
  });
});

describe('the app with the horizon frame on', () => {
  beforeEach(() => window.history.replaceState({}, '', '/?flags=horizon_frame,-ocean_intro'));
  afterEach(() => window.history.replaceState({}, '', '/'));

  it('opens the letters without a route, at an address of their own, and goes back', async () => {
    wrap(<App />);
    await screen.findByTestId('horizon-frame', undefined, { timeout: 8000 });
    fireEvent.click(screen.getByTestId('frame-menu-btn'));
    fireEvent.click(screen.getByTestId('primary-rail-correspondence'));
    expect(await screen.findByTestId('letters-page', undefined, { timeout: 8000 })).toBeInTheDocument();
    expect(window.location.hash).toBe('#/work/correspondence');
    // A reload must not lose the flag that shows this page.
    expect(window.location.search).toBe('?flags=horizon_frame,-ocean_intro');
    expect(screen.getByTestId('nav-heading-sefer')).toHaveAttribute('aria-current', 'page');

    fireEvent.click(screen.getByTestId('work-page-back'));
    expect(screen.queryByTestId('letters-page')).toBeNull();
    expect(window.location.hash).not.toContain('work');

    // The emblem leads home from a page that was opened over home.
    fireEvent.click(screen.getByTestId('frame-menu-btn'));
    fireEvent.click(screen.getByTestId('primary-rail-correspondence'));
    expect(await screen.findByTestId('letters-page')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('header-caelus-logo'));
    expect(screen.queryByTestId('letters-page')).toBeNull();
  }, 30_000);

  it('opens the page from its address', async () => {
    window.history.replaceState({}, '', '/?flags=horizon_frame,-ocean_intro#/work/correspondence');
    wrap(<App />);
    expect(await screen.findByTestId('letters-page', undefined, { timeout: 8000 })).toBeInTheDocument();
    expect(window.location.hash).toBe('#/work/correspondence');
  }, 30_000);
});
