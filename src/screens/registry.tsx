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
import { pickLocaleText, type ActiveLocaleCode } from '../i18n/activeLocale';
import type { LocaleTextMap } from './screenLocale';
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

/** Bridge for legacy (v25) screens rendered inside the drawer body. */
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
  legacy?: { id: string; titleTr: string; tabLabelTr: string };
}

interface ModuleMetaTextSpec {
  title: LocaleTextMap;
  railLabel: LocaleTextMap;
  icon: ModuleDef['icon'];
  focusRoles: readonly RoleId[];
  legacy?: { id: string; title: LocaleTextMap; tabLabel: LocaleTextMap };
}

const MODULE_META_SPEC: Record<ModuleId, ModuleMetaTextSpec> = {
  route_safety: {
    title: {
      tr: 'Rota, Emniyet ve What-If Senaryoları',
      en: 'Route, Safety & What-If Scenarios',
      el: 'Διαδρομή, Ασφάλεια & Σενάρια What-If',
      fr: 'Route, Sécurité & Scénarios What-If',
    },
    railLabel: {
      tr: 'Rota ve Senaryolar',
      en: 'Route & Scenarios',
      el: 'Διαδρομή & Σενάρια',
      fr: 'Route & Scénarios',
    },
    icon: Compass,
    focusRoles: ['executive', 'operations_captain'],
    legacy: {
      id: 'safety',
      title: {
        tr: 'Rota Emniyeti ve Hız Optimizasyonu',
        en: 'Route Safety & Speed Optimization',
        el: 'Ασφάλεια Διαδρομής & Βελτιστοποίηση Ταχύτητας',
        fr: 'Sécurité de Route & Optimisation de Vitesse',
      },
      tabLabel: {
        tr: 'Emniyet ve Hız',
        en: 'Safety & Speed',
        el: 'Ασφάλεια & Ταχύτητα',
        fr: 'Sécurité & Vitesse',
      },
    },
  },
  commercial_class: {
    title: {
      tr: 'Ticari: Satış, Fiyatlama ve Kontenjan',
      en: 'Commercial: Sales, Pricing & Allotment',
      el: 'Εμπορικά: Πωλήσεις, Τιμολόγηση & Κατανομή',
      fr: 'Commercial : Ventes, Tarification & Contingent',
    },
    railLabel: {
      tr: 'Ticari Satış ve Fiyatlama',
      en: 'Commercial Sales & Pricing',
      el: 'Πωλήσεις & Τιμολόγηση',
      fr: 'Ventes & Tarification',
    },
    icon: TrendingUp,
    focusRoles: ['executive'],
    legacy: {
      id: 'channels',
      title: {
        tr: '6 Kanallı Satış ve Klas Bakım Maliyeti',
        en: '6-Channel Sales & Class Maintenance Cost',
        el: 'Πωλήσεις 6 Καναλιών & Κόστος Συντήρησης Κλάσης',
        fr: 'Ventes 6 Canaux & Coût de Maintenance de Classe',
      },
      tabLabel: {
        tr: '6 Kanal',
        en: '6 Channels',
        el: '6 Κανάλια',
        fr: '6 Canaux',
      },
    },
  },
  agents_competitors: {
    title: {
      tr: 'Rakipler, Altın Slot ve Liman Acenteleri',
      en: 'Competitors, Golden Slots & Port Agents',
      el: 'Ανταγωνισμός, Χρυσές Θυρίδες & Λιμενικοί Πράκτορες',
      fr: 'Concurrents, Créneaux d’Or & Agents Portuaires',
    },
    railLabel: {
      tr: 'Rakip ve Acenteler',
      en: 'Competitors & Agents',
      el: 'Ανταγωνισμός & Πράκτορες',
      fr: 'Concurrents & Agents',
    },
    icon: Building2,
    focusRoles: ['executive', 'operations_captain'],
    legacy: {
      id: 'agents',
      title: {
        tr: 'Liman Acenteleri ve Ege Rakip Analizi',
        en: 'Port Agents & Aegean Competitor Analysis',
        el: 'Λιμενικοί Πράκτορες & Ανάλυση Ανταγωνισμού Αιγαίου',
        fr: 'Agents Portuaires & Analyse Concurrentielle Égée',
      },
      tabLabel: {
        tr: 'Acente ve Tarife',
        en: 'Agents & Tariffs',
        el: 'Πράκτορες & Τιμολόγια',
        fr: 'Agents & Tarifs',
      },
    },
  },
  operations_ports: {
    title: {
      tr: 'Liman Operasyonu',
      en: 'Port Operations',
      el: 'Λιμενικές Επιχειρήσεις',
      fr: 'Opérations Portuaires',
    },
    railLabel: {
      tr: 'Liman Operasyonu',
      en: 'Port Operations',
      el: 'Λιμενικές Επιχειρήσεις',
      fr: 'Opérations Portuaires',
    },
    icon: Anchor,
    focusRoles: ['operations_captain', 'compliance_class'],
  },
  port_dossier: {
    title: {
      tr: 'Liman Ziyareti Dosyası',
      en: 'Port Call Dossier',
      el: 'Φάκελος Προσέγγισης Λιμένα',
      fr: 'Dossier d’Escale Portuaire',
    },
    railLabel: {
      tr: 'Liman Ziyareti Dosyası',
      en: 'Port Call Dossier',
      el: 'Φάκελος Προσέγγισης',
      fr: 'Dossier d’Escale',
    },
    icon: FolderArchive,
    focusRoles: ['operations_captain', 'compliance_class'],
  },
  class_fleet: {
    title: {
      tr: 'Klas, Sertifika ve Filo Uyumu',
      en: 'Class, Certificates & Fleet Fit',
      el: 'Νηογνώμονας, Πιστοποιητικά & Συμβατότητα Στόλου',
      fr: 'Classe, Certificats & Compatibilité Flotte',
    },
    railLabel: {
      tr: 'Klas ve Sertifikalar',
      en: 'Class & Certificates',
      el: 'Νηογνώμονας & Πιστοποιητικά',
      fr: 'Classe & Certificats',
    },
    icon: ShieldCheck,
    focusRoles: ['compliance_class', 'executive', 'operations_captain'],
  },
  suppliers_legal: {
    title: {
      tr: 'Tedarikçi, Otorite ve Hukuk Masası',
      en: 'Suppliers, Authorities & Legal Desk',
      el: 'Προμηθευτές, Αρχές & Νομικό Γραφείο',
      fr: 'Fournisseurs, Autorités & Bureau Juridique',
    },
    railLabel: {
      tr: 'Tedarikçi ve Hukuk',
      en: 'Suppliers & Legal',
      el: 'Προμηθευτές & Νομικά',
      fr: 'Fournisseurs & Juridique',
    },
    icon: Scale,
    focusRoles: ['compliance_class', 'executive'],
  },
  finance_cash: {
    title: {
      tr: '52 Haftalık Nakit Akışı',
      en: '52-Week Cash Flow',
      el: 'Ταμειακές Ροές 52 Εβδομάδων',
      fr: 'Flux de Trésorerie 52 Semaines',
    },
    railLabel: {
      tr: 'Nakit Akışı',
      en: 'Cash Flow',
      el: 'Ταμειακές Ροές',
      fr: 'Flux de Trésorerie',
    },
    icon: Wallet,
    focusRoles: ['executive'],
  },
  crew_stcw: {
    title: {
      tr: 'Mürettebat STCW ve Denizde Hizmet',
      en: 'Crew STCW & Sea Service',
      el: 'Πλήρωμα STCW & Θαλάσσια Υπηρεσία',
      fr: 'Équipage STCW & Temps de Mer',
    },
    railLabel: {
      tr: 'Mürettebat (STCW)',
      en: 'Crew (STCW)',
      el: 'Πλήρωμα (STCW)',
      fr: 'Équipage (STCW)',
    },
    icon: Users,
    focusRoles: ['operations_captain', 'compliance_class'],
  },
  season_calendar: {
    title: {
      tr: 'Sezonluk Doluluk ve Ek Sefer',
      en: 'Seasonal Occupancy & Extra Sailings',
      el: 'Εποχική Πληρότητα & Έκτακτα Δρομολόγια',
      fr: 'Taux Saisonnier & Rotations Supplémentaires',
    },
    railLabel: {
      tr: 'Sezon Takvimi',
      en: 'Season Calendar',
      el: 'Εποχικό Ημερολόγιο',
      fr: 'Calendrier Saisonnier',
    },
    icon: CalendarDays,
    focusRoles: ['executive', 'operations_captain'],
  },
  fleet_investment: {
    title: {
      tr: 'Filo Yatırımı ve Dönüşüm Analizi',
      en: 'Fleet Investment & Valuation Studio',
      el: 'Επένδυση Στόλου & Αποτίμηση',
      fr: 'Investissement Flotte & Valorisation',
    },
    railLabel: {
      tr: 'Filo Yatırımı',
      en: 'Fleet Investment',
      el: 'Επένδυση Στόλου',
      fr: 'Investissement Flotte',
    },
    icon: LineChart,
    focusRoles: ['executive'],
  },
  network_strategy: {
    title: {
      tr: 'Hat Ağı ve Filo Stratejisi',
      en: 'Route Network & Fleet Strategy',
      el: 'Δίκτυο Γραμμών & Στρατηγική Στόλου',
      fr: 'Réseau de Lignes & Stratégie de Flotte',
    },
    railLabel: {
      tr: 'Ağ Stratejisi',
      en: 'Network Strategy',
      el: 'Στρατηγική Δικτύου',
      fr: 'Stratégie Réseau',
    },
    icon: Handshake,
    focusRoles: ['executive', 'operations_captain'],
  },
  emergency_cards: {
    title: {
      tr: 'Köprüüstü Acil Durum Kartları',
      en: 'Bridge Emergency Action Cards',
      el: 'Κάρτες Έκτακτης Ανάγκης Γέφυρας',
      fr: 'Fiches d’Action d’Urgence Passerelle',
    },
    railLabel: {
      tr: 'Acil Durum Kartları',
      en: 'Emergency Cards',
      el: 'Κάρτες Έκτακτης Ανάγκης',
      fr: 'Fiches d’Urgence',
    },
    icon: LifeBuoy,
    focusRoles: ['operations_captain', 'compliance_class'],
  },
  notebook: {
    title: {
      tr: 'Yerel Bilgi Defteri ve Kaynaklar',
      en: 'Local Knowledge Notebook & Sources',
      el: 'Τοπικό Σημειωματάριο Γνώσης & Πηγές',
      fr: 'Carnet Documentaire Local & Sources',
    },
    railLabel: {
      tr: 'Bilgi Defteri',
      en: 'Knowledge Vault',
      el: 'Αποθετήριο Γνώσης',
      fr: 'Coffre Documentaire',
    },
    icon: BookOpen,
    focusRoles: ['executive', 'operations_captain', 'compliance_class'],
    legacy: {
      id: 'notebook',
      title: {
        tr: 'Yerel Bilgi Defteri ve Kaynaklar',
        en: 'Local Knowledge Notebook & Sources',
        el: 'Τοπικό Σημειωματάριο Γνώσης & Πηγές',
        fr: 'Carnet Documentaire Local & Sources',
      },
      tabLabel: {
        tr: 'Kaynaklar',
        en: 'Sources',
        el: 'Πηγές',
        fr: 'Sources',
      },
    },
  },
  executive_report: {
    title: {
      tr: 'Yönetici Raporu ve Kurul Paketi',
      en: 'Executive Report & Board Pack',
      el: 'Έκθεση Διοίκησης & Φάκελος Δ.Σ.',
      fr: 'Rapport Exécutif & Dossier Conseil',
    },
    railLabel: {
      tr: 'Rapor ve Kurul Paketi',
      en: 'Executive Report',
      el: 'Έκθεση Διοίκησης',
      fr: 'Rapport Exécutif',
    },
    icon: FileSpreadsheet,
    focusRoles: ['executive', 'compliance_class'],
    legacy: {
      id: 'report',
      title: {
        tr: 'Yönetici Nihai Fizibilite Raporu',
        en: 'Executive Feasibility Report',
        el: 'Τελική Έκθεση Σκοπιμότητας Διοίκησης',
        fr: 'Rapport Exécutif de Faisabilité',
      },
      tabLabel: {
        tr: 'Fizibilite',
        en: 'Feasibility',
        el: 'Σκοπιμότητα',
        fr: 'Faisabilité',
      },
    },
  },
};

