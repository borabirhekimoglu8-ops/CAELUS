/**
 * Horizon-styled Wait Killer & Immutable Savings Ledger page (`Phase 7.1–7.6`).
 *
 * Hard gates enforced:
 * - 7.1: NEVER lowers `GATE_MIN_AREAS = 2` or `QUEUE_MIN_SAMPLES_TO_SHOW = 24`. Renders an honest
 *   queue-only view explaining why no slow-steaming advice is shown until the accuracy gate opens.
 * - 7.2: Fuel burn comes ONLY from the ship's own user-entered figures; otherwise displays `"bilinmiyor"`
 *   (`"unknown"`). Never substitutes a class average or cube-law formula.
 * - 7.3: Red virtual-arrival contract warning when slowing requires counterparty consent; pasted
 *   clause text stays 100% browser-local and never enters the ledger or an AI prompt.
 * - 7.4: Runs the real Z3 solver (`checkSafety` via `buildWaitKillerAdvice`); no verdict = no advice.
 * - 7.5: Single-sentence decision + saving + risk + SINGLE gold button (`#e2c68e`) that drafts a
 *   human-copyable message and NEVER auto-sends.
 * - 7.6: Append-only company-scoped savings ledger persisting advice, decision (with consent gate),
 *   and actual observed outcome — including times CAELUS was wrong (`too_late`, `too_early`, negative fuel).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { K7HorizonShell, K7Section } from '../../components/notary/K7HorizonShell';
import { WAIT_KILLER_COPY } from '../../components/waitKiller/waitKillerCopy';
import { companyApi, type ApiShip, type MyCompany } from '../../data/companyApi';
import { roleAtLeast } from '../../domain/company/shipFields';
import { SEA_TWIN_AREAS, areaById, type SeaTwinAreaId } from '../../domain/seaTwin/areas';
import { QUEUE_MIN_SAMPLES_TO_SHOW, type QueueSummary } from '../../domain/seaTwin/queue';
import { queueRows } from '../../domain/seaTwin/queueView';
import type { WindowSample } from '../../domain/seaTwin/windows';
import {
  buildWaitKillerAdvice,
  draftMessage,
  type CheckedOption,
  type WaitKillerInput,
  type WaitKillerResult,
} from '../../domain/waitKiller/advice';
import {
  appendCompanyWaitKillerLedger,
  fetchCompanyWaitKillerLedger,
  type WaitKillerLedgerReply,
} from '../../domain/waitKiller/api';
import { checkContract, findSpeedClauses, type CharterInput, type ClauseConfirmation } from '../../domain/waitKiller/contract';
import { evaluateGate, GATE_MIN_AREAS } from '../../domain/waitKiller/gate';
import type { LedgerRow } from '../../domain/waitKiller/ledger';
import {
  loadWaitKillerShipFigures,
  saveWaitKillerShipFigures,
  toSourcedShipFigures,
} from '../../domain/waitKiller/shipFiguresStore';
import type { ConsumptionPoint, SpeedOption } from '../../domain/waitKiller/speedOptions';
import { useI18n } from '../../i18n';
import { useK7DomainCopy } from '../../i18n/extra/k7/loader';

function readInitialWaitParams(): { area: SeaTwinAreaId; ship: string; imo: string; speed: string } {
  if (typeof window === 'undefined') return { area: 'gibraltar', ship: '', imo: '', speed: '' };
  const hashQ = window.location.hash.includes('?') ? window.location.hash.slice(window.location.hash.indexOf('?')) : '';
  const params = new URLSearchParams(hashQ || window.location.search);
  const rawArea = params.get('area') ?? '';
  return {
    area: areaById(rawArea)?.id ?? 'gibraltar',
    ship: params.get('ship')?.trim() ?? '',
    imo: params.get('imo')?.replace(/\D/g, '').slice(0, 7) ?? '',
    speed: params.get('speed')?.trim() ?? '',
  };
}

function toIsoOrNull(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  const candidate = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}$/.test(t) ? `${t.replace(' ', 'T')}:00.000Z` : t;
  const ms = Date.parse(candidate);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function numOrNull(raw: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const fmtKn = (ckn: number) => (ckn / 100).toFixed(1);
const fmtHours = (sec: number) => `${(sec / 3600).toFixed(1)} h`;

export interface WaitKillerPageProps {
  /** Optional queue injection for deterministic tests (never used to fake live production state). */
  readonly queueOverride?: QueueSummary | null;
  /** Optional fixed reference clock for deterministic tests. */
  readonly nowUtcOverride?: string;
  /** Optional initial ledger state for deterministic tests. */
  readonly initialLedgerOverride?: WaitKillerLedgerReply | null;
}

