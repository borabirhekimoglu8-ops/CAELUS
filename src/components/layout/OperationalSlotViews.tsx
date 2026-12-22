import "../../styles/port-page.css";
import React from "react";
import { AgencySofHub } from "../agency/AgencySofHub";
import { PortCallMarketplaceHub } from "../marketplace/PortCallMarketplaceHub";
import { CommercialAndClassDrawer } from "../CommercialAndClassDrawer";
import { ExecutiveFeasibilityReportView } from "../ExecutiveFeasibilityReportView";
import { ModuleSlotSection } from "../../modules/ModuleSlotSection";
import type { VisionModulesContextData } from "../../modules/types";
import type { ClassificationSocietyId } from "../../data/imoVesselsRegistry";
import type { MaritimePort } from "../../data/portsRegistry";
import type {
  AnnualMaintenanceBreakdown,
  MaintenanceScenarioId,
  SixChannelCommercialSummary,
} from "../../commercial/salesAndClassMaintenance";
import {
  SeferWorkspaceHeader,
  type SeferSubViewId,
} from "../objects/SeferWorkspaceHeader";
import {
  AskCoreContextButton,
  type CoreScreenContextPayload,
} from "../ui/AskCoreContextButton";

interface SharedSeferWorkspaceProps {
  newMenuEnabled?: boolean;
  controlledSeferTab?: SeferSubViewId | null;
  controlledPortFocus?: "entry" | "agents" | "weather_now" | "weather_tomorrow" | null;
  originPort?: MaritimePort | null;
  destinationPort?: MaritimePort | null;
  selectedShipName?: string | null;
  fleetVessels?: ReadonlyArray<{ imo: string; name: string }>;
  routeDistanceNm?: number | null;
  routeCosts?: {
    dailyFuelEur: number;
    dailyEtsEur: number;
    dailyPortDuesEur: number;
    dailyNetMarginEur: number;
  } | null;
  onSelectOriginPort?: (port: MaritimePort) => void;
  onSelectDestinationPort?: (port: MaritimePort) => void;
  onOpenRoutePlanner?: () => void;
  onAskCore?: (context: CoreScreenContextPayload) => void;
}

/**
 * Slot C — Ports, Agency & Authorities Operational View
 * Mounts Canonical Port Page / Sefer Workspace + AgencySofHub + native Slot C modules (M31–M40 + M05 PAX-WALK).
 */
export const PortsAuthoritiesOperationalView: React.FC<
  {
    initialUnlocode: string;
    initialVesselImo: string;
    visionCtx: VisionModulesContextData;
  } & SharedSeferWorkspaceProps
> = ({
  initialUnlocode,
  initialVesselImo,
  visionCtx,
  newMenuEnabled = true,
  controlledSeferTab = null,
  controlledPortFocus = null,
  originPort = null,
  destinationPort = null,
  selectedShipName = null,
  fleetVessels = [],
  routeDistanceNm = null,
  routeCosts = null,
  onSelectOriginPort,
  onSelectDestinationPort,
  onOpenRoutePlanner,
  onAskCore,
}) => (
  <div
    data-testid="operational-view-ports-authorities"
    className="port-screen sea-scope"
  >
    {newMenuEnabled && (
      <SeferWorkspaceHeader
        defaultTab="port"
        seaPage
        controlledTab={controlledSeferTab}
        controlledPortFocus={controlledPortFocus}
        initialPortUnlocode={initialUnlocode}
        originPort={originPort}
        destinationPort={destinationPort}
        selectedShipImo={initialVesselImo || null}
        selectedShipName={selectedShipName}
        fleetVessels={fleetVessels}
        routeDistanceNm={routeDistanceNm}
        routeCosts={routeCosts}
        onSelectOriginPort={onSelectOriginPort}
        onSelectDestinationPort={onSelectDestinationPort}
        onOpenRoutePlanner={onOpenRoutePlanner}
        onAskCore={onAskCore}
      />
    )}
    <ModuleSlotSection
      slot="ports_authorities"
      ctx={visionCtx}
      titleKey="slot-ports-title"
      subtitleKey="slot-ports-subtitle"
      defaultShowAllRoles={true}
      foldAwaiting
    />
    <AgencySofHub
      initialUnlocode={initialUnlocode}
      initialVesselImo={initialVesselImo}
    />
    <PortCallMarketplaceHub initialUnlocode={initialUnlocode} />
  </div>
);

/**
 * Slot D — Manifests & Commercial Operations View
 * Mounts Canonical Voyage Page / Sefer Workspace + native Slot D modules (M01–M04, M06–M10) + 6-Channel Commercial & Class Model.
 */
export const ManifestsCommercialOperationalView: React.FC<
  {
    commercial: SixChannelCommercialSummary;
    maintenance: AnnualMaintenanceBreakdown;
    selectedClassId: ClassificationSocietyId;
    selectedScenario: MaintenanceScenarioId;
    onChangeClassId: (id: ClassificationSocietyId) => void;
    onChangeScenario: (sc: MaintenanceScenarioId) => void;
    visionCtx: VisionModulesContextData;
    initialUnlocode?: string;
    initialVesselImo?: string;
  } & SharedSeferWorkspaceProps
> = ({
  commercial,
  maintenance,
  selectedClassId,
  selectedScenario,
  onChangeClassId,
  onChangeScenario,
  visionCtx,
  initialUnlocode = "",
  initialVesselImo = "",
  newMenuEnabled = true,
  controlledSeferTab = null,
  controlledPortFocus = null,
  originPort = null,
  destinationPort = null,
  selectedShipName = null,
  fleetVessels = [],
  routeDistanceNm = null,
  routeCosts = null,
  onSelectOriginPort,
  onSelectDestinationPort,
  onOpenRoutePlanner,
  onAskCore,
}) => (
  <div
    data-testid="operational-view-manifests-commercial"
    style={{ display: "flex", flexDirection: "column", gap: "18px", width: "100%" }}
  >
    {newMenuEnabled && (
      <SeferWorkspaceHeader
        defaultTab="voyage"
        controlledTab={controlledSeferTab}
        controlledPortFocus={controlledPortFocus}
        initialPortUnlocode={initialUnlocode}
        originPort={originPort}
        destinationPort={destinationPort}
        selectedShipImo={initialVesselImo || null}
        selectedShipName={selectedShipName}
        fleetVessels={fleetVessels}
        routeDistanceNm={routeDistanceNm}
        routeCosts={routeCosts}
        onSelectOriginPort={onSelectOriginPort}
        onSelectDestinationPort={onSelectDestinationPort}
        onOpenRoutePlanner={onOpenRoutePlanner}
        onAskCore={onAskCore}
      />
    )}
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
  onAskCore?: (context: CoreScreenContextPayload) => void;
}> = ({ visionCtx, commercial, maintenance, onAskCore }) => (
  <div
    data-testid="operational-view-executive-finance"
    style={{ display: "flex", flexDirection: "column", gap: "18px", width: "100%" }}
  >
    {onAskCore && (
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <AskCoreContextButton
          context={{
            screenId: "executive_finance",
            shipImo: visionCtx.vessel?.imo ?? null,
            shipName: visionCtx.vessel?.name ?? null,
            portUnlocode: visionCtx.route?.destination.unlocode ?? null,
            portName: visionCtx.route?.destination.name ?? null,
          }}
          onAskCore={onAskCore}
        />
      </div>
    )}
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
