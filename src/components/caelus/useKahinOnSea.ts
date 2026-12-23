import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadShipCertificates, SHIP_CERTIFICATES_CHANGED } from '../../data/browserCertificateStore';
import { certificateKind, type ShipCertificate } from '../../domain/portEntry/certificateTracker';
import { sampleAt, WEATHER_ATTRIBUTION, type SeaStateSample, type SeaStateSeries } from '../../domain/seaState/seaState';
import { askKahin, loadKahinProgram, type KahinAnswer, type KahinPlan } from '../../rattle/kahin';
import type { ComputedSeaRoute } from '../../routing/maritimeSeaRouter';
import {
  deriveKahinArrival,
  parseKahinFieldInput,
  planBreakingWaveM,
  scalePeriodForWave,
  type KahinArrivalContext,
  type KahinArrivalPort,
} from '../../sea/kahinSea';
import { useSeaHere, type SeaPlace } from '../../sea/useSeaHere';
import { certificateEndOfDayMs, endingCertificates } from '../../views/PortEntry/KahinCard';
import { FIELDS, isKahinLang, KAHIN_TEXT, whatToSay, type Field, type Lang } from '../../views/PortEntry/kahin/words';

const EMPTY_FORM: Record<Field, string> = {
  opens: '',
  closes: '',
  stay: '',
  draft: '',
  margin: '',
  depth: '',
  waveLimit: '',
};

type KahinProblemKey = 'failed' | 'badInput' | 'tooMany';

type RattleEvaluation =
  | { readonly answer: KahinAnswer }
  | { readonly problem: KahinProblemKey };

interface SeaStateFetchPayload {
  readonly ok?: boolean;
  readonly current?: SeaStateSample | null;
  readonly hourly?: SeaStateSample[];
  readonly attribution?: string;
  readonly evidence?: { readonly attribution?: string; readonly valid_utc?: string };
}

export interface ArrivalSeaReading {
  readonly waveM: number | null;
  readonly periodS: number | null;
  readonly waveFromDeg: number | null;
  readonly windMs: number | null;
  readonly windFromDeg: number | null;
  readonly source: string | null;
  readonly validUtc: string | null;
}

export interface UseKahinOnSeaOptions {
  readonly route: ComputedSeaRoute | null;
  readonly arrivalPort: KahinArrivalPort | null;
  readonly arrivalEtaMs?: number | null;
  readonly callerWaveM?: number | null;
  readonly basePlace: SeaPlace | null;
  readonly baseTimeMs: number | null;
  readonly vesselImo: string | null;
  readonly vesselSpeedKnots: number | null;
  readonly speedOverrideKnots: number | null;
  readonly uiLocale: string;
  readonly baseLocale: string;
  readonly triggerLabel: string;
}

const classifyRattleError = (err: unknown, certCount: number): KahinProblemKey =>
  err instanceof RangeError ? (certCount > 32 ? 'tooMany' : 'badInput') : 'failed';

