/** The end of the day: did the plan hold, who does what after the meeting, what the rival charges, and what speaks against the plan. */
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import type { RedTeamAssessmentResult, RedTeamPlanInput } from '../../assistant/RedTeamDevilsAdvocate';
import { parseCompetitorTariffSource, SAMPLE_COMPETITOR_BROCHURES, type CompetitorTariffParseResult } from '../../automation/CompetitorScreenshotParser';
import { isOptimizationUnconfigured } from '../../core/deterministicQuadEngine';
import { DAY_FIELDS, dayVariance, NO_FIGURES, readFigure, type DayField, type DayFigures } from '../../domain/dayEnd/variance';
import { useI18n } from '../../i18n';
import type { SeaPlace } from '../../sea/useSeaHere';
import { extractAndPersistMeetingActions, SAMPLE_MEETING_VHF_TRANSCRIPTS, type LiveMeetingExtractionResult } from '../../voice/LiveMeetingActionExtractor';
import { useSpokenNote } from '../../voice/useSpokenNote';
import { DAY_END_COPY, type DayEndCopy } from './dayEndCopy';
import { HorizonPage, PageRows, PageSection } from './HorizonPage';
import { useHorizonWords } from './words';

type Typed = Readonly<Record<DayField, string>>;
const EMPTY: Typed = { passengers: '', fareEur: '', fuelKg: '', fuelEurPerTon: '' };
const figures = (typed: Typed): DayFigures =>
  DAY_FIELDS.reduce<DayFigures>((all, f) => ({ ...all, [f]: readFigure(typed[f]) }), NO_FIGURES);

