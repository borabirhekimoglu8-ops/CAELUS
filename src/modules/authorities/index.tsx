import React, { useEffect, useRef, useState } from "react";
import { useI18n } from "../../i18n";
import { tightestLimit, unknownWord } from "../../domain/ports/portLimits";
import { useCarbonDaemonStore } from "../carbonDaemonStore";
import { offlineInboxStore, useOfflineInboxStore } from "../offlineInboxStore";
import { useRapidsLakehouseStore } from "../../data/rapidsLakehouseStore";
import { VisionModuleCard, type VisionModuleComponentProps } from "../types";

/**
 * Ports, Agency & Authorities Operational Modules (M31–M40)
 * Slot C (ports_authorities): dynamically bound to the active UN/LOCODE port pair.
 * - M32 & M36 consume unified `useCarbonDaemonStore` atomically.
 * - M38 (AUTH-CONTRACT) provides local offline File-Picker / Dropzone (Fail-Closed until valid file loaded).
 */

export const ModuleM31AuthShare: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { route, vessel } = ctx;

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M31",
        code: "AUTH-SHARE",
        title: tf("mod-m31-title"),
        subtitle: tf("mod-m31-sub"),
        metricValue: route && vessel ? vessel.loaMeters : null,
        metricUnit: tf("unit-m-loa"),
        metricDecimals: 1,
        detailLine:
          route && vessel
            ? tf("mod-m31-detail", { draft: vessel.draftMeters.toFixed(2) })
            : tf("mod-m31-wait"),
        lineage: ["Policy: [data-commercial-secret='true'].caelus-redacted-print @media print filter"],
        actionLabel: tf("mod-m31-action"),
        onAction: () => {
          if (ctx.onPrintAuthorityRedacted) {
            ctx.onPrintAuthorityRedacted();
          } else if (typeof window !== "undefined") {
            window.print();
          }
          ctx.onNotifySuccess(tf("mod-m31-toast"));
        },
      }}
    />
  );
};

export const ModuleM32AuthAgency: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf, tDiag } = useI18n();
  const daemon = useCarbonDaemonStore();
  const { route } = ctx;

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M32",
        code: "AUTH-AGENCY",
        title: tf("mod-m32-title"),
        subtitle: tf("mod-m32-sub"),
        metricValue: daemon.connected ? daemon.verifiedRecords : null,
        metricUnit: tf("unit-vault-rec"),
        status: daemon.connected ? "fresh" : "stale",
        detailLine: daemon.connected
          ? route
            ? tf("mod-m32-detail", { origin: route.origin.unlocode, dest: route.destination.unlocode })
            : tf("mod-m32-wait")
          : daemon.errorKey
            ? tDiag(daemon.errorKey)
            : tf("mod-m32-wait"),
        lineage: ["Source: unified useCarbonDaemonStore / LocalEntityRegistry (0 hardcoded agencies)"],
      }}
    />
  );
};

export const ModuleM33AuthBorder: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const rapids = useRapidsLakehouseStore();
  const { route, vessel, expectedLoadFactorPct } = ctx;
  const isCrossBorder = route ? route.origin.country !== route.destination.country : false;
  const paxPerLeg = vessel && route ? Math.round((vessel.paxCapacity * expectedLoadFactorPct) / 100) : null;
  const passportQueueMin = paxPerLeg != null ? Math.max(8, Math.round(paxPerLeg / (isCrossBorder ? 11 : 32))) : null;

  const rapidsBadge = rapids.synced && rapids.summary?.modules.includes("M33") ? (
    <div
      data-testid="m33-rapids-parquet-badge"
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
        id: "M33",
        code: "AUTH-BORDER",
        title: tf("mod-m33-title"),
        subtitle: tf("mod-m33-sub"),
        metricValue: passportQueueMin,
        metricUnit: tf("unit-min"),
        detailLine: route
          ? isCrossBorder
            ? tf("mod-m33-detail-intl", { c1: route.origin.country, c2: route.destination.country })
            : tf("mod-m33-detail-dom", { c1: route.origin.country })
          : tf("mod-m33-wait"),
        lineage: [
          "Formula: max(8, expectedPaxPerLeg / (crossBorder ? 11 : 32))",
          ...(rapids.synced && rapids.summary
            ? [`Lakehouse Parquet: ${rapids.summary.filename} (SHA ${rapids.summary.sha256Hex.slice(0, 12)})`]
            : []),
        ],
        extraFooter: rapidsBadge,
      }}
    />
  );
};

