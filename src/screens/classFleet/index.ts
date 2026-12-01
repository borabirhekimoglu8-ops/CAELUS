import type { ScreenGroup } from '../../platform/types';
import { IacsScreen } from './IacsScreen';
import { CertsScreen } from './CertsScreen';
import { DrydockScreen } from './DrydockScreen';
import { FitScreen } from './FitScreen';
import { classFleetBoardSections, classFleetBriefingItems } from './board';

/** Klas ve Filo Uyumu: IACS, sertifika takvimi, havuzlama bütçesi, gemi–liman uyumu. */
export const CLASS_FLEET_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'class_fleet',
      screens: [
        {
          id: 'iacs',
          titleTr: 'IACS Klas Kuruluşları',
          tabLabelTr: 'IACS',
          focusRoles: ['compliance_class'],
          component: IacsScreen,
        },
        {
          id: 'certs',
          titleTr: 'Sertifika Takvimi (90/60/30)',
          tabLabelTr: 'Sertifikalar',
          focusRoles: ['compliance_class'],
          component: CertsScreen,
        },
        {
          id: 'drydock',
          titleTr: 'Havuzlama ve Bakım Bütçesi',
          tabLabelTr: 'Havuzlama',
          focusRoles: ['compliance_class', 'executive'],
          component: DrydockScreen,
        },
        {
          id: 'fit',
          titleTr: 'Gemi–Liman Uyum Matrisi',
          tabLabelTr: 'Liman Uyumu',
          focusRoles: ['operations_captain'],
          component: FitScreen,
        },
      ],
    },
  ],
  boardSections: classFleetBoardSections,
  briefingItems: classFleetBriefingItems,
};
