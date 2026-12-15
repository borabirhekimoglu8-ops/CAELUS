import React from "react";
import { AgencySofHub } from "../agency/AgencySofHub";
import { PortCallMarketplaceHub } from "../marketplace/PortCallMarketplaceHub";
import { CommercialAndClassDrawer } from "../CommercialAndClassDrawer";
import { ExecutiveFeasibilityReportView } from "../ExecutiveFeasibilityReportView";
import { ModuleSlotSection } from "../../modules/ModuleSlotSection";
import type { VisionModulesContextData } from "../../modules/types";
import type { ClassificationSocietyId } from "../../data/imoVesselsRegistry";
import type {
  AnnualMaintenanceBreakdown,
  MaintenanceScenarioId,
  SixChannelCommercialSummary,
} from "../../commercial/salesAndClassMaintenance";

/**
 * Slot C — Ports, Agency & Authorities Operational View
 * Mounts AgencySofHub + native Slot C modules (M31–M40 + M05 PAX-WALK).
 */
export const PortsAuthoritiesOperationalView: React.FC<{
  initialUnlocode: string;
  initialVesselImo: string;
  visionCtx: VisionModulesContextData;
}> = ({ initialUnlocode, initialVesselImo, visionCtx }) => (
  <div
    data-testid="operational-view-ports-authorities"
    style={{ display: "flex", flexDirection: "column", gap: "18px", width: "100%" }}
  >
    <ModuleSlotSection
      slot="ports_authorities"
      ctx={visionCtx}
      titleKey="slot-ports-title"
      subtitleKey="slot-ports-subtitle"
      defaultShowAllRoles={true}
    />
    <AgencySofHub
      initialUnlocode={initialUnlocode}
      initialVesselImo={initialVesselImo}
    />
    <PortCallMarketplaceHub initialUnlocode={initialUnlocode || "TRMER"} />
  </div>
);

/**
 * Slot D — Manifests & Commercial Operations View
 * Mounts native Slot D modules (M01–M04, M06–M10) + 6-Channel Commercial & Class Model.
 */
export const ManifestsCommercialOperationalView: React.FC<{
  commercial: SixChannelCommercialSummary;
  maintenance: AnnualMaintenanceBreakdown;
  selectedClassId: ClassificationSocietyId;
  selectedScenario: MaintenanceScenarioId;
  onChangeClassId: (id: ClassificationSocietyId) => void;
  onChangeScenario: (sc: MaintenanceScenarioId) => void;
  visionCtx: VisionModulesContextData;
}> = ({
  commercial,
  maintenance,
  selectedClassId,
  selectedScenario,
  onChangeClassId,
  onChangeScenario,
  visionCtx,
}) => (
  <div
    data-testid="operational-view-manifests-commercial"
    style={{ display: "flex", flexDirection: "column", gap: "18px", width: "100%" }}
  >
    <ModuleSlotSection
      slot="manifests_commercial"
      ctx={visionCtx}
      titleKey="slot-manifests-title"
      subtitleKey="slot-manifests-subtitle"
      defaultShowAllRoles={true}
    />
    <CommercialAndClassDrawer
      commercial={commercial}
      maintenance={maintenance}
      selectedClassId={selectedClassId}
      selectedScenario={selectedScenario}
      onChangeClassId={onChangeClassId}
      onChangeScenario={onChangeScenario}
    />
  </div>
);

/**
 * Slot E — Executive, Finance & Fleet Feasibility View
 * Mounts native Slot E modules (M21–M30, M45 + SensitivityTornadoChart + AbSplitComparePanel)
 * plus ExecutiveFeasibilityReportView (White A4 export when corridor is selected).
 */
export const ExecutiveFinanceOperationalView: React.FC<{
  visionCtx: VisionModulesContextData;
  commercial: SixChannelCommercialSummary;
  maintenance: AnnualMaintenanceBreakdown;
}> = ({ visionCtx, commercial, maintenance }) => (
  <div
    data-testid="operational-view-executive-finance"
    style={{ display: "flex", flexDirection: "column", gap: "18px", width: "100%" }}
  >
    <ModuleSlotSection
      slot="executive_finance"
      ctx={visionCtx}
      titleKey="slot-executive-title"
      subtitleKey="slot-executive-subtitle"
      defaultShowAllRoles={true}
    />
    {visionCtx.route && visionCtx.evalBundle && (
      <ExecutiveFeasibilityReportView
        route={visionCtx.route}
        vessel={visionCtx.vessel}
        evalBundle={visionCtx.evalBundle}
        commercial={commercial}
        maintenance={maintenance}
      />
    )}
  </div>
);
