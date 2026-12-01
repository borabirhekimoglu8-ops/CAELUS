import type { ScreenGroup } from '../../platform/types';
import { PricingScreen } from './PricingScreen';
import { CampaignScreen } from './CampaignScreen';
import { AllotmentScreen } from './AllotmentScreen';
import { SegmentsScreen } from './SegmentsScreen';
import { WhatIfScreen } from './WhatIfScreen';
import { SplitScreen } from './SplitScreen';
import { GoldenSlotScreen } from './GoldenSlotScreen';
import { OnboardRevPax } from '../../ui/commercial/OnboardRevPax';
import { commercialBoardSections, commercialBriefingItems } from './board';

export const COMMERCIAL_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'commercial_class',
      screens: [
        {
          id: 'pricing',
          titleTr: 'Dinamik Bilet ve Navlun Fiyatlama (3–5 Kademe)',
          tabLabelTr: 'Fiyatlama',
          focusRoles: ['executive'],
          component: PricingScreen,
        },
        {
          id: 'campaign',
          titleTr: 'Kampanya ve İndirim Simülatörü',
          tabLabelTr: 'Kampanya',
          focusRoles: ['executive'],
          component: CampaignScreen,
        },
        {
          id: 'allotment',
          titleTr: 'Acente ve OTA Kontenjan Yönetimi',
          tabLabelTr: 'Kontenjan',
          focusRoles: ['executive'],
          component: AllotmentScreen,
        },
        {
          id: 'segments',
          titleTr: 'Yolcu Segmentasyon Panosu',
          tabLabelTr: 'Segmentler',
          focusRoles: ['executive'],
          component: SegmentsScreen,
        },
        {
          id: 'onboard',
          titleTr: 'Gemi İçi Yan Gelir (RevPAX) Optimizatörü',
          tabLabelTr: 'RevPAX',
          focusRoles: ['executive'],
          component: OnboardRevPax,
        },
      ],
    },
    {
      moduleId: 'route_safety',
      screens: [
        {
          id: 'whatif',
          titleTr: 'Canlı What-If Kaydırıcıları',
          tabLabelTr: 'What-If',
          focusRoles: ['executive', 'operations_captain'],
          component: WhatIfScreen,
        },
        {
          id: 'split',
          titleTr: 'Yan Yana Senaryo Kıyaslama (A/B)',
          tabLabelTr: 'Kıyaslama',
          focusRoles: ['executive'],
          component: SplitScreen,
        },
      ],
    },
    {
      moduleId: 'agents_competitors',
      screens: [
        {
          id: 'goldenslot',
          titleTr: 'Rakip Tarife ve Altın Slot Savaş Matrisi',
          tabLabelTr: 'Altın Slot',
          focusRoles: ['executive', 'operations_captain'],
          component: GoldenSlotScreen,
        },
      ],
    },
  ],
  boardSections: commercialBoardSections,
  briefingItems: commercialBriefingItems,
};
