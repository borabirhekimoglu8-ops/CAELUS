import type { ScreenGroup } from '../../platform/types';
import { makeLocalizedScreen } from '../screenLocale';
import { BoardPackScreen } from './BoardPackScreen';
import { executiveBriefingItems } from './briefing';

export const EXECUTIVE_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'executive_report',
      screens: [
        makeLocalizedScreen({
          id: 'board_pack',
          title: {
            tr: 'CAELUS Logolu Kurul Sunumu Paketi (PDF + HTML + .xlsx)',
            en: 'CAELUS Branded Board Presentation Pack (PDF + HTML + .xlsx)',
            el: 'Φάκελος Παρουσίασης Δ.Σ. CAELUS (PDF + HTML + .xlsx)',
            fr: 'Dossier de Présentation Conseil CAELUS (PDF + HTML + .xlsx)',
          },
          tabLabel: {
            tr: 'Kurul Paketi',
            en: 'Board Pack',
            el: 'Φάκελος Δ.Σ.',
            fr: 'Dossier Conseil',
          },
          focusRoles: ['executive', 'compliance_class'],
          component: BoardPackScreen,
        }),
      ],
    },
  ],
  briefingItems: executiveBriefingItems,
};
