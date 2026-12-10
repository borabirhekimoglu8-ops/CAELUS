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
