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

const GRADE_TONE: Record<CiiGrade, 'ok' | 'info' | 'warn' | 'risk'> = {
  A: 'ok',
  B: 'ok',
  C: 'info',
  D: 'warn',
  E: 'risk',
};

export const CompoundShockPanel: React.FC = () => {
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

  // CII parametreleri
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

  const prov = modelProvenance('Bileşik Şok (N=5.000) ve CII 2026–2035', now, 65);

  const mcEvidence: CalcEvidence = {
    titleTr: 'Tohumlu Monte Carlo stres dağılımı (N=5.000)',
    formulaTr: 'Marj_i = Gelir·(1+Δdoluluk)·(1−iptal) − Yakıt·(1+Δyakıt)·(1+Δkur) − Sabit gider',
    inputs: [
      { labelTr: 'Benzetim sayısı / tohum', value: `${mc.iterations} / #${mc.seed}` },
      { labelTr: 'Ortalama şoklar (yakıt/doluluk/kur/iptal)', value: `+${fuelShockPct}% / ${loadShockPct}% / +${fxShockPct}% / %${weatherCancelPct}` },
      { labelTr: 'Volatilite (σ)', value: fmtPct(volatilityPct, 0) },
      { labelTr: 'P10 / P50 / P90', value: `${fmtEur(mc.p10Eur)} / ${fmtEur(mc.p50Eur)} / ${fmtEur(mc.p90Eur)}` },
    ],
    resultLabelTr: 'Yıllık zarar olasılığı',
    resultValue: fmtPct(mc.lossProbabilityPct, 1),
    basisTr: SHOCK_ASSUMPTION_NOTE_TR,
  };

  const maxBinPct = Math.max(1, ...mc.bins.map((b) => b.pct));

  return (
    <ScreenRoot testId="screen-shock">
      <Section
        title="Bileşik şok ve Monte Carlo (P10 / P50 / P90)"
        subtitle="Eşzamanlı yakıt, doluluk, kur ve hava iptali risk dağılımı (5.000 deterministik koşu)"
        right={<Pill tone={mc.lossProbabilityPct > 15 ? 'risk' : mc.lossProbabilityPct > 5 ? 'warn' : 'ok'}>Zarar olasılığı {fmtPct(mc.lossProbabilityPct, 1)}</Pill>}
      >
        <Note>{SHOCK_ASSUMPTION_NOTE_TR}</Note>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <SliderField label="Yakıt şoku" value={fuelShockPct} min={-15} max={50} unit="%" onChange={setFuelShockPct} />
          <SliderField label="Doluluk şoku" value={loadShockPct} min={-35} max={15} unit="%" onChange={setLoadShockPct} />
          <SliderField label="Kur şoku" value={fxShockPct} min={-10} max={30} unit="%" onChange={setFxShockPct} />
          <SliderField label="Hava iptal oranı" value={weatherCancelPct} min={0} max={25} unit="%" onChange={setWeatherCancelPct} />
        </div>
        <SliderField label="Piyasa oynaklığı (σ)" value={volatilityPct} min={0} max={30} unit="%" onChange={setVolatilityPct} />

        <div aria-live="polite" className="cx-stack-sm">
          <Kpis
            items={[
              { labelTr: 'P10 (Kötü senaryo)', value: fmtEur(mc.p10Eur) },
              { labelTr: 'P50 (Medyan)', value: fmtEur(mc.p50Eur), sub: `Baz: ${fmtEur(mc.baseAnnualMarginEur)}` },
              { labelTr: 'P90 (İyi senaryo)', value: fmtEur(mc.p90Eur) },
              { labelTr: 'Zarar olasılığı', value: fmtPct(mc.lossProbabilityPct, 1) },
            ]}
          />

          <svg
            viewBox="0 0 360 100"
            className="cx-chart"
            role="img"
            aria-label="Monte Carlo yıllık net marj dağılım histogramı"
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
            <text x="12" y="95" fontSize="8" fill="#a9b0b5">P10: {fmtEur(mc.p10Eur)}</text>
            <text x="145" y="95" fontSize="8" fill="#e5ce9f">P50: {fmtEur(mc.p50Eur)}</text>
            <text x="260" y="95" fontSize="8" fill="#4f9d7a">P90: {fmtEur(mc.p90Eur)}</text>
          </svg>
          <FreshnessBadge provenance={prov} evidence={mcEvidence} />
        </div>
      </Section>

      <Section
        title="2026–2035 IMO CII yörüngesi ve retrofit"
        subtitle="MARPOL Ek VI Kural 28 — karbon yoğunluğu derecesi (A–E)"
        right={
          <Pill tone={cii.mandatoryByMarpol ? 'info' : 'warn'}>
            {cii.mandatoryByMarpol ? 'Zorunlu (≥5.000 GT)' : 'Muaf (<5.000 GT · göstergesel)'}
          </Pill>
        }
      >
        {!cii.mandatoryByMarpol ? (
          <Note>
            Seçili gemi ({ciiGtInput} GT) 5.000 GT altındadır; MARPOL Ek VI Kural 28 uyarınca yasal CII
            derecelendirmesinden muaftır. Aşağıdaki tablo göstergeseldir — büyük tonaj simülasyonu için GT değerini artırabilirsiniz.
          </Note>
        ) : null}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <NumberField label="Hesap tonajı (GT)" value={ciiGtInput} min={400} max={100000} step={500} onChange={setCiiGtInput} />
          <NumberField label="Retrofit tasarruf (%)" value={retrofitSavingPct} min={0} max={35} step={1} onChange={setRetrofitSavingPct} />
          <NumberField label="Retrofit yılı" value={retrofitYear} min={2026} max={2035} step={1} onChange={setRetrofitYear} />
          <NumberField label="Retrofit maliyeti (€)" value={retrofitCapexEur} min={0} step={25000} onChange={setRetrofitCapexEur} />
        </div>
        <Kpis
          items={[
            { labelTr: 'Referans CII çizgisi', value: `${fmtNum(cii.referenceCii, 1)} g/GT·NM` },
            {
              labelTr: 'Retrofit yıllık yakıt tasarrufu',
              value: fmtEur(cii.retrofitAnnualFuelSavingEur),
              sub: cii.retrofitPaybackCalendarYear
                ? `Geri ödeme yılı: ${cii.retrofitPaybackCalendarYear} (${cii.retrofitSimplePaybackYears ?? '—'} yıl)`
                : cii.retrofitSimplePaybackYears
                  ? `Basit süre: ${cii.retrofitSimplePaybackYears} yıl`
                  : '—',
            },
            {
              labelTr: 'Retrofit NBD (NPV %10)',
              value: fmtEur(cii.retrofitNpvEur),
              sub: cii.retrofitIrrPct !== null ? `İç verim: ${fmtPct(cii.retrofitIrrPct, 1)}` : 'Ufuk içi başa-baş yok',
            },
          ]}
        />
        <DataTable<CiiYearPoint>
          testId="cii-trajectory-table"
          columns={[
            { key: 'y', headerTr: 'Yıl', widthPct: 18, render: (p) => `${p.year}${p.zIsAssumption ? '*' : ''}` },
            { key: 'req', headerTr: 'Gerekli CII', numeric: true, widthPct: 28, render: (p) => fmtNum(p.requiredCii, 1) },
            {
              key: 'b',
              headerTr: 'Mevcut',
              widthPct: 27,
              render: (p) => <Pill tone={GRADE_TONE[p.gradeBaseline]}>Derece {p.gradeBaseline}</Pill>,
            },
            {
              key: 'r',
              headerTr: 'Retrofitli',
              widthPct: 27,
              render: (p) => <Pill tone={GRADE_TONE[p.gradeWithRetrofit]}>Derece {p.gradeWithRetrofit}</Pill>,
            },
          ]}
          rows={cii.points}
          rowKey={(p) => String(p.year)}
          rowProvenance={() => prov}
          rowEvidence={(p) => ({
            titleTr: `${p.year} yılı CII derecelendirmesi`,
            formulaTr: 'Gerekli CII = (1 − Z/100) × Referans CII · Elde edilen = (Yakıt × 3,206 × 10⁶) / (GT × Mesafe)',
            inputs: [
              { labelTr: 'Z azaltım faktörü', value: `%${p.zFactorPct}${p.zIsAssumption ? ' (varsayım)' : ' (resmi)'}` },
              { labelTr: 'Elde edilen (mevcut)', value: fmtNum(p.attainedBaseline, 2) },
              { labelTr: 'Elde edilen (retrofitli)', value: fmtNum(p.attainedWithRetrofit, 2) },
            ],
            resultLabelTr: 'Derece (mevcut → retrofitli)',
            resultValue: `${p.gradeBaseline} → ${p.gradeWithRetrofit}`,
          })}
        />
        <Note>* 2026 (%11, MEPC.338(76)) ve 2027–2030 (%13,625–%21,5, MEPC.400(83)) resmi IMO Z oranlarıdır; 2031–2035 yıllık +2,625 puan uzatım varsayımıdır.</Note>
      </Section>
    </ScreenRoot>
  );
};
