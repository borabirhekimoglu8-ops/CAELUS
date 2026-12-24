import type {
  BoardSection,
  BaseContext,
  BriefingItem,
  ModuleContribution,
  ModuleDef,
  ModuleId,
  RoleId,
  ScreenDef,
  ScreenGroup,
} from '../platform/types';
import { MODULE_META, getModuleRailLabel, getModuleTitle } from './moduleMeta';
import { LegacyRenderContext, defaultScreenFor, makeLegacyScreen } from './legacyContext';
import { registerSyncModules } from './loadModuleDef';
import { COMMERCIAL_GROUP } from './commercial';
import { OPERATIONS_GROUP } from './operations';
import { CLASS_FLEET_GROUP } from './classFleet';
import { SUPPLIERS_LEGAL_GROUP } from './suppliersLegal';
import { FINANCE_CREW_SEASON_GROUP } from './financeCrewSeason';
import { EXECUTIVE_GROUP } from './executive';
import { FINANCE_STUDIO_GROUP } from './wave2FinanceStudio';
import { FINANCE_RISK_GROUP } from './wave2FinanceRisk';
import { COMMERCIAL_STRATEGY_GROUP } from './wave2Strategy';
import { OPS_EMERGENCY_GROUP } from './wave2Emergency';
import { EXPORTS_GROUP } from './wave2Exports';

export { MODULE_META, getModuleRailLabel, getModuleTitle, LegacyRenderContext, defaultScreenFor };

export const SCREEN_GROUPS: readonly ScreenGroup[] = [
  COMMERCIAL_GROUP,
  OPERATIONS_GROUP,
  CLASS_FLEET_GROUP,
  SUPPLIERS_LEGAL_GROUP,
  FINANCE_CREW_SEASON_GROUP,
  EXECUTIVE_GROUP,
  COMMERCIAL_STRATEGY_GROUP,
  OPS_EMERGENCY_GROUP,
  FINANCE_STUDIO_GROUP,
  FINANCE_RISK_GROUP,
  EXPORTS_GROUP,
];

export function buildModules(groups: readonly ScreenGroup[] = SCREEN_GROUPS): ModuleDef[] {
  const extra = new Map<ModuleId, ScreenDef[]>();
  for (const g of groups) {
    for (const c of g.modules as readonly ModuleContribution[]) {
      extra.set(c.moduleId, [...(extra.get(c.moduleId) ?? []), ...c.screens]);
    }
  }
  const out: ModuleDef[] = [];
  for (const id of Object.keys(MODULE_META) as ModuleId[]) {
    const meta = MODULE_META[id];
    const screens: ScreenDef[] = [];
    if (meta.legacy) {
      const legacyRef = meta.legacy;
      screens.push({
        id: legacyRef.id,
        get titleTr() {
          return legacyRef.titleTr;
        },
        get tabLabelTr() {
          return legacyRef.tabLabelTr;
        },
        focusRoles: meta.focusRoles,
        needsRoute: legacyRef.needsRoute,
        needsShip: legacyRef.needsShip,
        component: makeLegacyScreen(id),
      });
    }
    screens.push(...(extra.get(id) ?? []));
    if (screens.length === 0) continue;
    out.push({
      id,
      get titleTr() {
        return meta.titleTr;
      },
      get railLabelTr() {
        return meta.railLabelTr;
      },
      icon: meta.icon,
      focusRoles: meta.focusRoles,
      screens,
    });
  }
  return out;
}

/** All modules (built once; screen component identities stay stable and labels resolve dynamically per active locale). */
export const MODULES: readonly ModuleDef[] = buildModules();
registerSyncModules(MODULES);

export function modulesForRole(modules: readonly ModuleDef[], role: RoleId): ModuleDef[] {
  return modules.filter((m) => !m.focusRoles || m.focusRoles.includes(role));
}

export function collectBoardSections(
  ctx: BaseContext,
  groups: readonly ScreenGroup[] = SCREEN_GROUPS
): BoardSection[] {
  return groups.flatMap((g) => g.boardSections?.(ctx) ?? []);
}

export function collectBriefingItems(
  ctx: BaseContext,
  groups: readonly ScreenGroup[] = SCREEN_GROUPS
): BriefingItem[] {
  return groups.flatMap((g) => g.briefingItems?.(ctx) ?? []);
}
