import React, { createContext, useContext } from "react";
import type { ComputedSeaRoute } from "../routing/maritimeSeaRouter";
import type { VerifiedImoVessel } from "../data/imoVesselsRegistry";
import type { QuadCoreEvaluationBundle } from "../core/deterministicQuadEngine";
import type {
  AnnualMaintenanceBreakdown,
  SixChannelCommercialSummary,
} from "../commercial/salesAndClassMaintenance";
import type { ProvenanceEnvelope } from "../../contracts/neon_carbon_bridge";
import { TelemetryNumber } from "../components/motion/TelemetryNumber";
import { useI18n } from "../i18n";
import { sha256HexSync } from "../core/provenance";
import { searchDaemonFts, type HybridSearchHit } from "../core/daemonBridgeClient";
import { useCarbonDaemonStore } from "./carbonDaemonStore";

export type ModuleSlotId =
  | "global_chrome"
  | "globe_bridge_inspector"
  | "ports_authorities"
  | "manifests_commercial"
  | "executive_finance";

export type OperationalRole = "executive" | "bridge" | "compliance";

export interface DecisionNoteEntry {
  readonly id: string;
  readonly text: string;
  readonly createdAtIso: string;
  readonly scenarioName: string;
  readonly sha256Short: string;
}

export interface VisionModulesContextData {
  route: ComputedSeaRoute | null;
  vessel: VerifiedImoVessel | null;
  allVessels: readonly VerifiedImoVessel[];
  evalBundle: QuadCoreEvaluationBundle | null;
  commercial: SixChannelCommercialSummary | null;
  maintenance: AnnualMaintenanceBreakdown | null;
  avgTicketFareEur: number;
  expectedLoadFactorPct: number;
  fuelPriceEurPerTon: number;
  /** The weather the user set; null when nobody has observed or set it. */
  windSpeedKnots: number | null;
  waveHeightMeters: number | null;
  visibilityNm: number | null;
  planLocked: boolean;
  onTogglePlanLock: () => void;
  scenarioName: string;
  onChangeScenarioName: (next: string) => void;
  decisionNotes: readonly DecisionNoteEntry[];
  onAddDecisionNote: (text: string) => void;
  activeRole: OperationalRole;
  onChangeRole: (role: OperationalRole) => void;
  onOpenVoiceLog: () => void;
  onPrintAuthorityRedacted?: () => void;
  onShowProvenance: (envelope: ProvenanceEnvelope, lineage: string[]) => void;
  onNotifySuccess: (msg: string) => void;
  calmNotice: string | null;
}

export interface VisionModuleComponentProps {
  ctx: VisionModulesContextData;
  compact?: boolean;
}

export interface VisionCardSpec {
  id: string;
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
  customProvenance?: Partial<ProvenanceEnvelope>;
  extraFooter?: React.ReactNode;
}

/** A page can draw the fifty cards its own way; without one they are the cards of the old panels. */
export const ModuleCardLook = createContext<((card: VisionCardSpec, onWhy: () => void) => React.ReactNode) | null>(null);

export function buildDaemonModuleSearchUrl(moduleCode: string, query = ""): string {
  const qs = new URLSearchParams({ module: moduleCode.trim() });
  if (query.trim().length > 0) {
    qs.set("q", query.trim());
  }
  return `http://127.0.0.1:8787/api/search?${qs.toString()}`;
}

export async function queryDaemonModuleVaultRecords(
  moduleCode: string,
  query = "",
  limit = 25
): Promise<HybridSearchHit[]> {
  return searchDaemonFts(query, limit, 600, moduleCode);
}

