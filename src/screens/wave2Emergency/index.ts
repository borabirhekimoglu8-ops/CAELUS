import type { ScreenGroup } from '../../platform/types';
import { EmergencySopepSarCards } from '../../ui/operations/EmergencySopepSarCards';

export const OPS_EMERGENCY_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'emergency_cards',
      screens: [
        {
          id: 'cards',
          titleTr: 'SOPEP, SAR ve LOF Acil Eylem Kartları',
          tabLabelTr: 'Acil Kartlar',
          focusRoles: ['operations_captain', 'compliance_class', 'executive'],
          component: EmergencySopepSarCards,
        },
      ],
    },
  ],
};
