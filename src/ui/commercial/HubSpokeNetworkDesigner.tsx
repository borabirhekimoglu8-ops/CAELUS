import React, { useMemo, useState } from 'react';
import { useCaelus } from '../../platform/CaelusContext';
import type { CalcEvidence } from '../../platform/types';
import { VERIFIED_MARITIME_PORTS, type MaritimePort } from '../../data/portsRegistry';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  Note,
  Pill,
  ScreenRoot,
  Section,
  SelectField,
  SliderField,
  fmtEur,
  fmtInt,
  fmtNum,
  fmtPct,
  fmtSignedEur,
} from '../primitives';
import {
  HUB_ASSUMPTION_NOTE_TR,
  evaluateHubSpokeNetwork,
  type NetworkLeg,
} from '../../engines/strategy/hubSpoke';
import { REL_REFERENCE, calcProv } from '../../screens/commercial/shared';
import { useI18n } from '../../i18n';

function pickDefaultPorts(originCode: string, destCode: string, feederCount: number): MaritimePort[] {
  const pool = [...VERIFIED_MARITIME_PORTS];
  const preferred: MaritimePort[] = [];
  const push = (p?: MaritimePort) => {
    if (p && !preferred.some((x) => x.unlocode === p.unlocode)) preferred.push(p);
  };
  push(pool.find((p) => p.unlocode === originCode));
  push(pool.find((p) => p.unlocode === destCode));
  // Ege ve Yakın Doğu Akdeniz limanlarını önceliklendir
  for (const p of pool.filter((x) => x.country === 'TR' || x.country === 'GR')) {
    if (preferred.length >= feederCount + 1) break;
    push(p);
  }
  for (const p of pool) {
    if (preferred.length >= feederCount + 1) break;
    push(p);
  }
  return preferred.slice(0, Math.max(3, feederCount + 1));
}

