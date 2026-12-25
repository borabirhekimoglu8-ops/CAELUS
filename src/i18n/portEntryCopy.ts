/**
 * Port-entry panel copy in all 14 UI languages.
 * The 4 core languages (`tr`, `en`, `el`, `fr`) are synchronous; the 10 extra languages
 * (`es`, `de`, `it`, `pl`, `nb`, `hr`, `ru`, `uk`, `zh`, `ar`) load on demand as lazy chunks.
 */
import { useEffect, useState } from 'react';
import type { ShipCategory } from '../domain/portEntry/requirementsEngine';
import type { RuleSourceState } from '../domain/regulations/ruleSources';
import type { CaelusLocale, UiLocale } from './index';
import { isExtraLocale, type ExtraLocale } from './extraLocales';

export type PortEntryMissingField =
  | 'grossTonnage'
  | 'lengthMeters'
  | 'category'
  | 'buildYear'
  | 'flagIso2'
  | 'coordinates';

export interface PortEntryCopy {
  readonly needImo: string;
  readonly port: string;
  readonly portPh: string;
  readonly loading: string;
  readonly failed: string;
  readonly ship: string;
  readonly unknownVal: string;
  readonly srcWikidata: string;
  readonly srcAis: string;
  readonly srcManual: string;
  readonly gt: string;
  readonly len: string;
  readonly flag: string;
  readonly built: string;
  readonly type: string;
  readonly fillMissing: string;
  readonly authority: string;
  readonly psc: string;
  readonly required: string;
  readonly conditional: string;
  readonly upcoming: string;
  readonly unknown: string;
  readonly missing: string;
  readonly from: string;
  readonly groups_certificate: string;
  readonly groups_insurance: string;
  readonly groups_document: string;
  readonly groups_notification: string;
  readonly groups_crew: string;
  readonly groups_operational: string;
  readonly national: string;
  readonly verify: string;
  readonly login: string;
  readonly agents: string;
  readonly agentsLoading: string;
  readonly agentsNone: string;
  readonly agentsRegistryTr: string;
  readonly eca: string;
  readonly ecaIn: string;
  readonly ecaOut: string;
  readonly ecaUnknown: string;
  readonly pickType: string;
  readonly typeLabels: Record<ShipCategory, string>;
  readonly missingLabels: Record<PortEntryMissingField, string>;
  readonly ruleSource: {
    readonly needsReview: (officialVersion: string, reviewedVersion: string) => string;
    readonly current: (officialVersion: string, checked: string) => string;
    readonly manualOnly: (reviewedVersion: string) => string;
    readonly unknown: (checked: string, reviewedVersion: string) => string;
  };
}