export function useKahinOnSea(options: UseKahinOnSeaOptions) {
  const {
    route,
    arrivalPort,
    arrivalEtaMs = null,
    callerWaveM,
    basePlace,
    baseTimeMs,
    vesselImo,
    vesselSpeedKnots,
    speedOverrideKnots,
    uiLocale,
    baseLocale,
    triggerLabel,
  } = options;

  const lang: Lang = isKahinLang(uiLocale) ? uiLocale : isKahinLang(baseLocale) ? baseLocale : 'en';
  const { copy, ask, locale } = KAHIN_TEXT[lang];

  const [open, setOpen] = useState(false);
  const [openedAtMs, setOpenedAtMs] = useState(() => Date.now());
  const [explicitEtaMs, setExplicitEtaMs] = useState<number | null>(null);
  const [form, setForm] = useState<Record<Field, string>>(EMPTY_FORM);
  const [skipped, setSkipped] = useState<Field[]>([]);
  const [last, setLast] = useState<{ readonly field: Field; readonly skipped: boolean } | null>(null);
  const [echo, setEcho] = useState<string>('');
  const [draftInput, setDraftInput] = useState('');
  const [etaInput, setEtaInput] = useState('');
  const [certs, setCerts] = useState<ShipCertificate[]>([]);
  const [evaluation, setEvaluation] = useState<RattleEvaluation | null>(null);
  /** Set when `askKahin` / `kahin.ts` refuses a user-submitted value: hides any answer and re-asks that question. */
  const [rejectedInput, setRejectedInput] = useState<KahinProblemKey | null>(null);
  const [showingBreakingSea, setShowingBreakingSea] = useState(false);
  const [pointSea, setPointSea] = useState<ArrivalSeaReading | null>(null);
  const programRef = useRef<Uint8Array | null>(null);

  const arrival: KahinArrivalContext = useMemo(
    () =>
      deriveKahinArrival({
        route,
        arrivalPort,
        computedEtaMs: arrivalEtaMs,
        speedOverrideKnots,
        vesselSpeedKnots,
        explicitEtaMs,
        nowMs: openedAtMs,
      }),
    [route, arrivalPort, arrivalEtaMs, speedOverrideKnots, vesselSpeedKnots, explicitEtaMs, openedAtMs],
  );

  // Single wave-grid subscription shared between normal CAELUS sea and Kâhin's arrival-port sea.
  const here = useSeaHere(open ? arrival.arrivalPlace : basePlace, open ? arrival.etaMs : baseTimeMs);
  const gridWaveM = open && arrival.arrivalPlace ? here.waveM : null;
  const gridSource = open && arrival.arrivalPlace ? here.source : null;
  const gridValidUtc = open && arrival.arrivalPlace ? here.validUtc : null;

  // Certificates entered by the user for the selected IMO ship.
  useEffect(() => {
    if (!open || !vesselImo) {
      setCerts([]);
      return;
    }
    const sync = () => setCerts(endingCertificates(loadShipCertificates(vesselImo)));
    sync();
    window.addEventListener(SHIP_CERTIFICATES_CHANGED, sync);
    return () => window.removeEventListener(SHIP_CERTIFICATES_CHANGED, sync);
  }, [open, vesselImo]);

  // Point marine forecast at the arrival port for the arrival hour (covers enclosed seas & wave period/direction).
  const arrivalLat = arrival.arrivalPlace?.lat ?? null;
  const arrivalLon = arrival.arrivalPlace?.lon ?? null;
  const etaMs = arrival.etaMs;

  useEffect(() => {
    if (!open || arrivalLat === null || arrivalLon === null || etaMs === null) {
      setPointSea(null);
      return;
    }
    const ctrl = new AbortController();
    const la = (Math.round(arrivalLat * 20) / 20).toFixed(2);
    const lo = (Math.round(arrivalLon * 20) / 20).toFixed(2);
    void fetch(`/api/v1/sea-state?lat=${la}&lon=${lo}&hours=192`, {
      headers: { Accept: 'application/json' },
      signal: ctrl.signal,
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as SeaStateFetchPayload;
      })
      .then((payload) => {
        if (ctrl.signal.aborted || !payload?.ok || !Array.isArray(payload.hourly)) {
          if (!ctrl.signal.aborted) setPointSea(null);
          return;
        }
        const series: SeaStateSeries = {
          lat: arrivalLat,
          lon: arrivalLon,
          current: payload.current ?? null,
          hourly: payload.hourly,
        };
        const hit = sampleAt(series, new Date(etaMs).toISOString());
        if (!hit || hit.waveHeightM === null || !Number.isFinite(hit.waveHeightM) || hit.waveHeightM <= 0) {
          setPointSea(null);
          return;
        }
        setPointSea({
          waveM: hit.waveHeightM,
          periodS: hit.wavePeriodS,
          waveFromDeg: hit.waveFromDeg,
          windMs: hit.windKn !== null && Number.isFinite(hit.windKn) ? Number((hit.windKn * 0.514444).toFixed(2)) : null,
          windFromDeg: hit.windFromDeg,
          source: payload.evidence?.attribution || payload.attribution || WEATHER_ATTRIBUTION,
          validUtc: hit.timeUtc,
        });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setPointSea(null);
      });
    return () => ctrl.abort();
  }, [open, arrivalLat, arrivalLon, etaMs]);

  // Arrival wave height: exact value passed to `askKahin` (`plan.waveM`). Never `roughestSea`, never `0`.
  const arrivalSea = useMemo<ArrivalSeaReading>(() => {
    if (!arrival.arrivalPlace) {
      return { waveM: null, periodS: null, waveFromDeg: null, windMs: null, windFromDeg: null, source: null, validUtc: null };
    }
    const cleanCallerWave =
      callerWaveM !== undefined && callerWaveM !== null && Number.isFinite(callerWaveM) && callerWaveM > 0
        ? callerWaveM
        : null;
    const cleanGridWave = gridWaveM !== null && Number.isFinite(gridWaveM) && gridWaveM > 0 ? gridWaveM : null;
    if (cleanGridWave !== null) {
      return {
        waveM: cleanGridWave,
        periodS: pointSea?.periodS ?? null,
        waveFromDeg: pointSea?.waveFromDeg ?? null,
        windMs: pointSea?.windMs ?? null,
        windFromDeg: pointSea?.windFromDeg ?? null,
        source: gridSource,
        validUtc: gridValidUtc,
      };
    }
    if (pointSea && pointSea.waveM !== null) {
      return pointSea;
    }
    if (cleanCallerWave !== null) {
      return {
        waveM: cleanCallerWave,
        periodS: null,
        waveFromDeg: null,
        windMs: null,
        windFromDeg: null,
        source: null,
        validUtc: null,
      };
    }
    return { waveM: null, periodS: null, waveFromDeg: null, windMs: null, windFromDeg: null, source: null, validUtc: null };
  }, [arrival.arrivalPlace, callerWaveM, gridWaveM, gridSource, gridValidUtc, pointSea]);

  const buildPlan = useCallback(
    (fields: Record<Field, string>, etaOverride?: number | null): KahinPlan => ({
      etaMs: etaOverride === undefined ? arrival.etaMs : etaOverride,
      windowOpensMs: parseKahinFieldInput('opens', fields.opens),
      windowClosesMs: parseKahinFieldInput('closes', fields.closes),
      stayHours: parseKahinFieldInput('stay', fields.stay),
      draftM: parseKahinFieldInput('draft', fields.draft),
      marginM: parseKahinFieldInput('margin', fields.margin),
      depthM: parseKahinFieldInput('depth', fields.depth),
      waveM: arrivalSea.waveM,
      waveLimitM: parseKahinFieldInput('waveLimit', fields.waveLimit),
      certificateEndsMs: certs.map(certificateEndOfDayMs),
    }),
    [arrival.etaMs, arrivalSea.waveM, certs],
  );

  const plan = useMemo<KahinPlan>(() => buildPlan(form), [buildPlan, form]);

  useEffect(() => {
    if (!open) return;
    let stale = false;
    loadKahinProgram()
      .then((program): RattleEvaluation => {
        programRef.current = program;
        return { answer: askKahin(program, plan) };
      })
      .catch((err: unknown): RattleEvaluation => ({
        problem: classifyRattleError(err, plan.certificateEndsMs.length),
      }))
      .then((res) => {
        if (!stale) setEvaluation(res);
      });
    return () => {
      stale = true;
    };
  }, [open, plan]);

  const next: Field | null = useMemo(
    () => FIELDS.find((field) => parseKahinFieldInput(field, form[field]) === null && !skipped.includes(field)) ?? null,
    [form, skipped],
  );

  const evalProblemKey = evaluation && 'problem' in evaluation ? evaluation.problem : null;
  const activeProblemKey = rejectedInput ?? evalProblemKey;
  // When an input was rejected or `kahin.elf` failed, no answer is exposed or rendered.
  const answer = activeProblemKey === null && evaluation && 'answer' in evaluation ? evaluation.answer : null;
  // If `askKahin` rejected a submitted field, state the error AND ask that same question again.
  const problemText = activeProblemKey
    ? rejectedInput && next
      ? `${copy[activeProblemKey]} ${ask[next]}`
      : copy[activeProblemKey]
    : null;

  // Yalnız çizim, kural değil: `arrivalSea.waveM` is the exact `plan.waveM` passed to `askKahin`.
  const breakingWaveM = useMemo(() => planBreakingWaveM(arrivalSea.waveM, answer), [arrivalSea.waveM, answer]);

  // Spec: "ending by raising the sea to the wave that breaks the plan."
  useEffect(() => {
    if (!open) return;
    if (next === null && breakingWaveM !== null) {
      setShowingBreakingSea(true);
    } else if (next !== null || breakingWaveM === null) {
      setShowingBreakingSea(false);
    }
  }, [open, next, breakingWaveM]);

  const certTitle = useCallback(
    (cert: ShipCertificate) =>
      certificateKind(cert.kind)?.title[lang === 'tr' ? 'tr' : 'en'] ?? cert.customTitle ?? copy.other,
    [lang, copy.other],
  );
  const firstCert = answer?.firstCertificate != null ? certs[answer.firstCertificate] ?? null : null;
  const undatedCerts = useMemo(() => certs.filter((c) => certificateEndOfDayMs(c) === null), [certs]);

  const etaFormatted = useMemo(() => {
    if (arrival.etaMs === null) return null;
    return `${new Date(arrival.etaMs).toLocaleString(locale, {
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'UTC',
    })} UTC`;
  }, [arrival.etaMs, locale]);

  const speechText = useMemo(() => {
    if (!open) return '';
    if (problemText) return problemText;
    if (!answer) return copy.loading;
    return whatToSay(
      {
        answer,
        arrival: etaFormatted,
        waveKnown: arrivalSea.waveM !== null,
        certificateCount: certs.length,
        certificatesDated: undatedCerts.length === 0,
        certificate: firstCert ? certTitle(firstCert) : null,
        last,
        next,
      },
      lang,
    );
  }, [open, problemText, answer, etaFormatted, arrivalSea.waveM, certs.length, undatedCerts.length, firstCert, certTitle, last, next, lang, copy.loading]);

  const startKahin = useCallback(
    (askedQuestion?: string) => {
      const now = Date.now();
      setOpenedAtMs(now);
      setExplicitEtaMs(null);
      setEtaInput('');
      setForm(EMPTY_FORM);
      setSkipped([]);
      setLast(null);
      setDraftInput('');
      setEvaluation(null);
      setRejectedInput(null);
      setShowingBreakingSea(false);
      setEcho(askedQuestion?.trim() || triggerLabel);
      setOpen(true);
    },
    [triggerLabel],
  );

  const restartKahin = useCallback(() => {
    setOpenedAtMs(Date.now());
    setForm(EMPTY_FORM);
    setSkipped([]);
    setLast(null);
    setDraftInput('');
    setRejectedInput(null);
    setShowingBreakingSea(false);
    setEcho(triggerLabel);
  }, [triggerLabel]);

  const exitKahin = useCallback(() => {
    setOpen(false);
    setRejectedInput(null);
    setShowingBreakingSea(false);
    setDraftInput('');
  }, []);

  /**
   * Passes the user's value directly to `askKahin` (no `.ts` upper/lower cap).
   * If `kahin.ts` or `kahin.elf` refuses the value, catches the error, shows no invented answer,
   * leaves `form[next]` empty so `next` stays on the same question, and asks it again.
   */
  const answerField = useCallback(
    (rawValue: string, echoLabel?: string) => {
      if (!next) return;
      const parsed = parseKahinFieldInput(next, rawValue);
      if (parsed === null) return;
      const trimmed = rawValue.trim();
      const candidateForm = { ...form, [next]: trimmed };
      const candidatePlan = buildPlan(candidateForm);

      const commitWithProgram = (program: Uint8Array) => {
        try {
          const verifiedAnswer = askKahin(program, candidatePlan);
          setRejectedInput(null);
          setForm(candidateForm);
          setLast({ field: next, skipped: false });
          setEcho(echoLabel ?? trimmed);
          setDraftInput('');
          setEvaluation({ answer: verifiedAnswer });
        } catch (err: unknown) {
          setRejectedInput(classifyRattleError(err, candidatePlan.certificateEndsMs.length));
          setEcho(echoLabel ?? trimmed);
          setDraftInput('');
        }
      };

      if (programRef.current) {
        commitWithProgram(programRef.current);
        return;
      }
      void loadKahinProgram()
        .then((program) => {
          programRef.current = program;
          commitWithProgram(program);
        })
        .catch(() => {
          setEvaluation({ problem: 'failed' });
        });
    },
    [next, form, buildPlan],
  );

  const skipField = useCallback(() => {
    if (!next) return;
    setRejectedInput(null);
    setSkipped((prev) => [...prev, next]);
    setLast({ field: next, skipped: true });
    setEcho(copy.skip);
    setDraftInput('');
  }, [next, copy.skip]);

  const applyManualEta = useCallback(
    (rawDateTime: string) => {
      const parsed = parseKahinFieldInput('opens', rawDateTime);
      if (parsed === null) return;
      const candidatePlan = buildPlan(form, parsed);
      const verifyEta = (program: Uint8Array) => {
        try {
          const verifiedAnswer = askKahin(program, candidatePlan);
          setRejectedInput(null);
          setExplicitEtaMs(parsed);
          setEvaluation({ answer: verifiedAnswer });
        } catch (err: unknown) {
          setRejectedInput(classifyRattleError(err, candidatePlan.certificateEndsMs.length));
          setEtaInput('');
        }
      };
      if (programRef.current) {
        verifyEta(programRef.current);
        return;
      }
      void loadKahinProgram()
        .then((program) => {
          programRef.current = program;
          verifyEta(program);
        })
        .catch(() => {
          setEvaluation({ problem: 'failed' });
        });
    },
    [buildPlan, form],
  );

  const toggleBreakingSea = useCallback(() => {
    if (breakingWaveM === null) return;
    setShowingBreakingSea((prev) => !prev);
  }, [breakingWaveM]);

  // Yalnız çizim, kural değil: `drawnWaveM` and `drawnPeriodS` drive `HorizonSea` only and never go back to `askKahin`.
  const drawnWaveM = showingBreakingSea && breakingWaveM !== null ? breakingWaveM : arrivalSea.waveM;
  const drawnPeriodS =
    showingBreakingSea && breakingWaveM !== null
      ? scalePeriodForWave(arrivalSea.periodS, arrivalSea.waveM, breakingWaveM)
      : arrivalSea.periodS;

  return {
    open,
    here,
    lang,
    copy,
    locale,
    arrival,
    arrivalSea,
    drawnWaveM,
    drawnPeriodS,
    plan,
    answer,
    problemText,
    next,
    echo,
    draftInput,
    setDraftInput,
    etaInput,
    setEtaInput,
    etaFormatted,
    certs,
    firstCert,
    firstCertTitle: firstCert ? certTitle(firstCert) : null,
    undatedCerts,
    breakingWaveM,
    showingBreakingSea,
    speechText,
    startKahin,
    restartKahin,
    exitKahin,
    answerField,
    skipField,
    applyManualEta,
    toggleBreakingSea,
  };
}

export type KahinSeaController = ReturnType<typeof useKahinOnSea>;
