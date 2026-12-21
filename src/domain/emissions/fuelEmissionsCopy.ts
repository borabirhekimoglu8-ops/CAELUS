import type { CaelusLocale } from '../../i18n';
import type { CiiShipType, MarineFuel } from '../regulations/cii-trajectory-2035';

export interface FuelEmissionsCopy {
  readonly triggerLabel: string;
  readonly triggerAria: string;
  readonly drawerTitle: string;
  readonly drawerSubtitle: string;
  readonly closeAria: string;
  readonly periodHeading: string;
  readonly yearLabel: string;
  readonly distanceLabel: string;
  readonly shipTypeLabel: string;
  readonly shipTypePlaceholder: string;
  readonly capacityLabel: string;
  readonly capacityHintDwt: string;
  readonly capacityHintGt: string;
  readonly fuelHeading: string;
  readonly fuelColumn: string;
  readonly tonnesColumn: string;
  readonly cfColumn: string;
  readonly co2Column: string;
  readonly addFuelLabel: string;
  readonly removeFuelAria: string;
  readonly emptyHint: string;
  readonly resultHeading: string;
  readonly totalFuel: string;
  readonly totalCo2: string;
  readonly ciiHeading: string;
  readonly ciiAttained: string;
  readonly ciiRequired: string;
  readonly ciiGrade: string;
  readonly ciiUnit: string;
  readonly zAdopted: string;
  readonly zExtrapolated: string;
  readonly ciiMissingPrefix: string;
  readonly missingDistance: string;
  readonly missingShipType: string;
  readonly missingCapacity: string;
  readonly sourcesHeading: string;
  readonly noCorrectionNote: string;
  readonly fuelNames: Record<MarineFuel, string>;
  readonly shipTypeNames: Record<CiiShipType, string>;
}

