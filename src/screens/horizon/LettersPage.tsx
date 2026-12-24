/**
 * Letters: a port's, an agent's or a class society's mail goes in; what it says, what has to be done
 * and a reply in its own language come out. Same reader as the old drawer.
 */
import { useState, type ChangeEvent } from 'react';
import {
  SAMPLE_MARITIME_EMAILS,
  translateCorrespondenceAsync,
  type TranslatedCorrespondenceResult,
} from '../../operations/correspondenceTranslator';
import type { VerifiedImoVessel } from '../../data/imoVesselsRegistry';
import type { ComputedSeaRoute } from '../../routing/maritimeSeaRouter';
import type { SeaPlace } from '../../sea/useSeaHere';
import { useI18n } from '../../i18n';
import { HorizonPage, PageRows, PageSection } from './HorizonPage';
import { LETTERS_COPY } from './lettersCopy';

export function LettersPage({ vessel, route, place, latestResult, onResultReady, onBack }: {
  readonly vessel: VerifiedImoVessel | null;
  /** The reply names the line when one is chosen; reading a letter needs none. */
  readonly route: ComputedSeaRoute | null;
  readonly place: SeaPlace | null;
  readonly latestResult: TranslatedCorrespondenceResult | null;
  readonly onResultReady: (result: TranslatedCorrespondenceResult) => void;
  readonly onBack: () => void;
}) {
  const { locale } = useI18n();
  const copy = LETTERS_COPY[locale] ?? LETTERS_COPY.en;
  const [letter, setLetter] = useState('');
  const [reading, setReading] = useState(false);
  const [showSamples, setShowSamples] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);

  const read = async (rawText: string, filename = copy.pastedFile) => {
    if (!rawText.trim()) {
      setProblem(copy.emptyFile);
      return;
    }
    setReading(true);
    setProblem(null);
    setCopied(null);
    try {
      onResultReady(
        await translateCorrespondenceAsync({
          rawText,
          filename,
          activeVesselLabel: vessel ? `${vessel.name} (IMO ${vessel.imo})` : undefined,
          activeVesselImo: vessel?.imo,
          activeVesselDraftM: vessel?.draftMeters,
          activeVesselPax: vessel?.paxCapacity,
          activeCorridorLabel: route ? `${route.origin.name} (${route.origin.unlocode}) – ${route.destination.name} (${route.destination.unlocode})` : undefined,
          destinationUnlocode: route?.destination.unlocode,
        }),
      );
    } finally {
      setReading(false);
    }
  };

  const readFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // The same file can be chosen again.
    e.target.value = '';
    if (!file) return;
    const text = await file.text().catch(() => '');
    setLetter(text);
    await read(text, file.name);
  };

  const copyReply = async () => {
    if (!latestResult) return;
    try {
      await navigator.clipboard.writeText(`Subject: ${latestResult.diplomaticReplySubject}\n\n${latestResult.diplomaticReplyBody}`);
      setCopied('yes');
    } catch {
      setCopied('no');
    }
  };

  const jobs = latestResult?.actionItems ?? [];

  return (
    <HorizonPage
      testId="letters-page"
      screen="correspondence"
      title={reading ? copy.reading : latestResult ? copy.found(jobs.length) : copy.question}
      place={place}
      onBack={onBack}
      lead={<p>{latestResult ? copy.checkIt : copy.lead}</p>}
    >
      {latestResult && (
        <div data-testid="correspondence-result-card">
          <PageSection title={copy.says} note={latestResult.subjectLine}>
            <p>{latestResult.turkishExecutiveSummary}</p>
            <PageRows
              rows={[
                { name: copy.deadlines, value: latestResult.extractedDeadlines.join(', ') || copy.notWritten },
                { name: copy.amounts, value: latestResult.extractedAmounts.join(', ') || copy.notWritten },
                { name: copy.sender, value: latestResult.senderRoleTr, note: copy.senderNote },
                { name: copy.language, value: latestResult.detectedLanguageLabelTr },
                { name: copy.reader, value: copy.readers[latestResult.engineUsed ?? 'deterministic_glossary'] },
              ]}
            />
          </PageSection>
          <PageSection title={copy.toDo} note={copy.toDoNote}>
            <ol className="hp-list">
              {jobs.map((job) => (
                <li key={job.id} data-urgent={job.priority === 'Kritik' || job.priority === 'Critical' || undefined}>
                  {job.actionTr}
                  <small>
                    {/* A date the letter does not hold is CAELUS's own suggestion, and is called one. */}
                    {latestResult.extractedDeadlines.includes(job.deadlineTr) ? copy.until(job.deadlineTr) : copy.suggested(job.deadlineTr)}
                  </small>
                  <small>{`${copy.owner(job.ownerRoleTr)} ${job.category}, ${copy.priorities[job.priority]}.`}</small>
                </li>
              ))}
            </ol>
          </PageSection>
          <PageSection title={copy.reply} note={copy.replyNote(copy.replyLanguages[latestResult.diplomaticReplyLang])}>
            <div className="hp-paper" data-testid="letters-reply" lang={latestResult.diplomaticReplyLang}>
              <strong>{latestResult.diplomaticReplySubject}</strong>
              {latestResult.diplomaticReplyBody}
            </div>
            <button type="button" className="hp-act" data-testid="letters-copy" onClick={() => void copyReply()}>
              {copied === 'yes' ? copy.copied : copy.copy}
            </button>
            {copied === 'no' && <p role="status">{copy.copyFailed}</p>}
          </PageSection>
        </div>
      )}
      <PageSection title={latestResult ? copy.another : copy.letter} note={copy.privacy}>
        <textarea
          rows={6}
          data-testid="correspondence-textarea"
          aria-label={copy.letter}
          placeholder={copy.paste}
          value={letter}
          onChange={(e) => setLetter(e.target.value)}
        />
        <div className="hp-row">
          <label className="hp-word">
            {copy.file}
            <input type="file" accept=".eml,.msg,.txt" data-testid="letters-file" onChange={(e) => void readFile(e)} />
          </label>
          <button type="button" className="hp-word" data-testid="correspondence-load-sample-toggle" aria-expanded={showSamples} onClick={() => setShowSamples((v) => !v)}>
            {copy.samples}
          </button>
        </div>
        {showSamples && (
          <ul className="hp-list" data-testid="correspondence-sample-list">
            {SAMPLE_MARITIME_EMAILS.map((sample) => (
              <li key={sample.id}>
                <button
                  type="button"
                  className="hp-word"
                  data-testid={`correspondence-sample-${sample.lang}`}
                  disabled={reading}
                  onClick={() => {
                    setLetter(sample.rawContent);
                    void read(sample.rawContent, sample.filename);
                  }}
                >
                  {sample.labelTr}
                </button>
              </li>
            ))}
          </ul>
        )}
        {problem && <p role="alert">{problem}</p>}
        {/* The decision is the letter until it is read; after that it is the reply. */}
        <button
          type="button"
          className={latestResult ? 'hp-word' : 'hp-act'}
          data-testid="correspondence-analyze-btn"
          disabled={reading || !letter.trim()}
          onClick={() => void read(letter)}
        >
          {reading ? copy.reading : copy.read}
        </button>
      </PageSection>
    </HorizonPage>
  );
}
