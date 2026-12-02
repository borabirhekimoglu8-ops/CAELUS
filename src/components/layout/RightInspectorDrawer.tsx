import React, { useCallback, useEffect, useRef, useState } from "react";
import { X, Compass } from "lucide-react";
import { useI18n } from "../../i18n";
import { ModuleSlotSection } from "../../modules/ModuleSlotSection";
import type { VisionModulesContextData } from "../../modules/types";

interface RightInspectorDrawerProps {
  open: boolean;
  onClose: () => void;
  ctx: VisionModulesContextData;
}

const MIN_WIDTH_PX = 300;
const MAX_WIDTH_PX = 540;
const DEFAULT_WIDTH_PX = 380;

/**
 * Right Resizable Contextual Inspector Drawer (CLS = 0 via absolute overlay & CSS Container Queries).
 * Hosts Slot B (globe_bridge_inspector: M11–M20) bound to the active vessel and corridor.
 */
export const RightInspectorDrawer: React.FC<RightInspectorDrawerProps> = ({
  open,
  onClose,
  ctx,
}) => {
  const { tf } = useI18n();
  const [widthPx, setWidthPx] = useState<number>(DEFAULT_WIDTH_PX);
  const draggingRef = useRef<boolean>(false);

  const handlePointerMove = useCallback((e: PointerEvent) => {
    if (!draggingRef.current || typeof window === "undefined") return;
    const next = Math.max(MIN_WIDTH_PX, Math.min(MAX_WIDTH_PX, window.innerWidth - e.clientX));
    setWidthPx(next);
  }, []);

  const handlePointerUp = useCallback(() => {
    draggingRef.current = false;
  }, []);

  useEffect(() => {
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
  }, [handlePointerMove, handlePointerUp]);

  if (!open) return null;

  return (
    <aside
      data-testid="right-bridge-inspector-drawer"
      aria-label={tf("slot-bridge-inspector-title")}
      className="caelus-inspector-drawer caelus-no-print"
      style={{ width: `${widthPx}px` }}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={tf("slot-bridge-inspector-resize-aria")}
        aria-valuemin={MIN_WIDTH_PX}
        aria-valuemax={MAX_WIDTH_PX}
        aria-valuenow={widthPx}
        tabIndex={0}
        className="caelus-inspector-resize-handle"
        onPointerDown={(e) => {
          e.preventDefault();
          draggingRef.current = true;
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setWidthPx((w) => Math.min(MAX_WIDTH_PX, w + 20));
          else if (e.key === "ArrowRight") setWidthPx((w) => Math.max(MIN_WIDTH_PX, w - 20));
        }}
      />

      <div
        style={{
          padding: "10px 14px",
          borderBottom: "1px solid var(--caelus-border-subtle)",
          background: "var(--caelus-surface-muted)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
          <Compass size={15} color="var(--caelus-accent-navy)" />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: "12.5px", fontWeight: 700, color: "var(--caelus-ink-primary)" }}>
              {tf("slot-bridge-inspector-title")}
            </div>
            <div className="caelus-telemetry-num" style={{ fontSize: "10.5px", color: "var(--caelus-ink-secondary)" }}>
              {ctx.route
                ? `${ctx.route.origin.unlocode} → ${ctx.route.destination.unlocode}`
                : tf("status-unselected")}
              {ctx.vessel ? ` • IMO ${ctx.vessel.imo}` : ""}
            </div>
          </div>
        </div>
        <button
          type="button"
          data-testid="right-inspector-close-btn"
          className="caelus-icon-btn"
          onClick={onClose}
          aria-label={tf("btn-close")}
        >
          <X size={14} />
        </button>
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: "12px", background: "var(--caelus-canvas)" }}>
        <ModuleSlotSection
          slot="globe_bridge_inspector"
          ctx={ctx}
          defaultShowAllRoles={true}
        />
      </div>
    </aside>
  );
};
