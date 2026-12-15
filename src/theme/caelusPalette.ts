/**
 * CAELUS OS — Palette, Lighting Theme Tokens & Live Strait Risk Visual Contract
 *
 * - Preserves the v6 obsidian dark palette (`night` default) and never overrides #63 neutral
 *   monochrome modes (`data-theme-mode="mono-dark" | "mono-light"`).
 * - Lighting themes (`day` | `dusk` | `night`, with `auto` from local clock / prefers-color-scheme)
 *   drive both CSS custom properties (`src/styles/caelus.css`) and MapLibre GL map styles.
 * - Live strait risk thresholds mirror `functions/api/v1/_straits_watch_edge.ts` and are
 *   documented in `docs/DATA_CONTRACTS.md` (§6).
 */
export const CAELUS_PALETTE = {
  abyssBg: '#030A0E',
  sapphirePrimary: '#0C539B',
  coralAlert: '#B9331C',
  brassGold: '#B4996F',
  champagneLight: '#E5CE9F',
  textPrimary: '#CFCFCF',
  textSecondary: '#ACACAC',
  studioFloor: '#0B131B',
  surfaceElevated: '#07131C',
  borderSubtle: 'rgba(180, 153, 111, 0.22)',
} as const;

export const NEON_MONOCHROME_PALETTE = {
  canvas: '#070D19',
  panel: 'rgba(15, 25, 45, 0.72)',
  hover: 'rgba(30, 46, 78, 0.82)',
  sea: '#0B1528',
  land: '#111E33',
  coastline: '#38BDF8',
  textPrimary: '#F1F5F9',
  textSecondary: '#94A3B8',
  borderSubtle: 'rgba(148, 179, 214, 0.14)',
  borderActive: '#38BDF8',
  fresh: '#34D399',
  stale: '#FBBF24',
  critical: '#F87171',
} as const;

export const LAYOUT_CONSTANTS = {
  LEFT_RAIL_WIDTH_PX: 56,
  DRAWER_WIDTH_PX: 400,
  MIN_OPEN_SCENE_RATIO: 0.85,
  MAX_ACTIVE_WEBGL_CONTEXTS: 1,
} as const;

export type SceneViewMode = 'map3d' | 'globe3d' | 'ship360';
export type HomeHubTab =
  | 'passage'
  | 'fleet_studio'
  | 'agencies'
  | 'manifests'
  | 'executive'
  | 'worldmonitor'
  | 'market_watch'
  | 'gbrain'
  | 'assistant';
export type PassageDrawerId =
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
  | 'route_safety'
  | 'notebook'
  | 'agents_competitors'
  | 'commercial_class'
  | 'executive_report'
  | 'deck_logbook'
  | 'correspondence'
  | 'autonomous_wave2'
  | null;

// ---------------------------------------------------------------------------
// Day / Dusk / Night Token-Based Theme System (WCAG AA >= 4.5:1 Verified)
// ---------------------------------------------------------------------------

export type ResolvedLightingTheme = 'day' | 'dusk' | 'night';
export type LightingThemePreference = 'auto' | ResolvedLightingTheme;

export const LIGHTING_PREF_STORAGE_KEY = 'caelus_lighting_theme_pref_v1';
export const LIGHTING_CHANGE_EVENT = 'caelus-lighting-change';

export interface LightingThemeTokens {
  readonly id: ResolvedLightingTheme;
  readonly colorScheme: 'light' | 'dark';
  // UI surfaces & ink (WCAG AA >= 4.5:1 verified)
  readonly canvas: string;
  readonly surface: string;
  readonly surfaceAlt: string;
  readonly headerBg: string;
  readonly railBg: string;
  readonly borderSubtle: string;
  readonly borderStrong: string;
  readonly inkPrimary: string;
  readonly inkSecondary: string;
  readonly inkMuted: string;
  readonly accent: string;
  readonly accentInk: string;
  readonly focusRing: string;
  // MapLibre GL synchronized chart palette
  readonly mapSea: string;
  readonly mapLand: string;
  readonly mapCoast: string;
  readonly mapCenterline: string;
  readonly mapAnchorageFill: string;
  readonly mapAnchorageLine: string;
  readonly mapVesselStroke: string;
  readonly mapPopupBg: string;
  readonly mapPopupInk: string;
}

