import React, { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { useCaelus } from '../../platform/CaelusContext';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  NumberField,
  Note,
  Pill,
  ScreenRoot,
  Section,
} from '../../ui/primitives';
import {
  buildConflictFreeSchedule,
  fmtClock,
  parseClock,
  type BerthOccupancy,
  type PortProof,
  type ScheduleResult,
} from '../../engines/operations/schedule';
import type { CalcEvidence } from '../../platform/types';
import { calcProvenance, FormGrid, TimeField } from './shared';
import { defaultTurnaroundParams, n0, n1, runTurnaround } from './scenarios';

const portName = (side: 'A' | 'B', a: string, b: string): string => (side === 'A' ? a : b);

function GanttSvg({
  res,
  names,
  shipTagPrefix,
}: {
  res: ScheduleResult;
  names: { A: string; B: string };
  shipTagPrefix: string;
}): React.ReactElement {
  const t0 = res.input.serviceWindowStartMin - res.dwellMin;
  const t1 = Math.max(
    res.input.serviceWindowEndMin + res.input.oneWayMin + res.dwellMin,
    ...res.occupancies.map((o) => o.endMin)
  );
  const W = 600;
  const rowH = 34;
  const left = 4;
  const scale = (m: number) => left + ((m - t0) / Math.max(1, t1 - t0)) * (W - left - 4);
  const ports: ('A' | 'B')[] = ['A', 'B'];
  const ticks: number[] = [];
  for (let m = Math.ceil(t0 / 180) * 180; m <= t1; m += 180) ticks.push(m);
  const H = 2 * rowH + 28;
  return (
    <svg
      className="cx-chart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Rıhtım işgali zaman çizelgesi: ${names.A} ve ${names.B}`}
      data-testid="schedule-gantt"
      preserveAspectRatio="xMidYMid meet"
    >
      {ports.map((side, row) => {
        const y = 4 + row * rowH;
        return (
          <g key={side}>
            <rect x={left} y={y} width={W - left - 4} height={rowH - 6} fill="none" stroke="var(--cx-line)" />
            {res.occupancies
              .filter((o) => o.port === side)
              .map((o: BerthOccupancy, i) => (
                <g key={`${o.ship}-${o.startMin}-${i}`}>
                  <rect
                    x={scale(o.startMin)}
                    y={y + 3}
                    width={Math.max(2, scale(o.endMin) - scale(o.startMin))}
                    height={rowH - 12}
                    rx={2}
                    fill="var(--cx-sapphire)"
                    opacity={0.25 + 0.2 * (o.ship % 3)}
                    stroke="var(--cx-sapphire)"
                    strokeWidth={0.6}
                  />
                  <text
                    x={scale(o.startMin) + 3}
                    y={y + rowH / 2 + 1}
                    fontSize={9}
                    fill="var(--cx-text)"
                  >
                    {shipTagPrefix}
                    {o.ship + 1}
                  </text>
                </g>
              ))}
          </g>
        );
      })}
      {ticks.map((m) => (
        <text key={m} x={scale(m)} y={H - 6} fontSize={9} textAnchor="middle" fill="var(--cx-muted)">
          {fmtClock(m).slice(0, 5)}
        </text>
      ))}
    </svg>
  );
}