export function DayEndPage({ place, corridor, plan, latestTariff, startAtTariff, onFindRoutes, onBack }: {
  readonly place: SeaPlace | null;
  /** The code of the chosen route, for the jobs that name no port of their own. */
  readonly corridor: string | null;
  /** What the counter view is worked out from; null without a route. */
  readonly plan: RedTeamPlanInput | null;
  readonly latestTariff: CompetitorTariffParseResult | null;
  /** A tariff was just dropped on the app, so its result is what the user came for. */
  readonly startAtTariff: boolean;
  readonly onFindRoutes: () => void;
  readonly onBack: () => void;
}) {
  const { speechLang } = useI18n();
  const copy = useHorizonWords('dayEnd', DAY_END_COPY);
  const [planned, setPlanned] = useState(EMPTY);
  const [actual, setActual] = useState(EMPTY);
  const day = useMemo(() => dayVariance(figures(planned), figures(actual)), [planned, actual]);
  const eur = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v).toLocaleString(copy.locale)} €`;
  const total = day.totalEur === null ? null : Math.round(day.totalEur);
  const title = total === null ? copy.question : total === 0 ? copy.held : copy.off(Math.abs(total).toLocaleString(copy.locale), total > 0);
  const most = Math.max(1, ...day.parts.map((p) => Math.abs(p.eur)));
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

  const say = () => {
    const words = [title, day.partial && copy.partial[day.partial], ...day.parts.map((p) => `${copy.moved[p.field]}: ${eur(p.eur)}`)].filter(Boolean).join('. ');
    const u = new SpeechSynthesisUtterance(words);
    u.lang = speechLang;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  };

  const field = (side: 'planned' | 'actual', f: DayField) => {
    const [typed, set] = side === 'planned' ? [planned, setPlanned] : [actual, setActual];
    const bad = typed[f].trim() !== '' && readFigure(typed[f]) === null;
    return (
      <td>
        <input
          type="text"
          inputMode="decimal"
          data-testid={`day-${side}-${f}`}
          aria-label={`${copy.fields[f]}, ${copy[side]}`}
          aria-invalid={bad || undefined}
          placeholder="–"
          value={typed[f]}
          onChange={(e) => set({ ...typed, [f]: e.target.value })}
        />
      </td>
    );
  };

  return (
    <HorizonPage
      testId="day-end-page"
      screen="autonomous_wave2"
      title={title}
      place={place}
      onBack={onBack}
      lead={
        <>
          <p>{day.partial ? copy.partial[day.partial] : copy.lead}</p>
          {total !== null && canSpeak && <button type="button" className="hp-word" data-testid="eod-speak-btn" onClick={say}>{copy.speak}</button>}
        </>
      }
    >
      <PageSection title={copy.day} note={copy.dayNote}>
        <table className="hp-figures">
          <thead>
            <tr><th scope="col"><span className="hp-hidden">{copy.what}</span></th><th scope="col">{copy.planned}</th><th scope="col">{copy.actual}</th></tr>
          </thead>
          <tbody>
            {DAY_FIELDS.map((f) => (
              <tr key={f}><th scope="row">{copy.fields[f]}</th>{field('planned', f)}{field('actual', f)}</tr>
            ))}
          </tbody>
        </table>
        {day.parts.length > 0 && (
          <ul className="hp-bars" data-testid="day-parts">
            {day.parts.map((p) => (
              <li key={p.field}>
                <span>{copy.moved[p.field]}</span>
                <span>{eur(p.eur)}</span>
                <i aria-hidden="true" data-loss={p.eur < 0 || undefined} style={{ inlineSize: `${(Math.abs(p.eur) / most) * 50}%` }} />
              </li>
            ))}
          </ul>
        )}
      </PageSection>
      <Meeting copy={copy} corridor={corridor} />
      <Tariff copy={copy} latest={latestTariff} startHere={startAtTariff} />
      <CounterView copy={copy} plan={plan} />
      <PageSection title={copy.routes} note={copy.routesNote}>
        <button type="button" className="hp-word" data-testid="day-find-routes" onClick={onFindRoutes}>{copy.findRoutes}</button>
      </PageSection>
    </HorizonPage>
  );
}

/** A text that is pasted, typed or read from a file. */
function TextIn({ copy, testId, label, placeholder, accept, value, onChange, onFile, samples, children }: {
  readonly copy: DayEndCopy;
  readonly testId: string;
  readonly label: string;
  readonly placeholder: string;
  readonly accept: string;
  readonly value: string;
  readonly onChange: (text: string) => void;
  readonly onFile: (text: string, name: string) => void;
  readonly samples: readonly { readonly id: string; readonly label: string; readonly use: () => void }[];
  readonly children?: React.ReactNode;
}) {
  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) onFile(await file.text().catch(() => ''), file.name);
  };
  return (
    <>
      <textarea rows={5} data-testid={`${testId}-input`} aria-label={label} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
      <div className="hp-row">
        {children}
        <label className="hp-word">
          {copy.file}
          <input type="file" accept={accept} data-testid={`${testId}-file`} onChange={(e) => void pick(e)} />
        </label>
        {samples.map((s) => <button key={s.id} type="button" className="hp-word" onClick={s.use}>{s.label}</button>)}
      </div>
    </>
  );
}

function Meeting({ copy, corridor }: { readonly copy: DayEndCopy; readonly corridor: string | null }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<LiveMeetingExtractionResult | null>(null);
  const [deaf, setDeaf] = useState(false);
  const spoken = useSpokenNote(async (words) => setNote((n) => (n.trim() ? `${n.trim()}\n${words}` : words)), (o) => setDeaf(!o.heard));

  const extract = async () => {
    setBusy(true);
    try {
      setResult(await extractAndPersistMeetingActions({ transcript: note, corridorCode: corridor ?? '' }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageSection title={copy.meeting} note={copy.meetingNote}>
      <TextIn
        copy={copy} testId="meeting" label={copy.meetingLabel} placeholder={copy.meetingExample} accept=".txt,.md,.csv,.srt,.log"
        value={note} onChange={setNote} onFile={(text) => setNote(text)}
        samples={SAMPLE_MEETING_VHF_TRANSCRIPTS.map((s) => ({ id: s.id, label: s.labelTr, use: () => setNote(s.transcript) }))}
      >
        <button type="button" className="hp-word" data-testid="meeting-vhf-mic-btn" aria-pressed={spoken.recording} onClick={() => void spoken.listen()}>
          {spoken.recording ? copy.listening : copy.listen}
        </button>
      </TextIn>
      {deaf && <p role="status">{copy.cannotListen}</p>}
      <button type="button" className="hp-act" data-testid="meeting-extract-btn" disabled={busy || !note.trim()} onClick={() => void extract()}>{copy.extract}</button>
      {result && (
        <div data-testid="meeting-extraction-result" role="status">
          <p>{result.tasks.length + result.decisions.length === 0 ? copy.noJobs : copy.jobs(result.tasks.length, result.decisions.length)}</p>
          <ul className="hp-list">
            {result.decisions.map((d) => <li key={d.id}>{d.decisionTitle}<small>{copy.decision(d.speaker)}</small></li>)}
            {result.tasks.map((task) => (
              <li key={task.id} data-urgent={task.priority === 'Kritik' || task.priority === 'Critical' || undefined}>
                {task.titleTr}
                <small>{[task.deadlineTr, copy.ownerGuess(task.ownerRoleTr), task.portOrVesselRef].filter(Boolean).join(' · ')}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
    </PageSection>
  );
}

function Tariff({ copy, latest, startHere }: { readonly copy: DayEndCopy; readonly latest: CompetitorTariffParseResult | null; readonly startHere: boolean }) {
  const [text, setText] = useState('');
  const [own, setOwn] = useState<CompetitorTariffParseResult | null>(null);
  const place = useRef<HTMLDivElement>(null);
  const result = own ?? latest;
  useEffect(() => {
    if (startHere) place.current?.scrollIntoView?.({ block: 'start' });
  }, [startHere]);
  const read = (rawText: string, filename: string) => {
    setText(rawText);
    setOwn(parseCompetitorTariffSource({ rawText, filename, persistToWarRoom: true }));
  };
  const price = (v: number | null) => (v === null ? copy.notGiven : `${v.toLocaleString(copy.locale)} €`);

  return (
    <div ref={place}>
      <PageSection title={copy.tariff} note={copy.tariffNote}>
        <TextIn
          copy={copy} testId="tariff" label={copy.tariffLabel} placeholder={copy.tariffExample} accept=".txt,.csv,.md,.json,.html"
          value={text} onChange={setText} onFile={read}
          samples={SAMPLE_COMPETITOR_BROCHURES.map((b) => ({ id: b.id, label: b.labelTr, use: () => read(b.rawText, b.filename) }))}
        />
        <button type="button" className="hp-word" data-testid="competitor-parse-btn" disabled={!text.trim()} onClick={() => read(text, copy.pastedFile)}>{copy.readTariff}</button>
        {result && (
          <div data-testid="competitor-parse-result" role="status">
            <p>{result.summaryTr}</p>
            <PageRows
              rows={result.sailings.map((s) => ({
                name: s.arrivalTime ? `${s.departureTime} – ${s.arrivalTime}` : s.departureTime,
                value: price(s.oneWayAdultEur),
                note: `${copy.sameDay}: ${price(s.sameDayReturnEur)}, ${copy.openReturn}: ${price(s.openReturnEur)}`,
              }))}
            />
          </div>
        )}
      </PageSection>
    </div>
  );
}

function CounterView({ copy, plan }: { readonly copy: DayEndCopy; readonly plan: RedTeamPlanInput | null }) {
  const [busy, setBusy] = useState(false);
  // Held with the plan it was worked out from, so another ship or route takes it off the screen.
  const [made, setMade] = useState<{ plan: RedTeamPlanInput; result: RedTeamAssessmentResult } | null>(null);
  const ready = plan !== null && !isOptimizationUnconfigured(plan.evalBundle.optimization);
  const result = made && made.plan === plan ? made.result : null;

  const run = async () => {
    if (!plan) return;
    setBusy(true);
    try {
      const { runRedTeamDevilsAdvocateAsync } = await import('../../assistant/RedTeamDevilsAdvocate');
      setMade({ plan, result: await runRedTeamDevilsAdvocateAsync({ ...plan, monteCarloScenarios: 2500 }) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageSection title={copy.counter} note={copy.counterNote}>
      {!ready || !plan ? (
        <p data-testid="red-team-empty-state">{copy.counterNeeds}</p>
      ) : (
        <>
          <p>{copy.basis(plan.avgTicketFareEur.toLocaleString(copy.locale), String(plan.expectedLoadFactorPct), plan.fuelPriceEurPerTon.toLocaleString(copy.locale))}</p>
          <button type="button" className="hp-word" data-testid="red-team-run-btn" disabled={busy} onClick={() => void run()}>{busy ? copy.counting : copy.runCounter}</button>
          {result && (
            <div data-testid="red-team-result" role="status">
              <p>{result.executiveSummaryTr}</p>
              <ol className="hp-list">
                {result.counterArguments.map((a) => (
                  <li key={a.id} data-testid="red-team-counter-arg" data-urgent={a.severity === 'Kritik' || a.severity === 'Critical' || undefined}>
                    {a.titleTr}
                    <small>{a.argumentTr}</small>
                    <small>{a.keyMetrics.map((m) => `${m.labelTr}: ${m.value}`).join(' · ')}</small>
                    <small>{copy.answer(a.mitigationTr)}</small>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </>
      )}
    </PageSection>
  );
}
