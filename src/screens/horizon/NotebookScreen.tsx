/**
 * The notebook and deck logbook (`defter`, K5.24):
 *   1) Knowledge notebook — search cited rules & papers, add your own documents, hear the line summed up.
 *   2) Deck logbook — UTC-timestamped, device-key Ed25519-signed log chained & persisted across reloads.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { isOptimizationUnconfigured } from '../../core/deterministicQuadEngine';
import { persistDeckLogbookRecord } from '../../corporate/gbrainPgliteStore';
import { useI18n, type CaelusLocale } from '../../i18n';
import { isReadyNote } from '../../notebook/knowledgeNotebook';
import { useNotebook, type NotebookSources } from '../../notebook/useNotebook';
import { useBaseCaelus } from '../../platform/CaelusContext';
import { Note, ScreenRoot, Section } from '../../ui/primitives';
import { readDeckLog, writeDeckLog } from '../../voice/deckLogStore';
import { createEd25519DeckLogEntry, type Ed25519DeckLogEntry } from '../../voice/OfflineVoiceDeckLogbook';
import { useSpokenNote } from '../../voice/useSpokenNote';
import { useFinding } from '../finding';
import { REPORT_FINDINGS } from '../reportFindings';
import { DECK_LOG_COPY } from './deckLogCopy';
import { DeckLogBody, formatDeckLogUtc, isDeckLogUtcToday } from './DeckLogPage';
import { PageField } from './HorizonPage';
import { useHorizonWords } from './words';

type DefterHalf = 'notebook' | 'logbook';

const DEFTER_HALF_COPY: Record<
  CaelusLocale,
  {
    tabsAria: string;
    notebookTab: string;
    logbookTab: (count: number) => string;
    openStandaloneLog: string;
    logMatchesHeading: string;
    switchLogHint: (count: number) => string;
  }
> = {
  tr: {
    tabsAria: 'Bilgi defteri ve güverte jurnali',
    notebookTab: 'Bilgi defteri',
    logbookTab: (n) => (n > 0 ? `Güverte jurnali (${n})` : 'Güverte jurnali'),
    openStandaloneLog: 'Seyir defteri tam ekranını aç',
    logMatchesHeading: 'İmzalı güverte jurnalinde eşleşen kayıtlar',
    switchLogHint: (n) =>
      n === 0
        ? 'Bu cihazda henüz imzalı güverte jurnali kaydı yok.'
        : `Bu cihazda Ed25519 imzalı ${n} güverte jurnali kaydı saklanıyor.`,
  },
  en: {
    tabsAria: 'Knowledge notebook and deck logbook',
    notebookTab: 'Knowledge notebook',
    logbookTab: (n) => (n > 0 ? `Deck logbook (${n})` : 'Deck logbook'),
    openStandaloneLog: 'Open full deck logbook page',
    logMatchesHeading: 'Matching signed deck logbook entries',
    switchLogHint: (n) =>
      n === 0
        ? 'No signed deck logbook entries on this device yet.'
        : `${n} Ed25519-signed deck logbook entries are kept on this device.`,
  },
  el: {
    tabsAria: 'Σημειωματάριο γνώσης και ημερολόγιο γέφυρας',
    notebookTab: 'Σημειωματάριο γνώσης',
    logbookTab: (n) => (n > 0 ? `Ημερολόγιο γέφυρας (${n})` : 'Ημερολόγιο γέφυρας'),
    openStandaloneLog: 'Άνοιγμα πλήρους σελίδας ημερολογίου',
    logMatchesHeading: 'Εγγραφές ημερολογίου γέφυρας που ταιριάζουν',
    switchLogHint: (n) =>
      n === 0
        ? 'Δεν υπάρχουν ακόμη υπογεγραμμένες εγγραφές ημερολογίου σε αυτή τη συσκευή.'
        : `Φυλάσσονται ${n} εγγραφές ημερολογίου με υπογραφή Ed25519 σε αυτή τη συσκευή.`,
  },
  fr: {
    tabsAria: 'Carnet de connaissances et journal de bord',
    notebookTab: 'Carnet de connaissances',
    logbookTab: (n) => (n > 0 ? `Journal de bord (${n})` : 'Journal de bord'),
    openStandaloneLog: 'Ouvrir la page complète du journal de bord',
    logMatchesHeading: 'Entrées signées correspondantes du journal de bord',
    switchLogHint: (n) =>
      n === 0
        ? 'Aucune entrée signée du journal de bord sur cet appareil pour l’instant.'
        : `${n} entrées du journal de bord signées Ed25519 sont gardées sur cet appareil.`,
  },
};

export interface NotebookScreenProps extends NotebookSources {
  readonly deckEntries?: Ed25519DeckLogEntry[];
  readonly onAddDeckEntry?: (note: string) => Promise<void>;
  readonly onOpenDeckLog?: () => void;
  readonly initialHalf?: DefterHalf;
}

export function NotebookScreen({
  sources,
  onToggleSource,
  onAddSource,
  deckEntries: controlledEntries,
  onAddDeckEntry,
  onOpenDeckLog,
  initialHalf = 'notebook',
}: NotebookScreenProps) {
  const { t, locale, speechLang } = useI18n();
  const { route, vessel, evalBundle } = useBaseCaelus();
  const worked = evalBundle && !isOptimizationUnconfigured(evalBundle.optimization) ? evalBundle : null;
  const book = useNotebook({ sources, onAddSource, route, vessel, evalBundle: worked });
  const say = REPORT_FINDINGS[locale].notebook;
  const halfCopy = DEFTER_HALF_COPY[locale] ?? DEFTER_HALF_COPY.en;
  const logCopy = useHorizonWords('deckLog', DECK_LOG_COPY);

  const [half, setHalf] = useState<DefterHalf>(initialHalf);
  const [localEntries, setLocalEntries] = useState<Ed25519DeckLogEntry[]>(() => controlledEntries ?? readDeckLog());
  const localRef = useRef<Ed25519DeckLogEntry[]>(localEntries);
  localRef.current = controlledEntries ?? localEntries;
  const entries = controlledEntries ?? localEntries;

  const fallbackAddEntry = useCallback(
    async (rawTranscript: string) => {
      if (onAddDeckEntry) {
        await onAddDeckEntry(rawTranscript);
        return;
      }
      const latest = localRef.current[0];
      const nextSeq = (latest?.sequenceNumber ?? 0) + 1;
      const prevHash = latest?.contentHashHex ?? 'GENESIS-CAELUS-ED25519-0000';
      const corridorCode = route ? `${route.origin.unlocode}-${route.destination.unlocode}` : undefined;
      const entry = createEd25519DeckLogEntry({
        rawTranscript,
        sequenceNumber: nextSeq,
        previousHash: prevHash,
        vesselImo: vessel?.imo,
        vesselName: vessel?.name,
        corridorCode,
      });
      const rows = [entry, ...localRef.current];
      localRef.current = rows;
      setLocalEntries(rows);
      writeDeckLog(rows);
      await persistDeckLogbookRecord({
        id: entry.id,
        sequenceNumber: entry.sequenceNumber,
        eventTimeLocal: entry.eventTimeLocal,
        corridorCode: entry.corridorCode,
        vesselImo: entry.vesselImo,
        officialLogRowTr: entry.officialLogRowTr,
        signatureHex: entry.ed25519SignatureHex,
        recordedAtIso: entry.recordedAtIso,
      });
    },
    [onAddDeckEntry, route, vessel]
  );

  const [note, setNote] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const spoken = useSpokenNote(fallbackAddEntry, (o) => setSaid(o.heard ? logCopy.added : logCopy.cannotListen));

  const queryTrimmed = book.searchQuery.trim();
  const asked = queryTrimmed !== '';
  const matchingLogEntries = useMemo(() => {
    if (!asked) return [];
    const q = queryTrimmed.toLowerCase();
    return entries
      .filter((e) => `${e.officialLogRowTr} ${e.category} ${e.corridorCode} ${e.vesselName}`.toLowerCase().includes(q))
      .slice(0, 6);
  }, [asked, queryTrimmed, entries]);

  const found = book.searchHits.length + matchingLogEntries.length;
  const todayLogs = entries.filter((e) => isDeckLogUtcToday(e.recordedAtIso)).length;

  useFinding(
    half === 'logbook'
      ? {
          title: todayLogs === 0 ? logCopy.question : logCopy.today(todayLogs),
          lead: logCopy.lead,
        }
      : !asked
        ? { title: say.ask, lead: say.in(String(book.checkedSources.length)) }
        : found > 0
          ? { title: say.hits(String(found)), lead: say.under }
          : { title: say.none, lead: say.noneLead }
  );

  void speechLang;

  return (
    <ScreenRoot testId="screen-notebook">
      <div className="hp-tabs" role="tablist" aria-label={halfCopy.tabsAria}>
        <button
          type="button"
          role="tab"
          data-testid="defter-tab-notebook"
          aria-selected={half === 'notebook'}
          onClick={() => setHalf('notebook')}
        >
          {halfCopy.notebookTab}
        </button>
        <button
          type="button"
          role="tab"
          data-testid="defter-tab-logbook"
          aria-selected={half === 'logbook'}
          onClick={() => setHalf('logbook')}
        >
          {halfCopy.logbookTab(entries.length)}
        </button>
      </div>

      {half === 'logbook' ? (
        <div data-testid="defter-logbook-half">
          <DeckLogBody
            entries={entries}
            copy={logCopy}
            spoken={spoken}
            note={note}
            setNote={setNote}
            said={said}
            setSaid={setSaid}
            onAddEntry={fallbackAddEntry}
            includeTopActions
            onOpenStandalone={onOpenDeckLog}
            standaloneLabel={halfCopy.openStandaloneLog}
          />
        </div>
      ) : (
        <>
          <Section title={say.search}>
            <input
              type="search"
              aria-label={say.search}
              data-testid="notebook-search"
              value={book.searchQuery}
              onChange={(e) => book.setSearchQuery(e.target.value)}
              placeholder={t('ui.searchCheckedSourcesPh')}
            />
            <ul className="hp-list" aria-live="polite" data-testid="notebook-hits">
              {book.searchHits.map((hit) => (
                <li key={hit.id}>
                  <span className="cx-note">
                    {hit.title}
                    {isReadyNote(hit.id) && `. ${say.ready}`}
                  </span>
                  <p>{hit.excerpt}</p>
                </li>
              ))}
            </ul>
            {matchingLogEntries.length > 0 && (
              <div data-testid="deck-log-search-hits">
                <h3>{halfCopy.logMatchesHeading}</h3>
                <ul className="hp-list">
                  {matchingLogEntries.map((entry) => (
                    <li key={entry.id}>
                      <span>{entry.officialLogRowTr}</span>
                      <small>
                        {`#${entry.sequenceNumber} · ${formatDeckLogUtc(entry.recordedAtIso, logCopy.locale)} · ${entry.shortSignature}`}
                      </small>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Section>

          <Section title={say.notes} subtitle={`${book.checkedSources.length} / ${sources.length}`}>
            <ul className="hp-list">
              {sources.map((s) => (
                <li key={s.id}>
                  <label className="hp-check">
                    <input
                      type="checkbox"
                      checked={s.checked}
                      data-testid={`notebook-source-${s.id}`}
                      onChange={() => onToggleSource(s.id)}
                    />
                    <span>
                      {s.title}
                      <span className="cm-sub-line">
                        {isReadyNote(s.id) ? say.ready : `${s.category}, ${s.sourceOrigin}, ${s.capturedAt}`}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </Section>

          <Section title={say.add}>
            <label className="cx-field">
              <span className="cx-label">{t('ui.addDocumentBtn')}</span>
              <input
                type="file"
                data-testid="notebook-file"
                accept=".pdf,.docx,.xlsx,.xls,.csv,.html,.md,.txt"
                onChange={(e) => void book.handleFileUpload(e)}
              />
            </label>
            {book.uploadStatus && <Note>{book.uploadStatus}</Note>}
            <button
              type="button"
              className="cx-btn"
              data-testid="notebook-clip"
              aria-pressed={book.showClipper}
              onClick={() => book.setShowClipper(!book.showClipper)}
            >
              {t('ui.captureNoticeBtn')}
            </button>
            {book.showClipper && (
              <form
                className="hp-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  book.handleSaveClip();
                }}
              >
                <PageField name={t('ui.noticeTitlePlaceholder')}>
                  <input
                    type="text"
                    data-testid="notebook-clip-title"
                    value={book.clipTitle}
                    onChange={(e) => book.setClipTitle(e.target.value)}
                  />
                </PageField>
                <PageField name={t('ui.institutionUrlPlaceholder')}>
                  <input
                    type="text"
                    value={book.clipSource}
                    onChange={(e) => book.setClipSource(e.target.value)}
                  />
                </PageField>
                <PageField name={t('ui.pasteNoticePlaceholder')}>
                  <textarea
                    rows={4}
                    data-testid="notebook-clip-body"
                    value={book.clipBody}
                    onChange={(e) => book.setClipBody(e.target.value)}
                  />
                </PageField>
                <button
                  type="submit"
                  className="cx-btn primary"
                  data-testid="notebook-clip-save"
                  disabled={!book.clipTitle.trim() || !book.clipBody.trim()}
                >
                  {t('ui.saveToNotebookBtn')}
                </button>
              </form>
            )}
          </Section>

          <Section title={t('ui.studioOutputAudioTitle')}>
            {!book.studio ? (
              <Note>{say.route}</Note>
            ) : (
              <>
                <div className="cx-seg" role="group" aria-label={t('ui.studioOutputAudioTitle')}>
                  {(['tr', 'en', 'el'] as const).map((l) => (
                    <button
                      key={l}
                      type="button"
                      aria-pressed={book.audioLang === l}
                      onClick={() => book.setAudioLang(l)}
                    >
                      {new Intl.DisplayNames([l], { type: 'language' }).of(l)}
                    </button>
                  ))}
                </div>
                <div className="cx-row">
                  <button
                    type="button"
                    className="cx-btn"
                    onClick={book.speaking ? book.handleStopAudio : book.handlePlayAudioSummary}
                  >
                    {book.speaking ? t('ui.stopBtn') : t('ui.listenAudioSummaryBtn')}
                  </button>
                  <button
                    type="button"
                    className="cx-btn"
                    data-testid="notebook-save-gbrain-btn"
                    onClick={() => void book.handleSaveToGBrain()}
                  >
                    {t('ui.commitDecisionMemoryBtn')}
                  </button>
                </div>
                {book.memorySavedNote && <Note>{book.memorySavedNote}</Note>}
                <ul className="hp-list">
                  {book.studio.riskMatrixRows.map((row) => (
                    <li key={row.area}>
                      <strong>{row.area}</strong> {row.status}
                      <span className="cm-sub-line">{row.action}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Section>

          <Section title={halfCopy.logbookTab(entries.length)}>
            <Note>{halfCopy.switchLogHint(entries.length)}</Note>
            <div className="hp-row">
              <button
                type="button"
                className="hp-word"
                data-testid="notebook-switch-logbook"
                onClick={() => setHalf('logbook')}
              >
                {halfCopy.logbookTab(entries.length)}
              </button>
              {onOpenDeckLog && (
                <button
                  type="button"
                  className="hp-word"
                  data-testid="notebook-open-standalone-log"
                  onClick={onOpenDeckLog}
                >
                  {halfCopy.openStandaloneLog}
                </button>
              )}
            </div>
          </Section>
        </>
      )}
    </ScreenRoot>
  );
}
