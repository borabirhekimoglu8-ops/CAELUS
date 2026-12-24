import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import App from '../src/App';
import { I18nProvider } from '../src/i18n';
import { DeckLogPage } from '../src/screens/horizon/DeckLogPage';
import { DECK_LOG_COPY } from '../src/screens/horizon/deckLogCopy';
import { createEd25519DeckLogEntry, type Ed25519DeckLogEntry } from '../src/voice/OfflineVoiceDeckLogbook';

const tr = DECK_LOG_COPY.tr;

const row = (note: string, before: Ed25519DeckLogEntry | undefined) =>
  createEd25519DeckLogEntry({ rawTranscript: note, sequenceNumber: (before?.sequenceNumber ?? 0) + 1, previousHash: before?.contentHashHex ?? 'GENESIS-CAELUS-ED25519-0000' });

function Log({ first = [] }: { first?: Ed25519DeckLogEntry[] }) {
  const [rows, setRows] = useState(first);
  return (
    <I18nProvider initialLocale="tr">
      <DeckLogPage entries={rows} place={null} onBack={() => {}} onAddEntry={async (note) => setRows((r) => [row(note, r[0]), ...r])} />
    </I18nProvider>
  );
}

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('the deck log page', () => {
  it('starts empty, takes a ready phrase and signs it only when told to', async () => {
    render(<Log />);
    expect(screen.getByTestId('work-page-title')).toHaveTextContent('Bugün ne oldu?');
    expect(screen.getByTestId('deck-logbook-empty-state')).toBeInTheDocument();
    expect(screen.queryByTestId('export-signed-logbook-btn')).toBeNull();
    fireEvent.click(screen.getByText('Kılavuz gemide'));
    expect(screen.queryAllByTestId('deck-logbook-entry')).toHaveLength(0);
    fireEvent.click(screen.getByTestId('logbook-submit-btn'));
    expect(await screen.findByTestId('deck-logbook-entry')).toHaveTextContent('Kılavuz gemide');
    expect(screen.getByTestId('work-page-title')).toHaveTextContent('Bugün bir kayıt var');
    expect(screen.getByTestId('logbook-note-input')).toHaveValue('');
    expect(screen.getByTestId('deck-logbook-entry')).toHaveTextContent('gemi seçilmemiş');
  });

  it('says that the chain holds, forgets it with a new row, and finds a row that was changed', async () => {
    const one = row('Demir alındı', undefined);
    const two = row('Vardiya değişti', one);
    const { unmount } = render(<Log first={[two, one]} />);
    fireEvent.click(screen.getByTestId('logbook-check'));
    expect(screen.getByTestId('logbook-check-result')).toHaveTextContent(tr.whole(2));
    fireEvent.change(screen.getByTestId('logbook-note-input'), { target: { value: 'Makine hazır' } });
    fireEvent.click(screen.getByTestId('logbook-submit-btn'));
    await vi.waitFor(() => expect(screen.getAllByTestId('deck-logbook-entry')).toHaveLength(3));
    expect(screen.queryByTestId('logbook-check-result')).toBeNull();
    unmount();

    render(<Log first={[two, { ...one, officialLogRowTr: 'Demir alınmadı' }]} />);
    fireEvent.click(screen.getByTestId('logbook-check'));
    expect(screen.getByTestId('logbook-check-result')).toHaveTextContent('#1');
    expect(screen.getByTestId('logbook-check-result')).toHaveAttribute('data-valid', 'false');
  });

  it('says so when it cannot listen', async () => {
    render(<Log />);
    fireEvent.click(screen.getByTestId('logbook-voice-btn'));
    expect(await screen.findByText(tr.cannotListen)).toBeInTheDocument();
  });

  it('keeps a row over a reload of the app', async () => {
    window.history.replaceState({}, '', '/?flags=horizon_frame,-ocean_intro#/work/deck_logbook');
    const app = () => render(<I18nProvider initialLocale="tr"><App /></I18nProvider>);
    const { unmount } = app();
    fireEvent.change(await screen.findByTestId('logbook-note-input', undefined, { timeout: 8000 }), { target: { value: '10.04 yanaşma tamam' } });
    fireEvent.click(screen.getByTestId('logbook-submit-btn'));
    expect(await screen.findByTestId('deck-logbook-entry')).toHaveTextContent('[10:04]');
    unmount();
    app();
    expect(await screen.findByTestId('deck-logbook-entry', undefined, { timeout: 8000 })).toHaveTextContent('yanaşma tamam');
    window.history.replaceState({}, '', '/');
  }, 30_000);
});
