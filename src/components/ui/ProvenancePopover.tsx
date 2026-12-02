import React from "react";
import type { ProvenanceEnvelope } from "../../../contracts/neon_carbon_bridge";
import { useI18n } from "../../i18n";

interface ProvenancePopoverProps {
  provenance: ProvenanceEnvelope | null;
  lineageSteps?: string[];
  ed25519SignatureHex?: string | null;
  formalGateStatus?: "CLEARED" | "FAIL_CLOSED_HALT";
  onClose: () => void;
}

export const ProvenancePopover: React.FC<ProvenancePopoverProps> = ({
  provenance,
  lineageSteps = [],
  ed25519SignatureHex,
  formalGateStatus,
  onClose,
}) => {
  const { tf } = useI18n();
  if (!provenance) return null;
  const observedMs = Date.parse(provenance.observedAtIso);
  const ageSec = Number.isFinite(observedMs) ? Math.max(0, Math.floor((Date.now() - observedMs) / 1000)) : Infinity;
  const isStale = ageSec > provenance.ttlSeconds;

  return (
    <div
      role="dialog"
      data-testid="provenance-popover"
      aria-label={tf("prov-dialog-aria")}
      style={{
        background: "var(--caelus-surface)",
        border: "1px solid var(--caelus-border-strong)",
        borderRadius: "var(--caelus-radius-md)",
        padding: "14px",
        maxWidth: "380px",
        color: "var(--caelus-ink-primary)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px", gap: "8px" }}>
        <span className="caelus-label-xs">{tf("prov-seal-heading", { tier: provenance.sourceTier })}</span>
        <button type="button" className="caelus-btn-ghost" onClick={onClose} style={{ padding: "2px 8px", fontSize: "11px" }}>
          {tf("btn-close")}
        </button>
      </div>
      <div style={{ display: "grid", gap: "6px", fontSize: "12px" }}>
        <div>
          <span className="caelus-label-xs">{tf("prov-status-label")}: </span>
          <span
            style={{
              color: isStale ? "var(--caelus-status-advisory-fg)" : "var(--caelus-status-cleared-fg)",
              fontWeight: 700,
            }}
          >
            {isStale ? tf("prov-status-stale") : tf("prov-status-fresh")}
          </span>
        </div>
        <div>
          <span className="caelus-label-xs">{tf("prov-uri-label")}: </span>
          <span className="caelus-telemetry-num" style={{ whiteSpace: "normal", wordBreak: "break-all" }}>
            {provenance.sourceUri}
          </span>
        </div>
        <div>
          <span className="caelus-label-xs">{tf("prov-utc-label")}: </span>
          <span className="caelus-telemetry-num">{provenance.observedAtIso}</span>
        </div>
        <div>
          <span className="caelus-label-xs">{tf("prov-sha-label")}: </span>
          <span className="caelus-telemetry-num">{provenance.sha256Hex.slice(0, 24)}…</span>
        </div>
        {formalGateStatus !== undefined && (
          <div data-testid="provenance-formal-gate-row">
            <span className="caelus-label-xs">{tf("prov-formal-gate-label")}: </span>
            <span
              style={{
                color:
                  formalGateStatus === "CLEARED"
                    ? "var(--caelus-status-cleared-fg)"
                    : "var(--caelus-status-halt-fg)",
                fontWeight: 700,
              }}
            >
              {formalGateStatus === "CLEARED"
                ? tf("studio-formal-cleared")
                : tf("studio-formal-halt")}
            </span>
          </div>
        )}
        {ed25519SignatureHex !== undefined && (
          <div data-testid="provenance-ed25519-row">
            <span className="caelus-label-xs">{tf("prov-ed25519-label")}: </span>
            <span className="caelus-telemetry-num">
              {ed25519SignatureHex
                ? `${tf("studio-ed25519-verified")} (${ed25519SignatureHex.slice(0, 16)}…)`
                : tf("studio-ed25519-pending")}
            </span>
          </div>
        )}
        {lineageSteps.length > 0 && (
          <div style={{ marginTop: "6px", paddingTop: "8px", borderTop: "1px solid var(--caelus-border-subtle)" }}>
            <div className="caelus-label-xs" style={{ marginBottom: "4px" }}>
              {tf("prov-lineage-heading")}
            </div>
            <ol style={{ margin: 0, paddingLeft: "16px", color: "var(--caelus-ink-secondary)" }}>
              {lineageSteps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </div>
  );
};
