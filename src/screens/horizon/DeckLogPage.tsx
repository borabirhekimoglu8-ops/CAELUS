/** The deck log: say or write what happened; each row is signed on this device in UTC and chained to the one before. */
import { useState, type FormEvent } from 'react';
import type { SeaPlace } from '../../sea/useSeaHere';
import { saveSignedDeckLog } from '../../voice/deckLogStore';
import { verifyEd25519DeckLogChain, type Ed25519DeckLogEntry } from '../../voice/OfflineVoiceDeckLogbook';
import { useSpokenNote } from '../../voice/useSpokenNote';
import { DECK_LOG_COPY, type DeckLogCopy } from './deckLogCopy';
import { HorizonPage, PageRows, PageSection } from './HorizonPage';
import { useHorizonWords } from './words';

export const isDeckLogUtcToday = (iso: string): boolean => {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return false;
  return new Date(ts).toISOString().slice(0, 10) === new Date().toISOString().slice(0, 10);
};

export const formatDeckLogUtc = (iso: string, localeTag: string): string => {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '—';
  const formatted = new Date(ts).toLocaleString(localeTag, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  });
  return `${formatted} UTC`;
};

const NOTEBOOK_LINK_COPY: Record<string, string> = {
  'tr-TR': 'Bilgi defterini aç',
  'en-GB': 'Open knowledge notebook',
  'el-GR': 'Άνοιγμα σημειωματαρίου γνώσης',
  'fr-FR': 'Ouvrir le carnet de connaissances',
};

