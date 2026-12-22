import type { CaelusLocale } from '../../i18n';

export interface PortCopy {
  readonly worldTitle: (n: string) => string;
  readonly worldHint: string;
  readonly searchLabel: string;
  readonly searchHint: string;
  readonly searchNone: string;
  readonly ships: string;
  readonly shipsNote: string;
  readonly partial: string;
  readonly speedUnknown: (n: number) => string;
  readonly rings: string;
  readonly wave: string;
  readonly wind: string;
  readonly warnings: string;
  readonly within: string;
  readonly papers: string;
  readonly papersNeedShip: string;
  readonly now: string;
  readonly loading: string;
  readonly seaTitle: string;
  readonly seaNone: string;
  readonly entryTitle: string;
  readonly conditional: string;
  readonly allPapers: (n: number) => string;
  readonly agentsTitle: string;
  readonly agentsNote: (n: number, verified: number) => string;
  readonly verified: string;
  readonly allRecords: (n: number) => string;
  readonly warningsNone: string;
  readonly allWarnings: (n: number) => string;
  readonly warningsPartial: string;
  readonly factsTitle: string;
  readonly channel: string;
  readonly quay: string;
  readonly pilot: string;
  readonly pilotMust: string;
  readonly pilotMay: string;
  readonly tugs: string;
  readonly yes: string;
  readonly traffic: string;
  readonly perDay: (n: string) => string;
  readonly source: string;
  readonly shipKnots: string;
  readonly close: string;
  readonly map: { readonly zoomIn: string; readonly zoomOut: string; readonly scrollHint: string; readonly touchHint: string };
}

