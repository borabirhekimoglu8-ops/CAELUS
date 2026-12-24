/** The six sales channels and the ship's yearly upkeep, as they stand on the sales page. */
import { CHANNEL_TITLES_BY_LOCALE, CLASS_SOCIETY_I18N, MAINT_LINE_LABELS_BY_LOCALE, SCENARIO_LABELS_BY_LOCALE } from '../../components/commercialClassCopy';
import { FIVE_CLASS_SOCIETIES, type MaintenanceScenarioId } from '../../commercial/salesAndClassMaintenance';
import type { ClassificationSocietyId } from '../../data/imoVesselsRegistry';
import { useI18n } from '../../i18n';
import { useBaseCaelus } from '../../platform/CaelusContext';
import { DataTable, Kpis, Note, ScreenRoot, Section, Segmented, SelectField } from '../../ui/primitives';
import { calcProv, stripChannelNo } from '../commercial/shared';
import { useFinding } from '../finding';
import { SALES_FINDINGS } from '../salesFindings';
import { fmtLocaleEur, fmtLocaleInt, fmtLocaleNum, fmtLocalePct } from '../screenLocale';
import { StepsPicture } from './Picture';

export function ChannelsScreen({ society, scenario, onSociety, onScenario, onPassengers }: {
  readonly society: ClassificationSocietyId;
  readonly scenario: MaintenanceScenarioId;
  readonly onSociety: (id: ClassificationSocietyId) => void;
  readonly onScenario: (id: MaintenanceScenarioId) => void;
  readonly onPassengers: () => void;
}) {
  const { t, locale } = useI18n();
  const ctx = useBaseCaelus();
  const { commercial, maintenance } = ctx;
  const say = SALES_FINDINGS[locale].channels;
  const nameOf = (id: string, fallback: string) => stripChannelNo(CHANNEL_TITLES_BY_LOCALE[locale][id] ?? fallback);
  const first = [...commercial.channels].sort((a, b) => b.annualNetRevenueEur - a.annualNetRevenueEur)[0];
  useFinding({
    title: say.year(fmtLocaleEur(commercial.annualTotalNetRevenueEur, locale)),
    lead: say.first(nameOf(first.id, first.channelNameTr), fmtLocalePct((first.annualNetRevenueEur / Math.max(1, commercial.annualTotalNetRevenueEur)) * 100, 0, locale)),
  });
  const prov = calcProv(ctx, say.source);
  const lines = MAINT_LINE_LABELS_BY_LOCALE[locale].map((name, i) => ({
    name,
    euros: [maintenance.annualClassSurveyEur, maintenance.annualDryDockHullCoatingsEur, maintenance.annualMainEngineOverhaulReserveEur, maintenance.annualWaterjetPropulsionEur, maintenance.annualSolasSafetyCertEur][i],
  }));
  const words = CLASS_SOCIETY_I18N[locale][society];
  return (
    <ScreenRoot testId="screen-channels">
      <Section title={t('ui.sixChannelModelTitle')} subtitle={say.assumed}>
        <Kpis
          items={[
            { labelTr: t('ui.annualTotalPax'), value: fmtLocaleInt(commercial.totalAnnualPassengers, locale) },
            { labelTr: t('ui.netAvgLabel').replace(/:$/, ''), value: `${fmtLocaleNum(commercial.weightedNetTicketYieldEur, 2, locale)} €` },
          ]}
        />
        <StepsPicture
          label={t('ui.sixChannelModelTitle')}
          steps={commercial.channels.map((c) => ({ id: c.id, name: nameOf(c.id, c.channelNameTr), from: 0, to: c.annualNetRevenueEur, whole: false, said: fmtLocaleEur(c.annualNetRevenueEur, locale) }))}
        />
        <DataTable
          testId="channels-table"
          rows={commercial.channels}
          rowKey={(c) => c.id}
          rowProvenance={() => prov}
          columns={[
            { key: 'n', headerTr: say.channel, widthPct: 52, render: (c) => nameOf(c.id, c.channelNameTr) },
            { key: 's', headerTr: say.share, numeric: true, widthPct: 24, render: (c) => fmtLocalePct(c.sharePct, 0, locale) },
            { key: 'c', headerTr: say.commission, numeric: true, widthPct: 24, render: (c) => fmtLocalePct(c.commissionAndFeePct, 1, locale) },
          ]}
        />
        <button type="button" className="cx-btn" data-testid="channels-passengers" onClick={onPassengers}>{say.passengers}</button>
      </Section>
      <Section title={t('ui.classMaintModelTitle')} subtitle={words.cycle}>
        <SelectField
          label={say.society}
          value={society}
          options={(Object.keys(FIVE_CLASS_SOCIETIES) as ClassificationSocietyId[]).map((id) => ({ value: id, labelTr: CLASS_SOCIETY_I18N[locale][id].name }))}
          onChange={(id) => onSociety(id as ClassificationSocietyId)}
        />
        <Segmented<MaintenanceScenarioId>
          label={say.upkeep}
          value={scenario}
          options={(['optimistic', 'baseline', 'conservative_overhaul'] as const).map((id) => ({ value: id, labelTr: SCENARIO_LABELS_BY_LOCALE[locale][id] }))}
          onChange={onScenario}
        />
        <Note>{words.note}</Note>
        <DataTable
          testId="upkeep-table"
          rows={lines}
          rowKey={(l) => l.name}
          rowProvenance={() => prov}
          columns={[
            { key: 'n', headerTr: say.upkeep, widthPct: 64, render: (l) => l.name },
            { key: 'e', headerTr: '€', numeric: true, widthPct: 36, render: (l) => fmtLocaleEur(l.euros, locale) },
          ]}
          footer={
            <tr>
              <td>{t('ui.totalAnnualMaintBudget')}</td>
              <td className="num">{fmtLocaleEur(maintenance.totalAnnualMaintenanceEur, locale)}</td>
            </tr>
          }
        />
      </Section>
    </ScreenRoot>
  );
}
