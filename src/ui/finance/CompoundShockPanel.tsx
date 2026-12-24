import React, { useEffect, useMemo, useState } from 'react';
import { useCaelus } from '../../platform/CaelusContext';
import type { CalcEvidence } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  Note,
  NumberField,
  Pill,
  ScreenRoot,
  Section,
  SliderField,
  fmtEur,
  fmtNum,
  fmtPct,
} from '../primitives';
import {
  SHOCK_ASSUMPTION_NOTE_TR,
  evaluateCiiTrajectory,
  runCompoundShockMonteCarlo,
  type CiiGrade,
  type CiiYearPoint,
  type MonteCarloResult,
} from '../../engines/finance/compoundShock';
import { runFinanceMonteCarloWorker } from '../../workers/wasm/wasmWorkerClient';
import { pickLocaleText, useI18n } from '../../i18n';
import { useFinding, useOnPage } from '../../screens/finding';
import { COMPANY_FINDINGS } from '../../screens/companyFindings';
import { ChancePicture } from '../../screens/horizon/Picture';
import { fmtLocalePct, fmtLocaleSignedEur } from '../../screens/screenLocale';

const GRADE_TONE: Record<CiiGrade, 'ok' | 'info' | 'warn' | 'risk'> = {
  A: 'ok',
  B: 'ok',
  C: 'info',
  D: 'warn',
  E: 'risk',
};

