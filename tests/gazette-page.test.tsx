import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../src/i18n';
import { GazettePage } from '../src/screens/horizon/GazettePage';
import { bulletinHub } from '../src/services/bulletinHub';

const story = (n: number, over: object = {}) => ({
  id: `gz-${n}`, title: `Story ${n}`, summary: '', url: `https://example.com/${n}`, source: 'Wire', source_id: 'wire', kind: 'news', section: 'sektor',
  lang: 'en', published_at: '2026-12-24T09:00:00Z', age_minutes: 5, image: null, score: 1, also_in: [], flags: [], ...over,
});
const paper = {
  ok: true, fetched_at: '2026-12-24T09:30:00Z', sha256: 'x',
  edition: { date_iso: '2026-12-24', date_tr: '', weekday_tr: '', issue_no: 7 },
  sources: [{ id: 'wire', name: 'Wire', kind: 'news', ok: true, count: 10, ms: 5 }, { id: 'imo', name: 'IMO', kind: 'official', ok: false, count: 0, ms: 5 }],
  items: [...Array.from({ length: 9 }, (_, i) => story(i + 1)), story(10, { section: 'mevzuat', title: 'Rule on ballast', url: 'javascript:alert(1)' })],
  counts: { mevzuat: 1, piyasa: 0, bogaz: 0, sosyal: 0, sektor: 9 },
  fx: { base: 'EUR', date: '2026-12-24', source_url: '', pairs: [{ code: 'USD', rate: 1.0842, prev: 1.08, change_pct: 0.12 }] },
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
let online = true;

const show = (onOpenStraits = vi.fn()) => {
  render(<I18nProvider><GazettePage place={null} onOpenStraits={onOpenStraits} onBack={vi.fn()} /></I18nProvider>);
  return onOpenStraits;
};

beforeEach(() => {
  online = true;
  localStorage.clear();
  localStorage.setItem('caelus_locale', 'en');
  bulletinHub.stop();
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
    const url = String(input);
    if (online && url.includes('/market/gazette')) return Promise.resolve(json(paper));
    if (online && url.includes('/strait-watch'))
      return Promise.resolve(json({ ok: true, fetched_at: '2026-12-24T09:30:00Z', vessels: [], straits: [
        { id: 'istanbul', name: 'İstanbul Boğazı', coverage: 'strait', queue_total: 12, in_transit: 3 },
        { id: 'hormuz', name: 'Hürmüz Boğazı', coverage: 'none', queue_total: 0, in_transit: 0 },
      ] }));
    return Promise.resolve(json({}, 503));
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('gazette page', () => {
  it('opens on the story of the day and shows the rest when asked', async () => {
    show();
    await waitFor(() => expect(screen.getByTestId('work-page-title')).toHaveTextContent('Story 1'));
    const list = screen.getByTestId('gazette-stories');
    expect(within(list).getAllByRole('listitem')).toHaveLength(8);
    fireEvent.click(screen.getByTestId('gazette-rest'));
    expect(within(list).getAllByRole('listitem')).toHaveLength(10);
    expect(screen.queryByTestId('gazette-rest')).toBeNull();
  });

  it('narrows the news by section and by words, and never links to anything but the web', async () => {
    show();
    fireEvent.click(await screen.findByTestId('gazette-tab-mevzuat'));
    expect(screen.getByText('Rule on ballast')).not.toHaveAttribute('href');
    fireEvent.click(screen.getByTestId('gazette-tab-all'));
    fireEvent.change(screen.getByTestId('gazette-search'), { target: { value: 'story 4' } });
    expect(within(screen.getByTestId('gazette-stories')).getAllByRole('listitem')).toHaveLength(1);
    fireEvent.change(screen.getByTestId('gazette-search'), { target: { value: 'nothing like this' } });
    expect(screen.getByTestId('gazette-empty')).toBeInTheDocument();
  });

  it('says where the traffic is not known instead of showing no ships, and which source gave no answer', async () => {
    const straits = show();
    const rows = await screen.findByTestId('gazette-straits');
    expect(rows).toHaveTextContent('12 at anchor, 3 in transit');
    expect(rows).toHaveTextContent('No AIS coverage');
    expect(rows).not.toHaveTextContent('0 at anchor');
    fireEvent.click(screen.getByTestId('gazette-open-straits'));
    expect(straits).toHaveBeenCalled();
    expect(screen.getByTestId('gazette-sources')).toHaveTextContent('10 stories');
    expect(screen.getByTestId('gazette-rates')).toHaveTextContent('1.0842');
  });

  it('says so when the sources cannot be reached, and tries again', async () => {
    online = false;
    show();
    const again = await screen.findByTestId('gazette-retry');
    expect(screen.queryByTestId('gazette-stories')).toBeNull();
    online = true;
    fireEvent.click(again);
    await screen.findByTestId('gazette-stories');
  });

  it('marks the last record as one when the sources stop answering', async () => {
    localStorage.setItem('caelus_live_cache_v1:gazette', JSON.stringify({ data: paper, savedAt: paper.fetched_at }));
    online = false;
    show();
    await waitFor(() => expect(screen.getByTestId('gazette-as-of')).toHaveTextContent('The sources cannot be reached now'));
  });
});