export const FUEL_EMISSIONS_COPY: Record<CaelusLocale, FuelEmissionsCopy> = {
  tr: {
    triggerLabel: 'Yakıt ve emisyon',
    triggerAria: 'Bir dönem için yakıt tüketimini girip CO2 ve CII notunu hesapla',
    drawerTitle: 'Yakıt ve emisyon',
    drawerSubtitle: 'Girdiğiniz yakıt ve mesafeden CO2 ve CII. Tahmini tüketim eklenmez.',
    closeAria: 'Kapat',
    periodHeading: 'Dönem',
    yearLabel: 'Yıl',
    distanceLabel: 'Seyir mesafesi (deniz mili)',
    shipTypeLabel: 'Gemi tipi',
    shipTypePlaceholder: 'Seçin',
    capacityLabel: 'Kapasite',
    capacityHintDwt: 'DWT',
    capacityHintGt: 'GT',
    fuelHeading: 'Yakılan yakıt',
    fuelColumn: 'Yakıt',
    tonnesColumn: 'Ton',
    cfColumn: 'C_F (t CO2 / t yakıt)',
    co2Column: 'CO2 (t)',
    addFuelLabel: 'Yakıt ekle',
    removeFuelAria: 'Bu yakıt satırını sil',
    emptyHint: 'Sonuç için en az bir yakıt miktarı girin.',
    resultHeading: 'Sonuç',
    totalFuel: 'Toplam yakıt (t)',
    totalCo2: 'Toplam CO2 (t)',
    ciiHeading: 'CII',
    ciiAttained: 'Elde edilen',
    ciiRequired: 'Gerekli',
    ciiGrade: 'Not',
    ciiUnit: 'g CO2 / (kapasite × deniz mili)',
    zAdopted: 'Z faktörü IMO tarafından kabul edildi',
    zExtrapolated: 'Bu yılın Z faktörü IMO tarafından henüz kabul edilmedi; 2027–2030 eğimiyle uzatıldı',
    ciiMissingPrefix: 'CII için eksik:',
    missingDistance: 'mesafe',
    missingShipType: 'gemi tipi',
    missingCapacity: 'kapasite',
    sourcesHeading: 'Kaynaklar',
    noCorrectionNote: 'Sefer düzeltme faktörleri uygulanmadı.',
    fuelNames: {
      HFO: 'Ağır yakıt (HFO)',
      LFO: 'Hafif yakıt (LFO)',
      MDO_MGO: 'Dizel / gaz yağı (MDO/MGO)',
      LNG: 'LNG',
      LPG_PROPANE: 'LPG (propan)',
      LPG_BUTANE: 'LPG (bütan)',
      METHANOL: 'Metanol',
      ETHANOL: 'Etanol',
    },
    shipTypeNames: {
      bulk_carrier: 'Dökme yük',
      tanker: 'Tanker',
      container: 'Konteyner',
      general_cargo: 'Genel kargo',
      ro_ro_passenger: 'Ro-ro yolcu',
      cruise_passenger: 'Kruvaziyer yolcu',
    },
  },
  en: {
    triggerLabel: 'Fuel and emissions',
    triggerAria: 'Enter fuel burned for a period and work out CO2 and the CII grade',
    drawerTitle: 'Fuel and emissions',
    drawerSubtitle: 'CO2 and CII from the fuel and distance you enter. No estimated consumption is added.',
    closeAria: 'Close',
    periodHeading: 'Period',
    yearLabel: 'Year',
    distanceLabel: 'Distance sailed (nautical miles)',
    shipTypeLabel: 'Ship type',
    shipTypePlaceholder: 'Choose',
    capacityLabel: 'Capacity',
    capacityHintDwt: 'DWT',
    capacityHintGt: 'GT',
    fuelHeading: 'Fuel burned',
    fuelColumn: 'Fuel',
    tonnesColumn: 'Tonnes',
    cfColumn: 'C_F (t CO2 / t fuel)',
    co2Column: 'CO2 (t)',
    addFuelLabel: 'Add fuel',
    removeFuelAria: 'Remove this fuel row',
    emptyHint: 'Enter at least one fuel amount to see a result.',
    resultHeading: 'Result',
    totalFuel: 'Total fuel (t)',
    totalCo2: 'Total CO2 (t)',
    ciiHeading: 'CII',
    ciiAttained: 'Attained',
    ciiRequired: 'Required',
    ciiGrade: 'Grade',
    ciiUnit: 'g CO2 / (capacity × nautical mile)',
    zAdopted: 'Z factor adopted by IMO',
    zExtrapolated: "This year's Z factor is not yet adopted by IMO; extended with the 2027–2030 slope",
    ciiMissingPrefix: 'Missing for CII:',
    missingDistance: 'distance',
    missingShipType: 'ship type',
    missingCapacity: 'capacity',
    sourcesHeading: 'Sources',
    noCorrectionNote: 'Voyage correction factors are not applied.',
    fuelNames: {
      HFO: 'Heavy fuel oil (HFO)',
      LFO: 'Light fuel oil (LFO)',
      MDO_MGO: 'Diesel / gas oil (MDO/MGO)',
      LNG: 'LNG',
      LPG_PROPANE: 'LPG (propane)',
      LPG_BUTANE: 'LPG (butane)',
      METHANOL: 'Methanol',
      ETHANOL: 'Ethanol',
    },
    shipTypeNames: {
      bulk_carrier: 'Bulk carrier',
      tanker: 'Tanker',
      container: 'Container ship',
      general_cargo: 'General cargo',
      ro_ro_passenger: 'Ro-ro passenger',
      cruise_passenger: 'Cruise passenger',
    },
  },
  el: {
    triggerLabel: 'Καύσιμα και εκπομπές',
    triggerAria: 'Καταχωρίστε τα καύσιμα μιας περιόδου και υπολογίστε CO2 και βαθμό CII',
    drawerTitle: 'Καύσιμα και εκπομπές',
    drawerSubtitle: 'CO2 και CII από τα καύσιμα και την απόσταση που εισάγετε. Δεν προστίθεται εκτιμώμενη κατανάλωση.',
    closeAria: 'Κλείσιμο',
    periodHeading: 'Περίοδος',
    yearLabel: 'Έτος',
    distanceLabel: 'Απόσταση πλεύσης (ναυτικά μίλια)',
    shipTypeLabel: 'Τύπος πλοίου',
    shipTypePlaceholder: 'Επιλέξτε',
    capacityLabel: 'Χωρητικότητα',
    capacityHintDwt: 'DWT',
    capacityHintGt: 'GT',
    fuelHeading: 'Καύσιμα που καταναλώθηκαν',
    fuelColumn: 'Καύσιμο',
    tonnesColumn: 'Τόνοι',
    cfColumn: 'C_F (t CO2 / t καυσίμου)',
    co2Column: 'CO2 (t)',
    addFuelLabel: 'Προσθήκη καυσίμου',
    removeFuelAria: 'Αφαίρεση αυτής της γραμμής καυσίμου',
    emptyHint: 'Εισαγάγετε τουλάχιστον μία ποσότητα καυσίμου για αποτέλεσμα.',
    resultHeading: 'Αποτέλεσμα',
    totalFuel: 'Σύνολο καυσίμου (t)',
    totalCo2: 'Σύνολο CO2 (t)',
    ciiHeading: 'CII',
    ciiAttained: 'Επιτευχθέν',
    ciiRequired: 'Απαιτούμενο',
    ciiGrade: 'Βαθμός',
    ciiUnit: 'g CO2 / (χωρητικότητα × ναυτικό μίλι)',
    zAdopted: 'Ο συντελεστής Z έχει εγκριθεί από τον IMO',
    zExtrapolated: 'Ο συντελεστής Z αυτού του έτους δεν έχει εγκριθεί ακόμη από τον IMO· επεκτάθηκε με την κλίση 2027–2030',
    ciiMissingPrefix: 'Λείπουν για το CII:',
    missingDistance: 'απόσταση',
    missingShipType: 'τύπος πλοίου',
    missingCapacity: 'χωρητικότητα',
    sourcesHeading: 'Πηγές',
    noCorrectionNote: 'Δεν εφαρμόζονται συντελεστές διόρθωσης ταξιδιού.',
    fuelNames: {
      HFO: 'Βαρύ μαζούτ (HFO)',
      LFO: 'Ελαφρύ μαζούτ (LFO)',
      MDO_MGO: 'Ντίζελ / πετρέλαιο (MDO/MGO)',
      LNG: 'LNG',
      LPG_PROPANE: 'LPG (προπάνιο)',
      LPG_BUTANE: 'LPG (βουτάνιο)',
      METHANOL: 'Μεθανόλη',
      ETHANOL: 'Αιθανόλη',
    },
    shipTypeNames: {
      bulk_carrier: 'Φορτηγό χύδην',
      tanker: 'Δεξαμενόπλοιο',
      container: 'Πλοίο εμπορευματοκιβωτίων',
      general_cargo: 'Γενικού φορτίου',
      ro_ro_passenger: 'Επιβατηγό ro-ro',
      cruise_passenger: 'Κρουαζιερόπλοιο',
    },
  },
  fr: {
    triggerLabel: 'Carburant et émissions',
    triggerAria: "Saisir le carburant consommé sur une période et calculer le CO2 et la note CII",
    drawerTitle: 'Carburant et émissions',
    drawerSubtitle: "CO2 et CII à partir du carburant et de la distance saisis. Aucune consommation estimée n'est ajoutée.",
    closeAria: 'Fermer',
    periodHeading: 'Période',
    yearLabel: 'Année',
    distanceLabel: 'Distance parcourue (milles nautiques)',
    shipTypeLabel: 'Type de navire',
    shipTypePlaceholder: 'Choisir',
    capacityLabel: 'Capacité',
    capacityHintDwt: 'DWT',
    capacityHintGt: 'GT',
    fuelHeading: 'Carburant consommé',
    fuelColumn: 'Carburant',
    tonnesColumn: 'Tonnes',
    cfColumn: 'C_F (t CO2 / t carburant)',
    co2Column: 'CO2 (t)',
    addFuelLabel: 'Ajouter un carburant',
    removeFuelAria: 'Supprimer cette ligne de carburant',
    emptyHint: 'Saisissez au moins une quantité de carburant pour voir un résultat.',
    resultHeading: 'Résultat',
    totalFuel: 'Carburant total (t)',
    totalCo2: 'CO2 total (t)',
    ciiHeading: 'CII',
    ciiAttained: 'Atteint',
    ciiRequired: 'Requis',
    ciiGrade: 'Note',
    ciiUnit: 'g CO2 / (capacité × mille nautique)',
    zAdopted: "Facteur Z adopté par l'OMI",
    zExtrapolated: "Le facteur Z de cette année n'est pas encore adopté par l'OMI ; prolongé avec la pente 2027–2030",
    ciiMissingPrefix: 'Manquant pour le CII :',
    missingDistance: 'distance',
    missingShipType: 'type de navire',
    missingCapacity: 'capacité',
    sourcesHeading: 'Sources',
    noCorrectionNote: 'Les facteurs de correction de voyage ne sont pas appliqués.',
    fuelNames: {
      HFO: 'Fioul lourd (HFO)',
      LFO: 'Fioul léger (LFO)',
      MDO_MGO: 'Diesel / gazole (MDO/MGO)',
      LNG: 'GNL',
      LPG_PROPANE: 'GPL (propane)',
      LPG_BUTANE: 'GPL (butane)',
      METHANOL: 'Méthanol',
      ETHANOL: 'Éthanol',
    },
    shipTypeNames: {
      bulk_carrier: 'Vraquier',
      tanker: 'Pétrolier',
      container: 'Porte-conteneurs',
      general_cargo: 'Cargo général',
      ro_ro_passenger: 'Roulier à passagers',
      cruise_passenger: 'Navire de croisière',
    },
  },
};
