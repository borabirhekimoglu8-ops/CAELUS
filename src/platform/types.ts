import type React from 'react';
import type { LucideIcon } from 'lucide-react';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import type { MaritimePort } from '../data/portsRegistry';
import type { QuadCoreEvaluationBundle } from '../core/deterministicQuadEngine';
import type {
  AnnualMaintenanceBreakdown,
  SixChannelCommercialSummary,
} from '../commercial/salesAndClassMaintenance';

/* -------------------------------------------------------------------------- */
/*  Rol görünümü                                                              */
/* -------------------------------------------------------------------------- */

export type RoleId = 'executive' | 'operations_captain' | 'compliance_class';

export const ROLE_LABELS_TR: Record<RoleId, string> = {
  executive: 'Yönetici',
  operations_captain: 'Operasyon / Kaptan',
  compliance_class: 'Uyum / Klas',
};

export const ROLE_LABELS_BY_LOCALE: Record<'tr' | 'en' | 'el' | 'fr', Record<RoleId, string>> = {
  tr: ROLE_LABELS_TR,
  en: {
    executive: 'Executive',
    operations_captain: 'Operations / Master',
    compliance_class: 'Compliance / Class',
  },
  el: {
    executive: 'Διοίκηση',
    operations_captain: 'Επιχειρήσεις / Πλοίαρχος',
    compliance_class: 'Συμμόρφωση / Νηογνώμονας',
  },
  fr: {
    executive: 'Direction',
    operations_captain: 'Opérations / Commandant',
    compliance_class: 'Conformité / Classe',
  },
};

export function getRoleLabel(locale: 'tr' | 'en' | 'el' | 'fr', role: RoleId): string {
  return (ROLE_LABELS_BY_LOCALE[locale] ?? ROLE_LABELS_BY_LOCALE.en)[role];
}

export const ALL_ROLES: readonly RoleId[] = [
  'executive',
  'operations_captain',
  'compliance_class',
];

/* -------------------------------------------------------------------------- */
/*  Tazelik ve hesaplama kanıtı                                               */
/* -------------------------------------------------------------------------- */

/**
 * live  : Zaman damgası gerçek bir canlı akıştan gelir.
 * cache : Son başarılı akışın önbelleği.
 * model : CAELUS hesabı (girdi değiştiğinde yeniden üretilir) ya da tanımlı referans tablo.
 */
export type ProvenanceKind = 'live' | 'cache' | 'model';

export interface Provenance {
  kind: ProvenanceKind;
  /** Kaynağın kullanıcıya gösterilen adı (ör. "Liman Tarifesi 2026"). */
  sourceTr: string;
  /** Verinin ait olduğu an (ISO-8601). */
  asOfIso: string;
  /** Kaynak güvenilirliği 0–100 (yaşlanma cezası ayrıca uygulanır). */
  reliability: number;
}

export interface EvidenceInput {
  labelTr: string;
  value: string | number;
  unit?: string;
}

export interface CalcEvidence {
  titleTr: string;
  /** İnsan okunur formül, ör. "Net gelir = Brüt × (1 − Komisyon)". */
  formulaTr: string;
  inputs: readonly EvidenceInput[];
  /** Adım adım ara sonuçlar (isteğe bağlı). */
  steps?: readonly { labelTr: string; expression: string; value: string }[];
  resultLabelTr: string;
  resultValue: string;
  /** Kaynak / dayanak notu. */
  basisTr?: string;
}

/* -------------------------------------------------------------------------- */
/*  Uygulama bağlamı (ekranların tek veri kaynağı)                            */
/* -------------------------------------------------------------------------- */

export interface WhatIfParams {
  fuelPriceEurPerTon: number;
  expectedLoadFactorPct: number;
  avgTicketFareEur: number;
  /** Servis hızı (deniz mili/saat) */
  speedKnots: number;
  /** Rüzgâr (deniz mili/saat) */
  windKnots: number;
}

/**
 * Rota seçilmeden de (Ana Menü brifingi) hesaplanabilen temel bağlam.
 * Çekmece ekranları `CaelusContextValue` (rota + emniyet/hız sonucu garanti) kullanır.
 */
