import React, { useMemo, useState } from 'react';
import { useCaelus } from '../../platform/CaelusContext';
import type { CalcEvidence } from '../../platform/types';
import {
  FreshnessBadge,
  Kpis,
  Note,
  Pill,
  ScreenRoot,
  Section,
  SliderField,
  fmtEur,
  fmtInt,
  fmtNum,
  fmtPct,
  fmtSignedEur,
} from '../primitives';
import {
  NASH_ASSUMPTION_NOTE_TR,
  buildMaritimePricingGame,
} from '../../engines/strategy/nash';
import { resolveCompetitors } from '../../screens/commercial/GoldenSlotScreen';
import { REL_REFERENCE, calcProv, commercialBaseFrom } from '../../screens/commercial/shared';
import { useI18n } from '../../i18n';

export const NashGameMatrix: React.FC = () => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const base = commercialBaseFrom(ctx);
  const compLookup = useMemo(
    () => resolveCompetitors(ctx.route.origin.unlocode, ctx.route.destination.unlocode),
    [ctx.route.origin.unlocode, ctx.route.destination.unlocode]
  );
  const initialCompFare = useMemo(() => {
    const fares = compLookup.competitors.map((c) => c.oneWayAdultEur).filter((n) => n > 0);
    return fares.length ? Math.round(fares.reduce((a, b) => a + b, 0) / fares.length) : Math.round(base.fareEur);
  }, [compLookup, base.fareEur]);

  const [undercutPct, setUndercutPct] = useState<number>(15);
  const [competitorFareEur, setCompetitorFareEur] = useState<number>(initialCompFare);
  const [slotBonusPct, setSlotBonusPct] = useState<number>(8);

  const opt = ctx.evalBundle.optimization;
  const dailyFixedCost = opt.dailyFuelCostEur + opt.dailyEtsCarbonCostEur + opt.dailyPortDuesEur;
  const ourDailyCapacity = base.paxCapacity * 2 * base.roundTripsPerDay;
  const dailyMarketDemand = Math.round(ourDailyCapacity * (base.loadPct / 100) * 1.9);

  const scenario = useMemo(
    () =>
      buildMaritimePricingGame({
        baseFareEur: base.fareEur,
        competitorFareEur,
        dailyMarketDemandPax: dailyMarketDemand,
        ourDailyCapacity,
        ourDailyFixedCostEur: dailyFixedCost,
        variableCostPerPaxEur: Number((base.fareEur * 0.12).toFixed(2)),
        undercutPct,
        goldenSlotBonusPct: slotBonusPct,
      }),
    [base.fareEur, competitorFareEur, dailyMarketDemand, ourDailyCapacity, dailyFixedCost, undercutPct, slotBonusPct]
  );

  const { game, analysis, undercutResponse } = scenario;
  const prov = calcProv(ctx, 'Nash Dengesi Rekabet Oyunu Modeli', REL_REFERENCE);

  const nashEvidence: CalcEvidence = {
    titleTr: 'Nash Dengesi ve en iyi tepki kanıtı',
    formulaTr: 'Saf Nash (r*, c*): r* ∈ argmax_r U_biz(r, c*) ve c* ∈ argmax_c U_rakip(r*, c)',
    inputs: [
      { labelTr: 'Baz biletimiz', value: `${fmtNum(base.fareEur, 1)} €` },
      { labelTr: 'Rakip referans tarifesi', value: `${fmtNum(competitorFareEur, 1)} €` },
      { labelTr: 'Fiyat kırımı adımı', value: fmtPct(undercutPct, 0) },
      { labelTr: 'Altın slot talep primi', value: fmtPct(slotBonusPct, 0) },
      { labelTr: 'Günlük sabit gider', value: fmtEur(dailyFixedCost) },
    ],
    steps: [
      {
        labelTr: 'Saf Nash sayısı',
        expression: 'Karşılıklı en iyi tepki hücresi',
        value: String(analysis.pureEquilibria.length),
      },
      {
        labelTr: 'Rakip fiyat kırarsa en iyi tepkimiz',
        expression: undercutResponse.bestStrategyTr,
        value: fmtEur(undercutResponse.ourPayoffEur),
      },
    ],
    resultLabelTr: 'Fiyat kırmaya eşlik etmeye göre fark',
    resultValue: fmtSignedEur(undercutResponse.vsMatchDiffEur),
    basisTr: NASH_ASSUMPTION_NOTE_TR,
  };

  return (
    <ScreenRoot testId="screen-nash">
      <Section
        title={t('ui.nashMatrixTitle')}
        subtitle="Rakip fiyat kırmasına ve slot hamlesine en iyi tepki (günlük net katkı, €)"
        right={
          <Pill tone={analysis.pureEquilibria.length > 0 ? 'ok' : 'info'}>
            {analysis.pureEquilibria.length > 0
              ? `${analysis.pureEquilibria.length} Saf Nash`
              : 'Saf denge yok'}
          </Pill>
        }
      >
        <Note>{NASH_ASSUMPTION_NOTE_TR}</Note>
        <SliderField
          label="Rakip referans tarifesi"
          value={competitorFareEur}
          min={15}
          max={90}
          step={1}
          unit="€"
          onChange={setCompetitorFareEur}
        />
        <SliderField
          label="Fiyat kırımı oranı"
          value={undercutPct}
          min={5}
          max={30}
          step={1}
          unit="%"
          onChange={setUndercutPct}
        />
        <SliderField
          label="Altın slot talep primi"
          value={slotBonusPct}
          min={0}
          max={20}
          step={1}
          unit="puan"
          onChange={setSlotBonusPct}
        />
      </Section>

      <Section title={t('ui.optimalResponseTitle')}>
        <div aria-live="polite" className="cx-stack-sm">
          <Kpis
            items={[
              { labelTr: 'Önerilen strateji', value: undercutResponse.bestStrategyTr },
              {
                labelTr: 'Günlük net katkımız',
                value: fmtEur(undercutResponse.ourPayoffEur),
                sub: `Eşlik etmeye göre ${fmtSignedEur(undercutResponse.vsMatchDiffEur)}`,
              },
            ]}
          />
          <FreshnessBadge provenance={prov} evidence={nashEvidence} />
        </div>
      </Section>

      <Section
        title={t('ui.payoffMatrixTitle')}
        subtitle="★ Nash: hiçbir taraf tek taraflı strateji değiştirerek kârını artıramaz"
      >
        <div className="cx-table-wrap" data-testid="nash-matrix-table">
          <table>
            <thead>
              <tr>
                <th style={{ width: '28%' }}>{t('ui.ourMoveHeader')}</th>
                {game.colLabelsTr.map((colLabel, ci) => (
                  <th key={ci} className="num" style={{ width: '24%' }}>
                    {t('ui.rivalShortPrefix')} {colLabel}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {game.rowLabelsTr.map((rowLabel, ri) => (
                <tr key={ri}>
                  <td style={{ fontWeight: 600, fontSize: 11 }}>{rowLabel}</td>
                  {game.cells[ri].map((cell, ci) => {
                    const isNash = analysis.pureEquilibria.some((e) => e.row === ri && e.col === ci);
                    const isOurBest = analysis.bestRowForCol[ci]?.includes(ri);
                    return (
                      <td
                        key={ci}
                        className="num"
                        style={{
                          background: isNash ? 'rgba(79, 157, 122, 0.16)' : undefined,
                          border: isNash ? '1px solid var(--cx-ok)' : undefined,
                        }}
                      >
                        <div style={{ fontWeight: isOurBest ? 700 : 400, color: isOurBest ? 'var(--cx-brass)' : undefined }}>
                          {fmtInt(cell.rowPayoff)} €
                        </div>
                        <div className="cx-muted" style={{ fontSize: 10 }}>
                          {t('ui.rivalShortPrefix')} {fmtInt(cell.colPayoff)} €
                        </div>
                        {isNash ? <Pill tone="ok">{t('ui.starNash')}</Pill> : null}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {analysis.pureEquilibria.length > 0 ? (
          <Note>
            {t('ui.pureStrategyNashLabel')}{' '}
            {analysis.pureEquilibria
              .map((e) => `(${game.rowLabelsTr[e.row]} ↔ ${game.colLabelsTr[e.col]})`)
              .join(', ')}
            .
          </Note>
        ) : (
          <Note>{t('ui.noPureStrategyNash')}</Note>
        )}
      </Section>
    </ScreenRoot>
  );
};
