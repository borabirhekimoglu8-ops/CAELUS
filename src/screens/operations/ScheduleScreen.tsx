import React, { useEffect, useMemo, useState } from 'react';
import { useFinding } from '../finding';
import { OPERATION_FINDINGS } from './findings';
import { pickLocaleText, useI18n, type CaelusLocale } from '../../i18n';
import { useBaseCaelus } from '../../platform/CaelusContext';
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
  locale,
}: {
  res: ScheduleResult;
  names: { A: string; B: string };
  shipTagPrefix: string;
  locale: CaelusLocale;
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
      aria-label={pickLocaleText(
        {
          tr: `Rıhtım işgali zaman çizelgesi: ${names.A} ve ${names.B}`,
          en: `Berth occupancy timeline: ${names.A} and ${names.B}`,
        },
        locale
      )}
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
  const { t: tr, locale } = useI18n();
  const ctx = useBaseCaelus();
  const now = ctx.now();
  const optTurn = ctx.evalBundle?.optimization?.turnaroundMinutes ?? 0;
  const turnDefault = useMemo(
    () =>
      Math.max(
        5,
        Math.round(
          optTurn > 0
            ? optTurn
            : runTurnaround(ctx, defaultTurnaroundParams(ctx)).result.turnaroundMin
        )
      ),
    [ctx, optTurn]
  );
  const optOneWay = ctx.evalBundle?.optimization?.oneWayDurationMinutes ?? 0;
  const oneWayDefault = Math.max(
    5,
    Math.round(
      optOneWay > 0
        ? optOneWay
        : ((ctx.route?.totalDistanceNm ?? 15) / Math.max(1, ctx.params.speedKnots)) * 60
    )
  );

  const [ships, setShips] = useState(3);
  const [oneWay, setOneWay] = useState(oneWayDefault);
  const [turn, setTurn] = useState(turnDefault);

  useEffect(() => {
    setOneWay(oneWayDefault);
    setTurn(turnDefault);
  }, [
    ctx.route?.origin.unlocode,
    ctx.route?.destination.unlocode,
    ctx.vessel?.imo,
    oneWayDefault,
    turnDefault,
  ]);
  const [slot, setSlot] = useState(30);
  const [gap, setGap] = useState(10);
  const [firstDep, setFirstDep] = useState('07:00');
  const [winStart, setWinStart] = useState('06:00');
  const [winEnd, setWinEnd] = useState('23:00');
  const [headway, setHeadway] = useState(0);

  const names = {
    A: ctx.originPort?.name ?? pickLocaleText({ tr: 'Liman A', en: 'Port A' }, locale),
    B: ctx.destinationPort?.name ?? pickLocaleText({ tr: 'Liman B', en: 'Port B' }, locale),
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

  const minUnit = pickLocaleText({ tr: 'dk', en: 'min', el: 'λεπτά', fr: 'min' }, locale);
  const provenance = calcProvenance(
    pickLocaleText(
      {
        tr: 'CAELUS tarife çözücüsü (rıhtım işgali kontrolü)',
        en: 'CAELUS schedule solver (berth occupancy verification)',
      },
      locale
    ),
    now,
    75
  );
  const minGap = res.proof.reduce<number | null>(
    (m, p) => (p.minGapMin === null ? m : m === null ? p.minGapMin : Math.min(m, p.minGapMin)),
    null
  );

  const say = OPERATION_FINDINGS[locale].schedule;
  useFinding({
    title: res.conflictFree ? say.clear(res.input.ships, res.trips.length) : say.clash(res.conflicts.length + res.infeasibleShips.length),
    lead: say.gap(Math.round(res.headwayMin), minGap === null ? null : Math.round(minGap)),
  });

  const proofEvidence: CalcEvidence = {
    titleTr: pickLocaleText({ tr: 'Çakışma yok kanıtı', en: 'Conflict-free proof' }, locale),
    formulaTr: pickLocaleText(
      {
        tr: 'İki işgal [a₁,a₂) ve [b₁,b₂) çakışır ⇔ a₁ < b₂ + güvenlik aralığı ve b₁ < a₂ + güvenlik aralığı · Kontrol edilen çift sayısı = n·(n−1)/2',
        en: 'Two occupancies [a₁,a₂) and [b₁,b₂) overlap ⇔ a₁ < b₂ + safety gap and b₁ < a₂ + safety gap · Pairs checked = n·(n−1)/2',
      },
      locale
    ),
    inputs: [
      { labelTr: pickLocaleText({ tr: 'Gemi sayısı', en: 'Vessels' }, locale), value: res.input.ships },
      {
        labelTr: pickLocaleText({ tr: 'Bekleme (kalış) süresi', en: 'Berth dwell time' }, locale),
        value: res.dwellMin,
        unit: minUnit,
      },
      {
        labelTr: pickLocaleText({ tr: 'Güvenlik aralığı', en: 'Safety buffer' }, locale),
        value: res.input.safetyGapMin,
        unit: minUnit,
      },
    ],
    steps: res.proof.map((p) => ({
      labelTr: pickLocaleText(
        {
          tr: `${portName(p.port, names.A, names.B)} rıhtımı`,
          en: `${portName(p.port, names.A, names.B)} berth`,
        },
        locale
      ),
      expression: pickLocaleText(
        {
          tr: `${p.occupancyCount} işgal → ${p.pairsChecked} çift`,
          en: `${p.occupancyCount} calls → ${p.pairsChecked} pairs`,
        },
        locale
      ),
      value: pickLocaleText(
        { tr: `${p.conflicts} çakışma`, en: `${p.conflicts} conflicts` },
        locale
      ),
    })),
    resultLabelTr: pickLocaleText({ tr: 'Toplam çakışma', en: 'Total conflicts' }, locale),
    resultValue: pickLocaleText(
      {
        tr: `${res.conflicts.length} (${n0(res.totalPairsChecked, 'tr')} çift kontrol edildi)`,
        en: `${res.conflicts.length} (${n0(res.totalPairsChecked, 'en')} pairs verified)`,
      },
      locale
    ),
    basisTr: pickLocaleText(
      {
        tr: 'Her çift tek tek karşılaştırılır; sonuç saf hesaptır, aynı girdi aynı tarifeyi verir.',
        en: 'Every occupancy pair is verified deterministically; identical inputs yield identical schedules.',
      },
      locale
    ),
  };

  const shipEvidence = (s: ScheduleResult['ships'][number]): CalcEvidence => ({
    titleTr: pickLocaleText(
      {
        tr: `Gemi ${s.ship + 1} — kalkış yerleşimi`,
        en: `Vessel ${s.ship + 1} — departure slot`,
      },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: 'Yerleşen kalkış = planlanan kalkış + k · k = diğer gemilerle çakışmayan ilk dakika (en çok bir tam çevrim)',
        en: 'Placed departure = nominal departure + k · k = earliest conflict-free minute offset (up to one full cycle)',
      },
      locale
    ),
    inputs: [
      {
        labelTr: pickLocaleText({ tr: 'Planlanan kalkış', en: 'Nominal departure' }, locale),
        value: fmtClock(s.nominalDepartureMin),
      },
      {
        labelTr: pickLocaleText({ tr: 'Gemiler arası aralık', en: 'Headway' }, locale),
        value: res.headwayMin,
        unit: minUnit,
      },
      {
        labelTr: pickLocaleText({ tr: 'Çevrim süresi', en: 'Cycle time' }, locale),
        value: res.cycleMin,
        unit: minUnit,
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Yerleşen kalkış', en: 'Placed departure' }, locale),
    resultValue: pickLocaleText(
      {
        tr: `${fmtClock(s.departureMin)} (kaydırma ${s.shiftMin} dk)`,
        en: `${fmtClock(s.departureMin)} (shift ${s.shiftMin} min)`,
      },
      locale
    ),
    basisTr: pickLocaleText(
      {
        tr: 'Gemiler sırayla yerleştirilir; önceki gemilerin rıhtım işgali sabit kabul edilir.',
        en: 'Vessels are scheduled sequentially while holding prior berth occupancies fixed.',
      },
      locale
    ),
  });

  const portEvidence = (p: PortProof): CalcEvidence => ({
    titleTr: pickLocaleText(
      {
        tr: `${portName(p.port, names.A, names.B)} rıhtımı — kontrol`,
        en: `${portName(p.port, names.A, names.B)} berth — check`,
      },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: 'Çift sayısı = n·(n−1)/2 · en küçük boşluk = ardışık işgaller arası en küçük fark',
        en: 'Pairs = n·(n−1)/2 · min gap = smallest separation between consecutive berth occupancies',
      },
      locale
    ),
    inputs: [
      { labelTr: pickLocaleText({ tr: 'İşgal sayısı n', en: 'Occupancies n' }, locale), value: p.occupancyCount },
      {
        labelTr: pickLocaleText({ tr: 'Güvenlik aralığı', en: 'Safety buffer' }, locale),
        value: res.input.safetyGapMin,
        unit: minUnit,
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Çakışma', en: 'Conflicts' }, locale),
    resultValue: pickLocaleText(
      {
        tr: `${p.conflicts} · en küçük boşluk ${p.minGapMin === null ? '—' : `${p.minGapMin} dk`}`,
        en: `${p.conflicts} · min gap ${p.minGapMin === null ? '—' : `${p.minGapMin} min`}`,
      },
      locale
    ),
  });

  const shownTrips = res.trips.slice(0, 12);

  return (
    <ScreenRoot testId="screen-schedule">
      <Section
        title={tr('screens.schedule.title')}
        subtitle={pickLocaleText(
          {
            tr: `${names.A} ↔ ${names.B} · her limanda tek rıhtım`,
            en: `${names.A} ↔ ${names.B} · single berth per port`,
          },
          locale
        )}
      >
        <Note>{tr('screens.schedule.assumptionsNote')}</Note>
        <FormGrid>
          <NumberField
            label={pickLocaleText({ tr: 'Gemi sayısı', en: 'Vessel count' }, locale)}
            value={ships}
            min={1}
            max={8}
            onChange={(v) => setShips(Math.max(1, Math.round(v) || 1))}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Tek yön süresi (dk)', en: 'One-way transit (min)' }, locale)}
            value={oneWay}
            min={5}
            max={600}
            onChange={setOneWay}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Dönüş süresi (dk)', en: 'Turnaround (min)' }, locale)}
            value={turn}
            min={5}
            max={240}
            onChange={setTurn}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Rıhtım slotu (dk)', en: 'Berth slot (min)' }, locale)}
            value={slot}
            min={0}
            max={240}
            onChange={setSlot}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Güvenlik aralığı (dk)', en: 'Safety gap (min)' }, locale)}
            value={gap}
            min={0}
            max={120}
            onChange={setGap}
          />
          <NumberField
            label={pickLocaleText(
              { tr: 'Hedef aralık (dk, 0 = otomatik)', en: 'Target headway (min, 0 = auto)' },
              locale
            )}
            value={headway}
            min={0}
            max={600}
            onChange={setHeadway}
          />
          <TimeField
            label={pickLocaleText({ tr: 'İlk kalkış', en: 'First departure' }, locale)}
            value={firstDep}
            onChange={setFirstDep}
            testId="sched-first"
          />
          <TimeField
            label={pickLocaleText({ tr: 'Hizmet başlangıcı', en: 'Service start' }, locale)}
            value={winStart}
            onChange={setWinStart}
          />
          <TimeField
            label={pickLocaleText({ tr: 'Hizmet bitişi', en: 'Service end' }, locale)}
            value={winEnd}
            onChange={setWinEnd}
          />
        </FormGrid>
      </Section>

      <div className="cx-stack-sm" aria-live="polite" data-testid="schedule-result">
        {res.conflictFree ? (
          <div data-testid="no-conflict">
            <Pill tone="ok">{tr('screens.schedule.noConflictTitle')}</Pill>{' '}
            <span className="cx-note">
              {tr('screens.schedule.checkedPairs', { count: n0(res.totalPairsChecked, locale) })}
              {minGap !== null
                ? pickLocaleText(
                    {
                      tr: `; en küçük boşluk ${n0(minGap, 'tr')} dk (güvenlik aralığı ${n0(res.input.safetyGapMin, 'tr')} dk)`,
                      en: `; min gap ${n0(minGap, 'en')} min (safety buffer ${n0(res.input.safetyGapMin, 'en')} min)`,
                    },
                    locale
                  )
                : ''}
              {'.'}
            </span>
          </div>
        ) : (
          <div role="alert" data-testid="has-conflict">
            <Pill tone="risk">
              {tr('screens.schedule.conflictTitle', { count: res.conflicts.length })}
            </Pill>{' '}
            <span className="cx-note">
              {res.infeasibleShips.length > 0
                ? pickLocaleText(
                    {
                      tr: `Gemi ${res.infeasibleShips.map((s) => s + 1).join(', ')} için çakışmasız yer bulunamadı; gemi sayısını azaltın ya da dönüş süresini kısaltın.`,
                      en: `No conflict-free slot for Vessel ${res.infeasibleShips.map((s) => s + 1).join(', ')}; reduce fleet size or shorten turnaround.`,
                    },
                    locale
                  )
                : pickLocaleText(
                    { tr: 'Çakışma giderilemedi.', en: 'Berth conflict could not be resolved.' },
                    locale
                  )}
            </span>
          </div>
        )}
        <Kpis
          items={[
            {
              labelTr: pickLocaleText({ tr: 'Ham tarifede çakışma', en: 'Raw conflicts' }, locale),
              value: n0(res.rawConflicts, locale),
            },
            {
              labelTr: pickLocaleText({ tr: 'Toplam kaydırma', en: 'Total shift' }, locale),
              value: `${n0(res.totalShiftMin, locale)} ${minUnit}`,
            },
            {
              labelTr: pickLocaleText({ tr: 'Sefer sayısı', en: 'Daily sailings' }, locale),
              value: n0(res.trips.length, locale),
              sub: pickLocaleText(
                {
                  tr: `aralık ≈ ${n1(res.headwayMin, 'tr')} dk`,
                  en: `headway ≈ ${n1(res.headwayMin, 'en')} min`,
                },
                locale
              ),
            },
          ]}
        />
        <FreshnessBadge provenance={provenance} evidence={proofEvidence} />
      </div>

      <Section
        title={tr('screens.schedule.berthOccupancyTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Üstte ilk liman, altta ikinci liman; G1, G2… gemiler.',
            en: 'Top row: origin berth, bottom row: destination berth; V1, V2… vessels.',
          },
          locale
        )}
      >
        <GanttSvg
          res={res}
          names={names}
          shipTagPrefix={tr('screens.schedule.shipTagPrefix')}
          locale={locale}
        />
      </Section>

      <Section title={tr('screens.schedule.departuresPerVesselTitle')}>
        <DataTable<ScheduleResult['ships'][number]>
          testId="schedule-ships"
          caption={pickLocaleText({ tr: 'Gemi kalkışları', en: 'Vessel departures' }, locale)}
          rows={res.ships}
          rowKey={(s) => `ship-${s.ship}`}
          rowProvenance={() => provenance}
          rowEvidence={shipEvidence}
          columns={[
            {
              key: 'g',
              headerTr: pickLocaleText({ tr: 'Gemi', en: 'Vessel' }, locale),
              widthPct: 22,
              render: (s) =>
                pickLocaleText(
                  { tr: `Gemi ${s.ship + 1}`, en: `Vessel ${s.ship + 1}` },
                  locale
                ),
            },
            {
              key: 'n',
              headerTr: pickLocaleText({ tr: 'Planlanan', en: 'Nominal' }, locale),
              numeric: true,
              widthPct: 26,
              render: (s) => <span className="cx-num">{fmtClock(s.nominalDepartureMin)}</span>,
            },
            {
              key: 'p',
              headerTr: pickLocaleText({ tr: 'Yerleşen', en: 'Placed' }, locale),
              numeric: true,
              widthPct: 26,
              render: (s) => <span className="cx-num">{fmtClock(s.departureMin)}</span>,
            },
            {
              key: 's',
              headerTr: pickLocaleText({ tr: 'Kaydırma', en: 'Shift' }, locale),
              numeric: true,
              widthPct: 26,
              render: (s) => (
                <span className="cx-num">
                  {tr('screens.schedule.minutesUnit', { min: n0(s.shiftMin, locale) })}
                </span>
              ),
            },
          ]}
        />
      </Section>

      <Section title={tr('screens.schedule.berthCheckTitle')}>
        <DataTable<PortProof>
          testId="schedule-proof"
          caption={pickLocaleText({ tr: 'Rıhtım kontrolü', en: 'Berth check' }, locale)}
          rows={res.proof}
          rowKey={(p) => `proof-${p.port}`}
          rowProvenance={() => provenance}
          rowEvidence={portEvidence}
          columns={[
            {
              key: 'p',
              headerTr: pickLocaleText({ tr: 'Rıhtım', en: 'Berth' }, locale),
              widthPct: 34,
              render: (p) => (
                <span style={{ overflowWrap: 'anywhere' }}>
                  {portName(p.port, names.A, names.B)}
                </span>
              ),
            },
            {
              key: 'o',
              headerTr: pickLocaleText({ tr: 'İşgal', en: 'Calls' }, locale),
              numeric: true,
              widthPct: 18,
              render: (p) => <span className="cx-num">{p.occupancyCount}</span>,
            },
            {
              key: 'c',
              headerTr: pickLocaleText({ tr: 'Çakışma', en: 'Conflicts' }, locale),
              numeric: true,
              widthPct: 22,
              render: (p) => <span className="cx-num">{p.conflicts}</span>,
            },
            {
              key: 'g',
              headerTr: pickLocaleText({ tr: 'En küçük boşluk', en: 'Min gap' }, locale),
              numeric: true,
              widthPct: 26,
              render: (p) => (
                <span className="cx-num">
                  {p.minGapMin === null ? '—' : `${n0(p.minGapMin, locale)} ${minUnit}`}
                </span>
              ),
            },
          ]}
        />
      </Section>

      <Section
        title={tr('screens.schedule.sailingsTitle')}
        subtitle={pickLocaleText(
          {
            tr: `İlk ${shownTrips.length} / ${res.trips.length} sefer`,
            en: `First ${shownTrips.length} of ${res.trips.length} sailings`,
          },
          locale
        )}
      >
        <div className="cx-table-wrap">
          <table data-testid="schedule-trips">
            <caption style={{ display: 'none' }}>{tr('screens.schedule.sailingsAria')}</caption>
            <thead>
              <tr>
                <th scope="col">{tr('screens.schedule.colSailing')}</th>
                <th scope="col">{tr('screens.schedule.colRoute')}</th>
                <th scope="col" className="num">
                  {tr('screens.schedule.colDep')}
                </th>
                <th scope="col" className="num">
                  {tr('screens.schedule.colArr')}
                </th>
              </tr>
            </thead>
            <tbody>
              {shownTrips.map((t) => (
                <tr key={t.tripNo}>
                  <td className="cx-num">
                    {`${t.tripNo} · ${tr('screens.schedule.shipTagInline', { index: t.ship + 1 })}`}
                  </td>
                  <td style={{ overflowWrap: 'anywhere' }}>
                    {`${portName(t.from, names.A, names.B)} → ${portName(t.to, names.A, names.B)}`}
                  </td>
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
