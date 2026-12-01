import React from "react";
import type { ProvenanceEnvelope } from "../../../contracts/neon_carbon_bridge";

interface ProvenancePopoverProps {
  provenance: ProvenanceEnvelope | null;
  lineageSteps?: string[];
  onClose: () => void;
}

export const ProvenancePopover: React.FC<ProvenancePopoverProps> = ({
  provenance,
  lineageSteps = [],
  onClose,
}) => {
  if (!provenance) return null;
  const observedMs = Date.parse(provenance.observedAtIso);
  const ageSec = Number.isFinite(observedMs) ? Math.max(0, Math.floor((Date.now() - observedMs) / 1000)) : Infinity;
  const isStale = ageSec > provenance.ttlSeconds;

  return (
    <div
      role="dialog"
      aria-label="Kaynak Doğrulama ve Veri Soy Ağacı"
      style={{
        background: "var(--bg-panel)",
        border: "1px solid var(--border-strong)",
        borderRadius: "var(--radius-sharp)",
        padding: "14px",
        maxWidth: "380px",
        color: "var(--text-primary)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
        <span className="caelus-label-xs">KAYNAK MÜHRÜ • {provenance.sourceTier}</span>
        <button type="button" className="caelus-btn-ghost" onClick={onClose} style={{ padding: "2px 8px", fontSize: "11px" }}>
          KAPAT
        </button>
      </div>
      <div style={{ display: "grid", gap: "6px", fontSize: "12px" }}>
        <div>
          <span className="caelus-label-xs">DURUM: </span>
          <span style={{ color: isStale ? "var(--status-stale)" : "var(--status-fresh)", fontWeight: 600 }}>
            {isStale ? "BAYAT (TTL AŞILDI)" : "TAZE (DOĞRULANMIŞ)"}
          </span>
        </div>
        <div><span className="caelus-label-xs">URI: </span><span className="caelus-mono-num" style={{ whiteSpace: "normal", wordBreak: "break-all" }}>{provenance.sourceUri}</span></div>
        <div><span className="caelus-label-xs">UTC: </span><span className="caelus-mono-num">{provenance.observedAtIso}</span></div>
        <div><span className="caelus-label-xs">SHA-256: </span><span className="caelus-mono-num">{provenance.sha256Hex.slice(0, 24)}…</span></div>
        {lineageSteps.length > 0 && (
          <div style={{ marginTop: "6px", paddingTop: "8px", borderTop: "1px solid var(--border-subtle)" }}>
            <div className="caelus-label-xs" style={{ marginBottom: "4px" }}>FORMÜL SOY AĞACI</div>
            <ol style={{ margin: 0, paddingLeft: "16px", color: "var(--text-secondary)" }}>
              {lineageSteps.map((s, i) => <li key={i}>{s}</li>)}
            </ol>
          </div>
        )}
      </div>
    </div>
  );
};
