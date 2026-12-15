export type BridgeLightingMode = 'day' | 'dusk' | 'night';

export interface EcdisBridgePalette {
  id: BridgeLightingMode;
  labelTr: string;
  seaBg: string;
  landFill: string;
  coastGlow: string;
  coastLine: string;
  surfacePanel: string;
  primaryAccent: string;
  secondaryBrass: string;
  alertRed: string;
  headingGold: string;
  textPrimary: string;
  textSecondary: string;
  routeRgb: [number, number, number];
}

/**
 * Synchronized Deep Maritime Obsidian (day default), Bridge Dusk, and ECDIS Red-Amber Night palettes.
 */
export const ECDIS_BRIDGE_PALETTES: Record<BridgeLightingMode, EcdisBridgePalette> = {
  day: {
    id: 'day',
    labelTr: 'Derin Deniz Obsidyen',
    seaBg: '#070D19',
    landFill: '#111E33',
    coastGlow: '#1E3A5F',
    coastLine: '#38BDF8',
    surfacePanel: 'rgba(15, 25, 45, 0.72)',
    primaryAccent: '#38BDF8',
    secondaryBrass: '#94A3B8',
    alertRed: '#F87171',
    headingGold: '#F1F5F9',
    textPrimary: '#F1F5F9',
    textSecondary: '#94A3B8',
    routeRgb: [56, 189, 248],
  },
  dusk: {
    id: 'dusk',
    labelTr: 'Alacakaranlık',
    seaBg: '#0F172A',
    landFill: '#1E293B',
    coastGlow: '#334155',
    coastLine: '#64748B',
    surfacePanel: '#0F172A',
    primaryAccent: '#1E3A8A',
    secondaryBrass: '#94A3B8',
    alertRed: '#DC2626',
    headingGold: '#F8FAFC',
    textPrimary: '#F8FAFC',
    textSecondary: '#CBD5E1',
    routeRgb: [96, 165, 250],
  },
  night: {
    id: 'night',
    labelTr: 'Köprüüstü Gece Görüşü',
    seaBg: '#090505',
    landFill: '#180B09',
    coastGlow: '#7A2414',
    coastLine: '#B9331C',
    surfacePanel: '#120807',
    primaryAccent: '#991B1B',
    secondaryBrass: '#C87D4B',
    alertRed: '#EF4444',
    headingGold: '#FDE68A',
    textPrimary: '#F5D0B8',
    textSecondary: '#C89B82',
    routeRgb: [224, 118, 62],
  },
};

export function applyBridgePaletteToDocument(mode: BridgeLightingMode): void {
  if (typeof document === 'undefined') return;
  const p = ECDIS_BRIDGE_PALETTES[mode];
  const root = document.documentElement;
  const themeMode = root.getAttribute('data-theme-mode');
  const lighting = root.getAttribute('data-lighting');
  const isMonochrome = themeMode === 'mono-dark' || themeMode === 'mono-light';
  const hasLightingTheme = lighting === 'day' || lighting === 'dusk' || lighting === 'night';
  root.style.setProperty('--caelus-sapphire', p.primaryAccent);
  root.style.setProperty('--caelus-coral', p.alertRed);
  root.style.setProperty('--caelus-brass', p.secondaryBrass);
  root.style.setProperty('--caelus-champagne', p.headingGold);
  root.style.setProperty('--caelus-text-primary', p.textPrimary);
  root.style.setProperty('--caelus-text-secondary', p.textSecondary);
  if (isMonochrome || hasLightingTheme) {
    root.style.removeProperty('--caelus-bg');
    root.style.removeProperty('--caelus-surface');
  } else {
    root.style.setProperty('--caelus-bg', p.seaBg);
    root.style.setProperty('--caelus-surface', p.surfacePanel);
  }
}