const tr: PortEntryCopy = {
  needImo: 'Önce geçerli bir IMO girin.',
  port: 'Varış limanı',
  portPh: 'Liman adı veya UN/LOCODE (ör. Rotterdam, NLRTM)',
  loading: 'Resmi kayıtlar ve kurallar okunuyor...',
  failed: 'Gereklilikler alınamadı',
  ship: 'Gemi',
  unknownVal: 'bilinmiyor',
  srcWikidata: 'Wikidata',
  srcAis: 'AIS kaydı',
  srcManual: 'elle girildi',
  gt: 'Gros tonaj',
  len: 'Boy',
  flag: 'Bayrak',
  built: 'İnşa yılı',
  type: 'Tip',
  fillMissing: 'Kayıtta olmayan bilgiyi girin; sonuç buna göre yeniden hesaplanır:',
  authority: 'Ulusal otorite',
  psc: 'Liman devleti kontrolü',
  required: 'Gerekli',
  conditional: 'Koşullu',
  upcoming: 'Yakında',
  unknown: 'Bilgi eksik',
  missing: 'Eksik',
  from: 'yürürlük',
  groups_certificate: 'Sertifikalar',
  groups_insurance: 'Sigorta belgeleri',
  groups_document: 'Gemide bulunacak belgeler',
  groups_notification: 'Varış öncesi bildirimler',
  groups_crew: 'Mürettebat yeterlikleri',
  groups_operational: 'Limanda uyulacak kurallar',
  national: 'Bu motor ulusal ve yerel liman kurallarının tamamını kapsamaz. Ek şartlar için ulusal otoriteye bakın.',
  verify: 'Kaynağında doğrulayın',
  login: 'üyelik gerekir',
  agents: 'Limandaki acenteler',
  agentsLoading: 'Acente kayıtları aranıyor...',
  agentsNone: 'Açık kayıtlarda bu liman için acente bulunamadı.',
  agentsRegistryTr: 'Yetkili acente listesi: UAB Gemi Acenteleri Bilgi Sistemi',
  eca: 'Emisyon kontrol alanı',
  ecaIn: 'içinde',
  ecaOut: 'dışında',
  ecaUnknown: 'belirsiz',
  pickType: 'Tip seçin',
  typeLabels: {
    passenger: 'Yolcu gemisi',
    oil_tanker: 'Petrol tankeri',
    chemical_tanker: 'Kimyasal tankeri',
    gas_carrier: 'Gaz taşıyıcı',
    tanker: 'Tanker (yük türü belirtilmemiş)',
    bulk_carrier: 'Dökme yük gemisi',
    container: 'Konteyner gemisi',
    general_cargo: 'Genel yük gemisi',
    ro_ro_cargo: 'Ro-Ro / araç taşıyıcı',
    offshore: 'Offshore gemisi',
    other_cargo: 'Yük gemisi',
    unknown: 'Bilinmiyor',
  },
  missingLabels: {
    grossTonnage: 'gros tonaj',
    lengthMeters: 'boy',
    category: 'gemi tipi',
    buildYear: 'inşa yılı',
    flagIso2: 'bayrak',
    coordinates: 'liman konumu',
  },
  ruleSource: {
    needsReview: (officialVersion, reviewedVersion) =>
      `Gözden geçirilmeli: resmî metin ${officialVersion} tarihinde değişti, kural ${reviewedVersion} tarihli hâline göre.`,
    current: (officialVersion, checked) =>
      `Resmî metin son kez ${officialVersion} tarihinde değişti (denetim ${checked}).`,
    manualOnly: (reviewedVersion) =>
      `Kaynak otomatik denetlenemiyor. Kuralın yazıldığı tarih: ${reviewedVersion}.`,
    unknown: (checked, reviewedVersion) =>
      `Kaynağın güncel olup olmadığı şu an bilinmiyor.${checked ? ` Kaynak en son ${checked} tarihinde okunabildi.` : ''} Kuralın yazıldığı tarih: ${reviewedVersion}.`,
  },
};

const en: PortEntryCopy = {
  needImo: 'Enter a valid IMO first.',
  port: 'Port of call',
  portPh: 'Port name or UN/LOCODE (e.g. Rotterdam, NLRTM)',
  loading: 'Reading official records and rules...',
  failed: 'Could not load requirements',
  ship: 'Ship',
  unknownVal: 'unknown',
  srcWikidata: 'Wikidata',
  srcAis: 'AIS record',
  srcManual: 'entered by you',
  gt: 'Gross tonnage',
  len: 'Length',
  flag: 'Flag',
  built: 'Built',
  type: 'Type',
  fillMissing: 'Enter what the records do not hold; the result is recalculated:',
  authority: 'National authority',
  psc: 'Port State Control',
  required: 'Required',
  conditional: 'Conditional',
  upcoming: 'Upcoming',
  unknown: 'Missing data',
  missing: 'Missing',
  from: 'from',
  groups_certificate: 'Certificates',
  groups_insurance: 'Insurance certificates',
  groups_document: 'Documents on board',
  groups_notification: 'Pre-arrival notifications',
  groups_crew: 'Crew qualifications',
  groups_operational: 'Rules in port',
  national: 'This engine does not cover every national and local port rule. Check the national authority for additional requirements.',
  verify: 'Verify at source',
  login: 'login required',
  agents: 'Agents at this port',
  agentsLoading: 'Searching agent records...',
  agentsNone: 'No agents found for this port in open registries.',
  agentsRegistryTr: 'Licensed agents: Turkish Ministry ship agency registry',
  eca: 'Emission Control Area',
  ecaIn: 'inside',
  ecaOut: 'outside',
  ecaUnknown: 'uncertain',
  pickType: 'Pick type',
  typeLabels: {
    passenger: 'Passenger ship',
    oil_tanker: 'Oil tanker',
    chemical_tanker: 'Chemical tanker',
    gas_carrier: 'Gas carrier',
    tanker: 'Tanker (cargo not stated)',
    bulk_carrier: 'Bulk carrier',
    container: 'Container ship',
    general_cargo: 'General cargo ship',
    ro_ro_cargo: 'Ro-ro / vehicle carrier',
    offshore: 'Offshore ship',
    other_cargo: 'Cargo ship',
    unknown: 'Unknown',
  },
  missingLabels: {
    grossTonnage: 'gross tonnage',
    lengthMeters: 'length',
    category: 'ship type',
    buildYear: 'build year',
    flagIso2: 'flag',
    coordinates: 'port position',
  },
  ruleSource: {
    needsReview: (officialVersion, reviewedVersion) =>
      `Needs review: the official text changed on ${officialVersion}; this rule follows the text as of ${reviewedVersion}.`,
    current: (officialVersion, checked) =>
      `The official text last changed on ${officialVersion} (checked ${checked}).`,
    manualOnly: (reviewedVersion) =>
      `This source cannot be checked automatically. Rule written on ${reviewedVersion}.`,
    unknown: (checked, reviewedVersion) =>
      `Whether the source has changed is not known right now.${checked ? ` It was last read on ${checked}.` : ''} Rule written on ${reviewedVersion}.`,
  },
};

