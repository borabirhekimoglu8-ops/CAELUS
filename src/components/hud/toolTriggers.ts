/** What the top bar calls the tools it opens. Kept apart from the tools' own words, which load with them. */
import type { CaelusLocale } from '../../i18n';

interface Trigger {
  readonly label: string;
  readonly aria: string;
}

export const TOOL_TRIGGERS: Record<CaelusLocale, Record<'route_alternatives' | 'fuel_emissions' | 'crisis_room', Trigger>> = {
  tr: {
    route_alternatives: { label: 'Rota seçenekleri', aria: 'Seçili iki liman arasında iki ya da üç rota seçeneğini ve kural kontrolünü göster' },
    fuel_emissions: { label: 'Yakıt ve emisyon', aria: 'Bir dönem için yakıt tüketimini girip CO2 ve CII notunu hesapla' },
    crisis_room: { label: 'Kriz odası', aria: 'Kaza, fırtına ya da korsanlık için olay görünümünü aç' },
  },
  en: {
    route_alternatives: { label: 'Route options', aria: 'Show two or three route options between the chosen ports and their rule check' },
    fuel_emissions: { label: 'Fuel and emissions', aria: 'Enter fuel burned for a period and work out CO2 and the CII grade' },
    crisis_room: { label: 'Crisis room', aria: 'Open the incident view for an accident, storm or piracy' },
  },
  el: {
    route_alternatives: { label: 'Επιλογές διαδρομής', aria: 'Εμφάνιση δύο ή τριών επιλογών διαδρομής μεταξύ των λιμανιών και του ελέγχου κανόνων τους' },
    fuel_emissions: { label: 'Καύσιμα και εκπομπές', aria: 'Καταχωρίστε τα καύσιμα μιας περιόδου και υπολογίστε CO2 και βαθμό CII' },
    crisis_room: { label: 'Αίθουσα κρίσης', aria: 'Άνοιγμα προβολής συμβάντος για ατύχημα, καταιγίδα ή πειρατεία' },
  },
  fr: {
    route_alternatives: { label: "Options d'itinéraire", aria: "Afficher deux ou trois itinéraires entre les ports choisis et leur contrôle des règles" },
    fuel_emissions: { label: 'Carburant et émissions', aria: "Saisir le carburant consommé sur une période et calculer le CO2 et la note CII" },
    crisis_room: { label: 'Cellule de crise', aria: "Ouvrir la vue d'incident pour un accident, une tempête ou de la piraterie" },
  },
};
