import { describe, it, expect, beforeEach } from 'vitest';
import {
  applyLightingThemeToDom,
  getLightingThemeLabel,
  LIGHTING_CHANGE_EVENT,
  LIGHTING_PREF_STORAGE_KEY,
  LIGHTING_THEMES,
  readInitialLightingPreference,
  readResolvedLightingThemeFromDom,
  resolveLightingTheme,
  resolveStraitRiskVisual,
  STRAIT_RISK_LABELS,
  STRAIT_RISK_THRESHOLDS,
  STRAIT_RISK_VISUALS,
  type LightingChangeDetail,
  type ResolvedLightingTheme,
  type StraitRiskLevel,
} from '../src/theme/caelusPalette';
import { applyThemeModeToDom } from '../src/styles/themeMode';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

describe('N2: Day / Dusk / Night Themes & Live Strait Risk Border Contract', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute('data-lighting');
    document.documentElement.removeAttribute('data-lighting-pref');
    document.documentElement.removeAttribute('data-theme-mode');
  });

  it('resolves auto mode deterministically from local clock and prefers-color-scheme', () => {
    const mk = (hour: number) => new Date(2026, 6, 15, hour, 30, 0);
    // Night hours (21:00–04:59) always resolve to night
    expect(resolveLightingTheme('auto', mk(2), 'light')).toBe('night');
    expect(resolveLightingTheme('auto', mk(22), 'light')).toBe('night');
    // Twilight hours (05:00–05:59, 18:00–20:59) resolve to dusk
    expect(resolveLightingTheme('auto', mk(5), 'light')).toBe('dusk');
    expect(resolveLightingTheme('auto', mk(19), 'dark')).toBe('dusk');
    // Daytime hours (06:00–17:59) respect light/no-preference -> day, OS dark -> night
    expect(resolveLightingTheme('auto', mk(11), 'light')).toBe('day');
    expect(resolveLightingTheme('auto', mk(11), 'no-preference')).toBe('day');
    expect(resolveLightingTheme('auto', mk(11), 'dark')).toBe('night');
    // Manual overrides always win regardless of clock or OS scheme
    expect(resolveLightingTheme('day', mk(2), 'dark')).toBe('day');
    expect(resolveLightingTheme('dusk', mk(12), 'light')).toBe('dusk');
    expect(resolveLightingTheme('night', mk(12), 'light')).toBe('night');
  });

  it('persists manual lighting preference in localStorage and dispatches MapLibre sync event', () => {
    let lastDetail: LightingChangeDetail | null = null;
    const listener = (ev: Event) => {
      lastDetail = (ev as CustomEvent<LightingChangeDetail>).detail;
    };
    window.addEventListener(LIGHTING_CHANGE_EVENT, listener);
    try {
      expect(readInitialLightingPreference()).toBe('auto');
      const resolved = applyLightingThemeToDom('dusk');
      expect(resolved).toBe('dusk');
      expect(window.localStorage.getItem(LIGHTING_PREF_STORAGE_KEY)).toBe('dusk');
      expect(readInitialLightingPreference()).toBe('dusk');
      expect(readResolvedLightingThemeFromDom()).toBe('dusk');
      expect(document.documentElement.dataset.lighting).toBe('dusk');
      expect(document.documentElement.dataset.lightingPref).toBe('dusk');
      expect(lastDetail).toEqual({ preference: 'dusk', resolved: 'dusk' });
    } finally {
      window.removeEventListener(LIGHTING_CHANGE_EVENT, listener);
    }
  });

  it('preserves #63 neutral B&W mode attributes untouched when switching lighting themes', () => {
    applyThemeModeToDom('mono-dark');
    applyLightingThemeToDom('day');
    expect(document.documentElement.dataset.themeMode).toBe('mono-dark');
    expect(document.documentElement.dataset.monochrome).toBe('true');
    expect(document.documentElement.dataset.lighting).toBe('day');
  });

  it('meets WCAG AA (>= 4.5:1) contrast for all foreground/background pairs across day, dusk, and night', () => {
    const themes: ResolvedLightingTheme[] = ['day', 'dusk', 'night'];
    for (const id of themes) {
      const t = LIGHTING_THEMES[id];
      expect(contrastRatio(t.inkPrimary, t.canvas), `${id} inkPrimary/canvas`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.inkPrimary, t.surface), `${id} inkPrimary/surface`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.inkSecondary, t.surface), `${id} inkSecondary/surface`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.inkMuted, t.surface), `${id} inkMuted/surface`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.accentInk, t.accent), `${id} accentInk/accent`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.mapPopupInk, t.mapPopupBg), `${id} popup`).toBeGreaterThanOrEqual(4.5);
      // Distinct MapLibre sea/land fills per theme so map visibly adapts
      expect(t.mapSea).not.toBe(t.mapLand);
    }
    expect(LIGHTING_THEMES.day.mapSea).not.toBe(LIGHTING_THEMES.night.mapSea);
    expect(LIGHTING_THEMES.dusk.mapSea).not.toBe(LIGHTING_THEMES.night.mapSea);
  });

  it('links live strait risk thresholds to DATA_CONTRACTS.md and provides WCAG AA colors + 4-locale text labels', () => {
    expect(STRAIT_RISK_THRESHOLDS.docsRef).toBe('docs/DATA_CONTRACTS.md#6');
    expect(STRAIT_RISK_THRESHOLDS.elevated.minWindKn).toBe(22);
    expect(STRAIT_RISK_THRESHOLDS.high.minWindKn).toBe(30);
    expect(STRAIT_RISK_THRESHOLDS.high.minQueueVessels).toBe(60);

    const locales = ['tr', 'en', 'el', 'fr'] as const;
    const levels: StraitRiskLevel[] = ['normal', 'elevated', 'high'];
    const themes: ResolvedLightingTheme[] = ['day', 'dusk', 'night'];

    for (const loc of locales) {
      for (const pref of ['auto', 'day', 'dusk', 'night'] as const) {
        const lbl = getLightingThemeLabel(pref, loc);
        expect(lbl.length).toBeGreaterThan(0);
        if (loc === 'en') expect(lbl).not.toMatch(/[ğĞşŞıİ]/);
      }
      for (const lv of levels) {
        const label = STRAIT_RISK_LABELS[loc][lv];
        expect(label.length).toBeGreaterThan(0);
        if (loc === 'en') expect(label).not.toMatch(/[ğĞşŞıİ]/);
      }
    }

    for (const th of themes) {
      for (const lv of levels) {
        const vis = resolveStraitRiskVisual(lv, th, 'en');
        expect(vis.label).toBe(STRAIT_RISK_LABELS.en[lv]);
        expect(vis.docsRef).toBe('docs/DATA_CONTRACTS.md#6');
        expect(
          contrastRatio(STRAIT_RISK_VISUALS[th][lv].text, LIGHTING_THEMES[th].surface),
          `${th}/${lv} risk text contrast`
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
