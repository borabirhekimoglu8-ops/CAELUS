import type { RoleId } from '../platform/types';
import type { ModuleSlotId, OperationalRole, VisionModuleComponentProps } from './types';

export interface RegisteredVisionModuleMetadata {
  id: string;
  code: string;
  i18nTitleKey: string;
  slot: ModuleSlotId;
  order: number;
  commercialSecret: boolean;
  requiresDaemon: boolean;
  defaultRoles: OperationalRole[];
}

export function mapPlatformRoleToOperationalRole(role: RoleId): OperationalRole {
  if (role === 'operations_captain') return 'bridge';
  if (role === 'compliance_class') return 'compliance';
  return 'executive';
}

export function mapOperationalRoleToPlatformRole(role: OperationalRole): RoleId {
  if (role === 'bridge') return 'operations_captain';
  if (role === 'compliance') return 'compliance_class';
  return 'executive';
}

export function buildFiveLineSummaryText(
  ctx: VisionModuleComponentProps['ctx'],
  noDataLabel: string,
  lockedLabel: string,
  openLabel: string
): string {
  const { route, vessel, evalBundle, scenarioName, planLocked } = ctx;
  const corridor = route
    ? `${route.origin.unlocode} -> ${route.destination.unlocode} (${route.totalDistanceNm.toFixed(1)} NM)`
    : noDataLabel;
  const ship = vessel ? `${vessel.name} (IMO ${vessel.imo})` : noDataLabel;
  const margin = evalBundle ? `${Math.round(evalBundle.optimization.dailyNetOperatingMarginEur)} EUR/d` : noDataLabel;
  const ukc = evalBundle ? `${evalBundle.safety.effectiveUkcMeters.toFixed(2)} m` : noDataLabel;
  return [
    `1. ${corridor}`,
    `2. ${ship}`,
    `3. UKC: ${ukc}`,
    `4. Margin: ${margin}`,
    `5. ${scenarioName} | ${planLocked ? lockedLabel : openLabel}`,
  ].join('\n');
}
