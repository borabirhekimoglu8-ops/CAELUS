import type { ScreenGroup } from '../../platform/types';
import { makeLocalizedScreen } from '../screenLocale';
import { HubSpokeNetworkDesigner } from '../../ui/commercial/HubSpokeNetworkDesigner';
import { NashGameMatrix } from '../../ui/commercial/NashGameMatrix';

export const COMMERCIAL_STRATEGY_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'network_strategy',
      screens: [
        makeLocalizedScreen({
          id: 'hub',
          title: {
            tr: 'Hub-and-Spoke Aktarma Ağı Tasarımcısı',
            en: 'Hub-and-Spoke Route Network Designer',
            el: 'Σχεδιαστής Δικτύου Hub-and-Spoke',
            fr: 'Concepteur de Réseau Hub-and-Spoke',
          },
          tabLabel: {
            tr: 'Hub Ağı',
            en: 'Hub Network',
            el: 'Δίκτυο Hub',
            fr: 'Réseau Hub',
          },
          focusRoles: ['executive', 'operations_captain'],
          needsRoute: true,
          needsShip: true,
          component: HubSpokeNetworkDesigner,
        }),
        makeLocalizedScreen({
          id: 'nash',
          title: {
            tr: 'Nash Dengesi Rekabet Matrisi',
            en: 'Nash Equilibrium Competition Matrix',
            el: 'Πίνακας Ανταγωνισμού Ισορροπίας Nash',
            fr: 'Matrice Concurrentielle d’Équilibre de Nash',
          },
          tabLabel: {
            tr: 'Nash Matrisi',
            en: 'Nash Matrix',
            el: 'Πίνακας Nash',
            fr: 'Matrice Nash',
          },
          focusRoles: ['executive'],
          needsRoute: true,
          needsShip: true,
          component: NashGameMatrix,
        }),
      ],
    },
  ],
};
