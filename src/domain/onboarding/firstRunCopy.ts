/**
 * CAELUS Task 11 PR 4 — 4-Locale UI Copy (TR / EN / EL / FR) for First-Run IMO Onboarding,
 * Designed Empty States & 3 Live Public AIS Preview Ships.
 * Zero banned words across all four locales.
 */

import type { CaelusLocale } from '../../i18n';
import type { FirstRunFieldKey } from './firstRunModel';

export interface FirstRunCopyBundle {
  readonly kicker: string;
  readonly headline: string;
  readonly subtitle: string;
  readonly imoLabel: string;
  readonly imoPlaceholder: string;
  readonly fetchBtn: string;
  readonly fetchingBtn: string;
  readonly invalidImoError: string;
  readonly lookupFailedError: string;
  readonly registrySlowError: string;
  readonly retryBtn: string;
  readonly nameRequiredError: string;
  readonly requiredFieldsError: string;
  readonly manualTag: string;
  readonly officialTag: string;
  readonly missingHint: string;
  readonly editBtn: string;
  readonly doneEditBtn: string;
  readonly gapsHeading: string;
  readonly autoFilledHeading: string;
  readonly photoAltPrefix: string;
  readonly lastPositionLabel: string;
  readonly lastPositionUnknown: string;
  readonly confirmBtn: string;
  readonly forgingBtn: string;
  readonly resetBtn: string;
  readonly elapsedBadge: (secondsStr: string) => string;
  readonly manualFieldsPrefix: string;
  readonly gtLabel: string;
  readonly yearBuiltLabel: string;
  readonly fieldLabels: Record<FirstRunFieldKey, string>;
  readonly fieldPlaceholders: Record<FirstRunFieldKey, string>;
  readonly publicPreviewKicker: string;
  readonly publicPreviewTitle: string;
  readonly publicPreviewSub: string;
  readonly publicNotYourFleetBadge: string;
  readonly publicPositionLabel: string;
  readonly publicSpeedUnit: string;
  readonly publicInspectBtn: string;
  readonly publicAisMethod: string;
}