export function WaitKillerPage({
  queueOverride,
  nowUtcOverride,
  initialLedgerOverride = null,
}: WaitKillerPageProps = {}) {
  const { uiLocale } = useI18n();
  const copy = useK7DomainCopy('waitKiller', WAIT_KILLER_COPY, uiLocale);
  const init = useMemo(readInitialWaitParams, []);

  const [area, setArea] = useState<SeaTwinAreaId>(init.area);
  const [liveQueue, setLiveQueue] = useState<QueueSummary | null>(queueOverride ?? null);
  const [liveWindowsByArea, setLiveWindowsByArea] = useState<Record<string, WindowSample[]>>({});

  // Company & fleet context
  const [userDisplayName, setUserDisplayName] = useState('');
  const [companies, setCompanies] = useState<MyCompany[]>([]);
  const [companyId, setCompanyId] = useState('');
  const [companyShips, setCompanyShips] = useState<ApiShip[]>([]);
  const [ledgerReply, setLedgerReply] = useState<WaitKillerLedgerReply | null>(initialLedgerOverride);
  const [ledgerError, setLedgerError] = useState<string | null>(null);

  // Ship identity & voyage inputs (zero invented defaults!)
  const [shipName, setShipName] = useState(init.ship);
  const [shipImo, setShipImo] = useState(init.imo);
  const [distanceNmRaw, setDistanceNmRaw] = useState('');
  const [currentSpeedRaw, setCurrentSpeedRaw] = useState(init.speed);
  const [startKind, setStartKind] = useState<'terminal' | 'queue'>('queue');
  const [terminalStartRaw, setTerminalStartRaw] = useState('');
  const [arrivalMarginRaw, setArrivalMarginRaw] = useState('');
  const [cancellingKind, setCancellingKind] = useState<'none' | 'date' | 'unknown'>('unknown');
  const [cancellingDateRaw, setCancellingDateRaw] = useState('');
  const [manualWaveRaw, setManualWaveRaw] = useState('');
  const [manualWindRaw, setManualWindRaw] = useState('');

  // Ship's own figures (never class averages)
  const shipStorageKey = (shipImo.trim() || shipName.trim()).toUpperCase();
  const [minSafeSpeedRaw, setMinSafeSpeedRaw] = useState('');
  const [maxSpeedRaw, setMaxSpeedRaw] = useState('');
  const [maxWaveRaw, setMaxWaveRaw] = useState('');
  const [maxWindRaw, setMaxWindRaw] = useState('');
  const [pt1SpeedRaw, setPt1SpeedRaw] = useState('');
  const [pt1BurnRaw, setPt1BurnRaw] = useState('');
  const [pt2SpeedRaw, setPt2SpeedRaw] = useState('');
  const [pt2BurnRaw, setPt2BurnRaw] = useState('');
  const [anchorBurnRaw, setAnchorBurnRaw] = useState('');
  const [fuelPriceRaw, setFuelPriceRaw] = useState('');
  const [currencyRaw, setCurrencyRaw] = useState('USD');
  const [fuelOnBoardRaw, setFuelOnBoardRaw] = useState('');
  const [fuelReserveRaw, setFuelReserveRaw] = useState('');
  const [figuresSourceRaw, setFiguresSourceRaw] = useState('');
  const [figuresSavedAtUtc, setFiguresSavedAtUtc] = useState<string | null>(null);

  // Contract check (7.3)
  const [charterKind, setCharterKind] = useState<CharterInput['kind']>('unknown');
  const [clausePasteText, setClausePasteText] = useState('');
  const [clausePresent, setClausePresent] = useState(false);
  const [clauseNumber, setClauseNumber] = useState('');
  const [clauseNeedsRequest, setClauseNeedsRequest] = useState<'unset' | 'yes' | 'no'>('unset');
  const [confirmedBy, setConfirmedBy] = useState('');
  const [contractConfirmation, setContractConfirmation] = useState<ClauseConfirmation | null>(null);

  // Evaluation & draft state (7.4, 7.5)
  const [evalBusy, setEvalBusy] = useState(false);
  const [result, setResult] = useState<WaitKillerResult | null>(null);
  const [draftOpen, setDraftOpen] = useState(false);
  const [copiedDraft, setCopiedDraft] = useState(false);

  // Ledger action forms (7.6)
  const [consentForms, setConsentForms] = useState<Record<string, { party: string; givenBy: string; evidence: string }>>({});
  const [outcomeForms, setOutcomeForms] = useState<
    Record<string, { arrival: string; start: string; fuelKg: string; source: string; reason: string }>
  >({});

  useEffect(() => {
    if (queueOverride !== undefined) {
      setLiveQueue(queueOverride);
      return;
    }
    let alive = true;
    fetch('/api/v1/sea-twin/queue', { headers: { Accept: 'application/json' } })
      .then(async (r) => (r.ok ? ((await r.json()) as QueueSummary) : null))
      .then((q) => {
        if (alive && q && Array.isArray(q.areas)) setLiveQueue(q);
      })
      .catch(() => undefined);

    fetch('/api/v1/sea-twin/windows', { headers: { Accept: 'application/json' } })
      .then(async (r) => (r.ok ? ((await r.json()) as { areas?: Array<{ area: string; forecast?: WindowSample[] }> }) : null))
      .then((w) => {
        if (!alive || !w?.areas) return;
        const map: Record<string, WindowSample[]> = {};
        for (const a of w.areas) {
          if (Array.isArray(a.forecast)) map[a.area] = a.forecast;
        }
        setLiveWindowsByArea(map);
      })
      .catch(() => undefined);

    return () => {
      alive = false;
    };
  }, [queueOverride]);

  useEffect(() => {
    let alive = true;
    void companyApi
      .me()
      .then((me) => {
        if (!alive) return;
        if (me.user) {
          setUserDisplayName(me.user.display_name);
          setConfirmedBy((prev) => prev || me.user!.display_name);
        }
        setCompanies(me.companies);
        if (me.companies[0]) setCompanyId(me.companies[0].id);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const reloadLedger = useCallback(async (cid: string) => {
    if (!cid) return;
    try {
      const rep = await fetchCompanyWaitKillerLedger(cid);
      setLedgerReply(rep);
      setLedgerError(null);
    } catch (err) {
      setLedgerError(err instanceof Error ? err.message : 'LEDGER_LOAD_FAILED');
    }
  }, []);

  useEffect(() => {
    if (!companyId) return;
    if (!initialLedgerOverride) void reloadLedger(companyId);
    void companyApi
      .ships(companyId)
      .then((r) => setCompanyShips(r.ships))
      .catch(() => setCompanyShips([]));
  }, [companyId, initialLedgerOverride, reloadLedger]);

  // Load saved own-ship figures when ship key changes
  useEffect(() => {
    if (!shipStorageKey) return;
    const saved = loadWaitKillerShipFigures(shipStorageKey);
    if (!saved) return;
    setMinSafeSpeedRaw(saved.minSafeSpeedKn !== null ? String(saved.minSafeSpeedKn) : '');
    setMaxSpeedRaw(saved.maxSpeedKn !== null ? String(saved.maxSpeedKn) : '');
    setMaxWaveRaw(saved.maxWaveHeightM !== null ? String(saved.maxWaveHeightM) : '');
    setMaxWindRaw(saved.maxWindKn !== null ? String(saved.maxWindKn) : '');
    setPt1SpeedRaw(saved.curve[0] ? String(saved.curve[0].speedKn) : '');
    setPt1BurnRaw(saved.curve[0] ? String(saved.curve[0].tonnesPerDay) : '');
    setPt2SpeedRaw(saved.curve[1] ? String(saved.curve[1].speedKn) : '');
    setPt2BurnRaw(saved.curve[1] ? String(saved.curve[1].tonnesPerDay) : '');
    setAnchorBurnRaw(saved.anchorTonnesPerDay !== null ? String(saved.anchorTonnesPerDay) : '');
    setFuelPriceRaw(saved.pricePerTonne !== null ? String(saved.pricePerTonne) : '');
    setCurrencyRaw(saved.currency);
    setFuelOnBoardRaw(saved.fuelOnBoardTonnes !== null ? String(saved.fuelOnBoardTonnes) : '');
    setFuelReserveRaw(saved.fuelReserveTonnes !== null ? String(saved.fuelReserveTonnes) : '');
    setFiguresSourceRaw(saved.sourceLabel);
    setFiguresSavedAtUtc(saved.savedAtUtc);
  }, [shipStorageKey]);

  const nowIso = nowUtcOverride ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const queue = queueOverride !== undefined ? queueOverride : liveQueue;
  const gate = useMemo(() => evaluateGate(queue, area, nowMs), [queue, area, nowMs]);
  const allQueueRows = useMemo(() => (queue ? queueRows(queue) : []), [queue]);

  const activeCompany = companies.find((c) => c.id === companyId) ?? null;
  const canWriteLedger = Boolean(activeCompany && roleAtLeast(activeCompany.role, 'fleet_manager'));

  const spottedClauses = useMemo(
    () => (clausePasteText.trim() ? findSpeedClauses(clausePasteText) : []),
    [clausePasteText],
  );

  const charterInput: CharterInput = useMemo(
    () => ({
      kind: charterKind,
      text: clausePasteText.trim() ? clausePasteText : null,
      confirmation: contractConfirmation,
    }),
    [charterKind, clausePasteText, contractConfirmation],
  );
  const liveContractCheck = useMemo(() => checkContract(charterInput), [charterInput]);

  const buildCurrentShipFigures = (atUtc: string) => {
    const curve: ConsumptionPoint[] = [];
    const s1 = numOrNull(pt1SpeedRaw);
    const b1 = numOrNull(pt1BurnRaw);
    const s2 = numOrNull(pt2SpeedRaw);
    const b2 = numOrNull(pt2BurnRaw);
    if (s1 && s1 > 0 && b1 && b1 > 0) curve.push({ speedKn: s1, tonnesPerDay: b1 });
    if (s2 && s2 > 0 && b2 && b2 > 0 && s2 !== s1) curve.push({ speedKn: s2, tonnesPerDay: b2 });
    return {
      minSafeSpeedKn: numOrNull(minSafeSpeedRaw),
      maxSpeedKn: numOrNull(maxSpeedRaw),
      maxWaveHeightM: numOrNull(maxWaveRaw),
      maxWindKn: numOrNull(maxWindRaw),
      curve,
      anchorTonnesPerDay: numOrNull(anchorBurnRaw),
      pricePerTonne: numOrNull(fuelPriceRaw),
      currency: /^[A-Z]{3}$/.test(currencyRaw.trim().toUpperCase()) ? currencyRaw.trim().toUpperCase() : 'USD',
      fuelOnBoardTonnes: numOrNull(fuelOnBoardRaw),
      fuelReserveTonnes: numOrNull(fuelReserveRaw),
      sourceLabel: figuresSourceRaw.trim() || 'owner_entered_ship_figures',
      savedAtUtc: figuresSavedAtUtc ?? atUtc,
    };
  };

  const handleSaveShipFigures = () => {
    const stamp = nowUtcOverride ?? new Date().toISOString();
    const figs = buildCurrentShipFigures(stamp);
    setFiguresSavedAtUtc(stamp);
    if (shipStorageKey) {
      saveWaitKillerShipFigures(shipStorageKey, { ...figs, savedAtUtc: stamp });
    }
  };

  const handleConfirmContract = () => {
    const stamp = nowUtcOverride ?? new Date().toISOString();
    setContractConfirmation({
      present: clausePresent,
      clauseNumber: clauseNumber.trim() || null,
      needsRequestFromOtherSide:
        clauseNeedsRequest === 'unset' ? null : clauseNeedsRequest === 'yes',
      confirmedBy: confirmedBy.trim(),
      confirmedAtUtc: stamp,
    });
  };

  const handleEvaluate = async () => {
    setEvalBusy(true);
    setDraftOpen(false);
    setCopiedDraft(false);
    try {
      const stamp = nowUtcOverride ?? new Date().toISOString();
      const stampMs = Date.parse(stamp);
      const figs = toSourcedShipFigures(buildCurrentShipFigures(stamp));
      const dist = numOrNull(distanceNmRaw);
      const spd = numOrNull(currentSpeedRaw);
      const margin = numOrNull(arrivalMarginRaw);
      const termIso = toIsoOrNull(terminalStartRaw);
      const cancelIso = toIsoOrNull(cancellingDateRaw);

      const liveSamples = liveWindowsByArea[area];
      const manualWave = numOrNull(manualWaveRaw);
      const manualWind = numOrNull(manualWindRaw);
      let sea: WaitKillerInput['sea'] = null;
      if (liveSamples && liveSamples.length > 0) {
        sea = { route: liveSamples, arrival: liveSamples, source: 'sea_twin_windows' };
      } else if (manualWave !== null && manualWave >= 0 && manualWind !== null && manualWind >= 0) {
        const samples: WindowSample[] = Array.from({ length: 36 }, (_, i) => ({
          timeUtc: new Date(stampMs + (i - 1) * 3_600_000).toISOString(),
          waveHeightM: manualWave,
          windKn: manualWind,
        }));
        sea = { route: samples, arrival: samples, source: 'bridge_observed_forecast' };
      }

      const wkInput: WaitKillerInput = {
        nowUtc: stamp,
        area,
        queue,
        ship: {
          imo: /^\d{7}$/.test(shipImo.trim()) ? shipImo.trim() : null,
          name: shipName.trim() || null,
          ...figs,
        },
        distanceNm: dist !== null && dist > 0 ? { value: dist, source: 'voyage_position', atUtc: stamp } : null,
        speedKn: spd !== null && spd > 0 ? { value: spd, source: 'voyage_position', atUtc: stamp } : null,
        start:
          startKind === 'terminal'
            ? { kind: 'terminal', at: { value: termIso ?? '', source: 'terminal', atUtc: stamp } }
            : { kind: 'queue' },
        arrivalMarginMin: margin,
        cancelling:
          cancellingKind === 'none'
            ? { kind: 'none' }
            : cancellingKind === 'date'
              ? { kind: 'date', atUtc: cancelIso ?? '' }
              : { kind: 'unknown' },
        sea,
        charter: charterInput,
      };

      const evaluated = await buildWaitKillerAdvice(wkInput);
      setResult(evaluated);
    } finally {
      setEvalBusy(false);
    }
  };

  const advice = result?.status === 'advice' ? result.advice : null;
  const adviceSha = result?.status === 'advice' ? result.adviceSha256 : null;
  const drafted = useMemo(() => (advice ? draftMessage(advice) : null), [advice]);

  const skyTitle = !gate.open
    ? copy.gateClosedTitle
    : advice
      ? copy.decisionSentence(
          fmtKn(advice.keep.speedCkn),
          fmtKn(advice.recommended.speedCkn),
          `${advice.recommended.arrivalUtc.slice(0, 16).replace('T', ' ')} UTC`,
          `${advice.start.expectedUtc.slice(0, 16).replace('T', ' ')} UTC`,
        )
      : copy.gateOpenNoAdviceTitle;

  const skyLead = !gate.open ? (
    <span data-testid="wait-killer-gate-closed-reason">
      {gate.reason ? copy.gateReasons[gate.reason] : copy.gateClosedTitle}
    </span>
  ) : advice ? (
    <div data-testid="wait-killer-saving-risk">
      <p style={{ margin: '0 0 4px' }}>
        {copy.savingLine(
          advice.recommended.saving.totalFuelKg === null
            ? copy.unknown
            : `${(advice.recommended.saving.totalFuelKg / 1000).toFixed(2)} t`,
          advice.recommended.saving.cents === null || !advice.recommended.saving.currency
            ? copy.unknown
            : `${advice.recommended.saving.currency} ${(advice.recommended.saving.cents / 100).toFixed(0)}`,
          fmtHours(advice.recommended.saving.waitingSec),
        )}
      </p>
      <p style={{ margin: 0, fontSize: 15, color: 'var(--k7-quiet)' }}>
        {copy.riskLine(
          advice.limits.map((l) => copy.limitLabels[l]).join(' · '),
          advice.start.errorP90Sec !== null ? fmtHours(advice.start.errorP90Sec) : null,
        )}
      </p>
    </div>
  ) : (
    <span>
      {result?.status === 'no_advice'
        ? copy.noAdviceReasons[result.reason]
        : copy.queueNote(GATE_MIN_AREAS, QUEUE_MIN_SAMPLES_TO_SHOW)}
    </span>
  );

  const renderOptionRow = (opt: SpeedOption | CheckedOption, isKeep: boolean) => {
    const checked = 'safety' in opt ? opt : null;
    const isRecommended = Boolean(advice && checked && advice.recommended.id === opt.id);
    return (
      <tr key={opt.id} data-testid={`wait-killer-option-${opt.id}`}>
        <td>
          <strong>{opt.id}</strong>
          {isRecommended ? ' ★' : ''}
        </td>
        <td>{copy.speedKnCell(fmtKn(opt.speedCkn))}</td>
        <td>{opt.arrivalUtc.slice(0, 16).replace('T', ' ')}</td>
        <td>{fmtHours(opt.waitSec)}</td>
        <td data-testid={`wait-killer-burn-${opt.id}`}>
          {opt.burnKg === null ? copy.unknown : `${(opt.burnKg / 1000).toFixed(2)} t`}
        </td>
        <td>
          {isKeep
            ? '—'
            : checked
              ? `${checked.safety.verdict}${checked.safety.broken.length ? ` (${checked.safety.broken.join(', ')})` : ''}${checked.safety.notChecked.length ? ` [unchecked: ${checked.safety.notChecked.join(', ')}]` : ''}`
              : copy.unknown}
        </td>
      </tr>
    );
  };

  const selectedAreaMeta = areaById(area);
  const seaPlace = selectedAreaMeta
    ? {
        lat: (selectedAreaMeta.predictBox[0] + selectedAreaMeta.predictBox[2]) / 2,
        lon: (selectedAreaMeta.predictBox[1] + selectedAreaMeta.predictBox[3]) / 2,
        name: selectedAreaMeta.name,
      }
    : null;

  return (
    <K7HorizonShell
      testId="wait-killer-page"
      activeRoute="wait-killer"
      eyebrow={copy.eyebrow}
      title={skyTitle}
      lead={skyLead}
      place={seaPlace}
    >
      {/* 7.5: Single-sentence decision + red contract warning + SINGLE gold button when advice exists */}
      {advice && adviceSha && (
        <div
          className="k7-legal-banner"
          data-testid="wait-killer-advice-card"
          style={{ marginBottom: 22 }}
        >
          <p style={{ fontSize: 18, fontWeight: 500 }} data-testid="wait-killer-decision-sentence">
            {copy.decisionSentence(
              fmtKn(advice.keep.speedCkn),
              fmtKn(advice.recommended.speedCkn),
              `${advice.recommended.arrivalUtc.slice(0, 16).replace('T', ' ')} UTC`,
              `${advice.start.expectedUtc.slice(0, 16).replace('T', ' ')} UTC`,
            )}
          </p>

          {advice.needsConsent && advice.contract.verdict === 'needs_consent' && (
            <div className="k7-red-warning" role="alert" data-testid="wait-killer-red-contract-warning">
              <strong>{copy.redWarningTitle}</strong>
              <p>{copy.redWarningBody(advice.contract.reason)}</p>
              <p>{copy.notLegalAdvice}</p>
            </div>
          )}

          <div className="k7-actions">
            {/* THE SCREEN'S SINGLE GOLD BUTTON (#e2c68e): drafts human-copyable text, NEVER auto-sends */}
            <button
              type="button"
              className="k7-gold-decision"
              data-testid="wait-killer-draft-btn"
              onClick={() => setDraftOpen((v) => !v)}
            >
              {copy.draftGoldBtn}
            </button>

            {companyId && canWriteLedger && (
              <button
                type="button"
                className="k7-btn"
                data-testid="wait-killer-ledger-append-advice"
                onClick={async () => {
                  try {
                    await appendCompanyWaitKillerLedger(companyId, { kind: 'advice', body: advice });
                    await reloadLedger(companyId);
                  } catch (err) {
                    setLedgerError(err instanceof Error ? err.message : 'APPEND_FAILED');
                  }
                }}
              >
                {copy.ledger.recordAdviceBtn}
              </button>
            )}
          </div>

          {draftOpen && drafted && (
            <div data-testid="wait-killer-draft-box" style={{ marginTop: 16 }}>
              <p style={{ margin: '0 0 6px', fontSize: 15, color: 'var(--k7-quiet)' }}>
                {copy.draftNeverAutoSends}
              </p>
              <div className="k7-paper" data-testid="wait-killer-draft-paper">
                <strong>{drafted.subject}</strong>
                {'\n'}
                {drafted.body}
              </div>
              <div className="k7-actions">
                <button
                  type="button"
                  className="k7-btn"
                  data-testid="wait-killer-copy-draft"
                  onClick={() => {
                    void navigator.clipboard?.writeText(`${drafted.subject}\n\n${drafted.body}`);
                    setCopiedDraft(true);
                  }}
                >
                  {copiedDraft ? copy.copiedLabel : copy.copyDraftBtn}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 7.1: Measured Queue & Forecast Accuracy Gate (NEVER lowered below >= 2 areas & >= 24 samples) */}
      <K7Section
        title={copy.queueHeading}
        note={copy.queueNote(GATE_MIN_AREAS, QUEUE_MIN_SAMPLES_TO_SHOW)}
        testId={gate.open ? 'wait-killer-queue-section' : 'wait-killer-queue-only'}
      >
        <div className="k7-grid" style={{ marginBottom: 16 }}>
          <label className="k7-field">
            <span>{copy.areaSelectLabel}</span>
            <select
              value={area}
              onChange={(e) => {
                setArea(e.target.value as SeaTwinAreaId);
                setResult(null);
              }}
              data-testid="wait-killer-area-select"
            >
              {SEA_TWIN_AREAS.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {!gate.open && (
          <div className="k7-legal-banner" data-testid="wait-killer-honest-refusal">
            <p style={{ fontWeight: 500 }}>
              {gate.reason ? copy.gateReasons[gate.reason] : copy.gateClosedTitle}
            </p>
            <p>
              {gate.areasPassing
                .map((p) => copy.areasPassingLine(p.horizonH, p.areas.length, GATE_MIN_AREAS))
                .join(' · ') || copy.notMeasured}
            </p>
          </div>
        )}

        {gate.comparisons.length > 0 && (
          <div className="k7-table-wrap" style={{ marginBottom: 18 }}>
            <table className="k7-table" data-testid="wait-killer-gate-comparisons">
              <thead>
                <tr>
                  {copy.horizonCols.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {gate.comparisons.map((c) => (
                  <tr key={c.horizonH}>
                    <td>{copy.horizonCell(c.horizonH)}</td>
                    <td>
                      {c.forecastN} / {QUEUE_MIN_SAMPLES_TO_SHOW}
                    </td>
                    <td>
                      {c.forecastP50Ships !== null && c.forecastP90Ships !== null
                        ? `${c.forecastP50Ships} / ${c.forecastP90Ships}`
                        : copy.notMeasured}
                    </td>
                    <td>
                      {c.noChangeP50Ships !== null && c.noChangeP90Ships !== null
                        ? `${c.noChangeP50Ships} / ${c.noChangeP90Ships}`
                        : copy.notMeasured}
                    </td>
                    <td>{copy.beatsLabel(c.beatsNoChange)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {allQueueRows.length > 0 && (
          <div className="k7-table-wrap">
            <table className="k7-table" data-testid="wait-killer-queue-table">
              <thead>
                <tr>
                  {copy.queueCols.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {allQueueRows.map((r) => (
                  <tr key={r.area}>
                    <td>{r.areaName}</td>
                    <td>{r.count === null ? copy.unknown : r.count}</td>
                    <td>{r.atUtc ? r.atUtc.slice(0, 16).replace('T', ' ') : copy.unknown}</td>
                    <td>{r.waitP50H === null ? copy.notMeasured : `${r.waitP50H}h`}</td>
                    <td>
                      {r.waitForecastH === null
                        ? copy.notMeasured
                        : `${r.waitForecastH} h (±${r.waitForecastErrorP90H ?? '?'} h p90)`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </K7Section>

      {/* 7.2: Ship's Own Speed, Limits & Fuel Consumption Figures */}
      <K7Section title={copy.figuresHeading} note={copy.figuresNote} testId="wait-killer-ship-figures">
        {companyShips.length > 0 && (
          <div className="k7-chips">
            {companyShips.map((s) => (
              <button
                key={s.id}
                type="button"
                className="k7-chip"
                aria-pressed={shipImo === s.imo}
                onClick={() => {
                  setShipName(s.name);
                  setShipImo(s.imo);
                }}
              >
                {copy.shipChipLabel(s.name, s.imo)}
              </button>
            ))}
          </div>
        )}
        <div className="k7-grid">
          <label className="k7-field">
            <span>{copy.shipNameLabel}</span>
            <input value={shipName} onChange={(e) => setShipName(e.target.value)} data-testid="wk-input-ship-name" />
          </label>
          <label className="k7-field">
            <span>{copy.shipImoLabel}</span>
            <input
              inputMode="numeric"
              maxLength={7}
              value={shipImo}
              onChange={(e) => setShipImo(e.target.value.replace(/\D/g, ''))}
              data-testid="wk-input-ship-imo"
            />
          </label>
          <label className="k7-field">
            <span>{copy.minSafeSpeedLabel}</span>
            <input inputMode="decimal" value={minSafeSpeedRaw} onChange={(e) => setMinSafeSpeedRaw(e.target.value)} data-testid="wk-input-min-speed" />
          </label>
          <label className="k7-field">
            <span>{copy.maxSpeedLabel}</span>
            <input inputMode="decimal" value={maxSpeedRaw} onChange={(e) => setMaxSpeedRaw(e.target.value)} data-testid="wk-input-max-speed" />
          </label>
          <label className="k7-field">
            <span>{copy.maxWaveLabel}</span>
            <input inputMode="decimal" value={maxWaveRaw} onChange={(e) => setMaxWaveRaw(e.target.value)} data-testid="wk-input-max-wave" />
          </label>
          <label className="k7-field">
            <span>{copy.maxWindLabel}</span>
            <input inputMode="decimal" value={maxWindRaw} onChange={(e) => setMaxWindRaw(e.target.value)} data-testid="wk-input-max-wind" />
          </label>
          <label className="k7-field">
            <span>{copy.point1SpeedLabel}</span>
            <input inputMode="decimal" value={pt1SpeedRaw} onChange={(e) => setPt1SpeedRaw(e.target.value)} data-testid="wk-input-pt1-speed" />
          </label>
          <label className="k7-field">
            <span>{copy.point1BurnLabel}</span>
            <input inputMode="decimal" value={pt1BurnRaw} onChange={(e) => setPt1BurnRaw(e.target.value)} data-testid="wk-input-pt1-burn" />
          </label>
          <label className="k7-field">
            <span>{copy.point2SpeedLabel}</span>
            <input inputMode="decimal" value={pt2SpeedRaw} onChange={(e) => setPt2SpeedRaw(e.target.value)} data-testid="wk-input-pt2-speed" />
          </label>
          <label className="k7-field">
            <span>{copy.point2BurnLabel}</span>
            <input inputMode="decimal" value={pt2BurnRaw} onChange={(e) => setPt2BurnRaw(e.target.value)} data-testid="wk-input-pt2-burn" />
          </label>
          <label className="k7-field">
            <span>{copy.anchorBurnLabel}</span>
            <input inputMode="decimal" value={anchorBurnRaw} onChange={(e) => setAnchorBurnRaw(e.target.value)} />
          </label>
          <label className="k7-field">
            <span>{copy.fuelPriceLabel}</span>
            <input inputMode="decimal" value={fuelPriceRaw} onChange={(e) => setFuelPriceRaw(e.target.value)} />
          </label>
          <label className="k7-field">
            <span>{copy.currencyLabel}</span>
            <input maxLength={3} value={currencyRaw} onChange={(e) => setCurrencyRaw(e.target.value.toUpperCase())} />
          </label>
          <label className="k7-field">
            <span>{copy.fuelOnBoardLabel}</span>
            <input inputMode="decimal" value={fuelOnBoardRaw} onChange={(e) => setFuelOnBoardRaw(e.target.value)} />
          </label>
          <label className="k7-field">
            <span>{copy.fuelReserveLabel}</span>
            <input inputMode="decimal" value={fuelReserveRaw} onChange={(e) => setFuelReserveRaw(e.target.value)} />
          </label>
          <label className="k7-field">
            <span>{copy.figuresSourceLabel}</span>
            <input value={figuresSourceRaw} onChange={(e) => setFiguresSourceRaw(e.target.value)} />
          </label>
        </div>
        <p style={{ margin: '12px 0 0', fontSize: 15, color: 'var(--k7-quiet)' }} data-testid="wk-fuel-honesty-status">
          {numOrNull(pt1SpeedRaw) && numOrNull(pt1BurnRaw) && numOrNull(pt2SpeedRaw) && numOrNull(pt2BurnRaw)
            ? `${pt1SpeedRaw} kn -> ${pt1BurnRaw} t/d · ${pt2SpeedRaw} kn -> ${pt2BurnRaw} t/d`
            : `${copy.point1BurnLabel}: ${copy.unknown}`}
        </p>
        <div className="k7-actions">
          <button type="button" className="k7-btn" onClick={handleSaveShipFigures} data-testid="wk-save-figures">
            {copy.saveFiguresBtn}
          </button>
        </div>
      </K7Section>

      {/* 7.3: Charter & Virtual-Arrival Check */}
      <K7Section
        title={copy.contractHeading}
        note={`${copy.contractNote} ${copy.notLegalAdvice}`}
        testId="wait-killer-contract"
      >
        <div className="k7-grid">
          <label className="k7-field">
            <span>{copy.charterKindLabel}</span>
            <select
              value={charterKind}
              onChange={(e) => setCharterKind(e.target.value as CharterInput['kind'])}
              data-testid="wk-select-charter-kind"
            >
              <option value="unknown">{copy.charterUnknownOpt}</option>
              <option value="voyage">{copy.charterVoyageOpt}</option>
              <option value="time">{copy.charterTimeOpt}</option>
              <option value="own_account">{copy.charterOwnOpt}</option>
            </select>
          </label>

          {(charterKind === 'voyage' || charterKind === 'time') && (
            <>
              <label className="k7-field">
                <span>{copy.clauseNumberLabel}</span>
                <input value={clauseNumber} onChange={(e) => setClauseNumber(e.target.value)} data-testid="wk-input-clause-num" />
              </label>
              <label className="k7-field">
                <span>{copy.clauseNeedsRequestLabel}</span>
                <select
                  value={clauseNeedsRequest}
                  onChange={(e) => setClauseNeedsRequest(e.target.value as 'unset' | 'yes' | 'no')}
                  data-testid="wk-select-needs-request"
                >
                  <option value="unset">{copy.unsetLabel}</option>
                  <option value="no">{copy.noLabel}</option>
                  <option value="yes">{copy.yesLabel}</option>
                </select>
              </label>
              <label className="k7-field">
                <span>{copy.confirmedByLabel}</span>
                <input value={confirmedBy} onChange={(e) => setConfirmedBy(e.target.value)} data-testid="wk-input-confirmed-by" />
              </label>
              <label className="k7-field" style={{ gridColumn: '1 / -1' }}>
                <span>{copy.clausePasteLabel}</span>
                <textarea
                  value={clausePasteText}
                  onChange={(e) => setClausePasteText(e.target.value)}
                  data-testid="wk-textarea-clause"
                />
              </label>
            </>
          )}
        </div>

        {(charterKind === 'voyage' || charterKind === 'time') && (
          <>
            <label className="k7-check-row" style={{ marginTop: 8 }}>
              <input
                type="checkbox"
                checked={clausePresent}
                onChange={(e) => setClausePresent(e.target.checked)}
                data-testid="wk-check-clause-present"
              />
              <span>{copy.clausePresentCheck}</span>
            </label>
            {spottedClauses.length > 0 && (
              <div style={{ margin: '8px 0' }} data-testid="wk-spotted-clauses">
                <strong style={{ display: 'block', fontSize: 15 }}>{copy.clauseDetectedHeading}</strong>
                <ul style={{ margin: '4px 0 0', paddingInlineStart: 20, fontSize: 14 }}>
                  {spottedClauses.map((f, idx) => (
                    <li key={`${f.kind}-${f.clauseNumber}-${idx}`}>
                      {copy.clauseSpottedLine(f.clauseNumber, f.kind, f.excluded, f.excerpt)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="k7-actions">
              <button type="button" className="k7-btn" onClick={handleConfirmContract} data-testid="wk-confirm-contract">
                {copy.confirmContractBtn}
              </button>
            </div>
          </>
        )}

        {liveContractCheck.verdict === 'needs_consent' && !advice && (
          <div className="k7-red-warning" role="alert" data-testid="wait-killer-red-contract-warning">
            <strong>{copy.redWarningTitle}</strong>
            <p>{copy.redWarningBody(liveContractCheck.reason)}</p>
            <p>{copy.notLegalAdvice}</p>
          </div>
        )}
      </K7Section>

      {/* Voyage & Z3 Evaluation Trigger (7.2, 7.4) */}
      <K7Section title={copy.voyageHeading} note={copy.voyageNote} testId="wait-killer-voyage-section">
        <div className="k7-grid">
          <label className="k7-field">
            <span>{copy.distanceNmLabel}</span>
            <input inputMode="decimal" value={distanceNmRaw} onChange={(e) => setDistanceNmRaw(e.target.value)} data-testid="wk-input-distance" />
          </label>
          <label className="k7-field">
            <span>{copy.currentSpeedKnLabel}</span>
            <input inputMode="decimal" value={currentSpeedRaw} onChange={(e) => setCurrentSpeedRaw(e.target.value)} data-testid="wk-input-speed" />
          </label>
          <label className="k7-field">
            <span>{copy.startSourceLabel}</span>
            <select
              value={startKind}
              onChange={(e) => setStartKind(e.target.value as 'terminal' | 'queue')}
              data-testid="wk-select-start-kind"
            >
              <option value="queue">{copy.startQueueOpt}</option>
              <option value="terminal">{copy.startTerminalOpt}</option>
            </select>
          </label>
          {startKind === 'terminal' && (
            <label className="k7-field">
              <span>{copy.terminalStartUtcLabel}</span>
              <input
                placeholder={copy.utcPlaceholder}
                value={terminalStartRaw}
                onChange={(e) => setTerminalStartRaw(e.target.value)}
                data-testid="wk-input-terminal-utc"
              />
            </label>
          )}
          <label className="k7-field">
            <span>{copy.arrivalMarginMinLabel}</span>
            <input inputMode="numeric" value={arrivalMarginRaw} onChange={(e) => setArrivalMarginRaw(e.target.value)} data-testid="wk-input-margin" />
          </label>
          <label className="k7-field">
            <span>{copy.cancellingKindLabel}</span>
            <select
              value={cancellingKind}
              onChange={(e) => setCancellingKind(e.target.value as 'none' | 'date' | 'unknown')}
              data-testid="wk-select-cancelling"
            >
              <option value="unknown">{copy.cancellingUnknownOpt}</option>
              <option value="none">{copy.cancellingNoneOpt}</option>
              <option value="date">{copy.cancellingDateOpt}</option>
            </select>
          </label>
          {cancellingKind === 'date' && (
            <label className="k7-field">
              <span>{copy.cancellingUtcLabel}</span>
              <input
                placeholder={copy.utcPlaceholder}
                value={cancellingDateRaw}
                onChange={(e) => setCancellingDateRaw(e.target.value)}
                data-testid="wk-input-cancelling-utc"
              />
            </label>
          )}
          {!liveWindowsByArea[area]?.length && (
            <>
              <label className="k7-field">
                <span>{copy.routeWaveMLabel}</span>
                <input inputMode="decimal" value={manualWaveRaw} onChange={(e) => setManualWaveRaw(e.target.value)} data-testid="wk-input-route-wave" />
              </label>
              <label className="k7-field">
                <span>{copy.routeWindKnLabel}</span>
                <input inputMode="decimal" value={manualWindRaw} onChange={(e) => setManualWindRaw(e.target.value)} data-testid="wk-input-route-wind" />
              </label>
            </>
          )}
        </div>

        <div className="k7-actions">
          <button
            type="button"
            className="k7-btn k7-btn-primary"
            disabled={evalBusy}
            onClick={() => void handleEvaluate()}
            data-testid="wait-killer-evaluate-btn"
          >
            {copy.evaluateBtn}
          </button>
        </div>

        {result?.status === 'no_advice' && (
          <div className="k7-legal-banner" data-testid="wait-killer-no-advice" data-reason={result.reason} style={{ marginTop: 16 }}>
            <p style={{ fontWeight: 500 }}>{copy.noAdviceReasons[result.reason]}</p>
            {result.missing.length > 0 && (
              <p>{result.missing.map((m) => copy.missingLabels[m]).join(', ')}</p>
            )}
            {result.questions.length > 0 && <p>{result.questions.join(', ')}</p>}
          </div>
        )}

        {result && (result.status === 'advice' || result.options.length > 0) && (
          <div className="k7-table-wrap" style={{ marginTop: 18 }} data-testid="wait-killer-options">
            <h3 style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 400 }}>{copy.optionsHeading}</h3>
            <table className="k7-table">
              <thead>
                <tr>
                  {copy.optionsCols.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.status === 'advice' && renderOptionRow(result.advice.keep, true)}
                {(result.status === 'advice' ? result.advice.options : result.options).map((o) => renderOptionRow(o, false))}
              </tbody>
            </table>
          </div>
        )}
      </K7Section>

      {/* 7.6: Immutable Company-Scoped Savings & Error Ledger */}
      <K7Section title={copy.ledger.heading} note={copy.ledger.note} testId="wait-killer-ledger">
        {ledgerError && (
          <div className="k7-status-broken" role="alert" data-testid="wait-killer-ledger-error">
            {ledgerError}
          </div>
        )}

        {companies.length === 0 && !ledgerReply ? (
          <p style={{ margin: 0, color: 'var(--k7-quiet)' }} data-testid="wait-killer-ledger-signin">
            {copy.ledger.signInNote}
          </p>
        ) : (
          <>
            {companies.length > 1 && (
              <label className="k7-field" style={{ maxWidth: 340, marginBottom: 14 }}>
                <span>{copy.companyLabel}</span>
                <select value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.legal_name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {ledgerReply && (
              <>
                <div className="k7-status-valid" data-testid="wait-killer-ledger-verified">
                  {copy.ledger.verifiedLine(ledgerReply.head)}
                </div>

                <dl className="k7-dl" data-testid="wait-killer-ledger-summary" style={{ marginBottom: 20 }}>
                  <div>
                    <dt>{copy.ledger.scoreSummary.accepted} / {copy.ledger.scoreSummary.declined} / {copy.ledger.scoreSummary.undecided}</dt>
                    <dd>
                      {ledgerReply.summary.accepted} / {ledgerReply.summary.declined} / {ledgerReply.summary.undecided}
                    </dd>
                  </div>
                  <div>
                    <dt>{copy.ledger.scoreSummary.right}</dt>
                    <dd data-testid="wk-ledger-right">{ledgerReply.summary.right}</dd>
                  </div>
                  <div>
                    <dt>{copy.ledger.scoreSummary.tooLate}</dt>
                    <dd data-testid="wk-ledger-too-late">{ledgerReply.summary.tooLate}</dd>
                  </div>
                  <div>
                    <dt>{copy.ledger.scoreSummary.tooEarly}</dt>
                    <dd data-testid="wk-ledger-too-early">{ledgerReply.summary.tooEarly}</dd>
                  </div>
                  <div>
                    <dt>{copy.ledger.scoreSummary.notKnown} / {copy.ledger.scoreSummary.corrected}</dt>
                    <dd>
                      {ledgerReply.summary.notKnown} / {ledgerReply.summary.corrected}
                    </dd>
                  </div>
                  <div>
                    <dt>{copy.ledger.scoreSummary.actualFuelSaved}</dt>
                    <dd data-testid="wk-ledger-fuel-saved">
                      {ledgerReply.summary.seaFuelSavedKg === null
                        ? copy.unknown
                        : `${(ledgerReply.summary.seaFuelSavedKg / 1000).toFixed(2)} t (${ledgerReply.summary.seaFuelSavedKg} kg)`}
                    </dd>
                  </div>
                  {ledgerReply.summary.savingNotKnown > 0 && (
                    <div>
                      <dt>{copy.ledger.scoreSummary.savingUnknownCount}</dt>
                      <dd>{ledgerReply.summary.savingNotKnown}</dd>
                    </div>
                  )}
                </dl>

                {ledgerReply.summary.rows.length === 0 ? (
                  <p style={{ margin: 0, color: 'var(--k7-quiet)' }}>{copy.ledger.emptyLedger}</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                    {ledgerReply.summary.rows.map((row: LedgerRow) => {
                      const sha = row.adviceSha256;
                      const firstOutcomeEntry = ledgerReply.entries.find(
                        (e) => e.kind === 'outcome' && e.body.adviceSha256 === sha && e.body.corrects === null,
                      );
                      const cf = consentForms[sha] ?? { party: '', givenBy: '', evidence: '' };
                      const ofm = outcomeForms[sha] ?? { arrival: '', start: '', fuelKg: '', source: '', reason: '' };
                      return (
                        <div
                          key={sha}
                          data-testid={`wk-ledger-row-${sha.slice(0, 12)}`}
                          style={{ padding: 14, border: '1px solid var(--k7-line)', background: 'var(--k7-surface)' }}
                        >
                          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
                            <strong>
                              {row.advice.ship.name ?? row.advice.ship.imo ?? copy.unknown} · {row.advice.area}
                            </strong>
                            <span className="k7-mono">{sha.slice(0, 16)}…</span>
                          </div>
                          <p style={{ margin: '6px 0' }}>
                            {copy.ledgerRowLine(
                              fmtKn(row.advice.keep.speedCkn),
                              fmtKn(row.advice.recommended.speedCkn),
                              row.decision,
                              row.score,
                              row.seaFuelSavedKg === null ? copy.unknown : `${row.seaFuelSavedKg} kg`,
                              row.corrections.length,
                            )}
                          </p>

                          {canWriteLedger && row.decision === 'undecided' && (
                            <div style={{ marginTop: 10 }}>
                              {row.advice.needsConsent && (
                                <div className="k7-grid" style={{ marginBottom: 10 }}>
                                  <label className="k7-field">
                                    <span>{copy.ledger.consentPartyLabel}</span>
                                    <input
                                      value={cf.party}
                                      onChange={(e) =>
                                        setConsentForms((p) => ({ ...p, [sha]: { ...cf, party: e.target.value } }))
                                      }
                                    />
                                  </label>
                                  <label className="k7-field">
                                    <span>{copy.ledger.consentGivenByLabel}</span>
                                    <input
                                      value={cf.givenBy}
                                      onChange={(e) =>
                                        setConsentForms((p) => ({ ...p, [sha]: { ...cf, givenBy: e.target.value } }))
                                      }
                                    />
                                  </label>
                                  <label className="k7-field">
                                    <span>{copy.ledger.consentEvidenceLabel}</span>
                                    <input
                                      value={cf.evidence}
                                      onChange={(e) =>
                                        setConsentForms((p) => ({ ...p, [sha]: { ...cf, evidence: e.target.value } }))
                                      }
                                    />
                                  </label>
                                </div>
                              )}
                              <div className="k7-actions">
                                <button
                                  type="button"
                                  className="k7-btn k7-btn-primary"
                                  onClick={async () => {
                                    try {
                                      const stamp = new Date().toISOString();
                                      await appendCompanyWaitKillerLedger(companyId, {
                                        kind: 'decision',
                                        body: {
                                          adviceSha256: sha,
                                          choice: 'accepted',
                                          decidedBy: userDisplayName || confirmedBy || 'Fleet Manager',
                                          consent: row.advice.needsConsent
                                            ? {
                                                adviceSha256: sha,
                                                party: cf.party,
                                                givenBy: cf.givenBy,
                                                givenAtUtc: stamp,
                                                evidence: cf.evidence,
                                              }
                                            : null,
                                        },
                                      });
                                      await reloadLedger(companyId);
                                    } catch (err) {
                                      setLedgerError(err instanceof Error ? err.message : 'DECISION_FAILED');
                                    }
                                  }}
                                >
                                  {copy.ledger.acceptBtn}
                                </button>
                                <button
                                  type="button"
                                  className="k7-btn"
                                  onClick={async () => {
                                    try {
                                      await appendCompanyWaitKillerLedger(companyId, {
                                        kind: 'decision',
                                        body: {
                                          adviceSha256: sha,
                                          choice: 'declined',
                                          decidedBy: userDisplayName || confirmedBy || 'Fleet Manager',
                                          consent: null,
                                        },
                                      });
                                      await reloadLedger(companyId);
                                    } catch (err) {
                                      setLedgerError(err instanceof Error ? err.message : 'DECISION_FAILED');
                                    }
                                  }}
                                >
                                  {copy.ledger.declineBtn}
                                </button>
                              </div>
                            </div>
                          )}

                          {canWriteLedger && (
                            <details style={{ marginTop: 10 }}>
                              <summary style={{ cursor: 'pointer', minHeight: 44, display: 'inline-flex', alignItems: 'center' }}>
                                {firstOutcomeEntry ? copy.ledger.appendCorrectionBtn : copy.ledger.recordOutcomeBtn}
                              </summary>
                              <div className="k7-grid" style={{ marginTop: 8 }}>
                                <label className="k7-field">
                                  <span>{copy.ledger.outcomeArrivalLabel}</span>
                                  <input
                                    placeholder={copy.utcPlaceholder}
                                    value={ofm.arrival}
                                    onChange={(e) =>
                                      setOutcomeForms((p) => ({ ...p, [sha]: { ...ofm, arrival: e.target.value } }))
                                    }
                                  />
                                </label>
                                <label className="k7-field">
                                  <span>{copy.ledger.outcomeStartLabel}</span>
                                  <input
                                    placeholder={copy.utcPlaceholder}
                                    value={ofm.start}
                                    onChange={(e) =>
                                      setOutcomeForms((p) => ({ ...p, [sha]: { ...ofm, start: e.target.value } }))
                                    }
                                  />
                                </label>
                                <label className="k7-field">
                                  <span>{copy.ledger.outcomeFuelKgLabel}</span>
                                  <input
                                    inputMode="numeric"
                                    value={ofm.fuelKg}
                                    onChange={(e) =>
                                      setOutcomeForms((p) => ({ ...p, [sha]: { ...ofm, fuelKg: e.target.value } }))
                                    }
                                  />
                                </label>
                                <label className="k7-field">
                                  <span>{copy.ledger.outcomeSourceLabel}</span>
                                  <input
                                    value={ofm.source}
                                    onChange={(e) =>
                                      setOutcomeForms((p) => ({ ...p, [sha]: { ...ofm, source: e.target.value } }))
                                    }
                                  />
                                </label>
                                {firstOutcomeEntry && (
                                  <label className="k7-field" style={{ gridColumn: '1 / -1' }}>
                                    <span>{copy.ledger.correctionReasonLabel}</span>
                                    <input
                                      value={ofm.reason}
                                      onChange={(e) =>
                                        setOutcomeForms((p) => ({ ...p, [sha]: { ...ofm, reason: e.target.value } }))
                                      }
                                    />
                                  </label>
                                )}
                              </div>
                              <div className="k7-actions">
                                <button
                                  type="button"
                                  className="k7-btn"
                                  onClick={async () => {
                                    try {
                                      const fuelVal = numOrNull(ofm.fuelKg);
                                      await appendCompanyWaitKillerLedger(companyId, {
                                        kind: 'outcome',
                                        body: {
                                          adviceSha256: sha,
                                          actualArrivalUtc: toIsoOrNull(ofm.arrival),
                                          actualStartUtc: toIsoOrNull(ofm.start),
                                          seaFuelUsedKg: fuelVal !== null ? Math.round(fuelVal) : null,
                                          source: ofm.source,
                                          corrects: firstOutcomeEntry
                                            ? { entrySha256: firstOutcomeEntry.sha256, reason: ofm.reason }
                                            : null,
                                        },
                                      });
                                      await reloadLedger(companyId);
                                    } catch (err) {
                                      setLedgerError(err instanceof Error ? err.message : 'OUTCOME_FAILED');
                                    }
                                  }}
                                >
                                  {firstOutcomeEntry ? copy.ledger.appendCorrectionBtn : copy.ledger.recordOutcomeBtn}
                                </button>
                              </div>
                            </details>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </K7Section>
    </K7HorizonShell>
  );
}
