/**
 * CAELUS OS — Palette & Layout Constants
 * Note: Legacy `CAELUS_PALETTE` keys retained for backward compatibility with unit tests;
 * NEON V4 monochrome design tokens live in `src/styles/tokens.css` and `NEON_MONOCHROME_PALETTE`.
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
  canvas: '#000000',
  panel: '#0B0C0E',
  hover: '#14161A',
  sea: '#05070A',
  land: '#14181F',
  coastline: '#475569',
  textPrimary: '#FFFFFF',
  textSecondary: '#A8B0BC',
  borderSubtle: 'rgba(255, 255, 255, 0.14)',
  borderActive: '#FFFFFF',
  fresh: '#22C55E',
  stale: '#F59E0B',
  critical: '#DC2626',
} as const;

export const LAYOUT_CONSTANTS = {
  LEFT_RAIL_WIDTH_PX: 56,
  DRAWER_WIDTH_PX: 400,
  MIN_OPEN_SCENE_RATIO: 0.85,
  MAX_ACTIVE_WEBGL_CONTEXTS: 1,
} as const;

export type SceneViewMode = 'map3d' | 'globe3d' | 'ship360';
export type HomeHubTab = 'passage' | 'agencies' | 'vision50' | 'worldmonitor' | 'gbrain' | 'assistant';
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
