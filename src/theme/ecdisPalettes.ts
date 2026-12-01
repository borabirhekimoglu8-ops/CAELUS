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
 * Institutional Swiss Light Maritime Chart (day default), Bridge Dusk, and ECDIS Red-Amber Night palettes.
 */
export const ECDIS_BRIDGE_PALETTES: Record<BridgeLightingMode, EcdisBridgePalette> = {
  day: {
    id: 'day',
    labelTr: 'Kurumsal Gündüz',
    seaBg: '#DCE8F5',
    landFill: '#F1F5F9',
    coastGlow: '#93C5FD',
    coastLine: '#64748B',
    surfacePanel: '#FFFFFF',
    primaryAccent: '#1E3A8A',
    secondaryBrass: '#475569',
    alertRed: '#B91C1C',
    headingGold: '#0F172A',
    textPrimary: '#0F172A',
    textSecondary: '#475569',
    routeRgb: [30, 58, 138],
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
  root.style.setProperty('--caelus-bg', p.seaBg);
  root.style.setProperty('--caelus-sapphire', p.primaryAccent);
  root.style.setProperty('--caelus-coral', p.alertRed);
  root.style.setProperty('--caelus-brass', p.secondaryBrass);
  root.style.setProperty('--caelus-champagne', p.headingGold);
  root.style.setProperty('--caelus-text-primary', p.textPrimary);
  root.style.setProperty('--caelus-text-secondary', p.textSecondary);
  root.style.setProperty('--caelus-surface', p.surfacePanel);
}
