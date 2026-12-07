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
  const { t } = useI18n();
  const ctx = useCaelus();
  const now = ctx.now();
  const [p, setP] = useState<TurnaroundParams>(() => defaultTurnaroundParams(ctx));
  const set = (patch: Partial<TurnaroundParams>) => setP((prev) => ({ ...prev, ...patch }));

  useEffect(() => {
    setP(defaultTurnaroundParams(ctx));
  }, [ctx.vessel?.imo, ctx.route?.origin.unlocode, ctx.route?.destination.unlocode]);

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
        title={t('screens.turnaround.title')}
        subtitle={`${run.vessel.labelTr} · iniş: ${n0(run.paxDisembarking)} yolcu, ${n0(run.carCount)} araç`}
      >
        {run.vessel.isDefault ? (
          <Note>{t('screens.turnaround.defaultVesselBanner')}</Note>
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
            <Pill tone="risk">{t('screens.turnaround.unstableTitle')}</Pill>{' '}
            <span className="cx-note">
              {t('screens.turnaround.unstableBody')} {q.delayBasisTr}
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
        title={t('screens.turnaround.recommendationTitle')}
        subtitle={`Hedef: yolcuların en az %${n0((1 - 0.2) * 100)}'i ${n0(p.targetWaitMin)} dk içinde işlem görsün`}
      >
        <div data-testid="desk-recommendation" aria-live="polite">
          <strong className="cx-num">
            {q.visa.active
              ? t('screens.turnaround.recommendedCounters', { passport: rec.passport, visa: rec.visa })
              : `${t('screens.turnaround.recommendationTitle')}: ${rec.passport} (${t('screens.turnaround.counterCountMeta', { count: rec.passport })})`}
          </strong>
          <div className="cx-note">
            {t('screens.turnaround.currentCounters', { passport: p.passportDesks, visa: p.visaDesks })}.{' '}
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
              {t('screens.turnaround.applyRecommended')}
            </button>
          </div>
        ) : null}
      </Section>

      <Section title={t('screens.turnaround.queueTitle')}>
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
                    {t('screens.turnaround.counterSecMeta', { count: s.mmc.servers, sec: n0(s.serviceSec) })}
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
              render: (s) => <span className="cx-num">{t('screens.turnaround.counterCountMeta', { count: s.recommendedDesks })}</span>,
            },
          ]}
        />
      </Section>

      <Section title={t('screens.turnaround.impactTitle')}>
        <div className="cx-table-wrap">
          <table data-testid="turnaround-components">
            <caption style={{ display: 'none' }}>{t('screens.turnaround.stagesAria')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('screens.turnaround.colStage')}</th>
                <th scope="col" className="num">
                  {t('screens.turnaround.colDuration')}
                </th>
                <th scope="col">{t('screens.turnaround.colCritical')}</th>
              </tr>
            </thead>
            <tbody>
              {r.components.map((c) => (
                <tr key={c.id}>
                  <td style={{ overflowWrap: 'anywhere' }}>{c.labelTr}</td>
                  <td className="num cx-num">{t('screens.turnaround.minutesUnit', { min: n1(c.minutes) })}</td>
                  <td>{c.onCriticalPath ? <Pill tone="info">{t('screens.turnaround.yesLabel')}</Pill> : <span className="cx-muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Note>
          {t('screens.turnaround.criticalFootnote', {
            pMin: n1(q.passport.active && q.passport.mmc.stable ? q.passport.mmc.wqMin + q.passport.serviceSec / 60 : r.parallelBlockMin),
            vMin: n1(q.visa.active && q.visa.mmc.stable ? q.visa.mmc.wqMin + q.visa.serviceSec / 60 : 0),
            totalMin: n1(r.criticalPathMin),
          })}{' '}
          <ProofTooltip evidence={turnaroundEvidence(run)}>
            {t('screens.turnaround.minutesUnit', { min: n1(r.criticalPathMin) })}
          </ProofTooltip>
        </Note>
      </Section>
    </ScreenRoot>
  );
};
