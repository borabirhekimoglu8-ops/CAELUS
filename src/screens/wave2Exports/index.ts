import type { ScreenGroup } from '../../platform/types';
import { NatoQuadChartPdf } from '../../ui/exports/NatoQuadChartPdf';

export const EXPORTS_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'executive_report',
      screens: [
        {
          id: 'nato_dataroom',
          titleTr: "NATO DIANA Quad Chart, Lloyd's Pitch ve M&A Veri Odası",
          tabLabelTr: 'Veri Odası',
          focusRoles: ['executive', 'compliance_class'],
          component: NatoQuadChartPdf,
        },
      ],
    },
  ],
};