export interface BaseContext {
  /** Testlerde sabitlenebilen saat. */
  now: () => Date;
  route: ComputedSeaRoute | null;
  originPort: MaritimePort | null;
  destinationPort: MaritimePort | null;
  vessel: VerifiedImoVessel | null;
  evalBundle: QuadCoreEvaluationBundle | null;
  commercial: SixChannelCommercialSummary;
  maintenance: AnnualMaintenanceBreakdown;
  params: WhatIfParams;
  setParams: (patch: Partial<WhatIfParams>) => void;
  role: RoleId;
  setRole: (role: RoleId) => void;
}

export interface CaelusContextValue extends BaseContext {
  route: ComputedSeaRoute;
  evalBundle: QuadCoreEvaluationBundle;
}

/* -------------------------------------------------------------------------- */
/*  Ekran / modül kayıt sözleşmesi                                            */
/* -------------------------------------------------------------------------- */

export interface ScreenDef {
  id: string;
  titleTr: string;
  /** Çekmece içindeki sekme etiketi (kısa). */
  tabLabelTr: string;
  /** Bu ekranı öncelikli gören roller; boş = tümü. Ekran gizlenmez, yalnızca öne alınır. */
  focusRoles?: readonly RoleId[];
  /** Works out a voyage, so it can open only once a route is chosen. */
  needsRoute?: boolean;
  /** Works from the ship’s own measures, so it can open only once a ship is chosen. */
  needsShip?: boolean;
  component: React.ComponentType;
}

export interface ModuleDef {
  /** `PassageDrawerId` ile birebir aynı. */
  id: string;
  titleTr: string;
  railLabelTr: string;
  icon: LucideIcon;
  focusRoles?: readonly RoleId[];
  screens: readonly ScreenDef[];
}

/* -------------------------------------------------------------------------- */
/*  Kurul paketi ve sabah brifingi sözleşmesi                                 */
/* -------------------------------------------------------------------------- */

/** Excel hücre değeri: sabit ya da CANLI FORMÜL. */
export type SheetCell =
  | string
  | number
  | { formula: string; result: number | string };

export interface BoardTable {
  headersTr: readonly string[];
  rows: readonly (readonly SheetCell[])[];
  /** Hangi sütunlar sayısal (tabular-nums + biçim). 0-tabanlı. */
  numericColumns?: readonly number[];
  /** Excel sayı biçimi (sütun başına), ör. '#,##0' veya '0.0%'. */
  columnFormats?: Readonly<Record<number, string>>;
}

export interface BoardSection {
  id: string;
  titleTr: string;
  /** Tek cümlelik yönetici özeti. */
  summaryTr: string;
  kpis: readonly { labelTr: string; valueText: string }[];
  table?: BoardTable;
  provenance: Provenance;
}

export interface BriefingItem {
  id: string;
  severity: 'info' | 'attention' | 'critical';
  /** Kısa başlık, ör. "3 sertifika 30 gün içinde bitiyor". */
  titleTr: string;
  detailTr: string;
  /** Tıklanınca açılacak çekmece modülü ve ekranı. */
  target?: { moduleId: string; screenId: string };
  roles?: readonly RoleId[];
  provenance: Provenance;
  evidence?: CalcEvidence;
}

/** Bir grubun mevcut bir çekmece modülüne eklediği ekranlar (modül başlık/ikonu registry'de). */
export interface ModuleContribution {
  moduleId: ModuleId;
  screens: readonly ScreenDef[];
}

export type ModuleId =
  | 'route_safety'
  | 'commercial_class'
  | 'agents_competitors'
  | 'operations_ports'
  | 'port_dossier'
  | 'class_fleet'
  | 'suppliers_legal'
  | 'finance_cash'
  | 'crew_stcw'
  | 'season_calendar'
  | 'fleet_investment'
  | 'network_strategy'
  | 'emergency_cards'
  | 'notebook'
  | 'executive_report';

/** Bir ekran grubunun dışa açtığı katkılar. */
export interface ScreenGroup {
  modules: readonly ModuleContribution[];
  boardSections?: (ctx: BaseContext) => BoardSection[];
  briefingItems?: (ctx: BaseContext) => BriefingItem[];
}

