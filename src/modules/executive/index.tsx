import React, { useEffect, useMemo, useRef, useState } from "react";
import { useCarbonDaemonStore } from "../carbonDaemonStore";
import { useI18n } from "../../i18n";
import { SensitivityTornadoChart, type TornadoDriver } from "../../components/analysis/SensitivityTornadoChart";
import { AbSplitComparePanel } from "../../components/analysis/AbSplitComparePanel";
import type { VerifiedImoVessel } from "../../data/imoVesselsRegistry";
import { useFleetVaultStore } from "../../data/fleetVaultStore";
import { useRapidsLakehouseStore } from "../../data/rapidsLakehouseStore";
import { offlineInboxStore, useOfflineInboxStore } from "../offlineInboxStore";
import { VisionModuleCard, type VisionModuleComponentProps } from "../types";

/**
 * Executive, Finance & Fleet Feasibility Modules (M21–M30, M45 + 2 Charts)
 * Slot E (executive_finance):
 * - M25 triggers clean White A4 print layout.
 * - M45 (WRK-DIFF) provides local offline CSV File-Picker / Dropzone (Fail-Closed until valid CSV loaded).
 * - CHART-TORNADO (SensitivityTornadoChart) & CHART-AB (AbSplitComparePanel).
 */

export const ModuleM21ExecLoan: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const dailyMargin = ctx.evalBundle?.optimization.dailyNetOperatingMarginEur ?? null;
  const annualEbitda =
    dailyMargin != null && ctx.maintenance
      ? Math.round(dailyMargin * 215 - ctx.maintenance.totalAnnualMaintenanceEur)
      : null;

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M21",
        code: "EXEC-LOAN",
        title: tf("mod-m21-title"),
        subtitle: tf("mod-m21-sub"),
        metricValue: annualEbitda,
        metricUnit: tf("unit-eur-yr"),
        commercialSecret: true,
        detailLine: annualEbitda != null ? tf("mod-m21-detail") : tf("mod-m21-wait"),
        lineage: ["Formula: dailyNetOperatingMarginEur * 215 - maintenance.totalAnnualMaintenanceEur"],
      }}
    />
  );
};

export const ModuleM22ExecSplit: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const [partnerSharePct, setPartnerSharePct] = useState<number>(50);
  const dailyMargin = ctx.evalBundle?.optimization.dailyNetOperatingMarginEur ?? null;
  const annualEbitda =
    dailyMargin != null && ctx.maintenance
      ? Math.round(dailyMargin * 215 - ctx.maintenance.totalAnnualMaintenanceEur)
      : null;
  const partnerShare = annualEbitda != null ? Math.round((annualEbitda * partnerSharePct) / 100) : null;

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M22",
        code: "EXEC-SPLIT",
        title: tf("mod-m22-title"),
        subtitle: tf("mod-m22-sub", { share: partnerSharePct }),
        metricValue: partnerShare,
        metricUnit: tf("unit-eur-yr"),
        commercialSecret: true,
        detailLine: tf("mod-m22-detail", { share: partnerSharePct }),
        lineage: [`Formula: annualEbitda * ${partnerSharePct}%`],
        actionLabel: partnerSharePct === 50 ? tf("mod-m22-action-60") : tf("mod-m22-action-50"),
        onAction: () => setPartnerSharePct((p) => (p === 50 ? 60 : 50)),
      }}
    />
  );
};

export const ModuleM23Exec90d: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { evalBundle, maintenance } = ctx;
  const first90DaysCash =
    evalBundle && maintenance
      ? Math.round(
          (evalBundle.optimization.dailyFuelCostEur +
            evalBundle.optimization.dailyPortDuesEur +
            evalBundle.optimization.dailyEtsCarbonCostEur) *
            90 +
            maintenance.totalAnnualMaintenanceEur * 0.25
        )
      : null;

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M23",
        code: "EXEC-90D",
        title: tf("mod-m23-title"),
        subtitle: tf("mod-m23-sub"),
        metricValue: first90DaysCash,
        metricUnit: tf("unit-eur"),
        commercialSecret: true,
        detailLine: first90DaysCash != null ? tf("mod-m23-detail") : tf("mod-m23-wait"),
        lineage: ["Formula: (fuel + portDues + ETS) * 90 + maintenance * 0.25"],
      }}
    />
  );
};

