import React, { createContext, useContext } from 'react';
import {
  Anchor,
  BookOpen,
  Building2,
  CalendarDays,
  Compass,
  Handshake,
  LifeBuoy,
  LineChart,
  FileSpreadsheet,
  FolderArchive,
  Scale,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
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

/** Çekmece gövdesinde render edilen mevcut (v25) ekranlar için köprü. */
export const LegacyRenderContext = createContext<(moduleId: ModuleId) => React.ReactNode>(
  () => null
);

function makeLegacyScreen(moduleId: ModuleId): React.ComponentType {
  const Legacy: React.FC = () => <>{useContext(LegacyRenderContext)(moduleId)}</>;
  Legacy.displayName = `Legacy(${moduleId})`;
  return Legacy;
}

interface ModuleMeta {
  titleTr: string;
  railLabelTr: string;
  icon: ModuleDef['icon'];
  focusRoles: readonly RoleId[];
  /** Mevcut v25 ekranı varsa ilk sekme. */
  legacy?: { id: string; titleTr: string; tabLabelTr: string };
}

/** Rayda görünme sırası = bu nesnenin anahtar sırası. */
export const MODULE_META: Record<ModuleId, ModuleMeta> = {
  route_safety: {
    titleTr: 'Rota, Emniyet ve What-If Senaryoları',
    railLabelTr: 'Rota ve Senaryolar',
    icon: Compass,
    focusRoles: ['executive', 'operations_captain'],
    legacy: { id: 'safety', titleTr: 'Rota Emniyeti ve Hız Optimizasyonu', tabLabelTr: 'Emniyet ve Hız' },
  },
  commercial_class: {
    titleTr: 'Ticari: Satış, Fiyatlama ve Kontenjan',
    railLabelTr: 'Ticari Satış ve Fiyatlama',
    icon: TrendingUp,
    focusRoles: ['executive'],
    legacy: { id: 'channels', titleTr: '6 Kanallı Satış ve Klas Bakım Maliyeti', tabLabelTr: '6 Kanal' },
  },
  agents_competitors: {
    titleTr: 'Rakipler, Altın Slot ve Liman Acenteleri',
    railLabelTr: 'Rakip ve Acenteler',
    icon: Building2,
    focusRoles: ['executive', 'operations_captain'],
    legacy: { id: 'agents', titleTr: 'Liman Acenteleri ve Ege Rakip Analizi', tabLabelTr: 'Acente ve Tarife' },
  },
  operations_ports: {
    titleTr: 'Liman Operasyonu',
    railLabelTr: 'Liman Operasyonu',
    icon: Anchor,
    focusRoles: ['operations_captain', 'compliance_class'],
  },
  port_dossier: {
    titleTr: 'Liman Ziyareti Dosyası',
    railLabelTr: 'Liman Ziyareti Dosyası',
    icon: FolderArchive,
    focusRoles: ['operations_captain', 'compliance_class'],
  },
  class_fleet: {
    titleTr: 'Klas, Sertifika ve Filo Uyumu',
    railLabelTr: 'Klas ve Sertifikalar',
    icon: ShieldCheck,
    focusRoles: ['compliance_class', 'executive', 'operations_captain'],
  },
  suppliers_legal: {
    titleTr: 'Tedarikçi, Otorite ve Hukuk Masası',
    railLabelTr: 'Tedarikçi ve Hukuk',
    icon: Scale,
    focusRoles: ['compliance_class', 'executive'],
  },
  finance_cash: {
    titleTr: '52 Haftalık Nakit Akışı',
    railLabelTr: 'Nakit Akışı',
    icon: Wallet,
    focusRoles: ['executive'],
  },
  crew_stcw: {
    titleTr: 'Mürettebat STCW ve Denizde Hizmet',
    railLabelTr: 'Mürettebat (STCW)',
    icon: Users,
    focusRoles: ['operations_captain', 'compliance_class'],
  },
  season_calendar: {
    titleTr: 'Sezonluk Doluluk ve Ek Sefer',
    railLabelTr: 'Sezon Takvimi',
    icon: CalendarDays,
    focusRoles: ['executive', 'operations_captain'],
  },
  fleet_investment: {
    titleTr: 'Filo Yatırımı ve Dönüşüm Analizi',
    railLabelTr: 'Filo Yatırımı',
    icon: LineChart,
    focusRoles: ['executive'],
  },
  network_strategy: {
    titleTr: 'Hat Ağı ve Filo Stratejisi',
    railLabelTr: 'Ağ Stratejisi',
    icon: Handshake,
    focusRoles: ['executive', 'operations_captain'],
  },
  emergency_cards: {
    titleTr: 'Köprüüstü Acil Durum Kartları',
    railLabelTr: 'Acil Durum Kartları',
    icon: LifeBuoy,
    focusRoles: ['operations_captain', 'compliance_class'],
  },
  notebook: {
    titleTr: 'Yerel Bilgi Defteri ve Kaynaklar',
    railLabelTr: 'Bilgi Defteri',
    icon: BookOpen,
    focusRoles: ['executive', 'operations_captain', 'compliance_class'],
    legacy: { id: 'notebook', titleTr: 'Yerel Bilgi Defteri ve Kaynaklar', tabLabelTr: 'Kaynaklar' },
  },
  executive_report: {
    titleTr: 'Yönetici Raporu ve Kurul Paketi',
    railLabelTr: 'Rapor ve Kurul Paketi',
    icon: FileSpreadsheet,
    focusRoles: ['executive', 'compliance_class'],
    legacy: { id: 'report', titleTr: 'Yönetici Nihai Fizibilite Raporu', tabLabelTr: 'Fizibilite' },
  },
};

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
      screens.push({
        id: meta.legacy.id,
        titleTr: meta.legacy.titleTr,
        tabLabelTr: meta.legacy.tabLabelTr,
        focusRoles: meta.focusRoles,
        component: makeLegacyScreen(id),
      });
    }
    screens.push(...(extra.get(id) ?? []));
    if (screens.length === 0) continue;
    out.push({
      id,
      titleTr: meta.titleTr,
      railLabelTr: meta.railLabelTr,
      icon: meta.icon,
      focusRoles: meta.focusRoles,
      screens,
    });
  }
  return out;
}

/** Tüm modüller (tek sefer üretilir; ekran bileşen kimlikleri sabit kalır). */
export const MODULES: readonly ModuleDef[] = buildModules();

export function modulesForRole(modules: readonly ModuleDef[], role: RoleId): ModuleDef[] {
  return modules.filter((m) => !m.focusRoles || m.focusRoles.includes(role));
}

export function defaultScreenFor(mod: ModuleDef, role: RoleId): ScreenDef {
  return mod.screens.find((s) => s.focusRoles?.includes(role)) ?? mod.screens[0];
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
