import React from "react";
import { useI18n } from "../../i18n";
import { useCarbonDaemonStore } from "../carbonDaemonStore";
import { VisionModuleCard, type VisionModuleComponentProps } from "../types";

/**
 * Bridge & Vessel Operational Modules (M11–M20)
 * Slot B (globe_bridge_inspector): dynamically bound to the selected vessel/corridor.
 * M15 consumes unified `useCarbonDaemonStore` atomically (zero duplicate polling).
 */

export const ModuleM11BrgStcw: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const roundTrips = ctx.evalBundle?.optimization.recommendedDailyRoundTrips ?? null;
  const oneWayMin = ctx.evalBundle?.optimization.oneWayDurationMinutes ?? null;
  const dailyBridgeHours =
    roundTrips != null && oneWayMin != null
      ? Number(((roundTrips * 2 * oneWayMin) / 60).toFixed(1))
      : null;

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M11",
        code: "BRG-STCW",
        title: tf("mod-m11-title"),
        subtitle: tf("mod-m11-sub"),
        metricValue: dailyBridgeHours,
        metricUnit: tf("unit-hours-day"),
        metricDecimals: 1,
        status: dailyBridgeHours != null ? (dailyBridgeHours > 11 ? "stale" : "fresh") : "stale",
        detailLine:
          dailyBridgeHours != null
            ? dailyBridgeHours <= 11
              ? tf("mod-m11-detail-ok")
              : tf("mod-m11-detail-warn")
            : tf("mod-m11-wait"),
        lineage: ["Formula: (roundTrips * 2 * oneWayDurationMinutes) / 60"],
      }}
    />
  );
};

export const ModuleM12BrgWind: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { route, windSpeedKnots, waveHeightMeters } = ctx;
  const berthingDifficulty = route && windSpeedKnots !== null && waveHeightMeters !== null
    ? Math.min(100, Math.round(windSpeedKnots * 2.8 + waveHeightMeters * 14))
    : null;

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M12",
        code: "BRG-WIND",
        title: tf("mod-m12-title"),
        subtitle: tf("mod-m12-sub"),
        metricValue: berthingDifficulty,
        metricUnit: tf("unit-score-100"),
        status:
          berthingDifficulty != null
            ? berthingDifficulty >= 70
              ? "critical"
              : berthingDifficulty >= 45
                ? "stale"
                : "fresh"
            : "stale",
        detailLine: route
          ? windSpeedKnots === null || waveHeightMeters === null
            ? tf("mod-weather-unknown")
            : tf("mod-m12-detail", { wind: windSpeedKnots.toFixed(1), wave: waveHeightMeters.toFixed(2) })
          : tf("mod-m12-wait"),
        lineage: ["Formula: min(100, windKnots * 2.8 + Hs * 14)"],
      }}
    />
  );
};

export const ModuleM13BrgFog: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf, tDiag } = useI18n();
  const { route, visibilityNm, evalBundle } = ctx;
  const safeSpeed = evalBundle ? (evalBundle.optimization.recommendedSpeedKnots * 0.85).toFixed(1) : "12.0";
  const detailLine = route && visibilityNm === null
    ? tf("mod-weather-unknown")
    : route && visibilityNm !== null
    ? visibilityNm < 2
      ? tDiag("diag-colreg-rule19-visibility", {
          visibility_nm: visibilityNm.toFixed(1),
          threshold_nm: "2.0",
          recommended_safe_speed_kn: safeSpeed,
        })
      : visibilityNm >= 5
        ? tf("mod-m13-detail-clear")
        : tf("mod-m13-detail-fog")
    : tf("mod-m13-wait");

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M13",
        code: "BRG-FOG",
        title: tf("mod-m13-title"),
        subtitle: tf("mod-m13-sub"),
        metricValue: route ? visibilityNm : null,
        metricUnit: tf("unit-nm"),
        metricDecimals: 1,
        status: route && visibilityNm !== null ? (visibilityNm < 2 ? "critical" : visibilityNm < 5 ? "stale" : "fresh") : "stale",
        detailLine,
        lineage: ["Input: visibilityNm vs COLREG Rule 19 (2.0 NM)"],
      }}
    />
  );
};

export const ModuleM14BrgBunker: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { evalBundle, vessel } = ctx;
  const roundTrips = evalBundle?.optimization.recommendedDailyRoundTrips ?? 1;
  const bunkerIntervalDays =
    evalBundle && vessel && evalBundle.optimization.fuelPerRoundTripKg > 0
      ? Math.max(
          1,
          Math.round((vessel.loaMeters * 350) / (evalBundle.optimization.fuelPerRoundTripKg * Math.max(1, roundTrips)))
        )
      : null;

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M14",
        code: "BRG-BUNKER",
        title: tf("mod-m14-title"),
        subtitle: tf("mod-m14-sub"),
        metricValue: bunkerIntervalDays,
        metricUnit: tf("unit-days"),
        detailLine: evalBundle
          ? tf("mod-m14-detail", { fuelKg: Math.round(evalBundle.optimization.fuelPerRoundTripKg) })
          : tf("mod-m14-wait"),
        lineage: ["Formula: (LOA * 350 kg) / (fuelPerRoundTripKg * roundTrips)"],
      }}
    />
  );
};