function createModuleMeta(spec: ModuleMetaTextSpec): ModuleMeta {
  const legacySpec = spec.legacy;
  return {
    get titleTr() {
      return pickLocaleText(spec.title);
    },
    get railLabelTr() {
      return pickLocaleText(spec.railLabel);
    },
    icon: spec.icon,
    focusRoles: spec.focusRoles,
    legacy: legacySpec
      ? {
          id: legacySpec.id,
          get titleTr() {
            return pickLocaleText(legacySpec.title);
          },
          get tabLabelTr() {
            return pickLocaleText(legacySpec.tabLabel);
          },
        }
      : undefined,
  };
}

/** Rail display order equals key order of this registry map. */
export const MODULE_META: Record<ModuleId, ModuleMeta> = Object.fromEntries(
  (Object.keys(MODULE_META_SPEC) as ModuleId[]).map((id) => [
    id,
    createModuleMeta(MODULE_META_SPEC[id]),
  ])
) as Record<ModuleId, ModuleMeta>;

export function getModuleTitle(id: ModuleId, locale?: ActiveLocaleCode): string {
  const spec = MODULE_META_SPEC[id];
  return spec ? pickLocaleText(spec.title, locale) : id;
}

export function getModuleRailLabel(id: ModuleId, locale?: ActiveLocaleCode): string {
  const spec = MODULE_META_SPEC[id];
  return spec ? pickLocaleText(spec.railLabel, locale) : id;
}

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
