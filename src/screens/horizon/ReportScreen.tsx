/** The whole line on one page, and the white sheet that goes to print. */
import { useState } from 'react';
import { buildStandaloneHtmlReport, computeExecutiveFeasibilityMetrics } from '../../components/ExecutiveFeasibilityReportView';
import { useFleetVaultStore } from '../../data/fleetVaultStore';
import { MIME, downloadBytes } from '../../exports/download';
import { useI18n } from '../../i18n';
import { useCaelus } from '../../platform/CaelusContext';
import { Kpis, Note, NumberField, ScreenRoot, Section } from '../../ui/primitives';
import { useFinding } from '../finding';
import { REPORT_FINDINGS } from '../reportFindings';
import { fmtLocaleEur, fmtLocaleNum, fmtLocalePct, fmtLocaleSignedEur } from '../screenLocale';
import { StepsPicture } from './Picture';

/** Prints the sheet itself, not the dark page around it. */
function printSheet(html: string) {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
  // The sheet carries names people typed: nothing in it may run.
  frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
  frame.srcdoc = html;
  frame.onload = () => {
    frame.contentWindow?.addEventListener('afterprint', () => frame.remove());
    frame.contentWindow?.print();
  };
  document.body.append(frame);
}

export function ReportScreen() {
  const { t, locale } = useI18n();
  const ctx = useCaelus();
  const { vessel, evalBundle, commercial, maintenance, route } = ctx;
  const vault = useFleetVaultStore();
  const company = vault.companies.find((c) => c.companyId === vault.activeCompanyId) ?? vault.companies[0] ?? null;
  const [price, setPrice] = useState<number | null>(null);
  const metrics = computeExecutiveFeasibilityMetrics({ vessel, evalBundle, commercial, maintenance, vesselCapexEur: price && price > 0 ? price : undefined });
  const say = REPORT_FINDINGS[locale].report;
  const cost = fmtLocaleEur(metrics.estimatedVesselCapexEur, locale);
  const pays = metrics.paybackYears < 99;
  useFinding({
    title: (metrics.annualEbitdaEur >= 0 ? say.leaves : say.loses)(fmtLocaleEur(Math.abs(metrics.annualEbitdaEur), locale)),
    lead: pays ? say.pays(fmtLocaleNum(metrics.paybackYears, 1, locale), cost) : say.never(cost),
  });
  const sheet = () => buildStandaloneHtmlReport({ route, vessel, evalBundle, commercial, maintenance, metrics, locale, companyProfile: company });
  const income = metrics.annualNetRevenueEur;
  const running = income - metrics.annualOperatingFuelPortCrewEur;
  return (
    <ScreenRoot testId="screen-report">
      <Section title={`${route.origin.name} – ${route.destination.name}`} subtitle={company?.legalName}>
        <StepsPicture
          label={`${t('ui.annualRevExpBalanceOpen')}${commercial.operatingDaysPerYear} ${t('ui.operatingDaysClose')}`}
          steps={[
            { id: 'in', name: say.income, from: 0, to: income, whole: true, said: fmtLocaleEur(income, locale) },
            { id: 'run', name: say.running, from: income, to: running, whole: false, said: fmtLocaleSignedEur(-metrics.annualOperatingFuelPortCrewEur, locale) },
            { id: 'keep', name: say.upkeep, from: running, to: metrics.annualEbitdaEur, whole: false, said: fmtLocaleSignedEur(-metrics.annualClassMaintenanceEur, locale) },
            { id: 'left', name: say.left, from: 0, to: metrics.annualEbitdaEur, whole: true, said: fmtLocaleSignedEur(metrics.annualEbitdaEur, locale) },
          ]}
        />
        <Kpis
          testId="executive-4-kpi-grid"
          items={[
            { labelTr: t('report.kpiEbitda'), value: fmtLocalePct(metrics.ebitdaMarginPct, 1, locale) },
            { labelTr: t('report.kpiBreakeven'), value: fmtLocalePct(evalBundle.optimization.breakevenLoadFactorPct, 0, locale) },
            { labelTr: t('report.kpiPaybackNpv'), value: fmtLocaleSignedEur(metrics.fiveYearNpvEur, locale) },
            { labelTr: t('report.kpiSafetyClass'), value: evalBundle.safety.verdictBadgeTr, sub: maintenance.society.nameTr },
          ]}
        />
        <NumberField label={say.price} value={metrics.estimatedVesselCapexEur} min={0} step={100_000} onChange={setPrice} />
        {price === null && <Note>{say.assumed}</Note>}
        <div className="cx-row">
          <button type="button" className="cx-btn primary" data-testid="report-print" onClick={() => printSheet(sheet())}>{t('ui.printSavePdf')}</button>
          <button type="button" className="cx-btn" data-testid="report-download" onClick={() => downloadBytes(sheet(), `CAELUS_Feasibility_${locale.toUpperCase()}_${route.origin.unlocode}_${route.destination.unlocode}.html`, MIME.html)}>{t('ui.downloadReportHtml')}</button>
        </div>
      </Section>
    </ScreenRoot>
  );
}
