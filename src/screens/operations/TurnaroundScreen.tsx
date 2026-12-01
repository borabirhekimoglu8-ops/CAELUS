import React, { useMemo, useState } from 'react';
import { useCaelus } from '../../platform/CaelusContext';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  NumberField,
  Note,
  Pill,
  ProofTooltip,
  ScreenRoot,
  Section,
  SliderField,
} from '../../ui/primitives';
import type { StationResult } from '../../engines/operations/queueing';
import {
  calcProvenance,
  CheckField,
  FormGrid,
} from './shared';
import {
  defaultTurnaroundParams,
  n0,
  n1,
  runTurnaround,
  stationEvidence,
  turnaroundEvidence,
  type TurnaroundParams,
} from './scenarios';

/** Dönüş süresi + pasaport / kapıda vize kuyruğu. */
export const TurnaroundScreen: React.FC = () => {
  const ctx = useCaelus();
  const now = ctx.now();
  const [p, setP] = useState<TurnaroundParams>(() => defaultTurnaroundParams(ctx));
  const set = (patch: Partial<TurnaroundParams>) => setP((prev) => ({ ...prev, ...patch }));

  const run = useMemo(() => runTurnaround(ctx, p), [ctx, p]);
  const r = run.result;
  const q = r.queue;
  const stations: StationResult[] = [q.passport, q.visa].filter((s) => s.active);
  const provenance = calcProvenance('CAELUS dönüş ve kuyruk hesabı (saf formül)', now, 78);

  const rec = {
    passport: q.passport.recommendedDesks,
    visa: q.visa.recommendedDesks,
  };
  const needsChange = p.passportDesks < rec.passport || (q.visa.active && p.visaDesks < rec.visa);

  return (
    <ScreenRoot testId="screen-turnaround">
      <Section
        title="Dönüş süresi ve gişe kuyruğu"
        subtitle={`${run.vessel.labelTr} · iniş: ${n0(run.paxDisembarking)} yolcu, ${n0(run.carCount)} araç`}
      >
        {run.vessel.isDefault ? (
          <Note>Gemi seçilmedi — varsayılan İDO EGE sınıfı parametreler kullanılıyor.</Note>
        ) : null}
        <FormGrid>
          <SliderField
            label="Doluluk"
            value={p.loadFactorPct}
            min={0}
            max={100}
            step={1}
            unit="%"
            onChange={(v) => set({ loadFactorPct: v })}
          />
          <NumberField
            label="Planlanan slot (dk)"
            value={p.plannedSlotMin}
            min={5}
            max={240}
            onChange={(v) => set({ plannedSlotMin: v })}
          />
          <NumberField
            label="Pasaport gişesi"
            value={p.passportDesks}
            min={1}
            max={60}
            onChange={(v) => set({ passportDesks: v })}
          />
          <NumberField
            label="Vize gişesi"
            value={p.visaDesks}
            min={1}
            max={30}
            onChange={(v) => set({ visaDesks: v })}
          />
          <NumberField
            label="Pasaport hizmeti (sn)"
            value={p.passportServiceSec}
            min={5}
            max={300}
            onChange={(v) => set({ passportServiceSec: v })}
          />
          <NumberField
            label="Kapıda vize payı (%)"
            value={p.visaSharePct}
            min={0}
            max={100}
            onChange={(v) => set({ visaSharePct: v })}
          />
          <NumberField
            label="Hedef bekleme (dk)"
            value={p.targetWaitMin}
            min={1}
            max={120}
            onChange={(v) => set({ targetWaitMin: v })}
          />
          <CheckField
            label="Schengen kapısı (ek kontrol)"
            checked={p.schengenGate}
            onChange={(v) => set({ schengenGate: v })}
            testId="turnaround-schengen"
          />
        </FormGrid>
      </Section>

      <div aria-live="polite" className="cx-stack-sm">
        <Kpis
          testId="turnaround-kpis"
          items={[
            {
              labelTr: 'Dönüş süresi',
              value: `${n1(r.turnaroundMin)} dk`,
              sub: `asgari güvenli ${n0(r.minSafeMin)} dk`,
            },
            {
              labelTr: 'Kuyruk gecikmesi',
              value: `${n1(q.queueDelayMin)} dk`,
              sub: q.anyUnstable ? 'birikme tahmini' : 'ortalama bekleme',
            },
            {
              labelTr: 'Slot durumu',
              value: r.missedSlot ? `+${n1(r.slotOverrunMin)} dk` : 'Yeterli',
              sub: `planlanan ${n0(r.plannedSlotMin)} dk`,
            },
          ]}
        />
        {q.anyUnstable ? (
          <div role="alert" data-testid="queue-unstable">
            <Pill tone="risk">Kuyruk kararsız (ρ ≥ 1)</Pill>{' '}
            <span className="cx-note">
              Gişe kapasitesi varış hızını karşılamıyor; ortalama bekleme tanımsızdır. {q.delayBasisTr}
            </span>
          </div>
        ) : (
          <Pill tone={r.missedSlot ? 'warn' : 'ok'}>
            {r.missedSlot ? 'Slot aşılıyor' : 'Slot içinde'}
          </Pill>
        )}
        <FreshnessBadge provenance={provenance} evidence={turnaroundEvidence(run)} />
      </div>

      <Section
        title="Gişe önerisi"
        subtitle={`Hedef: yolcuların en az %${n0((1 - 0.2) * 100)}'i ${n0(p.targetWaitMin)} dk içinde işlem görsün`}
      >
        <div data-testid="desk-recommendation" aria-live="polite">
          <strong className="cx-num">
            Önerilen: pasaport {rec.passport}
            {q.visa.active ? `, vize ${rec.visa}` : ''} gişe
          </strong>
          <div className="cx-note">
            Şu an: pasaport {p.passportDesks}, vize {p.visaDesks}.{' '}
            {needsChange ? 'Hedef bekleme için gişe artırılmalı.' : 'Mevcut gişe sayısı hedefi karşılıyor.'}
          </div>
        </div>
        {needsChange ? (
          <div className="cx-row">
            <button
              type="button"
              className="cx-btn primary"
              data-testid="apply-recommendation"
              onClick={() =>
                set({
                  passportDesks: Math.max(p.passportDesks, rec.passport),
                  visaDesks: Math.max(p.visaDesks, rec.visa),
                })
              }
            >
              Önerilen gişe sayısını uygula
            </button>
          </div>
        ) : null}
      </Section>

      <Section title="Gişe kuyruğu">
        <DataTable<StationResult>
          testId="queue-table"
          caption="Pasaport ve vize gişeleri"
          rows={stations}
          rowKey={(s) => s.idKey}
          rowProvenance={() => provenance}
          rowEvidence={(s) => stationEvidence(s, p.targetWaitMin)}
          columns={[
            {
              key: 'st',
              headerTr: 'Gişe',
              widthPct: 34,
              render: (s) => (
                <div style={{ overflowWrap: 'anywhere' }}>
                  <strong>{s.labelTr}</strong>
                  <div className="cx-note">
                    {s.mmc.servers} gişe · {n0(s.serviceSec)} sn
                  </div>
                </div>
              ),
            },
            {
              key: 'rho',
              headerTr: 'Kullanım ρ',
              numeric: true,
              widthPct: 22,
              render: (s) => (
                <span className="cx-num" data-testid={`rho-${s.idKey}`}>
                  {n1(s.mmc.rho)}
                  <div>
                    <Pill tone={s.mmc.stable ? (s.mmc.rho > 0.85 ? 'warn' : 'ok') : 'risk'}>
                      {s.mmc.stable ? (s.mmc.rho > 0.85 ? 'Sıkışık' : 'Kararlı') : 'Kararsız'}
                    </Pill>
                  </div>
                </span>
              ),
            },
            {
              key: 'wq',
              headerTr: 'Bekleme',
              numeric: true,
              widthPct: 22,
              render: (s) => (
                <span className="cx-num" data-testid={`wq-${s.idKey}`}>
                  {s.mmc.stable ? `${n1(s.mmc.wqMin)} dk` : 'sınırsız'}
                </span>
              ),
            },
            {
              key: 'rec',
              headerTr: 'Önerilen',
              numeric: true,
              widthPct: 22,
              render: (s) => <span className="cx-num">{s.recommendedDesks} gişe</span>,
            },
          ]}
        />
      </Section>

      <Section title="Dönüş süresine etkisi">
        <div className="cx-table-wrap">
          <table data-testid="turnaround-components">
            <caption style={{ display: 'none' }}>Dönüş aşamaları</caption>
            <thead>
              <tr>
                <th scope="col">Aşama</th>
                <th scope="col" className="num">
                  Süre
                </th>
                <th scope="col">Kritik yol</th>
              </tr>
            </thead>
            <tbody>
              {r.components.map((c) => (
                <tr key={c.id}>
                  <td style={{ overflowWrap: 'anywhere' }}>{c.labelTr}</td>
                  <td className="num cx-num">{n1(c.minutes)} dk</td>
                  <td>{c.onCriticalPath ? <Pill tone="info">Evet</Pill> : <span className="cx-muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Note>
          Kritik yol: yanaşma + {r.parallelWinnerTr} ({n1(r.parallelBlockMin)} dk) + güvenlik + kalkış hazırlığı ={' '}
          <ProofTooltip evidence={turnaroundEvidence(run)}>{n1(r.criticalPathMin)} dk</ProofTooltip>.
          Aşama süreleri varsayımdır; gerçek ölçümünüzle değiştirin.
        </Note>
      </Section>
    </ScreenRoot>
  );
};
