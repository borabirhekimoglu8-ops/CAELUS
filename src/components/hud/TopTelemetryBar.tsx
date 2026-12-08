import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { sha256HexSync } from "../../core/provenance";
import {
  Shield,
  Terminal,
  EyeOff,
  Eye,
  Activity,
  Presentation,
  Contrast,
  Sun,
  Moon,
  Languages,
  ChevronRight,
  Plane,
  Wifi,
} from "lucide-react";
import type { DaemonHealthContract, ProvenanceEnvelope } from "../../../contracts/neon_carbon_bridge";
import { useI18n } from "../../i18n";
import type { AppThemeMode } from "../../styles/themeMode";
import {
  getLatestVramTelemetry,
  subscribeVramTelemetry,
  WDDM_VRAM_BUDGET_MIB,
  type VramTelemetrySnapshot,
} from "../../webgl/vramTelemetryBus";
import { TelemetryNumber } from "../motion/TelemetryNumber";
import { ProvenancePopover } from "../ui/ProvenancePopover";
import { getModulesForSlot, useCarbonDaemonStore } from "../../modules/registry";
import type { VisionModulesContextData } from "../../modules/types";

export interface BreadcrumbContext {
  portAuthority?: string | null;
  coastalFacility?: string | null;
  berth?: string | null;
  vessel?: string | null;
}

interface TopTelemetryBarProps {
  corridorCode: string | null;
  distanceNm: number | null;
  vesselImo: string | null;
  vesselName: string | null;
  daemonHealth?: DaemonHealthContract | null;
  wsConnected?: boolean;
  redacted: boolean;
  boardMode: boolean;
  forensicOpen: boolean;
  /** @deprecated VisionModulesHub decommissioned; retained optional for backward-compatible unit tests */
  visionHubActive?: boolean;
  themeMode?: AppThemeMode;
  offlineMode?: boolean;
  breadcrumb?: BreadcrumbContext;
  visionCtx?: VisionModulesContextData;
  onClickBrand?: () => void;
  onChangeThemeMode?: (mode: AppThemeMode) => void;
  onToggleOfflineMode?: () => void;
  onToggleRedaction: () => void;
  onToggleBoardMode: () => void;
  onToggleForensicHud: () => void;
  /** @deprecated VisionModulesHub decommissioned */
  onOpenVisionHub?: () => void;
  onOpenCommandOS: () => void;
}

export const WDDM_VRAM_OPTIMIZED_TARGET_MIB = 150;

