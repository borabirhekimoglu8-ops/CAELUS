import React, { useEffect, useState } from "react";
import { sharedWebGLRenderer } from "../../three/sharedWebGLRenderer";
import { embedLocalOffline, evictLocalAiImmediately } from "../../ai/localBrowserFallback";
import {
  CAELUS_DAEMON_ORIGIN,
  getDaemonBearerToken,
  resolveDaemonAuthHeaders,
  setDaemonBearerToken,
} from "../../core/daemonBridgeClient";
import { carbonDaemonStore } from "../../modules/carbonDaemonStore";
import {
  getLatestVramTelemetry,
  subscribeVramTelemetry,
  WDDM_VRAM_BUDGET_MIB,
  type VramTelemetrySnapshot,
} from "../../webgl/vramTelemetryBus";
import { TelemetryNumber } from "../motion/TelemetryNumber";

interface ForensicAuditHudProps {
  open: boolean;
  onClose: () => void;
  daemonOnline: boolean;
  externalRequestCount?: number;
}

interface PerformanceWithMemory extends Performance {
  memory?: {
    usedJSHeapSize: number;
    jsHeapSizeLimit: number;
  };
}

export const ForensicAuditHud: React.FC<ForensicAuditHudProps> = ({
  open,
  onClose,
  daemonOnline,
  externalRequestCount = 0,
}) => {
  const [fps, setFps] = useState<number | null>(null);
  const [heapMb, setHeapMb] = useState<number | null>(null);
  const [canvasCount, setCanvasCount] = useState<number>(0);
  const [vram, setVram] = useState<VramTelemetrySnapshot>(() => getLatestVramTelemetry());
  const [aiStatus, setAiStatus] = useState<string>("HAZIR (YEREL MOTOR • DETERMINİSTİK 384D)");
  const [tokenInput, setTokenInput] = useState<string>(() => getDaemonBearerToken() ?? "");
  const [tokenStatus, setTokenStatus] = useState<string>(() =>
    getDaemonBearerToken() ? "ANAHTAR KAYITLI" : "ANAHTAR GİRİLMEDİ"
  );
  const [testingToken, setTestingToken] = useState<boolean>(false);

  useEffect(() => {
    if (!open) return;
    const unsub = subscribeVramTelemetry(setVram);
    let frames = 0;
    let lastTs = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      frames += 1;
      if (now - lastTs >= 1000) {
        setFps(Math.round((frames * 1000) / (now - lastTs)));
        frames = 0;
        lastTs = now;
        const perfMem = (performance as PerformanceWithMemory).memory;
        setHeapMb(
          perfMem ? Number((perfMem.usedJSHeapSize / (1024 * 1024)).toFixed(1)) : null
        );
        setCanvasCount(document.querySelectorAll("canvas").length);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      unsub();
      cancelAnimationFrame(rafId);
    };
  }, [open]);

  if (!open) return null;

  const webglTel = sharedWebGLRenderer.getTelemetry();
  const vramRatioPct = Math.min(100, Math.round((vram.estimatedGpuMiB / WDDM_VRAM_BUDGET_MIB) * 100));

  const handleTestLocalAiFallback = async () => {
    setAiStatus("YEREL VEKTÖR HESAPLANIYOR...");
    try {
      const res = await embedLocalOffline("UN/LOCODE corridor safety check");
      setAiStatus(`${res.backend.toUpperCase()} • ${res.durationMs}ms • ${res.vector.length}D`);
    } catch {
      setAiStatus("YEREL VEKTÖR MOTORU HATASI");
    }
  };

  const handleSaveAndVerifyToken = async () => {
    const trimmed = tokenInput.trim();
    setDaemonBearerToken(trimmed.length > 0 ? trimmed : null);
    if (!trimmed) {
      setTokenStatus("ANAHTAR TEMİZLENDİ");
      return;
    }
    setTestingToken(true);
    setTokenStatus("DOĞRULANIYOR...");
    try {
      const health = await carbonDaemonStore.refresh();
      if (!health.connected) {
        setTokenStatus("KAYDEDİLDİ • YEREL SERVİS KAPALI");
        return;
      }
      const res = await fetch(`${CAELUS_DAEMON_ORIGIN}/api/v1/agencies?limit=1`, {
        method: "GET",
        cache: "no-store",
        headers: {
          Accept: "application/json",
          ...resolveDaemonAuthHeaders(trimmed),
        },
      });
      if (res.status === 401 || res.status === 403) {
        setTokenStatus("YETKİSİZ ANAHTAR (401)");
      } else if (res.ok) {
        setTokenStatus("EŞLEŞTİRME DOĞRULANDI");
      } else {
        setTokenStatus(`KAYDEDİLDİ (HTTP ${res.status})`);
      }
    } catch {
      setTokenStatus("KAYDEDİLDİ • BAĞLANTI YOK");
    } finally {
      setTestingToken(false);
    }
  };

  const handleClearToken = () => {
    setTokenInput("");
    setDaemonBearerToken(null);
    setTokenStatus("ANAHTAR TEMİZLENDİ");
  };

  return (
    <aside
      data-testid="forensic-audit-hud"
      aria-label="Canlı Adli Denetim Paneli"
      className="caelus-frosted-panel caelus-no-print"
      style={{
        position: "fixed",
        right: "16px",
        top: "58px",
        width: "356px",
        maxWidth: "calc(100vw - 32px)",
        padding: "12px",
        zIndex: 8000,
        background: "rgba(15, 25, 45, 0.90)",
        border: "1px solid var(--caelus-border-strong)",
        color: "#F1F5F9",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
        <span className="caelus-label-xs" style={{ color: "#F1F5F9", fontWeight: 700 }}>
          ADLİ DENETİM · VRAM &amp; FPS DİSİPLİNİ
        </span>
        <button
          type="button"
          className="caelus-btn-ghost"
          onClick={onClose}
          style={{ padding: "2px 6px", fontSize: "10px" }}
        >
          KAPAT
        </button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", fontSize: "12px" }}>
        <div className="caelus-panel" style={{ padding: "8px" }}>
          <div className="caelus-label-xs">ANLIK FPS</div>
          <div style={{ fontSize: "16px", marginTop: "2px", color: "#F1F5F9", fontWeight: 700 }}>
            <TelemetryNumber value={fps ?? vram.fps} unit="FPS" />
          </div>
        </div>

        <div className="caelus-panel" style={{ padding: "8px" }}>
          <div className="caelus-label-xs">WDDM GPU VRAM</div>
          <div
            className="caelus-mono-num"
            data-testid="hud-vram-budget-readout"
            style={{
              fontSize: "14px",
              marginTop: "2px",
              fontWeight: 700,
              color: vram.withinBudget ? "#34D399" : "#F87171",
            }}
          >
            {vram.estimatedGpuMiB.toFixed(1)} / {WDDM_VRAM_BUDGET_MIB} MiB
          </div>
        </div>

        <div className="caelus-panel" style={{ padding: "8px" }}>
          <div className="caelus-label-xs">JS HEAP / DPR</div>
          <div className="caelus-mono-num" style={{ fontSize: "13px", marginTop: "2px", color: "#F1F5F9" }}>
            <TelemetryNumber value={heapMb} unit="MB" decimals={1} /> · {vram.dpr.toFixed(1)}x
          </div>
        </div>

        <div className="caelus-panel" style={{ padding: "8px" }}>
          <div className="caelus-label-xs">DIŞ AĞ / TUVAL</div>
          <div
            className="caelus-mono-num"
            style={{
              fontSize: "13px",
              marginTop: "2px",
              fontWeight: 600,
              color: externalRequestCount === 0 && canvasCount <= 1 ? "#34D399" : "#F87171",
            }}
          >
            {externalRequestCount} DIŞ · {canvasCount}/1 ({webglTel.totalWebglCreated})
          </div>
        </div>
      </div>

      {/* WDDM < 371 MiB progress bar */}
      <div style={{ marginTop: "8px" }}>
        <div
          style={{
            height: "5px",
            width: "100%",
            background: "rgba(148, 179, 214, 0.16)",
            borderRadius: "3px",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              height: "100%",
              width: `${vramRatioPct}%`,
              background: vram.withinBudget ? "#34D399" : "#F87171",
            }}
          />
        </div>
        <div
          className="caelus-mono-num"
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: "10px",
            color: "#94A3B8",
            marginTop: "4px",
          }}
        >
          <span>LRU ÖNBELLEK: {vram.lruEntries} · TAHLİYE: {vram.disposedResources}</span>
          <span>ÇİZİM: {vram.drawCalls}</span>
        </div>
      </div>

      <div style={{ marginTop: "10px", paddingTop: "8px", borderTop: "1px solid var(--caelus-border-subtle)", fontSize: "11px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "6px" }}>
          <span className="caelus-label-xs">CARBON DAEMON</span>
          <span className="caelus-mono-num" style={{ color: daemonOnline ? "#34D399" : "#FBBF24", fontWeight: 600 }}>
            {daemonOnline ? "127.0.0.1:8787 OK" : "BEKLENİYOR"}
          </span>
        </div>
        <div
          data-testid="daemon-token-pairing"
          style={{
            marginBottom: "8px",
            padding: "8px",
            borderRadius: "6px",
            background: "rgba(7, 13, 25, 0.72)",
            border: "1px solid var(--caelus-border-subtle)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "5px" }}>
            <label htmlFor="daemon-bearer-token-input" className="caelus-label-xs">
              OTURUM ANAHTARI (EŞLEŞTİRME)
            </label>
            <span
              data-testid="daemon-token-status"
              className="caelus-mono-num"
              style={{
                fontSize: "9.5px",
                color: tokenStatus.includes("DOĞRULANDI")
                  ? "#34D399"
                  : tokenStatus.includes("YETKİSİZ")
                    ? "#F87171"
                    : "#94A3B8",
              }}
            >
              {tokenStatus}
            </span>
          </div>
          <input
            id="daemon-bearer-token-input"
            data-testid="daemon-token-input"
            type="password"
            autoComplete="off"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="Yerel servis oturum anahtarını girin..."
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: "5px 8px",
              fontSize: "11px",
              borderRadius: "4px",
              border: "1px solid var(--caelus-border-strong)",
              background: "rgba(15, 25, 45, 0.9)",
              color: "#F1F5F9",
              marginBottom: "6px",
            }}
          />
          <div style={{ display: "flex", gap: "6px" }}>
            <button
              type="button"
              data-testid="daemon-token-save-btn"
              className="caelus-btn-primary"
              disabled={testingToken}
              onClick={() => void handleSaveAndVerifyToken()}
              style={{ flex: 1, padding: "4px 8px", fontSize: "10px" }}
            >
              {testingToken ? "TEST EDİLİYOR..." : "KAYDET VE TEST ET"}
            </button>
            <button
              type="button"
              data-testid="daemon-token-clear-btn"
              className="caelus-btn-ghost"
              onClick={handleClearToken}
              style={{ padding: "4px 8px", fontSize: "10px" }}
            >
              TEMİZLE
            </button>
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
          <span className="caelus-label-xs">YEREL AI DURUMU</span>
          <span className="caelus-mono-num" style={{ color: "#CBD5E1", fontSize: "10px" }}>
            {aiStatus}
          </span>
        </div>
        <div style={{ display: "flex", gap: "6px" }}>
          <button
            type="button"
            className="caelus-btn-ghost"
            onClick={handleTestLocalAiFallback}
            style={{ flex: 1, padding: "4px 6px", fontSize: "10px" }}
          >
            YEREL VEKTÖR TEST
          </button>
          <button
            type="button"
            className="caelus-btn-ghost"
            onClick={() => {
              evictLocalAiImmediately();
              setAiStatus("RAM TAHLİYE EDİLDİ");
            }}
            style={{ padding: "4px 6px", fontSize: "10px" }}
          >
            RAM TAHLİYE
          </button>
        </div>
      </div>
    </aside>
  );
};
