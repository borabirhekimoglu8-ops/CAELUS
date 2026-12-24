/** The notebook: ask, see where it is written, add your own papers, and hear the line summed up. */
import { isOptimizationUnconfigured } from '../../core/deterministicQuadEngine';
import { useI18n } from '../../i18n';
import { isReadyNote } from '../../notebook/knowledgeNotebook';
import { useNotebook, type NotebookSources } from '../../notebook/useNotebook';
import { useBaseCaelus } from '../../platform/CaelusContext';
import { Note, ScreenRoot, Section } from '../../ui/primitives';
import { useFinding } from '../finding';
import { REPORT_FINDINGS } from '../reportFindings';
import { PageField } from './HorizonPage';

export function NotebookScreen({ sources, onToggleSource, onAddSource }: NotebookSources) {
  const { t, locale } = useI18n();
  const { route, vessel, evalBundle } = useBaseCaelus();
  const worked = evalBundle && !isOptimizationUnconfigured(evalBundle.optimization) ? evalBundle : null;
  const book = useNotebook({ sources, onAddSource, route, vessel, evalBundle: worked });
  const say = REPORT_FINDINGS[locale].notebook;
  const asked = book.searchQuery.trim() !== '';
  const found = book.searchHits.length;
  useFinding(
    !asked ? { title: say.ask, lead: say.in(String(book.checkedSources.length)) } : found > 0 ? { title: say.hits(String(found)), lead: say.under } : { title: say.none, lead: say.noneLead }
  );
  return (
    <ScreenRoot testId="screen-notebook">
      <Section title={say.search}>
        <input type="search" aria-label={say.search} data-testid="notebook-search" value={book.searchQuery} onChange={(e) => book.setSearchQuery(e.target.value)} placeholder={t('ui.searchCheckedSourcesPh')} />
        <ul className="hp-list" aria-live="polite" data-testid="notebook-hits">
          {book.searchHits.map((hit) => (
            <li key={hit.id}>
              <span className="cx-note">{hit.title}{isReadyNote(hit.id) && `. ${say.ready}`}</span>
              <p>{hit.excerpt}</p>
            </li>
          ))}
        </ul>
      </Section>
      <Section title={say.notes} subtitle={`${book.checkedSources.length} / ${sources.length}`}>
        <ul className="hp-list">
          {sources.map((s) => (
            <li key={s.id}>
              <label className="hp-check">
                <input type="checkbox" checked={s.checked} data-testid={`notebook-source-${s.id}`} onChange={() => onToggleSource(s.id)} />
                <span>
                  {s.title}
                  <span className="cm-sub-line">{isReadyNote(s.id) ? say.ready : `${s.category}, ${s.sourceOrigin}, ${s.capturedAt}`}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </Section>
      <Section title={say.add}>
        <label className="cx-field">
          <span className="cx-label">{t('ui.addDocumentBtn')}</span>
          <input type="file" data-testid="notebook-file" accept=".pdf,.docx,.xlsx,.xls,.csv,.html,.md,.txt" onChange={(e) => void book.handleFileUpload(e)} />
        </label>
        {book.uploadStatus && <Note>{book.uploadStatus}</Note>}
        <button type="button" className="cx-btn" data-testid="notebook-clip" aria-pressed={book.showClipper} onClick={() => book.setShowClipper(!book.showClipper)}>{t('ui.captureNoticeBtn')}</button>
        {book.showClipper && (
          <form
            className="hp-form"
            onSubmit={(e) => {
              e.preventDefault();
              book.handleSaveClip();
            }}
          >
            <PageField name={t('ui.noticeTitlePlaceholder')}><input type="text" data-testid="notebook-clip-title" value={book.clipTitle} onChange={(e) => book.setClipTitle(e.target.value)} /></PageField>
            <PageField name={t('ui.institutionUrlPlaceholder')}><input type="text" value={book.clipSource} onChange={(e) => book.setClipSource(e.target.value)} /></PageField>
            <PageField name={t('ui.pasteNoticePlaceholder')}><textarea rows={4} data-testid="notebook-clip-body" value={book.clipBody} onChange={(e) => book.setClipBody(e.target.value)} /></PageField>
            <button type="submit" className="cx-btn primary" data-testid="notebook-clip-save" disabled={!book.clipTitle.trim() || !book.clipBody.trim()}>{t('ui.saveToNotebookBtn')}</button>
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
                <button key={l} type="button" aria-pressed={book.audioLang === l} onClick={() => book.setAudioLang(l)}>{new Intl.DisplayNames([l], { type: 'language' }).of(l)}</button>
              ))}
            </div>
            <div className="cx-row">
              <button type="button" className="cx-btn" onClick={book.speaking ? book.handleStopAudio : book.handlePlayAudioSummary}>{book.speaking ? t('ui.stopBtn') : t('ui.listenAudioSummaryBtn')}</button>
              <button type="button" className="cx-btn" data-testid="notebook-save-gbrain-btn" onClick={() => void book.handleSaveToGBrain()}>{t('ui.commitDecisionMemoryBtn')}</button>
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
    </ScreenRoot>
  );
}
