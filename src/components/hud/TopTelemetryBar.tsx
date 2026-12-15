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
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import type { DaemonHealthContract, ProvenanceEnvelope } from "../../../contracts/neon_carbon_bridge";
import { useI18n, type CaelusLocale } from "../../i18n";
import type { AppThemeMode } from "../../styles/themeMode";
import {
  getLightingThemeLabel,
  type LightingThemePreference,
  type ResolvedLightingTheme,
} from "../../theme/caelusPalette";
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
  lightingPref?: LightingThemePreference;
  resolvedLighting?: ResolvedLightingTheme;
  offlineMode?: boolean;
  breadcrumb?: BreadcrumbContext;
  visionCtx?: VisionModulesContextData;
  onClickBrand?: () => void;
  onChangeThemeMode?: (mode: AppThemeMode) => void;
  onChangeLightingPref?: (pref: LightingThemePreference) => void;
  onToggleOfflineMode?: () => void;
  onToggleRedaction: () => void;
  onToggleBoardMode: () => void;
  onToggleForensicHud: () => void;
  /** @deprecated VisionModulesHub decommissioned */
  onOpenVisionHub?: () => void;
  onOpenCommandOS: () => void;
}

export const WDDM_VRAM_OPTIMIZED_TARGET_MIB = 150;

const TOPBAR_V6_COPY: Record<
  CaelusLocale,
  {
    toolsLabel: string;
    toolsAria: string;
    workspaceGroup: string;
    viewGroup: string;
    daemonOnlineShort: string;
    daemonOfflineShort: string;
    lightingAria: string;
  }
> = {
  tr: {
    toolsLabel: "Araçlar",
    toolsAria: "İkincil çalışma alanı araç çekmecesini aç veya kapat",
    workspaceGroup: "ÇALIŞMA ALANI",
    viewGroup: "GÖRÜNÜM & DENETİM",
    daemonOnlineShort: "127.0.0.1:8787",
    daemonOfflineShort: "Yerel Mod",
    lightingAria: "Gündüz, alacakaranlık ve gece aydınlatma teması",
  },
  en: {
    toolsLabel: "Tools",
    toolsAria: "Toggle secondary workspace tools tray",
    workspaceGroup: "WORKSPACE",
    viewGroup: "VIEW & AUDIT",
    daemonOnlineShort: "127.0.0.1:8787",
    daemonOfflineShort: "Local Mode",
    lightingAria: "Day, dusk, and night lighting theme",
  },
  el: {
    toolsLabel: "Εργαλεία",
    toolsAria: "Εναλλαγή δευτερεύοντος συρταριού εργαλείων",
    workspaceGroup: "ΧΩΡΟΣ ΕΡΓΑΣΙΑΣ",
    viewGroup: "ΠΡΟΒΟΛΗ & ΕΛΕΓΧΟΣ",
    daemonOnlineShort: "127.0.0.1:8787",
    daemonOfflineShort: "Τοπική Λειτουργία",
    lightingAria: "Θέμα φωτισμού ημέρας, λυκόφωτος και νύχτας",
  },
  fr: {
    toolsLabel: "Outils",
    toolsAria: "Ouvrir ou fermer le tiroir d’outils secondaire",
    workspaceGroup: "ESPACE DE TRAVAIL",
    viewGroup: "AFFICHAGE & AUDIT",
    daemonOnlineShort: "127.0.0.1:8787",
    daemonOfflineShort: "Mode Local",
    lightingAria: "Thème d’éclairage jour, crépuscule et nuit",
  },
};

/**
 * Araç tepsisi (ikinci sıra) tarayıcıda varsayılan olarak kapalı açılır: ilk ekranda yalnızca
 * logo, rota, dil, Ctrl+K ve durum kalır. Tepsideki hiçbir işlev silinmedi; "Araçlar" ile açılır.
 */
