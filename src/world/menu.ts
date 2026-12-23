/**
 * The world screen's slim menu (tek dünya Phase 5.1): Filo, Sefer, Şirket. Every screen of the
 * app is listed under one of them, or is the Core. The route planner sits under Sefer.
 */
import type { PrimaryDomainId } from '../components/layout/PrimaryNavigationRail';
import type { MenuHeadingId } from '../domain/navigation/menuModel';

export const SCREEN_PATHS: Record<PrimaryDomainId, string> = {
  globe: '#/passage',
  fleet: '#/fleet',
  worldmonitor: '#/worldmonitor',
  ports_authorities: '#/agencies',
  manifests_commercial: '#/manifests',
  executive_finance: '#/executive',
  market_watch: '#/market',
  local_vault: '#/vault',
  assistant: '#/assistant',
};

export const WORLD_MENU: readonly { readonly id: MenuHeadingId; readonly domains: readonly PrimaryDomainId[] }[] = [
  { id: 'filo', domains: ['fleet', 'worldmonitor'] },
  { id: 'sefer', domains: ['globe', 'ports_authorities', 'manifests_commercial'] },
  { id: 'sirket', domains: ['executive_finance', 'market_watch', 'local_vault'] },
];
