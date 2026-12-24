/** Words of the voyage start page in the app's first four languages; the others show English until translated. */
import type { CaelusLocale } from '../../i18n';
import type { VoyageStatus } from '../../voyage/voyageStore';

export const VOYAGE_STEPS = ['ship', 'route', 'cargo', 'papers', 'agent'] as const;
export type VoyageStep = (typeof VOYAGE_STEPS)[number];
export const VOYAGE_CARGOES = ['ro_pax', 'vehicles', 'container', 'dry_bulk', 'tanker', 'general_cargo', 'empty'] as const;
export type VoyageCargo = (typeof VOYAGE_CARGOES)[number];

export interface VoyageStartCopy {
  readonly steps: Record<VoyageStep, string>;
  readonly which: string;
  readonly intro: string;
  readonly where: string;
  readonly what: string;
  readonly papers: (n: number) => string;
  readonly papersReading: string;
  readonly papersUnread: string;
  readonly papersByShip: string;
  readonly papersFor: (port: string) => string;
  readonly agentFor: (port: string) => string;
  readonly ready: string;
  readonly saved: string;
  readonly savedLead: string;
  readonly already: string;
  readonly size: (loa: string, draught: string) => string;
  readonly noSize: string;
  readonly otherShip: string;
  readonly badImo: string;
  readonly useShip: string;
  readonly addShip: string;
  readonly noShip: string;
  readonly from: string;
  readonly to: string;
  readonly portHint: string;
  readonly portWrong: string;
  readonly samePort: string;
  readonly map: string;
  readonly cargoes: Record<VoyageCargo, string>;
  readonly amount: string;
  readonly amountHint: string;
  readonly goOn: string;
  readonly authority: string;
  readonly inspection: string;
  readonly certificates: string;
  readonly unknown: string;
  readonly noAgents: string;
  readonly agentsReading: string;
  readonly agentsUnread: string;
  readonly verified: string;
  readonly noAgent: string;
  readonly change: string;
  readonly save: string;
  readonly unsaved: string;
  readonly breaks: string;
  readonly next: string;
  readonly links: Record<'route' | 'log' | 'port', readonly [string, string]>;
  readonly another: string;
  readonly voyages: string;
  readonly voyagesNote: string;
  readonly noVoyages: string;
  readonly openVoyage: string;
  readonly status: Record<VoyageStatus, string>;
  readonly list: string;
  readonly note: Record<'ship' | 'cargo' | 'agent', (what: string) => string>;
}

const tr: VoyageStartCopy = {
  steps: { ship: 'Gemi', route: 'Rota', cargo: 'Yük', papers: 'Belgeler', agent: 'Acente' },
  which: 'Hangi gemi gidiyor?',
  intro: 'Beş kısa adım. İstediğiniz yerde bırakın, taslak bu cihazda kalır.',
  where: 'Nereden nereye?',
  what: 'Ne taşıyor?',
  papers: (n) => `Liman ${n} belge istiyor`,
  papersReading: 'Belgeleri okuyorum',
  papersUnread: 'Belge listesini okuyamadım',
  papersByShip: 'Belgeler gemiye göre değişir',
  papersFor: (p) => `${p} girişinde istenenler`,
  agentFor: (p) => `${p} için acente`,
  ready: 'Sefer hazır',
  saved: 'Sefer kaydedildi',
  savedLead: 'Rotayı, defteri ve varış limanını buradan açabilirsiniz.',
  already: 'Bu hattın açık bir seferi zaten vardı. Bilgileri ona ekledim.',
  size: (l, d) => `${l} m, su çekimi ${d} m`,
  noSize: 'ölçüleri bilinmiyor',
  otherShip: 'Başka bir geminin IMO numarası',
  badImo: 'Bu geçerli bir IMO numarası değil. Yedi haneyi yeniden yazın.',
  useShip: 'Bu gemiyle devam et',
  addShip: 'Filoya gemi ekle',
  noShip: 'Gemiyi sonra seç',
  from: 'Kalkış limanı',
  to: 'Varış limanı',
  portHint: 'Örneğin Rotterdam',
  portWrong: 'Bu adla bir liman bulamadım. Listeden seçin ya da beş harfli kodunu yazın.',
  samePort: 'Kalkış ve varış aynı liman olamaz.',
  map: 'Haritadan seç',
  cargoes: { ro_pax: 'Yolcu ve araç', vehicles: 'Araç', container: 'Konteyner', dry_bulk: 'Dökme yük', tanker: 'Sıvı yük', general_cargo: 'Genel yük', empty: 'Boş' },
  amount: 'Miktar, isterseniz',
  amountHint: 'Örneğin 1.200 ton',
  goOn: 'Devam',
  authority: 'Liman otoritesi',
  inspection: 'Liman devleti denetimi',
  certificates: 'Bu cihazda kayıtlı sertifika',
  unknown: 'bilinmiyor',
  noAgents: 'Bu liman için kayıtlı acente bulamadım.',
  agentsReading: 'Acenteleri okuyorum',
  agentsUnread: 'Acente listesini okuyamadım.',
  verified: 'doğrulanmış',
  noAgent: 'Acenteyi sonra seç',
  change: 'Acenteyi değiştir',
  save: 'Seferi kaydet',
  unsaved: 'Kaydettiğiniz sefer yalnız bu cihazda durur.',
  breaks: 'Planımı ne bozar?',
  next: 'Şimdi ne yapalım?',
  links: { route: ['Rotayı izle', 'Yol, dalga ve uyarılar'], log: ['Seyir defterini aç', 'İlk kayıt için'], port: ['Varış limanını aç', 'Giriş, hava ve acenteler'] },
  another: 'Yeni sefer yaz',
  voyages: 'Kayıtlı seferler',
  voyagesNote: 'Bu cihazda duran seferleriniz, en yenisi üstte.',
  noVoyages: 'Henüz sefer yok.',
  openVoyage: 'Rotayı aç',
  status: { plan: 'planda', monitor: 'izleniyor', report: 'raporlandı' },
  list: 'Yolcu listesi denetimi',
  note: { ship: (x) => `Gemi: ${x}.`, cargo: (x) => `Yük: ${x}.`, agent: (x) => `Acente: ${x}.` },
};

