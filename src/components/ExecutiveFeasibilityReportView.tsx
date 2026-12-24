import React, { useState } from 'react';
import { Download, Printer, Maximize2, X } from 'lucide-react';
import { CaelusBrandMark } from './CaelusBrandMark';
import { CAELUS_LETTERHEAD_SVG } from '../brand/caelusLogo';
import {
  getLocalizedReportStrings,
  useI18n,
  type CaelusLocale,
} from '../i18n';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import type { QuadCoreEvaluationBundle } from '../core/deterministicQuadEngine';
import type {
  AnnualMaintenanceBreakdown,
  SixChannelCommercialSummary,
} from '../commercial/salesAndClassMaintenance';
import type { CompanyProfile } from '../contracts/fleetStudioIpc';
import { escapeHtml } from '../exports/boardPackFormat';
import { useFleetVaultStore } from '../data/fleetVaultStore';

export interface FeasibilityExecutiveMetrics {
  annualNetRevenueEur: number;
  annualOperatingFuelPortCrewEur: number;
  annualClassMaintenanceEur: number;
  annualEbitdaEur: number;
  ebitdaMarginPct: number;
  estimatedVesselCapexEur: number;
  paybackYears: number;
  fiveYearNpvEur: number;
}

export function computeExecutiveFeasibilityMetrics(params: {
  vessel: VerifiedImoVessel | null;
  evalBundle: QuadCoreEvaluationBundle;
  commercial: SixChannelCommercialSummary;
  maintenance: AnnualMaintenanceBreakdown;
  /** What the ship costs, when someone knows it; otherwise a rough price by tonnage. */
  vesselCapexEur?: number;
}): FeasibilityExecutiveMetrics {
  const opDays = params.commercial.operatingDaysPerYear;
  const opt = params.evalBundle.optimization;
  const fixedDailyCrewInsurance = params.vessel && params.vessel.grossTonnage > 3000 ? 4600 : 1450;

  const annualOperatingFuelPortCrewEur = Math.round(
    (opt.dailyFuelCostEur + opt.dailyEtsCarbonCostEur + opt.dailyPortDuesEur + fixedDailyCrewInsurance) *
      opDays
  );
  const annualClassMaintenanceEur = params.maintenance.totalAnnualMaintenanceEur;
  const annualNetRevenueEur = params.commercial.annualTotalNetRevenueEur;
  const annualEbitdaEur =
    annualNetRevenueEur - annualOperatingFuelPortCrewEur - annualClassMaintenanceEur;

  const ebitdaMarginPct =
    annualNetRevenueEur > 0
      ? Number(((annualEbitdaEur / annualNetRevenueEur) * 100).toFixed(1))
      : 0;

  // Gerçekçi piyasa gemi yatırım / tahsis değeri (38.8m HSC ~3.2M €, büyük Ro-Pax ~18M €)
  const estimatedVesselCapexEur =
    params.vesselCapexEur ??
    (params.vessel && params.vessel.grossTonnage > 3000 ? 16500000 : 3200000);

  const paybackYears =
    annualEbitdaEur > 10000
      ? Number((estimatedVesselCapexEur / annualEbitdaEur).toFixed(1))
      : 99.0;

  // %10 iskonto oranıyla 5 yıllık Net Bugünkü Değer + 5. yıl %45 hurda/ikinci el gemi değeri
  const discountRate = 0.1;
  let npv = -estimatedVesselCapexEur;
  for (let yr = 1; yr <= 5; yr++) {
    npv += annualEbitdaEur / Math.pow(1 + discountRate, yr);
  }
  npv += (estimatedVesselCapexEur * 0.45) / Math.pow(1 + discountRate, 5);

  return {
    annualNetRevenueEur,
    annualOperatingFuelPortCrewEur,
    annualClassMaintenanceEur,
    annualEbitdaEur: Math.round(annualEbitdaEur),
    ebitdaMarginPct,
    estimatedVesselCapexEur,
    paybackYears,
    fiveYearNpvEur: Math.round(npv),
  };
}

