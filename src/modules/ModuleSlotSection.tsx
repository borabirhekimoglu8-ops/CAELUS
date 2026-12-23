import React, { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n";
import { getModulesForSlot } from "./registry";
import type { ModuleSlotId, VisionModulesContextData } from "./types";

export const ModuleSlotSection: React.FC<{
  slot: Exclude<ModuleSlotId, "global_chrome">;
  ctx: VisionModulesContextData;
  titleKey?: string;
  subtitleKey?: string;
  defaultShowAllRoles?: boolean;
  /** Keeps the modules that still wait for data behind their heading; one press shows them. */
  foldAwaiting?: boolean;
}> = ({ slot, ctx, titleKey, subtitleKey, defaultShowAllRoles = false, foldAwaiting = false }) => {
  const { tf } = useI18n();
  const [showAllRoles, setShowAllRoles] = useState(defaultShowAllRoles);
  // Veri bekleyen kartları sayar; kartlar veri gelince kendi durumlarını değiştirdiği için gözlemciyle izlenir
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [awaitingCount, setAwaitingCount] = useState(0);
  const [folded, setFolded] = useState(foldAwaiting);
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return undefined;
    const recount = () =>
      setAwaitingCount(grid.querySelectorAll(':scope > [data-awaiting-data="true"]').length);
    recount();
    if (typeof MutationObserver === "undefined") return undefined;
    const observer = new MutationObserver(recount);
    observer.observe(grid, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-awaiting-data"] });
    return () => observer.disconnect();
  }, []);

  const allInSlot = getModulesForSlot(slot, ctx.activeRole, true);
  const filtered = getModulesForSlot(slot, ctx.activeRole, showAllRoles);
  const effectiveModules = filtered.length > 0 ? filtered : allInSlot;
  const chartModules = effectiveModules.filter((m) => m.id.startsWith("CHART-"));
  const cardModules = effectiveModules.filter((m) => !m.id.startsWith("CHART-"));

  const roleLabel =
    ctx.activeRole === "bridge"
      ? tf("role-bridge")
      : ctx.activeRole === "compliance"
        ? tf("role-compliance")
        : tf("role-executive");

  return (
    <section
      data-testid={`module-slot-${slot}`}
      data-slot-id={slot}
      style={{ display: "flex", flexDirection: "column", gap: "12px" }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "8px",
        }}
      >
        <div>
          {titleKey && (
            <h2 style={{ margin: 0, fontSize: "14px", fontWeight: 700, color: "var(--caelus-ink-primary)" }}>
              {tf(titleKey)}
            </h2>
          )}
          {subtitleKey && (
            <p style={{ margin: "2px 0 0", fontSize: "12px", color: "var(--caelus-ink-secondary)" }}>
              {tf(subtitleKey)}
            </p>
          )}
        </div>
        <button
          type="button"
          data-testid={`slot-role-filter-toggle-${slot}`}
          className={showAllRoles ? "caelus-btn-primary" : "caelus-btn-ghost"}
          onClick={() => setShowAllRoles((v) => !v)}
          style={{ padding: "4px 9px", fontSize: "12px" }}
        >
          {showAllRoles
            ? tf("slot-show-all-roles", { visible: effectiveModules.length, total: allInSlot.length })
            : tf("slot-role-filtered", {
                role: roleLabel,
                visible: effectiveModules.length,
                total: allInSlot.length,
              })}
        </button>
      </div>

      <div className="caelus-slot-grid" ref={gridRef} data-folded={folded || undefined}>
        {awaitingCount > 0 && (
          <div className="caelus-slot-awaiting-heading" data-testid={`slot-awaiting-heading-${slot}`}>
            {foldAwaiting ? (
              <button type="button" data-testid={`slot-awaiting-toggle-${slot}`} aria-expanded={!folded} onClick={() => setFolded((v) => !v)}>
                {tf("slot-awaiting-data", { count: awaitingCount })}
              </button>
            ) : (
              tf("slot-awaiting-data", { count: awaitingCount })
            )}
          </div>
        )}
        {cardModules.map((mod) => {
          const Comp = mod.Component;
          return <Comp key={mod.id} ctx={ctx} />;
        })}
      </div>

      {chartModules.length > 0 && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
            gap: "12px",
          }}
        >
          {chartModules.map((mod) => {
            const Comp = mod.Component;
            return <Comp key={mod.id} ctx={ctx} />;
          })}
        </div>
      )}
    </section>
  );
};