export const LIGHTING_THEMES: Record<ResolvedLightingTheme, LightingThemeTokens> = {
  day: {
    id: 'day',
    colorScheme: 'light',
    canvas: '#EEF2F6',
    surface: '#FFFFFF',
    surfaceAlt: '#F8FAFC',
    headerBg: '#FFFFFF',
    railBg: '#F1F5F9',
    borderSubtle: '#CBD5E1',
    borderStrong: '#475569',
    inkPrimary: '#0B1220',
    inkSecondary: '#334155',
    inkMuted: '#475569',
    accent: '#00205B',
    accentInk: '#FFFFFF',
    focusRing: '#00205B',
    mapSea: '#D8E6F2',
    mapLand: '#F8FAFC',
    mapCoast: '#334155',
    mapCenterline: '#0369A1',
    mapAnchorageFill: '#B91C1C',
    mapAnchorageLine: '#B91C1C',
    mapVesselStroke: '#FFFFFF',
    mapPopupBg: '#FFFFFF',
    mapPopupInk: '#0B1220',
  },
  dusk: {
    id: 'dusk',
    colorScheme: 'dark',
    canvas: '#0D1524',
    surface: '#131E31',
    surfaceAlt: '#192740',
    headerBg: '#0E1728',
    railBg: '#101B2E',
    borderSubtle: '#2A3B57',
    borderStrong: '#6484B0',
    inkPrimary: '#F1F5F9',
    inkSecondary: '#CBD5E1',
    inkMuted: '#9FB3CC',
    accent: '#60A5FA',
    accentInk: '#071120',
    focusRing: '#93C5FD',
    mapSea: '#0C1B2E',
    mapLand: '#1D2F47',
    mapCoast: '#7EA3CC',
    mapCenterline: '#93C5FD',
    mapAnchorageFill: '#F87171',
    mapAnchorageLine: '#F87171',
    mapVesselStroke: '#071120',
    mapPopupBg: '#131E31',
    mapPopupInk: '#F1F5F9',
  },
  night: {
    id: 'night',
    colorScheme: 'dark',
    canvas: '#000000',
    surface: '#0A0D12',
    surfaceAlt: '#11161F',
    headerBg: '#000000',
    railBg: '#050505',
    borderSubtle: '#222222',
    borderStrong: '#4A5568',
    inkPrimary: '#FFFFFF',
    inkSecondary: '#D4D8DF',
    inkMuted: '#9BA3B0',
    accent: '#60A5FA',
    accentInk: '#000000',
    focusRing: '#60A5FA',
    mapSea: '#071624',
    mapLand: '#16283A',
    mapCoast: '#5F87AD',
    mapCenterline: '#9BB8D6',
    mapAnchorageFill: '#F87171',
    mapAnchorageLine: '#F87171',
    mapVesselStroke: '#020A12',
    mapPopupBg: '#0A0D12',
    mapPopupInk: '#E8EDF3',
  },
};

export function isValidLightingPreference(v: string | null | undefined): v is LightingThemePreference {
  return v === 'auto' || v === 'day' || v === 'dusk' || v === 'night';
}

export function detectSystemColorScheme(): 'dark' | 'light' | 'no-preference' {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'dark';
  }
  if (window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
  if (window.matchMedia('(prefers-color-scheme: light)').matches) return 'light';
  return 'no-preference';
}

/**
 * Resolves the effective lighting theme (`day` | `dusk` | `night`).
 * Manual choices always win; `auto` uses the local clock (06–17 day, 05 & 18–20 dusk, 21–04 night)
 * while respecting an explicit OS `prefers-color-scheme: dark` during daytime to preserve dark v6.
 */
export function resolveLightingTheme(
  pref: LightingThemePreference,
  now: Date = new Date(),
  systemScheme: 'dark' | 'light' | 'no-preference' = detectSystemColorScheme()
): ResolvedLightingTheme {
  if (pref === 'day' || pref === 'dusk' || pref === 'night') return pref;
  const hour = now.getHours();
  if (hour >= 21 || hour < 5) return 'night';
  if (hour === 5 || (hour >= 18 && hour < 21)) return 'dusk';
  if (systemScheme === 'dark') return 'night';
  return 'day';
}

export function readInitialLightingPreference(): LightingThemePreference {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(LIGHTING_PREF_STORAGE_KEY);
      if (isValidLightingPreference(saved)) return saved;
    }
  } catch {
    // ignore storage restrictions
  }
  return 'auto';
}

export function readResolvedLightingThemeFromDom(): ResolvedLightingTheme {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.dataset.lighting;
    if (attr === 'day' || attr === 'dusk' || attr === 'night') return attr;
  }
  return 'night';
}

export interface LightingChangeDetail {
  preference: LightingThemePreference;
  resolved: ResolvedLightingTheme;
}

/**
 * Applies `data-lighting` and `data-lighting-pref` to `<html>`, persists manual/auto preference
 * to `localStorage`, and notifies active MapLibre charts via `caelus-lighting-change`.
 */
export function applyLightingThemeToDom(
  pref: LightingThemePreference,
  now: Date = new Date()
): ResolvedLightingTheme {
  const resolved = resolveLightingTheme(pref, now);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.lighting = resolved;
    document.documentElement.dataset.lightingPref = pref;
    // Ensure legacy inline ECDIS overrides never mask data-lighting surface/canvas tokens.
    document.documentElement.style.removeProperty('--caelus-surface');
    document.documentElement.style.removeProperty('--caelus-bg');
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LIGHTING_PREF_STORAGE_KEY, pref);
    }
  } catch {
    // ignore storage restrictions
  }
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<LightingChangeDetail>(LIGHTING_CHANGE_EVENT, {
        detail: { preference: pref, resolved },
      })
    );
  }
  return resolved;
}

