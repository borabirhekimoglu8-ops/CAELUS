import { KAHIN_TEXT, spokenDuration } from '../../src/views/PortEntry/kahin/words';
import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addShipCertificate } from '../../src/data/browserCertificateStore';
import { DEFAULT_CAELUS_FLAGS } from '../../src/domain/flags/featureFlags';
import type { ShipCertificate } from '../../src/domain/portEntry/certificateTracker';

const IMO = '9074729';
const program = readFileSync('public/rattle/kahin.elf');
const reply = (body: Uint8Array, status = 200) =>
  ({ ok: status === 200, status, arrayBuffer: () => Promise.resolve(Uint8Array.from(body).buffer) }) as Response;

async function card(props: Partial<{ etaUtc: string | null; waveM: number | null; lang: 'tr' | 'en' }> = {}) {
  const { KahinCard } = await import('../../src/views/PortEntry/KahinCard');
  return render(<KahinCard imo={IMO} lang="tr" etaUtc="2027-01-10T08:00:00.000Z" waveM={1.2} {...props} />);
}
const type = (field: string, value: string) => fireEvent.change(screen.getByTestId(`kahin-input-${field}`), { target: { value } });
const cert = (kind: string, expiresOn: string | null) =>
  addShipCertificate(IMO, { kind, expiresOn });

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(reply(program))));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('KahinCard', () => {
  it('is on by the owner’s choice', () => {
    expect(DEFAULT_CAELUS_FLAGS.kahin).toBe(true);
  });

  it('says unknown, and what is missing, before anything is entered', async () => {
    await card({ etaUtc: null, waveM: null });
    await waitFor(() => expect(screen.getByTestId('kahin-least')).toHaveTextContent('bilinmiyor'));
    expect(screen.getByTestId('kahin-window')).toHaveTextContent('bilinmiyor (eksik: tahmini varış, rıhtım kapanışı)');
    expect(screen.getByTestId('kahin-wave')).toHaveTextContent('eksik: dalga tahmini, dalga sınırı');
    expect(screen.getByTestId('kahin-first-certificate')).toHaveTextContent('girilmiş belge yok');
  });

  it('names the shortest delay and the certificate behind it', async () => {
    cert('smc', '2027-01-11');
    cert('itc', null); // a tonnage certificate has no expiry, so it must not make the answer unknown
    await card();
    type('opens', '2027-01-10T06:00');
    type('closes', '2027-01-12T20:00');
    type('stay', '24');
    await waitFor(() => expect(screen.getByTestId('kahin-least')).toHaveTextContent('16 sa'));
    expect(screen.getByTestId('kahin-least')).toHaveTextContent('Emniyet Yönetim Belgesi');
    expect(screen.getByTestId('kahin-window')).toHaveTextContent('2 gün 12 sa 1 dk');
  });

  it('reads the certificates again when one is added on the same page', async () => {
    await card();
    expect(screen.getByTestId('kahin-first-certificate')).toHaveTextContent('girilmiş belge yok');
    act(() => void cert('smc', '2027-01-11'));
    await waitFor(() => expect(screen.getByTestId('kahin-first-certificate')).toHaveTextContent('2027-01-11'));
  });

  it('does not answer the certificate rule while an expiry date is missing', async () => {
    cert('smc', '2027-01-11');
    cert('issc', null);
    await card();
    type('opens', '2027-01-10T06:00');
    type('closes', '2027-01-10T20:00');
    type('stay', '24');
    await waitFor(() => expect(screen.getByTestId('kahin-least')).toHaveTextContent('Yalnızca bir gecikme kuralı'));
    expect(screen.getByTestId('kahin-certificate-delay')).toHaveTextContent('eksik: belge bitiş tarihi');
  });

  it('works out water and waves in metres, with a decimal comma', async () => {
    await card({ waveM: 2.5 });
    type('draft', '9,4');
    type('margin', '1,1');
    type('depth', '11');
    type('waveLimit', '2');
    await waitFor(() => expect(screen.getByTestId('kahin-water')).toHaveTextContent('0,51 m'));
    expect(screen.getByTestId('kahin-wave')).toHaveTextContent('şimdiden bozuk');
  });

  it.each([
    ['does not load', () => reply(new Uint8Array(), 404)],
    ['is another file', () => reply(Uint8Array.from(program).fill(0, 100, 101 + 40))],
  ])('gives no answer when the program %s', async (_name, response) => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(response())));
    await card({ lang: 'en' });
    await waitFor(() => expect(screen.getByTestId('kahin-problem')).toHaveTextContent('Could not be worked out'));
    expect(screen.queryByTestId('kahin-least')).toBeNull();
  });
});

