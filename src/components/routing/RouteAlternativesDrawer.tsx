import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { Passage } from 'searoute-ts';
import { useI18n } from '../../i18n';
import type { GlobalPort } from '../../contracts';
import type { VerifiedImoVessel } from '../../data/imoVesselsRegistry';
import type { ComputedSeaRoute } from '../../routing/maritimeSeaRouter';
import type { SeaRouteComputeOptions } from '../../routing/seaRouteWorkerBridge';
import type { SafetyProofReport } from '../../core/deterministicQuadEngine';
import { buildRouteAlternatives, type RouteAlternative } from '../../domain/routing/routeAlternatives';
import { ROUTE_ALTERNATIVES_COPY } from '../../domain/routing/routeAlternativesCopy';
import { ClosureScenarioPanel } from './ClosureScenarioPanel';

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

const fieldStyle: React.CSSProperties = {
  height: '32px',
  padding: '0 8px',
  fontSize: '12.5px',
  background: 'var(--caelus-surface, #06111F)',
  color: 'var(--caelus-ink-primary, #E6EEF7)',
  border: '1px solid var(--caelus-border-subtle, #16304D)',
  borderRadius: '0px',
  width: '120px',
};

/** Prompt 27 (Part A.7): route options and their Z3 rule check, without the drawer frame. */
export const RouteAlternativesPanel: React.FC<RouteAlternativesPanelProps> = ({
  origin,
  destination,
  speedKnots,
  vessel,
  routeOptions,
  initialWaveHeight = '',
  compute = defaultCompute,
  check = defaultCheck,
}) => {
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

  const fmt = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }), [locale]);

  if (!origin || !destination) {
    return (
      <p data-testid="route-alternatives-need-ports" style={{ margin: 0, fontSize: '12.5px', color: 'var(--caelus-ink-muted, #9EB3CA)' }}>
        {copy.needPortsHint}
      </p>
    );
  }

  return (
    <div data-testid="route-alternatives-panel" style={{ display: 'flex', flexDirection: 'column', gap: '14px', color: 'var(--caelus-ink-primary, #E6EEF7)' }}>
      <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', alignItems: 'flex-end', fontSize: '12px' }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', color: 'var(--caelus-ink-muted, #9EB3CA)' }}>
          {`${copy.speedLabel} (kn)`}
          <input data-testid="route-alternatives-speed" inputMode="decimal" value={speed} onChange={(e) => setSpeed(e.target.value)} style={fieldStyle} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', color: 'var(--caelus-ink-muted, #9EB3CA)' }}>
          {copy.waveLabel}
          <input data-testid="route-alternatives-wave" inputMode="decimal" value={wave} onChange={(e) => setWave(e.target.value)} style={fieldStyle} />
        </label>
        {waveMeters === null && <span style={{ color: 'var(--caelus-ink-muted, #9EB3CA)' }}>{copy.waveHint}</span>}
      </div>

      {failed && (
        <p role="alert" data-testid="route-alternatives-failed" style={{ margin: 0, fontSize: '12.5px', color: 'var(--caelus-status-advisory-fg, #FCD34D)' }}>
          {copy.routesFailed}
        </p>
      )}
      {!failed && !alternatives && (
        <p data-testid="route-alternatives-loading" style={{ margin: 0, fontSize: '12.5px', color: 'var(--caelus-ink-muted, #9EB3CA)' }}>
          {copy.loadingRoutes}
        </p>
      )}

      {alternatives && (
        <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {alternatives.map((alt) => {
            const state = checks[alt.id] ?? { kind: 'idle' };
            let statusText = copy.checkNotRun;
            let statusColor = 'var(--caelus-ink-muted, #9EB3CA)';
            let detail = '';
            if (state.kind === 'running') statusText = copy.checkRunning;
            if (state.kind === 'done') {
              const r = state.report;
              if (r.z3Verdict === 'SAT' && r.overallSafe) {
                statusText = copy.checkSafe;
                statusColor = 'var(--caelus-status-cleared-fg, #6EE7B7)';
              } else if (r.z3Verdict === 'UNSAT') {
                statusText = copy.checkViolated;
                statusColor = 'var(--caelus-status-halt-fg, #FCA5A5)';
                detail = r.clauses.filter((c) => !c.passed).map((c) => c.titleTr).join(', ');
              } else {
                statusText = copy.checkUnverified;
                statusColor = 'var(--caelus-status-advisory-fg, #FCD34D)';
                detail = r.executiveSummaryTr;
              }
            }
            const title = alt.avoidedPassage
              ? `${copy.avoidTitlePrefix} ${copy.passageNames[alt.avoidedPassage] ?? alt.avoidedPassage}`
              : copy.primaryTitle;
            return (
              <li
                key={alt.id}
                data-testid={`route-alternative-${alt.id}`}
                style={{ border: '1px solid var(--caelus-border-subtle, #16304D)', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12.5px' }}
              >
                <strong style={{ color: 'var(--caelus-gold-text, #F5E7C6)' }}>{title}</strong>
                <span>{`${copy.distanceLabel}: ${fmt.format(alt.distanceNm)} ${copy.nm}`}</span>
                <span>
                  {`${copy.timeLabel}: ${alt.hoursAtUserSpeed === null ? copy.timeUnknown : `${fmt.format(alt.hoursAtUserSpeed)} ${copy.hours}`}`}
                </span>
                {alt.avoidedPassage && <span>{`${copy.extraLabel}: +${fmt.format(alt.extraNmVsPrimary)} ${copy.nm}`}</span>}
                <span style={{ color: 'var(--caelus-ink-muted, #9EB3CA)' }}>
                  {`${copy.passagesLabel}: ${alt.route.chokepointsTransited.length ? alt.route.chokepointsTransited.join(', ') : copy.noPassages}`}
                </span>
                <span data-testid={`route-alternative-check-${alt.id}`} style={{ color: statusColor, fontWeight: 700 }}>
                  {`${copy.checkHeading}: ${statusText}`}
                </span>
                {detail && <span style={{ color: 'var(--caelus-ink-muted, #9EB3CA)' }}>{detail}</span>}
              </li>
            );
          })}
        </ol>
      )}
      {alternatives && alternatives.length === 1 && (
        <p data-testid="route-alternatives-only-one" style={{ margin: 0, fontSize: '12px', color: 'var(--caelus-ink-muted, #9EB3CA)' }}>
          {copy.onlyRouteNote}
        </p>
      )}
    </div>
  );
};

export interface RouteAlternativesDrawerProps extends RouteAlternativesPanelProps {
  readonly onClose: () => void;
  /** `route_alternatives` flag: show the route options list (default on). */
  readonly showAlternatives?: boolean;
  /** Prompt 27 (Part B.6 / 24.8) `scenario_simulator` flag: show the closure scenario section. */
  readonly showScenario?: boolean;
}

/** Prompt 27 (Part A.7): drawer opened from the top bar, behind the `route_alternatives` flag. */
export const RouteAlternativesDrawer: React.FC<RouteAlternativesDrawerProps> = ({ onClose, showAlternatives = true, showScenario = false, ...panel }) => {
  const { locale } = useI18n();
  const copy = ROUTE_ALTERNATIVES_COPY[locale] ?? ROUTE_ALTERNATIVES_COPY.en;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={copy.drawerTitle}
      data-testid="route-alternatives-drawer"
      style={{ position: 'fixed', inset: 0, zIndex: 9600, background: 'rgba(2, 8, 16, 0.78)', display: 'flex', justifyContent: 'flex-end' }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(640px, 100vw)',
          height: '100%',
          background: 'var(--caelus-bg, #030A14)',
          borderLeft: '2px solid var(--caelus-gold, #C4A66F)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          borderRadius: '0px',
        }}
      >
        <header
          style={{
            padding: '14px 18px',
            background: 'var(--caelus-header-bg, #040B14)',
            borderBottom: '1px solid var(--caelus-border-subtle, #16304D)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--caelus-gold-text, #F5E7C6)' }}>
              {copy.drawerTitle}
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--caelus-ink-muted, #9EB3CA)' }}>{copy.drawerSubtitle}</p>
          </div>
          <button
            type="button"
            className="caelus-btn-ghost"
            aria-label={copy.closeAria}
            data-testid="route-alternatives-close"
            onClick={onClose}
            style={{ width: '32px', height: '32px', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: '0px' }}
          >
            <X size={16} />
          </button>
        </header>
        <div style={{ padding: '16px 18px', overflowY: 'auto', flex: '1 1 auto' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {showAlternatives && <RouteAlternativesPanel {...panel} />}
            {showScenario && (
              <ClosureScenarioPanel
                origin={panel.origin}
                destination={panel.destination}
                speedKnots={panel.speedKnots}
                routeOptions={panel.routeOptions}
                compute={panel.compute}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
