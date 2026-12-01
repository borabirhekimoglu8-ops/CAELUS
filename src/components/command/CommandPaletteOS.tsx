import React, { useEffect, useState } from "react";
import { searchVaultHybrid, setDaemonAirgap } from "../../lib/daemonClient";
import type { HybridSearchHit } from "../../../contracts/neon_carbon_bridge";

interface CommandPaletteOSProps {
  airgapStrict: boolean;
  onAirgapChanged: (next: boolean) => void;
  onToggleRedaction: () => void;
  onSelectEntity: (hit: HybridSearchHit) => void;
  externalOpenTrigger?: number;
}

export const CommandPaletteOS: React.FC<CommandPaletteOSProps> = ({
  airgapStrict,
  onAirgapChanged,
  onToggleRedaction,
  onSelectEntity,
  externalOpenTrigger = 0,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<HybridSearchHit[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (externalOpenTrigger > 0) {
      setOpen(true);
    }
  }, [externalOpenTrigger]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      } else if (e.shiftKey && e.key.toLowerCase() === "p") {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName?.toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
          return;
        }
        e.preventDefault();
        onToggleRedaction();
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onToggleRedaction]);

  useEffect(() => {
    if (!open || !query.trim()) {
      setHits([]);
      setErrorMsg(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await searchVaultHybrid(query, 15, controller.signal);
        setHits(res.hits);
        setErrorMsg(null);
      } catch {
        setHits([]);
        setErrorMsg("Yerel CAELUS daemon (127.0.0.1:8787) erişilemiyor.");
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-label="CAELUS Komut İşletim Sistemi"
      data-testid="command-palette-os"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.82)",
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        paddingTop: "12vh",
        zIndex: 9999,
      }}
      onClick={() => setOpen(false)}
    >
      <div
        style={{
          width: "min(640px, 92vw)",
          background: "var(--bg-panel)",
          border: "1px solid var(--border-strong)",
          borderRadius: "var(--radius-sharp)",
          padding: "16px",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <input
          autoFocus
          aria-label="CAELUS kasa ve komut araması"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="UN/LOCODE, IMO, mevzuat veya kasa kaydı ara (Ctrl+K)..."
          style={{
            width: "100%",
            background: "#000000",
            color: "#ffffff",
            border: "1px solid var(--border-subtle)",
            borderRadius: "var(--radius-sharp)",
            padding: "10px 12px",
            fontFamily: "var(--font-mono)",
            fontSize: "13px",
          }}
        />
        <div style={{ display: "flex", gap: "8px", marginTop: "10px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="caelus-btn-ghost"
            style={{ padding: "6px 10px", fontSize: "11px" }}
            onClick={async () => {
              try {
                const res = await setDaemonAirgap(!airgapStrict);
                onAirgapChanged(res.airgap_strict);
              } catch {
                setErrorMsg("Yerel CAELUS daemon (127.0.0.1:8787) erişilemiyor.");
              }
            }}
          >
            HAVA BOŞLUĞU: {airgapStrict ? "KİLİTLİ" : "AÇIK"}
          </button>
          <button
            type="button"
            className="caelus-btn-ghost"
            style={{ padding: "6px 10px", fontSize: "11px" }}
            onClick={onToggleRedaction}
          >
            GİZLİLİK PERDESİ (SHIFT+P)
          </button>
          <button
            type="button"
            className="caelus-btn-ghost"
            style={{ padding: "6px 10px", fontSize: "11px", marginLeft: "auto" }}
            onClick={() => setOpen(false)}
          >
            KAPAT (ESC)
          </button>
        </div>
        {errorMsg && (
          <div style={{ marginTop: "12px", color: "var(--status-stale)", fontSize: "12px" }}>
            {errorMsg}
          </div>
        )}
        <div
          style={{
            marginTop: "12px",
            maxHeight: "300px",
            overflowY: "auto",
            display: "grid",
            gap: "6px",
          }}
        >
          {hits.map((hit) => (
            <button
              key={hit.record_id}
              type="button"
              onClick={() => {
                onSelectEntity(hit);
                setOpen(false);
              }}
              style={{
                textAlign: "left",
                background: "var(--bg-hover)",
                color: "var(--text-primary)",
                border: "1px solid var(--border-subtle)",
                borderRadius: "var(--radius-sharp)",
                padding: "8px 10px",
                cursor: "pointer",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px" }}>
                <span className="caelus-mono-num" style={{ fontWeight: 600 }}>
                  {hit.entity_id}
                </span>
                <span className="caelus-label-xs">
                  {hit.entity_type} • {hit.source_tier}
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