describe('the conversation', () => {
  const speech = () => screen.getByTestId('kahin-speech');
  const tell = (value: string) => {
    fireEvent.change(screen.getByTestId('kahin-answer'), { target: { value } });
    fireEvent.click(screen.getByText('Söyle'));
  };

  it('asks one thing at a time and reacts to each answer', async () => {
    await card();
    await waitFor(() => expect(speech()).toHaveTextContent('Geminiz 10 Ocak 08:00 UTC gibi varıyor. Rıhtım size ne zaman açılıyor?'));
    tell('2027-01-10T06:00');
    await waitFor(() => expect(speech()).toHaveTextContent('Peki ne zaman kapanıyor?'));
    tell('2027-01-10T07:00');
    await waitFor(() => expect(speech()).toHaveTextContent('Bu varışla rıhtıma yetişemiyorsunuz.'));
    expect(screen.getByTestId('kahin-input-closes')).toHaveValue('2027-01-10T07:00');
  });

  it('takes "I do not know" for an answer, says so in the end, and can be asked again', async () => {
    await card({ etaUtc: null, waveM: null });
    await waitFor(() => expect(speech()).toHaveTextContent('Geminin ne zaman varacağını henüz bilmiyorum.'));
    for (let i = 0; i < 7; i += 1) fireEvent.click(screen.getByText('Bilmiyorum'));
    expect(screen.queryByTestId('kahin-answer')).toBeNull();
    expect(speech()).toHaveTextContent('ne kadar gecikebileceğinizi söyleyemem');
    fireEvent.click(screen.getByText('Baştan sor'));
    expect(screen.getByTestId('kahin-answer')).toBeInTheDocument();
  });

  it('speaks with a voice of the device only, and stays quiet once told to', async () => {
    const spoken: Array<{ text: string; voice?: { name: string } }> = [];
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
    const voice = (name: string, localService: boolean) => ({ name, lang: 'tr-TR', localService });
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => [voice('Sunucu', false), voice('Yelda', true)],
      cancel: () => {},
      speak: (u: { text: string }) => spoken.push(u),
    });
    await card();
    await waitFor(() => expect(spoken[0]?.text).toContain('Merhaba, ben Kâhin.'));
    expect(spoken[0].voice?.name).toBe('Yelda');
    fireEvent.click(screen.getByText('Sesini kapat'));
    expect(localStorage.getItem('caelus.kahin.voice.v1')).toBe('off');
    const before = spoken.length;
    tell('2027-01-10T06:00');
    await waitFor(() => expect(speech()).toHaveTextContent('Peki ne zaman kapanıyor?'));
    await new Promise((done) => setTimeout(done, 400));
    expect(spoken).toHaveLength(before);
  });

  it('starts on the next tap when the browser, like an iPhone, drops words said outside one', async () => {
    const heard: string[] = [];
    let tapped = false;
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => [{ name: 'Yelda', lang: 'tr-TR', localService: true }],
      cancel: () => {},
      speak: (u: { text: string; onstart: () => void }) => {
        tapped ||= window.event?.type === 'click' || window.event?.type === 'touchend';
        if (!tapped) return;
        heard.push(u.text);
        u.onstart();
      },
    });
    await card();
    await screen.findByText('Dinle');
    await waitFor(() => expect(speech()).toHaveTextContent('Merhaba, ben Kâhin.'));
    await new Promise((done) => setTimeout(done, 400));
    expect(heard).toEqual([]);
    fireEvent.pointerUp(document.body);
    expect(heard).toEqual([]);
    fireEvent.touchEnd(document.body);
    expect(heard).toHaveLength(1);
    fireEvent.click(screen.getByText('Dinle'));
    expect(heard).toHaveLength(2);
    // From here on Kâhin may speak by itself.
    fireEvent.click(screen.getByText('Bilmiyorum'));
    await waitFor(() => expect(heard[2]).toContain('Peki ne zaman kapanıyor?'));
  });

  it('does not take an answer that is not a number', async () => {
    await card();
    fireEvent.click(await screen.findByText('Bilmiyorum'));
    fireEvent.click(screen.getByText('Bilmiyorum'));
    fireEvent.change(screen.getByTestId('kahin-answer'), { target: { value: '1,2,3' } });
    expect(screen.getByText('Söyle')).toBeDisabled();
  });
});

describe('endingCertificates', () => {
  it('keeps the newest of each kind, and custom certificates apart', async () => {
    const { endingCertificates } = await import('../../src/views/PortEntry/KahinCard');
    const c = (id: string, kind: string, expiresOn: string | null, customTitle: string | null = null) => ({ id, imo: IMO, kind, expiresOn, customTitle }) as ShipCertificate;
    const list = [c('1', 'smc', '2027-01-01'), c('2', 'smc', '2028-01-01'), c('3', 'iee', null), c('4', 'other', '2027-02-01', 'A'), c('5', 'other', '2027-03-01', 'B')];
    expect(endingCertificates(list).map((x) => x.id)).toEqual(['2', '4', '5']);
  });
});

describe('Kâhin in every language it speaks', () => {
  it('has every word, and asks in that language', () => {
    for (const [code, text] of Object.entries(KAHIN_TEXT)) {
      expect(Object.keys(text.copy).sort(), code).toEqual(Object.keys(KAHIN_TEXT.en.copy).sort());
      for (const word of [...Object.values(text.copy), ...Object.values(text.ask)]) expect(word, code).not.toBe('');
    }
    expect(KAHIN_TEXT.el.ask.opens).toMatch(/[α-ω]/);
    expect(spokenDuration(1501, 'fr')).toMatch(/^1\sjour 1\sheure 1\sminute$/);
    expect(spokenDuration(2880, 'en')).toMatch(/^2\sdays$/);
  });
});
