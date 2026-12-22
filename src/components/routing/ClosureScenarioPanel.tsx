import React, { useEffect, useMemo, useState } from 'react';
import type { Passage } from 'searoute-ts';
import { useI18n } from '../../i18n';
import type { GlobalPort } from '../../contracts';
import type { ComputedSeaRoute } from '../../routing/maritimeSeaRouter';
import type { SeaRouteComputeOptions } from '../../routing/seaRouteWorkerBridge';
import { AVOIDABLE_PASSAGES, isUsableMarnetRoute } from '../../domain/routing/routeAlternatives';
import { ROUTE_ALTERNATIVES_COPY } from '../../domain/routing/routeAlternativesCopy';
import {
  evaluateClosureScenario,
  parseScenarioNumber,
  SUEZ_TWO_WEEKS_PRESET,
  type ClosureAssumptions,
  type ScenarioInputKey,
  type ScenarioOption,
} from '../../domain/scenario/closureScenario';
import { CLOSURE_SCENARIO_COPY } from '../../domain/scenario/closureScenarioCopy';
import { FUEL_CF, type MarineFuel } from '../../domain/regulations/cii-trajectory-2035';

export type ScenarioRouteComputer = (
  origin: GlobalPort,
  destination: GlobalPort,
  speedKnots: number,
  options: SeaRouteComputeOptions
) => Promise<ComputedSeaRoute>;

const defaultCompute: ScenarioRouteComputer = async (origin, destination, speed, options) => {
  const { computeMaritimeSeaRouteAsync } = await import('../../routing/seaRouteWorkerBridge');
  return computeMaritimeSeaRouteAsync(origin, destination, speed, options);
};

export interface ClosureScenarioPanelProps {
  readonly origin: GlobalPort | null;
  readonly destination: GlobalPort | null;
  /** The speed the user set for the route; only a starting value for the editable speed input. */
  readonly speedKnots: number | null;
  readonly routeOptions?: SeaRouteComputeOptions;
  readonly compute?: ScenarioRouteComputer;
}

type NumberInputKey = Exclude<ScenarioInputKey, 'fuel'>;
const NUMBER_INPUTS: readonly NumberInputKey[] = [
  'closureDays',
  'speedKnots',
  'dailyRunningCostUsd',
  'fuelTonsPerSeaDay',
  'fuelPriceUsdPerTon',
  'passageTollUsd',
];
const FUELS = Object.keys(FUEL_CF) as MarineFuel[];

const fieldStyle: React.CSSProperties = {
  height: '32px',
  padding: '0 8px',
  fontSize: '12.5px',
  background: 'var(--caelus-surface, #06111F)',
  color: 'var(--caelus-ink-primary, #E6EEF7)',
  border: '1px solid var(--caelus-border-subtle, #16304D)',
  borderRadius: '0px',
  width: '100%',
  boxSizing: 'border-box',
};
const muted = 'var(--caelus-ink-muted, #9EB3CA)';