const en: VoyageStartCopy = {
  steps: { ship: 'Ship', route: 'Route', cargo: 'Cargo', papers: 'Papers', agent: 'Agent' },
  which: 'Which ship is going?',
  intro: 'Five short steps. Stop wherever you like, the draft stays on this device.',
  where: 'From where to where?',
  what: 'What does it carry?',
  papers: (n) => (n === 1 ? 'The port asks for one paper' : `The port asks for ${n} papers`),
  papersReading: 'Reading the papers',
  papersUnread: 'I could not read the list of papers',
  papersByShip: 'The papers depend on the ship',
  papersFor: (p) => `Asked for on entry to ${p}`,
  agentFor: (p) => `An agent in ${p}`,
  ready: 'The voyage is ready',
  saved: 'The voyage is saved',
  savedLead: 'Open the route, the log and the port of arrival from here.',
  already: 'This route already had an open voyage. I added the details to it.',
  size: (l, d) => `${l} m, draught ${d} m`,
  noSize: 'size unknown',
  otherShip: 'IMO number of another ship',
  badImo: 'This is not a valid IMO number. Type the seven digits again.',
  useShip: 'Go on with this ship',
  addShip: 'Add a ship to the fleet',
  noShip: 'Choose the ship later',
  from: 'Port of departure',
  to: 'Port of arrival',
  portHint: 'For example Rotterdam',
  portWrong: 'I found no port of that name. Choose one from the list or type its five-letter code.',
  samePort: 'Departure and arrival cannot be the same port.',
  map: 'Choose on the map',
  cargoes: { ro_pax: 'Passengers and vehicles', vehicles: 'Vehicles', container: 'Containers', dry_bulk: 'Dry bulk', tanker: 'Liquid cargo', general_cargo: 'General cargo', empty: 'Nothing' },
  amount: 'Amount, if you like',
  amountHint: 'For example 1,200 tonnes',
  goOn: 'Go on',
  authority: 'Port authority',
  inspection: 'Port state control',
  certificates: 'Certificates kept on this device',
  unknown: 'unknown',
  noAgents: 'I found no registered agent for this port.',
  agentsReading: 'Reading the agents',
  agentsUnread: 'I could not read the list of agents.',
  verified: 'verified',
  noAgent: 'Choose the agent later',
  change: 'Change the agent',
  save: 'Save the voyage',
  unsaved: 'A saved voyage stays on this device only.',
  breaks: 'What would break my plan?',
  next: 'What now?',
  links: { route: ['Follow the route', 'Way, waves and warnings'], log: ['Open the deck log', 'For the first entry'], port: ['Open the port of arrival', 'Entry, weather and agents'] },
  another: 'Write a new voyage',
  voyages: 'Saved voyages',
  voyagesNote: 'Your voyages on this device, newest first.',
  noVoyages: 'No voyage yet.',
  openVoyage: 'Open the route',
  status: { plan: 'planned', monitor: 'followed', report: 'reported' },
  list: 'Passenger list check',
  note: { ship: (x) => `Ship: ${x}.`, cargo: (x) => `Cargo: ${x}.`, agent: (x) => `Agent: ${x}.` },
};