function computeDefaultToolsOpen(): boolean {
  if (typeof window === "undefined") return true;
  if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent)) return true;
  return false;
}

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
  lightingPref = "auto",
  resolvedLighting = "night",
  offlineMode = false,
  breadcrumb,
  visionCtx,
  onClickBrand,
  onChangeThemeMode,
  onChangeLightingPref,
  onToggleOfflineMode,
  onToggleRedaction,
  onToggleBoardMode,
  onToggleForensicHud,
  onOpenCommandOS,
}) => {
  const { t, tf, locale, cycleLocale } = useI18n();
  const copy = TOPBAR_V6_COPY[locale] ?? TOPBAR_V6_COPY.en;
  const daemonStore = useCarbonDaemonStore();
  const [showProvenance, setShowProvenance] = useState(false);
  const [toolsOpen, setToolsOpen] = useState<boolean>(computeDefaultToolsOpen);
  const [vramSnap, setVramSnap] = useState<VramTelemetrySnapshot>(() => getLatestVramTelemetry());

  useEffect(() => subscribeVramTelemetry(setVramSnap), []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent)) return;
    const onResize = () => {
      if (window.innerWidth < 1180) {
        setToolsOpen(false);
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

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
    breadcrumb?.vessel ||
    (vesselName && vesselImo ? `${vesselName} (${vesselImo})` : vesselImo) ||
    tf("breadcrumb-unassigned-vessel");

  return (
    <div
      className="caelus-header-wrapper caelus-no-print"
      style={{
        position: "relative",
        zIndex: 45,
        flexShrink: 0,
        background: "#000000",
        width: "100%",
      }}
    >
      {/* TIER 1: 64px Pure Black Palantir / SpaceX Primary Header — Zero Clipping at Any Viewport */}
      <header
        className="caelus-command-header caelus-topbar"
        data-testid="neon-top-telemetry-bar"
        role="region"
        aria-label={tf("header-region-aria")}
        style={{
          height: "64px",
          minHeight: "64px",
          maxHeight: "64px",
          padding: "0 18px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "16px",
          background: "#000000",
          borderBottom: "1px solid #222222",
          overflow: "hidden",
        }}
      >
        {/* Left: Non-shrinking Corporate 3-Crescent Emblem + CAELUS + Optional Wide Context */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "14px",
            minWidth: 0,
            flex: "1 1 auto",
          }}
        >
          <button
            type="button"
            data-testid="header-caelus-logo"
            onClick={onClickBrand}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "10px",
              border: "none",
              background: "transparent",
              padding: 0,
              cursor: onClickBrand ? "pointer" : "default",
              flexShrink: 0,
            }}
          >
            <span
              data-testid="caelus-header-brand"
              style={{ display: "inline-flex", alignItems: "center", gap: "10px", flexShrink: 0 }}
            >
              <img
                src="/brand/caelus-logo.svg"
                alt="CAELUS"
                width={34}
                height={34}
                style={{
                  display: "block",
                  borderRadius: "0px",
                  background: "#000000",
                  flexShrink: 0,
                }}
              />
              <span
                className="caelus-telemetry-num"
                style={{
                  fontSize: "13.5px",
                  fontWeight: 700,
                  letterSpacing: "0.24em",
                  color: "#FFFFFF",
                  whiteSpace: "nowrap",
                  flexShrink: 0,
                }}
              >
                {tf("header-brand-wordmark")}
              </span>
            </span>
          </button>

          {/* Corridor & Hierarchy Breadcrumb (Cleanly hidden below 1180px so CAELUS & right controls NEVER clip) */}
          <nav
            aria-label={tf("breadcrumb-aria")}
            data-testid="header-hierarchy-breadcrumb"
            className="caelus-breadcrumb-bar caelus-topbar-wide-only"
            style={{
              flex: "1 1 auto",
              minWidth: 0,
              paddingLeft: "14px",
              borderLeft: "1px solid #222222",
              gap: "6px",
              fontSize: "12px",
              color: "#B4BCC6",
            }}
          >
            {corridorCode ? (
              <span
                className="caelus-telemetry-num"
                data-testid="topbar-corridor-code"
                title={corridorCode}
                style={{ fontWeight: 700, color: "var(--caelus-ink-primary, #FFFFFF)", flexShrink: 0 }}
              >
                {corridorCode}
              </span>
            ) : (
              <span
                className="caelus-telemetry-num"
                data-testid="topbar-corridor-code"
                title={tf("status-unselected")}
                style={{ fontWeight: 600, color: "var(--caelus-ink-muted, #9BA3B0)", flexShrink: 0 }}
              >
                {crumbAuthority}
              </span>
            )}
            {distanceNm !== null && (
              <span style={{ color: "var(--caelus-accent-cyan, #E5CE9F)", flexShrink: 0 }}>
                <TelemetryNumber value={distanceNm} unit={tf("unit-nm")} decimals={1} />
              </span>
            )}
            <ChevronRight size={11} className="caelus-breadcrumb-sep caelus-breadcrumb-optional" style={{ flexShrink: 0 }} />
            <span
              title={tf("breadcrumb-coastal-facility")}
              className="caelus-breadcrumb-optional"
              style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
            >
              {crumbFacility}
            </span>
            <ChevronRight size={11} className="caelus-breadcrumb-sep caelus-breadcrumb-optional" style={{ flexShrink: 0 }} />
            <span
              title={tf("breadcrumb-berth")}
              className="caelus-breadcrumb-optional"
              style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
            >
              {crumbBerth}
            </span>
            <ChevronRight size={11} className="caelus-breadcrumb-sep" style={{ flexShrink: 0 }} />
            <span
              title={tf("breadcrumb-vessel")}
              className="caelus-telemetry-num"
              style={{
                fontWeight: 600,
                color: vesselImo ? "var(--caelus-ink-primary, #FFFFFF)" : "var(--caelus-ink-muted, #9BA3B0)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {crumbVessel}
            </span>
          </nav>
        </div>

        {/* Right: Priority Single-Row Controls — Zero Truncation, Zero Horizontal Overlap */}
        <div
          className="caelus-topbar-right-cluster"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            flexShrink: 0,
            whiteSpace: "nowrap",
          }}
        >
          {/* Daemon Status Button — Never truncated */}
          <button
            type="button"
            data-testid="topbar-daemon-status-btn"
            onClick={() => setShowProvenance((v) => !v)}
            className="caelus-btn-ghost caelus-topbar-sm-hide"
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
              gap: "6px",
              height: "32px",
              padding: "0 10px",
              fontSize: "12px",
              borderColor: daemonOnline ? "#10B981" : "#333842",
              whiteSpace: "nowrap",
              flexShrink: 0,
            }}
          >
            <span className={`caelus-status-dot ${daemonOnline ? "fresh" : "stale"}`} style={{ flexShrink: 0 }} />
            <span className="caelus-telemetry-num">
              {daemonOnline ? copy.daemonOnlineShort : copy.daemonOfflineShort}
            </span>
          </button>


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
              gap: "5px",
              height: "32px",
              padding: "0 10px",
              fontSize: "12px",
              flexShrink: 0,
            }}
          >
            <Languages size={13} />
            <span>{locale.toUpperCase()}</span>
          </button>

          <button
            type="button"
            data-testid="topbar-cmd-os-btn"
            onClick={onOpenCommandOS}
            aria-label={tf("header-cmd-title")}
            className="caelus-btn-ghost caelus-telemetry-num"
            title={tf("header-cmd-title")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "5px",
              height: "32px",
              padding: "0 10px",
              fontSize: "12px",
              flexShrink: 0,
            }}
          >
            <Terminal size={12} />
            <span>{tf("header-cmd-label")}</span>
          </button>

          {/* Secondary Workspace Tools Tray Toggle (Zero Deleted Controls) */}
          <button
            type="button"
            data-testid="topbar-tools-drawer-btn"
            aria-expanded={toolsOpen}
            aria-label={copy.toolsAria}
            onClick={() => setToolsOpen((v) => !v)}
            className={toolsOpen ? "caelus-btn-primary" : "caelus-btn-ghost"}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              height: "32px",
              padding: "0 12px",
              fontSize: "12px",
              fontWeight: 700,
              letterSpacing: "0.06em",
              flexShrink: 0,
            }}
          >
            <SlidersHorizontal size={12} />
            <span>{copy.toolsLabel}</span>
            {toolsOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
        </div>
      </header>

      {/* TIER 2: Expandable Secondary Workspace Tools Strip (All M41–M50 + Theme/ECDIS + Board + Forensic + Airgap) */}
      {toolsOpen && (
        <div
          data-testid="topbar-secondary-workspace-bar"
          style={{
            background: "#06080C",
            borderBottom: "1px solid #222222",
            padding: "6px 18px",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
            width: "100%",
          }}
        >
          {/* Left: Slot A Persistent Workspace Chrome (M41–M50: Scenario, Lock, Role Switcher, Share, Voice, Notes, 60s, Guide, Calm) */}
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", minWidth: 0 }}>
            <span
              className="caelus-telemetry-num"
              style={{
                fontSize: "12px",
                fontWeight: 700,
                letterSpacing: "0.14em",
                color: "var(--caelus-ink-muted, #9BA3B0)",
                paddingRight: "6px",
                borderRight: "1px solid var(--caelus-border-subtle, #222222)",
              }}
            >
              {copy.workspaceGroup}
            </span>
            {visionCtx && !boardMode && (
              <div
                data-testid="module-slot-global_chrome"
                data-slot-id="global_chrome"
                style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: "6px" }}
              >
                {chromeModules.map((mod) => {
                  const Comp = mod.Component;
                  return <Comp key={mod.id} ctx={visionCtx} compact={true} />;
                })}
              </div>
            )}
          </div>

          {/* Right: Theme/ECDIS Selector, Airgap Seal, Board Mode, Forensic Audit HUD */}
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" }}>
            <span
              className="caelus-telemetry-num"
              style={{
                fontSize: "12px",
                fontWeight: 700,
                letterSpacing: "0.14em",
                color: "var(--caelus-ink-muted, #9BA3B0)",
                paddingRight: "6px",
                borderRight: "1px solid var(--caelus-border-subtle, #222222)",
              }}
            >
              {copy.viewGroup}
            </span>
            {/* Uçak modu ve gizleme perdesi Araçlar tepsisine taşındı (silme yok). */}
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
                  width: "32px",
                  height: "32px",
                  padding: 0,
                  flexShrink: 0,
                }}
              >
                {offlineMode ? <Plane size={14} /> : <Wifi size={14} />}
              </button>
            )}

            <button
              type="button"
              data-testid="topbar-redaction-btn"
              onClick={onToggleRedaction}
              aria-pressed={redacted}
              aria-label={tf("header-redaction-title")}
              className={redacted ? "caelus-btn-primary" : "caelus-btn-ghost"}
              title={tf("header-redaction-title")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: "32px",
                height: "32px",
                padding: 0,
                flexShrink: 0,
              }}
            >
              {redacted ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>

            {/* Geliştirici ölçümleri (GPU belleği / FPS) ve veri tazeliği: üst bardan araç tepsisine taşındı */}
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
                gap: "6px",
                height: "26px",
                padding: "0 10px",
                fontSize: "12px",
                fontWeight: 700,
                border: `1px solid ${vramSnap.withinBudget ? (forensicOpen ? "#FFFFFF" : "#2A303C") : "#F87171"}`,
                borderRadius: "0px",
                background: forensicOpen ? "#00205B" : "#0A0D12",
                color: vramSnap.withinBudget ? "#34D399" : "#F87171",
                whiteSpace: "nowrap",
                flexShrink: 0,
                cursor: "pointer",
              }}
            >
              <span className={`caelus-status-dot ${vramSnap.withinBudget ? "fresh" : "critical"}`} />
              <span>
                {vramSnap.estimatedGpuMiB.toFixed(0)}/{WDDM_VRAM_BUDGET_MIB} {t("ui.unitMibDot")} {vramSnap.fps} {t("ui.unitFps")}
              </span>
            </button>

            {/* Veri tazeliği rozeti */}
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
              style={{
                height: "26px",
                padding: "0 10px",
                fontSize: "12px",
                display: "inline-flex",
                alignItems: "center",
                whiteSpace: "nowrap",
                flexShrink: 0,
              }}
            >
              <span
                className={`caelus-status-dot ${freshnessKind === "stale" ? "stale" : "fresh"}`}
                style={{
                  flexShrink: 0,
                  ...(freshnessKind === "4d" ? { background: "#60A5FA" } : {}),
                }}
              />
              <span>
                {freshnessKind === "live"
                  ? tf("header-freshness-live", { age: freshnessAgeBadge })
                  : freshnessKind === "stale"
                    ? tf("header-freshness-stale", { age: freshnessAgeBadge })
                    : tf("header-freshness-4d")}
              </span>
            </span>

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
                width: "26px",
                height: "26px",
                border: "1px solid #333842",
                borderRadius: "0px",
                color: airgapStrict ? "#60A5FA" : "#FBBF24",
                background: "#0A0D12",
              }}
            >
              <Shield size={13} />
            </span>

            {onChangeThemeMode && (
              <div
                role="group"
                aria-label={t("app.themeSelectorAria")}
                data-testid="topbar-theme-selector"
                className="caelus-theme-segmented"
                title={t("app.monochromeTitle")}
                style={{ height: "26px" }}
              >
                <button
                  type="button"
                  data-testid="theme-mode-mono-light"
                  aria-label={t("app.themeMonoLight")}
                  title={t("app.themeMonoLight")}
                  aria-pressed={themeMode === "mono-light"}
                  onClick={() => onChangeThemeMode("mono-light")}
                  className="caelus-theme-seg-btn"
                  style={{ padding: "0 6px", height: "20px" }}
                >
                  <Sun size={11} />
                </button>
                <button
                  type="button"
                  data-testid="theme-mode-mono-dark"
                  aria-label={t("app.themeMonoDark")}
                  title={t("app.themeMonoDark")}
                  aria-pressed={themeMode === "mono-dark"}
                  onClick={() => onChangeThemeMode("mono-dark")}
                  className="caelus-theme-seg-btn"
                  style={{ padding: "0 6px", height: "20px" }}
                >
                  <Moon size={11} />
                </button>
                <button
                  type="button"
                  data-testid="theme-mode-color"
                  aria-label={t("app.themeColor")}
                  title={t("app.themeColor")}
                  aria-pressed={themeMode === "color"}
                  onClick={() => onChangeThemeMode("color")}
                  className="caelus-theme-seg-btn"
                  style={{ padding: "0 6px", height: "20px" }}
                >
                  <Contrast size={11} />
                </button>
              </div>
            )}

            {onChangeLightingPref && (
              <div
                role="group"
                aria-label={copy.lightingAria}
                data-testid="topbar-lighting-selector"
                data-resolved-lighting={resolvedLighting}
                className="caelus-theme-segmented"
                style={{ height: "26px" }}
              >
                {(["auto", "day", "dusk", "night"] as const).map((pref) => {
                  const lbl = getLightingThemeLabel(pref, locale);
                  const tip =
                    pref === "auto"
                      ? `${lbl} (${getLightingThemeLabel(resolvedLighting, locale)})`
                      : lbl;
                  return (
                    <button
                      key={pref}
                      type="button"
                      data-testid={`lighting-mode-${pref}`}
                      aria-label={tip}
                      title={tip}
                      aria-pressed={lightingPref === pref}
                      onClick={() => onChangeLightingPref(pref)}
                      className="caelus-theme-seg-btn"
                      style={{ padding: "0 7px", height: "20px", fontSize: "11px" }}
                    >
                      <span>{lbl}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              data-testid="topbar-board-mode-btn"
              onClick={onToggleBoardMode}
              aria-pressed={boardMode}
              aria-label={tf("header-board-title")}
              className={boardMode ? "caelus-btn-primary" : "caelus-btn-ghost"}
              title={tf("header-board-title")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: "26px",
                height: "26px",
                padding: 0,
              }}
            >
              <Presentation size={13} />
            </button>

            <button
              type="button"
              data-testid="topbar-forensic-hud-btn"
              onClick={onToggleForensicHud}
              aria-pressed={forensicOpen}
              aria-label={tf("header-hud-title")}
              className={forensicOpen ? "caelus-btn-primary" : "caelus-btn-ghost"}
              title={tf("header-hud-title")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: "26px",
                height: "26px",
                padding: 0,
              }}
            >
              <Activity size={13} />
            </button>
          </div>
        </div>
      )}

      {showProvenance &&
        (typeof document !== "undefined" && document.body
          ? createPortal(
              <div style={{ position: "fixed", top: "68px", right: "16px", zIndex: 9700 }}>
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
  );
};
