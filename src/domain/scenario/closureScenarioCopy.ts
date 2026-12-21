import type { CaelusLocale } from '../../i18n';
import type { MarineFuel } from '../regulations/cii-trajectory-2035';
import type { ScenarioInputKey, ScenarioOptionId } from './closureScenario';

export interface ClosureScenarioCopy {
  readonly sectionTitle: string;
  readonly sectionSubtitle: string;
  readonly presetSuez: string;
  readonly passageLabel: string;
  readonly noPassageOnRoute: string;
  readonly assumptionsHeading: string;
  readonly inputNames: Record<ScenarioInputKey, string>;
  readonly fuelNone: string;
  readonly fuelNames: Record<MarineFuel, string>;
  readonly computing: string;
  readonly routeFailed: string;
  readonly noReroute: string;
  readonly optionTitles: Record<ScenarioOptionId, string>;
  readonly distance: string;
  readonly seaDays: string;
  readonly waitDays: string;
  readonly totalDays: string;
  readonly delay: string;
  readonly fuelTons: string;
  readonly fuelCost: string;
  readonly runningCost: string;
  readonly toll: string;
  readonly totalCost: string;
  readonly co2: string;
  readonly waitsFor: string;
  readonly betterCost: (option: string, usd: string) => string;
  readonly betterTime: (option: string, days: string) => string;
  readonly days: string;
  readonly nm: string;
  readonly tons: string;
  readonly sourcesNote: string;
  readonly co2Source: string;
}

const FUEL_NAMES_LATIN: Record<MarineFuel, string> = {
  HFO: 'HFO',
  LFO: 'LFO',
  MDO_MGO: 'MDO / MGO',
  LNG: 'LNG',
  LPG_PROPANE: 'LPG (propane)',
  LPG_BUTANE: 'LPG (butane)',
  METHANOL: 'Methanol',
  ETHANOL: 'Ethanol',
};

