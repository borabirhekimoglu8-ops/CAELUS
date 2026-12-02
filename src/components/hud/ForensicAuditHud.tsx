import React, { useEffect, useState } from "react";
import { sharedWebGLRenderer } from "../../three/sharedWebGLRenderer";
import { embedLocalOffline, evictLocalAiImmediately } from "../../ai/localBrowserFallback";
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
  const [aiStatus, setAiStatus] = useState<string>("BOŞTA (60s RAM TAHLİYE HAZIR)");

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
    setAiStatus("YEREL MODEL YÜKLENİYOR...");
    try {
      const res = await embedLocalOffline("UN/LOCODE corridor safety check");
      setAiStatus(`${res.backend.toUpperCase()} • ${res.durationMs}ms • ${res.vector.length}D`);
    } catch {
      setAiStatus("YEREL /models/ ÖNBELLEĞİ BEKLENİYOR");
    }
  };

  return (
    <aside
      data-testid="forensic-audit-hud"
      aria-label="Canlı Adli Denetim Paneli"
      className="caelus-frosted-panel caelus-no-print"
      style={{
        position: "fixed",
        right: "14px",
        bottom: "14px",
        width: "356px",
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
