/**
 * CAELUS OS — Görev 16: "Benim Masam" Kişiselleştirilebilir Çalışma Alanı (`WorkspacePresets.ts`)
 *
 * Favori limanlar, gemiler, para birimi (EUR/USD/TRY), varsayılan rol ve 4 ana KPI'yı
 * yerel kasada saklayıp her açılışta kullanıcının kendi masasını yükler.
 * Sıfır varsayılan sahte gemi kuralını korur (kullanıcı kaydetmediyse favoriler boştur).
 */

import { useCallback, useState } from 'react';
import type { RoleId } from '../../platform/types';
import {
  getActiveIntlLocale,
  pickLocaleText,
  type ActiveLocaleCode,
} from '../../i18n/activeLocale';

export type WorkspaceCurrency = 'EUR' | 'USD' | 'TRY';

export type ExecutiveKpiSlotId =
  | 'annual_ebitda'
  | 'breakeven_load'
  | 'five_year_npv'
  | 'ukc_safety_margin'
  | 'daily_net_margin'
  | 'fuel_ets_per_rt'
  | 'weather_operability'
  | 'cash_runway_days';

export interface KpiSlotCatalogItem {
  id: ExecutiveKpiSlotId;
  labelTr: string;
  unitHint: string;
  categoryTr: 'Finance' | 'Operations' | 'Safety' | 'Finans' | 'Operasyon' | 'Emniyet' | (string & {});
}

export function getExecutiveKpiCatalog(locale?: ActiveLocaleCode): KpiSlotCatalogItem[] {
  const unitCurrency = pickLocaleText(
    { tr: 'Para Birimi', en: 'Currency', el: 'Νόμισμα', fr: 'Devise' },
    locale
  );
  const unitDays = pickLocaleText({ tr: 'Gün', en: 'Days', el: 'Ημέρες', fr: 'Jours' }, locale);
  const catFin = pickLocaleText({ tr: 'Finans', en: 'Finance', el: 'Οικονομικά', fr: 'Finance' }, locale);
  const catOps = pickLocaleText({ tr: 'Operasyon', en: 'Operations', el: 'Επιχειρήσεις', fr: 'Opérations' }, locale);
  const catSafe = pickLocaleText({ tr: 'Emniyet', en: 'Safety', el: 'Ασφάλεια', fr: 'Sécurité' }, locale);

  return [
    {
      id: 'annual_ebitda',
      labelTr: pickLocaleText(
        {
          tr: 'Yıllık Net İşletme Kârı (FAVÖK)',
          en: 'Annual Net Operating Profit (EBITDA)',
          el: 'Ετήσια Καθαρά Λειτουργικά Κέρδη (EBITDA)',
          fr: 'Résultat net d’exploitation annuel (EBITDA)',
        },
        locale
      ),
      unitHint: unitCurrency,
      categoryTr: catFin,
    },
    {
      id: 'breakeven_load',
      labelTr: pickLocaleText(
        {
          tr: 'Başabaş Doluluk Oranı',
          en: 'Breakeven Load Factor',
          el: 'Νεκρό Σημείο Πληρότητας',
          fr: 'Taux de remplissage d’équilibre',
        },
        locale
      ),
      unitHint: '%',
      categoryTr: catFin,
    },
    {
      id: 'five_year_npv',
      labelTr: pickLocaleText(
        {
          tr: '5 Yıllık Net Bugünkü Değer (NBD)',
          en: '5-Year Net Present Value (NPV)',
          el: '5-Ετής Καθαρή Παρούσα Αξία (NPV)',
          fr: 'Valeur actuelle nette sur 5 ans (VAN)',
        },
        locale
      ),
      unitHint: unitCurrency,
      categoryTr: catFin,
    },
    {
      id: 'ukc_safety_margin',
      labelTr: pickLocaleText(
        {
          tr: 'Net Omurga Altı Açıklık (UKC)',
          en: 'Net Under-Keel Clearance (UKC)',
          el: 'Καθαρό Βάθος Υπό Τρόπιδα (UKC)',
          fr: 'Pied de pilote net (UKC)',
        },
        locale
      ),
      unitHint: 'm',
      categoryTr: catSafe,
    },
    {
      id: 'daily_net_margin',
      labelTr: pickLocaleText(
        {
          tr: 'Günlük Net İşletme Marjı',
          en: 'Daily Net Operating Margin',
          el: 'Ημερήσιο Καθαρό Λειτουργικό Περιθώριο',
          fr: 'Marge opérationnelle nette quotidienne',
        },
        locale
      ),
      unitHint: unitCurrency,
      categoryTr: catFin,
    },
    {
      id: 'fuel_ets_per_rt',
      labelTr: pickLocaleText(
        {
          tr: 'Sefer Başı Yakıt & Karbon Maliyeti',
          en: 'Fuel & Carbon Cost per Round Trip',
          el: 'Κόστος Καυσίμων & Άνθρακα ανά Δρομολόγιο',
          fr: 'Coût carburant & carbone par aller-retour',
        },
        locale
      ),
      unitHint: unitCurrency,
      categoryTr: catOps,
    },
    {
      id: 'weather_operability',
      labelTr: pickLocaleText(
        {
          tr: 'Yıllık Hava Operabilite Oranı',
          en: 'Annual Weather Operability Rate',
          el: 'Ετήσιος Δείκτης Καιρικής Επιχειρησιακότητας',
          fr: 'Taux d’opérabilité météo annuel',
        },
        locale
      ),
      unitHint: '%',
      categoryTr: catOps,
    },
    {
      id: 'cash_runway_days',
      labelTr: pickLocaleText(
        {
          tr: 'Bileşik Şok Nakit Dayanma Süresi',
          en: 'Compound Shock Cash Runway',
          el: 'Διάρκεια Ρευστότητας σε Σύνθετο Σοκ',
          fr: 'Autonomie de trésorerie en choc combiné',
        },
        locale
      ),
      unitHint: unitDays,
      categoryTr: catFin,
    },
  ];
}

