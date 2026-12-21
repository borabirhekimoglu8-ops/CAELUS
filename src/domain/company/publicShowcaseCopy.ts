import type { CaelusLocale } from '../../i18n';

export interface PublicShowcaseCopy {
  // Settings card in the company workspace
  readonly settingsTitle: string;
  readonly settingsIntro: string;
  readonly enabledLabel: string;
  readonly slugLabel: string;
  readonly slugHint: string;
  readonly fieldsHeading: string;
  readonly fieldsHint: string;
  readonly save: string;
  readonly saving: string;
  readonly saved: string;
  readonly slugTaken: string;
  readonly saveFailed: string;
  readonly loadFailed: string;
  readonly readOnly: string;
  readonly linkLabel: string;
  readonly offNote: string;
  // Public page
  readonly pageTitleSuffix: string;
  readonly verifiedNote: string;
  readonly lastUpdated: string;
  readonly ships: string;
  readonly totalGt: string;
  readonly averageAge: string;
  readonly years: string;
  readonly knownFor: (k: number, n: number) => string;
  readonly unknown: string;
  readonly flags: string;
  readonly shipTypes: string;
  readonly noShips: string;
  readonly notFound: string;
  readonly loading: string;
  readonly openApp: string;
  readonly fieldNames: Record<string, string>;
}