const el: PortEntryCopy = {
  needImo: 'Εισαγάγετε πρώτα έγκυρο αριθμό IMO.',
  port: 'Λιμένας προσέγγισης',
  portPh: 'Όνομα λιμένα ή UN/LOCODE (π.χ. Rotterdam, NLRTM)',
  loading: 'Ανάγνωση επίσημων αρχείων και κανονισμών...',
  failed: 'Δεν ήταν δυνατή η φόρτωση των απαιτήσεων',
  ship: 'Πλοίο',
  unknownVal: 'άγνωστο',
  srcWikidata: 'Wikidata',
  srcAis: 'Αρχείο AIS',
  srcManual: 'καταχωρήθηκε από εσάς',
  gt: 'Ολική χωρητικότητα',
  len: 'Μήκος',
  flag: 'Σημαία',
  built: 'Έτος ναυπήγησης',
  type: 'Τύπος',
  fillMissing: 'Συμπληρώστε όσα δεν υπάρχουν στα αρχεία· το αποτέλεσμα υπολογίζεται εκ νέου:',
  authority: 'Εθνική αρχή',
  psc: 'Έλεγχος Κράτους Λιμένα',
  required: 'Απαιτείται',
  conditional: 'Υπό όρους',
  upcoming: 'Προσεχώς',
  unknown: 'Ελλιπή στοιχεία',
  missing: 'Λείπει',
  from: 'από',
  groups_certificate: 'Πιστοποιητικά',
  groups_insurance: 'Πιστοποιητικά ασφάλισης',
  groups_document: 'Έγγραφα επί του πλοίου',
  groups_notification: 'Γνωστοποιήσεις πριν την άφιξη',
  groups_crew: 'Προσόντα πληρώματος',
  groups_operational: 'Κανόνες στο λιμάνι',
  national: 'Αυτή η μηχανή δεν καλύπτει κάθε εθνικό και τοπικό λιμενικό κανόνα. Ελέγξτε την εθνική αρχή για επιπλέον απαιτήσεις.',
  verify: 'Επαλήθευση στην πηγή',
  login: 'απαιτείται σύνδεση',
  agents: 'Πράκτορες σε αυτόν τον λιμένα',
  agentsLoading: 'Αναζήτηση αρχείων πρακτόρων...',
  agentsNone: 'Δεν βρέθηκαν πράκτορες για αυτόν τον λιμένα σε ανοικτά μητρώα.',
  agentsRegistryTr: 'Αδειοδοτημένοι πράκτορες: Μητρώο ναυτικών πρακτόρων Υπουργείου Μεταφορών Τουρκίας',
  eca: 'Περιοχή Ελέγχου Εκπομπών',
  ecaIn: 'εντός',
  ecaOut: 'εκτός',
  ecaUnknown: 'αβέβαιο',
  pickType: 'Επιλέξτε τύπο',
  typeLabels: {
    passenger: 'Επιβατηγό πλοίο',
    oil_tanker: 'Δεξαμενόπλοιο πετρελαίου',
    chemical_tanker: 'Δεξαμενόπλοιο χημικών',
    gas_carrier: 'Πλοίο μεταφοράς αερίων',
    tanker: 'Δεξαμενόπλοιο (χωρίς δηλωμένο φορτίο)',
    bulk_carrier: 'Πλοίο χύδην φορτίου',
    container: 'Πλοίο εμπορευματοκιβωτίων',
    general_cargo: 'Πλοίο γενικού φορτίου',
    ro_ro_cargo: 'Ro-Ro / οχηματαγωγό',
    offshore: 'Πλοίο ανοικτής θάλασσας',
    other_cargo: 'Φορτηγό πλοίο',
    unknown: 'Άγνωστο',
  },
  missingLabels: {
    grossTonnage: 'ολική χωρητικότητα',
    lengthMeters: 'μήκος',
    category: 'τύπος πλοίου',
    buildYear: 'έτος ναυπήγησης',
    flagIso2: 'σημαία',
    coordinates: 'θέση λιμένα',
  },
  ruleSource: {
    needsReview: (officialVersion, reviewedVersion) =>
      `Χρειάζεται αναθεώρηση: το επίσημο κείμενο άλλαξε στις ${officialVersion}· ο κανόνας ακολουθεί το κείμενο της ${reviewedVersion}.`,
    current: (officialVersion, checked) =>
      `Το επίσημο κείμενο άλλαξε τελευταία φορά στις ${officialVersion} (έλεγχος ${checked}).`,
    manualOnly: (reviewedVersion) =>
      `Αυτή η πηγή δεν μπορεί να ελεγχθεί αυτόματα. Ημερομηνία σύνταξης κανόνα: ${reviewedVersion}.`,
    unknown: (checked, reviewedVersion) =>
      `Δεν είναι γνωστό αυτή τη στιγμή αν η πηγή άλλαξε.${checked ? ` Τελευταία ανάγνωση: ${checked}.` : ''} Ημερομηνία σύνταξης κανόνα: ${reviewedVersion}.`,
  },
};