const el: VoyageStartCopy = {
  steps: { ship: 'Πλοίο', route: 'Διαδρομή', cargo: 'Φορτίο', papers: 'Έγγραφα', agent: 'Πράκτορας' },
  which: 'Ποιο πλοίο φεύγει;',
  intro: 'Πέντε σύντομα βήματα. Σταματήστε όπου θέλετε, το πρόχειρο μένει σε αυτή τη συσκευή.',
  where: 'Από πού προς πού;',
  what: 'Τι μεταφέρει;',
  papers: (n) => (n === 1 ? 'Το λιμάνι ζητά ένα έγγραφο' : `Το λιμάνι ζητά ${n} έγγραφα`),
  papersReading: 'Διαβάζω τα έγγραφα',
  papersUnread: 'Δεν μπόρεσα να διαβάσω τη λίστα εγγράφων',
  papersByShip: 'Τα έγγραφα εξαρτώνται από το πλοίο',
  papersFor: (p) => `Ζητούνται για είσοδο στο λιμάνι ${p}`,
  agentFor: (p) => `Πράκτορας στο λιμάνι ${p}`,
  ready: 'Το ταξίδι είναι έτοιμο',
  saved: 'Το ταξίδι αποθηκεύτηκε',
  savedLead: 'Ανοίξτε από εδώ τη διαδρομή, το ημερολόγιο και το λιμάνι άφιξης.',
  already: 'Η διαδρομή είχε ήδη ανοιχτό ταξίδι. Πρόσθεσα τα στοιχεία σε αυτό.',
  size: (l, d) => `${l} m, βύθισμα ${d} m`,
  noSize: 'άγνωστες διαστάσεις',
  otherShip: 'Αριθμός IMO άλλου πλοίου',
  badImo: 'Δεν είναι έγκυρος αριθμός IMO. Γράψτε ξανά τα επτά ψηφία.',
  useShip: 'Συνέχεια με αυτό το πλοίο',
  addShip: 'Προσθήκη πλοίου στον στόλο',
  noShip: 'Επιλογή πλοίου αργότερα',
  from: 'Λιμάνι αναχώρησης',
  to: 'Λιμάνι άφιξης',
  portHint: 'Για παράδειγμα Rotterdam',
  portWrong: 'Δεν βρήκα λιμάνι με αυτό το όνομα. Επιλέξτε από τη λίστα ή γράψτε τον πενταψήφιο κωδικό.',
  samePort: 'Αναχώρηση και άφιξη δεν μπορεί να είναι το ίδιο λιμάνι.',
  map: 'Επιλογή στον χάρτη',
  cargoes: { ro_pax: 'Επιβάτες και οχήματα', vehicles: 'Οχήματα', container: 'Εμπορευματοκιβώτια', dry_bulk: 'Χύδην φορτίο', tanker: 'Υγρό φορτίο', general_cargo: 'Γενικό φορτίο', empty: 'Τίποτα' },
  amount: 'Ποσότητα, αν θέλετε',
  amountHint: 'Για παράδειγμα 1.200 τόνοι',
  goOn: 'Συνέχεια',
  authority: 'Λιμενική αρχή',
  inspection: 'Έλεγχος κράτους λιμένα',
  certificates: 'Πιστοποιητικά σε αυτή τη συσκευή',
  unknown: 'άγνωστο',
  noAgents: 'Δεν βρήκα εγγεγραμμένο πράκτορα για αυτό το λιμάνι.',
  agentsReading: 'Διαβάζω τους πράκτορες',
  agentsUnread: 'Δεν μπόρεσα να διαβάσω τη λίστα πρακτόρων.',
  verified: 'επαληθευμένος',
  noAgent: 'Επιλογή πράκτορα αργότερα',
  change: 'Αλλαγή πράκτορα',
  save: 'Αποθήκευση του ταξιδιού',
  unsaved: 'Το ταξίδι που αποθηκεύετε μένει μόνο σε αυτή τη συσκευή.',
  breaks: 'Τι θα χαλούσε το σχέδιό μου;',
  next: 'Τι κάνουμε τώρα;',
  links: { route: ['Παρακολούθηση διαδρομής', 'Πορεία, κύμα και προειδοποιήσεις'], log: ['Άνοιγμα ημερολογίου', 'Για την πρώτη εγγραφή'], port: ['Άνοιγμα λιμανιού άφιξης', 'Είσοδος, καιρός και πράκτορες'] },
  another: 'Νέο ταξίδι',
  voyages: 'Αποθηκευμένα ταξίδια',
  voyagesNote: 'Τα ταξίδια σας σε αυτή τη συσκευή, τα νεότερα πρώτα.',
  noVoyages: 'Κανένα ταξίδι ακόμη.',
  openVoyage: 'Άνοιγμα διαδρομής',
  status: { plan: 'σχεδιασμένο', monitor: 'σε παρακολούθηση', report: 'με αναφορά' },
  list: 'Έλεγχος λίστας επιβατών',
  note: { ship: (x) => `Πλοίο: ${x}.`, cargo: (x) => `Φορτίο: ${x}.`, agent: (x) => `Πράκτορας: ${x}.` },
};