export const PORT_COPY: Record<CaelusLocale, PortCopy> = {
  tr: {
    worldTitle: (n) => `Dünyada ${n} liman. Hangisine gidiyorsun?`,
    worldHint: 'Haritadaki bir noktaya dokun ya da limanın adını yaz.',
    searchLabel: 'Liman ara',
    searchHint: 'Liman adı ya da kodu',
    searchNone: 'Bu adla bir liman bulunamadı.',
    ships: 'Gemi',
    shipsNote: 'limanın önünde',
    partial: 'liste eksik olabilir',
    speedUnknown: (n) => `${n} geminin hızı bilinmiyor`,
    rings: 'halkalar 5 ve 10 deniz mili',
    wave: 'Dalga',
    wind: 'Rüzgâr',
    warnings: 'Seyir uyarısı',
    within: 'çevresinde',
    papers: 'Zorunlu belge',
    papersNeedShip: 'gemi seçince',
    now: 'şu an',
    loading: 'Kaynaklar okunuyor…',
    seaTitle: 'Önündeki 36 saat',
    seaNone: 'Deniz tahmini şu an bilinmiyor.',
    entryTitle: 'Limana girmek',
    conditional: 'koşullu',
    allPapers: (n) => `${n} belgenin hepsi`,
    agentsTitle: 'Acenteler ve şirket kayıtları',
    agentsNote: (n, v) => `${n} şirket kaydı, iki ayrı kaynakla doğrulanan ${v}.`,
    verified: 'doğrulandı',
    allRecords: (n) => `${n} kaydın hepsi`,
    warningsNone: 'Kaynaklar cevap verdi; bu çevrede etkin uyarı yok.',
    allWarnings: (n) => `${n} uyarının hepsi`,
    warningsPartial: 'Yayıncılardan biri cevap vermedi; daha fazla uyarı olabilir.',
    factsTitle: 'Limanın kendisi',
    channel: 'Kanal derinliği',
    quay: 'Rıhtım derinliği',
    pilot: 'Kılavuz',
    pilotMust: 'zorunlu',
    pilotMay: 'zorunlu değil',
    tugs: 'Römorkör',
    yes: 'var',
    traffic: 'Uğrak',
    perDay: (n) => `günde ${n}`,
    source: 'Kaynak',
    shipKnots: 'hızı bilinmiyor',
    close: 'Kapat',
    map: { zoomIn: 'Yakınlaş', zoomOut: 'Uzaklaş', scrollHint: 'Haritayı yakınlaştırmak için Ctrl ile kaydır', touchHint: 'Haritayı iki parmakla hareket ettir' },
  },
  en: {
    worldTitle: (n) => `${n} ports in the world. Which one are you bound for?`,
    worldHint: 'Press a point on the map or type the name of the port.',
    searchLabel: 'Find a port',
    searchHint: 'Port name or code',
    searchNone: 'No port with this name.',
    ships: 'Ships',
    shipsNote: 'off the port',
    partial: 'the list may be incomplete',
    speedUnknown: (n) => `${n} with unknown speed`,
    rings: 'rings at 5 and 10 nautical miles',
    wave: 'Wave',
    wind: 'Wind',
    warnings: 'Warnings',
    within: 'around',
    papers: 'Required papers',
    papersNeedShip: 'once a ship is chosen',
    now: 'now',
    loading: 'Reading the sources…',
    seaTitle: 'The next 36 hours',
    seaNone: 'The sea forecast is not known right now.',
    entryTitle: 'Entering the port',
    conditional: 'conditional',
    allPapers: (n) => `All ${n} papers`,
    agentsTitle: 'Agents and company records',
    agentsNote: (n, v) => `${n} company records, ${v} confirmed by two separate sources.`,
    verified: 'confirmed',
    allRecords: (n) => `All ${n} records`,
    warningsNone: 'The sources answered; no warning in force around here.',
    allWarnings: (n) => `All ${n} warnings`,
    warningsPartial: 'One publisher did not answer; there may be more warnings.',
    factsTitle: 'The port itself',
    channel: 'Channel depth',
    quay: 'Quay depth',
    pilot: 'Pilot',
    pilotMust: 'compulsory',
    pilotMay: 'not compulsory',
    tugs: 'Tugs',
    yes: 'available',
    traffic: 'Port calls',
    perDay: (n) => `${n} a day`,
    source: 'Source',
    shipKnots: 'speed unknown',
    close: 'Close',
    map: { zoomIn: 'Zoom in', zoomOut: 'Zoom out', scrollHint: 'Hold Ctrl and scroll to zoom the map', touchHint: 'Move the map with two fingers' },
  },
  el: {
    worldTitle: (n) => `${n} λιμάνια στον κόσμο. Σε ποιο πηγαίνετε;`,
    worldHint: 'Πατήστε ένα σημείο στον χάρτη ή γράψτε το όνομα του λιμανιού.',
    searchLabel: 'Αναζήτηση λιμανιού',
    searchHint: 'Όνομα ή κωδικός λιμανιού',
    searchNone: 'Δεν βρέθηκε λιμάνι με αυτό το όνομα.',
    ships: 'Πλοία',
    shipsNote: 'μπροστά στο λιμάνι',
    partial: 'η λίστα ίσως είναι ελλιπής',
    speedUnknown: (n) => `${n} με άγνωστη ταχύτητα`,
    rings: 'κύκλοι στα 5 και 10 ναυτικά μίλια',
    wave: 'Κύμα',
    wind: 'Άνεμος',
    warnings: 'Προειδοποιήσεις',
    within: 'γύρω',
    papers: 'Απαιτούμενα έγγραφα',
    papersNeedShip: 'μόλις επιλεγεί πλοίο',
    now: 'τώρα',
    loading: 'Ανάγνωση πηγών…',
    seaTitle: 'Οι επόμενες 36 ώρες',
    seaNone: 'Η πρόγνωση της θάλασσας δεν είναι γνωστή αυτή τη στιγμή.',
    entryTitle: 'Είσοδος στο λιμάνι',
    conditional: 'υπό όρους',
    allPapers: (n) => `Και τα ${n} έγγραφα`,
    agentsTitle: 'Πράκτορες και εταιρικές εγγραφές',
    agentsNote: (n, v) => `${n} εταιρικές εγγραφές, ${v} επιβεβαιωμένες από δύο ξεχωριστές πηγές.`,
    verified: 'επιβεβαιωμένο',
    allRecords: (n) => `Και οι ${n} εγγραφές`,
    warningsNone: 'Οι πηγές απάντησαν· καμία προειδοποίηση σε ισχύ εδώ γύρω.',
    allWarnings: (n) => `Και οι ${n} προειδοποιήσεις`,
    warningsPartial: 'Ένας εκδότης δεν απάντησε· ίσως υπάρχουν κι άλλες προειδοποιήσεις.',
    factsTitle: 'Το ίδιο το λιμάνι',
    channel: 'Βάθος διαύλου',
    quay: 'Βάθος προβλήτας',
    pilot: 'Πλοηγός',
    pilotMust: 'υποχρεωτικός',
    pilotMay: 'όχι υποχρεωτικός',
    tugs: 'Ρυμουλκά',
    yes: 'διαθέσιμα',
    traffic: 'Προσεγγίσεις',
    perDay: (n) => `${n} την ημέρα`,
    source: 'Πηγή',
    shipKnots: 'άγνωστη ταχύτητα',
    close: 'Κλείσιμο',
    map: { zoomIn: 'Μεγέθυνση', zoomOut: 'Σμίκρυνση', scrollHint: 'Κρατήστε Ctrl και κυλήστε για μεγέθυνση', touchHint: 'Μετακινήστε τον χάρτη με δύο δάχτυλα' },
  },
  fr: {
    worldTitle: (n) => `${n} ports dans le monde. Vers lequel allez-vous ?`,
    worldHint: 'Touchez un point sur la carte ou écrivez le nom du port.',
    searchLabel: 'Chercher un port',
    searchHint: 'Nom ou code du port',
    searchNone: 'Aucun port à ce nom.',
    ships: 'Navires',
    shipsNote: 'devant le port',
    partial: 'liste peut-être incomplète',
    speedUnknown: (n) => `${n} à vitesse inconnue`,
    rings: 'cercles à 5 et 10 milles nautiques',
    wave: 'Vague',
    wind: 'Vent',
    warnings: 'Avis',
    within: 'autour',
    papers: 'Documents obligatoires',
    papersNeedShip: 'dès qu’un navire est choisi',
    now: 'maintenant',
    loading: 'Lecture des sources…',
    seaTitle: 'Les 36 prochaines heures',
    seaNone: 'La prévision de mer n’est pas connue pour le moment.',
    entryTitle: 'Entrer au port',
    conditional: 'sous condition',
    allPapers: (n) => `Les ${n} documents`,
    agentsTitle: 'Agents et sociétés enregistrées',
    agentsNote: (n, v) => `${n} sociétés enregistrées, ${v} confirmées par deux sources distinctes.`,
    verified: 'confirmé',
    allRecords: (n) => `Les ${n} sociétés`,
    warningsNone: 'Les sources ont répondu ; aucun avis en vigueur autour d’ici.',
    allWarnings: (n) => `Les ${n} avis`,
    warningsPartial: 'Un éditeur n’a pas répondu ; il peut y avoir d’autres avis.',
    factsTitle: 'Le port lui-même',
    channel: 'Profondeur du chenal',
    quay: 'Profondeur à quai',
    pilot: 'Pilote',
    pilotMust: 'obligatoire',
    pilotMay: 'non obligatoire',
    tugs: 'Remorqueurs',
    yes: 'disponibles',
    traffic: 'Escales',
    perDay: (n) => `${n} par jour`,
    source: 'Source',
    shipKnots: 'vitesse inconnue',
    close: 'Fermer',
    map: { zoomIn: 'Zoom avant', zoomOut: 'Zoom arrière', scrollHint: 'Maintenez Ctrl et faites défiler pour zoomer', touchHint: 'Déplacez la carte avec deux doigts' },
  },
};