export const ModuleM34AuthTz: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { route } = ctx;
  const isCrossBorder = route ? route.origin.country !== route.destination.country : false;

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M34",
        code: "AUTH-TZ",
        title: tf("mod-m34-title"),
        subtitle: tf("mod-m34-sub"),
        metricValue: route ? (isCrossBorder ? 2 : 1) : null,
        metricUnit: tf("unit-jurisdictions"),
        detailLine: route
          ? tf("mod-m34-detail", {
              c1: route.origin.country,
              origin: route.origin.unlocode,
              c2: route.destination.country,
              dest: route.destination.unlocode,
            })
          : tf("mod-m34-wait"),
        lineage: ["Global-First: dynamic route.origin.country & route.destination.country"],
      }}
    />
  );
};

export const ModuleM35AuthDues: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { route, evalBundle } = ctx;
  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M35",
        code: "AUTH-DUES",
        title: tf("mod-m35-title"),
        subtitle: tf("mod-m35-sub"),
        metricValue: evalBundle?.optimization.dailyPortDuesEur ?? null,
        metricUnit: tf("unit-eur-day"),
        commercialSecret: true,
        detailLine: route
          ? tf("mod-m35-detail", { origin: route.origin.unlocode, dest: route.destination.unlocode })
          : tf("mod-m35-wait"),
        lineage: ["Source: evalBundle.optimization.dailyPortDuesEur"],
      }}
    />
  );
};

export const ModuleM36AuthEvents: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf, tDiag } = useI18n();
  const daemon = useCarbonDaemonStore();
  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M36",
        code: "AUTH-EVENTS",
        title: tf("mod-m36-title"),
        subtitle: tf("mod-m36-sub"),
        metricValue: daemon.connected ? daemon.verifiedRecords : null,
        metricUnit: tf("unit-data-nodes"),
        status: daemon.connected ? "fresh" : "stale",
        detailLine: daemon.connected
          ? tf("mod-m36-detail")
          : daemon.errorKey
            ? tDiag(daemon.errorKey)
            : tf("mod-m36-detail"),
        lineage: ["Source: unified useCarbonDaemonStore USER_VAULT inbox CSV/ICS"],
      }}
    />
  );
};

export const ModuleM37AuthMuni: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { route, vessel, evalBundle, expectedLoadFactorPct } = ctx;
  const paxPerLeg = vessel && route ? Math.round((vessel.paxCapacity * expectedLoadFactorPct) / 100) : null;
  const dailyPax =
    paxPerLeg != null && evalBundle ? paxPerLeg * 2 * evalBundle.optimization.recommendedDailyRoundTrips : null;

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M37",
        code: "AUTH-MUNI",
        title: tf("mod-m37-title"),
        subtitle: tf("mod-m37-sub"),
        metricValue: dailyPax,
        metricUnit: tf("unit-pax-day"),
        detailLine: route
          ? tf("mod-m37-detail", { originName: route.origin.name, destName: route.destination.name })
          : tf("mod-m37-wait"),
        lineage: ["Formula: expectedPaxPerLeg * 2 * recommendedDailyRoundTrips"],
      }}
    />
  );
};

