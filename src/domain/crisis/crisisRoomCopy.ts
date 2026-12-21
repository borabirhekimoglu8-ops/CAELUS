import type { CaelusLocale } from '../../i18n';
import type { CrisisKind } from './crisisRoom';

export interface CrisisRoomCopy {
  readonly triggerLabel: string;
  readonly triggerAria: string;
  readonly title: string;
  readonly noContactNote: string;
  readonly closeAria: string;
  readonly openNew: string;
  readonly kindLabel: string;
  readonly titleLabel: string;
  readonly startButton: string;
  readonly openIncidents: string;
  readonly noIncidents: string;
  readonly closeIncident: string;
  readonly closedAt: string;
  readonly positionHeading: string;
  readonly lat: string;
  readonly lon: string;
  readonly setPosition: string;
  readonly typedSource: string;
  readonly noPosition: string;
  readonly nearestPorts: string;
  readonly portsSource: string;
  readonly portsUnavailable: string;
  readonly shipsHeading: string;
  readonly noFleet: string;
  readonly contactsHeading: string;
  readonly contactName: string;
  readonly contactRole: string;
  readonly contactPhone: string;
  readonly contactEmail: string;
  readonly addContact: string;
  readonly noContacts: string;
  readonly timelineHeading: string;
  readonly timelinePlaceholder: string;
  readonly addEntry: string;
  readonly noEntries: string;
  readonly nm: string;
  readonly kinds: Record<CrisisKind, string>;
}