const fr: PortEntryCopy = {
  needImo: 'Saisissez d’abord un numéro IMO valide.',
  port: 'Port d’escale',
  portPh: 'Nom du port ou UN/LOCODE (ex. Rotterdam, NLRTM)',
  loading: 'Lecture des registres officiels et des règles...',
  failed: 'Impossible de charger les exigences',
  ship: 'Navire',
  unknownVal: 'inconnu',
  srcWikidata: 'Wikidata',
  srcAis: 'Registre AIS',
  srcManual: 'saisi par vous',
  gt: 'Jauge brute',
  len: 'Longueur',
  flag: 'Pavillon',
  built: 'Année de construction',
  type: 'Type',
  fillMissing: 'Renseignez ce que les registres ne contiennent pas ; le résultat est recalculé :',
  authority: 'Autorité nationale',
  psc: 'Contrôle par l’État du port',
  required: 'Requis',
  conditional: 'Conditionnel',
  upcoming: 'À venir',
  unknown: 'Données manquantes',
  missing: 'Manquant',
  from: 'à partir du',
  groups_certificate: 'Certificats',
  groups_insurance: 'Certificats d’assurance',
  groups_document: 'Documents à bord',
  groups_notification: 'Notifications avant arrivée',
  groups_crew: 'Qualifications de l’équipage',
  groups_operational: 'Règles au port',
  national: 'Ce moteur ne couvre pas toutes les règles portuaires nationales et locales. Vérifiez auprès de l’autorité nationale pour les exigences complémentaires.',
  verify: 'Vérifier à la source',
  login: 'connexion requise',
  agents: 'Agents dans ce port',
  agentsLoading: 'Recherche des registres d’agents...',
  agentsNone: 'Aucun agent trouvé pour ce port dans les registres ouverts.',
  agentsRegistryTr: 'Agents agréés : registre des agences maritimes du ministère turc des Transports',
  eca: 'Zone de contrôle des émissions',
  ecaIn: 'à l’intérieur',
  ecaOut: 'à l’extérieur',
  ecaUnknown: 'incertain',
  pickType: 'Choisir un type',
  typeLabels: {
    passenger: 'Navire à passagers',
    oil_tanker: 'Pétrolier',
    chemical_tanker: 'Chimiquier',
    gas_carrier: 'Transporteur de gaz',
    tanker: 'Navire-citerne (cargaison non précisée)',
    bulk_carrier: 'Vraquier',
    container: 'Porte-conteneurs',
    general_cargo: 'Cargo polyvalent',
    ro_ro_cargo: 'Roulier / transporteur de véhicules',
    offshore: 'Navire offshore',
    other_cargo: 'Navire de charge',
    unknown: 'Inconnu',
  },
  missingLabels: {
    grossTonnage: 'jauge brute',
    lengthMeters: 'longueur',
    category: 'type de navire',
    buildYear: 'année de construction',
    flagIso2: 'pavillon',
    coordinates: 'position du port',
  },
  ruleSource: {
    needsReview: (officialVersion, reviewedVersion) =>
      `À vérifier : le texte officiel a changé le ${officialVersion} ; cette règle suit le texte au ${reviewedVersion}.`,
    current: (officialVersion, checked) =>
      `Le texte officiel a changé pour la dernière fois le ${officialVersion} (vérifié le ${checked}).`,
    manualOnly: (reviewedVersion) =>
      `Cette source ne peut pas être vérifiée automatiquement. Règle rédigée le ${reviewedVersion}.`,
    unknown: (checked, reviewedVersion) =>
      `On ignore actuellement si la source a changé.${checked ? ` Dernière lecture le ${checked}.` : ''} Règle rédigée le ${reviewedVersion}.`,
  },
};

