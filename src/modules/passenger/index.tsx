import React from "react";
import { useI18n } from "../../i18n";
import { useRapidsLakehouseStore } from "../../data/rapidsLakehouseStore";
import { VisionModuleCard, type VisionModuleComponentProps } from "../types";

/**
 * Passenger & Commercial Operational Modules (M01–M10)
 * Slot D (manifests_commercial): M01–M04, M06–M10
 * Slot C (ports_authorities):    M05 (PAX-WALK)
 * Strictly Fail-Closed (`status-no-data`) when corridor/vessel data is absent.
 */

export const ModuleM01PaxView: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { route, vessel, waveHeightMeters } = ctx;
  const comfortScore =
    vessel && route && waveHeightMeters !== null
      ? Math.max(0, Math.min(100, Math.round(100 - waveHeightMeters * 22 + Math.min(18, vessel.loaMeters * 0.15))))
      : null;

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M01",
        code: "PAX-VIEW",
        title: tf("mod-m01-title"),
        subtitle: tf("mod-m01-sub"),
        metricValue: comfortScore,
        metricUnit: tf("unit-score-100"),
        detailLine:
          route && vessel
            ? waveHeightMeters === null
              ? tf("mod-weather-unknown")
              : tf("mod-m01-detail", { wave: waveHeightMeters.toFixed(2), loa: vessel.loaMeters })
            : tf("mod-m01-wait"),
        lineage: ["Input: waveHeightMeters + vessel.loaMeters", "Formula: 100 - 22*Hs + min(18, 0.15*LOA)"],
      }}
    />
  );
};

export const ModuleM02PaxSenior: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { route, vessel, waveHeightMeters } = ctx;
  const comfortScore =
    vessel && route && waveHeightMeters !== null
      ? Math.max(0, Math.min(100, Math.round(100 - waveHeightMeters * 22 + Math.min(18, vessel.loaMeters * 0.15))))
      : null;
  const seniorScore =
    comfortScore != null && waveHeightMeters !== null ? Math.max(0, Math.min(100, comfortScore - (waveHeightMeters > 1.5 ? 12 : 0))) : null;

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M02",
        code: "PAX-SENIOR",
        title: tf("mod-m02-title"),
        subtitle: tf("mod-m02-sub"),
        metricValue: seniorScore,
        metricUnit: tf("unit-score-100"),
        detailLine:
          seniorScore != null
            ? seniorScore >= 75
              ? tf("mod-m02-detail-calm")
              : tf("mod-m02-detail-assist")
            : route && vessel
              ? tf("mod-weather-unknown")
              : tf("mod-m02-wait"),
        lineage: ["Formula: comfortScore - (Hs > 1.5m ? 12 : 0)"],
      }}
    />
  );
};

export const ModuleM03PaxValue: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { route, avgTicketFareEur } = ctx;
  const valuePerNm =
    route && route.totalDistanceNm > 0 ? Number((avgTicketFareEur / route.totalDistanceNm).toFixed(2)) : null;

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M03",
        code: "PAX-VALUE",
        title: tf("mod-m03-title"),
        subtitle: tf("mod-m03-sub"),
        metricValue: valuePerNm,
        metricUnit: tf("unit-eur-nm"),
        metricDecimals: 2,
        commercialSecret: true,
        detailLine: route
          ? tf("mod-m03-detail", {
              origin: route.origin.unlocode,
              dest: route.destination.unlocode,
              dist: route.totalDistanceNm.toFixed(1),
            })
          : tf("mod-m03-wait"),
        lineage: ["Formula: avgTicketFareEur / route.totalDistanceNm"],
      }}
    />
  );
};

export const ModuleM04PaxSun: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { route, evalBundle } = ctx;
  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M04",
        code: "PAX-SUN",
        title: tf("mod-m04-title"),
        subtitle: tf("mod-m04-sub"),
        metricValue: evalBundle?.optimization.oneWayDurationMinutes ?? null,
        metricUnit: tf("unit-min"),
        detailLine: route
          ? tf("mod-m04-detail", {
              lat1: route.origin.lat.toFixed(2),
              lat2: route.destination.lat.toFixed(2),
            })
          : tf("mod-m04-wait"),
        lineage: ["Source: computedSeaRoute.origin/destination lat + oneWayDurationMinutes"],
      }}
    />
  );
};

