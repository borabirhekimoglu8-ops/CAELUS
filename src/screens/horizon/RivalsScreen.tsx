/** Who else sails this line and for how much, from the user's own records only. */
import { getCompetitorsForRoute } from '../../commercial/portAgentsAndCompetitors';
import { useI18n } from '../../i18n';
import { useCaelus } from '../../platform/CaelusContext';
import { DataTable, Note, ScreenRoot, Section } from '../../ui/primitives';
import { calcProv } from '../commercial/shared';
import { useFinding } from '../finding';
import { ROUTE_FINDINGS } from '../routeFindings';
import { fmtLocaleEur } from '../screenLocale';

export function RivalsScreen({ onAgents }: { readonly onAgents: () => void }) {
  const { t, locale } = useI18n();
  const ctx = useCaelus();
  const say = ROUTE_FINDINGS[locale].rivals;
  const rivals = getCompetitorsForRoute(ctx.route.origin.unlocode, ctx.route.destination.unlocode).map((r, i) => ({ ...r, key: `${i}` }));
  const cheapest = [...rivals].sort((a, b) => a.oneWayAdultEur - b.oneWayAdultEur)[0];
  useFinding(cheapest ? { title: say.count(String(rivals.length)), lead: say.cheapest(cheapest.operatorName, fmtLocaleEur(cheapest.oneWayAdultEur, locale)) } : { title: say.none, lead: say.noneLead });
  const prov = calcProv(ctx, t('ui.routeCompTariff2026'));
  return (
    <ScreenRoot testId="screen-agents">
      <Section title={t('ui.routeCompTariff2026')}>
        {rivals.length === 0 ? (
          <Note>{t('ui.noVerifiedCompTariff')}</Note>
        ) : (
          <DataTable
            testId="rivals-table"
            rows={rivals}
            rowKey={(r) => r.key}
            rowProvenance={() => prov}
            columns={[
              { key: 'n', headerTr: say.rival, widthPct: 40, render: (r) => <>{r.operatorName}<span className="cm-sub-line">{`${r.routeLabelTr}, ${r.vesselTypeTr}, ${r.durationMinutes} ${t('ui.unitDk')}`}</span><span className="cm-sub-line">{r.notesTr}</span></> },
              { key: 'o', headerTr: t('ui.oneWayHeader'), numeric: true, widthPct: 20, render: (r) => fmtLocaleEur(r.oneWayAdultEur, locale) },
              { key: 's', headerTr: t('ui.sameDayRt'), numeric: true, widthPct: 20, render: (r) => fmtLocaleEur(r.sameDayReturnEur, locale) },
              { key: 'd', headerTr: t('ui.diffDayRt'), numeric: true, widthPct: 20, render: (r) => fmtLocaleEur(r.openReturnEur, locale) },
            ]}
          />
        )}
        <button type="button" className="cx-btn" data-testid="rivals-agents" onClick={onAgents}>{say.agents}</button>
      </Section>
    </ScreenRoot>
  );
}
