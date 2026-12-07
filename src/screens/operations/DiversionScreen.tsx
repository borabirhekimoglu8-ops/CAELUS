import React, { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { useCaelus } from '../../platform/CaelusContext';
import {
  DataTable,
  FreshnessBadge,
  fmtEur,
  Kpis,
  NumberField,
  Note,
  Pill,
  ScreenRoot,
  Section,
  Segmented,
  SliderField,
} from '../../ui/primitives';
import { VERIFIED_MARITIME_PORTS } from '../../data/portsRegistry';
import {
  CRISIS_LABELS_TR,
  evaluateDiversion,
  positionAlong,
  SCORE_WEIGHTS,
  type CandidatePort,
  type CrisisType,
  type DiversionResult,
} from '../../engines/operations/diversion';
import type { CalcEvidence } from '../../platform/types';
import { calcProvenance, CheckField, FormGrid, opsVesselOf } from './shared';
import { n0, n1, n2 } from './scenarios';

const CRISIS_OPTIONS = (Object.keys(CRISIS_LABELS_TR) as CrisisType[]).map((k) => ({
  value: k,
  labelTr: CRISIS_LABELS_TR[k],
}));

export function candidateEvidence(c: CandidatePort, res: DiversionResult): CalcEvidence {
  const s = c.score;
  const i = res.input;
  return {
    titleTr: `${c.port.name} — skor hesabı`,
    formulaTr: `Skor = ${SCORE_WEIGHTS.distance}×(1 − mesafe/menzil) + ${SCORE_WEIGHTS.depth}×min(1, derinlik payı/gerekli) + ${SCORE_WEIGHTS.size}×min(1, boy payı/gemi boyu) + ${SCORE_WEIGHTS.customs}×(24 saat gümrük)`,
    inputs: [
      { labelTr: 'Konumdan mesafe', value: Number(c.distanceFromPositionNm.toFixed(1)), unit: 'NM' },
      { labelTr: 'Menzil', value: i.maxRangeNm, unit: 'NM' },
      { labelTr: 'Gerekli derinlik (draft + emniyet payı)', value: Number(c.requiredDepthM.toFixed(2)), unit: 'm' },
      { labelTr: 'Derinlik payı', value: Number(c.depthMarginM.toFixed(2)), unit: 'm' },
      { labelTr: 'Boy payı', value: Number(c.loaMarginM.toFixed(1)), unit: 'm' },
    ],
    steps: [
      { labelTr: 'Mesafe puanı', expression: `${SCORE_WEIGHTS.distance} × (1 − ${n1(c.distanceFromPositionNm)}/${n1(i.maxRangeNm)})`, value: n1(s.distance) },
      { labelTr: 'Derinlik puanı', expression: `${SCORE_WEIGHTS.depth} × min(1, pay/gerekli)`, value: n1(s.depth) },
      { labelTr: 'Boy puanı', expression: `${SCORE_WEIGHTS.size} × min(1, pay/boy)`, value: n1(s.size) },
      { labelTr: 'Gümrük puanı', expression: c.port.customs24h ? '24 saat hizmet var' : '24 saat hizmet yok', value: n1(s.customs) },
      { labelTr: 'Ek mesafe', expression: 'alternatif − planlanan varış', value: `${n1(c.extraNm)} NM` },
      { labelTr: 'Ek yakıt', expression: 'ek mesafe / hız × saatlik tüketim', value: `${n0(c.extraFuelKg)} kg` },
    ],
    resultLabelTr: 'Toplam skor (0–100)',
    resultValue: n1(s.total),
    basisTr:
      'Mesafeler kuş uçuşudur (kara geçişi denetlenmez); liman derinlik/boy verisi depodaki doğrulanmış liman kaydındandır. Ağırlıklar CAELUS varsayımıdır.',
  };
}

export const DiversionScreen: React.FC = () => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const now = ctx.now();
  const vessel = opsVesselOf(ctx);
  const origin = ctx.originPort ?? ctx.route?.origin ?? VERIFIED_MARITIME_PORTS[0];
  const destination = ctx.destinationPort ?? ctx.route?.destination ?? VERIFIED_MARITIME_PORTS[1];

  const [crisis, setCrisis] = useState<CrisisType>('closure');
  const [progress, setProgress] = useState(50);
  const [stormFactor, setStormFactor] = useState(60);
  const [maxRange, setMaxRange] = useState(120);
  const [ukc, setUkc] = useState(ctx.evalBundle?.safety?.requiredMinUkcMeters ?? 1.2);
  const [customs24h, setCustoms24h] = useState(false);
  const [schengen, setSchengen] = useState(false);
  const [fuelTon, setFuelTon] = useState(20);
  const [reserve, setReserve] = useState(20);
  const [showAll, setShowAll] = useState(false);

  const position = useMemo(() => positionAlong(origin, destination, progress), [origin, destination, progress]);

  const res = useMemo(
    () =>
      evaluateDiversion({
        crisis,
        affectedUnlocode: destination.unlocode,
        position,
        plannedDestination: destination,
        vessel: {
          loaMeters: vessel.vessel.loaMeters,
          draftMeters: vessel.vessel.draftMeters,
          fuelBurnKgPerHourAtService: vessel.vessel.fuelBurnKgPerHourAtService,
        },
        ukcMeters: ukc,
        speedKnots: ctx.params.speedKnots,
        stormSpeedFactor: stormFactor / 100,
        fuelPriceEurPerTon: ctx.params.fuelPriceEurPerTon,
        requireCustoms24h: customs24h,
        requireSchengenGate: schengen,
        maxRangeNm: maxRange,
        remainingFuelTon: fuelTon,
        fuelReservePct: reserve,
        ports: VERIFIED_MARITIME_PORTS,
      }),
    [crisis, destination, position, vessel, ukc, ctx.params.speedKnots, ctx.params.fuelPriceEurPerTon, stormFactor, customs24h, schengen, maxRange, fuelTon, reserve]
  );

  const provenance = calcProvenance('CAELUS alternatif liman skoru', now, 72);
  const best = res.ranked[0];
  const top = res.ranked.slice(0, 5);
  const eliminated = showAll ? res.eliminated : res.eliminated.slice(0, 8);

  return (
    <ScreenRoot testId="screen-diversion">
      <Section
        title={t('screens.diversion.title')}
        subtitle={`${origin.name} → ${destination.name} · ${vessel.labelTr}`}
      >
        {vessel.isDefault ? <Note>{t('screens.diversion.defaultVesselBanner')}</Note> : null}
        <Segmented<CrisisType> label="Kriz tipi" value={crisis} options={CRISIS_OPTIONS} onChange={setCrisis} />
        <Note>
          {t('screens.diversion.affectedPort', { port: destination.name, code: destination.unlocode })}
        </Note>
        <FormGrid>
          <SliderField label="Gemi konumu (rota boyunca)" value={progress} min={0} max={100} unit="%" onChange={setProgress} />
          <NumberField label="Azami sapma menzili (NM)" value={maxRange} min={10} max={1000} onChange={setMaxRange} />
          <NumberField label="Emniyet payı (m)" value={ukc} min={0} max={5} step={0.1} onChange={setUkc} />
          {crisis === 'storm' ? (
            <SliderField label="Fırtınada hız çarpanı" value={stormFactor} min={20} max={100} unit="%" onChange={setStormFactor} />
          ) : (
            <div />
          )}
          {crisis === 'bunkering' ? (
            <>
              <NumberField label="Kalan yakıt (ton)" value={fuelTon} min={0} max={5000} onChange={setFuelTon} />
              <NumberField label="Yedek yakıt payı (%)" value={reserve} min={0} max={90} onChange={setReserve} />
            </>
          ) : null}
        </FormGrid>
        <CheckField label="24 saat gümrük zorunlu" checked={customs24h} onChange={setCustoms24h} testId="div-customs" />
        <CheckField label="Schengen kapısı zorunlu" checked={schengen} onChange={setSchengen} testId="div-schengen" />
      </Section>

      <div className="cx-stack-sm" aria-live="polite" data-testid="diversion-result">
        <Kpis
          items={[
            { labelTr: 'Planlanan varışa kalan', value: `${n0(res.plannedRemainingNm)} NM` },
            { labelTr: 'Uygun alternatif', value: n0(res.ranked.length) },
            { labelTr: 'Elenen liman', value: n0(res.eliminated.length) },
          ]}
        />
        {best ? (
          <div data-testid="diversion-best">
            <Pill tone="ok">{t('screens.diversion.recommendationBadge')}</Pill>{' '}
            <strong>
              {best.port.name} ({best.port.unlocode})
            </strong>{' '}
            <span className="cx-note cx-num">
              {t('screens.diversion.candidateMeta', {
                score: n1(best.score.total),
                extraNm: n1(best.extraNm),
                extraMin: n0(best.extraMin),
                extraFuel: fmtEur(best.extraFuelEur),
              })}
            </span>
          </div>
        ) : (
          <div role="alert" data-testid="diversion-none">
            <Pill tone="risk">{t('screens.diversion.noCandidateTitle')}</Pill>{' '}
            <span className="cx-note">{t('screens.diversion.noCandidateBody')}</span>
          </div>
        )}
        <FreshnessBadge provenance={provenance} />
      </div>

      <Section title={t('screens.diversion.rankedTitle')} subtitle="En iyi 5 liman — skor 0–100">
        {top.length === 0 ? (
          <Note>{t('screens.diversion.noCandidates')}</Note>
        ) : (
          <DataTable<CandidatePort>
            testId="diversion-table"
            caption="Alternatif limanlar"
            rows={top}
            rowKey={(c) => c.port.unlocode}
            rowProvenance={() => provenance}
            rowEvidence={(c) => candidateEvidence(c, res)}
            columns={[
              {
                key: 'p',
                headerTr: 'Liman',
                widthPct: 40,
                render: (c) => (
                  <div style={{ overflowWrap: 'anywhere' }}>
                    <strong>{c.port.name}</strong>
                    <div className="cx-note">{c.port.country} · {c.port.unlocode}</div>
                  </div>
                ),
              },
              { key: 's', headerTr: 'Skor', numeric: true, widthPct: 16, render: (c) => <span className="cx-num">{n1(c.score.total)}</span> },
              {
                key: 'e',
                headerTr: 'Ek süre',
                numeric: true,
                widthPct: 20,
                render: (c) => <span className="cx-num">{t('screens.diversion.minutesUnit', { min: n0(c.extraMin) })}</span>,
              },
              {
                key: 'f',
                headerTr: 'Ek yakıt',
                numeric: true,
                widthPct: 24,
                render: (c) => <span className="cx-num">{fmtEur(c.extraFuelEur)}</span>,
              },
            ]}
          />
        )}
      </Section>

      <Section title={t('screens.diversion.rejectedTitle')} subtitle={`${res.eliminated.length} liman elendi — en yakın olanlar önce`}>
        <ul data-testid="eliminated-list" style={{ margin: 0, paddingLeft: 18, overflowWrap: 'anywhere' }}>
          {eliminated.map((e) => (
            <li key={e.port.unlocode}>
              <strong>{e.port.name}</strong>{' '}
              <span className="cx-note">
                ({e.port.unlocode} · {t('screens.diversion.distanceNmUnit', { nm: n1(e.distanceFromPositionNm) })})
              </span>
              <div className="cx-note">{e.reasonsTr.join(' · ')}</div>
            </li>
          ))}
        </ul>
        {res.eliminated.length > 8 ? (
          <div className="cx-row">
            <button type="button" className="cx-btn" data-testid="toggle-eliminated" onClick={() => setShowAll((v) => !v)}>
              {showAll ? 'Daha az göster' : `Tümünü göster (${res.eliminated.length})`}
            </button>
          </div>
        ) : null}
        <Note>
          {t('screens.diversion.depthFootnote', { reqDepth: n2(res.requiredDepthM) })}
        </Note>
      </Section>
    </ScreenRoot>
  );
};