export const ModuleM24ExecBep: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { evalBundle } = ctx;
  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M24",
        code: "EXEC-BEP",
        title: tf("mod-m24-title"),
        subtitle: tf("mod-m24-sub"),
        metricValue: evalBundle?.optimization.breakevenPassengersPerLeg ?? null,
        metricUnit: tf("unit-pax-leg"),
        detailLine: evalBundle
          ? tf("mod-m24-detail", { bep: evalBundle.optimization.breakevenLoadFactorPct.toFixed(1) })
          : tf("mod-m24-wait"),
        lineage: ["Source: evalBundle.optimization.breakevenPassengersPerLeg"],
      }}
    />
  );
};

export const ModuleM25ExecA4: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const fleetVault = useFleetVaultStore();
  const activeCompany =
    fleetVault.companies.find((c) => c.companyId === fleetVault.activeCompanyId) ??
    fleetVault.companies[0] ??
    null;

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M25",
        code: "EXEC-A4",
        title: tf("mod-m25-title"),
        subtitle: tf("mod-m25-sub"),
        metricValue: ctx.route ? 1 : null,
        metricUnit: tf("unit-a4-page"),
        detailLine: tf("mod-m25-detail"),
        lineage: [
          "Print: @media print White A4 portrait 14mm margin + SHA-256 verification seal",
          ...(activeCompany
            ? [`Corporate Brand: ${activeCompany.legalName} (${activeCompany.brandColorHex})`]
            : []),
        ],
        actionLabel: tf("mod-m25-action"),
        onAction: () => {
          if (typeof window !== "undefined") window.print();
          ctx.onNotifySuccess(tf("mod-m25-toast"));
        },
        extraFooter: activeCompany ? (
          <div
            data-testid="m25-brand-badge"
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              fontSize: "10.5px",
              color: "#F1F5F9",
              background: "var(--caelus-surface)",
              border: "1px solid var(--caelus-border-subtle)",
              borderLeft: `3px solid ${activeCompany.brandColorHex}`,
              borderRadius: "4px",
              padding: "4px 8px",
            }}
          >
            {activeCompany.logoDataUrl && (
              <img
                src={activeCompany.logoDataUrl}
                alt={activeCompany.legalName}
                style={{ height: "16px", maxWidth: "48px", objectFit: "contain" }}
              />
            )}
            <span>
              {tf("fleet-m25-brand-badge", {
                company: activeCompany.legalName,
                port: activeCompany.homePortUnLocode,
              })}
            </span>
          </div>
        ) : undefined,
      }}
    />
  );
};

export const ModuleM26ExecFx: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const fxShockDelta = ctx.evalBundle
    ? Math.round(ctx.evalBundle.optimization.dailyFuelCostEur * 0.15 * 215)
    : null;
  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M26",
        code: "EXEC-FX",
        title: tf("mod-m26-title"),
        subtitle: tf("mod-m26-sub"),
        metricValue: fxShockDelta,
        metricUnit: tf("unit-eur-yr-risk"),
        commercialSecret: true,
        status: "stale",
        detailLine: tf("mod-m26-detail", { fuelPrice: ctx.fuelPriceEurPerTon }),
        lineage: ["Formula: dailyFuelCostEur * 0.15 * 215 operating days"],
      }}
    />
  );
};

export const ModuleM27ExecLaunch: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { route, vessel, evalBundle, maintenance } = ctx;
  const launchCostEur =
    route && vessel
      ? Math.round(
          (evalBundle?.optimization.dailyPortDuesEur ?? 0) * 30 +
            (maintenance?.totalAnnualMaintenanceEur ?? 0) * 0.18
        )
      : null;

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M27",
        code: "EXEC-LAUNCH",
        title: tf("mod-m27-title"),
        subtitle: tf("mod-m27-sub"),
        metricValue: launchCostEur,
        metricUnit: tf("unit-eur"),
        commercialSecret: true,
        detailLine: route
          ? tf("mod-m27-detail", { origin: route.origin.unlocode, dest: route.destination.unlocode })
          : tf("mod-m27-wait"),
        lineage: ["Formula: dailyPortDuesEur * 30 + maintenance * 0.18"],
      }}
    />
  );
};

export const ModuleM28ExecFleet: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { route, expectedLoadFactorPct } = ctx;
  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M28",
        code: "EXEC-FLEET",
        title: tf("mod-m28-title"),
        subtitle: tf("mod-m28-sub"),
        metricValue: route ? Math.max(0, 82 - expectedLoadFactorPct) : null,
        metricUnit: tf("unit-pts-threshold"),
        detailLine: route
          ? expectedLoadFactorPct >= 82
            ? tf("mod-m28-detail-triggered")
            : tf("mod-m28-detail-band")
          : tf("mod-m28-wait"),
        lineage: ["Rule: expectedLoadFactorPct >= 82% triggers second-vessel feasibility"],
      }}
    />
  );
};