export const CompoundShockPanel: React.FC = () => {
  const { t, locale } = useI18n();
  const ctx = useCaelus();
  const now = ctx.now();
  const opDays = ctx.commercial.operatingDaysPerYear;
  const opt = ctx.evalBundle.optimization;
  const baseAnnualRev = ctx.commercial.annualTotalNetRevenueEur;
  const baseAnnualFuel = Math.round(opt.dailyFuelCostEur * opDays);
  const baseOtherFixed = Math.round(
    (opt.dailyPortDuesEur + opt.dailyEtsCarbonCostEur) * opDays +
      ctx.maintenance.totalAnnualMaintenanceEur +
      420000
  );

  const [fuelShockPct, setFuelShockPct] = useState<number>(15);
  const [loadShockPct, setLoadShockPct] = useState<number>(-8);
  const [fxShockPct, setFxShockPct] = useState<number>(6);
  const [weatherCancelPct, setWeatherCancelPct] = useState<number>(5);
  const [volatilityPct, setVolatilityPct] = useState<number>(12);

  const vesselGt = ctx.vessel?.grossTonnage ?? 431;
  const [ciiGtInput, setCiiGtInput] = useState<number>(vesselGt);
  const [retrofitSavingPct, setRetrofitSavingPct] = useState<number>(14);
  const [retrofitYear, setRetrofitYear] = useState<number>(2028);
  const [retrofitCapexEur, setRetrofitCapexEur] = useState<number>(380000);

  const mcInput = useMemo(
    () => ({
      seed: 20261201,
      iterations: 5000,
      baseAnnualRevenueEur: baseAnnualRev,
      baseAnnualFuelCostEur: baseAnnualFuel,
      baseOtherFixedCostEur: baseOtherFixed,
      fuelShockMeanPct: fuelShockPct,
      loadShockMeanPct: loadShockPct,
      fxShockMeanPct: fxShockPct,
      weatherCancelPct,
      volatilityPct,
    }),
    [baseAnnualRev, baseAnnualFuel, baseOtherFixed, fuelShockPct, loadShockPct, fxShockPct, weatherCancelPct, volatilityPct]
  );

  const mcFallback = useMemo(() => runCompoundShockMonteCarlo(mcInput), [mcInput]);
  const [mcWorkerResult, setMcWorkerResult] = useState<MonteCarloResult | null>(null);
  useEffect(() => {
    let active = true;
    void runFinanceMonteCarloWorker(mcInput).then((res) => {
      if (active) setMcWorkerResult(res);
    });
    return () => {
      active = false;
    };
  }, [mcInput]);
  const mc = mcWorkerResult ?? mcFallback;
  const say = COMPANY_FINDINGS[locale].shock;
  const onPage = useOnPage();
  useFinding({
    title: mc.lossProbabilityPct > 0 ? say.loss(fmtLocalePct(mc.lossProbabilityPct, mc.lossProbabilityPct < 10 ? 1 : 0, locale)) : say.safe,
    lead: say.bad(fmtLocaleSignedEur(mc.p10Eur, locale), fmtLocaleSignedEur(mc.p50Eur, locale)),
  });

  const annualFuelTons = Math.max(
    50,
    Number(((opt.fuelPerRoundTripKg * opt.recommendedDailyRoundTrips * opDays) / 1000).toFixed(1))
  );
  const annualDistanceNm = Math.max(
    500,
    Math.round(ctx.route.totalDistanceNm * 2 * opt.recommendedDailyRoundTrips * opDays)
  );

  const cii = useMemo(
    () =>
      evaluateCiiTrajectory({
        grossTonnage: ciiGtInput,
        annualFuelTons,
        annualDistanceNm,
        retrofitSavingPct,
        retrofitYear,
        retrofitCapexEur,
        fuelPriceEurPerTon: ctx.params.fuelPriceEurPerTon,
      }),
    [ciiGtInput, annualFuelTons, annualDistanceNm, retrofitSavingPct, retrofitYear, retrofitCapexEur, ctx.params.fuelPriceEurPerTon]
  );

  const assumptionNote = pickLocaleText(
    {
      tr: SHOCK_ASSUMPTION_NOTE_TR,
      en: 'Monte Carlo distribution is a seeded deterministic simulation; 2023–2030 CII Z reduction factors follow adopted MEPC.338(76) and MEPC.400(83), while 2031–2035 (+2.625 pts/yr) is a linear extrapolation assumption.',
      el: 'Η κατανομή Monte Carlo είναι ντετερμινιστική προσομοίωση με σταθερό seed· οι συντελεστές μείωσης CII 2023–2030 ακολουθούν MEPC.338(76) και MEPC.400(83), ενώ το 2031–2035 είναι γραμμική προέκταση.',
      fr: 'La distribution Monte Carlo est une simulation déterministe à graine fixe ; les facteurs Z CII 2023–2030 suivent MEPC.338(76) et MEPC.400(83), 2031–2035 est une extrapolation linéaire.',
    },
    locale
  );

  const prov = modelProvenance(
    pickLocaleText(
      {
        tr: 'Bileşik Şok (N=5.000) ve CII 2026–2035',
        en: 'Compound Shock (N=5,000) & CII 2026–2035',
        el: 'Σύνθετο Σοκ (N=5.000) & CII 2026–2035',
        fr: 'Choc combiné (N=5 000) & CII 2026–2035',
      },
      locale
    ),
    now,
    65
  );

  const mcEvidence: CalcEvidence = {
    titleTr: pickLocaleText(
      {
        tr: 'Tohumlu Monte Carlo stres dağılımı (N=5.000)',
        en: 'Seeded Monte Carlo stress distribution (N=5,000)',
        el: 'Κατανομή στρες Monte Carlo με seed (N=5.000)',
        fr: 'Distribution de stress Monte Carlo (N=5 000)',
      },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: 'Marj_i = Gelir·(1+Δdoluluk)·(1−iptal) − Yakıt·(1+Δyakıt)·(1+Δkur) − Sabit gider',
        en: 'Margin_i = Rev·(1+Δload)·(1−cancel) − Fuel·(1+Δfuel)·(1+Δfx) − Fixed cost',
        el: 'Περιθώριο_i = Έσοδα·(1+Δπληρ.)·(1−ακυρ.) − Καύσιμα·(1+Δκαυσ.)·(1+ΔFX) − Πάγια',
        fr: 'Marge_i = Rev·(1+Δrempl.)·(1−annul.) − Carb·(1+Δcarb)·(1+ΔFX) − Coûts fixes',
      },
      locale
    ),
    inputs: [
      {
        labelTr: pickLocaleText({ tr: 'Benzetim sayısı / tohum', en: 'Iterations / seed', el: 'Επαναλήψεις / seed', fr: 'Itérations / graine' }, locale),
        value: `${mc.iterations} / #${mc.seed}`,
      },
      {
        labelTr: pickLocaleText(
          { tr: 'Ortalama şoklar (yakıt/doluluk/kur/iptal)', en: 'Mean shocks (fuel/load/FX/cancel)', el: 'Μέσα σοκ (καύσιμα/πληρότητα/FX/ακυρώσεις)', fr: 'Chocs moyens (carb./rempl./FX/annul.)' },
          locale
        ),
        value: `+${fuelShockPct}% / ${loadShockPct}% / +${fxShockPct}% / ${fmtPct(weatherCancelPct, 0)}`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Volatilite (σ)', en: 'Volatility (σ)', el: 'Μεταβλητότητα (σ)', fr: 'Volatilité (σ)' }, locale),
        value: fmtPct(volatilityPct, 0),
      },
      { labelTr: 'P10 / P50 / P90', value: `${fmtEur(mc.p10Eur)} / ${fmtEur(mc.p50Eur)} / ${fmtEur(mc.p90Eur)}` },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Yıllık zarar olasılığı', en: 'Annual loss probability', el: 'Πιθανότητα ετήσιας ζημίας', fr: 'Probabilité de perte annuelle' }, locale),
    resultValue: fmtPct(mc.lossProbabilityPct, 1),
    basisTr: assumptionNote,
  };

  const maxBinPct = Math.max(1, ...mc.bins.map((b) => b.pct));
  const yrUnit = pickLocaleText({ tr: 'yıl', en: 'yr', el: 'έτη', fr: 'ans' }, locale);

  return (
    <ScreenRoot testId="screen-shock">
      <Section
        title={t('ui.compoundShockTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Eşzamanlı yakıt, doluluk, kur ve hava iptali risk dağılımı (5.000 deterministik koşu)',
            en: 'Simultaneous fuel, load, FX, and weather-cancellation risk distribution (5,000 deterministic runs)',
            el: 'Ταυτόχρονη κατανομή κινδύνου καυσίμων, πληρότητας, FX και καιρού (5.000 ντετερμινιστικές εκτελέσεις)',
            fr: 'Distribution de risque simultanée carburant, remplissage, FX et météo (5 000 tirages déterministes)',
          },
          locale
        )}
        right={
          <Pill tone={mc.lossProbabilityPct > 15 ? 'risk' : mc.lossProbabilityPct > 5 ? 'warn' : 'ok'}>
            {t('ui.lossProbabilityLabel')} {fmtPct(mc.lossProbabilityPct, 1)}
          </Pill>
        }
      >
        <Note>{assumptionNote}</Note>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <SliderField
            label={pickLocaleText({ tr: 'Yakıt şoku', en: 'Fuel shock', el: 'Σοκ καυσίμων', fr: 'Choc carburant' }, locale)}
            value={fuelShockPct}
            min={-15}
            max={50}
            unit="%"
            onChange={setFuelShockPct}
          />
          <SliderField
            label={pickLocaleText({ tr: 'Doluluk şoku', en: 'Load shock', el: 'Σοκ πληρότητας', fr: 'Choc remplissage' }, locale)}
            value={loadShockPct}
            min={-35}
            max={15}
            unit="%"
            onChange={setLoadShockPct}
          />
          <SliderField
            label={pickLocaleText({ tr: 'Kur şoku', en: 'FX shock', el: 'Σοκ συναλλάγματος', fr: 'Choc change' }, locale)}
            value={fxShockPct}
            min={-10}
            max={30}
            unit="%"
            onChange={setFxShockPct}
          />
          <SliderField
            label={pickLocaleText({ tr: 'Hava iptal oranı', en: 'Weather cancel rate', el: 'Ποσοστό ακυρώσεων καιρού', fr: 'Annulations météo' }, locale)}
            value={weatherCancelPct}
            min={0}
            max={25}
            unit="%"
            onChange={setWeatherCancelPct}
          />
        </div>
        <SliderField
          label={pickLocaleText({ tr: 'Piyasa oynaklığı (σ)', en: 'Market volatility (σ)', el: 'Μεταβλητότητα αγοράς (σ)', fr: 'Volatilité marché (σ)' }, locale)}
          value={volatilityPct}
          min={0}
          max={30}
          unit="%"
          onChange={setVolatilityPct}
        />

        <div aria-live="polite" className="cx-stack-sm">
          <Kpis
            items={[
              {
                labelTr: pickLocaleText({ tr: 'P10 (Kötü senaryo)', en: 'P10 (Downside)', el: 'P10 (Δυσμενές)', fr: 'P10 (Défavorable)' }, locale),
                value: fmtEur(mc.p10Eur),
              },
              {
                labelTr: pickLocaleText({ tr: 'P50 (Medyan)', en: 'P50 (Median)', el: 'P50 (Διάμεσος)', fr: 'P50 (Médiane)' }, locale),
                value: fmtEur(mc.p50Eur),
                sub: `${pickLocaleText({ tr: 'Baz', en: 'Base', el: 'Βάση', fr: 'Base' }, locale)}: ${fmtEur(mc.baseAnnualMarginEur)}`,
              },
              {
                labelTr: pickLocaleText({ tr: 'P90 (İyi senaryo)', en: 'P90 (Upside)', el: 'P90 (Ευνοϊκό)', fr: 'P90 (Favorable)' }, locale),
                value: fmtEur(mc.p90Eur),
              },
              {
                labelTr: pickLocaleText({ tr: 'Zarar olasılığı', en: 'Loss probability', el: 'Πιθανότητα ζημίας', fr: 'Probabilité de perte' }, locale),
                value: fmtPct(mc.lossProbabilityPct, 1),
              },
            ]}
          />

          {onPage ? (
            <ChancePicture
              label={t('ui.mcHistogramAria')}
              bins={mc.bins.map((b) => ({ from: b.fromEur, to: b.toEur, share: b.pct }))}
              marks={[mc.p10Eur, mc.p50Eur, mc.p90Eur].map((at, i) => ({ at, name: `${say.marks[i]} ${fmtLocaleSignedEur(at, locale)}` }))}
            />
          ) : (
            <svg
              viewBox="0 0 360 100"
              className="cx-chart"
              role="img"
              aria-label={t('ui.mcHistogramAria')}
              style={{ background: 'var(--cx-panel)', border: '1px solid var(--cx-line)', borderRadius: 8 }}
            >
              {mc.bins.map((b, i) => {
                const bw = 336 / mc.bins.length;
                const h = Math.max(2, (b.pct / maxBinPct) * 68);
                const x = 12 + i * bw + 2;
                const y = 82 - h;
                const neg = b.toEur < 0;
                return (
                  <rect
                    key={i}
                    x={x}
                    y={y}
                    width={Math.max(4, bw - 4)}
                    height={h}
                    fill={neg ? '#c4533d' : '#0c539b'}
                    rx="2"
                  />
                );
              })}
              <text x="12" y="95" fontSize="8" fill="#a9b0b5">{t('ui.p10Label')} {fmtEur(mc.p10Eur)}</text>
              <text x="145" y="95" fontSize="8" fill="#e5ce9f">{t('ui.p50Label')} {fmtEur(mc.p50Eur)}</text>
              <text x="260" y="95" fontSize="8" fill="#4f9d7a">{t('ui.p90Label')} {fmtEur(mc.p90Eur)}</text>
            </svg>
          )}
          <FreshnessBadge provenance={prov} evidence={mcEvidence} />
        </div>
      </Section>

      <Section
        title={t('ui.ciiTrajectoryTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'MARPOL Ek VI Kural 28 — karbon yoğunluğu derecesi (A–E)',
            en: 'MARPOL Annex VI Regulation 28 — Carbon Intensity Indicator rating (A–E)',
            el: 'MARPOL Παράρτημα VI Καν. 28 — δείκτης έντασης άνθρακα (A–E)',
            fr: 'MARPOL Annexe VI Règle 28 — notation intensité carbone (A–E)',
          },
          locale
        )}
        right={
          <Pill tone={cii.mandatoryByMarpol ? 'info' : 'warn'}>
            {cii.mandatoryByMarpol
              ? pickLocaleText(
                  { tr: 'Zorunlu (≥5.000 GT)', en: 'Mandatory (≥5,000 GT)', el: 'Υποχρεωτικό (≥5.000 GT)', fr: 'Obligatoire (≥5 000 GT)' },
                  locale
                )
              : pickLocaleText(
                  { tr: 'Muaf (<5.000 GT · göstergesel)', en: 'Exempt (<5,000 GT · indicative)', el: 'Εξαίρεση (<5.000 GT · ενδεικτικό)', fr: 'Exempté (<5 000 GT · indicatif)' },
                  locale
                )}
          </Pill>
        }
      >
        {!cii.mandatoryByMarpol ? (
          <Note>
            {t('ui.selectedVesselOpen')}{ciiGtInput} {t('ui.ciiBelow5000Note')}
          </Note>
        ) : null}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <NumberField
            label={pickLocaleText({ tr: 'Hesap tonajı (GT)', en: 'Assessment tonnage (GT)', el: 'Χωρητικότητα (GT)', fr: 'Jauge brute (GT)' }, locale)}
            value={ciiGtInput}
            min={400}
            max={100000}
            step={500}
            onChange={setCiiGtInput}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Retrofit tasarruf (%)', en: 'Retrofit fuel saving (%)', el: 'Εξοικονόμηση retrofit (%)', fr: 'Économie retrofit (%)' }, locale)}
            value={retrofitSavingPct}
            min={0}
            max={35}
            step={1}
            onChange={setRetrofitSavingPct}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Retrofit yılı', en: 'Retrofit year', el: 'Έτος retrofit', fr: 'Année retrofit' }, locale)}
            value={retrofitYear}
            min={2026}
            max={2035}
            step={1}
            onChange={setRetrofitYear}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Retrofit maliyeti (€)', en: 'Retrofit CapEx (€)', el: 'Κόστος retrofit (€)', fr: 'Coût retrofit (€)' }, locale)}
            value={retrofitCapexEur}
            min={0}
            step={25000}
            onChange={setRetrofitCapexEur}
          />
        </div>
        <Kpis
          items={[
            {
              labelTr: pickLocaleText({ tr: 'Referans CII çizgisi', en: 'Reference CII baseline', el: 'Γραμμή αναφοράς CII', fr: 'Ligne de référence CII' }, locale),
              value: `${fmtNum(cii.referenceCii, 1)} g/GT·NM`,
            },
            {
              labelTr: pickLocaleText({ tr: 'Retrofit yıllık yakıt tasarrufu', en: 'Annual retrofit fuel saving', el: 'Ετήσια εξοικονόμηση καυσίμων retrofit', fr: 'Économie carburant annuelle retrofit' }, locale),
              value: fmtEur(cii.retrofitAnnualFuelSavingEur),
              sub: cii.retrofitPaybackCalendarYear
                ? pickLocaleText(
                    {
                      tr: `Geri ödeme yılı: ${cii.retrofitPaybackCalendarYear} (${cii.retrofitSimplePaybackYears ?? '—'} ${yrUnit})`,
                      en: `Payback year: ${cii.retrofitPaybackCalendarYear} (${cii.retrofitSimplePaybackYears ?? '—'} ${yrUnit})`,
                      el: `Έτος απόσβεσης: ${cii.retrofitPaybackCalendarYear} (${cii.retrofitSimplePaybackYears ?? '—'} ${yrUnit})`,
                      fr: `Retour : ${cii.retrofitPaybackCalendarYear} (${cii.retrofitSimplePaybackYears ?? '—'} ${yrUnit})`,
                    },
                    locale
                  )
                : cii.retrofitSimplePaybackYears
                  ? `${pickLocaleText({ tr: 'Basit süre', en: 'Simple payback', el: 'Απλή απόσβεση', fr: 'Retour simple' }, locale)}: ${cii.retrofitSimplePaybackYears} ${yrUnit}`
                  : '—',
            },
            {
              labelTr: pickLocaleText({ tr: 'Retrofit NBD (NPV %10)', en: 'Retrofit NPV (10%)', el: 'NPV Retrofit (10%)', fr: 'VAN Retrofit (10%)' }, locale),
              value: fmtEur(cii.retrofitNpvEur),
              sub:
                cii.retrofitIrrPct !== null
                  ? `${pickLocaleText({ tr: 'İç verim', en: 'IRR', el: 'IRR', fr: 'TRI' }, locale)}: ${fmtPct(cii.retrofitIrrPct, 1)}`
                  : pickLocaleText({ tr: 'Ufuk içi başa-baş yok', en: 'No breakeven in horizon', el: 'Χωρίς απόσβεση στον ορίζοντα', fr: 'Pas d’équilibre sur l’horizon' }, locale),
            },
          ]}
        />
        <DataTable<CiiYearPoint>
          testId="cii-trajectory-table"
          columns={[
            {
              key: 'y',
              headerTr: pickLocaleText({ tr: 'Yıl', en: 'Year', el: 'Έτος', fr: 'Année' }, locale),
              widthPct: 18,
              render: (p) => `${p.year}${p.zIsAssumption ? '*' : ''}`,
            },
            {
              key: 'req',
              headerTr: pickLocaleText({ tr: 'Gerekli CII', en: 'Required CII', el: 'Απαιτούμενο CII', fr: 'CII requis' }, locale),
              numeric: true,
              widthPct: 28,
              render: (p) => fmtNum(p.requiredCii, 1),
            },
            {
              key: 'b',
              headerTr: pickLocaleText({ tr: 'Mevcut', en: 'Baseline', el: 'Υφιστάμενο', fr: 'Actuel' }, locale),
              widthPct: 27,
              render: (p) => <Pill tone={GRADE_TONE[p.gradeBaseline]}>{t('ui.gradeLabel')} {p.gradeBaseline}</Pill>,
            },
            {
              key: 'r',
              headerTr: pickLocaleText({ tr: 'Retrofitli', en: 'With retrofit', el: 'Με retrofit', fr: 'Avec retrofit' }, locale),
              widthPct: 27,
              render: (p) => <Pill tone={GRADE_TONE[p.gradeWithRetrofit]}>{t('ui.gradeLabel')} {p.gradeWithRetrofit}</Pill>,
            },
          ]}
          rows={cii.points}
          rowKey={(p) => String(p.year)}
          rowProvenance={() => prov}
          rowEvidence={(p) => ({
            titleTr: pickLocaleText(
              {
                tr: `${p.year} yılı CII derecelendirmesi`,
                en: `${p.year} CII rating`,
                el: `Αξιολόγηση CII έτους ${p.year}`,
                fr: `Notation CII ${p.year}`,
              },
              locale
            ),
            formulaTr: pickLocaleText(
              {
                tr: 'Gerekli CII = (1 − Z/100) × Referans CII · Elde edilen = (Yakıt × 3,206 × 10⁶) / (GT × Mesafe)',
                en: 'Required CII = (1 − Z/100) × Reference CII · Attained = (Fuel × 3.206 × 10⁶) / (GT × Distance)',
                el: 'Απαιτούμενο CII = (1 − Z/100) × Αναφορά CII · Επιτευχθέν = (Καύσιμο × 3,206 × 10⁶) / (GT × Απόσταση)',
                fr: 'CII requis = (1 − Z/100) × CII réf. · Atteint = (Carburant × 3,206 × 10⁶) / (GT × Distance)',
              },
              locale
            ),
            inputs: [
              {
                labelTr: pickLocaleText({ tr: 'Z azaltım faktörü', en: 'Z reduction factor', el: 'Συντελεστής μείωσης Z', fr: 'Facteur de réduction Z' }, locale),
                value: `${fmtPct(p.zFactorPct, 1)}${
                  p.zIsAssumption
                    ? pickLocaleText({ tr: ' (varsayım)', en: ' (assumption)', el: ' (παραδοχή)', fr: ' (hypothèse)' }, locale)
                    : pickLocaleText({ tr: ' (resmi)', en: ' (adopted)', el: ' (επίσημο)', fr: ' (officiel)' }, locale)
                }`,
              },
              {
                labelTr: pickLocaleText({ tr: 'Elde edilen (mevcut)', en: 'Attained (baseline)', el: 'Επιτευχθέν (υφιστάμενο)', fr: 'Atteint (actuel)' }, locale),
                value: fmtNum(p.attainedBaseline, 2),
              },
              {
                labelTr: pickLocaleText({ tr: 'Elde edilen (retrofitli)', en: 'Attained (retrofit)', el: 'Επιτευχθέν (retrofit)', fr: 'Atteint (retrofit)' }, locale),
                value: fmtNum(p.attainedWithRetrofit, 2),
              },
            ],
            resultLabelTr: pickLocaleText({ tr: 'Derece (mevcut → retrofitli)', en: 'Rating (baseline → retrofit)', el: 'Βαθμίδα (υφιστάμενο → retrofit)', fr: 'Note (actuel → retrofit)' }, locale),
            resultValue: `${p.gradeBaseline} → ${p.gradeWithRetrofit}`,
          })}
        />
        <Note>{t('ui.ciiImoFootnote')}</Note>
      </Section>
    </ScreenRoot>
  );
};
