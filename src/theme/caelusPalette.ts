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

export const CAELUS_SAPPHIRE_GOLD_PALETTE = {
  abyssBg: '#040B14',
  sapphireTop: '#071729',
  gold: '#C4A66F',
  goldLight: '#F5E7C6',
  liveTurquoise: '#2DD4BF',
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
    canvas: '#EDF2F7',
    surface: '#FFFFFF',
    surfaceAlt: '#F5F8FC',
    headerBg: '#FFFFFF',
    railBg: '#EDF2F7',
    borderSubtle: '#CBD5E1',
    borderStrong: '#475569',
    inkPrimary: '#071729',
    inkSecondary: '#1E334A',
    inkMuted: '#3E546C',
    accent: '#071729',
    accentInk: '#F5E7C6',
    focusRing: '#071729',
    mapSea: '#D6E6F4',
    mapLand: '#F8FAFC',
    mapCoast: '#334E68',
    mapCenterline: '#0F6B66',
    mapAnchorageFill: '#B91C1C',
    mapAnchorageLine: '#B91C1C',
    mapVesselStroke: '#FFFFFF',
    mapPopupBg: '#FFFFFF',
    mapPopupInk: '#071729',
  },
  dusk: {
    id: 'dusk',
    colorScheme: 'dark',
    canvas: '#0A192C',
    surface: '#0F233C',
    surfaceAlt: '#152E4D',
    headerBg: '#081525',
    railBg: '#0B1C31',
    borderSubtle: '#233F63',
    borderStrong: '#6387B3',
    inkPrimary: '#F5F8FC',
    inkSecondary: '#D2DFEE',
    inkMuted: '#A5BCD6',
    accent: '#D4B782',
    accentInk: '#040B14',
    focusRing: '#F5E7C6',
    mapSea: '#0A1A2E',
    mapLand: '#18304C',
    mapCoast: '#7DA5CF',
    mapCenterline: '#2DD4BF',
    mapAnchorageFill: '#F87171',
    mapAnchorageLine: '#F87171',
    mapVesselStroke: '#06111F',
    mapPopupBg: '#0F233C',
    mapPopupInk: '#F5F8FC',
  },
  night: {
    id: 'night',
    colorScheme: 'dark',
    canvas: '#040B14',
    surface: '#071729',
    surfaceAlt: '#0B2038',
    headerBg: '#040B14',
    railBg: '#05101E',
    borderSubtle: '#16304D',
    borderStrong: '#4E6E91',
    inkPrimary: '#F8FAFC',
    inkSecondary: '#D6E1EE',
    inkMuted: '#9EB3CA',
    accent: '#C4A66F',
    accentInk: '#040B14',
    focusRing: '#F5E7C6',
    mapSea: '#051322',
    mapLand: '#0E243B',
    mapCoast: '#5B87B5',
    mapCenterline: '#2DD4BF',
    mapAnchorageFill: '#F87171',
    mapAnchorageLine: '#F87171',
    mapVesselStroke: '#040B14',
    mapPopupBg: '#071729',
    mapPopupInk: '#F8FAFC',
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

let lightingSwitchToken = 0;

/**
 * Commits the new theme's computed colours with transitions frozen, then re-enables
 * transitions after two animation frames so later hover/focus animations still run.
 */
function releaseLightingSwitchFreeze(root: HTMLElement): void {
  const token = ++lightingSwitchToken;
  const release = () => {
    if (token === lightingSwitchToken) delete root.dataset.lightingSwitching;
  };
  if (typeof window === 'undefined') {
    release();
    return;
  }
  try {
    // Force a synchronous style flush so every element adopts the new tokens instantly.
    void window.getComputedStyle(root).color;
    if (document.body) void window.getComputedStyle(document.body).backgroundColor;
  } catch {
    // ignore environments without full CSSOM support
  }
  if (typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(() => window.requestAnimationFrame(release));
  } else {
    window.setTimeout(release, 32);
  }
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
    const root = document.documentElement;
    // Freeze colour transitions while the theme tokens swap, so no element is left
    // half-way between two themes (e.g. day text on a night rail) for a few frames.
    root.dataset.lightingSwitching = 'true';
    root.dataset.lighting = resolved;
    root.dataset.lightingPref = pref;
    // Ensure legacy inline ECDIS overrides never mask data-lighting surface/canvas tokens.
    root.style.removeProperty('--caelus-surface');
    root.style.removeProperty('--caelus-bg');
    releaseLightingSwitchFreeze(root);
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

const LIGHTING_LABELS: Record<string, Record<LightingThemePreference, string>> = {
  tr: { auto: 'Oto', day: 'Gündüz', dusk: 'Alacakaranlık', night: 'Gece' },
  en: { auto: 'Auto', day: 'Day', dusk: 'Dusk', night: 'Night' },
  el: { auto: 'Αυτόμ.', day: 'Ημέρα', dusk: 'Λυκόφως', night: 'Νύχτα' },
  fr: { auto: 'Auto', day: 'Jour', dusk: 'Crépuscule', night: 'Nuit' },
  es: { auto: 'Auto', day: 'Día', dusk: 'Ocaso', night: 'Noche' },
  de: { auto: 'Auto', day: 'Tag', dusk: 'Dämmerung', night: 'Nacht' },
  it: { auto: 'Auto', day: 'Giorno', dusk: 'Crepuscolo', night: 'Notte' },
  pl: { auto: 'Auto', day: 'Dzień', dusk: 'Zmierzch', night: 'Noc' },
  nb: { auto: 'Auto', day: 'Dag', dusk: 'Skumring', night: 'Natt' },
  hr: { auto: 'Auto', day: 'Dan', dusk: 'Sumrak', night: 'Noć' },
  ru: { auto: 'Авто', day: 'День', dusk: 'Сумерки', night: 'Ночь' },
  uk: { auto: 'Авто', day: 'День', dusk: 'Сутінки', night: 'Ніч' },
  zh: { auto: '自动', day: '白天', dusk: '黄昏', night: '夜间' },
  ar: { auto: 'تلقائي', day: 'نهار', dusk: 'غسق', night: 'ليل' },
};

export function getLightingThemeLabel(pref: LightingThemePreference, locale: string): string {
  const table = LIGHTING_LABELS[locale] ?? LIGHTING_LABELS.en;
  return table[pref];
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