export const ModuleM29ExecPi: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { vessel } = ctx;
  const insuranceEstEur = vessel ? Math.round(vessel.loaMeters * 1450) : null;
  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M29",
        code: "EXEC-PI",
        title: tf("mod-m29-title"),
        subtitle: tf("mod-m29-sub"),
        metricValue: insuranceEstEur,
        metricUnit: tf("unit-eur-yr"),
        commercialSecret: true,
        detailLine: vessel
          ? tf("mod-m29-detail", { imo: vessel.imo, loa: vessel.loaMeters })
          : tf("mod-m29-wait"),
        lineage: ["Benchmark: vessel.loaMeters * 1450 EUR/m/yr (H&M + P&I)"],
      }}
    />
  );
};

export const ModuleM30ExecGoal: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { commercial, route } = ctx;
  const weightedCommissionPct =
    commercial && commercial.annualGrossTicketRevenueEur > 0
      ? (commercial.annualChannelCommissionEur / commercial.annualGrossTicketRevenueEur) * 100
      : 0;
  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M30",
        code: "EXEC-GOAL",
        title: tf("mod-m30-title"),
        subtitle: tf("mod-m30-sub"),
        metricValue: commercial && route ? Math.round(commercial.annualTotalNetRevenueEur) : null,
        metricUnit: tf("unit-eur-yr-net"),
        commercialSecret: true,
        detailLine:
          commercial && route
            ? tf("mod-m30-detail", { comm: weightedCommissionPct.toFixed(1) })
            : tf("mod-m30-wait"),
        lineage: ["Source: evaluateSixChannelCommercialModel.annualTotalNetRevenueEur"],
      }}
    />
  );
};

export const ModuleM45WrkDiff: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const daemon = useCarbonDaemonStore();
  const inbox = useOfflineInboxStore();
  const rapids = useRapidsLakehouseStore();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);

  useEffect(() => {
    if (daemon.connected && !inbox.m45Variance) {
      void offlineInboxStore.syncM45FromDaemon();
    }
  }, [daemon.connected, inbox.m45Variance]);

  const handleFile = async (file: File | null | undefined) => {
    if (!file) return;
    const text = await file.text();
    const res = offlineInboxStore.ingestM45VoyageCsvText(file.name, text);
    if (res.ok) {
      ctx.onNotifySuccess(
        tf("dropzone-m45-loaded", {
          filename: res.record.filename,
          rows: res.record.rowCount,
          variance: res.record.meanVariancePct.toFixed(1),
        })
      );
    }
  };

  const rec = inbox.m45Variance;

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M45",
        code: "WRK-DIFF",
        title: tf("mod-m45-title"),
        subtitle: tf("mod-m45-sub"),
        metricValue: rec ? rec.meanVariancePct : null,
        metricUnit: tf("unit-pct-var"),
        metricDecimals: 1,
        commercialSecret: true,
        status: rec ? (Math.abs(rec.meanVariancePct) > 10 ? "critical" : "fresh") : "stale",
        detailLine: rec
          ? tf("dropzone-m45-loaded", {
              filename: rec.filename,
              rows: rec.rowCount,
              variance: rec.meanVariancePct.toFixed(1),
            })
          : inbox.m45ErrorKey
            ? tf(inbox.m45ErrorKey)
            : tf("mod-m45-wait"),
        lineage: rec
          ? [
              `Local File: inbox/${rec.filename} (${rec.rowCount} rows)`,
              `Planned=${rec.totalPlanned} vs Actual=${rec.totalActual} (mean ${rec.meanVariancePct}%)`,
              `SHA-256: ${rec.sha256Hex}`,
            ]
          : ["Zero-Fake Fail-Closed: remains NO DATA until local actual voyage CSV is dropped"],
        customProvenance: rec
          ? {
              sourceUri: `local://inbox/${rec.filename}`,
              sourceTier: "USER_VAULT",
              observedAtIso: rec.observedAtIso,
              sha256Hex: rec.sha256Hex,
            }
          : undefined,
        extraFooter: (
          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            {rapids.synced && rapids.summary?.modules.includes("M45") && (
              <div
                data-testid="m45-rapids-parquet-badge"
                className="caelus-telemetry-num"
                style={{
                  fontSize: "10px",
                  fontWeight: 700,
                  color: "var(--caelus-status-cleared-fg)",
                  background: "var(--caelus-status-cleared-bg)",
                  border: "1px solid var(--caelus-status-cleared-fg)",
                  borderRadius: "4px",
                  padding: "3px 7px",
                }}
              >
                {tf("studio-badge-rapids-synced")} ({rapids.summary.rowCount})
              </div>
            )}
            <div
              data-testid="m45-csv-dropzone"
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              void handleFile(e.dataTransfer.files?.[0]);
            }}
            style={{
              border: `1px dashed ${dragOver ? "var(--caelus-accent-navy)" : "var(--caelus-border-strong)"}`,
              borderRadius: "var(--caelus-radius-sm)",
              background: dragOver ? "var(--caelus-surface-hover)" : "var(--caelus-surface-muted)",
              padding: "6px 8px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              fontSize: "10.5px",
              color: "var(--caelus-ink-secondary)",
            }}
          >
            <span>{tf("dropzone-m45-prompt")}</span>
            <div style={{ display: "flex", gap: "4px", flexShrink: 0 }}>
              <input
                ref={fileInputRef}
                data-testid="m45-csv-file-input"
                type="file"
                accept=".csv,.txt"
                aria-label={tf("dropzone-m45-prompt")}
                style={{ display: "none" }}
                onChange={(e) => {
                  void handleFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                className="caelus-btn-ghost"
                style={{ padding: "3px 7px", fontSize: "10px" }}
                onClick={() => fileInputRef.current?.click()}
              >
                {tf("btn-upload")}
              </button>
              {rec && (
                <button
                  type="button"
                  data-testid="m45-csv-clear-btn"
                  className="caelus-btn-ghost"
                  style={{ padding: "3px 7px", fontSize: "10px" }}
                  onClick={() => offlineInboxStore.clearM45VoyageCsv()}
                >
                  {tf("dropzone-clear")}
                </button>
              )}
            </div>
          </div>
          </div>
        ),
      }}
    />
  );
};

