import React, { useEffect, useMemo, useState } from 'react';
import { useFinding } from '../finding';
import { OPERATION_FINDINGS } from './findings';
import { pickLocaleText, useI18n } from '../../i18n';
import { useBaseCaelus } from '../../platform/CaelusContext';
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
  localizeOpsVesselLabel,
  localizeQueueDelayBasis,
  localizeQueueStation,
  localizeTurnaroundComponent,
} from '../screenLocale';
import { calcProvenance, CheckField, FormGrid } from './shared';
import {
  defaultTurnaroundParams,
  n0,
  n1,
  runTurnaround,
  stationEvidence,
  turnaroundEvidence,
  type TurnaroundParams,
} from './scenarios';

/** Port turnaround duration + passport / visa-on-arrival queue model. */
export const TurnaroundScreen: React.FC = () => {
  const { t, locale } = useI18n();
  const ctx = useBaseCaelus();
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
  const provenance = calcProvenance(
    pickLocaleText(
      {
        tr: 'CAELUS dönüş ve kuyruk hesabı (saf formül)',
        en: 'CAELUS turnaround & queue model (deterministic)',
      },
      locale
    ),
    now,
    78
  );

  const rec = {
    passport: q.passport.recommendedDesks,
    visa: q.visa.recommendedDesks,
  };
  const needsChange = p.passportDesks < rec.passport || (q.visa.active && p.visaDesks < rec.visa);
  const minUnit = pickLocaleText({ tr: 'dk', en: 'min', el: 'λεπτά', fr: 'min' }, locale);
  const say = OPERATION_FINDINGS[locale].turnaround;
  useFinding(
    run.vessel.isDefault
      ? { title: say.noShip, lead: say.noShipLead }
      : { title: say.back(n0(r.turnaroundMin, locale)), lead: q.anyUnstable ? say.backlog : r.missedSlot ? say.late(n0(r.slotOverrunMin, locale)) : say.intime(n0(r.plannedSlotMin, locale)) }
  );
  const vesselLabel = localizeOpsVesselLabel(run.vessel, locale);

  return (
    <ScreenRoot testId="screen-turnaround">
      <Section
        title={t('screens.turnaround.title')}
        subtitle={pickLocaleText(
          {
            tr: `${vesselLabel} · iniş: ${n0(run.paxDisembarking, 'tr')} yolcu, ${n0(run.carCount, 'tr')} araç`,
            en: `${vesselLabel} · disembarking: ${n0(run.paxDisembarking, 'en')} pax, ${n0(run.carCount, 'en')} vehicles`,
          },
          locale
        )}
      >
        {run.vessel.isDefault ? (
          <Note>
            {pickLocaleText(
              {
                tr: 'Gemi seçilmedi — gemiye bağlı ölçüler için IMO sicilinden bir gemi seçin.',
                en: 'No vessel selected — choose a vessel from the IMO registry for ship-specific figures.',
                el: 'Δεν επιλέχθηκε πλοίο — επιλέξτε πλοίο από το μητρώο IMO για στοιχεία πλοίου.',
                fr: 'Aucun navire sélectionné — choisissez un navire dans le registre IMO pour les mesures propres au navire.',
              },
              locale
            )}
          </Note>
        ) : null}
        <FormGrid>
          <SliderField
            label={pickLocaleText({ tr: 'Doluluk', en: 'Load factor' }, locale)}
            value={p.loadFactorPct}
            min={0}
            max={100}
            step={1}
            unit="%"
            onChange={(v) => set({ loadFactorPct: v })}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Planlanan slot (dk)', en: 'Planned slot (min)' }, locale)}
            value={p.plannedSlotMin}
            min={5}
            max={240}
            onChange={(v) => set({ plannedSlotMin: v })}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Pasaport gişesi', en: 'Passport booths' }, locale)}
            value={p.passportDesks}
            min={1}
            max={60}
            onChange={(v) => set({ passportDesks: v })}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Vize gişesi', en: 'Visa booths' }, locale)}
            value={p.visaDesks}
            min={1}
            max={30}
            onChange={(v) => set({ visaDesks: v })}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Pasaport hizmeti (sn)', en: 'Passport service (s)' }, locale)}
            value={p.passportServiceSec}
            min={5}
            max={300}
            onChange={(v) => set({ passportServiceSec: v })}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Kapıda vize payı (%)', en: 'Visa-on-arrival share (%)' }, locale)}
            value={p.visaSharePct}
            min={0}
            max={100}
            onChange={(v) => set({ visaSharePct: v })}
          />
          <NumberField
            label={pickLocaleText({ tr: 'Hedef bekleme (dk)', en: 'Target wait (min)' }, locale)}
            value={p.targetWaitMin}
            min={1}
            max={120}
            onChange={(v) => set({ targetWaitMin: v })}
          />
          <CheckField
            label={pickLocaleText(
              { tr: 'Schengen kapısı (ek kontrol)', en: 'Schengen gate (extra inspection)' },
              locale
            )}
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
              labelTr: pickLocaleText({ tr: 'Dönüş süresi', en: 'Turnaround time' }, locale),
              value: `${n1(r.turnaroundMin, locale)} ${minUnit}`,
              sub: pickLocaleText(
                {
                  tr: `asgari güvenli ${n0(r.minSafeMin, 'tr')} dk`,
                  en: `min safe ${n0(r.minSafeMin, 'en')} min`,
                },
                locale
              ),
            },
            {
              labelTr: pickLocaleText({ tr: 'Kuyruk gecikmesi', en: 'Queue delay' }, locale),
              value: `${n1(q.queueDelayMin, locale)} ${minUnit}`,
              sub: q.anyUnstable
                ? pickLocaleText({ tr: 'birikme tahmini', en: 'backlog estimate' }, locale)
                : pickLocaleText({ tr: 'ortalama bekleme', en: 'average wait' }, locale),
            },
            {
              labelTr: pickLocaleText({ tr: 'Slot durumu', en: 'Slot status' }, locale),
              value: r.missedSlot
                ? `+${n1(r.slotOverrunMin, locale)} ${minUnit}`
                : pickLocaleText({ tr: 'Yeterli', en: 'Within slot' }, locale),
              sub: pickLocaleText(
                {
                  tr: `planlanan ${n0(r.plannedSlotMin, 'tr')} dk`,
                  en: `planned ${n0(r.plannedSlotMin, 'en')} min`,
                },
                locale
              ),
            },
          ]}
        />
        {q.anyUnstable ? (
          <div role="alert" data-testid="queue-unstable">
            <Pill tone="risk">{t('screens.turnaround.unstableTitle')}</Pill>{' '}
            <span className="cx-note">
              {`${t('screens.turnaround.unstableBody')} ${localizeQueueDelayBasis(q, locale)}`}
            </span>
          </div>
        ) : (
          <Pill tone={r.missedSlot ? 'warn' : 'ok'}>
            {r.missedSlot
              ? pickLocaleText({ tr: 'Slot aşılıyor', en: 'Slot overrun' }, locale)
              : pickLocaleText({ tr: 'Slot içinde', en: 'Within slot' }, locale)}
          </Pill>
        )}
        <FreshnessBadge provenance={provenance} evidence={turnaroundEvidence(run, locale)} />
      </div>

      <Section
        title={t('screens.turnaround.recommendationTitle')}
        subtitle={pickLocaleText(
          {
            tr: `Hedef: yolcuların en az %${n0((1 - 0.2) * 100, 'tr')}'i ${n0(p.targetWaitMin, 'tr')} dk içinde işlem görsün`,
            en: `Target: at least ${n0((1 - 0.2) * 100, 'en')}% of passengers cleared within ${n0(p.targetWaitMin, 'en')} min`,
          },
          locale
        )}
      >
        <div data-testid="desk-recommendation" aria-live="polite">
          <strong className="cx-num">
            {q.visa.active
              ? t('screens.turnaround.recommendedCounters', {
                  passport: rec.passport,
                  visa: rec.visa,
                })
              : `${t('screens.turnaround.recommendationTitle')}: ${rec.passport} (${t(
                  'screens.turnaround.counterCountMeta',
                  { count: rec.passport }
                )})`}
          </strong>
          <div className="cx-note">
            {`${t('screens.turnaround.currentCounters', {
              passport: p.passportDesks,
              visa: p.visaDesks,
            })}. `}
            {needsChange
              ? pickLocaleText(
                  {
                    tr: 'Hedef bekleme için gişe artırılmalı.',
                    en: 'Add booths to meet the target waiting time.',
                  },
                  locale
                )
              : pickLocaleText(
                  {
                    tr: 'Mevcut gişe sayısı hedefi karşılıyor.',
                    en: 'Current booth count meets the waiting-time target.',
                  },
                  locale
                )}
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
          caption={pickLocaleText(
            { tr: 'Pasaport ve vize gişeleri', en: 'Passport and visa booths' },
            locale
          )}
          rows={stations}
          rowKey={(s) => s.idKey}
          rowProvenance={() => provenance}
          rowEvidence={(s) => stationEvidence(s, p.targetWaitMin, locale)}
          columns={[
            {
              key: 'st',
              headerTr: pickLocaleText({ tr: 'Gişe', en: 'Station' }, locale),
              widthPct: 34,
              render: (s) => (
                <div style={{ overflowWrap: 'anywhere' }}>
                  <strong>{localizeQueueStation(s.idKey, locale)}</strong>
                  <div className="cx-note">
                    {t('screens.turnaround.counterSecMeta', {
                      count: s.mmc.servers,
                      sec: n0(s.serviceSec, locale),
                    })}
                  </div>
                </div>
              ),
            },
            {
              key: 'rho',
              headerTr: pickLocaleText({ tr: 'Kullanım ρ', en: 'Util. ρ' }, locale),
              numeric: true,
              widthPct: 22,
              render: (s) => (
                <span className="cx-num" data-testid={`rho-${s.idKey}`}>
                  {n1(s.mmc.rho, locale)}
                  <div>
                    <Pill tone={s.mmc.stable ? (s.mmc.rho > 0.85 ? 'warn' : 'ok') : 'risk'}>
                      {s.mmc.stable
                        ? s.mmc.rho > 0.85
                          ? pickLocaleText({ tr: 'Sıkışık', en: 'Congested' }, locale)
                          : pickLocaleText({ tr: 'Kararlı', en: 'Stable' }, locale)
                        : pickLocaleText({ tr: 'Kararsız', en: 'Unstable' }, locale)}
                    </Pill>
                  </div>
                </span>
              ),
            },
            {
              key: 'wq',
              headerTr: pickLocaleText({ tr: 'Bekleme', en: 'Wait' }, locale),
              numeric: true,
              widthPct: 22,
              render: (s) => (
                <span className="cx-num" data-testid={`wq-${s.idKey}`}>
                  {s.mmc.stable
                    ? `${n1(s.mmc.wqMin, locale)} ${minUnit}`
                    : pickLocaleText({ tr: 'sınırsız', en: 'unbounded' }, locale)}
                </span>
              ),
            },
            {
              key: 'rec',
              headerTr: pickLocaleText({ tr: 'Önerilen', en: 'Target' }, locale),
              numeric: true,
              widthPct: 22,
              render: (s) => (
                <span className="cx-num">
                  {t('screens.turnaround.counterCountMeta', { count: s.recommendedDesks })}
                </span>
              ),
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
                  <td style={{ overflowWrap: 'anywhere' }}>
                    {localizeTurnaroundComponent(c.id, locale)}
                  </td>
                  <td className="num cx-num">
                    {t('screens.turnaround.minutesUnit', { min: n1(c.minutes, locale) })}
                  </td>
                  <td>
                    {c.onCriticalPath ? (
                      <Pill tone="info">{t('screens.turnaround.yesLabel')}</Pill>
                    ) : (
                      <span className="cx-muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Note>
          {t('screens.turnaround.criticalFootnote', {
            pMin: n1(
              q.passport.active && q.passport.mmc.stable
                ? q.passport.mmc.wqMin + q.passport.serviceSec / 60
                : r.parallelBlockMin,
              locale
            ),
            vMin: n1(
              q.visa.active && q.visa.mmc.stable ? q.visa.mmc.wqMin + q.visa.serviceSec / 60 : 0,
              locale
            ),
            totalMin: n1(r.criticalPathMin, locale),
          })}{' '}
          <ProofTooltip evidence={turnaroundEvidence(run, locale)}>
            {t('screens.turnaround.minutesUnit', { min: n1(r.criticalPathMin, locale) })}
          </ProofTooltip>
        </Note>
      </Section>
    </ScreenRoot>
  );
};