export function buildStandaloneHtmlReport(params: {
  route: ComputedSeaRoute;
  vessel: VerifiedImoVessel | null;
  evalBundle: QuadCoreEvaluationBundle;
  commercial: SixChannelCommercialSummary;
  maintenance: AnnualMaintenanceBreakdown;
  metrics: FeasibilityExecutiveMetrics;
  locale?: CaelusLocale;
  companyProfile?: CompanyProfile | null;
}): string {
  const { route, vessel, evalBundle, commercial, maintenance, metrics, companyProfile } = params;
  const loc = params.locale ?? 'en';
  const lbl = getLocalizedReportStrings(loc, commercial.operatingDaysPerYear);
  const vesselTitle = vessel
    ? `${escapeHtml(vessel.name)} (IMO ${vessel.imo})`
    : loc === 'tr'
      ? 'Planlanan Hat Gemisi'
      : 'Planned Line Vessel';
  const brandAccent = companyProfile?.brandColorHex || '#312E81';
  const companyBannerHtml = companyProfile
    ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;border:1px solid #e2e8f0;border-left:4px solid ${brandAccent};border-radius:6px;margin-bottom:14px;background:#fdfdfe;">
        <div style="display:flex;align-items:center;gap:10px;">
          ${companyProfile.logoDataUrl ? `<img src="${escapeHtml(companyProfile.logoDataUrl)}" alt="${escapeHtml(companyProfile.legalName)}" style="height:28px;max-width:96px;object-fit:contain;" />` : ''}
          <div>
            <div style="font-size:13px;font-weight:700;color:#0f172a;">${escapeHtml(companyProfile.legalName)}</div>
            <div style="font-size:12px;color:#475569;">UN/LOCODE ${escapeHtml(companyProfile.homePortUnLocode)} · ${brandAccent}</div>
          </div>
        </div>
      </div>`
    : '';
  const channelRowsHtml = commercial.channels
    .map(
      (c) =>
        `<tr><td>${c.channelNameTr}</td><td>%${c.sharePct}</td><td>${c.annualPassengers.toLocaleString(lbl.intlLocale)}</td><td>%${c.commissionAndFeePct}</td><td><strong>${c.annualNetRevenueEur.toLocaleString(lbl.intlLocale)} €</strong></td></tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="${loc}">
<head>
<meta charset="utf-8" />
<title>${lbl.title} — ${route.origin.unlocode}-${route.destination.unlocode}</title>
<style>
  body { font-family: 'Segoe UI', Inter, Arial, sans-serif; color: #0f172a; background: #f8fafc; margin: 0; padding: 36px; }
  .sheet { max-width: 980px; margin: 0 auto; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 14px; padding: 36px; }
  h1 { margin: 0 0 6px; color: #0f172a; font-size: 26px; }
  .sub { color: #475569; font-size: 13.5px; margin-bottom: 26px; }
  .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-bottom: 28px; }
  .kpi { background: #F8FAFC; color: #0F172A; padding: 18px; border-radius: 12px; border-top: 4px solid ${brandAccent}; }
  .kpi-title { font-size: 12px; color: #475569; text-transform: uppercase; letter-spacing: 0.04em; }
  .kpi-val { font-size: 22px; font-weight: 700; color: #0F172A; margin: 8px 0 4px; }
  .kpi-sub { font-size: 12px; color: ${brandAccent}; }
  h2 { font-size: 16px; color: ${brandAccent}; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; margin-top: 26px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 10px; }
  th, td { text-align: left; padding: 9px 10px; border-bottom: 1px solid #e2e8f0; }
  th { background: #f1f5f9; color: #334155; font-weight: 600; }
</style>
</head>
<body>
  <div class="sheet">
    <div style="margin-bottom:16px;">${CAELUS_LETTERHEAD_SVG}</div>
    ${companyBannerHtml}
    <div style="margin-bottom:18px;">
      <h1 style="margin:0;">${lbl.title}</h1>
      <div class="sub" style="margin:4px 0 0;">${escapeHtml(route.origin.name)} (${route.origin.unlocode}) → ${escapeHtml(route.destination.name)} (${route.destination.unlocode}) • ${route.totalDistanceNm} NM • ${vesselTitle}</div>
    </div>
    <div class="kpi-grid">
      <div class="kpi">
        <div class="kpi-title">${lbl.kpiEbitda}</div>
        <div class="kpi-val">${metrics.annualEbitdaEur.toLocaleString(lbl.intlLocale)} €</div>
        <div class="kpi-sub">EBITDA: ${metrics.ebitdaMarginPct}%</div>
      </div>
      <div class="kpi">
        <div class="kpi-title">${lbl.kpiBreakeven}</div>
        <div class="kpi-val">${evalBundle.optimization.breakevenLoadFactorPct}%</div>
        <div class="kpi-sub">${evalBundle.optimization.breakevenPassengersPerLeg} Pax / Leg</div>
      </div>
      <div class="kpi">
        <div class="kpi-title">${lbl.kpiPaybackNpv}</div>
        <div class="kpi-val">${metrics.paybackYears < 99 ? `${metrics.paybackYears} yr` : '—'}</div>
        <div class="kpi-sub">NPV: ${metrics.fiveYearNpvEur.toLocaleString(lbl.intlLocale)} €</div>
      </div>
      <div class="kpi">
        <div class="kpi-title">${lbl.kpiSafetyClass}</div>
        <div class="kpi-val">${evalBundle.safety.verdictBadgeTr}</div>
        <div class="kpi-sub">${maintenance.society.nameTr} • UKC ${evalBundle.safety.effectiveUkcMeters} m</div>
      </div>
    </div>
    <h2>${lbl.sectionChannels}</h2>
    <table>
      <thead><tr><th>${lbl.colChannel}</th><th>${lbl.colShare}</th><th>${lbl.colAnnualPax}</th><th>${lbl.colCommission}</th><th>${lbl.colNetRevenue}</th></tr></thead>
      <tbody>${channelRowsHtml}</tbody>
    </table>
    <h2>${lbl.sectionMaintenance} (${maintenance.society.nameTr})</h2>
    <table>
      <tbody>
        <tr><td>${lbl.rowClassSurvey}</td><td>${maintenance.annualClassSurveyEur.toLocaleString(lbl.intlLocale)} €</td></tr>
        <tr><td>${lbl.rowDryDock}</td><td>${maintenance.annualDryDockHullCoatingsEur.toLocaleString(lbl.intlLocale)} €</td></tr>
        <tr><td>${lbl.rowMainEngine}</td><td>${maintenance.annualMainEngineOverhaulReserveEur.toLocaleString(lbl.intlLocale)} €</td></tr>
        <tr><td>${lbl.rowWaterjet}</td><td>${maintenance.annualWaterjetPropulsionEur.toLocaleString(lbl.intlLocale)} €</td></tr>
        <tr><td>${lbl.rowSafetyCert}</td><td>${maintenance.annualSolasSafetyCertEur.toLocaleString(lbl.intlLocale)} €</td></tr>
        <tr><th>${lbl.rowTotalMaint}</th><th>${maintenance.totalAnnualMaintenanceEur.toLocaleString(lbl.intlLocale)} €</th></tr>
      </tbody>
    </table>
  </div>
</body>
</html>`;
}

interface ExecutiveFeasibilityReportViewProps {
  route: ComputedSeaRoute;
  vessel: VerifiedImoVessel | null;
  evalBundle: QuadCoreEvaluationBundle;
  commercial: SixChannelCommercialSummary;
  maintenance: AnnualMaintenanceBreakdown;
}

export const ExecutiveFeasibilityReportView: React.FC<ExecutiveFeasibilityReportViewProps> = ({
  route,
  vessel,
  evalBundle,
  commercial,
  maintenance,
}) => {
  const { locale, intlLocale, t } = useI18n();
  const fleetVault = useFleetVaultStore();
  const activeCompany =
    fleetVault.companies.find((c) => c.companyId === fleetVault.activeCompanyId) ??
    fleetVault.companies[0] ??
    null;
  const [expandedModal, setExpandedModal] = useState(false);

  const metrics = computeExecutiveFeasibilityMetrics({
    vessel,
    evalBundle,
    commercial,
    maintenance,
  });

  const handleDownloadHtml = () => {
    const html = buildStandaloneHtmlReport({
      route,
      vessel,
      evalBundle,
      commercial,
      maintenance,
      metrics,
      locale,
      companyProfile: activeCompany,
    });
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `CAELUS_Feasibility_${locale.toUpperCase()}_${route.origin.unlocode}_${route.destination.unlocode}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePrintPdf = () => {
    window.print();
  };

  const kpiCards = [
    {
      title: t('report.kpiEbitda'),
      value: `${metrics.annualEbitdaEur.toLocaleString(intlLocale)} €`,
      sub: `EBITDA: ${metrics.ebitdaMarginPct}%`,
    },
    {
      title: t('report.kpiBreakeven'),
      value: `${evalBundle.optimization.breakevenLoadFactorPct}%`,
      sub: `${evalBundle.optimization.breakevenPassengersPerLeg} Pax / Leg`,
    },
    {
      title: t('report.kpiPaybackNpv'),
      value: metrics.paybackYears < 99 ? `${metrics.paybackYears} yr` : '—',
      sub: `NPV: ${metrics.fiveYearNpvEur.toLocaleString(intlLocale)} €`,
    },
    {
      title: t('report.kpiSafetyClass'),
      value: evalBundle.safety.verdictBadgeTr,
      sub: `${maintenance.society.nameTr} • UKC ${evalBundle.safety.effectiveUkcMeters} m`,
    },
  ];

  const renderReportContent = (spacious: boolean) => (
    <div
      data-testid="executive-report-content"
      style={{ display: 'flex', flexDirection: 'column', gap: spacious ? '22px' : '14px' }}
    >
      {/* Rapor Anteti — Resmi CAELUS Marka Bileşeni + Kurumsal Şirket Profili */}
      <div
        style={{
          paddingBottom: '10px',
          borderBottom: `2px solid ${activeCompany?.brandColorHex ?? '#E2E8F0'}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
        }}
      >
        <CaelusBrandMark
          variant="report"
          subtitleTr={
            locale === 'tr'
              ? `${route.origin.unlocode} → ${route.destination.unlocode} Küresel Hat Fizibilite Anteti`
              : `${route.origin.unlocode} → ${route.destination.unlocode} Global Corridor Feasibility Letterhead`
          }
        />
        {activeCompany && (
          <div
            data-testid="m25-company-letterhead"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '5px 10px',
              borderRadius: '6px',
              border: '1px solid var(--caelus-border-subtle)',
              borderLeft: `4px solid ${activeCompany.brandColorHex}`,
              background: 'rgba(11, 20, 38, 0.84)',
            }}
          >
            {activeCompany.logoDataUrl && (
              <img
                src={activeCompany.logoDataUrl}
                alt={activeCompany.legalName}
                style={{ height: '22px', maxWidth: '72px', objectFit: 'contain' }}
              />
            )}
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#F1F5F9' }}>
                {activeCompany.legalName}
              </span>
              <span className="caelus-telemetry-num" style={{ fontSize: '12px', color: '#94A3B8' }}>
                {activeCompany.homePortUnLocode} · {activeCompany.brandColorHex}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Üst İndirme ve Yazdırma Düğmeleri */}
      <div className="no-print" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        <button
          type="button"
          onClick={handleDownloadHtml}
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            background: activeCompany?.brandColorHex ?? 'var(--caelus-accent-btn-gradient)',
            color: '#F8FAFC',
            border: '1px solid rgba(56, 189, 248, 0.45)',
            borderRadius: '8px',
            padding: '9px 12px',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <Download size={14} />
          <span>{t('ui.downloadReportHtml')}</span>
        </button>

        <button
          type="button"
          onClick={handlePrintPdf}
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            background: 'rgba(15, 25, 45, 0.84)',
            color: '#F1F5F9',
            border: '1px solid var(--caelus-border-strong)',
            borderRadius: '8px',
            padding: '9px 12px',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <Printer size={14} />
          <span>{t('ui.printSavePdf')}</span>
        </button>

        {!spacious && (
          <button
            type="button"
            onClick={() => setExpandedModal(true)}
            title={t('ui.fullscreenSpaciousTitle')}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'rgba(15, 25, 45, 0.84)',
              color: '#F1F5F9',
              border: '1px solid var(--caelus-border-subtle)',
              borderRadius: '8px',
              padding: '9px 10px',
              cursor: 'pointer',
            }}
          >
            <Maximize2 size={14} />
          </button>
        )}
      </div>

      {/* 4 BÜYÜK YÖNETİCİ KPI KARTI */}
      <div
        data-testid="executive-4-kpi-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: spacious ? 'repeat(4, 1fr)' : 'repeat(2, 1fr)',
          gap: spacious ? '16px' : '10px',
        }}
      >
        {kpiCards.map((card) => (
          <div
            key={card.title}
            style={{
              background: 'rgba(15, 25, 45, 0.72)',
              border: '1px solid var(--caelus-border-subtle)',
              borderTop: '3px solid #38BDF8',
              borderRadius: '11px',
              padding: spacious ? '18px' : '12px',
            }}
          >
            <div style={{ fontSize: '12px', color: '#94A3B8', fontWeight: 600 }}>{card.title}</div>
            <div
              style={{
                fontSize: spacious ? '23px' : '16px',
                fontWeight: 700,
                color: '#F1F5F9',
                margin: '7px 0 4px',
              }}
            >
              {card.value}
            </div>
            <div style={{ fontSize: '12px', color: '#38BDF8' }}>{card.sub}</div>
          </div>
        ))}
      </div>

      {/* Gelir – Gider Özeti */}
      <div
        style={{
          background: 'rgba(15, 25, 45, 0.72)',
          border: '1px solid var(--caelus-border-subtle)',
          borderRadius: '11px',
          padding: spacious ? '18px' : '12px',
          fontSize: '12px',
        }}
      >
        <div style={{ fontSize: '13px', fontWeight: 700, color: '#F1F5F9', marginBottom: '10px' }}>
          {t('ui.annualRevExpBalanceOpen')}{commercial.operatingDaysPerYear} {t('ui.operatingDaysClose')}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--caelus-border-subtle)' }}>
            <span style={{ color: '#CBD5E1' }}>{t('ui.sixChannelNetTicketRev')}</span>
            <strong style={{ color: '#34D399' }}>+{metrics.annualNetRevenueEur.toLocaleString(intlLocale)} €</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--caelus-border-subtle)' }}>
            <span style={{ color: '#94A3B8' }}>{t('ui.fuelPortCarbonCrewExp')}</span>
            <span style={{ color: '#CBD5E1' }}>-{metrics.annualOperatingFuelPortCrewEur.toLocaleString(intlLocale)} €</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--caelus-border-subtle)' }}>
            <span style={{ color: '#94A3B8' }}>
              {t('ui.classDrydockWaterjetOpen')}{maintenance.society.nameTr})
            </span>
            <span style={{ color: '#CBD5E1' }}>-{metrics.annualClassMaintenanceEur.toLocaleString(intlLocale)} €</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '8px', fontSize: '13.5px', fontWeight: 700, color: '#F1F5F9' }}>
            <span>{t('ui.annualNetOpProfit')}</span>
            <span style={{ color: '#38BDF8' }}>{metrics.annualEbitdaEur.toLocaleString(intlLocale)} €</span>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {renderReportContent(false)}

      {expandedModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 80,
            background: 'rgba(6, 11, 20, 0.80)',
            backdropFilter: 'blur(10px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '32px',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '1080px',
              maxHeight: '90vh',
              overflowY: 'auto',
              background: '#0F192D',
              border: '1px solid var(--caelus-border-strong)',
              borderRadius: '16px',
              padding: '28px 32px',
              boxShadow: 'none',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '20px',
                paddingBottom: '14px',
                borderBottom: '1px solid var(--caelus-border-subtle)',
              }}
            >
              <div>
                <div
                  style={{
                    fontFamily: "'Cormorant Garamond', Georgia, serif",
                    fontSize: '28px',
                    fontWeight: 700,
                    color: '#F1F5F9',
                  }}
                >
                  {t('ui.execFinalFeasibilityTitle')}
                </div>
                <div style={{ fontSize: '13px', color: '#94A3B8' }}>
                  {route.origin.name} ({route.origin.unlocode}) → {route.destination.name} (
                  {route.destination.unlocode}) • {route.totalDistanceNm} {t('ui.nauticalMilesBullet')}{' '}
                  {vessel ? `${vessel.name} (IMO ${vessel.imo})` : 'Planlanan Hat Gemisi'}
                </div>
              </div>

              <button
                type="button"
                className="no-print"
                onClick={() => setExpandedModal(false)}
                style={{
                  background: 'rgba(11, 20, 38, 0.84)',
                  border: '1px solid var(--caelus-border-subtle)',
                  borderRadius: '8px',
                  color: '#F1F5F9',
                  width: '36px',
                  height: '36px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <X size={18} />
              </button>
            </div>

            {renderReportContent(true)}
          </div>
        </div>
      )}
    </>
  );
};