export const ModuleM15BrgMemo: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf, tDiag } = useI18n();
  const daemon = useCarbonDaemonStore();

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M15",
        code: "BRG-MEMO",
        title: tf("mod-m15-title"),
        subtitle: tf("mod-m15-sub"),
        metricValue: daemon.connected ? daemon.verifiedRecords : null,
        metricUnit: tf("unit-records"),
        status: daemon.connected ? "fresh" : "stale",
        detailLine: daemon.connected
          ? tf("mod-m15-detail-ok", { inbox: daemon.inboxDir ?? "./inbox" })
          : daemon.errorKey
            ? tDiag(daemon.errorKey)
            : tf("mod-m15-wait"),
        lineage: ["Source: unified useCarbonDaemonStore (127.0.0.1:8787/api/health)"],
      }}
    />
  );
};

export const ModuleM16BrgSar: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { route } = ctx;
  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M16",
        code: "BRG-SAR",
        title: tf("mod-m16-title"),
        subtitle: tf("mod-m16-sub"),
        metricValue: route ? 16 : null,
        metricUnit: tf("unit-vhf"),
        detailLine: route
          ? tf("mod-m16-detail", { c1: route.origin.country, c2: route.destination.country })
          : tf("mod-m16-wait"),
        lineage: ["Global Rule: ISO-3166 country codes dynamically bound to route pair"],
      }}
    />
  );
};

export const ModuleM17BrgAlt: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { evalBundle } = ctx;
  const safeSpeed = evalBundle ? Number((evalBundle.optimization.recommendedSpeedKnots * 0.85).toFixed(1)) : null;
  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M17",
        code: "BRG-ALT",
        title: tf("mod-m17-title"),
        subtitle: tf("mod-m17-sub"),
        metricValue: safeSpeed,
        metricUnit: tf("unit-kn"),
        metricDecimals: 1,
        detailLine: evalBundle
          ? tf("mod-m17-detail", { nominal: evalBundle.optimization.recommendedSpeedKnots.toFixed(1) })
          : tf("mod-m17-wait"),
        lineage: ["Formula: recommendedSpeedKnots * 0.85 (heavy weather contingency)"],
      }}
    />
  );
};

export const ModuleM18BrgDock: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { vessel, maintenance } = ctx;
  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M18",
        code: "BRG-DOCK",
        title: tf("mod-m18-title"),
        subtitle: tf("mod-m18-sub"),
        metricValue: maintenance && vessel ? Math.round(maintenance.totalAnnualMaintenanceEur) : null,
        metricUnit: tf("unit-eur-yr"),
        commercialSecret: true,
        detailLine: vessel
          ? tf("mod-m18-detail", { imo: vessel.imo, society: vessel.classificationSociety ?? '—' })
          : tf("mod-m18-wait"),
        lineage: ["Source: evaluateClassAndMaintenanceCosts.totalAnnualMaintenanceEur"],
      }}
    />
  );
};

export const ModuleM19BrgNight: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf, tDiag } = useI18n();
  const { route, evalBundle } = ctx;
  const detailLine =
    evalBundle && route
      ? evalBundle.safety.overallSafe
        ? tf("mod-m19-detail", { minUkc: evalBundle.safety.requiredMinUkcMeters.toFixed(2) })
        : tDiag("diag-z3-ukc-insufficient", {
            corridor: `${route.origin.unlocode}-${route.destination.unlocode}`,
            effective_ukc_m: evalBundle.safety.effectiveUkcMeters.toFixed(2),
            required_ukc_m: evalBundle.safety.requiredMinUkcMeters.toFixed(2),
          })
      : tf("mod-m19-wait");

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M19",
        code: "BRG-NIGHT",
        title: tf("mod-m19-title"),
        subtitle: tf("mod-m19-sub"),
        metricValue: evalBundle?.safety.effectiveUkcMeters ?? null,
        metricUnit: tf("unit-m-ukc"),
        metricDecimals: 2,
        status: evalBundle ? (evalBundle.safety.overallSafe ? "fresh" : "critical") : "stale",
        detailLine,
        lineage: ["Source: evalBundle.safety.effectiveUkcMeters vs requiredMinUkcMeters"],
      }}
    />
  );
};

export const ModuleM20BrgDocs: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { route, vessel } = ctx;
  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M20",
        code: "BRG-DOCS",
        title: tf("mod-m20-title"),
        subtitle: tf("mod-m20-sub"),
        metricValue: route && vessel ? 7 : null,
        metricUnit: tf("unit-fal"),
        detailLine:
          route && vessel
            ? tf("mod-m20-detail", {
                origin: route.origin.unlocode,
                dest: route.destination.unlocode,
                imo: vessel.imo,
              })
            : tf("mod-m20-wait"),
        lineage: ["Standard: IMO FAL Convention Forms 1-7 dynamic corridor package"],
      }}
    />
  );
};