export const ModuleChartTornado: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const dailyMargin = ctx.evalBundle?.optimization.dailyNetOperatingMarginEur ?? null;
  const drivers = useMemo<TornadoDriver[]>(() => {
    if (!ctx.evalBundle) return [];
    const opt = ctx.evalBundle.optimization;
    return [
      {
        id: "load-factor",
        labelTr: tf("chart-tornado-driver-load"),
        downsideDeltaEur: -opt.dailyGrossRevenueEur * 0.15,
        upsideDeltaEur: opt.dailyGrossRevenueEur * 0.15,
      },
      {
        id: "ticket-fare",
        labelTr: tf("chart-tornado-driver-fare"),
        downsideDeltaEur: -opt.dailyGrossRevenueEur * 0.15,
        upsideDeltaEur: opt.dailyGrossRevenueEur * 0.15,
      },
      {
        id: "fuel-price",
        labelTr: tf("chart-tornado-driver-fuel"),
        downsideDeltaEur: -opt.dailyFuelCostEur * 0.15,
        upsideDeltaEur: opt.dailyFuelCostEur * 0.15,
      },
      {
        id: "port-dues",
        labelTr: tf("chart-tornado-driver-dues"),
        downsideDeltaEur: -opt.dailyPortDuesEur * 0.15,
        upsideDeltaEur: opt.dailyPortDuesEur * 0.15,
      },
      {
        id: "ets-carbon",
        labelTr: tf("chart-tornado-driver-ets"),
        downsideDeltaEur: -opt.dailyEtsCarbonCostEur * 0.15,
        upsideDeltaEur: opt.dailyEtsCarbonCostEur * 0.15,
      },
    ];
  }, [ctx.evalBundle, tf]);

  return (
    <div data-testid="vision-module-CHART-TORNADO" data-module-id="CHART-TORNADO" data-module-code="EXEC-TORNADO">
      <SensitivityTornadoChart baseDailyMarginEur={dailyMargin} drivers={drivers} />
    </div>
  );
};

export const ModuleChartAbSplit: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const [vesselB, setVesselB] = useState<VerifiedImoVessel | null>(null);
  return (
    <div data-testid="vision-module-CHART-AB" data-module-id="CHART-AB" data-module-code="EXEC-AB-IMO">
      <AbSplitComparePanel
        vesselA={ctx.vessel}
        vesselB={vesselB}
        distanceNm={ctx.route?.totalDistanceNm ?? null}
        fuelPriceEurPerTon={ctx.fuelPriceEurPerTon}
        allVessels={ctx.allVessels}
        onSelectVesselB={setVesselB}
      />
    </div>
  );
};