/** Prompt 27 (Part B.6 / 24.8): closure scenario for the chosen voyage, behind `scenario_simulator`. */
export const ClosureScenarioPanel: React.FC<ClosureScenarioPanelProps> = ({
  origin,
  destination,
  speedKnots,
  routeOptions,
  compute = defaultCompute,
}) => {
  const { locale } = useI18n();
  const copy = CLOSURE_SCENARIO_COPY[locale] ?? CLOSURE_SCENARIO_COPY.en;
  const passageNames = (ROUTE_ALTERNATIVES_COPY[locale] ?? ROUTE_ALTERNATIVES_COPY.en).passageNames;
  const startSpeed = typeof speedKnots === 'number' && Number.isFinite(speedKnots) && speedKnots > 0 ? String(speedKnots) : '';
  const [values, setValues] = useState<Record<NumberInputKey, string>>({
    closureDays: '',
    speedKnots: startSpeed,
    dailyRunningCostUsd: '',
    fuelTonsPerSeaDay: '',
    fuelPriceUsdPerTon: '',
    passageTollUsd: '',
  });
  const [fuel, setFuel] = useState<MarineFuel | ''>('');
  const [primary, setPrimary] = useState<ComputedSeaRoute | null>(null);
  const [primaryFailed, setPrimaryFailed] = useState(false);
  const [passage, setPassage] = useState<Passage | null>(null);
  const [reroute, setReroute] = useState<{ passage: Passage; route: ComputedSeaRoute | null } | null>(null);
  const optionsKey = JSON.stringify(routeOptions ?? {});
  const speedForRouter = parseScenarioNumber(values.speedKnots) ?? 12;

  useEffect(() => {
    let active = true;
    setPrimary(null);
    setPrimaryFailed(false);
    setReroute(null);
    if (!origin || !destination) return;
    compute(origin, destination, speedForRouter, { ...routeOptions })
      .then((route) => {
        if (!active) return;
        setPrimary(route);
        const used = AVOIDABLE_PASSAGES.filter((p) => (route.searoutePassages ?? []).includes(p));
        setPassage((prev) => (prev && used.includes(prev) ? prev : used[0] ?? null));
      })
      .catch(() => {
        if (active) setPrimaryFailed(true);
      });
    return () => {
      active = false;
    };
    // The router's own speed only times path points; distances do not depend on it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origin?.unlocode, destination?.unlocode, optionsKey, compute]);

  useEffect(() => {
    let active = true;
    if (!origin || !destination || !primary || !passage) return;
    setReroute(null);
    compute(origin, destination, speedForRouter, { ...routeOptions, blockedPassages: [passage] })
      .then((route) => {
        if (!active) return;
        const usable = isUsableMarnetRoute(route) && !(route.searoutePassages ?? []).includes(passage);
        setReroute({ passage, route: usable ? route : null });
      })
      .catch(() => {
        if (active) setReroute({ passage, route: null });
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primary, passage]);

  const usedPassages = useMemo(
    () => (primary ? AVOIDABLE_PASSAGES.filter((p) => (primary.searoutePassages ?? []).includes(p)) : []),
    [primary]
  );
  const fmt = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }), [locale]);
  const money = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }), [locale]);

  if (!origin || !destination) return null;

  const assumptions: ClosureAssumptions | null = passage
    ? {
        closedPassage: passage,
        closureDays: parseScenarioNumber(values.closureDays),
        speedKnots: parseScenarioNumber(values.speedKnots),
        dailyRunningCostUsd: parseScenarioNumber(values.dailyRunningCostUsd),
        fuelTonsPerSeaDay: parseScenarioNumber(values.fuelTonsPerSeaDay),
        fuelPriceUsdPerTon: parseScenarioNumber(values.fuelPriceUsdPerTon),
        passageTollUsd: parseScenarioNumber(values.passageTollUsd),
        fuel: fuel || null,
      }
    : null;
  const rerouteReady = reroute && reroute.passage === passage;
  const result =
    primary && assumptions && rerouteReady
      ? evaluateClosureScenario(primary.totalDistanceNm, reroute.route ? reroute.route.totalDistanceNm : null, assumptions)
      : null;

  const days = (n: number | null) => (n === null ? '—' : `${fmt.format(n)} ${copy.days}`);
  const usd = (n: number | null) => (n === null ? '—' : `${money.format(n)} USD`);

  const renderOption = (o: ScenarioOption) => (
    <li
      key={o.id}
      data-testid={`closure-scenario-option-${o.id}`}
      style={{ border: '1px solid var(--caelus-border-subtle, #16304D)', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '12.5px' }}
    >
      <strong style={{ color: 'var(--caelus-gold-text, #F5E7C6)' }}>{copy.optionTitles[o.id]}</strong>
      <span>{`${copy.distance}: ${fmt.format(o.distanceNm)} ${copy.nm}`}</span>
      <span>{`${copy.seaDays}: ${days(o.seaDays)}`}</span>
      {o.waitDays > 0 && <span>{`${copy.waitDays}: ${days(o.waitDays)}`}</span>}
      <span>{`${copy.totalDays}: ${days(o.totalDays)}`}</span>
      {o.id !== 'normal' && (
        <span data-testid={`closure-scenario-delay-${o.id}`}>
          {`${copy.delay}: ${o.delayDaysVsNormal === null ? '—' : `+${fmt.format(o.delayDaysVsNormal)} ${copy.days}`}`}
        </span>
      )}
      <span>{`${copy.fuelTons}: ${o.fuelTons === null ? '—' : `${fmt.format(o.fuelTons)} ${copy.tons}`}`}</span>
      <span>{`${copy.fuelCost}: ${usd(o.fuelCostUsd)}`}</span>
      <span>{`${copy.runningCost}: ${usd(o.runningCostUsd)}`}</span>
      <span>{`${copy.toll}: ${usd(o.tollUsd)}`}</span>
      <span data-testid={`closure-scenario-total-${o.id}`} style={{ fontWeight: 700 }}>{`${copy.totalCost}: ${usd(o.totalCostUsd)}`}</span>
      <span>{`${copy.co2}: ${o.co2Tons === null ? '—' : `${fmt.format(o.co2Tons)} ${copy.tons}`}`}</span>
      {o.missing.length > 0 && (
        <span style={{ color: muted }}>{`${copy.waitsFor}: ${o.missing.map((k) => copy.inputNames[k]).join(', ')}`}</span>
      )}
    </li>
  );

  return (
    <section
      data-testid="closure-scenario-panel"
      aria-label={copy.sectionTitle}
      style={{ display: 'flex', flexDirection: 'column', gap: '12px', color: 'var(--caelus-ink-primary, #E6EEF7)', borderTop: '1px solid var(--caelus-border-subtle, #16304D)', paddingTop: '14px' }}
    >
      <div>
        <h3 style={{ margin: 0, fontSize: '13.5px', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--caelus-gold-text, #F5E7C6)' }}>
          {copy.sectionTitle}
        </h3>
        <p style={{ margin: '4px 0 0', fontSize: '12px', color: muted }}>{copy.sectionSubtitle}</p>
      </div>

      {primaryFailed && (
        <p role="alert" data-testid="closure-scenario-failed" style={{ margin: 0, fontSize: '12.5px', color: 'var(--caelus-status-advisory-fg, #FCD34D)' }}>
          {copy.routeFailed}
        </p>
      )}
      {!primaryFailed && !primary && (
        <p data-testid="closure-scenario-loading" style={{ margin: 0, fontSize: '12.5px', color: muted }}>
          {copy.computing}
        </p>
      )}
      {primary && usedPassages.length === 0 && (
        <p data-testid="closure-scenario-no-passage" style={{ margin: 0, fontSize: '12.5px', color: muted }}>
          {copy.noPassageOnRoute}
        </p>
      )}

      {primary && usedPassages.length > 0 && (
        <>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
            {usedPassages.includes(SUEZ_TWO_WEEKS_PRESET.closedPassage) && (
              <button
                type="button"
                className="caelus-btn-ghost"
                data-testid="closure-scenario-preset-suez"
                onClick={() => {
                  setPassage(SUEZ_TWO_WEEKS_PRESET.closedPassage);
                  setValues((v) => ({ ...v, closureDays: String(SUEZ_TWO_WEEKS_PRESET.closureDays) }));
                }}
                style={{ height: '32px', padding: '0 12px', fontSize: '12.5px', borderRadius: '0px' }}
              >
                {copy.presetSuez}
              </button>
            )}
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: muted, minWidth: '180px' }}>
              {copy.passageLabel}
              <select
                data-testid="closure-scenario-passage"
                value={passage ?? ''}
                onChange={(e) => setPassage(e.target.value as Passage)}
                style={fieldStyle}
              >
                {usedPassages.map((p) => (
                  <option key={p} value={p}>
                    {passageNames[p] ?? p}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <fieldset style={{ border: '1px solid var(--caelus-border-subtle, #16304D)', margin: 0, padding: '10px 12px' }}>
            <legend style={{ fontSize: '12px', color: muted, padding: '0 4px' }}>{copy.assumptionsHeading}</legend>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '10px' }}>
              {NUMBER_INPUTS.map((key) => (
                <label key={key} style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: muted }}>
                  {copy.inputNames[key]}
                  <input
                    data-testid={`closure-scenario-input-${key}`}
                    inputMode="decimal"
                    value={values[key]}
                    onChange={(e) => {
                      const next = e.target.value;
                      setValues((v) => ({ ...v, [key]: next }));
                    }}
                    style={fieldStyle}
                  />
                </label>
              ))}
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: muted }}>
                {copy.inputNames.fuel}
                <select data-testid="closure-scenario-input-fuel" value={fuel} onChange={(e) => setFuel(e.target.value as MarineFuel | '')} style={fieldStyle}>
                  <option value="">{copy.fuelNone}</option>
                  {FUELS.map((f) => (
                    <option key={f} value={f}>
                      {copy.fuelNames[f]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </fieldset>

          {!rerouteReady && (
            <p data-testid="closure-scenario-loading-reroute" style={{ margin: 0, fontSize: '12.5px', color: muted }}>
              {copy.computing}
            </p>
          )}
          {result && (
            <>
              <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '10px' }}>
                {renderOption(result.normal)}
                {result.wait && renderOption(result.wait)}
                {result.reroute && renderOption(result.reroute)}
              </ol>
              {!result.reroute && (
                <p data-testid="closure-scenario-no-reroute" style={{ margin: 0, fontSize: '12.5px', color: 'var(--caelus-status-advisory-fg, #FCD34D)' }}>
                  {copy.noReroute}
                </p>
              )}
              {result.better && (
                <p data-testid="closure-scenario-better" style={{ margin: 0, fontSize: '13px', fontWeight: 700 }}>
                  {result.better.by === 'cost'
                    ? copy.betterCost(copy.optionTitles[result.better.id], money.format(result.better.marginUsd ?? 0))
                    : copy.betterTime(copy.optionTitles[result.better.id], fmt.format(result.better.marginDays ?? 0))}
                </p>
              )}
            </>
          )}
          <p style={{ margin: 0, fontSize: '11.5px', color: muted }}>{`${copy.sourcesNote} ${copy.co2Source}`}</p>
        </>
      )}
    </section>
  );
};
