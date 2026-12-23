import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import { LOCALE_METADATA, useI18n } from '../../i18n';
import {
  executeDualBrainCommand,
  type AssistantActionDispatchers,
  type AssistantScreenContext,
  type DualBrainExecutionResult,
  type DualBrainHistoryTurn,
} from '../../voice/dualBrainAssistant';
import { SPEECH_LANG_CODES, type AssistantLocale } from '../../voice/whisperOfflineAssistant';
import { answerModeLabel } from '../../core/offlineCore';
import { listen, type Listening } from '../../voice/listen';
import { HorizonSea } from '../../sea/HorizonSea';
import { seaInputs, UNKNOWN_SEA } from '../../sea/forecast';
import { isKahinQuestion, type KahinArrivalPort } from '../../sea/kahinSea';
import { isDay } from '../../sea/sky';
import { positionLabel, type SeaPlace } from '../../sea/useSeaHere';
import { PortholeEmblem } from '../brand/PortholeEmblem';
import { KahinWaterControls } from './KahinWaterControls';
import { calmMotion } from './SeaCanvas';
import { useKahinOnSea } from './useKahinOnSea';
import { useSpeech, useVoiceChoice } from './useSpeech';
import './caelus-sea.css';

/** Where nothing is open yet, such as the world screen. */
const NOTHING_OPEN: AssistantScreenContext = {
  screen: 'home', homeTab: 'passage', activeDrawer: null, viewMode: 'globe3d', route: null, vessel: null, evalBundle: null, commercial: null,
  maintenance: null, selectedClassId: 'DNV', maintenanceScenario: 'baseline', checkedSources: [], speedOverrideKnots: null, offlineMode: false, watchlistAlertCount: 0,
};

export interface CaelusSeaProps {
  /** What is on the screen; it goes with every question. */
  context?: AssistantScreenContext;
  /** What CAELUS may do in the app, such as open a route or a ship. */
  dispatchers?: AssistantActionDispatchers;
  /** Opens the full CAELUS Core view (history, agents, briefing). */
  onOpenFull?: () => void;
  /** Where the user is looking: the light and the wave height are that place's. Without it the sea shown is the roughest in the model's world grid. */
  place?: SeaPlace | null;
  /** Arrival port for Kâhin when selected without a full launched route. */
  arrivalPort?: KahinArrivalPort | null;
  /** Arrival instant (ms UTC) when already computed by caller (e.g. AIS ship route on world screen). */
  arrivalEtaMs?: number | null;
  /** Wave height the caller already shows for that place; left out, it is read from the model's grid. */
  waveM?: number | null;
  /** Instant (ms UTC) for which the place is viewed, such as the world time lever; left out, now is used. */
  timeMs?: number | null;
  /** Incremented by external callers (such as the route screen) to open Kâhin on the sea immediately. */
  openKahinNonce?: number;
  /** Optional return callback shown when Kâhin was opened from the route screen. */
  onReturnToRoute?: (() => void) | null;
}

/** Where the horizon stands before there is an answer, as a share of the height from the top. */
const HORIZON = 0.54;

/** The name is the same in every language. */
const NAME = 'CAELUS';

function toAssistantLocale(locale: string): AssistantLocale {
  return locale === 'tr' || locale === 'el' || locale === 'fr' ? locale : 'en';
}