export const VisionModuleCard: React.FC<{
  card: VisionCardSpec;
  onShowProvenance: (envelope: ProvenanceEnvelope, lineage: string[]) => void;
}> = ({ card, onShowProvenance }) => {
  const { tf } = useI18n();
  const daemon = useCarbonDaemonStore();
  const look = useContext(ModuleCardLook);

  const buildEnvelope = (): ProvenanceEnvelope => ({
    sourceUri:
      card.customProvenance?.sourceUri ??
      (daemon.connected
        ? buildDaemonModuleSearchUrl(card.code)
        : `local://caelus-deterministic-engine/${card.code}`),
    sourceTier:
      card.customProvenance?.sourceTier ??
      (daemon.connected ? "LIVE_TELEMETRY" : "USER_VAULT"),
    observedAtIso:
      card.customProvenance?.observedAtIso ??
      daemon.lastHeartbeatIso ??
      new Date().toISOString(),
    ttlSeconds: card.customProvenance?.ttlSeconds ?? 1800,
    sha256Hex:
      card.customProvenance?.sha256Hex ??
      sha256HexSync(`caelus-mod:${card.id}:${card.code}:${String(card.metricValue ?? "null")}`),
    schemaVersion:
      card.customProvenance?.schemaVersion ?? daemon.health?.version ?? "v6.2-offline",
  });

  if (look) return <>{look(card, () => onShowProvenance(buildEnvelope(), card.lineage))}</>;

  const resolvedStatus = card.status ?? (card.metricValue != null ? "fresh" : "stale");
  // Verisi olmayan kartlar ızgaranın sonuna, "Veri bekleyenler" başlığının altına iner (bkz. simplify.css)
  const awaitingData = card.metricValue == null && resolvedStatus !== "fresh";

  return (
    <article
      data-testid={`vision-module-${card.id}`}
      data-module-id={card.id}
      data-module-code={card.code}
      data-commercial-secret={card.commercialSecret ? "true" : undefined}
      data-awaiting-data={awaitingData ? "true" : undefined}
      className={`caelus-module-card ${card.commercialSecret ? "caelus-redacted-print" : ""}`}
    >
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <span className="caelus-telemetry-num caelus-label-xs caelus-module-code">
            {card.id} • {card.code}
          </span>
          <span className={`caelus-status-dot ${resolvedStatus}`} />
        </div>
        <h3 style={{ margin: "4px 0 2px", fontSize: "13px", fontWeight: 700, color: "var(--caelus-ink-primary)" }}>
          {card.title}
        </h3>
        <p style={{ margin: 0, fontSize: "12px", color: "var(--caelus-ink-secondary)", lineHeight: 1.45 }}>
          {card.subtitle}
        </p>
      </div>

      <div
        style={{
          padding: "8px 0",
          borderTop: "1px solid var(--caelus-border-subtle)",
          borderBottom: "1px solid var(--caelus-border-subtle)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          gap: "8px",
        }}
      >
        <span style={{ fontSize: "17px", fontWeight: 700, color: "var(--caelus-accent-navy)" }}>
          <TelemetryNumber
            value={card.metricValue}
            unit={card.metricUnit}
            decimals={card.metricDecimals ?? 0}
            commercialSecret={card.commercialSecret}
          />
        </span>
        <button
          type="button"
          data-testid={`provenance-btn-${card.id}`}
          className="caelus-btn-ghost"
          onClick={() => onShowProvenance(buildEnvelope(), card.lineage)}
          style={{ padding: "2px 7px", fontSize: "12px", borderColor: "var(--caelus-border-subtle)" }}
        >
          {tf("btn-why")}
        </button>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "8px", justifyContent: "space-between" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <span style={{ fontSize: "12px", color: "var(--caelus-ink-secondary)", lineHeight: 1.4 }}>
            {card.detailLine}
          </span>
          {card.actionLabel && card.onAction && (
            <button
              type="button"
              data-testid={`module-action-${card.id}`}
              className="caelus-btn-ghost"
              onClick={card.onAction}
              style={{ padding: "4px 8px", fontSize: "12px", flexShrink: 0 }}
            >
              {card.actionLabel}
            </button>
          )}
        </div>
        {card.extraFooter}
      </div>
    </article>
  );
};