export const EXECUTIVE_KPI_CATALOG: readonly KpiSlotCatalogItem[] = getExecutiveKpiCatalog('en');

export interface MyDeskWorkspacePreset {
  id: string;
  presetName: string;
  favoritePorts: string[]; // UN/LOCODE listesi (örn. ['TRSEF', 'GRSMI'])
  favoriteVesselImos: string[]; // 7 haneli IMO listesi
  currency: WorkspaceCurrency;
  defaultRole: RoleId;
  pinnedKpis: [ExecutiveKpiSlotId, ExecutiveKpiSlotId, ExecutiveKpiSlotId, ExecutiveKpiSlotId];
  updatedAtIso: string;
}

const STORAGE_KEY = 'caelus.workspace.my_desk.v1';
let memoryFallbackPreset: MyDeskWorkspacePreset | null = null;

/** Şeffaf çevrimdışı döviz dönüşüm referans katsayıları (EUR bazlı, 2026) */
export const FX_RATES_FROM_EUR: Record<WorkspaceCurrency, number> = {
  EUR: 1.0,
  USD: 1.09,
  TRY: 38.5,
};

export function createDefaultWorkspacePreset(locale?: ActiveLocaleCode): MyDeskWorkspacePreset {
  return {
    id: 'desk-default',
    presetName: pickLocaleText(
      { tr: 'Benim Masam', en: 'My Desk', el: 'Το Γραφείο Μου', fr: 'Mon Bureau' },
      locale
    ),
    favoritePorts: [],
    favoriteVesselImos: [],
    currency: 'EUR',
    defaultRole: 'executive',
    pinnedKpis: ['annual_ebitda', 'breakeven_load', 'five_year_npv', 'ukc_safety_margin'],
    updatedAtIso: new Date().toISOString(),
  };
}

export function convertFromEur(amountEur: number, currency: WorkspaceCurrency): number {
  const rate = FX_RATES_FROM_EUR[currency] ?? 1.0;
  return Math.round(amountEur * rate);
}

export function formatWorkspaceCurrency(
  amountEur: number,
  currency: WorkspaceCurrency,
  intlLocale = getActiveIntlLocale()
): string {
  const converted = convertFromEur(amountEur, currency);
  const symbol = currency === 'EUR' ? '€' : currency === 'USD' ? '$' : '₺';
  const abs = Math.abs(converted).toLocaleString(intlLocale);
  return converted < 0 ? `-${abs} ${symbol}` : `${abs} ${symbol}`;
}