/** What is read out: the answer without the marks that only shape it on a screen. */
const plain = (text: string) => text.replace(/\*\*|__|`|^#+\s*/gm, '').replace(/^\s*[-*•]\s+/gm, '').trim();

/**
 * CAELUS itself: the speaking sea with the brain (CAELUS Core) behind it. It answers a typed or spoken
 * question aloud, sends what is on the screen along with it and shows where the answer came from.
 * When asked "Planımı ne bozar?" (`K3`), Kâhin speaks off the arrival port at arrival-time light and waves,
 * and ends by raising the sea to the wave height that breaks the plan.
 */
export const CaelusSea: React.FC<CaelusSeaProps> = ({
  context = NOTHING_OPEN,
  dispatchers,
  onOpenFull,
  place = null,
  arrivalPort,
  arrivalEtaMs = null,
  waveM: shownWaveM,
  timeMs = null,
  openKahinNonce = 0,
  onReturnToRoute = null,
}) => {
  const { tf, locale, uiLocale, intlLocale } = useI18n();
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<DualBrainExecutionResult | null>(null);
  const [failed, setFailed] = useState(false);
  // Prompt 19: the live Core reply while it is being written.
  const [live, setLive] = useState<{ status: string | null; text: string } | null>(null);
  const historyRef = useRef<DualBrainHistoryTurn[]>([]);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const [aloud, toggleVoice] = useVoiceChoice();
  const [listening, setListening] = useState<Listening | null>(null);
  const [micNote, setMicNote] = useState<string | null>(null);

  const kahinTrigger = tf('caelus-kahin-trigger');
  const vessel = context.vessel;
  const vesselDraftM =
    vessel && vessel.hasVerifiedParticulars && Number.isFinite(vessel.draftMeters) && vessel.draftMeters > 0
      ? vessel.draftMeters
      : null;

  const kahin = useKahinOnSea({
    route: context.route,
    arrivalPort: arrivalPort === undefined ? place : arrivalPort,
    arrivalEtaMs,
    basePlace: place,
    baseTimeMs: timeMs,
    vesselImo: vessel?.imo ?? null,
    vesselSpeedKnots: vessel?.serviceSpeedKnots ?? null,
    speedOverrideKnots: context.speedOverrideKnots,
    uiLocale,
    baseLocale: locale,
    triggerLabel: kahinTrigger,
  });
  const { here } = kahin;

  const handledNonceRef = useRef(0);
  const scrollSeaToTop = useCallback(() => {
    sectionRef.current?.scrollIntoView?.({ behavior: calmMotion() ? 'auto' : 'smooth', block: 'start' });
  }, []);
  useEffect(() => {
    if (openKahinNonce > 0 && openKahinNonce !== handledNonceRef.current) {
      handledNonceRef.current = openKahinNonce;
      kahin.startKahin(kahinTrigger);
      scrollSeaToTop();
    }
  }, [openKahinNonce, kahin, kahinTrigger, scrollSeaToTop]);

  const baseText = failed ? tf('home-ask-failed') : answer ? plain(answer.answerText) : tf('caelus-sea-greeting');
  const activeSpokenText = kahin.open ? (kahin.answer || kahin.problemText ? kahin.speechText : '') : (busy || listening ? '' : baseText);
  const activeSpeechLang = kahin.open
    ? kahin.locale
    : answer && !failed
      ? SPEECH_LANG_CODES[toAssistantLocale(locale)]
      : LOCALE_METADATA[uiLocale].speechLang;
  // The greeting isn't said aloud by itself: nobody has asked anything yet. Kâhin speaks as soon as its answer is ready.
  const holdSpeech = kahin.open ? !kahin.answer && !kahin.problemText : !answer && !failed;
  const speech = useSpeech(activeSpokenText, activeSpeechLang, aloud, holdSpeech);

  const shown = kahin.open
    ? kahin.speechText
    : listening
      ? tf('caelus-sea-listening')
      : busy
        ? live?.text || live?.status || tf('home-ask-busy')
        : baseText;
  const said = !kahin.open && (busy || listening) ? shown.length : speech.said;

  // Each word with its place in the text, so that it lights up when the voice reaches it.
  const words = useMemo(() => [...shown.matchAll(/\s*\S+/g)].map((m) => [m[0], m.index] as const), [shown]);

  const rawBaseWaveM = shownWaveM === undefined ? here.waveM : shownWaveM;
  // The model writes 0 for enclosed waters it does not compute; unknown is never shown as 0.
  const baseWaveM = rawBaseWaveM !== null && Number.isFinite(rawBaseWaveM) && rawBaseWaveM > 0 ? rawBaseWaveM : null;
  const waveM = kahin.open ? kahin.drawnWaveM : baseWaveM;
  const lat = kahin.open ? (kahin.arrival.arrivalPlace?.lat ?? here.place?.lat ?? null) : (here.place?.lat ?? null);
  const lon = kahin.open ? (kahin.arrival.arrivalPlace?.lon ?? here.place?.lon ?? null) : (here.place?.lon ?? null);
  const sceneTimeMs = kahin.open ? (kahin.arrival.etaMs ?? here.atMs) : here.atMs;

  const forecast = useMemo(
    () => ({
      ...UNKNOWN_SEA,
      waveM,
      periodS: kahin.open ? kahin.drawnPeriodS : null,
      waveFromDeg: kahin.open ? kahin.arrivalSea.waveFromDeg : null,
      windMs: kahin.open ? kahin.arrivalSea.windMs : null,
      windFromDeg: kahin.open ? kahin.arrivalSea.windFromDeg : null,
      place: lat === null || lon === null ? null : { lat, lon },
      timeMs: sceneTimeMs,
    }),
    [
      waveM,
      kahin.open,
      kahin.drawnPeriodS,
      kahin.arrivalSea.waveFromDeg,
      kahin.arrivalSea.windMs,
      kahin.arrivalSea.windFromDeg,
      lat,
      lon,
      sceneTimeMs,
    ],
  );
  // The words in the sky take their colour from the same sun the sea is lit by.
  const day = useMemo(() => isDay(seaInputs(forecast).sky.sun), [forecast]);

  // What stands on the water: how high the sea is, and where that is.
  const fmtWave = (v: number) => v.toLocaleString(intlLocale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const waveLine = useMemo(() => {
    // In a right-to-left sentence a position or a port name is set apart, or its parts change places.
    const apart = (s: string) => (uiLocale === 'ar' ? `\u2066${s}\u2069` : s);
    if (kahin.open) {
      const arrivalName =
        kahin.arrival.arrivalPlace?.name ??
        (kahin.arrival.arrivalPlace ? positionLabel(kahin.arrival.arrivalPlace.lat, kahin.arrival.arrivalPlace.lon) : null);
      if (kahin.showingBreakingSea && kahin.breakingWaveM !== null && arrivalName !== null) {
        return tf('caelus-kahin-breaking-wave-at', { place: apart(arrivalName), height: fmtWave(kahin.breakingWaveM) });
      }
      if (kahin.arrivalSea.waveM !== null && arrivalName !== null) {
        return tf('caelus-sea-wave-at', { place: apart(arrivalName), height: fmtWave(kahin.arrivalSea.waveM) });
      }
      return arrivalName === null
        ? tf('caelus-sea-wave-unknown')
        : tf('caelus-sea-wave-unknown-at', { place: apart(arrivalName) });
    }
    const height = baseWaveM !== null ? fmtWave(baseWaveM) : undefined;
    const where = here.name ?? (here.place ? positionLabel(here.place.lat, here.place.lon) : null);
    return height === undefined
      ? where === null
        ? tf('caelus-sea-wave-unknown')
        : tf('caelus-sea-wave-unknown-at', { place: apart(where) })
      : where === null
        ? tf('caelus-sea-wave', { height })
        : tf(here.roughest ? 'caelus-sea-roughest' : 'caelus-sea-wave-at', { height, place: apart(where) });
  }, [
    kahin.open,
    kahin.arrival.arrivalPlace,
    kahin.showingBreakingSea,
    kahin.breakingWaveM,
    kahin.arrivalSea.waveM,
    baseWaveM,
    here.name,
    here.place,
    here.roughest,
    intlLocale,
    uiLocale,
    tf,
  ]);

  const activeSource = kahin.open ? kahin.arrivalSea.source : here.source;
  const activeValidUtc = kahin.open ? kahin.arrivalSea.validUtc : here.validUtc;
  const showSourceLine = Boolean(
    activeSource && (kahin.open ? kahin.arrivalSea.waveM !== null : baseWaveM !== null),
  );

  // Where the words in the sky end, and where the horizon stands: with an answer just above what is on the water.
  const sectionRef = useRef<HTMLElement>(null);
  const skyRef = useRef<HTMLDivElement>(null);
  const waterRef = useRef<HTMLDivElement>(null);
  const gapRef = useRef<HTMLDivElement>(null);
  const waterOpenRef = useRef<HTMLDivElement>(null);
  const [{ horizon, words: skyFoot }, setLayout] = useState({ horizon: HORIZON, words: 0.3 });
  const answeredOrKahin = Boolean(answer || kahin.open);
  useEffect(() => {
    const section = sectionRef.current;
    const sky = skyRef.current;
    const water = waterRef.current;
    const gap = gapRef.current;
    if (!section || !sky || !water || typeof ResizeObserver === 'undefined') return;
    const settle = () => {
      const box = section.getBoundingClientRect();
      if (box.height === 0) return;
      const share = (y: number) => Math.round(((y - box.top) / box.height) * 100) / 100;
      const horizonY = kahin.open && gap ? gap.getBoundingClientRect().bottom - 2 : water.getBoundingClientRect().top - 44;
      setLayout({
        horizon: Math.min(kahin.open ? 0.68 : answeredOrKahin ? 0.62 : HORIZON, Math.max(0.32, share(horizonY))),
        words: share(sky.getBoundingClientRect().bottom),
      });
    };
    settle();
    const sized = new ResizeObserver(settle);
    // The gap too: it is what gives way when something below the water line appears, which moves that line.
    for (const el of [section, sky, water, gap, waterOpenRef.current]) if (el) sized.observe(el);
    return () => sized.disconnect();
  }, [answeredOrKahin, kahin.open]);

  // A long answer scrolls in its own box; while there is more below, the box says so.
  const saysRef = useRef<HTMLParagraphElement>(null);
  const [more, setMore] = useState(false);
  const measure = useCallback(() => {
    const el = saysRef.current;
    if (el) setMore(el.scrollHeight - el.clientHeight - el.scrollTop > 2);
  }, []);
  useEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure, shown]);
  const long = !kahin.open && shown.length > 160;

  // "/" tuşu: başka bir alana yazılmıyorsa soru kutusuna odaklanır.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = document.activeElement as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return;
      e.preventDefault();
      if (kahin.open) {
        (sectionRef.current?.querySelector('[data-testid="caelus-kahin-input"]') as HTMLInputElement | null)?.focus();
      } else {
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [kahin.open]);

  const route = context.route;
  const chips = useMemo(() => {
    if (route) {
      const dest = route.destination.name;
      return [
        kahinTrigger,
        tf('home-ask-chip-straits'),
        tf('home-ask-chip-entry', { port: dest }),
        tf('home-ask-chip-weather', { port: dest }),
      ];
    }
    return [
      tf('home-ask-chip-entry-generic'),
      tf('home-ask-chip-weather-generic'),
      tf('home-ask-chip-agents-generic'),
      kahinTrigger,
    ];
  }, [route, kahinTrigger, tf]);

  const ask = useCallback(
    async (question: string) => {
      const q = question.trim();
      if (!q || busy) return;
      if (isKahinQuestion(q, [kahinTrigger])) {
        setQuery('');
        kahin.startKahin(q);
        scrollSeaToTop();
        return;
      }
      if (kahin.open) kahin.exitKahin();
      setBusy(true);
      setFailed(false);
      try {
        const result = await executeDualBrainCommand({
          query: q,
          language: toAssistantLocale(locale),
          context,
          dispatchers,
          history: historyRef.current,
          stream: {
            onStatus: (status) => setLive((d) => ({ status, text: d?.text ?? '' })),
            onText: (t) => setLive((d) => ({ status: d?.status ?? null, text: t })),
          },
        });
        historyRef.current = [
          ...historyRef.current,
          { role: 'user' as const, text: q },
          { role: 'assistant' as const, text: result.answerText },
        ].slice(-8);
        setAnswer(result);
        setQuery('');
      } catch {
        setAnswer(null);
        setFailed(true);
      } finally {
        setLive(null);
        setBusy(false);
      }
    },
    [busy, context, dispatchers, kahin, kahinTrigger, locale],
  );

  const talk = () => {
    if (listening) {
      listening.stop();
      return;
    }
    setMicNote(null);
    const started = listen(LOCALE_METADATA[uiLocale].speechLang, {
      onText: (heard) => {
        setListening(null);
        void ask(heard);
      },
      onEnd: () => setListening(null),
      onError: (code) => setMicNote(`${tf('caelus-sea-mic-failed')} (${code})`),
    });
    if (started) setListening(started);
    else setMicNote(tf('caelus-sea-mic-none'));
  };
  useEffect(() => () => listening?.stop(), [listening]);

  const echoHeader = kahin.open
    ? kahin.arrival.routeLabel && kahin.echo === kahinTrigger
      ? `${kahin.arrival.routeLabel} · ${kahin.echo}`
      : kahin.echo
    : null;

  return (
    <section
      ref={sectionRef}
      className={`caelus-sea${answeredOrKahin ? ' is-answered' : ''}${kahin.open ? ' is-kahin' : ''}${day ? ' is-day' : ''}`}
      data-testid="home-ask"
      aria-labelledby="home-ask-title"
    >
      <HorizonSea
        forecast={forecast}
        letter={speech.letter}
        thinking={!kahin.open && (busy || listening !== null)}
        horizon={horizon}
        words={skyFoot}
      />
      <div className="caelus-sea-talk">
        <div className="caelus-sea-head">
          <h2 id="home-ask-title" translate="no">{NAME}</h2>
          <div className="caelus-sea-tools">
            {aloud && speech.hasVoice ? (
              <button type="button" className="caelus-sea-plain" data-testid="caelus-sea-listen" onClick={speech.again}>
                {tf('caelus-sea-listen')}
              </button>
            ) : null}
            <button type="button" className="caelus-sea-plain" data-testid="caelus-sea-voice" aria-pressed={aloud} onClick={toggleVoice}>
              {tf(aloud ? 'caelus-sea-voice-off' : 'caelus-sea-voice-on')}
            </button>
            {onOpenFull ? (
              <button type="button" className="caelus-sea-plain" data-testid="home-ask-open-full" onClick={onOpenFull}>
                {tf('home-ask-open-full')}
              </button>
            ) : null}
          </div>
        </div>

        <div ref={skyRef} data-testid="home-ask-answer">
          {echoHeader ? (
            <p className="caelus-kahin-echo" data-testid="caelus-kahin-echo">
              {echoHeader}
            </p>
          ) : null}
          {kahin.open && kahin.problemText ? (
            <p role="alert" className="caelus-sea-says is-kahin" data-testid="caelus-kahin-problem">
              {kahin.problemText}
            </p>
          ) : (
            <p
              ref={saysRef}
              className={kahin.open ? 'caelus-sea-says is-kahin' : long ? 'caelus-sea-says is-long' : 'caelus-sea-says'}
              data-testid={kahin.open ? 'caelus-kahin-speech' : busy ? 'home-ask-live' : undefined}
              data-more={long && more ? 'true' : undefined}
              tabIndex={long ? 0 : undefined}
              onScroll={measure}
            >
              <span className="caelus-sea-hidden" aria-live="polite">{!kahin.open && busy ? '' : shown}</span>
              <span aria-hidden="true">
                {words.map(([word, at]) => (
                  <span key={at} className={at < said ? undefined : 'unsaid'}>
                    {word}
                  </span>
                ))}
              </span>
            </p>
          )}
          {long && more ? <p className="caelus-sea-more">{tf('caelus-sea-more')}</p> : null}
        </div>

        {/* The words stand in the sky; the emblem rests on the horizon; open water below carries its reflection. */}
        <div ref={gapRef} className="caelus-sea-gap">
          {kahin.open ? (
            <div className="caelus-kahin-emblem" data-testid="caelus-kahin-emblem" aria-hidden="true">
              <PortholeEmblem
                size={124}
                mode={day ? 'day' : 'dusk'}
                testId="caelus-kahin-porthole"
              />
              <span className="caelus-kahin-reflection" />
            </div>
          ) : null}
        </div>
        {kahin.open ? <div ref={waterOpenRef} className="caelus-kahin-water-open" aria-hidden="true" /> : null}

        <div ref={waterRef} className="caelus-sea-water">
          {kahin.open ? (
            <KahinWaterControls
              kahin={kahin}
              vesselName={vessel?.name ?? null}
              vesselDraftM={vesselDraftM}
              onReturnToRoute={onReturnToRoute}
            />
          ) : answer && !failed && !busy ? (
            <>
              <div className="caelus-sea-source" data-testid="home-ask-source">
                {answer.sources && answer.sources.length > 0 ? (
                  <>
                    <span>{tf('home-ask-source')}</span>
                    {answer.sources.slice(0, 4).map((src) => (
                      <a key={src.url} href={src.url} target="_blank" rel="noopener noreferrer">
                        {src.label.length > 42 ? `${src.label.slice(0, 41)}…` : src.label}
                      </a>
                    ))}
                  </>
                ) : answer.citations.length > 0 ? (
                  <span>{`${tf('home-ask-source')} ${answer.citations[0]}`}</span>
                ) : (
                  <span>{answer.grounded === false ? tf('home-ask-ungrounded') : tf('home-ask-from-app')}</span>
                )}
                {answer.answerMode ? (
                  <span data-testid="home-ask-mode" data-mode={answer.answerMode}>
                    {answerModeLabel(answer.answerMode, toAssistantLocale(locale))}
                  </span>
                ) : null}
              </div>
              <details className="caelus-sea-why" data-testid="home-ask-why">
                <summary>{tf('home-ask-why')}</summary>
                <p>{tf('home-ask-why-body', { context: answer.contextSnapshotTr })}</p>
              </details>
            </>
          ) : null}

          <p className="caelus-sea-wave" data-testid="caelus-sea-wave">
            {waveLine}
          </p>
          {showSourceLine && activeSource ? (
            <p className="caelus-sea-from" data-testid="caelus-sea-from">
              <bdi dir="ltr">{activeSource}</bdi>
              {activeValidUtc && (kahin.open || shownWaveM === undefined || timeMs !== null) ? (
                <>
                  {' · '}
                  <bdi>
                    {new Date(activeValidUtc).toLocaleString(intlLocale, {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZoneName: 'short',
                    })}
                  </bdi>
                </>
              ) : null}
            </p>
          ) : null}
        </div>

        {!kahin.open ? (
          <>
            <form
              className="caelus-sea-form"
              onSubmit={(e) => {
                e.preventDefault();
                void ask(query);
              }}
            >
              <textarea
                ref={inputRef}
                data-testid="home-ask-input"
                aria-keyshortcuts="/"
                rows={1}
                value={query}
                aria-label={tf('home-ask-input-label')}
                placeholder={tf('caelus-sea-placeholder')}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void ask(query);
                  }
                }}
              />
              <button
                type="button"
                className="caelus-sea-mic"
                data-testid="caelus-sea-mic"
                aria-pressed={listening !== null}
                aria-label={tf('caelus-sea-mic')}
                title={tf('caelus-sea-mic-title')}
                disabled={busy}
                onClick={talk}
              >
                {listening ? <MicOff size={20} aria-hidden="true" /> : <Mic size={20} aria-hidden="true" />}
              </button>
              <button type="submit" data-testid="home-ask-submit" className="caelus-sea-act" disabled={busy || !query.trim()}>
                {busy ? tf('home-ask-busy') : tf('home-ask-submit')}
              </button>
            </form>

            {micNote ? <p className="caelus-sea-note" role="status">{micNote}</p> : null}
            {listening ? <p className="caelus-sea-note">{tf('caelus-sea-mic-title')}</p> : null}
            {aloud && speech.hasVoice === false ? <p className="caelus-sea-note">{tf('caelus-sea-no-voice')}</p> : null}
            {aloud && speech.problem ? <p className="caelus-sea-note">{`${tf('caelus-sea-voice-failed')} (${speech.problem})`}</p> : null}

            <div className="caelus-sea-chips" role="group" aria-label={tf('home-ask-chips-label')}>
              {chips.map((c) => (
                <button key={c} type="button" data-testid="home-ask-chip" disabled={busy} onClick={() => void ask(c)}>
                  {c}
                </button>
              ))}
            </div>
            {route ? <p className="caelus-sea-note">{tf('home-ask-lead-route', { from: route.origin.name, to: route.destination.name })}</p> : null}
          </>
        ) : (
          <>
            {aloud && speech.hasVoice === false ? <p className="caelus-sea-note">{tf('caelus-sea-no-voice')}</p> : null}
            {aloud && speech.problem ? <p className="caelus-sea-note">{`${tf('caelus-sea-voice-failed')} (${speech.problem})`}</p> : null}
          </>
        )}
      </div>
    </section>
  );
};
