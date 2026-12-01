import React from "react";
import type { ComputedSeaRoute } from "../routing/maritimeSeaRouter";
import type { VerifiedImoVessel } from "../data/imoVesselsRegistry";
import type { QuadCoreEvaluationBundle } from "../core/deterministicQuadEngine";
import type {
  AnnualMaintenanceBreakdown,
  SixChannelCommercialSummary,
} from "../commercial/salesAndClassMaintenance";
import type { DaemonHealthContract, ProvenanceEnvelope } from "../../contracts/neon_carbon_bridge";
import { TelemetryNumber } from "../components/motion/TelemetryNumber";

export type VisionPackageId =
  | "passenger"
  | "bridge"
  | "executive"
  | "authorities"
  | "workspace";

export interface VisionModulesContextData {
  route: ComputedSeaRoute | null;
  vessel: VerifiedImoVessel | null;
  allVessels: readonly VerifiedImoVessel[];
  evalBundle: QuadCoreEvaluationBundle | null;
  commercial: SixChannelCommercialSummary | null;
  maintenance: AnnualMaintenanceBreakdown | null;
  daemonHealth: DaemonHealthContract | null;
  avgTicketFareEur: number;
  expectedLoadFactorPct: number;
  fuelPriceEurPerTon: number;
  windSpeedKnots: number;
  waveHeightMeters: number;
  visibilityNm: number;
  planLocked: boolean;
  onTogglePlanLock: () => void;
  onShowProvenance: (envelope: ProvenanceEnvelope, lineage: string[]) => void;
  onNotifySuccess: (msg: string) => void;
}

export interface VisionCardSpec {
  id: number;
  code: string;
  title: string;
  subtitle: string;
  metricValue: number | null;
  metricUnit?: string;
  metricDecimals?: number;
  commercialSecret?: boolean;
  detailLine: string;
  lineage: string[];
  status?: "fresh" | "stale" | "critical";
  actionLabel?: string;
  onAction?: () => void;
}

export const VisionCardGrid: React.FC<{
  cards: VisionCardSpec[];
  daemonHealth: DaemonHealthContract | null;
  onShowProvenance: (envelope: ProvenanceEnvelope, lineage: string[]) => void;
}> = ({ cards, daemonHealth, onShowProvenance }) => {
  const buildEnvelope = (card: VisionCardSpec): ProvenanceEnvelope => ({
    sourceUri:
      daemonHealth?.status === "OK"
        ? `http://127.0.0.1:8787/api/search?module=${card.code}`
        : `local://caelus-deterministic-engine/${card.code}`,
    sourceTier: daemonHealth?.status === "OK" ? "LIVE_TELEMETRY" : "USER_VAULT",
    observedAtIso: daemonHealth?.timestamp_utc ?? new Date().toISOString(),
    ttlSeconds: 1800,
    sha256Hex: `caelus50mod${card.code.toLowerCase().replace(/[^a-z0-9]/g, "")}0000000000000000000000000000000000000000000000`,
    schemaVersion: daemonHealth?.version ?? "v6.1-offline",
  });

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
        gap: "10px",
      }}
    >
      {cards.map((card) => (
        <article
          key={card.id}
          data-testid={`vision-module-${card.id}`}
          className="caelus-panel"
          style={{
            padding: "12px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            gap: "8px",
          }}
        >
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
              <span className="caelus-mono-num caelus-label-xs">
                M{String(card.id).padStart(2, "0")} • {card.code}
              </span>
              <span className={`caelus-status-dot ${card.status ?? (card.metricValue != null ? "fresh" : "stale")}`} />
            </div>
            <h3 style={{ margin: "4px 0 2px", fontSize: "13px", fontWeight: 700, color: "var(--text-primary)" }}>
              {card.title}
            </h3>
            <p style={{ margin: 0, fontSize: "11px", color: "var(--text-secondary)", lineHeight: 1.45 }}>
              {card.subtitle}
            </p>
          </div>

          <div
            style={{
              padding: "8px 0",
              borderTop: "1px solid var(--border-subtle)",
              borderBottom: "1px solid var(--border-subtle)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
              gap: "8px",
            }}
          >
            <span style={{ fontSize: "18px", fontWeight: 700, color: "#1E3A8A" }}>
              <TelemetryNumber
                value={card.metricValue}
                unit={card.metricUnit}
                decimals={card.metricDecimals ?? 0}
                commercialSecret={card.commercialSecret}
                emptyLabel="VERİ YOK"
              />
            </span>
            <button
              type="button"
              className="caelus-btn-ghost"
              onClick={() => onShowProvenance(buildEnvelope(card), card.lineage)}
              style={{ padding: "2px 6px", fontSize: "10px", borderColor: "var(--border-subtle)" }}
            >
              KANIT
            </button>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
            <span style={{ fontSize: "11px", color: "var(--text-secondary)", lineHeight: 1.4 }}>
              {card.detailLine}
            </span>
            {card.actionLabel && card.onAction && (
              <button
                type="button"
                className="caelus-btn-ghost"
                onClick={card.onAction}
                style={{ padding: "4px 8px", fontSize: "10px", flexShrink: 0 }}
              >
                {card.actionLabel}
              </button>
            )}
          </div>
        </article>
      ))}
    </div>
  );
};
