/** What a closed strait costs one voyage: wait or sail round. For the old drawer and its page. */
import { useEffect, useMemo, useState } from 'react';
import type { Passage } from 'searoute-ts';
import { useI18n } from '../../i18n';
import type { GlobalPort } from '../../contracts';
import type { ComputedSeaRoute } from '../../routing/maritimeSeaRouter';
import type { SeaRouteComputeOptions } from '../../routing/seaRouteWorkerBridge';
import { AVOIDABLE_PASSAGES, isUsableMarnetRoute } from '../../domain/routing/routeAlternatives';
import { ROUTE_ALTERNATIVES_COPY } from '../../domain/routing/routeAlternativesCopy';
import { evaluateClosureScenario, parseScenarioNumber, SUEZ_TWO_WEEKS_PRESET, type ClosureAssumptions, type ScenarioInputKey } from '../../domain/scenario/closureScenario';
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
export const NUMBER_INPUTS: readonly NumberInputKey[] = [
  'closureDays',
  'speedKnots',
  'dailyRunningCostUsd',
  'fuelTonsPerSeaDay',
  'fuelPriceUsdPerTon',
  'passageTollUsd',
];
export const FUELS = Object.keys(FUEL_CF) as MarineFuel[];

export function useClosureScenario({ origin, destination, speedKnots, routeOptions, compute = defaultCompute }: ClosureScenarioPanelProps) {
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

  const setValue = (key: NumberInputKey, value: string) => setValues((v) => ({ ...v, [key]: value }));
  const closeSuez = () => {
    setPassage(SUEZ_TWO_WEEKS_PRESET.closedPassage);
    setValue('closureDays', String(SUEZ_TWO_WEEKS_PRESET.closureDays));
  };
  return { copy, passageNames, values, setValue, fuel, setFuel, primary, primaryFailed, passage, setPassage, usedPassages, rerouteReady, result, closeSuez };
}
