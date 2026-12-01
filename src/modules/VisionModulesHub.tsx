import React, { useState } from "react";
import type { ProvenanceEnvelope } from "../../contracts/neon_carbon_bridge";
import { EditorialReveal } from "../components/motion/EditorialReveal";
import { PanelTransition } from "../components/motion/PanelTransition";
import { ProvenancePopover } from "../components/ui/ProvenancePopover";
import { PassengerVisionPackage } from "./passenger";
import { BridgeVisionPackage } from "./bridge";
import { ExecutiveVisionPackage } from "./executive";
import { AuthoritiesVisionPackage } from "./authorities";
import { WorkspaceVisionPackage } from "./workspace";
import type { VisionModulesContextData, VisionPackageId } from "./types";

const PACKAGE_TABS: Array<{ id: VisionPackageId; label: string; range: string }> = [
  { id: "passenger", label: "YOLCU & MÜŞTERİ", range: "01–10" },
  { id: "bridge", label: "KAPTAN & KÖPRÜÜSTÜ", range: "11–20" },
  { id: "executive", label: "PATRON & YATIRIMCI", range: "21–30" },
  { id: "authorities", label: "LİMAN & KURUMLAR", range: "31–40" },
  { id: "workspace", label: "EKİP & HAFIZA", range: "41–50" },
];

export const VisionModulesHub: React.FC<{
  ctx: Omit<VisionModulesContextData, "onShowProvenance" | "onNotifySuccess">;
}> = ({ ctx }) => {
  const [activePkg, setActivePkg] = useState<VisionPackageId>("passenger");
  const [activeProv, setActiveProv] = useState<{
    envelope: ProvenanceEnvelope;
    lineage: string[];
  } | null>(null);
  const [calmNotice, setCalmNotice] = useState<string | null>(null);

  const fullCtx: VisionModulesContextData = {
    ...ctx,
    onShowProvenance: (envelope, lineage) => setActiveProv({ envelope, lineage }),
    onNotifySuccess: (msg) => {
      setCalmNotice(msg);
      window.setTimeout(() => setCalmNotice(null), 3500);
    },
  };

  return (
    <section
      data-testid="vision-modules-hub"
      aria-label="CAELUS 50 Vizyon Modülü"
      style={{ display: "flex", flexDirection: "column", gap: "14px", paddingBottom: "32px" }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "12px" }}>
        <EditorialReveal
          lines={[
            "CAELUS OS • 50 VİZYON MODÜLÜ (GLOBAL-FIRST • ZERO-FAKE)",
          ]}
          showHairline={false}
        />
        <span className="caelus-label-xs">
          5 TAK-ÇIKAR PAKET • VERİ YOKSA FAİL-CLOSED DURUMU KORUNUR
        </span>
      </div>

      {/* 5 Modüler Paket Sekmeleri */}
      <div
        role="tablist"
        aria-label="50 Vizyon Modül Paketleri"
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "6px",
          borderBottom: "1px solid var(--border-subtle)",
          paddingBottom: "10px",
        }}
      >
        {PACKAGE_TABS.map((tab) => {
          const active = activePkg === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`vision-pkg-tab-${tab.id}`}
              onClick={() => setActivePkg(tab.id)}
              className={active ? "caelus-btn-primary" : "caelus-btn-ghost"}
              style={{ padding: "6px 12px", fontSize: "11px" }}
            >
              {tab.label} ({tab.range})
            </button>
          );
        })}
      </div>

      {calmNotice && (
        <div
          role="status"
          className="caelus-panel"
          style={{
            padding: "8px 12px",
            borderLeft: "2px solid var(--status-fresh)",
            fontSize: "12px",
            color: "var(--text-primary)",
          }}
        >
          {calmNotice}
        </div>
      )}

      <PanelTransition transitionKey={activePkg}>
        {activePkg === "passenger" && <PassengerVisionPackage ctx={fullCtx} />}
        {activePkg === "bridge" && <BridgeVisionPackage ctx={fullCtx} />}
        {activePkg === "executive" && <ExecutiveVisionPackage ctx={fullCtx} />}
        {activePkg === "authorities" && <AuthoritiesVisionPackage ctx={fullCtx} />}
        {activePkg === "workspace" && <WorkspaceVisionPackage ctx={fullCtx} />}
      </PanelTransition>

      {activeProv && (
        <div
          style={{
            position: "fixed",
            right: "20px",
            top: "56px",
            zIndex: 9500,
          }}
        >
          <ProvenancePopover
            provenance={activeProv.envelope}
            lineageSteps={activeProv.lineage}
            onClose={() => setActiveProv(null)}
          />
        </div>
      )}
    </section>
  );
};