export function DeckLogBody({
  entries,
  copy,
  spoken,
  note,
  setNote,
  said,
  setSaid,
  onAddEntry,
  includeTopActions = false,
  onOpenStandalone,
  standaloneLabel,
}: {
  readonly entries: Ed25519DeckLogEntry[];
  readonly copy: DeckLogCopy;
  readonly spoken: ReturnType<typeof useSpokenNote>;
  readonly note: string;
  readonly setNote: (next: string | ((prev: string) => string)) => void;
  readonly said: string | null;
  readonly setSaid: (msg: string | null) => void;
  readonly onAddEntry: (note: string) => Promise<void>;
  readonly includeTopActions?: boolean;
  readonly onOpenStandalone?: () => void;
  readonly standaloneLabel?: string;
}) {
  // Held with the rows it was made for, so a new row takes it off the screen.
  const [checked, setChecked] = useState<{ rows: Ed25519DeckLogEntry[]; result: ReturnType<typeof verifyEd25519DeckLogChain> } | null>(null);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const clean = note.trim();
    if (!clean) return;
    await onAddEntry(clean);
    // What was typed while it was being signed stays.
    setNote((now) => (now === note ? '' : now));
    setSaid(copy.added);
  };

  const check = checked?.rows === entries ? checked.result : null;
  const broken = check ? entries.filter((e) => check.brokenIds.includes(e.id)).map((e) => `#${e.sequenceNumber}`) : [];

  return (
    <>
      <PageSection title={copy.write} note={copy.writeNote}>
        {includeTopActions && (
          <div className="hp-row" style={{ marginBottom: '12px' }}>
            <button
              type="button"
              className="hp-act"
              data-testid="logbook-voice-btn"
              aria-pressed={spoken.recording}
              onClick={() => void spoken.listen()}
            >
              {spoken.recording ? copy.listening : copy.speak}
            </button>
            {entries.length > 0 && (
              <button
                type="button"
                className="hp-word"
                data-testid="export-signed-logbook-btn"
                onClick={() => saveSignedDeckLog(entries)}
              >
                {copy.download}
              </button>
            )}
            {onOpenStandalone && standaloneLabel && (
              <button
                type="button"
                className="hp-word"
                data-testid="deck-log-open-standalone"
                onClick={onOpenStandalone}
              >
                {standaloneLabel}
              </button>
            )}
          </div>
        )}
        <form className="hp-ask" onSubmit={(e) => void add(e)}>
          <input
            type="text"
            data-testid="logbook-note-input"
            aria-label={copy.write}
            placeholder={copy.example}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <button type="submit" data-testid="logbook-submit-btn" disabled={!note.trim()}>
            {copy.sign}
          </button>
        </form>
        <div className="hp-chips" role="group" aria-label={copy.phrasesAria}>
          {copy.phrases.map((phrase) => (
            <button key={phrase} type="button" onClick={() => setNote(phrase)}>
              {phrase}
            </button>
          ))}
        </div>
        <p role="status">{said}</p>
      </PageSection>

      <PageSection title={copy.rows} note={copy.rowsNote}>
        {entries.length === 0 ? (
          <p data-testid="deck-logbook-empty-state">{copy.empty}</p>
        ) : (
          <ol className="hp-list" reversed>
            {entries.map((e) => (
              <li
                key={e.id}
                data-testid="deck-logbook-entry"
                data-urgent={broken.includes(`#${e.sequenceNumber}`) || undefined}
              >
                {e.officialLogRowTr}
                <small>
                  {[
                    `#${e.sequenceNumber}`,
                    formatDeckLogUtc(e.recordedAtIso, copy.locale),
                    e.category,
                    e.vesselImo ? `${e.vesselName}, IMO ${e.vesselImo}` : copy.noShip,
                    e.corridorCode,
                    e.shortSignature,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </li>
            ))}
          </ol>
        )}
      </PageSection>

      {entries.length > 0 && (
        <PageSection title={copy.changed} note={copy.changedNote}>
          <button
            type="button"
            className="hp-word"
            data-testid="logbook-check"
            onClick={() => setChecked({ rows: entries, result: verifyEd25519DeckLogChain(entries) })}
          >
            {copy.check}
          </button>
          {check && (
            <p role="status" data-testid="logbook-check-result" data-valid={check.allValid}>
              {check.allValid ? copy.whole(check.checkedCount) : copy.brokenAt(broken.join(', '))}
            </p>
          )}
          <PageRows
            rows={[
              { name: copy.lastLink, value: `${entries[0]!.contentHashHex.slice(0, 16)}…` },
              { name: copy.key, value: `${entries[0]!.publicKeyHex.slice(0, 16)}…`, note: copy.keyNote },
              {
                name: copy.engine,
                value: spoken.engineLabel,
                note: spoken.engine === 'web_speech_pcm_vad' ? copy.engineNote : null,
              },
            ]}
          />
        </PageSection>
      )}
    </>
  );
}

export function DeckLogPage({
  entries,
  place,
  onAddEntry,
  onOpenNotebook,
  onBack,
}: {
  /** Newest first. */
  readonly entries: Ed25519DeckLogEntry[];
  readonly place: SeaPlace | null;
  readonly onAddEntry: (note: string) => Promise<void>;
  readonly onOpenNotebook?: () => void;
  readonly onBack: () => void;
}) {
  const copy = useHorizonWords('deckLog', DECK_LOG_COPY);
  const [note, setNote] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const spoken = useSpokenNote(onAddEntry, (o) => setSaid(o.heard ? copy.added : copy.cannotListen));
  const today = entries.filter((e) => isDeckLogUtcToday(e.recordedAtIso)).length;

  return (
    <HorizonPage
      testId="deck-log-page"
      screen="deck_logbook"
      title={today === 0 ? copy.question : copy.today(today)}
      place={place}
      onBack={onBack}
      lead={
        <>
          <p>{copy.lead}</p>
          <div className="hp-row">
            <button
              type="button"
              className="hp-act"
              data-testid="logbook-voice-btn"
              aria-pressed={spoken.recording}
              onClick={() => void spoken.listen()}
            >
              {spoken.recording ? copy.listening : copy.speak}
            </button>
            {entries.length > 0 && (
              <button
                type="button"
                className="hp-word"
                data-testid="export-signed-logbook-btn"
                onClick={() => saveSignedDeckLog(entries)}
              >
                {copy.download}
              </button>
            )}
            {onOpenNotebook && (
              <button
                type="button"
                className="hp-word"
                data-testid="deck-log-open-notebook"
                onClick={onOpenNotebook}
              >
                {NOTEBOOK_LINK_COPY[copy.locale] ?? NOTEBOOK_LINK_COPY['en-GB']}
              </button>
            )}
          </div>
        </>
      }
    >
      <DeckLogBody
        entries={entries}
        copy={copy}
        spoken={spoken}
        note={note}
        setNote={setNote}
        said={said}
        setSaid={setSaid}
        onAddEntry={onAddEntry}
      />
    </HorizonPage>
  );
}