export const CRISIS_ROOM_COPY: Record<CaelusLocale, CrisisRoomCopy> = {
  tr: {
    triggerLabel: 'Kriz odası',
    triggerAria: 'Kaza, fırtına ya da korsanlık için olay görünümünü aç',
    title: 'Kriz odası',
    noContactNote: 'CAELUS kimseyi aramaz ve kimseye mesaj göndermez. Kayıt yalnızca bu tarayıcıda tutulur.',
    closeAria: 'Kapat',
    openNew: 'Yeni olay',
    kindLabel: 'Olay türü',
    titleLabel: 'Kısa başlık',
    startButton: 'Olayı aç',
    openIncidents: 'Olaylar',
    noIncidents: 'Kayıtlı olay yok.',
    closeIncident: 'Olayı kapat',
    closedAt: 'Kapandı',
    positionHeading: 'Konum',
    lat: 'Enlem',
    lon: 'Boylam',
    setPosition: 'Konumu kaydet',
    typedSource: 'Kullanıcının girdiği konum',
    noPosition: 'Konum girilmedi; en yakın limanlar için enlem ve boylam girin.',
    nearestPorts: 'En yakın limanlar',
    portsSource: 'Kaynak: UN/LOCODE liman listesi (UNECE), büyük daire uzaklığı',
    portsUnavailable: 'Liman listesi yüklenemedi.',
    shipsHeading: 'Etkilenen gemiler',
    noFleet: 'Filoda gemi yok.',
    contactsHeading: 'Kişiler',
    contactName: 'Ad',
    contactRole: 'Görev',
    contactPhone: 'Telefon',
    contactEmail: 'E-posta',
    addContact: 'Kişi ekle',
    noContacts: 'Kişi girilmedi.',
    timelineHeading: 'Zaman çizelgesi',
    timelinePlaceholder: 'Ne oldu, ne yapıldı?',
    addEntry: 'Ekle',
    noEntries: 'Henüz kayıt yok.',
    nm: 'deniz mili',
    kinds: { accident: 'Kaza', storm: 'Fırtına', piracy: 'Korsanlık', pollution: 'Kirlilik', medical: 'Tıbbi', other: 'Diğer' },
  },
  en: {
    triggerLabel: 'Crisis room',
    triggerAria: 'Open the incident view for an accident, storm or piracy',
    title: 'Crisis room',
    noContactNote: 'CAELUS calls no one and sends no message. The record is kept only in this browser.',
    closeAria: 'Close',
    openNew: 'New incident',
    kindLabel: 'Kind',
    titleLabel: 'Short title',
    startButton: 'Open incident',
    openIncidents: 'Incidents',
    noIncidents: 'No incidents recorded.',
    closeIncident: 'Close incident',
    closedAt: 'Closed',
    positionHeading: 'Position',
    lat: 'Latitude',
    lon: 'Longitude',
    setPosition: 'Save position',
    typedSource: 'Position typed by the user',
    noPosition: 'No position yet; enter latitude and longitude to see the nearest ports.',
    nearestPorts: 'Nearest ports',
    portsSource: 'Source: UN/LOCODE port list (UNECE), great-circle distance',
    portsUnavailable: 'The port list could not be loaded.',
    shipsHeading: 'Affected ships',
    noFleet: 'No ships in the fleet.',
    contactsHeading: 'Contacts',
    contactName: 'Name',
    contactRole: 'Role',
    contactPhone: 'Phone',
    contactEmail: 'E-mail',
    addContact: 'Add contact',
    noContacts: 'No contacts entered.',
    timelineHeading: 'Timeline',
    timelinePlaceholder: 'What happened, what was done?',
    addEntry: 'Add',
    noEntries: 'No entries yet.',
    nm: 'nm',
    kinds: { accident: 'Accident', storm: 'Storm', piracy: 'Piracy', pollution: 'Pollution', medical: 'Medical', other: 'Other' },
  },
  el: {
    triggerLabel: 'Αίθουσα κρίσης',
    triggerAria: 'Άνοιγμα προβολής συμβάντος για ατύχημα, καταιγίδα ή πειρατεία',
    title: 'Αίθουσα κρίσης',
    noContactNote: 'Το CAELUS δεν καλεί κανέναν και δεν στέλνει μηνύματα. Η καταγραφή μένει μόνο σε αυτό το πρόγραμμα περιήγησης.',
    closeAria: 'Κλείσιμο',
    openNew: 'Νέο συμβάν',
    kindLabel: 'Είδος',
    titleLabel: 'Σύντομος τίτλος',
    startButton: 'Άνοιγμα συμβάντος',
    openIncidents: 'Συμβάντα',
    noIncidents: 'Δεν υπάρχουν συμβάντα.',
    closeIncident: 'Κλείσιμο συμβάντος',
    closedAt: 'Έκλεισε',
    positionHeading: 'Θέση',
    lat: 'Πλάτος',
    lon: 'Μήκος',
    setPosition: 'Αποθήκευση θέσης',
    typedSource: 'Θέση από τον χρήστη',
    noPosition: 'Δεν υπάρχει θέση· εισαγάγετε πλάτος και μήκος για τα κοντινότερα λιμάνια.',
    nearestPorts: 'Κοντινότερα λιμάνια',
    portsSource: 'Πηγή: κατάλογος λιμένων UN/LOCODE (UNECE), απόσταση μεγίστου κύκλου',
    portsUnavailable: 'Ο κατάλογος λιμένων δεν φορτώθηκε.',
    shipsHeading: 'Πλοία που επηρεάζονται',
    noFleet: 'Δεν υπάρχουν πλοία στον στόλο.',
    contactsHeading: 'Επαφές',
    contactName: 'Όνομα',
    contactRole: 'Ρόλος',
    contactPhone: 'Τηλέφωνο',
    contactEmail: 'E-mail',
    addContact: 'Προσθήκη επαφής',
    noContacts: 'Δεν καταχωρίστηκαν επαφές.',
    timelineHeading: 'Χρονολόγιο',
    timelinePlaceholder: 'Τι συνέβη, τι έγινε;',
    addEntry: 'Προσθήκη',
    noEntries: 'Καμία καταχώριση ακόμη.',
    nm: 'ν.μ.',
    kinds: { accident: 'Ατύχημα', storm: 'Καταιγίδα', piracy: 'Πειρατεία', pollution: 'Ρύπανση', medical: 'Ιατρικό', other: 'Άλλο' },
  },
  fr: {
    triggerLabel: 'Cellule de crise',
    triggerAria: "Ouvrir la vue d'incident pour un accident, une tempête ou de la piraterie",
    title: 'Cellule de crise',
    noContactNote: "CAELUS n'appelle personne et n'envoie aucun message. Le dossier reste dans ce navigateur.",
    closeAria: 'Fermer',
    openNew: 'Nouvel incident',
    kindLabel: 'Type',
    titleLabel: 'Titre court',
    startButton: "Ouvrir l'incident",
    openIncidents: 'Incidents',
    noIncidents: 'Aucun incident enregistré.',
    closeIncident: "Clore l'incident",
    closedAt: 'Clos',
    positionHeading: 'Position',
    lat: 'Latitude',
    lon: 'Longitude',
    setPosition: 'Enregistrer la position',
    typedSource: "Position saisie par l'utilisateur",
    noPosition: 'Pas de position ; saisissez latitude et longitude pour voir les ports les plus proches.',
    nearestPorts: 'Ports les plus proches',
    portsSource: 'Source : liste des ports UN/LOCODE (CEE-ONU), distance orthodromique',
    portsUnavailable: "La liste des ports n'a pas pu être chargée.",
    shipsHeading: 'Navires concernés',
    noFleet: 'Aucun navire dans la flotte.',
    contactsHeading: 'Contacts',
    contactName: 'Nom',
    contactRole: 'Fonction',
    contactPhone: 'Téléphone',
    contactEmail: 'E-mail',
    addContact: 'Ajouter un contact',
    noContacts: 'Aucun contact saisi.',
    timelineHeading: 'Chronologie',
    timelinePlaceholder: "Que s'est-il passé, qu'a-t-on fait ?",
    addEntry: 'Ajouter',
    noEntries: 'Aucune entrée.',
    nm: 'nq',
    kinds: { accident: 'Accident', storm: 'Tempête', piracy: 'Piraterie', pollution: 'Pollution', medical: 'Médical', other: 'Autre' },
  },
};