export const TopTelemetryBar: React.FC<TopTelemetryBarProps> = ({
  corridorCode,
  distanceNm,
  vesselImo,
  vesselName,
  daemonHealth: daemonHealthProp,
  wsConnected: wsConnectedProp,
  redacted,
  boardMode,
  forensicOpen,
  themeMode = "color",
  offlineMode = false,
  breadcrumb,
  visionCtx,
  onClickBrand,
  onChangeThemeMode,
  onToggleOfflineMode,
  onToggleRedaction,
  onToggleBoardMode,
  onToggleForensicHud,
  onOpenCommandOS,
}) => {
  const { t, tf, locale, cycleLocale } = useI18n();
  const daemonStore = useCarbonDaemonStore();
  const [showProvenance, setShowProvenance] = useState(false);
  const [vramSnap, setVramSnap] = useState<VramTelemetrySnapshot>(() => getLatestVramTelemetry());

  useEffect(() => subscribeVramTelemetry(setVramSnap), []);

  const daemonHealth = daemonHealthProp !== undefined ? daemonHealthProp : daemonStore.health;
  const wsConnected = wsConnectedProp !== undefined ? wsConnectedProp : daemonStore.wsConnected;
  const sseConnected = daemonStore.sseConnected;
  const daemonOnline = daemonHealth?.status === "OK";
  const airgapStrict = daemonHealth?.airgap_strict ?? daemonStore.airgapStrict;
  const activeTransportLabel =
    wsConnected && sseConnected
      ? "SSE+WS"
      : sseConnected
        ? "SSE"
        : wsConnected
          ? "WS"
          : "HTTP";

  const observedMs = daemonHealth?.timestamp_utc ? Date.parse(daemonHealth.timestamp_utc) : NaN;
  const ageSec = Number.isFinite(observedMs) ? Math.max(0, Math.round((Date.now() - observedMs) / 1000)) : null;
  const freshnessKind: "live" | "stale" | "4d" = !daemonOnline
    ? "4d"
    : ageSec !== null && ageSec > 300
      ? "stale"
      : "live";

  const minUnit = tf("unit-min");
  const freshnessAgeBadge =
    freshnessKind === "stale" && ageSec !== null
      ? ageSec >= 3600
        ? `${Math.floor(ageSec / 3600)}h`
        : `${Math.max(1, Math.floor(ageSec / 60))}${minUnit}`
      : freshnessKind === "live" && ageSec !== null
        ? `${ageSec}s`
        : "4D";

  const provenance: ProvenanceEnvelope = {
    sourceUri: daemonOnline
      ? "http://127.0.0.1:8787/api/health"
      : "local://caelus-offline-vault",
    sourceTier: daemonOnline ? "LIVE_TELEMETRY" : "USER_VAULT",
    observedAtIso: daemonHealth?.timestamp_utc ?? new Date().toISOString(),
    ttlSeconds: 300,
    sha256Hex: sha256HexSync(
      `caelus-health:${daemonOnline ? "online" : "offline"}:${daemonHealth?.version ?? "4.0.0"}:${daemonHealth?.verified_records ?? 0}:${daemonHealth?.timestamp_utc ?? ""}`
    ),
    schemaVersion: daemonHealth?.version ?? "fail-closed",
  };

  // Slot A — Global Command Header & Persistent Workspace Chrome (M41, M48, M47, M46, M44, M42, M43, M49, M50)
  const chromeModules = visionCtx
    ? getModulesForSlot("global_chrome", visionCtx.activeRole, true)
    : [];

  const crumbAuthority = breadcrumb?.portAuthority || tf("breadcrumb-unassigned-authority");
  const crumbFacility = breadcrumb?.coastalFacility || tf("breadcrumb-unassigned-facility");
  const crumbBerth = breadcrumb?.berth || tf("breadcrumb-unassigned-berth");
  const crumbVessel =
    breadcrumb?.vessel || (vesselName && vesselImo ? `${vesselName} (${vesselImo})` : vesselImo) || tf("breadcrumb-unassigned-vessel");

  return (
    <header
      className="caelus-command-header caelus-topbar caelus-no-print"
      data-testid="neon-top-telemetry-bar"
      role="region"
      aria-label={tf("header-region-aria")}
    >
      {/* Left: Anchored Vector CAELUS Emblem/Wordmark + Hierarchy Breadcrumb + Corridor Telemetry */}
      <div style={{ display: "flex", alignItems: "center", gap: "4px", minWidth: "70px", overflow: "hidden", flex: "1 1 0%" }}>
        <button
          type="button"
          data-testid="header-caelus-logo"
          onClick={onClickBrand}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "5px",
            border: "none",
            background: "transparent",
            padding: "0 6px 0 0",
            borderRight: "1px solid var(--caelus-border-subtle)",
            cursor: onClickBrand ? "pointer" : "default",
            flexShrink: 0,
          }}
        >
          <span
            data-testid="caelus-header-brand"
            style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}
          >
            <img
              src="/brand/caelus-logo.svg"
              alt="CAELUS"
              width={22}
              height={22}
              style={{
                display: "block",
                borderRadius: "4px",
                background: "rgba(15, 25, 45, 0.9)",
                border: "1px solid rgba(56, 189, 248, 0.32)",
                padding: "2px",
              }}
            />
            <span
              className="caelus-telemetry-num"
              style={{
                fontSize: "11.5px",
                fontWeight: 800,
                letterSpacing: "0.12em",
                color: "var(--caelus-ink-primary)",
                whiteSpace: "nowrap",
              }}
            >
              {tf("header-brand-wordmark")}
            </span>
          </span>
        </button>

        {/* Top Breadcrumb Bar: Port Authority > Coastal Facility > Berth > Vessel */}
        <nav
          aria-label={tf("breadcrumb-aria")}
          data-testid="header-hierarchy-breadcrumb"
          className="caelus-breadcrumb-bar"
          style={{ flex: "1 1 auto", minWidth: "24px" }}
        >
          <span
            title={tf("breadcrumb-port-authority")}
            style={{ fontWeight: 600, color: "var(--caelus-ink-primary)", overflow: "hidden", textOverflow: "ellipsis" }}
          >
            {crumbAuthority}
          </span>
          <ChevronRight size={10} className="caelus-breadcrumb-sep caelus-breadcrumb-optional" style={{ flexShrink: 0 }} />
          <span title={tf("breadcrumb-coastal-facility")} className="caelus-breadcrumb-optional" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
            {crumbFacility}
          </span>
          <ChevronRight size={10} className="caelus-breadcrumb-sep caelus-breadcrumb-optional" style={{ flexShrink: 0 }} />
          <span title={tf("breadcrumb-berth")} className="caelus-breadcrumb-optional" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
            {crumbBerth}
          </span>
          <ChevronRight size={10} className="caelus-breadcrumb-sep" style={{ flexShrink: 0 }} />
          <span
            title={tf("breadcrumb-vessel")}
            className="caelus-telemetry-num"
            style={{
              fontWeight: 600,
              color: vesselImo ? "var(--caelus-accent-navy)" : "var(--caelus-ink-muted)",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {crumbVessel}
          </span>
        </nav>

        {/* Compact Corridor / Distance Readout (only expands when corridor active) */}
        <div
          className={!corridorCode && distanceNm === null ? "caelus-topbar-corridor-idle" : undefined}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "4px",
            paddingLeft: "5px",
            borderLeft: "1px solid var(--caelus-border-subtle)",
            whiteSpace: "nowrap",
            flexShrink: 0,
          }}
        >
          <span
            className="caelus-telemetry-num"
            data-testid="topbar-corridor-code"
            title={corridorCode ?? tf("status-unselected")}
            style={{ fontSize: "10.5px", fontWeight: 700, color: corridorCode ? "var(--caelus-ink-primary)" : "var(--caelus-ink-muted)" }}
          >
            {corridorCode ?? "—"}
          </span>
          {distanceNm !== null && (
            <span style={{ fontSize: "10.5px", color: "var(--caelus-ink-primary)" }}>
              <TelemetryNumber value={distanceNm} unit={tf("unit-nm")} decimals={1} />
            </span>
          )}
        </div>
      </div>

      {/* Center/Right: Slot A Persistent Chrome (M41, M48, M47, M46, M44, M42, M43, M49, M50) + Telemetry & Controls */}
      <div
        className="caelus-topbar-right-cluster"
        style={{
          display: "flex",
          alignItems: "center",
          gap: "2px",
          flexShrink: 1,
          minWidth: 0,
          overflowX: "auto",
          scrollbarWidth: "none",
          position: "relative",
        }}
      >
        {visionCtx && !boardMode && (
          <div
            data-testid="module-slot-global_chrome"
            data-slot-id="global_chrome"
            style={{ display: "inline-flex", alignItems: "center", gap: "2px", marginRight: "1px" }}
          >
            {chromeModules.map((mod) => {
              const Comp = mod.Component;
              return <Comp key={mod.id} ctx={visionCtx} compact={true} />;
            })}
          </div>
        )}

        <button
          type="button"
          data-testid="topbar-vram-fps-pill"
          aria-pressed={forensicOpen}
          onClick={onToggleForensicHud}
          className="caelus-telemetry-num"
          title={tf("header-vram-title", { target: WDDM_VRAM_OPTIMIZED_TARGET_MIB, budget: WDDM_VRAM_BUDGET_MIB })}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "4px",
            height: "24px",
            padding: "0 5px",
            fontSize: "9.5px",
            fontWeight: 700,
            border: `1px solid ${vramSnap.withinBudget ? (forensicOpen ? "var(--caelus-accent-navy)" : "var(--caelus-border-subtle)") : "var(--caelus-status-halt-fg)"}`,
            borderRadius: "var(--caelus-radius-sm)",
            background: forensicOpen ? "var(--caelus-surface-muted)" : "var(--caelus-surface)",
            color: vramSnap.withinBudget ? "var(--caelus-status-cleared-fg)" : "var(--caelus-status-halt-fg)",
            whiteSpace: "nowrap",
            cursor: "pointer",
          }}
        >
          <span className={`caelus-status-dot ${vramSnap.withinBudget ? "fresh" : "critical"}`} />
          <span>
            {vramSnap.estimatedGpuMiB.toFixed(0)}/{WDDM_VRAM_BUDGET_MIB} {t('ui.unitMibDot')} {vramSnap.fps} {t('ui.unitFps')}
          </span>
        </button>

        <span
          data-testid="topbar-freshness-badge"
          data-freshness={freshnessKind}
          className="caelus-freshness-pill"
          title={
            freshnessKind === "live"
              ? tf("header-freshness-live-title")
              : freshnessKind === "stale"
                ? tf("header-freshness-stale-title", { age: freshnessAgeBadge })
                : tf("header-freshness-4d-title")
          }
          style={{ height: "24px", padding: "0 5px", fontSize: "9.5px", display: "inline-flex", alignItems: "center" }}
        >
          <span
            className={`caelus-status-dot ${freshnessKind === "stale" ? "stale" : "fresh"}`}
            style={{
              flexShrink: 0,
              ...(freshnessKind === "4d" ? { background: "var(--caelus-accent-navy)" } : {}),
            }}
          />
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {freshnessKind === "live"
              ? tf("header-freshness-live", { age: freshnessAgeBadge })
              : freshnessKind === "stale"
                ? tf("header-freshness-stale", { age: freshnessAgeBadge })
                : tf("header-freshness-4d")}
          </span>
        </span>

        <button
          type="button"
          data-testid="topbar-daemon-status-btn"
          onClick={() => setShowProvenance((v) => !v)}
          className="caelus-btn-ghost"
          aria-label={tf("header-daemon-aria")}
          title={
            daemonOnline
              ? tf("diag-daemon-connected", {
                  transport: activeTransportLabel,
                  count: daemonHealth?.verified_records ?? 0,
                })
              : tf("diag-daemon-disconnected")
          }
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "4px",
            height: "24px",
            padding: "0 5px",
            fontSize: "9.5px",
            borderColor: "var(--caelus-border-subtle)",
          }}
        >
          <span className={`caelus-status-dot ${daemonOnline ? "fresh" : "stale"}`} style={{ flexShrink: 0 }} />
          <span className="caelus-telemetry-num" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
            {daemonOnline ? "127.0.0.1:8787" : tf("diag-daemon-disconnected")}
          </span>
        </button>

        <span
          role="img"
          data-testid="topbar-airgap-badge"
          className="caelus-telemetry-num"
          title={airgapStrict ? tf("diag-airgap-enforced") : tf("diag-airgap-open")}
          aria-label={airgapStrict ? tf("diag-airgap-enforced") : tf("diag-airgap-open")}
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            width: "24px",
            height: "24px",
            border: "1px solid var(--caelus-border-strong)",
            borderRadius: "var(--caelus-radius-sm)",
            color: airgapStrict ? "var(--caelus-accent-navy)" : "var(--caelus-status-advisory-fg)",
            background: "var(--caelus-surface-muted)",
          }}
        >
          <Shield size={12} />
        </span>

        {onToggleOfflineMode && (
          <button
            type="button"
            data-testid="offline-mode-toggle"
            aria-pressed={offlineMode}
            onClick={onToggleOfflineMode}
            title={offlineMode ? t("app.offlineActive") : t("app.airplaneMode")}
            aria-label={offlineMode ? t("app.offlineActive") : t("app.airplaneMode")}
            className={offlineMode ? "caelus-btn-primary" : "caelus-btn-ghost"}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: "24px",
              height: "24px",
              padding: 0,
            }}
          >
            {offlineMode ? <Plane size={12} /> : <Wifi size={12} />}
          </button>
        )}

        <button
          type="button"
          data-testid="topbar-locale-switcher-btn"
          onClick={cycleLocale}
          title={tf("header-lang-title")}
          aria-label={tf("header-lang-title")}
          className="caelus-btn-ghost caelus-telemetry-num"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "2px",
            height: "24px",
            padding: "0 5px",
            fontSize: "9.5px",
          }}
        >
          <Languages size={11} />
          <span>{locale.toUpperCase()}</span>
        </button>

        {onChangeThemeMode && (
          <div
            role="group"
            aria-label={t("app.themeSelectorAria")}
            data-testid="topbar-theme-selector"
            className="caelus-theme-segmented"
            title={t("app.monochromeTitle")}
            style={{ height: "24px" }}
          >
            <button
              type="button"
              data-testid="theme-mode-mono-light"
              aria-label={t("app.themeMonoLight")}
              title={t("app.themeMonoLight")}
              aria-pressed={themeMode === "mono-light"}
              onClick={() => onChangeThemeMode("mono-light")}
              className="caelus-theme-seg-btn"
              style={{ padding: "0 3px", height: "18px" }}
            >
              <Sun size={10} />
            </button>
            <button
              type="button"
              data-testid="theme-mode-mono-dark"
              aria-label={t("app.themeMonoDark")}
              title={t("app.themeMonoDark")}
              aria-pressed={themeMode === "mono-dark"}
              onClick={() => onChangeThemeMode("mono-dark")}
              className="caelus-theme-seg-btn"
              style={{ padding: "0 3px", height: "18px" }}
            >
              <Moon size={10} />
            </button>
            <button
              type="button"
              data-testid="theme-mode-color"
              aria-label={t("app.themeColor")}
              title={t("app.themeColor")}
              aria-pressed={themeMode === "color"}
              onClick={() => onChangeThemeMode("color")}
              className="caelus-theme-seg-btn"
              style={{ padding: "0 3px", height: "18px" }}
            >
              <Contrast size={10} />
            </button>
          </div>
        )}

        <button
          type="button"
          data-testid="topbar-redaction-btn"
          onClick={onToggleRedaction}
          aria-pressed={redacted}
          aria-label={tf("header-redaction-title")}
          className={redacted ? "caelus-btn-primary" : "caelus-btn-ghost"}
          title={tf("header-redaction-title")}
          style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "24px", height: "24px", padding: 0 }}
        >
          {redacted ? <EyeOff size={12} /> : <Eye size={12} />}
        </button>

        <button
          type="button"
          data-testid="topbar-board-mode-btn"
          onClick={onToggleBoardMode}
          aria-pressed={boardMode}
          aria-label={tf("header-board-title")}
          className={boardMode ? "caelus-btn-primary" : "caelus-btn-ghost"}
          title={tf("header-board-title")}
          style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "24px", height: "24px", padding: 0 }}
        >
          <Presentation size={12} />
        </button>

        <button
          type="button"
          data-testid="topbar-forensic-hud-btn"
          onClick={onToggleForensicHud}
          aria-pressed={forensicOpen}
          aria-label={tf("header-hud-title")}
          className={forensicOpen ? "caelus-btn-primary" : "caelus-btn-ghost"}
          title={tf("header-hud-title")}
          style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "24px", height: "24px", padding: 0 }}
        >
          <Activity size={12} />
        </button>

        <button
          type="button"
          data-testid="topbar-cmd-os-btn"
          onClick={onOpenCommandOS}
          aria-label={tf("header-cmd-title")}
          className="caelus-btn-ghost caelus-telemetry-num"
          title={tf("header-cmd-title")}
          style={{ display: "inline-flex", alignItems: "center", gap: "2px", height: "24px", padding: "0 5px", fontSize: "9.5px" }}
        >
          <Terminal size={10} />
          <span>{tf("header-cmd-label")}</span>
        </button>

        {showProvenance &&
          (typeof document !== "undefined" && document.body
            ? createPortal(
                <div style={{ position: "fixed", top: "52px", right: "16px", zIndex: 9700 }}>
                  <ProvenancePopover
                    provenance={provenance}
                    lineageSteps={[
                      `1. CARBON caelus_daemon (127.0.0.1:8787 /api/health + /api/v1/snapshot + /api/sse + /api/stream [${activeTransportLabel}])`,
                      "2. Contract: contracts/neon_carbon_bridge.ts (Zero External Fetch)",
                      daemonOnline
                        ? `3. Verified Records: ${daemonHealth?.verified_records ?? 0} • Inbox: ${daemonHealth?.inbox_dir ?? "./inbox"}${daemonStore.workingSetMib != null ? ` • RAM: ${daemonStore.workingSetMib} MiB` : ""}${daemonStore.vaultHeadBlake3 ? ` • Head: ${daemonStore.vaultHeadBlake3.slice(0, 12)}` : ""}`
                        : `3. ${tf("diag-fail-closed-data-missing")}`,
                    ]}
                    onClose={() => setShowProvenance(false)}
                  />
                </div>,
                document.body
              )
            : null)}
      </div>
    </header>
  );
};