const LIGHTING_LABELS: Record<'tr' | 'en' | 'el' | 'fr', Record<LightingThemePreference, string>> = {
  tr: { auto: 'Oto', day: 'Gündüz', dusk: 'Alacakaranlık', night: 'Gece' },
  en: { auto: 'Auto', day: 'Day', dusk: 'Dusk', night: 'Night' },
  el: { auto: 'Αυτόμ.', day: 'Ημέρα', dusk: 'Λυκόφως', night: 'Νύχτα' },
  fr: { auto: 'Auto', day: 'Jour', dusk: 'Crépuscule', night: 'Nuit' },
};

export function getLightingThemeLabel(pref: LightingThemePreference, locale: string): string {
  const key = (locale === 'tr' || locale === 'el' || locale === 'fr' ? locale : 'en') as keyof typeof LIGHTING_LABELS;
  return LIGHTING_LABELS[key][pref];
}

// ---------------------------------------------------------------------------
// Live Strait Risk Border Contract (docs/DATA_CONTRACTS.md §6)
// Mirrors server thresholds in functions/api/v1/_straits_watch_edge.ts
// ---------------------------------------------------------------------------

export type StraitRiskLevel = 'normal' | 'elevated' | 'high';

/** Exact server thresholds documented in `docs/DATA_CONTRACTS.md` (§6). */
export const STRAIT_RISK_THRESHOLDS = {
  docsRef: 'docs/DATA_CONTRACTS.md#6',
  elevated: {
    minWindKn: 22,
    maxVisibilityM: 2000,
    minQueueVessels: 40,
  },
  high: {
    minWindKn: 30,
    maxVisibilityM: 1000,
    minWaveHeightM: 2.5,
    minQueueVessels: 60,
  },
} as const;

export interface StraitRiskVisual {
  readonly border: string;
  readonly bgTint: string;
  readonly text: string;
  readonly mapRing: string;
  readonly mapLine: string;
}

export const STRAIT_RISK_VISUALS: Record<ResolvedLightingTheme, Record<StraitRiskLevel, StraitRiskVisual>> = {
  day: {
    normal: {
      border: '#047857',
      bgTint: 'rgba(4, 120, 87, 0.08)',
      text: '#065F46',
      mapRing: '#047857',
      mapLine: '#047857',
    },
    elevated: {
      border: '#B45309',
      bgTint: 'rgba(180, 83, 9, 0.10)',
      text: '#92400E',
      mapRing: '#B45309',
      mapLine: '#B45309',
    },
    high: {
      border: '#B91C1C',
      bgTint: 'rgba(185, 28, 28, 0.10)',
      text: '#991B1B',
      mapRing: '#B91C1C',
      mapLine: '#B91C1C',
    },
  },
  dusk: {
    normal: {
      border: '#34D399',
      bgTint: 'rgba(52, 211, 153, 0.10)',
      text: '#6EE7B7',
      mapRing: '#34D399',
      mapLine: '#34D399',
    },
    elevated: {
      border: '#FBBF24',
      bgTint: 'rgba(251, 191, 36, 0.12)',
      text: '#FDE68A',
      mapRing: '#FBBF24',
      mapLine: '#FBBF24',
    },
    high: {
      border: '#F87171',
      bgTint: 'rgba(248, 113, 113, 0.14)',
      text: '#FECACA',
      mapRing: '#F87171',
      mapLine: '#F87171',
    },
  },
  night: {
    normal: {
      border: '#34D399',
      bgTint: 'rgba(52, 211, 153, 0.08)',
      text: '#34D399',
      mapRing: '#34D399',
      mapLine: '#34D399',
    },
    elevated: {
      border: '#FBBF24',
      bgTint: 'rgba(251, 191, 36, 0.10)',
      text: '#FBBF24',
      mapRing: '#FBBF24',
      mapLine: '#FBBF24',
    },
    high: {
      border: '#F87171',
      bgTint: 'rgba(248, 113, 113, 0.12)',
      text: '#F87171',
      mapRing: '#F87171',
      mapLine: '#F87171',
    },
  },
};

export const STRAIT_RISK_LABELS: Record<'tr' | 'en' | 'el' | 'fr', Record<StraitRiskLevel, string>> = {
  tr: { normal: 'Normal', elevated: 'Dikkat', high: 'Yüksek risk' },
  en: { normal: 'Normal', elevated: 'Elevated', high: 'High risk' },
  el: { normal: 'Κανονική', elevated: 'Αυξημένος', high: 'Υψηλός κίνδυνος' },
  fr: { normal: 'Normal', elevated: 'Vigilance', high: 'Risque élevé' },
};

export function resolveStraitRiskVisual(
  level: StraitRiskLevel,
  lighting: ResolvedLightingTheme,
  locale: string
): StraitRiskVisual & { label: string; docsRef: string } {
  const lang = (locale === 'tr' || locale === 'el' || locale === 'fr' ? locale : 'en') as keyof typeof STRAIT_RISK_LABELS;
  return {
    ...STRAIT_RISK_VISUALS[lighting][level],
    label: STRAIT_RISK_LABELS[lang][level],
    docsRef: STRAIT_RISK_THRESHOLDS.docsRef,
  };
}