export const PORT_ENTRY_COPY: Record<CaelusLocale, PortEntryCopy> = { tr, en, el, fr };

const EXTRA_PORT_ENTRY_LOADERS: Record<ExtraLocale, () => Promise<{ portEntryCopy: PortEntryCopy }>> = {
  es: () => import('./extra/portEntry/es'),
  de: () => import('./extra/portEntry/de'),
  it: () => import('./extra/portEntry/it'),
  pl: () => import('./extra/portEntry/pl'),
  nb: () => import('./extra/portEntry/nb'),
  hr: () => import('./extra/portEntry/hr'),
  ru: () => import('./extra/portEntry/ru'),
  uk: () => import('./extra/portEntry/uk'),
  zh: () => import('./extra/portEntry/zh'),
  ar: () => import('./extra/portEntry/ar'),
};

const EXTRA_PORT_ENTRY_CACHE: Partial<Record<ExtraLocale, PortEntryCopy>> = {};
const PENDING_PORT_ENTRY_LOADS = new Map<ExtraLocale, Promise<PortEntryCopy>>();

/** Loads the PortEntryPanel copy for any of the 14 UI languages; extra languages load on demand. */
export async function loadPortEntryCopy(locale: UiLocale): Promise<PortEntryCopy> {
  if (!isExtraLocale(locale)) return PORT_ENTRY_COPY[locale] ?? PORT_ENTRY_COPY.en;
  const cached = EXTRA_PORT_ENTRY_CACHE[locale];
  if (cached) return cached;
  const pending = PENDING_PORT_ENTRY_LOADS.get(locale);
  if (pending) return pending;
  const task = EXTRA_PORT_ENTRY_LOADERS[locale]()
    .then((mod) => {
      EXTRA_PORT_ENTRY_CACHE[locale] = mod.portEntryCopy;
      return mod.portEntryCopy;
    })
    .catch(() => PORT_ENTRY_COPY.en)
    .finally(() => {
      PENDING_PORT_ENTRY_LOADS.delete(locale);
    });
  PENDING_PORT_ENTRY_LOADS.set(locale, task);
  return task;
}

/** Synchronous lookup: returns the loaded copy for `locale`, falling back to English while loading. */
export function getPortEntryCopy(locale: UiLocale): PortEntryCopy {
  if (!isExtraLocale(locale)) return PORT_ENTRY_COPY[locale] ?? PORT_ENTRY_COPY.en;
  return EXTRA_PORT_ENTRY_CACHE[locale] ?? PORT_ENTRY_COPY.en;
}

/** Formats rule-source review status in the given language copy. */
export function formatRuleSourceText(check: RuleSourceState, copy: PortEntryCopy): string {
  const { state, officialVersion, reviewedVersion, checkedUtc } = check;
  const checked = checkedUtc?.slice(0, 10) ?? '';
  if (state === 'needs_review') return copy.ruleSource.needsReview(officialVersion ?? '', reviewedVersion);
  if (state === 'current') return copy.ruleSource.current(officialVersion ?? '', checked);
  if (state === 'manual_only') return copy.ruleSource.manualOnly(reviewedVersion);
  return copy.ruleSource.unknown(checked, reviewedVersion);
}

/** React hook returning PortEntryPanel copy for `locale` (lazy-loading extra languages on demand). */
export function usePortEntryCopy(locale: UiLocale): PortEntryCopy {
  const [copy, setCopy] = useState<PortEntryCopy>(() => getPortEntryCopy(locale));

  useEffect(() => {
    let active = true;
    const immediate = getPortEntryCopy(locale);
    setCopy(immediate);
    if (isExtraLocale(locale) && !EXTRA_PORT_ENTRY_CACHE[locale]) {
      void loadPortEntryCopy(locale).then((loaded) => {
        if (active) setCopy(loaded);
      });
    }
    return () => {
      active = false;
    };
  }, [locale]);

  return copy;
}