export const ScheduleScreen: React.FC = () => {
  const { t: tr } = useI18n();
  const ctx = useCaelus();
  const now = ctx.now();
  const turnDefault = useMemo(
    () =>
      Math.round(
        ctx.evalBundle?.optimization?.turnaroundMinutes ??
          runTurnaround(ctx, defaultTurnaroundParams(ctx)).result.turnaroundMin
      ),
    [ctx]
  );
  const oneWayDefault = Math.round(
    ctx.evalBundle?.optimization?.oneWayDurationMinutes ??
      ((ctx.route?.totalDistanceNm ?? 15) / Math.max(1, ctx.params.speedKnots)) * 60
  );

  const [ships, setShips] = useState(3);
  const [oneWay, setOneWay] = useState(oneWayDefault);
  const [turn, setTurn] = useState(turnDefault);

  useEffect(() => {
    setOneWay(oneWayDefault);
    setTurn(turnDefault);
  }, [ctx.route?.origin.unlocode, ctx.route?.destination.unlocode, ctx.vessel?.imo, oneWayDefault, turnDefault]);
  const [slot, setSlot] = useState(30);
  const [gap, setGap] = useState(10);
  const [firstDep, setFirstDep] = useState('07:00');
  const [winStart, setWinStart] = useState('06:00');
  const [winEnd, setWinEnd] = useState('23:00');
  const [headway, setHeadway] = useState(0);

  const names = {
    A: ctx.originPort?.name ?? 'Liman A',
    B: ctx.destinationPort?.name ?? 'Liman B',
  };

  const res = useMemo(
    () =>
      buildConflictFreeSchedule({
        ships,
        oneWayMin: oneWay,
        turnaroundMin: turn,
        berthSlotMin: slot,
        safetyGapMin: gap,
        firstDepartureMin: parseClock(firstDep) ?? 420,
        serviceWindowStartMin: parseClock(winStart) ?? 360,
        serviceWindowEndMin: parseClock(winEnd) ?? 1380,
        targetHeadwayMin: headway > 0 ? headway : null,
      }),
    [ships, oneWay, turn, slot, gap, firstDep, winStart, winEnd, headway]
  );

  const provenance = calcProvenance('CAELUS tarife çözücüsü (rıhtım işgali kontrolü)', now, 75);
  const minGap = res.proof.reduce<number | null>(
    (m, p) => (p.minGapMin === null ? m : m === null ? p.minGapMin : Math.min(m, p.minGapMin)),
    null
  );

  const proofEvidence: CalcEvidence = {
    titleTr: 'Çakışma yok kanıtı',
    formulaTr:
      'İki işgal [a₁,a₂) ve [b₁,b₂) çakışır ⇔ a₁ < b₂ + güvenlik aralığı ve b₁ < a₂ + güvenlik aralığı · Kontrol edilen çift sayısı = n·(n−1)/2',
    inputs: [
      { labelTr: 'Gemi sayısı', value: res.input.ships },
      { labelTr: 'Bekleme (kalış) süresi', value: res.dwellMin, unit: 'dk' },
      { labelTr: 'Güvenlik aralığı', value: res.input.safetyGapMin, unit: 'dk' },
    ],
    steps: res.proof.map((p) => ({
      labelTr: `${portName(p.port, names.A, names.B)} rıhtımı`,
      expression: `${p.occupancyCount} işgal → ${p.pairsChecked} çift`,
      value: `${p.conflicts} çakışma`,
    })),
    resultLabelTr: 'Toplam çakışma',
    resultValue: `${res.conflicts.length} (${n0(res.totalPairsChecked)} çift kontrol edildi)`,
    basisTr: 'Her çift tek tek karşılaştırılır; sonuç saf hesaptır, aynı girdi aynı tarifeyi verir.',
  };

  const shipEvidence = (s: ScheduleResult['ships'][number]): CalcEvidence => ({
    titleTr: `Gemi ${s.ship + 1} — kalkış yerleşimi`,
    formulaTr:
      'Yerleşen kalkış = planlanan kalkış + k · k = diğer gemilerle çakışmayan ilk dakika (en çok bir tam çevrim)',
    inputs: [
      { labelTr: 'Planlanan kalkış', value: fmtClock(s.nominalDepartureMin) },
      { labelTr: 'Gemiler arası aralık', value: res.headwayMin, unit: 'dk' },
      { labelTr: 'Çevrim süresi', value: res.cycleMin, unit: 'dk' },
    ],
    resultLabelTr: 'Yerleşen kalkış',
    resultValue: `${fmtClock(s.departureMin)} (kaydırma ${s.shiftMin} dk)`,
    basisTr: 'Gemiler sırayla yerleştirilir; önceki gemilerin rıhtım işgali sabit kabul edilir.',
  });

  const portEvidence = (p: PortProof): CalcEvidence => ({
    titleTr: `${portName(p.port, names.A, names.B)} rıhtımı — kontrol`,
    formulaTr: 'Çift sayısı = n·(n−1)/2 · en küçük boşluk = ardışık işgaller arası en küçük fark',
    inputs: [
      { labelTr: 'İşgal sayısı n', value: p.occupancyCount },
      { labelTr: 'Güvenlik aralığı', value: res.input.safetyGapMin, unit: 'dk' },
    ],
    resultLabelTr: 'Çakışma',
    resultValue: `${p.conflicts} · en küçük boşluk ${p.minGapMin === null ? '—' : `${p.minGapMin} dk`}`,
  });

  const shownTrips = res.trips.slice(0, 12);

  return (
    <ScreenRoot testId="screen-schedule">
      <Section
        title={tr('screens.schedule.title')}
        subtitle={`${names.A} ↔ ${names.B} · her limanda tek rıhtım`}
      >
        <Note>{tr('screens.schedule.assumptionsNote')}</Note>
        <FormGrid>
          <NumberField label="Gemi sayısı" value={ships} min={1} max={8} onChange={(v) => setShips(Math.max(1, Math.round(v) || 1))} />
          <NumberField label="Tek yön süresi (dk)" value={oneWay} min={5} max={600} onChange={setOneWay} />
          <NumberField label="Dönüş süresi (dk)" value={turn} min={5} max={240} onChange={setTurn} />
          <NumberField label="Rıhtım slotu (dk)" value={slot} min={0} max={240} onChange={setSlot} />
          <NumberField label="Güvenlik aralığı (dk)" value={gap} min={0} max={120} onChange={setGap} />
          <NumberField label="Hedef aralık (dk, 0 = otomatik)" value={headway} min={0} max={600} onChange={setHeadway} />
          <TimeField label="İlk kalkış" value={firstDep} onChange={setFirstDep} testId="sched-first" />
          <TimeField label="Hizmet başlangıcı" value={winStart} onChange={setWinStart} />
          <TimeField label="Hizmet bitişi" value={winEnd} onChange={setWinEnd} />
        </FormGrid>
      </Section>

      <div className="cx-stack-sm" aria-live="polite" data-testid="schedule-result">
        {res.conflictFree ? (
          <div data-testid="no-conflict">
            <Pill tone="ok">{tr('screens.schedule.noConflictTitle')}</Pill>{' '}
            <span className="cx-note">
              {tr('screens.schedule.checkedPairs', { count: n0(res.totalPairsChecked) })}
              {minGap !== null ? `; en küçük boşluk ${n0(minGap)} dk (güvenlik aralığı ${n0(res.input.safetyGapMin)} dk)` : ''}.
            </span>
          </div>
        ) : (
          <div role="alert" data-testid="has-conflict">
            <Pill tone="risk">{tr('screens.schedule.conflictTitle', { count: res.conflicts.length })}</Pill>{' '}
            <span className="cx-note">
              {res.infeasibleShips.length > 0
                ? `Gemi ${res.infeasibleShips.map((s) => s + 1).join(', ')} için çakışmasız yer bulunamadı; gemi sayısını azaltın ya da dönüş süresini kısaltın.`
                : 'Çakışma giderilemedi.'}
            </span>
          </div>
        )}
        <Kpis
          items={[
            { labelTr: 'Ham tarifede çakışma', value: n0(res.rawConflicts) },
            { labelTr: 'Toplam kaydırma', value: `${n0(res.totalShiftMin)} dk` },
            { labelTr: 'Sefer sayısı', value: n0(res.trips.length), sub: `aralık ≈ ${n1(res.headwayMin)} dk` },
          ]}
        />
        <FreshnessBadge provenance={provenance} evidence={proofEvidence} />
      </div>

      <Section title={tr('screens.schedule.berthOccupancyTitle')} subtitle="Üstte ilk liman, altta ikinci liman; G1, G2… gemiler.">
        <GanttSvg res={res} names={names} shipTagPrefix={tr('screens.schedule.shipTagPrefix')} />
      </Section>

      <Section title={tr('screens.schedule.departuresPerVesselTitle')}>
        <DataTable<ScheduleResult['ships'][number]>
          testId="schedule-ships"
          caption="Gemi kalkışları"
          rows={res.ships}
          rowKey={(s) => `ship-${s.ship}`}
          rowProvenance={() => provenance}
          rowEvidence={shipEvidence}
          columns={[
            { key: 'g', headerTr: 'Gemi', widthPct: 22, render: (s) => `Gemi ${s.ship + 1}` },
            { key: 'n', headerTr: 'Planlanan', numeric: true, widthPct: 26, render: (s) => <span className="cx-num">{fmtClock(s.nominalDepartureMin)}</span> },
            { key: 'p', headerTr: 'Yerleşen', numeric: true, widthPct: 26, render: (s) => <span className="cx-num">{fmtClock(s.departureMin)}</span> },
            { key: 's', headerTr: 'Kaydırma', numeric: true, widthPct: 26, render: (s) => <span className="cx-num">{tr('screens.schedule.minutesUnit', { min: n0(s.shiftMin) })}</span> },
          ]}
        />
      </Section>

      <Section title={tr('screens.schedule.berthCheckTitle')}>
        <DataTable<PortProof>
          testId="schedule-proof"
          caption="Rıhtım kontrolü"
          rows={res.proof}
          rowKey={(p) => `proof-${p.port}`}
          rowProvenance={() => provenance}
          rowEvidence={portEvidence}
          columns={[
            { key: 'p', headerTr: 'Rıhtım', widthPct: 34, render: (p) => <span style={{ overflowWrap: 'anywhere' }}>{portName(p.port, names.A, names.B)}</span> },
            { key: 'o', headerTr: 'İşgal', numeric: true, widthPct: 18, render: (p) => <span className="cx-num">{p.occupancyCount}</span> },
            { key: 'c', headerTr: 'Çakışma', numeric: true, widthPct: 22, render: (p) => <span className="cx-num">{p.conflicts}</span> },
            { key: 'g', headerTr: 'En küçük boşluk', numeric: true, widthPct: 26, render: (p) => <span className="cx-num">{p.minGapMin === null ? '—' : `${n0(p.minGapMin)} dk`}</span> },
          ]}
        />
      </Section>

      <Section title={tr('screens.schedule.sailingsTitle')} subtitle={`İlk ${shownTrips.length} / ${res.trips.length} sefer`}>
        <div className="cx-table-wrap">
          <table data-testid="schedule-trips">
            <caption style={{ display: 'none' }}>{tr('screens.schedule.sailingsAria')}</caption>
            <thead>
              <tr>
                <th scope="col">{tr('screens.schedule.colSailing')}</th>
                <th scope="col">{tr('screens.schedule.colRoute')}</th>
                <th scope="col" className="num">{tr('screens.schedule.colDep')}</th>
                <th scope="col" className="num">{tr('screens.schedule.colArr')}</th>
              </tr>
            </thead>
            <tbody>
              {shownTrips.map((t) => (
                <tr key={t.tripNo}>
                  <td className="cx-num">{t.tripNo} · {tr('screens.schedule.shipTagInline', { index: t.ship + 1 })}</td>
                  <td style={{ overflowWrap: 'anywhere' }}>{portName(t.from, names.A, names.B)} → {portName(t.to, names.A, names.B)}</td>
                  <td className="num cx-num">{fmtClock(t.departureMin)}</td>
                  <td className="num cx-num">{fmtClock(t.arrivalMin)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </ScreenRoot>
  );
};
