import React, { useEffect, useState } from "react";
import { sharedWebGLRenderer } from "../../three/sharedWebGLRenderer";
import { embedLocalOffline, evictLocalAiImmediately } from "../../ai/localBrowserFallback";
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
  const [aiStatus, setAiStatus] = useState<string>("BOŞTA (60s RAM TAHLİYE HAZIR)");

  useEffect(() => {
    if (!open) return;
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
    return () => cancelAnimationFrame(rafId);
  }, [open]);

  if (!open) return null;

  const webglTel = sharedWebGLRenderer.getTelemetry();

  const handleTestLocalAiFallback = async () => {
    setAiStatus("YEREL ONNX/WEBGPU YÜKLENİYOR...");
    try {
      const res = await embedLocalOffline("UN/LOCODE corridor safety check");
      setAiStatus(`${res.backend.toUpperCase()} • ${res.durationMs}ms • ${res.vector.length}D`);
    } catch {
      setAiStatus("YEREL /models/ ÖNBELLEĞİ BEKLENİYOR (FAIL-CLOSED)");
    }
  };

  return (
    <aside
      data-testid="forensic-audit-hud"
      aria-label="Canlı Adli Denetim HUD"
      className="caelus-panel caelus-no-print"
      style={{
        position: "fixed",
        right: "14px",
        bottom: "14px",
        width: "340px",
        padding: "12px",
        zIndex: 8000,
        borderColor: "var(--border-strong)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
        <span className="caelus-label-xs" style={{ color: "#FFFFFF" }}>
          ADLİ DENETİM HUD • 16 GB RAM DİSİPLİNİ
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
        <div className="caelus-panel" style={{ padding: "8px", background: "#000000" }}>
          <div className="caelus-label-xs">ANLIK FPS</div>
          <div style={{ fontSize: "16px", marginTop: "2px" }}>
            <TelemetryNumber value={fps} unit="FPS" />
          </div>
        </div>

        <div className="caelus-panel" style={{ padding: "8px", background: "#000000" }}>
          <div className="caelus-label-xs">JS HEAP</div>
          <div style={{ fontSize: "16px", marginTop: "2px" }}>
            <TelemetryNumber value={heapMb} unit="MB" decimals={1} />
          </div>
        </div>

        <div className="caelus-panel" style={{ padding: "8px", background: "#000000" }}>
          <div className="caelus-label-xs">WEBGL BAĞLAMI</div>
          <div className="caelus-mono-num" style={{ fontSize: "14px", marginTop: "2px", color: canvasCount <= 1 ? "var(--status-fresh)" : "var(--status-critical)" }}>
            {canvasCount}/1 (Oluşturulan: {webglTel.totalWebglCreated})
          </div>
        </div>

        <div className="caelus-panel" style={{ padding: "8px", background: "#000000" }}>
          <div className="caelus-label-xs">DIŞ AĞ İSTEĞİ</div>
          <div className="caelus-mono-num" style={{ fontSize: "14px", marginTop: "2px", color: externalRequestCount === 0 ? "var(--status-fresh)" : "var(--status-critical)" }}>
            {externalRequestCount} (HAVA BOŞLUĞU)
          </div>
        </div>
      </div>

      <div style={{ marginTop: "10px", paddingTop: "8px", borderTop: "1px solid var(--border-subtle)", fontSize: "11px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "6px" }}>
          <span className="caelus-label-xs">CARBON DAEMON</span>
          <span className="caelus-mono-num" style={{ color: daemonOnline ? "var(--status-fresh)" : "var(--status-stale)" }}>
            {daemonOnline ? "127.0.0.1:8787 OK" : "BEKLENİYOR"}
          </span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
          <span className="caelus-label-xs">YEREL AI FALLBACK</span>
          <span className="caelus-mono-num" style={{ color: "var(--text-secondary)", fontSize: "10px" }}>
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
            YEREL EMBEDDING TEST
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
