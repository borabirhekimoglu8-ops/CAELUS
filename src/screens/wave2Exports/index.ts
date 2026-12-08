import type { ScreenGroup } from '../../platform/types';
import { makeLocalizedScreen } from '../screenLocale';
import { NatoQuadChartPdf } from '../../ui/exports/NatoQuadChartPdf';

export const EXPORTS_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'executive_report',
      screens: [
        makeLocalizedScreen({
          id: 'nato_dataroom',
          title: {
            tr: "NATO DIANA Quad Chart, Lloyd's Pitch ve M&A Veri Odası",
            en: "NATO DIANA Quad Chart, Lloyd's Pitch & M&A Data Room",
            el: "NATO DIANA Quad Chart, Παρουσίαση Lloyd's & M&A Data Room",
            fr: "NATO DIANA Quad Chart, Pitch Lloyd's & Salle de Données M&A",
          },
          tabLabel: {
            tr: 'Veri Odası',
            en: 'Data Room',
            el: 'Αίθουσα Δεδομένων',
            fr: 'Data Room',
          },
          focusRoles: ['executive', 'compliance_class'],
          component: NatoQuadChartPdf,
        }),
      ],
    },
  ],
};
