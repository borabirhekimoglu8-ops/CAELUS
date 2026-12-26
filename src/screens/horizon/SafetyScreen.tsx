/** Water under the keel, speed and cost, and what a bad day does: the first screen of routes and scenarios. */
import { isOptimizationUnconfigured, type QuadCoreEvaluationInput } from '../../core/deterministicQuadEngine';
import { useI18n } from '../../i18n';
import { useCaelus } from '../../platform/CaelusContext';
import { DataTable, Kpis, Note, ScreenRoot, Section, Segmented, SliderField } from '../../ui/primitives';
import { calcProv } from '../commercial/shared';
import { useFinding } from '../finding';
import { ROUTE_FINDINGS } from '../routeFindings';
import { fmtLocaleEur, fmtLocaleNum, fmtLocalePct } from '../screenLocale';
import { KeelPicture } from './Picture';

type Shock = QuadCoreEvaluationInput['shockScenario'];

export function SafetyScreen({ shock, onShock }: { readonly shock: Shock; readonly onShock: (shock: Shock) => void }) {
  const { t, locale } = useI18n();
  const ctx = useCaelus();
  const { safety, optimization: opt, impactGraph } = ctx.evalBundle;
  const words = ROUTE_FINDINGS[locale];
  const say = words.keel;
  const m = (value: number) => fmtLocaleNum(value, 1, locale);
  const draught = ctx.vessel?.draftMeters ?? 0;
  const worked = safety.requiredMinUkcMeters > 0 && draught > 0;
  const failed = safety.clauses.find((c) => !c.passed);
  useFinding(
    !worked
      ? { title: say.ask, lead: safety.executiveSummaryTr }
      : safety.overallSafe
        ? { title: say.under(m(safety.effectiveUkcMeters)), lead: say.need(m(safety.requiredMinUkcMeters)) }
        : { title: say.over, lead: failed ? `${failed.titleTr}: ${failed.measuredTextTr}. ${failed.thresholdTextTr}.` : safety.executiveSummaryTr }
  );
  const prov = calcProv(ctx, say.source);
  const bed = ctx.route.minChannelDepthMeters;
  const sinks = Math.max(0, (bed ?? 0) - draught - safety.effectiveUkcMeters);
  const ownDepthPorts = [ctx.route.origin, ctx.route.destination].filter((p) => p.ownLimits).map((p) => p.name);
  const noSpeed = isOptimizationUnconfigured(opt);
  return (
    <ScreenRoot testId="screen-safety">
      <Section title={t('ui.safetyRuleVerifTitle')} subtitle={safety.verdictBadgeTr}>
        {worked && bed !== null && (
          <KeelPicture
            label={say.picture}
            draught={draught}
            sinks={sinks}
            bed={bed}
            short={safety.effectiveUkcMeters < safety.requiredMinUkcMeters}
            words={{ draught: say.draught(m(draught)), sinks: say.sinks(m(sinks)), bed: say.bed(m(bed)) }}
          />
        )}
        <Note>{safety.executiveSummaryTr}</Note>
        {ownDepthPorts.length > 0 && <Note>{say.ownDepth(ownDepthPorts.join(', '))}</Note>}
        {safety.clauses.length > 0 && (
          <DataTable
            testId="safety-clauses"
            rows={safety.clauses}
            rowKey={(c) => c.id}
            rowProvenance={() => prov}
            columns={[
              { key: 'n', headerTr: say.rule, widthPct: 44, render: (c) => c.titleTr },
              { key: 'm', headerTr: say.found, widthPct: 28, render: (c) => <span className={c.passed ? undefined : 'cx-pill risk'}>{c.measuredTextTr}</span> },
              { key: 't', headerTr: say.limit, widthPct: 28, render: (c) => c.thresholdTextTr },
            ]}
          />
        )}
        {safety.z3Verdict && (
          <p className="cx-note" data-testid="route-z3-verdict-badge">
            {`Z3 ${safety.z3SolverVersion ? safety.z3SolverVersion.split(' ')[0] : 'SMT'}: ${safety.z3Verdict}`}
            {safety.z3Smt2Sha256 && `, sha256 ${safety.z3Smt2Sha256.slice(0, 12)}`}
          </p>
        )}
      </Section>
      <Section title={t('ui.speedVoyageOptTitle')} subtitle={noSpeed ? t('ui.optDataMissingStatus') : opt.solverStatus}>
        {noSpeed ? (
          <p className="cx-note" data-testid="speed-opt-empty-state">
            {opt.solverStatus === 'PENDING' ? t('ui.optPendingEmpty') : opt.solverStatus === 'UNCONFIGURED_NO_VESSEL' ? t('ui.optNoVesselEmpty') : t('ui.optNoSpeedEmpty')}
          </p>
        ) : (
          <Kpis
            items={[
              { labelTr: t('ui.recommendedSpeedDur'), value: `${m(opt.recommendedSpeedKnots)} kn`, sub: `${opt.oneWayDurationMinutes} ${t('ui.unitDk')}` },
              { labelTr: t('ui.dailySailingFreq'), value: String(opt.recommendedDailyRoundTrips), sub: t('ui.roundTripLabel') },
              { labelTr: t('ui.dailyNetContrib'), value: fmtLocaleEur(opt.dailyNetOperatingMarginEur, locale) },
              { labelTr: t('ui.breakevenLoad'), value: fmtLocalePct(opt.breakevenLoadFactorPct, 0, locale), sub: `${opt.breakevenPassengersPerLeg} ${t('ui.paxCloseParen').replace(')', '')}` },
            ]}
          />
        )}
        <SliderField label={t('ui.avgOneWayFare')} value={ctx.params.avgTicketFareEur} min={20} max={85} step={1} unit="€" onChange={(v) => ctx.setParams({ avgTicketFareEur: v })} />
        <SliderField label={t('ui.expectedLoadFactor')} value={ctx.params.expectedLoadFactorPct} min={25} max={95} step={1} format={(v) => fmtLocalePct(v, 0, locale)} onChange={(v) => ctx.setParams({ expectedLoadFactorPct: v })} />
        <SliderField label={t('ui.mgoPricePerTon')} value={ctx.params.fuelPriceEurPerTon} min={600} max={1250} step={10} unit={t('ui.eurPerTon')} onChange={(v) => ctx.setParams({ fuelPriceEurPerTon: v })} />
      </Section>
      <Section title={t('ui.impactGraphStressTitle')}>
        <Segmented<Shock>
          label={t('ui.impactGraphStressTitle')}
          value={shock}
          options={(['nominal', 'meltem_surge', 'bunker_spike', 'border_queue'] as const).map((id) => ({ value: id, labelTr: words.scenarios[id] }))}
          onChange={onShock}
        />
        {impactGraph.effects.length > 0 && (
          <DataTable
            testId="impact-table"
            rows={impactGraph.effects.map((e, i) => ({ ...e, key: `${i}` }))}
            rowKey={(e) => e.key}
            rowProvenance={() => prov}
            columns={[
              { key: 'n', headerTr: words.who, widthPct: 42, render: (e) => <>{e.nodeNameTr}<span className="cm-sub-line">{e.categoryTr}</span></> },
              { key: 'd', headerTr: words.change, widthPct: 58, render: (e) => <span className={e.severity === 'high' ? 'cx-pill risk' : undefined}>{e.deltaSummaryTr}</span> },
            ]}
          />
        )}
      </Section>
    </ScreenRoot>
  );
}