export const ModuleM05PaxWalk: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { route, evalBundle } = ctx;
  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M05",
        code: "PAX-WALK",
        title: tf("mod-m05-title"),
        subtitle: tf("mod-m05-sub"),
        metricValue: evalBundle?.optimization.turnaroundMinutes ?? null,
        metricUnit: tf("unit-min"),
        detailLine: route
          ? tf("mod-m05-detail", { origin: route.origin.unlocode, dest: route.destination.unlocode })
          : tf("mod-m05-wait"),
        lineage: ["Source: evalBundle.optimization.turnaroundMinutes"],
      }}
    />
  );
};

export const ModuleM06PaxGroup: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { route, vessel, avgTicketFareEur } = ctx;
  const groupQuoteEur = vessel?.paxCapacity != null && route ? Math.round(avgTicketFareEur * 30 * 0.88) : null;
  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M06",
        code: "PAX-GROUP",
        title: tf("mod-m06-title"),
        subtitle: tf("mod-m06-sub"),
        metricValue: groupQuoteEur,
        metricUnit: tf("unit-eur"),
        commercialSecret: true,
        detailLine: groupQuoteEur != null ? tf("mod-m06-detail") : tf("mod-m06-wait"),
        lineage: ["Formula: avgTicketFareEur * 30 * 0.88"],
      }}
    />
  );
};

export const ModuleM07PaxHeat: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const rapids = useRapidsLakehouseStore();
  const { route, evalBundle, expectedLoadFactorPct } = ctx;
  const rapidsBadge = rapids.synced && rapids.summary?.modules.includes("M07") ? (
    <div
      data-testid="m07-rapids-parquet-badge"
      className="caelus-telemetry-num"
      style={{
        fontSize: "12px",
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
  ) : undefined;

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M07",
        code: "PAX-HEAT",
        title: tf("mod-m07-title"),
        subtitle: tf("mod-m07-sub"),
        metricValue: route ? expectedLoadFactorPct : null,
        metricUnit: tf("unit-pct"),
        detailLine: evalBundle
          ? tf("mod-m07-detail", { bep: evalBundle.optimization.breakevenLoadFactorPct.toFixed(1) })
          : tf("mod-m07-wait"),
        lineage: [
          "Input: expectedLoadFactorPct vs optimization.breakevenLoadFactorPct",
          ...(rapids.synced && rapids.summary
            ? [`Lakehouse Parquet: ${rapids.summary.filename} (SHA ${rapids.summary.sha256Hex.slice(0, 12)})`]
            : []),
        ],
        extraFooter: rapidsBadge,
      }}
    />
  );
};

export const ModuleM08PaxRefund: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { evalBundle, vessel } = ctx;
  const refundRiskEur =
    evalBundle && vessel?.paxCapacity != null
      ? Math.round(evalBundle.optimization.dailyGrossRevenueEur * 0.06)
      : null;
  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M08",
        code: "PAX-REFUND",
        title: tf("mod-m08-title"),
        subtitle: tf("mod-m08-sub"),
        metricValue: refundRiskEur,
        metricUnit: tf("unit-eur-day"),
        commercialSecret: true,
        detailLine: refundRiskEur != null ? tf("mod-m08-detail") : tf("mod-m08-wait"),
        lineage: ["Formula: dailyGrossRevenueEur * 0.06"],
      }}
    />
  );
};

export const ModuleM09PaxLoad: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { vessel, expectedLoadFactorPct } = ctx;
  const boardingMin =
    vessel?.paxCapacity != null
      ? Math.max(10, Math.round((vessel.paxCapacity * (expectedLoadFactorPct / 100)) / 24))
      : null;
  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M09",
        code: "PAX-LOAD",
        title: tf("mod-m09-title"),
        subtitle: tf("mod-m09-sub"),
        metricValue: boardingMin,
        metricUnit: tf("unit-min"),
        detailLine: vessel
          ? vessel.carCapacity > 0
            ? tf("mod-m09-detail-roro", { cars: vessel.carCapacity })
            : tf("mod-m09-detail-pax")
          : tf("mod-m09-wait"),
        lineage: ["Formula: max(10, (paxCapacity * loadFactor) / 24)"],
      }}
    />
  );
};

export const ModuleM10PaxSeason: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { route, commercial } = ctx;
  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M10",
        code: "PAX-SEASON",
        title: tf("mod-m10-title"),
        subtitle: tf("mod-m10-sub"),
        metricValue: commercial && route ? commercial.operatingDaysPerYear : null,
        metricUnit: tf("unit-days-yr"),
        detailLine: route
          ? tf("mod-m10-detail", { origin: route.origin.unlocode, dest: route.destination.unlocode })
          : tf("mod-m10-wait"),
        lineage: ["Source: commercialSummary.operatingDaysPerYear = 215"],
      }}
    />
  );
};