export const FIRST_RUN_COPY: Record<CaelusLocale, FirstRunCopyBundle> = {
  tr: {
    kicker: 'İLK KURULUM · 30 SANİYEDE KENDİ GEMİN',
    headline: 'İlk gemini 30 saniyede ekle',
    subtitle:
      'Yalnız 7 haneli IMO numarasını girin. Ad, bayrak, gros ton, inşa yılı, fotoğraf ve son AIS konumu açık resmi kayıtlardan otomatik gelir; yalnız eksikler elle doldurulur.',
    imoLabel: '7 haneli IMO numarası',
    imoPlaceholder: 'Örn. 9016882 veya 9878319',
    fetchBtn: 'Resmi kaydı getir',
    fetchingBtn: 'Kayıtlar taranıyor…',
    invalidImoError: 'Geçersiz 7 haneli IMO numarası (IMO kontrol basamağı uymuyor).',
    lookupFailedError: 'Resmi kayıt sorgulanamadı; eksik bilgileri elle girebilirsiniz.',
    registrySlowError: 'Resmi kayıt zamanında yanıt vermedi; bazı alanlar bu yüzden boş olabilir.',
    retryBtn: 'Tekrar dene',
    nameRequiredError: 'Gemi sayfasını açmak için gemi adı gereklidir.',
    requiredFieldsError: 'Gemiyi eklemek için bu alanları da girin',
    manualTag: 'manuel',
    officialTag: 'resmi kayıt',
    missingHint: 'Açık kayıtta yok — elle girin',
    editBtn: 'Düzenle',
    doneEditBtn: 'Tamam',
    gapsHeading: 'Yalnız eksik alanları tamamlayın (manuel etiketlenir)',
    autoFilledHeading: 'Açık resmi kayıtlardan otomatik dolduruldu',
    photoAltPrefix: 'Doğrulanmış gemi fotoğrafı',
    lastPositionLabel: 'Son bilinen AIS konumu',
    lastPositionUnknown: 'Bilinmiyor (son AIS raporu yok)',
    confirmBtn: 'Gemimi ekle ve gemi sayfasını aç',
    forgingBtn: '3B ikiz hazırlanıyor…',
    resetBtn: 'Farklı IMO gir',
    elapsedBadge: (s) => `Kurulum süresi: ${s} sn`,
    manualFieldsPrefix: 'Manuel girilen alanlar',
    gtLabel: 'Gros ton (GT)',
    yearBuiltLabel: 'İnşa yılı',
    fieldLabels: {
      name: 'Gemi adı',
      flagIso2: 'Bayrak (ISO)',
      grossTonnage: 'Gros ton (GT)',
      buildYear: 'İnşa yılı',
      loaMeters: 'Tam boy (m)',
      beamMeters: 'En (m)',
      draftMeters: 'Su çekimi (m)',
    },
    fieldPlaceholders: {
      name: 'Gemi adını girin',
      flagIso2: 'TR / GR / MT',
      grossTonnage: 'Örn. 12500',
      buildYear: 'Örn. 2018',
      loaMeters: 'Örn. 142',
      beamMeters: 'Örn. 22',
      draftMeters: 'Örn. 6.4',
    },
    publicPreviewKicker: 'CANLI AIS ÖN İZLEME · FİLON HENÜZ BOŞ',
    publicPreviewTitle: 'Şu an denizde seyreden 3 gerçek gemi',
    publicPreviewSub:
      'İlk kendi gemini eklediğinde bu herkese açık canlı gemiler otomatik olarak kalkar.',
    publicNotYourFleetBadge: 'Herkese açık canlı gemi, senin filon değil',
    publicPositionLabel: 'Canlı konum',
    publicSpeedUnit: 'kt',
    publicInspectBtn: 'IMO ile incele',
    publicAisMethod: 'Anahtarsız resmi AIS akışı',
  },
  en: {
    kicker: 'FIRST RUN · 30 SECONDS TO YOUR OWN SHIP',
    headline: 'Add your first ship in 30 seconds',
    subtitle:
      'Enter just the 7-digit IMO number. Name, flag, gross tonnage, year built, verified photo and last AIS position auto-fill from free public registries; only gaps are entered by hand.',
    imoLabel: '7-digit IMO number',
    imoPlaceholder: 'e.g. 9016882 or 9878319',
    fetchBtn: 'Fetch official record',
    fetchingBtn: 'Checking registries…',
    invalidImoError: 'Invalid 7-digit IMO number (IMO check digit mismatch).',
    lookupFailedError: 'Could not reach registries; you can enter missing fields by hand.',
    registrySlowError: 'The registry did not answer in time, so some fields may be empty.',
    retryBtn: 'Try again',
    nameRequiredError: 'Ship name is required to open your ship page.',
    requiredFieldsError: 'Enter these fields to add the ship',
    manualTag: 'manual',
    officialTag: 'official record',
    missingHint: 'Not in public record — enter by hand',
    editBtn: 'Edit',
    doneEditBtn: 'Done',
    gapsHeading: 'Fill only missing fields (tagged manual)',
    autoFilledHeading: 'Auto-filled from keyless official records',
    photoAltPrefix: 'Verified ship photo',
    lastPositionLabel: 'Last known AIS position',
    lastPositionUnknown: 'Unknown (no recent AIS report)',
    confirmBtn: 'Add my ship & open ship page',
    forgingBtn: 'Building 3D twin…',
    resetBtn: 'Change IMO',
    elapsedBadge: (s) => `Onboarded in ${s} s`,
    manualFieldsPrefix: 'Manual fields',
    gtLabel: 'Gross tonnage (GT)',
    yearBuiltLabel: 'Year built',
    fieldLabels: {
      name: 'Ship name',
      flagIso2: 'Flag (ISO)',
      grossTonnage: 'Gross tonnage (GT)',
      buildYear: 'Year built',
      loaMeters: 'Length overall (m)',
      beamMeters: 'Beam (m)',
      draftMeters: 'Draught (m)',
    },
    fieldPlaceholders: {
      name: 'Enter vessel name',
      flagIso2: 'MT / GR / GB',
      grossTonnage: 'e.g. 12500',
      buildYear: 'e.g. 2018',
      loaMeters: 'e.g. 142',
      beamMeters: 'e.g. 22',
      draftMeters: 'e.g. 6.4',
    },
    publicPreviewKicker: 'LIVE AIS PREVIEW · YOUR FLEET IS EMPTY',
    publicPreviewTitle: '3 real ships sailing live on AIS right now',
    publicPreviewSub:
      'These public live vessels disappear automatically the moment you add your first own ship.',
    publicNotYourFleetBadge: 'Public live ship — not your fleet',
    publicPositionLabel: 'Live position',
    publicSpeedUnit: 'kt',
    publicInspectBtn: 'Inspect by IMO',
    publicAisMethod: 'Keyless official AIS feed',
  },
  el: {
    kicker: 'ΠΡΩΤΗ ΕΚΚΙΝΗΣΗ · 30 ΔΕΥΤΕΡΟΛΕΠΤΑ ΓΙΑ ΤΟ ΠΛΟΙΟ ΣΑΣ',
    headline: 'Πρόσθεσε το πρώτο σου πλοίο σε 30 δευτερόλεπτα',
    subtitle:
      'Εισαγάγετε μόνο τον 7-ψήφιο αριθμό IMO. Όνομα, σημαία, GT, έτος ναυπήγησης, φωτογραφία και τελευταία θέση AIS συμπληρώνονται αυτόματα από ανοιχτά μητρώα.',
    imoLabel: '7-ψήφιος αριθμός IMO',
    imoPlaceholder: 'π.χ. 9016882 ή 9878319',
    fetchBtn: 'Ανάκτηση επίσημου αρχείου',
    fetchingBtn: 'Έλεγχος μητρώων…',
    invalidImoError: 'Μη έγκυρος 7-ψήφιος αριθμός IMO.',
    lookupFailedError: 'Αδυναμία σύνδεσης με μητρώα· συμπληρώστε χειροκίνητα τα κενά.',
    registrySlowError: 'Το μητρώο δεν απάντησε εγκαίρως· κάποια πεδία ίσως είναι κενά.',
    retryBtn: 'Δοκιμάστε ξανά',
    nameRequiredError: 'Απαιτείται όνομα πλοίου για το άνοιγμα της σελίδας πλοίου.',
    requiredFieldsError: 'Συμπληρώστε αυτά τα πεδία για να προσθέσετε το πλοίο',
    manualTag: 'χειροκίνητο',
    officialTag: 'επίσημο αρχείο',
    missingHint: 'Δεν υπάρχει στο μητρώο — εισαγωγή χειροκίνητα',
    editBtn: 'Επεξεργασία',
    doneEditBtn: 'Τέλος',
    gapsHeading: 'Συμπληρώστε μόνο τα κενά πεδία (ετικέτα χειροκίνητο)',
    autoFilledHeading: 'Αυτόματη συμπλήρωση από επίσημα μητρώα',
    photoAltPrefix: 'Επαληθευμένη φωτογραφία πλοίου',
    lastPositionLabel: 'Τελευταία γνωστή θέση AIS',
    lastPositionUnknown: 'Άγνωστο (χωρίς πρόσφατο AIS)',
    confirmBtn: 'Προσθήκη πλοίου & άνοιγμα σελίδας πλοίου',
    forgingBtn: 'Δημιουργία 3D διδύμου…',
    resetBtn: 'Αλλαγή IMO',
    elapsedBadge: (s) => `Καταχώριση σε ${s} δευτ.`,
    manualFieldsPrefix: 'Χειροκίνητα πεδία',
    gtLabel: 'Κοχ (GT)',
    yearBuiltLabel: 'Έτος ναυπήγησης',
    fieldLabels: {
      name: 'Όνομα πλοίου',
      flagIso2: 'Σημαία (ISO)',
      grossTonnage: 'Κοχ (GT)',
      buildYear: 'Έτος ναυπήγησης',
      loaMeters: 'Μήκος LOA (m)',
      beamMeters: 'Πλάτος (m)',
      draftMeters: 'Βύθισμα (m)',
    },
    fieldPlaceholders: {
      name: 'Όνομα πλοίου',
      flagIso2: 'GR / MT / CY',
      grossTonnage: 'π.χ. 12500',
      buildYear: 'π.χ. 2018',
      loaMeters: 'π.χ. 142',
      beamMeters: 'π.χ. 22',
      draftMeters: 'π.χ. 6.4',
    },
    publicPreviewKicker: 'ΖΩΝΤΑΝΗ ΠΡΟΕΠΙΣΚΟΠΗΣΗ AIS · ΚΕΝΟΣ ΣΤΟΛΟΣ',
    publicPreviewTitle: '3 πραγματικά πλοία σε ζωντανό AIS αυτή τη στιγμή',
    publicPreviewSub:
      'Αυτά τα δημόσια πλοία εξαφανίζονται μόλις προσθέσετε το πρώτο δικό σας πλοίο.',
    publicNotYourFleetBadge: 'Δημόσιο ζωντανό πλοίο — δεν ανήκει στον στόλο σας',
    publicPositionLabel: 'Ζωντανή θέση',
    publicSpeedUnit: 'kt',
    publicInspectBtn: 'Έλεγχος με IMO',
    publicAisMethod: 'Επίσημη ροή AIS χωρίς κλειδί',
  },
  fr: {
    kicker: 'PREMIER LANCEMENT · 30 SECONDES POUR VOTRE NAVIRE',
    headline: 'Ajoutez votre premier navire en 30 secondes',
    subtitle:
      'Saisissez uniquement le numéro IMO à 7 chiffres. Nom, pavillon, jauge brute, année, photo vérifiée et dernière position AIS se remplissent depuis les registres publics.',
    imoLabel: 'Numéro IMO à 7 chiffres',
    imoPlaceholder: 'ex. 9016882 ou 9878319',
    fetchBtn: 'Récupérer le registre',
    fetchingBtn: 'Interrogation des registres…',
    invalidImoError: 'Numéro IMO à 7 chiffres invalide (clé de contrôle incorrecte).',
    lookupFailedError: 'Registres injoignables ; saisissez les champs manquants à la main.',
    registrySlowError: 'Le registre n’a pas répondu à temps ; certains champs peuvent être vides.',
    retryBtn: 'Réessayer',
    nameRequiredError: 'Le nom du navire est requis pour ouvrir sa page.',
    requiredFieldsError: 'Renseignez ces champs pour ajouter le navire',
    manualTag: 'manuel',
    officialTag: 'registre officiel',
    missingHint: 'Absent du registre — saisie manuelle',
    editBtn: 'Modifier',
    doneEditBtn: 'Valider',
    gapsHeading: 'Complétez uniquement les champs manquants (étiquetés manuel)',
    autoFilledHeading: 'Pré-rempli depuis les registres officiels',
    photoAltPrefix: 'Photo vérifiée du navire',
    lastPositionLabel: 'Dernière position AIS connue',
    lastPositionUnknown: 'Inconnu (aucun rapport AIS récent)',
    confirmBtn: 'Ajouter mon navire & ouvrir sa page',
    forgingBtn: 'Création du jumeau 3D…',
    resetBtn: 'Changer d’IMO',
    elapsedBadge: (s) => `Ajouté en ${s} s`,
    manualFieldsPrefix: 'Champs saisis manuellement',
    gtLabel: 'Jauge brute (GT)',
    yearBuiltLabel: 'Année de construction',
    fieldLabels: {
      name: 'Nom du navire',
      flagIso2: 'Pavillon (ISO)',
      grossTonnage: 'Jauge brute (GT)',
      buildYear: 'Année',
      loaMeters: 'Longueur LOA (m)',
      beamMeters: 'Largeur (m)',
      draftMeters: 'Tirant d’eau (m)',
    },
    fieldPlaceholders: {
      name: 'Saisir le nom du navire',
      flagIso2: 'FR / MT / GR',
      grossTonnage: 'ex. 12500',
      buildYear: 'ex. 2018',
      loaMeters: 'ex. 142',
      beamMeters: 'ex. 22',
      draftMeters: 'ex. 6.4',
    },
    publicPreviewKicker: 'APERÇU AIS EN DIRECT · VOTRE FLOTTE EST VIDE',
    publicPreviewTitle: '3 vrais navires en direct sur AIS en ce moment',
    publicPreviewSub:
      'Ces navires publics disparaissent automatiquement dès que vous ajoutez votre premier navire.',
    publicNotYourFleetBadge: 'Navire public en direct — pas votre flotte',
    publicPositionLabel: 'Position en direct',
    publicSpeedUnit: 'kt',
    publicInspectBtn: 'Inspecter par IMO',
    publicAisMethod: 'Flux AIS officiel sans clé',
  },
};
