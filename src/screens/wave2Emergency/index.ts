import type { ScreenGroup } from '../../platform/types';
import { makeLocalizedScreen } from '../screenLocale';
import { EmergencySopepSarCards } from '../../ui/operations/EmergencySopepSarCards';

export const OPS_EMERGENCY_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'emergency_cards',
      screens: [
        makeLocalizedScreen({
          id: 'cards',
          title: {
            tr: 'SOPEP, SAR ve LOF Acil Eylem Kartları',
            en: 'SOPEP, SAR & LOF Emergency Action Cards',
            el: 'Κάρτες Έκτακτης Δράσης SOPEP, SAR & LOF',
            fr: 'Fiches d’Action d’Urgence SOPEP, SAR & LOF',
          },
          tabLabel: {
            tr: 'Acil Kartlar',
            en: 'Emergency Cards',
            el: 'Κάρτες Έκτακτης',
            fr: 'Fiches Urgence',
          },
          focusRoles: ['operations_captain', 'compliance_class', 'executive'],
          component: EmergencySopepSarCards,
        }),
      ],
    },
  ],
};
