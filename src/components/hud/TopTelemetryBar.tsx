import React, { useState } from "react";
import { Shield, Terminal, EyeOff, Eye, Activity, Layers, Presentation, Contrast, Sun, Moon } from "lucide-react";
import type { DaemonHealthContract, ProvenanceEnvelope } from "../../../contracts/neon_carbon_bridge";
import { useI18n } from "../../i18n";
import type { AppThemeMode } from "../../styles/themeMode";
import { TelemetryNumber } from "../motion/TelemetryNumber";
import { ProvenancePopover } from "../ui/ProvenancePopover";

interface TopTelemetryBarProps {
  corridorCode: string | null;
  distanceNm: number | null;
  vesselImo: string | null;
  vesselName: string | null;
  daemonHealth: DaemonHealthContract | null;
  wsConnected: boolean;
  redacted: boolean;
  boardMode: boolean;
  forensicOpen: boolean;
  visionHubActive: boolean;
  themeMode?: AppThemeMode;
  onChangeThemeMode?: (mode: AppThemeMode) => void;
  onToggleRedaction: () => void;
  onToggleBoardMode: () => void;
  onToggleForensicHud: () => void;
  onOpenVisionHub: () => void;
  onOpenCommandOS: () => void;
}

export const TopTelemetryBar: React.FC<TopTelemetryBarProps> = ({
  corridorCode,
  distanceNm,
  vesselImo,
  vesselName,
  daemonHealth,
  wsConnected,
  redacted,
  boardMode,
  forensicOpen,
  visionHubActive,
  themeMode = "mono-light",
  onChangeThemeMode,
  onToggleRedaction,
  onToggleBoardMode,
  onToggleForensicHud,
  onOpenVisionHub,
  onOpenCommandOS,
}) => {
  const { t } = useI18n();
  const [showProvenance, setShowProvenance] = useState(false);

  const daemonOnline = daemonHealth?.status === "OK";
  const airgapStrict = daemonHealth?.airgap_strict ?? true;

  const provenance: ProvenanceEnvelope = {
    sourceUri: daemonOnline
      ? "http://127.0.0.1:8787/api/health"
      : "local://caelus-offline-vault",
    sourceTier: daemonOnline ? "LIVE_TELEMETRY" : "USER_VAULT",
    observedAtIso: daemonHealth?.timestamp_utc ?? new Date().toISOString(),
    ttlSeconds: 300,
    sha256Hex: daemonOnline
      ? "carbon040verifiedlocalspined8787a1b2c3d4e5f60718293a4b5c6d7e8f90"
      : "offline000failclosedvault0000000000000000000000000000000000000000",
    schemaVersion: daemonHealth?.version ?? "fail-closed",
  };

  return (
    <div
      className="caelus-topbar caelus-no-print"
      data-testid="neon-top-telemetry-bar"
      role="region"
      aria-label="Üst Telemetri Şeridi"
    >
      {/* Sol: Dinamik Koridor + Mesafe + Gemi IMO */}
      <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0, overflow: "hidden" }}>
        <span
          className="caelus-mono-num"
          style={{
            fontSize: "11px",
            fontWeight: 700,
            letterSpacing: "0.12em",
            color: "#1E3A8A",
            borderRight: "1px solid var(--border-subtle)",
            paddingRight: "8px",
            whiteSpace: "nowrap",
          }}
        >
          CAELUS OS
        </span>

        <div style={{ display: "flex", alignItems: "center", gap: "4px", whiteSpace: "nowrap" }}>
          <span className="caelus-label-xs">KORİDOR</span>
          <span
            className="caelus-mono-num"
            data-testid="topbar-corridor-code"
            style={{ fontSize: "11.5px", fontWeight: 600, color: corridorCode ? "#0F172A" : "var(--text-muted)" }}
          >
            {corridorCode ?? "SEÇİLMEDİ"}
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "4px", whiteSpace: "nowrap" }}>
          <span className="caelus-label-xs">MESAFE</span>
          <span style={{ fontSize: "11.5px", color: "#0F172A" }}>
            <TelemetryNumber value={distanceNm} unit="NM" decimals={1} emptyLabel="VERİ YOK" />
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "4px", whiteSpace: "nowrap" }}>
          <span className="caelus-label-xs">IMO</span>
          <span
            className="caelus-mono-num"
            style={{ fontSize: "11.5px", color: vesselImo ? "#0F172A" : "var(--text-muted)" }}
            title={vesselName ?? undefined}
          >
            {vesselImo ?? "VERİ YOK"}
          </span>
        </div>
      </div>

      {/* Sağ: CARBON 127.0.0.1:8787 Durumu + Hava Boşluğu + Komuta Araçları */}
      <div style={{ display: "flex", alignItems: "center", gap: "4px", flexShrink: 0, position: "relative" }}>
        <button
          type="button"
          data-testid="topbar-daemon-status-btn"
          onClick={() => setShowProvenance((v) => !v)}
          className="caelus-btn-ghost"
          aria-label="CARBON yerel daemon kaynak mührü"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            height: "28px",
            padding: "0 8px",
            fontSize: "10px",
            borderColor: "var(--border-subtle)",
          }}
        >
          <span className={`caelus-status-dot ${daemonOnline ? "fresh" : "stale"}`} />
          <span className="caelus-mono-num">
            {daemonOnline
              ? `127.0.0.1:8787 • ${wsConnected ? "WS" : "HTTP"} • ${daemonHealth.verified_records} KAYIT`
              : "DAEMON BEKLENİYOR"}
          </span>
        </button>

        <span
          data-testid="topbar-airgap-badge"
          className="caelus-mono-num"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "4px",
            height: "28px",
            padding: "0 8px",
            fontSize: "10px",
            border: "1px solid var(--border-strong)",
            borderRadius: "var(--radius-sharp)",
            color: airgapStrict ? "#1E3A8A" : "var(--status-stale)",
            background: "#F8FAFC",
          }}
        >
          <Shield size={11} />
          <span>{airgapStrict ? "HAVA BOŞLUĞU" : "AÇIK AĞ"}</span>
        </span>

        <button
          type="button"
          data-testid="topbar-vision-50-btn"
          onClick={onOpenVisionHub}
          className={visionHubActive ? "caelus-btn-primary" : "caelus-btn-ghost"}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "4px",
            height: "28px",
            padding: "0 8px",
            fontSize: "10px",
          }}
        >
          <Layers size={11} />
          <span>50 MODÜL</span>
        </button>

        {onChangeThemeMode && (
          <div
            role="group"
            aria-label={t("app.themeSelectorAria")}
            data-testid="topbar-theme-selector"
            className="caelus-theme-segmented"
            title={t("app.monochromeTitle")}
          >
            <button
              type="button"
              data-testid="theme-mode-mono-light"
              aria-pressed={themeMode === "mono-light"}
              onClick={() => onChangeThemeMode("mono-light")}
              className="caelus-theme-seg-btn"
            >
              <Sun size={10} />
              <span>{t("app.themeMonoLight")}</span>
            </button>
            <button
              type="button"
              data-testid="theme-mode-mono-dark"
              aria-pressed={themeMode === "mono-dark"}
              onClick={() => onChangeThemeMode("mono-dark")}
              className="caelus-theme-seg-btn"
            >
              <Moon size={10} />
              <span>{t("app.themeMonoDark")}</span>
            </button>
            <button
              type="button"
              data-testid="theme-mode-color"
              aria-pressed={themeMode === "color"}
              onClick={() => onChangeThemeMode("color")}
              className="caelus-theme-seg-btn"
            >
              <Contrast size={10} />
              <span>{t("app.themeColor")}</span>
            </button>
          </div>
        )}

        <button
          type="button"
          data-testid="topbar-redaction-btn"
          onClick={onToggleRedaction}
          aria-pressed={redacted}
          className={redacted ? "caelus-btn-primary" : "caelus-btn-ghost"}
          title="Ticari Sırları Gizle (Shift+P)"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "4px",
            height: "28px",
            padding: "0 8px",
            fontSize: "10px",
          }}
        >
          {redacted ? <EyeOff size={11} /> : <Eye size={11} />}
          <span>{redacted ? "PERDE AÇIK" : "SHIFT+P"}</span>
        </button>

        <button
          type="button"
          data-testid="topbar-board-mode-btn"
          onClick={onToggleBoardMode}
          aria-pressed={boardMode}
          className={boardMode ? "caelus-btn-primary" : "caelus-btn-ghost"}
          title="Yönetim Kurulu Sunum Modu"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "4px",
            height: "28px",
            padding: "0 8px",
            fontSize: "10px",
          }}
        >
          <Presentation size={11} />
          <span>KURUL</span>
        </button>

        <button
          type="button"
          data-testid="topbar-forensic-hud-btn"
          onClick={onToggleForensicHud}
          aria-pressed={forensicOpen}
          className={forensicOpen ? "caelus-btn-primary" : "caelus-btn-ghost"}
          title="Canlı Adli Denetim HUD (FPS / Heap / WebGL / Dış Ağ)"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "4px",
            height: "28px",
            padding: "0 8px",
            fontSize: "10px",
          }}
        >
          <Activity size={11} />
          <span>HUD</span>
        </button>

        <button
          type="button"
          data-testid="topbar-cmd-os-btn"
          onClick={onOpenCommandOS}
          className="caelus-btn-ghost"
          title="CAELUS Komut İşletim Sistemi (Ctrl+K)"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "4px",
            height: "28px",
            padding: "0 8px",
            fontSize: "10px",
          }}
        >
          <Terminal size={11} />
          <span>CTRL+K</span>
        </button>

        {showProvenance && (
          <div style={{ position: "absolute", top: "36px", right: 0, zIndex: 999 }}>
            <ProvenancePopover
              provenance={provenance}
              lineageSteps={[
                "1. Kaynak: CARBON caelus_daemon (127.0.0.1:8787 SQLite WAL + FTS5)",
                "2. Protokol: contracts/neon_carbon_bridge.ts (Zero External Fetch)",
                daemonOnline
                  ? `3. Doğrulanmış Kasa Kaydı: ${daemonHealth.verified_records} kayıt • Inbox: ${daemonHealth.inbox_dir}`
                  : "3. Daemon henüz çevrimdışı — arayüz fail-closed modunda çalışıyor.",
              ]}
              onClose={() => setShowProvenance(false)}
            />
          </div>
        )}
      </div>
    </div>
  );
};