export const CLOSURE_SCENARIO_COPY: Record<CaelusLocale, ClosureScenarioCopy> = {
  tr: {
    sectionTitle: 'Kapanma senaryosu',
    sectionSubtitle: 'Bir kanal ya da boğaz kapanırsa bu sefer için beklemek mi, dolaşmak mı daha iyi?',
    presetSuez: 'Süveyş 2 hafta kapanırsa',
    passageLabel: 'Kapanan geçiş',
    noPassageOnRoute: 'Bu rota kapatılabilecek bir kanal ya da boğazdan geçmiyor.',
    assumptionsHeading: 'Varsayımlar (hepsini siz girersiniz)',
    inputNames: {
      closureDays: 'Kapanma süresi (gün)',
      speedKnots: 'Hız (kn)',
      dailyRunningCostUsd: 'Günlük işletme gideri (USD)',
      fuelTonsPerSeaDay: 'Denizde günlük yakıt (ton)',
      fuelPriceUsdPerTon: 'Yakıt fiyatı (USD/ton)',
      passageTollUsd: 'Geçiş ücreti (USD)',
      fuel: 'Yakıt türü',
    },
    fuelNone: 'Seçilmedi',
    fuelNames: { ...FUEL_NAMES_LATIN, LPG_PROPANE: 'LPG (propan)', LPG_BUTANE: 'LPG (bütan)', METHANOL: 'Metanol', ETHANOL: 'Etanol' },
    computing: 'Rotalar hesaplanıyor…',
    routeFailed: 'Rota hesaplanamadı.',
    noReroute: 'Deniz rota motoru bu geçişten kaçınan bir rota bulamadı.',
    optionTitles: { normal: 'Normal sefer', wait: 'Açılmasını bekle', reroute: 'Dolaşarak git' },
    distance: 'Mesafe',
    seaDays: 'Denizde',
    waitDays: 'Bekleme',
    totalDays: 'Toplam süre',
    delay: 'Normale göre gecikme',
    fuelTons: 'Yakıt',
    fuelCost: 'Yakıt gideri',
    runningCost: 'İşletme gideri',
    toll: 'Geçiş ücreti',
    totalCost: 'Toplam gider',
    co2: 'CO₂',
    waitsFor: 'Eksik girdi',
    betterCost: (option, usd) => `${option} ${usd} USD daha ucuz.`,
    betterTime: (option, days) => `${option} ${days} gün daha kısa. Gideri görmek için eksik girdileri doldurun.`,
    days: 'gün',
    nm: 'nm',
    tons: 't',
    sourcesNote: 'Mesafeler deniz rota motorundan gelir. Diğer bütün sayılar sizin girdiğiniz varsayımlardır.',
    co2Source: 'CO₂ katsayısı: IMO MEPC.364(79).',
  },
  en: {
    sectionTitle: 'Closure scenario',
    sectionSubtitle: 'If a canal or strait closes, is it better for this voyage to wait or to sail round?',
    presetSuez: 'Suez closed for 2 weeks',
    passageLabel: 'Closed passage',
    noPassageOnRoute: 'This route does not use a canal or strait that can be closed here.',
    assumptionsHeading: 'Assumptions (you enter all of them)',
    inputNames: {
      closureDays: 'Closure length (days)',
      speedKnots: 'Speed (kn)',
      dailyRunningCostUsd: 'Daily running cost (USD)',
      fuelTonsPerSeaDay: 'Fuel per sea day (t)',
      fuelPriceUsdPerTon: 'Fuel price (USD/t)',
      passageTollUsd: 'Passage toll (USD)',
      fuel: 'Fuel type',
    },
    fuelNone: 'Not chosen',
    fuelNames: FUEL_NAMES_LATIN,
    computing: 'Computing routes…',
    routeFailed: 'The route could not be computed.',
    noReroute: 'The sea router found no route that avoids this passage.',
    optionTitles: { normal: 'Normal voyage', wait: 'Wait for it to open', reroute: 'Sail round' },
    distance: 'Distance',
    seaDays: 'At sea',
    waitDays: 'Waiting',
    totalDays: 'Total time',
    delay: 'Delay against normal',
    fuelTons: 'Fuel',
    fuelCost: 'Fuel cost',
    runningCost: 'Running cost',
    toll: 'Passage toll',
    totalCost: 'Total cost',
    co2: 'CO₂',
    waitsFor: 'Missing input',
    betterCost: (option, usd) => `${option} costs ${usd} USD less.`,
    betterTime: (option, days) => `${option} is ${days} days shorter. Fill in the missing inputs to see the cost.`,
    days: 'days',
    nm: 'nm',
    tons: 't',
    sourcesNote: 'Distances come from the sea router. Every other number is an assumption you entered.',
    co2Source: 'CO₂ factor: IMO MEPC.364(79).',
  },
  el: {
    sectionTitle: 'Σενάριο κλεισίματος',
    sectionSubtitle: 'Αν κλείσει μια διώρυγα ή ένα στενό, είναι καλύτερο για αυτό το ταξίδι να περιμένει ή να κάνει τον γύρο;',
    presetSuez: 'Σουέζ κλειστό για 2 εβδομάδες',
    passageLabel: 'Κλειστό πέρασμα',
    noPassageOnRoute: 'Αυτή η διαδρομή δεν περνά από διώρυγα ή στενό που μπορεί να κλείσει εδώ.',
    assumptionsHeading: 'Παραδοχές (τις εισάγετε όλες εσείς)',
    inputNames: {
      closureDays: 'Διάρκεια κλεισίματος (ημέρες)',
      speedKnots: 'Ταχύτητα (kn)',
      dailyRunningCostUsd: 'Ημερήσιο κόστος λειτουργίας (USD)',
      fuelTonsPerSeaDay: 'Καύσιμο ανά ημέρα στη θάλασσα (t)',
      fuelPriceUsdPerTon: 'Τιμή καυσίμου (USD/t)',
      passageTollUsd: 'Τέλος διέλευσης (USD)',
      fuel: 'Τύπος καυσίμου',
    },
    fuelNone: 'Δεν επιλέχθηκε',
    fuelNames: { ...FUEL_NAMES_LATIN, LPG_PROPANE: 'LPG (προπάνιο)', LPG_BUTANE: 'LPG (βουτάνιο)', METHANOL: 'Μεθανόλη', ETHANOL: 'Αιθανόλη' },
    computing: 'Υπολογισμός διαδρομών…',
    routeFailed: 'Δεν ήταν δυνατός ο υπολογισμός της διαδρομής.',
    noReroute: 'Ο θαλάσσιος δρομολογητής δεν βρήκε διαδρομή που να αποφεύγει αυτό το πέρασμα.',
    optionTitles: { normal: 'Κανονικό ταξίδι', wait: 'Αναμονή μέχρι να ανοίξει', reroute: 'Παράκαμψη' },
    distance: 'Απόσταση',
    seaDays: 'Στη θάλασσα',
    waitDays: 'Αναμονή',
    totalDays: 'Συνολικός χρόνος',
    delay: 'Καθυστέρηση έναντι κανονικού',
    fuelTons: 'Καύσιμο',
    fuelCost: 'Κόστος καυσίμου',
    runningCost: 'Κόστος λειτουργίας',
    toll: 'Τέλος διέλευσης',
    totalCost: 'Συνολικό κόστος',
    co2: 'CO₂',
    waitsFor: 'Λείπει',
    betterCost: (option, usd) => `${option}: ${usd} USD λιγότερα.`,
    betterTime: (option, days) => `${option}: ${days} ημέρες λιγότερες. Συμπληρώστε τα στοιχεία που λείπουν για να δείτε το κόστος.`,
    days: 'ημέρες',
    nm: 'nm',
    tons: 't',
    sourcesNote: 'Οι αποστάσεις προέρχονται από τον θαλάσσιο δρομολογητή. Όλοι οι άλλοι αριθμοί είναι παραδοχές που εισάγατε.',
    co2Source: 'Συντελεστής CO₂: IMO MEPC.364(79).',
  },
  fr: {
    sectionTitle: 'Scénario de fermeture',
    sectionSubtitle: 'Si un canal ou un détroit ferme, vaut-il mieux attendre ou faire le détour pour ce voyage ?',
    presetSuez: 'Suez fermé 2 semaines',
    passageLabel: 'Passage fermé',
    noPassageOnRoute: 'Cette route ne passe par aucun canal ni détroit qui puisse être fermé ici.',
    assumptionsHeading: 'Hypothèses (vous les saisissez toutes)',
    inputNames: {
      closureDays: 'Durée de fermeture (jours)',
      speedKnots: 'Vitesse (nœuds)',
      dailyRunningCostUsd: "Coût d'exploitation par jour (USD)",
      fuelTonsPerSeaDay: 'Carburant par jour en mer (t)',
      fuelPriceUsdPerTon: 'Prix du carburant (USD/t)',
      passageTollUsd: 'Droit de passage (USD)',
      fuel: 'Type de carburant',
    },
    fuelNone: 'Non choisi',
    fuelNames: { ...FUEL_NAMES_LATIN, LPG_PROPANE: 'GPL (propane)', LPG_BUTANE: 'GPL (butane)', METHANOL: 'Méthanol', ETHANOL: 'Éthanol' },
    computing: 'Calcul des routes…',
    routeFailed: "La route n'a pas pu être calculée.",
    noReroute: "Le routeur maritime n'a trouvé aucune route qui évite ce passage.",
    optionTitles: { normal: 'Voyage normal', wait: "Attendre la réouverture", reroute: 'Faire le détour' },
    distance: 'Distance',
    seaDays: 'En mer',
    waitDays: 'Attente',
    totalDays: 'Durée totale',
    delay: 'Retard par rapport au normal',
    fuelTons: 'Carburant',
    fuelCost: 'Coût du carburant',
    runningCost: "Coût d'exploitation",
    toll: 'Droit de passage',
    totalCost: 'Coût total',
    co2: 'CO₂',
    waitsFor: 'Saisie manquante',
    betterCost: (option, usd) => `${option} coûte ${usd} USD de moins.`,
    betterTime: (option, days) => `${option} dure ${days} jours de moins. Complétez les saisies manquantes pour voir le coût.`,
    days: 'jours',
    nm: 'nm',
    tons: 't',
    sourcesNote: 'Les distances viennent du routeur maritime. Tous les autres chiffres sont des hypothèses que vous avez saisies.',
    co2Source: 'Facteur CO₂ : OMI MEPC.364(79).',
  },
};