export const HubSpokeNetworkDesigner: React.FC = () => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const [feederCount, setFeederCount] = useState<number>(5);
  const [transferPenaltyMin, setTransferPenaltyMin] = useState<number>(35);
  const [demandPerPair, setDemandPerPair] = useState<number>(150);

  const networkPorts = useMemo(
    () => pickDefaultPorts(ctx.route.origin.unlocode, ctx.route.destination.unlocode, feederCount),
    [ctx.route.origin.unlocode, ctx.route.destination.unlocode, feederCount]
  );

  const [hubCode, setHubCode] = useState<string>(ctx.route.origin.unlocode);
  const effectiveHubCode = networkPorts.some((p) => p.unlocode === hubCode)
    ? hubCode
    : networkPorts[0].unlocode;

  const result = useMemo(
    () =>
      evaluateHubSpokeNetwork({
        ports: networkPorts,
        hubUnlocode: effectiveHubCode,
        speedKnots: ctx.params.speedKnots,
        turnaroundMinutes: ctx.evalBundle.optimization.turnaroundMinutes,
        transferPenaltyMinutes: transferPenaltyMin,
        fuelBurnKgPerHour: ctx.vessel ? ctx.vessel.fuelBurnKgPerHourAtService : 0,
        fuelPriceEurPerTon: ctx.params.fuelPriceEurPerTon,
        dailyFrequencyPerLink: ctx.evalBundle.optimization.recommendedDailyRoundTrips,
        demandPerPairPax: demandPerPair,
        vesselPaxCapacity: ctx.vessel ? ctx.vessel.paxCapacity : 0,
      }),
    [
      networkPorts,
      effectiveHubCode,
      ctx.params.speedKnots,
      ctx.params.fuelPriceEurPerTon,
      ctx.evalBundle.optimization.turnaroundMinutes,
      ctx.evalBundle.optimization.recommendedDailyRoundTrips,
      ctx.vessel,
      transferPenaltyMin,
      demandPerPair,
    ]
  );

  const prov = calcProv(ctx, 'Hub-and-Spoke Filo Ağı Modeli', REL_REFERENCE);

  const summaryEvidence: CalcEvidence = {
    titleTr: 'Aktarma merkezi (Hub) vs Direkt (Point-to-Point) karşılaştırması',
    formulaTr: 'Direkt hat sayısı = n(n−1)/2 · Hub-Spoke hat sayısı = n−1',
    inputs: [
      { labelTr: 'Ağdaki liman sayısı (n)', value: result.portCount },
      { labelTr: 'Seçili aktarma merkezi', value: `${result.hub.name} (${result.hub.unlocode})` },
      { labelTr: 'Servis hızı', value: ctx.params.speedKnots, unit: 'kn' },
      { labelTr: 'Yakıt fiyatı', value: ctx.params.fuelPriceEurPerTon, unit: '€/ton' },
      { labelTr: 'Aktarma bekleme cezası', value: transferPenaltyMin, unit: 'dk' },
    ],
    steps: [
      {
        labelTr: 'Direkt günlük yakıt',
        expression: `${result.direct.linkCount} hat · ${fmtNum(result.direct.dailyTotalNm, 0)} NM`,
        value: fmtEur(result.direct.dailyFuelCostEur),
      },
      {
        labelTr: 'Hub-Spoke günlük yakıt',
        expression: `${result.hubSpoke.linkCount} besleyici · ${fmtNum(result.hubSpoke.dailyTotalNm, 0)} NM`,
        value: fmtEur(result.hubSpoke.dailyFuelCostEur),
      },
    ],
    resultLabelTr: 'Günlük yakıt farkı',
    resultValue: `${fmtSignedEur(result.delta.dailyFuelCostEur)} (${fmtPct(result.fuelSavingPct, 1)} tasarruf)`,
    basisTr: HUB_ASSUMPTION_NOTE_TR,
  };

  // Basit yıldız SVG diyagramı (width 100%, 360x160 viewBox)
  const cx = 180;
  const cy = 80;
  const rx = 128;
  const ry = 56;

  const compareRows = [
    {
      id: 'links',
      label: 'Gereken hat sayısı',
      direct: fmtInt(result.direct.linkCount),
      hub: fmtInt(result.hubSpoke.linkCount),
      delta: `${result.delta.linkCount >= 0 ? '+' : ''}${result.delta.linkCount}`,
    },
    {
      id: 'vessels',
      label: 'Filo ihtiyacı (gemi-gün)',
      direct: fmtNum(result.direct.vesselDaysRequired, 2),
      hub: fmtNum(result.hubSpoke.vesselDaysRequired, 2),
      delta: `${result.delta.vesselDaysRequired >= 0 ? '+' : ''}${fmtNum(result.delta.vesselDaysRequired, 2)}`,
    },
    {
      id: 'nm',
      label: 'Günlük seyir (NM)',
      direct: fmtNum(result.direct.dailyTotalNm, 0),
      hub: fmtNum(result.hubSpoke.dailyTotalNm, 0),
      delta: `${result.delta.dailyTotalNm >= 0 ? '+' : ''}${fmtNum(result.delta.dailyTotalNm, 0)}`,
    },
    {
      id: 'fuel',
      label: 'Günlük yakıt (€)',
      direct: fmtEur(result.direct.dailyFuelCostEur),
      hub: fmtEur(result.hubSpoke.dailyFuelCostEur),
      delta: fmtSignedEur(result.delta.dailyFuelCostEur),
    },
    {
      id: 'load',
      label: 'Ortalama doluluk (%)',
      direct: fmtPct(result.direct.avgLoadFactorPct, 1),
      hub: fmtPct(result.hubSpoke.avgLoadFactorPct, 1),
      delta: `${result.delta.avgLoadFactorPct >= 0 ? '+' : ''}${fmtNum(result.delta.avgLoadFactorPct, 1)} puan`,
    },
    {
      id: 'travel',
      label: 'Ort. yolculuk süresi (dk)',
      direct: `${fmtInt(result.direct.avgTravelMinutes)} dk`,
      hub: `${fmtInt(result.hubSpoke.avgTravelMinutes)} dk`,
      delta: `${result.delta.avgTravelMinutes >= 0 ? '+' : ''}${result.delta.avgTravelMinutes} dk`,
    },
  ];

  return (
    <ScreenRoot testId="screen-hub">
      <Section
        title={t('ui.hubSpokeTitle')}
        subtitle="Yeni aktarma merkezi eklemenin tüm filo ağına etkisi (direkt ağa kıyasla)"
        right={<Pill tone={result.fuelSavingPct > 0 ? 'ok' : 'warn'}>%{fmtNum(result.linkReductionPct, 0)} {t('ui.fewerRoutesSuffix')}</Pill>}
      >
        <Note>{HUB_ASSUMPTION_NOTE_TR}</Note>
        <SelectField
          label="Aktarma merkezi (Hub) limanı"
          value={effectiveHubCode}
          options={networkPorts.map((p) => ({ value: p.unlocode, labelTr: `${p.name} (${p.unlocode})` }))}
          onChange={setHubCode}
        />
        <SliderField
          label="Besleyici (Feeder) liman sayısı"
          value={feederCount}
          min={2}
          max={8}
          step={1}
          unit="liman"
          onChange={setFeederCount}
        />
        <SliderField
          label="Aktarma bekleme cezası"
          value={transferPenaltyMin}
          min={15}
          max={90}
          step={5}
          unit="dk"
          onChange={setTransferPenaltyMin}
        />
        <SliderField
          label="Liman çifti başı günlük talep"
          value={demandPerPair}
          min={40}
          max={320}
          step={10}
          unit="yolcu"
          onChange={setDemandPerPair}
        />
      </Section>

      <Section title={t('ui.topologySummaryTitle')}>
        <div aria-live="polite" className="cx-stack-sm">
          <Kpis
            items={[
              {
                labelTr: 'Hat sayısı (Hub / Direkt)',
                value: `${result.hubSpoke.linkCount} / ${result.direct.linkCount}`,
                sub: `−${fmtPct(result.linkReductionPct, 0)} hat karmaşıklığı`,
              },
              {
                labelTr: 'Günlük yakıt farkı',
                value: fmtSignedEur(result.delta.dailyFuelCostEur),
                sub: `Tasarruf ${fmtPct(result.fuelSavingPct, 1)}`,
              },
              {
                labelTr: 'Filo ihtiyacı (Hub)',
                value: `${fmtNum(result.hubSpoke.vesselDaysRequired, 2)} gemi-gün`,
                sub: `Direkt: ${fmtNum(result.direct.vesselDaysRequired, 2)}`,
              },
              {
                labelTr: 'Ort. aktarma gecikmesi',
                value: `+${result.delta.avgTravelMinutes} dk`,
                sub: `Doluluk ${fmtPct(result.hubSpoke.avgLoadFactorPct, 1)}`,
              },
            ]}
          />

          <svg
            viewBox="0 0 360 160"
            className="cx-chart"
            role="img"
            aria-label={`${result.hub.name} aktarma merkezi ve ${result.spokes.length} besleyici liman ağı`}
            style={{ background: 'var(--cx-panel)', border: '1px solid var(--cx-line)', borderRadius: 8 }}
          >
            {result.spokes.map((s, idx) => {
              const angle = (idx / Math.max(1, result.spokes.length)) * Math.PI * 2 - Math.PI / 2;
              const x = cx + Math.cos(angle) * rx;
              const y = cy + Math.sin(angle) * ry;
              return (
                <g key={s.unlocode}>
                  <line x1={cx} y1={cy} x2={x} y2={y} stroke="#38BDF8" strokeOpacity="0.45" strokeWidth="1.4" />
                  <circle cx={x} cy={y} r="5" fill="#38BDF8" stroke="#070D19" strokeWidth="1" />
                  <text
                    x={x}
                    y={y + (y < cy ? -9 : 14)}
                    textAnchor="middle"
                    fontSize="8.5"
                    fill="#CBD5E1"
                  >
                    {s.unlocode}
                  </text>
                </g>
              );
            })}
            <circle cx={cx} cy={cy} r="10" fill="#6366F1" stroke="#38BDF8" strokeWidth="2" />
            <text x={cx} y={cy + 3} textAnchor="middle" fontSize="7.5" fontWeight="700" fill="#F8FAFC">
              {t('ui.labelHub')}
            </text>
            <text x={cx} y={cy + 21} textAnchor="middle" fontSize="8.5" fontWeight="600" fill="#F1F5F9">
              {result.hub.unlocode}
            </text>
          </svg>
          <FreshnessBadge provenance={prov} evidence={summaryEvidence} />
        </div>
      </Section>

      <Section title={t('ui.fleetNetworkEffectTitle')}>
        <DataTable
          testId="hub-compare-table"
          columns={[
            { key: 'm', headerTr: 'Metrik', widthPct: 37, render: (r) => r.label },
            { key: 'd', headerTr: 'Direkt', numeric: true, widthPct: 21, render: (r) => r.direct },
            { key: 'h', headerTr: 'Hub-Spoke', numeric: true, widthPct: 21, render: (r) => r.hub },
            { key: 'dl', headerTr: 'Fark (Δ)', numeric: true, widthPct: 21, render: (r) => r.delta },
          ]}
          rows={compareRows}
          rowKey={(r) => r.id}
          rowProvenance={() => prov}
          rowEvidence={() => summaryEvidence}
        />
      </Section>

      <Section title={t('ui.feederRoutesTitle')} subtitle={`${result.hub.name} merkezli ${result.legs.length} besleyici bacak`}>
        <DataTable<NetworkLeg>
          testId="hub-legs-table"
          columns={[
            { key: 'to', headerTr: 'Liman', widthPct: 36, render: (l) => `${l.to.name}` },
            { key: 'nm', headerTr: 'Mesafe', numeric: true, widthPct: 18, render: (l) => `${fmtNum(l.distanceNm, 1)} NM` },
            { key: 'load', headerTr: 'Doluluk', numeric: true, widthPct: 20, render: (l) => fmtPct(l.loadFactorPct, 0) },
            { key: 'fuel', headerTr: 'Gün. yakıt', numeric: true, widthPct: 26, render: (l) => fmtEur(l.dailyFuelCostEur) },
          ]}
          rows={result.legs}
          rowKey={(l) => l.id}
          rowProvenance={() => prov}
          rowEvidence={(l) => ({
            titleTr: `${l.from.unlocode} ↔ ${l.to.unlocode} besleyici hattı`,
            formulaTr: 'Günlük yakıt = (2 × Mesafe / Hız × Frekans) × Saatlik tüketim × Yakıt fiyatı',
            inputs: [
              { labelTr: 'Tek yön mesafe (kıyı faktörlü)', value: l.distanceNm, unit: 'NM' },
              { labelTr: 'Tek yön süre', value: `${Math.round(l.oneWayHours * 60)} dk` },
              { labelTr: 'Günlük yolcu akışı', value: fmtInt(l.dailyPaxFlow) },
            ],
            resultLabelTr: 'Günlük yakıt maliyeti',
            resultValue: fmtEur(l.dailyFuelCostEur),
          })}
        />
      </Section>
    </ScreenRoot>
  );
};
