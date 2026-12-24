import type { ScreenGroup } from '../../platform/types';
import { makeLocalizedScreen } from '../screenLocale';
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
        makeLocalizedScreen({
          id: 'pricing',
          title: {
            tr: 'Dinamik Bilet ve Navlun Fiyatlama (3–5 Kademe)',
            en: 'Dynamic Ticket & Freight Pricing (3–5 Tiers)',
            el: 'Δυναμική Τιμολόγηση Εισιτηρίων & Ναύλων (3–5 Βαθμίδες)',
            fr: 'Tarification Dynamique Billets & Fret (3–5 Paliers)',
          },
          tabLabel: {
            tr: 'Fiyatlama',
            en: 'Pricing',
            el: 'Τιμολόγηση',
            fr: 'Tarification',
          },
          focusRoles: ['executive'],
          needsRoute: true,
          needsShip: true,
          component: PricingScreen,
        }),
        makeLocalizedScreen({
          id: 'campaign',
          title: {
            tr: 'Kampanya ve İndirim Simülatörü',
            en: 'Campaign & Discount Simulator',
            el: 'Προσομοιωτής Καμπάνιας & Εκπτώσεων',
            fr: 'Simulateur de Campagnes & Remises',
          },
          tabLabel: {
            tr: 'Kampanya',
            en: 'Campaign',
            el: 'Καμπάνια',
            fr: 'Campagne',
          },
          focusRoles: ['executive'],
          needsRoute: true,
          needsShip: true,
          component: CampaignScreen,
        }),
        makeLocalizedScreen({
          id: 'allotment',
          title: {
            tr: 'Acente ve OTA Kontenjan Yönetimi',
            en: 'Agency & OTA Allotment Control',
            el: 'Διαχείριση Κατανομής Πρακτόρων & OTA',
            fr: 'Gestion des Contingents Agences & OTA',
          },
          tabLabel: {
            tr: 'Kontenjan',
            en: 'Allotment',
            el: 'Κατανομή',
            fr: 'Contingent',
          },
          focusRoles: ['executive'],
          needsRoute: true,
          needsShip: true,
          component: AllotmentScreen,
        }),
        makeLocalizedScreen({
          id: 'segments',
          title: {
            tr: 'Yolcu Segmentasyon Panosu',
            en: 'Passenger Segmentation Dashboard',
            el: 'Πίνακας Τμηματοποίησης Επιβατών',
            fr: 'Tableau de Segmentation Passagers',
          },
          tabLabel: {
            tr: 'Segmentler',
            en: 'Segments',
            el: 'Τμήματα',
            fr: 'Segments',
          },
          focusRoles: ['executive'],
          needsRoute: true,
          needsShip: true,
          component: SegmentsScreen,
        }),
        makeLocalizedScreen({
          id: 'onboard',
          title: {
            tr: 'Gemi İçi Yan Gelir (RevPAX) Optimizatörü',
            en: 'Onboard Ancillary Revenue (RevPAX) Optimizer',
            el: 'Βελτιστοποιητής Εν Πλω Εσόδων (RevPAX)',
            fr: 'Optimiseur de Revenus à Bord (RevPAX)',
          },
          tabLabel: { tr: 'RevPAX', en: 'RevPAX', el: 'RevPAX', fr: 'RevPAX' },
          focusRoles: ['executive'],
          needsRoute: true,
          needsShip: true,
          component: OnboardRevPax,
        }),
      ],
    },
    {
      moduleId: 'route_safety',
      screens: [
        makeLocalizedScreen({
          id: 'whatif',
          title: {
            tr: 'Canlı What-If Kaydırıcıları',
            en: 'Live What-If Sliders',
            el: 'Ζωντανοί Ρυθμιστές What-If',
            fr: 'Curseurs What-If en Direct',
          },
          tabLabel: { tr: 'What-If', en: 'What-If', el: 'What-If', fr: 'What-If' },
          focusRoles: ['executive', 'operations_captain'],
          needsRoute: true,
          needsShip: true,
          component: WhatIfScreen,
        }),
        makeLocalizedScreen({
          id: 'split',
          title: {
            tr: 'Yan Yana Senaryo Kıyaslama (A/B)',
            en: 'Side-by-Side Scenario Comparison (A/B)',
            el: 'Σύγκριση Σεναρίων (A/B)',
            fr: 'Comparaison de Scénarios (A/B)',
          },
          tabLabel: {
            tr: 'Kıyaslama',
            en: 'Compare A/B',
            el: 'Σύγκριση',
            fr: 'Comparer',
          },
          focusRoles: ['executive'],
          needsRoute: true,
          needsShip: true,
          component: SplitScreen,
        }),
      ],
    },
    {
      moduleId: 'agents_competitors',
      screens: [
        makeLocalizedScreen({
          id: 'goldenslot',
          title: {
            tr: 'Rakip Tarife ve Altın Slot Matrisi',
            en: 'Competitor Schedule & Golden Slot Matrix',
            el: 'Πίνακας Ανταγωνισμού & Χρυσών Θυρίδων',
            fr: 'Matrice Concurrents & Créneaux d’Or',
          },
          tabLabel: {
            tr: 'Altın Slot',
            en: 'Golden Slots',
            el: 'Χρυσές Θυρίδες',
            fr: 'Créneaux d’Or',
          },
          focusRoles: ['executive', 'operations_captain'],
          needsRoute: true,
          component: GoldenSlotScreen,
        }),
      ],
    },
  ],
  boardSections: commercialBoardSections,
  briefingItems: commercialBriefingItems,
};
