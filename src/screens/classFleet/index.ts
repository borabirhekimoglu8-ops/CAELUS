import type { ScreenGroup } from '../../platform/types';
import { makeLocalizedScreen } from '../screenLocale';
import { IacsScreen } from './IacsScreen';
import { CertsScreen } from './CertsScreen';
import { DrydockScreen } from './DrydockScreen';
import { FitScreen } from './FitScreen';
import { classFleetBoardSections, classFleetBriefingItems } from './board';

/** Class & Fleet Fit: IACS, certificate calendar, drydock budget, vessel–port compatibility. */
export const CLASS_FLEET_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'class_fleet',
      screens: [
        makeLocalizedScreen({
          id: 'iacs',
          title: {
            tr: 'IACS Klas Kuruluşları',
            en: 'IACS Classification Societies',
            el: 'Νηογνώμονες IACS',
            fr: 'Sociétés de Classification IACS',
          },
          tabLabel: { tr: 'IACS', en: 'IACS', el: 'IACS', fr: 'IACS' },
          focusRoles: ['compliance_class'],
          component: IacsScreen,
        }),
        makeLocalizedScreen({
          id: 'certs',
          title: {
            tr: 'Sertifika Takvimi (90/60/30)',
            en: 'Certificate Calendar (90/60/30)',
            el: 'Ημερολόγιο Πιστοποιητικών (90/60/30)',
            fr: 'Calendrier des Certificats (90/60/30)',
          },
          tabLabel: {
            tr: 'Sertifikalar',
            en: 'Certificates',
            el: 'Πιστοποιητικά',
            fr: 'Certificats',
          },
          focusRoles: ['compliance_class'],
          component: CertsScreen,
        }),
        makeLocalizedScreen({
          id: 'drydock',
          title: {
            tr: 'Havuzlama ve Bakım Bütçesi',
            en: 'Drydock & Maintenance Budget',
            el: 'Προϋπολογισμός Δεξαμενισμού & Συντήρησης',
            fr: 'Budget Carénage & Maintenance',
          },
          tabLabel: {
            tr: 'Havuzlama',
            en: 'Drydock',
            el: 'Δεξαμενισμός',
            fr: 'Carénage',
          },
          focusRoles: ['compliance_class', 'executive'],
          component: DrydockScreen,
        }),
        makeLocalizedScreen({
          id: 'fit',
          title: {
            tr: 'Gemi–Liman Uyum Matrisi',
            en: 'Vessel–Port Compatibility Matrix',
            el: 'Πίνακας Συμβατότητας Πλοίου–Λιμένα',
            fr: 'Matrice Compatibilité Navire–Port',
          },
          tabLabel: {
            tr: 'Liman Uyumu',
            en: 'Port Fit',
            el: 'Συμβατότητα Λιμένα',
            fr: 'Compatibilité Port',
          },
          focusRoles: ['operations_captain'],
          component: FitScreen,
        }),
      ],
    },
  ],
  boardSections: classFleetBoardSections,
  briefingItems: classFleetBriefingItems,
};