function normalizePreset(raw: Partial<MyDeskWorkspacePreset> | null | undefined): MyDeskWorkspacePreset {
  const base = createDefaultWorkspacePreset();
  if (!raw || typeof raw !== 'object') return base;
  const validKpis = new Set(EXECUTIVE_KPI_CATALOG.map((k) => k.id));
  const rawKpis = Array.isArray(raw.pinnedKpis)
    ? raw.pinnedKpis.filter((k): k is ExecutiveKpiSlotId => validKpis.has(k as ExecutiveKpiSlotId))
    : [];
  const mergedKpis = [...rawKpis];
  for (const fallback of base.pinnedKpis) {
    if (mergedKpis.length >= 4) break;
    if (!mergedKpis.includes(fallback)) mergedKpis.push(fallback);
  }

  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : base.id,
    presetName:
      typeof raw.presetName === 'string' && raw.presetName.trim()
        ? raw.presetName.trim().slice(0, 48)
        : base.presetName,
    favoritePorts: Array.isArray(raw.favoritePorts)
      ? Array.from(
          new Set(
            raw.favoritePorts
              .map((p) => String(p).trim().toUpperCase())
              .filter((p) => /^[A-Z]{5}$/.test(p))
          )
        ).slice(0, 16)
      : [],
    favoriteVesselImos: Array.isArray(raw.favoriteVesselImos)
      ? Array.from(
          new Set(
            raw.favoriteVesselImos
              .map((i) => String(i).replace(/\D/g, ''))
              .filter((i) => i.length === 7)
          )
        ).slice(0, 12)
      : [],
    currency: raw.currency === 'USD' || raw.currency === 'TRY' ? raw.currency : 'EUR',
    defaultRole:
      raw.defaultRole === 'operations_captain' || raw.defaultRole === 'compliance_class'
        ? raw.defaultRole
        : 'executive',
    pinnedKpis: [mergedKpis[0], mergedKpis[1], mergedKpis[2], mergedKpis[3]],
    updatedAtIso: typeof raw.updatedAtIso === 'string' ? raw.updatedAtIso : new Date().toISOString(),
  };
}

export function loadWorkspacePreset(): MyDeskWorkspacePreset {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = normalizePreset(JSON.parse(raw));
        memoryFallbackPreset = parsed;
        return parsed;
      }
    }
  } catch {
    // Kısıtlı tarayıcı ortamında bellek yedeği kullanılır
  }
  return memoryFallbackPreset ? { ...memoryFallbackPreset } : createDefaultWorkspacePreset();
}

export function saveWorkspacePreset(next: Partial<MyDeskWorkspacePreset>): MyDeskWorkspacePreset {
  const current = loadWorkspacePreset();
  const merged = normalizePreset({
    ...current,
    ...next,
    updatedAtIso: new Date().toISOString(),
  });
  memoryFallbackPreset = merged;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    }
  } catch {
    // Sessiz yedek
  }
  return merged;
}

export function resetWorkspacePreset(): MyDeskWorkspacePreset {
  const fresh = createDefaultWorkspacePreset();
  memoryFallbackPreset = fresh;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Sessiz temizlik
  }
  return fresh;
}

export function toggleFavoritePortInPreset(unlocode: string): MyDeskWorkspacePreset {
  const code = unlocode.trim().toUpperCase();
  const cur = loadWorkspacePreset();
  const exists = cur.favoritePorts.includes(code);
  const favoritePorts = exists
    ? cur.favoritePorts.filter((p) => p !== code)
    : [...cur.favoritePorts, code];
  return saveWorkspacePreset({ favoritePorts });
}

export function toggleFavoriteVesselInPreset(imo: string): MyDeskWorkspacePreset {
  const clean = imo.replace(/\D/g, '');
  const cur = loadWorkspacePreset();
  const exists = cur.favoriteVesselImos.includes(clean);
  const favoriteVesselImos = exists
    ? cur.favoriteVesselImos.filter((v) => v !== clean)
    : [...cur.favoriteVesselImos, clean];
  return saveWorkspacePreset({ favoriteVesselImos });
}

export function useWorkspacePreset() {
  const [preset, setPreset] = useState<MyDeskWorkspacePreset>(() => loadWorkspacePreset());

  const updatePreset = useCallback((patch: Partial<MyDeskWorkspacePreset>) => {
    const saved = saveWorkspacePreset(patch);
    setPreset(saved);
    return saved;
  }, []);

  const togglePort = useCallback((unlocode: string) => {
    const saved = toggleFavoritePortInPreset(unlocode);
    setPreset(saved);
    return saved;
  }, []);

  const toggleVessel = useCallback((imo: string) => {
    const saved = toggleFavoriteVesselInPreset(imo);
    setPreset(saved);
    return saved;
  }, []);

  const reset = useCallback(() => {
    const fresh = resetWorkspacePreset();
    setPreset(fresh);
    return fresh;
  }, []);

  return { preset, updatePreset, togglePort, toggleVessel, reset };
}
