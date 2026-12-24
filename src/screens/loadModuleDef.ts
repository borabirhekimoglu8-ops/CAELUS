import type { ModuleContribution, ModuleDef, ModuleId, ScreenDef, ScreenGroup } from '../platform/types';
import { MODULE_META } from './moduleMeta';
import { makeLegacyScreen } from './legacyContext';

const cachedModules = new Map<ModuleId, ModuleDef | null>();
let syncRegistryModules: readonly ModuleDef[] | null = null;

/** Called by `registry.tsx` when loaded so `DrawerHost` resolves synchronously in tests/board-pack. */
export function registerSyncModules(modules: readonly ModuleDef[]): void {
  syncRegistryModules = modules;
}

type GroupLoader = () => Promise<ScreenGroup>;

const MODULE_GROUP_LOADERS: Partial<Record<ModuleId, readonly GroupLoader[]>> = {
  route_safety: [() => import('./commercial').then((m) => m.COMMERCIAL_GROUP)],
  commercial_class: [() => import('./commercial').then((m) => m.COMMERCIAL_GROUP)],
  agents_competitors: [() => import('./commercial').then((m) => m.COMMERCIAL_GROUP)],
  executive_report: [
    () => import('./executive').then((m) => m.EXECUTIVE_GROUP),
    () => import('./wave2Exports').then((m) => m.EXPORTS_GROUP),
  ],
  class_fleet: [() => import('./classFleet').then((m) => m.CLASS_FLEET_GROUP)],
  finance_cash: [
    () => import('./financeCrewSeason').then((m) => m.FINANCE_CREW_SEASON_GROUP),
    () => import('./wave2FinanceRisk').then((m) => m.FINANCE_RISK_GROUP),
  ],
  crew_stcw: [() => import('./financeCrewSeason').then((m) => m.FINANCE_CREW_SEASON_GROUP)],
  season_calendar: [() => import('./financeCrewSeason').then((m) => m.FINANCE_CREW_SEASON_GROUP)],
  operations_ports: [() => import('./operations').then((m) => m.OPERATIONS_GROUP)],
  port_dossier: [() => import('./operations').then((m) => m.OPERATIONS_GROUP)],
  suppliers_legal: [() => import('./suppliersLegal').then((m) => m.SUPPLIERS_LEGAL_GROUP)],
  emergency_cards: [() => import('./wave2Emergency').then((m) => m.OPS_EMERGENCY_GROUP)],
  fleet_investment: [() => import('./wave2FinanceStudio').then((m) => m.FINANCE_STUDIO_GROUP)],
  network_strategy: [() => import('./wave2Strategy').then((m) => m.COMMERCIAL_STRATEGY_GROUP)],
};

function buildSingleModuleDef(id: ModuleId, groups: readonly ScreenGroup[]): ModuleDef | null {
  const meta = MODULE_META[id];
  if (!meta) return null;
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
  for (const g of groups) {
    for (const c of g.modules as readonly ModuleContribution[]) {
      if (c.moduleId === id) {
        screens.push(...c.screens);
      }
    }
  }
  if (screens.length === 0) return null;
  return {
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
  };
}

export function getSyncModuleDef(moduleId: string): ModuleDef | null | undefined {
  const id = moduleId as ModuleId;
  if (cachedModules.has(id)) return cachedModules.get(id);
  if (syncRegistryModules) {
    return syncRegistryModules.find((m) => m.id === id) ?? null;
  }
  const loaders = MODULE_GROUP_LOADERS[id];
  if (!loaders || loaders.length === 0) {
    const built = buildSingleModuleDef(id, []);
    cachedModules.set(id, built);
    return built;
  }
  return undefined;
}

/** Lazily loads only the screen group(s) needed by `moduleId` (never pulls the full registry). */
export async function loadModuleDef(moduleId: string): Promise<ModuleDef | null> {
  const syncHit = getSyncModuleDef(moduleId);
  if (syncHit !== undefined) return syncHit;
  const id = moduleId as ModuleId;
  const loaders = MODULE_GROUP_LOADERS[id] ?? [];
  const groups = await Promise.all(loaders.map((fn) => fn()));
  const built = buildSingleModuleDef(id, groups);
  cachedModules.set(id, built);
  return built;
}
