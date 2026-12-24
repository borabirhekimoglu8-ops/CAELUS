/** The ways between two ports and their rule check, for the old drawer and its page. */
import { useEffect, useState } from 'react';
import type { Passage } from 'searoute-ts';
import { useI18n } from '../../i18n';
import type { GlobalPort } from '../../contracts';
import type { VerifiedImoVessel } from '../../data/imoVesselsRegistry';
import type { ComputedSeaRoute } from '../../routing/maritimeSeaRouter';
import type { SeaRouteComputeOptions } from '../../routing/seaRouteWorkerBridge';
import type { SafetyProofReport } from '../../core/deterministicQuadEngine';
import { buildRouteAlternatives, type RouteAlternative } from '../../domain/routing/routeAlternatives';
import { ROUTE_ALTERNATIVES_COPY, type RouteAlternativesCopy } from '../../domain/routing/routeAlternativesCopy';

export type RouteComputer = (
  origin: GlobalPort,
  destination: GlobalPort,
  speedKnots: number,
  options: SeaRouteComputeOptions
) => Promise<ComputedSeaRoute>;

export type RouteChecker = (route: ComputedSeaRoute, vessel: VerifiedImoVessel | null, waveHeightMeters: number, speedKnots: number) => Promise<SafetyProofReport>;

const defaultCompute: RouteComputer = async (origin, destination, speed, options) => {
  const { computeMaritimeSeaRouteAsync } = await import('../../routing/seaRouteWorkerBridge');
  return computeMaritimeSeaRouteAsync(origin, destination, speed, options);
};

const defaultCheck: RouteChecker = async (route, vessel, waveHeightMeters, speedKnots) => {
  const { proveMaritimeSafetyRules } = await import('../../core/deterministicQuadEngine');
  return proveMaritimeSafetyRules({
    route,
    vessel,
    waveHeightMeters,
    windSpeedKnots: 0,
    fuelPriceEurPerTon: 0,
    avgTicketFareEur: 0,
    expectedLoadFactorPct: 0,
    shockScenario: 'nominal',
    speedOverrideKnots: speedKnots,
  });
};

export interface RouteAlternativesPanelProps {
  readonly origin: GlobalPort | null;
  readonly destination: GlobalPort | null;
  /** The speed already set for the route (knots); the starting value of the speed field. */
  readonly speedKnots: number | null;
  readonly vessel: VerifiedImoVessel | null;
  readonly routeOptions?: SeaRouteComputeOptions;
  readonly initialWaveHeight?: string;
  readonly compute?: RouteComputer;
  readonly check?: RouteChecker;
}

type CheckState =
  | { kind: 'idle' }
  | { kind: 'running' }
  | { kind: 'done'; report: SafetyProofReport };

function parseWave(raw: string): number | null {
  const n = Number(raw.replace(',', '.').trim());
  return raw.trim() && Number.isFinite(n) && n >= 0 && n <= 30 ? n : null;
}

function parseSpeed(raw: string): number | null {
  const n = Number(raw.replace(',', '.').trim());
  return raw.trim() && Number.isFinite(n) && n > 0 && n <= 60 ? n : null;
}

const SPEED_SETTLE_MS = 400;

/** What the check says of one way. Nothing reads as safe before the check has said so. */
export function checkWords(state: CheckState | undefined, copy: RouteAlternativesCopy): { readonly tone: 'cleared' | 'halt' | 'advisory' | null; readonly text: string; readonly detail: string } {
  if (state?.kind === 'running') return { tone: null, text: copy.checkRunning, detail: '' };
  if (state?.kind !== 'done') return { tone: null, text: copy.checkNotRun, detail: '' };
  const r = state.report;
  if (r.z3Verdict === 'SAT' && r.overallSafe) return { tone: 'cleared', text: copy.checkSafe, detail: '' };
  if (r.z3Verdict === 'UNSAT') return { tone: 'halt', text: copy.checkViolated, detail: r.clauses.filter((c) => !c.passed).map((c) => c.titleTr).join(', ') };
  return { tone: 'advisory', text: copy.checkUnverified, detail: r.executiveSummaryTr };
}

export function useRouteAlternatives({ origin, destination, speedKnots, vessel, routeOptions, initialWaveHeight = '', compute = defaultCompute, check = defaultCheck }: RouteAlternativesPanelProps) {
  const { locale } = useI18n();
  const copy = ROUTE_ALTERNATIVES_COPY[locale] ?? ROUTE_ALTERNATIVES_COPY.en;
  const [alternatives, setAlternatives] = useState<RouteAlternative[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [wave, setWave] = useState(initialWaveHeight);
  const [checks, setChecks] = useState<Record<string, CheckState>>({});
  const waveMeters = parseWave(wave);
  const [speed, setSpeed] = useState(speedKnots !== null && speedKnots > 0 ? String(speedKnots) : '');
  const [userSpeed, setUserSpeed] = useState<number | null>(() => parseSpeed(speed));
  // Routes are computed again for a new speed, so wait until the user stops typing.
  useEffect(() => {
    const timer = setTimeout(() => setUserSpeed(parseSpeed(speed)), SPEED_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [speed]);
  // The router needs some speed to time its path points; the screen shows a time and runs the rule
  // check only with the user's own speed.
  const speedForRouter = userSpeed ?? 12;
  const optionsKey = JSON.stringify(routeOptions ?? {});

  useEffect(() => {
    let active = true;
    setAlternatives(null);
    setFailed(false);
    setChecks({});
    if (!origin || !destination) return;
    void buildRouteAlternatives(
      (blocked: Passage[]) => compute(origin, destination, speedForRouter, { ...routeOptions, ...(blocked.length ? { blockedPassages: blocked } : {}) }),
      userSpeed
    )
      .then((alts) => {
        if (active) setAlternatives(alts);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origin?.unlocode, destination?.unlocode, userSpeed, optionsKey, compute]);

  useEffect(() => {
    let active = true;
    if (!alternatives || waveMeters === null || userSpeed === null) {
      setChecks({});
      return;
    }
    setChecks(Object.fromEntries(alternatives.map((a) => [a.id, { kind: 'running' } as CheckState])));
    void (async () => {
      for (const alt of alternatives) {
        let report: SafetyProofReport;
        try {
          report = await check(alt.route, vessel, waveMeters, userSpeed);
        } catch {
          report = {
            status: 'Z3_SOLVER_FAILED',
            overallSafe: false,
            verdictBadgeTr: 'Safety Limit Exceeded',
            squatMeters: 0,
            effectiveUkcMeters: 0,
            requiredMinUkcMeters: 0,
            maxWaveLimitMeters: 0,
            clauses: [],
            executiveSummaryTr: '',
            z3Verdict: 'UNKNOWN_REJECTED',
          };
        }
        if (!active) return;
        setChecks((prev) => ({ ...prev, [alt.id]: { kind: 'done', report } }));
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alternatives, waveMeters, vessel?.imo, userSpeed, check]);

  return { copy, alternatives, failed, speed, setSpeed, userSpeed, wave, setWave, waveMeters, checks };
}
