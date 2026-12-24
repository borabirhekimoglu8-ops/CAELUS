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
import { pickLocaleText, useI18n } from '../../i18n';
import { useFinding } from '../../screens/finding';
import { COMPANY_FINDINGS } from '../../screens/companyFindings';
import { fmtLocaleSignedEur } from '../../screens/screenLocale';

export const NashGameMatrix: React.FC = () => {
  const { t, locale } = useI18n();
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
  const say = COMPANY_FINDINGS[locale].nash;
  useFinding({ title: say.answer[undercutResponse.bestRowIndex], lead: say.pay(fmtLocaleSignedEur(undercutResponse.ourPayoffEur, locale)) });
  const cutClamped = Math.max(5, Math.min(35, undercutPct));
  const upPct = Math.round(cutClamped * 0.7);

  const rowLabels = useMemo(
    () =>
      locale === 'tr'
        ? game.rowLabelsTr
        : [
            pickLocaleText(
              {
                tr: game.rowLabelsTr[0],
                en: `Premium (+${upPct}%) · Golden Slot`,
                el: `Υψηλός (+${upPct}%) · Χρυσή Ώρα`,
                fr: `Premium (+${upPct}%) · Créneau Or`,
              },
              locale
            ),
            pickLocaleText(
              {
                tr: game.rowLabelsTr[1],
                en: 'Base Tariff · Golden Slot',
                el: 'Βασικός Ναύλος · Χρυσή Ώρα',
                fr: 'Tarif de base · Créneau Or',
              },
              locale
            ),
            pickLocaleText(
              {
                tr: game.rowLabelsTr[2],
                en: `Undercut (−${cutClamped}%) · Standard`,
                el: `Μείωση (−${cutClamped}%) · Κανονικό`,
                fr: `Baisse prix (−${cutClamped}%) · Standard`,
              },
              locale
            ),
          ],
    [locale, game.rowLabelsTr, upPct, cutClamped]
  );

  const colLabels = useMemo(
    () =>
      locale === 'tr'
        ? game.colLabelsTr
        : [
            pickLocaleText(
              {
                tr: game.colLabelsTr[0],
                en: `Premium (+${upPct}%)`,
                el: `Υψηλός (+${upPct}%)`,
                fr: `Premium (+${upPct}%)`,
              },
              locale
            ),
            pickLocaleText(
              {
                tr: game.colLabelsTr[1],
                en: 'Base Tariff',
                el: 'Βασικός Ναύλος',
                fr: 'Tarif de base',
              },
              locale
            ),
            pickLocaleText(
              {
                tr: game.colLabelsTr[2],
                en: `Undercut (−${cutClamped}%)`,
                el: `Μείωση (−${cutClamped}%)`,
                fr: `Baisse prix (−${cutClamped}%)`,
              },
              locale
            ),
          ],
    [locale, game.colLabelsTr, upPct, cutClamped]
  );

  const bestStrategyLabel = rowLabels[undercutResponse.bestRowIndex] ?? undercutResponse.bestStrategyTr;
  const assumptionNote = pickLocaleText(
    {
      tr: NASH_ASSUMPTION_NOTE_TR,
      en: 'Market-share shift model (logit-like price sensitivity and golden-slot premium) is a CAELUS competitive assumption; rival cost structure is non-public.',
      el: 'Το μοντέλο μετατόπισης μεριδίου αγοράς είναι ανταγωνιστική παραδοχή CAELUS· η πραγματική δομή κόστους του ανταγωνιστή δεν είναι δημόσια.',
      fr: 'Le modèle de transfert de part de marché est une hypothèse concurrentielle CAELUS ; la structure de coûts du concurrent n’est pas publique.',
    },
    locale
  );

  const prov = calcProv(
    ctx,
    pickLocaleText(
      {
        tr: 'Nash Dengesi Rekabet Oyunu Modeli',
        en: 'Nash Equilibrium Competitive Game Model',
        el: 'Μοντέλο Ανταγωνιστικού Παιγνίου Ισορροπίας Nash',
        fr: 'Modèle de jeu concurrentiel équilibre de Nash',
      },
      locale
    ),
    REL_REFERENCE
  );

  const nashEvidence: CalcEvidence = {
    titleTr: pickLocaleText(
      {
        tr: 'Nash Dengesi ve en iyi tepki kanıtı',
        en: 'Nash Equilibrium & best-response proof',
        el: 'Απόδειξη Ισορροπίας Nash και βέλτιστης απόκρισης',
        fr: 'Preuve d’équilibre de Nash et meilleure réponse',
      },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: 'Saf Nash (r*, c*): r* ∈ argmax_r U_biz(r, c*) ve c* ∈ argmax_c U_rakip(r*, c)',
        en: 'Pure Nash (r*, c*): r* ∈ argmax_r U_us(r, c*) and c* ∈ argmax_c U_rival(r*, c)',
        el: 'Καθαρό Nash (r*, c*): r* ∈ argmax_r U_us(r, c*) και c* ∈ argmax_c U_rival(r*, c)',
        fr: 'Nash pur (r*, c*) : r* ∈ argmax_r U_nous(r, c*) et c* ∈ argmax_c U_rival(r*, c)',
      },
      locale
    ),
    inputs: [
      {
        labelTr: pickLocaleText(
          { tr: 'Baz biletimiz', en: 'Our base fare', el: 'Βασικός μας ναύλος', fr: 'Notre tarif de base' },
          locale
        ),
        value: `${fmtNum(base.fareEur, 1)} €`,
      },
      {
        labelTr: pickLocaleText(
          { tr: 'Rakip referans tarifesi', en: 'Rival reference fare', el: 'Ναύλος αναφοράς ανταγωνιστή', fr: 'Tarif de référence concurrent' },
          locale
        ),
        value: `${fmtNum(competitorFareEur, 1)} €`,
      },
      {
        labelTr: pickLocaleText(
          { tr: 'Fiyat kırımı adımı', en: 'Undercut step', el: 'Βήμα μείωσης τιμής', fr: 'Amplitude de baisse' },
          locale
        ),
        value: fmtPct(undercutPct, 0),
      },
      {
        labelTr: pickLocaleText(
          { tr: 'Altın slot talep primi', en: 'Golden-slot demand premium', el: 'Πριμ ζήτησης χρυσής ώρας', fr: 'Prime de demande créneau Or' },
          locale
        ),
        value: fmtPct(slotBonusPct, 0),
      },
      {
        labelTr: pickLocaleText(
          { tr: 'Günlük sabit gider', en: 'Daily fixed cost', el: 'Ημερήσιο πάγιο κόστος', fr: 'Coût fixe quotidien' },
          locale
        ),
        value: fmtEur(dailyFixedCost),
      },
    ],
    steps: [
      {
        labelTr: pickLocaleText(
          { tr: 'Saf Nash sayısı', en: 'Pure Nash count', el: 'Πλήθος καθαρών Nash', fr: 'Nombre d’équilibres Nash purs' },
          locale
        ),
        expression: pickLocaleText(
          {
            tr: 'Karşılıklı en iyi tepki hücresi',
            en: 'Mutual best-response cell',
            el: 'Κελί αμοιβαίας βέλτιστης απόκρισης',
            fr: 'Cellule de meilleure réponse mutuelle',
          },
          locale
        ),
        value: String(analysis.pureEquilibria.length),
      },
      {
        labelTr: pickLocaleText(
          {
            tr: 'Rakip fiyat kırarsa en iyi tepkimiz',
            en: 'Our best response to rival undercut',
            el: 'Βέλτιστη απόκρισή μας σε μείωση ανταγωνιστή',
            fr: 'Meilleure réponse à une baisse concurrente',
          },
          locale
        ),
        expression: bestStrategyLabel,
        value: fmtEur(undercutResponse.ourPayoffEur),
      },
    ],
    resultLabelTr: pickLocaleText(
      {
        tr: 'Fiyat kırmaya eşlik etmeye göre fark',
        en: 'Advantage vs. matching price cut',
        el: 'Πλεονέκτημα έναντι ισοφάρισης μείωσης',
        fr: 'Avantage par rapport à l’alignement prix',
      },
      locale
    ),
    resultValue: fmtSignedEur(undercutResponse.vsMatchDiffEur),
    basisTr: assumptionNote,
  };

  return (
    <ScreenRoot testId="screen-nash">
      <Section
        title={t('ui.nashMatrixTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Rakip fiyat kırmasına ve slot hamlesine en iyi tepki (günlük net katkı, €)',
            en: 'Best response to rival price cuts and slot moves (daily net contribution, €)',
            el: 'Βέλτιστη απόκριση σε μειώσεις τιμών και κινήσεις ωραρίων ανταγωνιστή (ημερήσια καθαρή συνεισφορά, €)',
            fr: 'Meilleure réponse aux baisses tarifaires et créneaux concurrents (contribution nette quotidienne, €)',
          },
          locale
        )}
        right={
          <Pill tone={analysis.pureEquilibria.length > 0 ? 'ok' : 'info'}>
            {analysis.pureEquilibria.length > 0
              ? pickLocaleText(
                  {
                    tr: `${analysis.pureEquilibria.length} Saf Nash`,
                    en: `${analysis.pureEquilibria.length} Pure Nash`,
                    el: `${analysis.pureEquilibria.length} Καθαρό Nash`,
                    fr: `${analysis.pureEquilibria.length} Nash pur`,
                  },
                  locale
                )
              : pickLocaleText(
                  {
                    tr: 'Saf denge yok',
                    en: 'No pure equilibrium',
                    el: 'Χωρίς καθαρή ισορροπία',
                    fr: 'Aucun équilibre pur',
                  },
                  locale
                )}
          </Pill>
        }
      >
        <Note>{assumptionNote}</Note>
        <SliderField
          label={pickLocaleText(
            { tr: 'Rakip referans tarifesi', en: 'Rival reference fare', el: 'Ναύλος αναφοράς ανταγωνιστή', fr: 'Tarif de référence concurrent' },
            locale
          )}
          value={competitorFareEur}
          min={15}
          max={90}
          step={1}
          unit="€"
          onChange={setCompetitorFareEur}
        />
        <SliderField
          label={pickLocaleText(
            { tr: 'Fiyat kırımı oranı', en: 'Price undercut rate', el: 'Ποσοστό μείωσης τιμής', fr: 'Taux de baisse tarifaire' },
            locale
          )}
          value={undercutPct}
          min={5}
          max={30}
          step={1}
          unit="%"
          onChange={setUndercutPct}
        />
        <SliderField
          label={pickLocaleText(
            { tr: 'Altın slot talep primi', en: 'Golden-slot demand premium', el: 'Πριμ ζήτησης χρυσής ώρας', fr: 'Prime de demande créneau Or' },
            locale
          )}
          value={slotBonusPct}
          min={0}
          max={20}
          step={1}
          unit={pickLocaleText({ tr: 'puan', en: 'pts', el: 'μον.', fr: 'pts' }, locale)}
          onChange={setSlotBonusPct}
        />
      </Section>

      <Section title={t('ui.optimalResponseTitle')}>
        <div aria-live="polite" className="cx-stack-sm">
          <Kpis
            items={[
              {
                labelTr: pickLocaleText(
                  { tr: 'Önerilen strateji', en: 'Recommended strategy', el: 'Προτεινόμενη στρατηγική', fr: 'Stratégie recommandée' },
                  locale
                ),
                value: bestStrategyLabel,
              },
              {
                labelTr: pickLocaleText(
                  { tr: 'Günlük net katkımız', en: 'Our daily net contribution', el: 'Ημερήσια καθαρή συνεισφορά μας', fr: 'Notre contribution nette quotidienne' },
                  locale
                ),
                value: fmtEur(undercutResponse.ourPayoffEur),
                sub: `${pickLocaleText(
                  { tr: 'Eşlik etmeye göre', en: 'vs. matching cut:', el: 'έναντι ισοφάρισης:', fr: 'vs alignement :' },
                  locale
                )} ${fmtSignedEur(undercutResponse.vsMatchDiffEur)}`,
              },
            ]}
          />
          <FreshnessBadge provenance={prov} evidence={nashEvidence} />
        </div>
      </Section>

      <Section
        title={t('ui.payoffMatrixTitle')}
        subtitle={pickLocaleText(
          {
            tr: '★ Nash: hiçbir taraf tek taraflı strateji değiştirerek kârını artıramaz',
            en: '★ Nash: neither operator can raise profit by unilaterally switching strategy',
            el: '★ Nash: κανένα μέρος δεν μπορεί να αυξήσει το κέρδος αλλάζοντας μονομερώς στρατηγική',
            fr: '★ Nash : aucun opérateur ne peut accroître son profit en changeant unilatéralement de stratégie',
          },
          locale
        )}
      >
        <div className="cx-table-wrap" data-testid="nash-matrix-table">
          <table>
            <thead>
              <tr>
                <th style={{ width: '28%' }}>{t('ui.ourMoveHeader')}</th>
                {colLabels.map((colLabel, ci) => (
                  <th key={ci} className="num" style={{ width: '24%' }}>
                    {t('ui.rivalShortPrefix')} {colLabel}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rowLabels.map((rowLabel, ri) => (
                <tr key={ri}>
                  <td style={{ fontWeight: 600, fontSize: 12 }}>{rowLabel}</td>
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
                        <div className="cx-muted" style={{ fontSize: 12 }}>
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
              .map((e) => `(${rowLabels[e.row]} ↔ ${colLabels[e.col]})`)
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