export const PUBLIC_SHOWCASE_COPY: Record<CaelusLocale, PublicShowcaseCopy> = {
  tr: {
    settingsTitle: 'Herkese açık filo vitrini',
    settingsIntro: 'Açtığınızda bağlantıyı bilen herkes bu sayfayı görür. Yalnızca seçtiğiniz alanlar ve yalnızca resmi IMO kaydından gelen değerler gösterilir. Elle girilen değerler, notlar, fotoğraflar, üyeler ve iletişim bilgileri hiç gösterilmez.',
    enabledLabel: 'Vitrin açık',
    slugLabel: 'Sayfa adresi',
    slugHint: '3–40 karakter: küçük harf, rakam ve tire.',
    fieldsHeading: 'Herkese açık alanlar',
    fieldsHint: 'Gemi adı her zaman gösterilir. Bir gemi yalnızca adı resmi kayıtla doğrulanmışsa listelenir.',
    save: 'Kaydet',
    saving: 'Kaydediliyor…',
    saved: 'Kaydedildi.',
    slugTaken: 'Bu adres başka bir şirkette kullanılıyor.',
    saveFailed: 'Kaydedilemedi.',
    loadFailed: 'Vitrin ayarları okunamadı.',
    readOnly: 'Bu ayarları yalnızca yönetici ya da sahip değiştirebilir.',
    linkLabel: 'Bağlantı',
    offNote: 'Vitrin kapalı: bağlantı kimseye bir şey göstermez.',
    pageTitleSuffix: 'filo vitrini',
    verifiedNote: 'Bu sayfadaki her değer, şirketin CAELUS içinde resmi IMO kaydından (Wikidata, ABD Sahil Güvenlik PSIX, Digitraffic) doldurduğu bir değerdir ve şirket onu herkese açık olarak işaretlemiştir. Elle girilen değerler burada gösterilmez.',
    lastUpdated: 'Son güncelleme',
    ships: 'Gemi',
    totalGt: 'Toplam gros ton',
    averageAge: 'Ortalama yaş',
    years: 'yıl',
    knownFor: (k, n) => `${n} geminin ${k} tanesinde kayıtlı`,
    unknown: 'bilinmiyor',
    flags: 'Bayraklar',
    shipTypes: 'Gemi tipleri',
    noShips: 'Bu vitrinde resmi kayıtla doğrulanmış gemi yok.',
    notFound: 'Bu vitrin bulunamadı ya da kapalı.',
    loading: 'Yükleniyor…',
    openApp: 'CAELUS uygulamasını aç',
    fieldNames: {
      imo: 'IMO no',
      name: 'Gemi adı',
      mmsi: 'MMSI',
      call_sign: 'Çağrı işareti',
      flag_iso2: 'Bayrak',
      ship_type: 'Gemi tipi',
      builder: 'Tersane',
      build_year: 'İnşa yılı',
      loa_m: 'Tam boy (m)',
      beam_m: 'Genişlik (m)',
      draft_m: 'Su çekimi (m)',
      gross_tonnage: 'Gros ton',
    },
  },
  en: {
    settingsTitle: 'Public fleet showcase',
    settingsIntro: 'When it is on, anyone with the link can see this page. Only the fields you pick, and only values from the official IMO record, are shown. Hand-entered values, notes, photos, members and contact details never appear.',
    enabledLabel: 'Showcase on',
    slugLabel: 'Page address',
    slugHint: '3–40 characters: lower-case letters, digits and hyphens.',
    fieldsHeading: 'Public fields',
    fieldsHint: 'The ship name is always shown. A ship is listed only when its name is verified by the official record.',
    save: 'Save',
    saving: 'Saving…',
    saved: 'Saved.',
    slugTaken: 'Another company already uses this address.',
    saveFailed: 'Could not save.',
    loadFailed: 'Could not read the showcase settings.',
    readOnly: 'Only an admin or the owner can change these settings.',
    linkLabel: 'Link',
    offNote: 'The showcase is off: the link shows nothing to anyone.',
    pageTitleSuffix: 'fleet showcase',
    verifiedNote: 'Every value on this page was filled in CAELUS from the official IMO record (Wikidata, US Coast Guard PSIX, Digitraffic) and marked public by the company. Values typed in by hand are not shown here.',
    lastUpdated: 'Last updated',
    ships: 'Ships',
    totalGt: 'Total gross tonnage',
    averageAge: 'Average age',
    years: 'yrs',
    knownFor: (k, n) => `on record for ${k} of ${n} ships`,
    unknown: 'unknown',
    flags: 'Flags',
    shipTypes: 'Ship types',
    noShips: 'This showcase has no ships verified by the official record.',
    notFound: 'This showcase does not exist or is switched off.',
    loading: 'Loading…',
    openApp: 'Open the CAELUS app',
    fieldNames: {
      imo: 'IMO no',
      name: 'Ship name',
      mmsi: 'MMSI',
      call_sign: 'Call sign',
      flag_iso2: 'Flag',
      ship_type: 'Ship type',
      builder: 'Builder',
      build_year: 'Year built',
      loa_m: 'Length overall (m)',
      beam_m: 'Beam (m)',
      draft_m: 'Draught (m)',
      gross_tonnage: 'Gross tonnage',
    },
  },
  el: {
    settingsTitle: 'Δημόσια βιτρίνα στόλου',
    settingsIntro: 'Όταν είναι ενεργή, όποιος έχει τον σύνδεσμο βλέπει αυτή τη σελίδα. Εμφανίζονται μόνο τα πεδία που επιλέγετε και μόνο τιμές από το επίσημο μητρώο IMO. Τιμές που εισήχθησαν με το χέρι, σημειώσεις, φωτογραφίες, μέλη και στοιχεία επικοινωνίας δεν εμφανίζονται ποτέ.',
    enabledLabel: 'Βιτρίνα ενεργή',
    slugLabel: 'Διεύθυνση σελίδας',
    slugHint: '3–40 χαρακτήρες: πεζά λατινικά γράμματα, ψηφία και παύλες.',
    fieldsHeading: 'Δημόσια πεδία',
    fieldsHint: 'Το όνομα του πλοίου εμφανίζεται πάντα. Ένα πλοίο εμφανίζεται μόνο αν το όνομά του επιβεβαιώνεται από το επίσημο μητρώο.',
    save: 'Αποθήκευση',
    saving: 'Αποθήκευση…',
    saved: 'Αποθηκεύτηκε.',
    slugTaken: 'Αυτή η διεύθυνση χρησιμοποιείται ήδη από άλλη εταιρεία.',
    saveFailed: 'Η αποθήκευση απέτυχε.',
    loadFailed: 'Δεν ήταν δυνατή η ανάγνωση των ρυθμίσεων της βιτρίνας.',
    readOnly: 'Μόνο διαχειριστής ή ο ιδιοκτήτης μπορεί να αλλάξει αυτές τις ρυθμίσεις.',
    linkLabel: 'Σύνδεσμος',
    offNote: 'Η βιτρίνα είναι ανενεργή: ο σύνδεσμος δεν δείχνει τίποτα σε κανέναν.',
    pageTitleSuffix: 'βιτρίνα στόλου',
    verifiedNote: 'Κάθε τιμή σε αυτή τη σελίδα συμπληρώθηκε στο CAELUS από το επίσημο μητρώο IMO (Wikidata, PSIX της Ακτοφυλακής των ΗΠΑ, Digitraffic) και η εταιρεία την όρισε ως δημόσια. Τιμές που εισήχθησαν με το χέρι δεν εμφανίζονται εδώ.',
    lastUpdated: 'Τελευταία ενημέρωση',
    ships: 'Πλοία',
    totalGt: 'Συνολική ολική χωρητικότητα',
    averageAge: 'Μέση ηλικία',
    years: 'έτη',
    knownFor: (k, n) => `καταγεγραμμένο για ${k} από ${n} πλοία`,
    unknown: 'άγνωστο',
    flags: 'Σημαίες',
    shipTypes: 'Τύποι πλοίων',
    noShips: 'Αυτή η βιτρίνα δεν έχει πλοία επιβεβαιωμένα από το επίσημο μητρώο.',
    notFound: 'Αυτή η βιτρίνα δεν υπάρχει ή είναι ανενεργή.',
    loading: 'Φόρτωση…',
    openApp: 'Άνοιγμα της εφαρμογής CAELUS',
    fieldNames: {
      imo: 'Αρ. IMO',
      name: 'Όνομα πλοίου',
      mmsi: 'MMSI',
      call_sign: 'Διακριτικό κλήσης',
      flag_iso2: 'Σημαία',
      ship_type: 'Τύπος πλοίου',
      builder: 'Ναυπηγείο',
      build_year: 'Έτος ναυπήγησης',
      loa_m: 'Ολικό μήκος (m)',
      beam_m: 'Πλάτος (m)',
      draft_m: 'Βύθισμα (m)',
      gross_tonnage: 'Ολική χωρητικότητα',
    },
  },
  fr: {
    settingsTitle: 'Vitrine publique de la flotte',
    settingsIntro: "Une fois activée, toute personne qui a le lien voit cette page. Seuls les champs que vous choisissez, et seules les valeurs du registre officiel OMI, sont affichés. Les valeurs saisies à la main, les notes, les photos, les membres et les coordonnées n'apparaissent jamais.",
    enabledLabel: 'Vitrine activée',
    slugLabel: 'Adresse de la page',
    slugHint: '3 à 40 caractères : minuscules, chiffres et tirets.',
    fieldsHeading: 'Champs publics',
    fieldsHint: "Le nom du navire est toujours affiché. Un navire n'apparaît que si son nom est vérifié par le registre officiel.",
    save: 'Enregistrer',
    saving: 'Enregistrement…',
    saved: 'Enregistré.',
    slugTaken: 'Une autre entreprise utilise déjà cette adresse.',
    saveFailed: "L'enregistrement a échoué.",
    loadFailed: 'Impossible de lire les réglages de la vitrine.',
    readOnly: 'Seul un administrateur ou le propriétaire peut modifier ces réglages.',
    linkLabel: 'Lien',
    offNote: "La vitrine est désactivée : le lien n'affiche rien à personne.",
    pageTitleSuffix: 'vitrine de la flotte',
    verifiedNote: "Chaque valeur de cette page a été remplie dans CAELUS à partir du registre officiel OMI (Wikidata, PSIX de l'US Coast Guard, Digitraffic) et rendue publique par l'entreprise. Les valeurs saisies à la main ne sont pas affichées ici.",
    lastUpdated: 'Dernière mise à jour',
    ships: 'Navires',
    totalGt: 'Jauge brute totale',
    averageAge: 'Âge moyen',
    years: 'ans',
    knownFor: (k, n) => `connu pour ${k} navires sur ${n}`,
    unknown: 'inconnu',
    flags: 'Pavillons',
    shipTypes: 'Types de navires',
    noShips: "Cette vitrine n'a aucun navire vérifié par le registre officiel.",
    notFound: "Cette vitrine n'existe pas ou est désactivée.",
    loading: 'Chargement…',
    openApp: "Ouvrir l'application CAELUS",
    fieldNames: {
      imo: 'N° OMI',
      name: 'Nom du navire',
      mmsi: 'MMSI',
      call_sign: "Indicatif d'appel",
      flag_iso2: 'Pavillon',
      ship_type: 'Type de navire',
      builder: 'Chantier',
      build_year: 'Année de construction',
      loa_m: 'Longueur hors tout (m)',
      beam_m: 'Largeur (m)',
      draft_m: 'Tirant d’eau (m)',
      gross_tonnage: 'Jauge brute',
    },
  },
};