export const ModuleM38AuthContract: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const daemon = useCarbonDaemonStore();
  const inbox = useOfflineInboxStore();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);

  useEffect(() => {
    if (daemon.connected && !inbox.m38Contract) {
      void offlineInboxStore.syncM38FromDaemon();
    }
  }, [daemon.connected, inbox.m38Contract]);

  const handleFile = async (file: File | null | undefined) => {
    if (!file) return;
    const text = await file.text();
    const res = offlineInboxStore.ingestM38ContractText(file.name, text);
    if (res.ok) {
      ctx.onNotifySuccess(
        tf("dropzone-m38-loaded", {
          filename: res.record.filename,
          expiry: res.record.expiryDateIso,
          sla: res.record.slaNoticeDays,
        })
      );
    }
  };

  const rec = inbox.m38Contract;

  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M38",
        code: "AUTH-CONTRACT",
        title: tf("mod-m38-title"),
        subtitle: tf("mod-m38-sub"),
        metricValue: rec ? rec.daysRemaining : null,
        metricUnit: tf("unit-days"),
        commercialSecret: true,
        status: rec ? (rec.slaWarning ? "critical" : "fresh") : "stale",
        detailLine: rec
          ? tf("dropzone-m38-loaded", {
              filename: rec.filename,
              expiry: rec.expiryDateIso,
              sla: rec.slaNoticeDays,
            })
          : inbox.m38ErrorKey
            ? tf(inbox.m38ErrorKey)
            : tf("mod-m38-wait"),
        lineage: rec
          ? [
              `Local File: inbox/${rec.filename} (${rec.agencyName})`,
              `Expiry: ${rec.expiryDateIso} | SLA Notice: ${rec.slaNoticeDays}d`,
              `SHA-256: ${rec.sha256Hex}`,
            ]
          : ["Zero-Fake Fail-Closed: remains NO DATA until valid local JSON/PDF metadata is dropped"],
        customProvenance: rec
          ? {
              sourceUri: `local://inbox/${rec.filename}`,
              sourceTier: "USER_VAULT",
              observedAtIso: rec.observedAtIso,
              sha256Hex: rec.sha256Hex,
            }
          : undefined,
        extraFooter: (
          <div
            data-testid="m38-contract-dropzone"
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
              fontSize: "12px",
              color: "var(--caelus-ink-secondary)",
            }}
          >
            <span>{tf("dropzone-m38-prompt")}</span>
            <div style={{ display: "flex", gap: "4px", flexShrink: 0 }}>
              <input
                ref={fileInputRef}
                data-testid="m38-contract-file-input"
                type="file"
                accept=".json,.pdf,.txt"
                aria-label={tf("dropzone-m38-prompt")}
                style={{ display: "none" }}
                onChange={(e) => {
                  void handleFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                className="caelus-btn-ghost"
                style={{ padding: "3px 7px", fontSize: "12px" }}
                onClick={() => fileInputRef.current?.click()}
              >
                {tf("btn-upload")}
              </button>
              {rec && (
                <button
                  type="button"
                  data-testid="m38-contract-clear-btn"
                  className="caelus-btn-ghost"
                  style={{ padding: "3px 7px", fontSize: "12px" }}
                  onClick={() => offlineInboxStore.clearM38Contract()}
                >
                  {tf("dropzone-clear")}
                </button>
              )}
            </div>
          </div>
        ),
      }}
    />
  );
};

export const ModuleM39AuthLang: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { route, avgTicketFareEur } = ctx;
  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M39",
        code: "AUTH-LANG",
        title: tf("mod-m39-title"),
        subtitle: tf("mod-m39-sub"),
        metricValue: 4,
        metricUnit: tf("unit-langs"),
        detailLine: route
          ? tf("mod-m39-detail", { fare: avgTicketFareEur })
          : tf("mod-m39-wait"),
        lineage: ["Source: src/i18n/locales/{tr-TR,en-US,el-GR,fr-FR}.ftl (100% parity)"],
      }}
    />
  );
};

export const ModuleM40AuthSupply: React.FC<VisionModuleComponentProps> = ({ ctx }) => {
  const { tf } = useI18n();
  const { route } = ctx;
  const minDepth = route ? tightestLimit(route.origin.maxDepthMeters, route.destination.maxDepthMeters) : null;
  return (
    <VisionModuleCard
      onShowProvenance={ctx.onShowProvenance}
      card={{
        id: "M40",
        code: "AUTH-SUPPLY",
        title: tf("mod-m40-title"),
        subtitle: tf("mod-m40-sub"),
        metricValue: minDepth,
        metricUnit: tf("unit-m-depth"),
        metricDecimals: 1,
        detailLine: route
          ? tf("mod-m40-detail", {
              origin: route.origin.unlocode,
              d1: route.origin.maxDepthMeters ?? unknownWord(),
              dest: route.destination.unlocode,
              d2: route.destination.maxDepthMeters ?? unknownWord(),
            })
          : tf("mod-m40-wait"),
        lineage: ["Formula: min(origin.maxDepthMeters, destination.maxDepthMeters)"],
      }}
    />
  );
};
