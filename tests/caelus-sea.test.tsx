import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CaelusSea } from '../src/components/caelus/CaelusSea';
import { soundOf } from '../src/components/caelus/sea';
import { I18nProvider } from '../src/i18n';

const brain = vi.hoisted(() => vi.fn());
vi.mock('../src/voice/dualBrainAssistant', () => ({ executeDualBrainCommand: brain }));

const spoken: string[] = [];
const show = () => render(<I18nProvider initialLocale="tr"><CaelusSea /></I18nProvider>);

beforeEach(() => {
  localStorage.clear();
  spoken.length = 0;
  brain.mockReset().mockResolvedValue({ answerText: '**Rotterdam** çevresinde dalga 1,2 m.', citations: [], contextSnapshotTr: 'rota yok', grounded: true });
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => [{ name: 'Yelda', lang: 'tr-TR', localService: true }],
    cancel: () => {},
    speak: (u: { text: string }) => spoken.push(u.text),
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('CaelusSea', () => {
  it('greets in writing only, then says the answer aloud without its marks', async () => {
    show();
    expect(screen.getByTestId('home-ask-answer')).toHaveTextContent('Ben CAELUS.');
    await act(() => new Promise((done) => setTimeout(done, 400)));
    expect(spoken).toEqual([]);
    fireEvent.change(screen.getByTestId('home-ask-input'), { target: { value: 'Rotterdam nasıl?' } });
    fireEvent.click(screen.getByTestId('home-ask-submit'));
    await waitFor(() => expect(spoken).toContain('Rotterdam çevresinde dalga 1,2 m.'));
    expect(brain.mock.calls[0][0]).toMatchObject({ query: 'Rotterdam nasıl?', language: 'tr' });
    expect(screen.getByTestId('home-ask-source')).toBeInTheDocument();
  });

  it('lets an iPhone speak with the voice set on the phone', async () => {
    const said: Array<{ voice?: unknown; lang?: string }> = [];
    const voice = { lang: 'tr-TR', name: 'Yelda', localService: true };
    Object.defineProperty(navigator, 'audioSession', { value: { type: 'auto' }, configurable: true });
    vi.stubGlobal('speechSynthesis', { getVoices: () => [voice], cancel: () => {}, speak: (u: { lang?: string }) => said.push(u) });
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
    try {
      show();
      fireEvent.click(screen.getAllByTestId('home-ask-chip')[0]);
      await waitFor(() => expect(said.some((u) => u.lang === 'tr-TR')).toBe(true), { timeout: 4000 });
      expect(said.every((u) => u.voice === undefined)).toBe(true);
    } finally {
      delete (navigator as { audioSession?: unknown }).audioSession;
    }
  });

  it('mixes no made sound under a device voice, and speaks at its own pitch', async () => {
    const made = vi.fn();
    vi.stubGlobal('AudioContext', made);
    const pitches: unknown[] = [];
    vi.stubGlobal('SpeechSynthesisUtterance', class { pitch?: number; constructor(public text: string) { pitches.push(this); } });
    show();
    fireEvent.click(await screen.findByTestId('caelus-sea-listen'));
    expect(spoken[0]).toContain('Ben CAELUS.');
    expect(made).not.toHaveBeenCalled();
    expect(pitches.every((u) => (u as { pitch?: number }).pitch === undefined)).toBe(true);
  });

  it('says the greeting when asked to', async () => {
    show();
    fireEvent.click(await screen.findByTestId('caelus-sea-listen'));
    expect(spoken[0]).toContain('Ben CAELUS.');
  });

  it('takes a spoken question', async () => {
    let ears: { lang: string; onresult: (e: unknown) => void } | null = null;
    vi.stubGlobal('webkitSpeechRecognition', class {
      lang = '';
      constructor() { ears = this as unknown as typeof ears; }
      onresult() {}
      start() {}
      stop() {}
    });
    show();
    fireEvent.click(screen.getByTestId('caelus-sea-mic'));
    expect(screen.getByTestId('home-ask-answer')).toHaveTextContent('Dinliyorum.');
    expect(ears!.lang).toBe('tr-TR');
    act(() => ears!.onresult({ results: [[{ transcript: 'Deniz nasıl?' }]] }));
    await waitFor(() => expect(brain).toHaveBeenCalledWith(expect.objectContaining({ query: 'Deniz nasıl?' })));
  });

  it('says so where the browser takes no spoken question', () => {
    show();
    fireEvent.click(screen.getByTestId('caelus-sea-mic'));
    expect(screen.getByRole('status')).toHaveTextContent('Bu tarayıcı sesle soru almıyor.');
  });
});

it('hears every language of the app as one of the sea’s sounds', () => {
  expect(['ö', 'é', 'ά', 'ω', 'ç'].map(soundOf)).toEqual(['ö', 'e', 'a', 'o', 'c']);
});