const fr: VoyageStartCopy = {
  steps: { ship: 'Navire', route: 'Route', cargo: 'Cargaison', papers: 'Papiers', agent: 'Agent' },
  which: 'Quel navire part ?',
  intro: 'Cinq courtes étapes. Arrêtez-vous où vous voulez, le brouillon reste sur cet appareil.',
  where: 'D’où à où ?',
  what: 'Que transporte-t-il ?',
  papers: (n) => (n === 1 ? 'Le port demande un document' : `Le port demande ${n} documents`),
  papersReading: 'Je lis les documents',
  papersUnread: 'Je n’ai pas pu lire la liste des documents',
  papersByShip: 'Les documents dépendent du navire',
  papersFor: (p) => `Demandés à l’entrée de ${p}`,
  agentFor: (p) => `Un agent à ${p}`,
  ready: 'Le voyage est prêt',
  saved: 'Le voyage est enregistré',
  savedLead: 'Ouvrez d’ici la route, le journal et le port d’arrivée.',
  already: 'Cette route avait déjà un voyage ouvert. J’y ai ajouté les informations.',
  size: (l, d) => `${l} m, tirant d’eau ${d} m`,
  noSize: 'dimensions inconnues',
  otherShip: 'Numéro OMI d’un autre navire',
  badImo: 'Ce numéro OMI n’est pas valable. Retapez les sept chiffres.',
  useShip: 'Continuer avec ce navire',
  addShip: 'Ajouter un navire à la flotte',
  noShip: 'Choisir le navire plus tard',
  from: 'Port de départ',
  to: 'Port d’arrivée',
  portHint: 'Par exemple Rotterdam',
  portWrong: 'Je n’ai trouvé aucun port de ce nom. Choisissez dans la liste ou tapez son code à cinq lettres.',
  samePort: 'Le départ et l’arrivée ne peuvent pas être le même port.',
  map: 'Choisir sur la carte',
  cargoes: { ro_pax: 'Passagers et véhicules', vehicles: 'Véhicules', container: 'Conteneurs', dry_bulk: 'Vrac sec', tanker: 'Vrac liquide', general_cargo: 'Marchandises diverses', empty: 'Rien' },
  amount: 'Quantité, si vous voulez',
  amountHint: 'Par exemple 1 200 tonnes',
  goOn: 'Continuer',
  authority: 'Autorité portuaire',
  inspection: 'Contrôle par l’État du port',
  certificates: 'Certificats gardés sur cet appareil',
  unknown: 'inconnu',
  noAgents: 'Je n’ai trouvé aucun agent inscrit pour ce port.',
  agentsReading: 'Je lis les agents',
  agentsUnread: 'Je n’ai pas pu lire la liste des agents.',
  verified: 'vérifié',
  noAgent: 'Choisir l’agent plus tard',
  change: 'Changer d’agent',
  save: 'Enregistrer le voyage',
  unsaved: 'Un voyage enregistré reste sur cet appareil seulement.',
  breaks: 'Qu’est-ce qui casserait mon plan ?',
  next: 'Et maintenant ?',
  links: { route: ['Suivre la route', 'Trajet, vagues et alertes'], log: ['Ouvrir le journal', 'Pour la première note'], port: ['Ouvrir le port d’arrivée', 'Entrée, météo et agents'] },
  another: 'Écrire un nouveau voyage',
  voyages: 'Voyages enregistrés',
  voyagesNote: 'Vos voyages sur cet appareil, le plus récent en haut.',
  noVoyages: 'Aucun voyage pour l’instant.',
  openVoyage: 'Ouvrir la route',
  status: { plan: 'prévu', monitor: 'suivi', report: 'clôturé' },
  list: 'Contrôle de la liste des passagers',
  note: { ship: (x) => `Navire : ${x}.`, cargo: (x) => `Cargaison : ${x}.`, agent: (x) => `Agent : ${x}.` },
};

export const VOYAGE_START_COPY: Record<CaelusLocale, VoyageStartCopy> = { tr, en, el, fr };
