import type { ScreenGroup } from '../../platform/types';
import { HubSpokeNetworkDesigner } from '../../ui/commercial/HubSpokeNetworkDesigner';
import { NashGameMatrix } from '../../ui/commercial/NashGameMatrix';

export const COMMERCIAL_STRATEGY_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'network_strategy',
      screens: [
        {
          id: 'hub',
          titleTr: 'Hub-and-Spoke Aktarma Ağı Tasarımcısı',
          tabLabelTr: 'Hub Ağı',
          focusRoles: ['executive', 'operations_captain'],
          component: HubSpokeNetworkDesigner,
        },
        {
          id: 'nash',
          titleTr: 'Nash Dengesi Rekabet Matrisi',
          tabLabelTr: 'Nash Matrisi',
          focusRoles: ['executive'],
          component: NashGameMatrix,
        },
      ],
    },
  ],
};
