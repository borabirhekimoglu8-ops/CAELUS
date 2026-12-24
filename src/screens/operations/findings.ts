/** The answer each port operation screen gives, for the sky of its page. */
import type { CaelusLocale } from '../../i18n';

interface OperationFindings {
  readonly turnaround: { readonly noShip: string; readonly noShipLead: string; readonly back: (min: string) => string; readonly late: (min: string) => string; readonly intime: (slot: string) => string; readonly backlog: string };
  readonly schedule: { readonly clear: (ships: number, trips: number) => string; readonly clash: (n: number) => string; readonly gap: (headway: number, gap: number | null) => string };
  readonly pda: { readonly noShip: string; readonly noShipLead: string; readonly cost: (euros: string) => string; readonly estimate: string; readonly over: (euros: string, of: string) => string; readonly under: (euros: string, of: string) => string };
  readonly diversion: { readonly best: (port: string) => string; readonly none: string; readonly extra: (from: string, nm: string, min: string) => string; readonly closer: (from: string, nm: string, min: string) => string; readonly noneLead: string };
  readonly laytime: { readonly owes: (dollars: string) => string; readonly earns: (dollars: string) => string; readonly even: string; readonly days: (allowed: string, counted: string) => string; readonly example: string; readonly fix: string };
  readonly nmea: { readonly empty: string; readonly emptyLead: string; readonly odd: (n: number) => string; readonly fine: string; readonly lines: (ok: number, all: number, bad: number) => string };
  readonly dossier: { readonly ready: string; readonly open: (n: number) => string; readonly docs: (docs: number, port: string) => string };
}

export const OPERATION_FINDINGS: Record<CaelusLocale, OperationFindings> = {
  tr: {
    turnaround: {
      noShip: 'Rıhtımda kaç dakika?',
      noShipLead: 'Yolcu ve araç sayısı gemiye göre değişir. Hesap için bir gemi seçin.',
      back: (m) => `${m} dakikada yeniden denizde`,
      late: (m) => `Tarifeyi ${m} dakika aşıyorsunuz.`,
      intime: (s) => `Tarifedeki ${s} dakikaya yetişiyorsunuz.`,
      backlog: 'Gişeler gelen yolcuya yetmiyor, kuyruk gittikçe büyür.',
    },
    schedule: {
      clear: (s, n) => `${s} gemi, ${n} sefer, çakışma yok`,
      clash: (n) => `Rıhtımda ${n} çakışma var`,
      gap: (h, g) => `${h} dakikada bir kalkış${g === null ? '' : g < 0 ? `, rıhtımda ${Math.abs(g)} dakika üst üste binme var` : `, iki geminin arası en az ${g} dakika`}.`,
    },
    pda: {
      noShip: 'Bu liman kaça mal olur?',
      noShipLead: 'Liman gideri geminin gros tonajına göre hesaplanır. Bir gemi seçin.',
      cost: (e) => `Liman gideri yaklaşık ${e}`,
      estimate: 'Örnek tarifeyle ön hesap. Limanın kendi tarifesini alınca ölçeği değiştirin.',
      over: (e, of) => `Kesin hesap girilen kalemlerde ${e} fazla (${of}).`,
      under: (e, of) => `Kesin hesap girilen kalemlerde ${e} az (${of}).`,
    },
    diversion: {
      best: (p) => `En uygun liman ${p}`,
      none: 'Menzilde uygun liman yok',
      extra: (f, nm, m) => `${f} yerine ${nm} mil fazla yol, ${m} dakika.`,
      closer: (f, nm, m) => `${f} yerine ${nm} mil daha kısa yol, ${m} dakika daha erken.`,
      noneLead: 'Sapma menzilini artırın ya da şartları gevşetin.',
    },
    laytime: {
      owes: (d) => `${d} sürastarya doğdu`,
      earns: (d) => `${d} hız primi doğdu`,
      even: 'Süre tam yetti',
      days: (a, c) => `İzin verilen süre ${a}, sayılan ${c}.`,
      example: 'Bu rakamlar örnek bir dosyadan. Kendi tarihlerinizi yazınca sonuç değişir.',
      fix: 'Tarihlerde düzeltilecek bir yer var',
    },
    nmea: {
      empty: 'Köprüüstü verisi tutarlı mı?',
      emptyLead: 'Seyir cihazının kaydını yapıştırın, satır satır denetlensin.',
      odd: (n) => `${n} konum uyarısı var`,
      fine: 'Kayıt tutarlı',
      lines: (ok, all, bad) => `${all} satırdan ${ok} tanesi okundu, ${bad} satırda sağlama hatası.`,
    },
    dossier: {
      ready: 'Dosyanız hazır',
      open: (n) => `Dosyada ${n} boş alan var`,
      docs: (d, p) => `${p} için ${d} belge. Boş alanlar belgeye boş yazılır, tahmin konmaz.`,
    },
  },
  en: {
    turnaround: {
      noShip: 'How long at the berth?',
      noShipLead: 'Passengers and cars depend on the ship. Choose one to work it out.',
      back: (m) => `Back at sea in ${m} minutes`,
      late: (m) => `That is ${m} minutes over the timetable.`,
      intime: (s) => `That keeps the ${s} minutes of the timetable.`,
      backlog: 'The booths cannot keep up with the passengers, so the queue keeps growing.',
    },
    schedule: {
      clear: (s, n) => `${s} ships, ${n} trips, no clash`,
      clash: (n) => `${n} ${n === 1 ? 'clash' : 'clashes'} at the berth`,
      gap: (h, g) => `A departure every ${h} minutes${g === null ? '' : g < 0 ? `, with ${Math.abs(g)} minutes of overlap at the berth` : `, at least ${g} minutes between two ships`}.`,
    },
    pda: {
      noShip: 'What will this port cost?',
      noShipLead: 'Port charges follow the gross tonnage. Choose a ship.',
      cost: (e) => `Port charges of about ${e}`,
      estimate: 'An estimate from a sample tariff. Change the scale once you have the port’s own.',
      over: (e, of) => `The final bill is ${e} over on the lines entered (${of}).`,
      under: (e, of) => `The final bill is ${e} under on the lines entered (${of}).`,
    },
    diversion: {
      best: (p) => `The best port is ${p}`,
      none: 'No suitable port in range',
      extra: (f, nm, m) => `${nm} miles more than ${f}, ${m} minutes.`,
      closer: (f, nm, m) => `${nm} miles closer than ${f}, ${m} minutes sooner.`,
      noneLead: 'Raise the range or loosen the conditions.',
    },
    laytime: {
      owes: (d) => `${d} of demurrage is due`,
      earns: (d) => `${d} of despatch is due`,
      even: 'The time was just enough',
      days: (a, c) => `Time allowed ${a}, time counted ${c}.`,
      example: 'These figures come from an example. Write your own dates to change them.',
      fix: 'Something in the dates needs correcting',
    },
    nmea: {
      empty: 'Does the bridge data hold together?',
      emptyLead: 'Paste a log from the navigation equipment to have it checked line by line.',
      odd: (n) => `${n} ${n === 1 ? 'position warning' : 'position warnings'}`,
      fine: 'The log holds together',
      lines: (ok, all, bad) => `${ok} of ${all} lines read, ${bad} with a checksum error.`,
    },
    dossier: {
      ready: 'Your file is ready',
      open: (n) => `${n} ${n === 1 ? 'field is' : 'fields are'} still empty`,
      docs: (d, p) => `${d} documents for ${p}. Empty fields stay empty on paper, nothing is guessed.`,
    },
  },
  el: {
    turnaround: {
      noShip: 'Πόση ώρα στην αποβάθρα;',
      noShipLead: 'Επιβάτες και οχήματα εξαρτώνται από το πλοίο. Επιλέξτε ένα για τον υπολογισμό.',
      back: (m) => `Ξανά στη θάλασσα σε ${m} λεπτά`,
      late: (m) => `Υπερβαίνει το δρομολόγιο κατά ${m} λεπτά.`,
      intime: (s) => `Προλαβαίνει τα ${s} λεπτά του δρομολογίου.`,
      backlog: 'Τα γκισέ δεν επαρκούν για τους επιβάτες και η ουρά μεγαλώνει συνεχώς.',
    },
    schedule: {
      clear: (s, n) => `${s} πλοία, ${n} δρομολόγια, καμία σύγκρουση`,
      clash: (n) => `Συγκρούσεις στην αποβάθρα: ${n}`,
      gap: (h, g) => `Αναχώρηση κάθε ${h} λεπτά${g === null ? '' : g < 0 ? `, με επικάλυψη ${Math.abs(g)} λεπτών στην αποβάθρα` : `, τουλάχιστον ${g} λεπτά μεταξύ δύο πλοίων`}.`,
    },
    pda: {
      noShip: 'Πόσο κοστίζει αυτό το λιμάνι;',
      noShipLead: 'Τα λιμενικά έξοδα ακολουθούν την ολική χωρητικότητα. Επιλέξτε πλοίο.',
      cost: (e) => `Λιμενικά έξοδα περίπου ${e}`,
      estimate: 'Εκτίμηση με ενδεικτικό τιμολόγιο. Αλλάξτε την κλίμακα μόλις έχετε του λιμανιού.',
      over: (e, of) => `Ο τελικός λογαριασμός είναι ${e} πάνω στις γραμμές που γράφτηκαν (${of}).`,
      under: (e, of) => `Ο τελικός λογαριασμός είναι ${e} κάτω στις γραμμές που γράφτηκαν (${of}).`,
    },
    diversion: {
      best: (p) => `Καταλληλότερο λιμάνι: ${p}`,
      none: 'Κανένα κατάλληλο λιμάνι σε εμβέλεια',
      extra: (f, nm, m) => `${nm} μίλια περισσότερα από ${f}, ${m} λεπτά.`,
      closer: (f, nm, m) => `${nm} μίλια πιο κοντά από ${f}, ${m} λεπτά νωρίτερα.`,
      noneLead: 'Αυξήστε την εμβέλεια ή χαλαρώστε τους όρους.',
    },
    laytime: {
      owes: (d) => `Προκύπτουν επισταλίες ${d}`,
      earns: (d) => `Προκύπτει επίσπευση ${d}`,
      even: 'Ο χρόνος έφτασε ακριβώς',
      days: (a, c) => `Επιτρεπόμενος χρόνος ${a}, μετρημένος ${c}.`,
      example: 'Τα ποσά είναι από παράδειγμα. Γράψτε τις δικές σας ημερομηνίες για να αλλάξουν.',
      fix: 'Κάτι στις ημερομηνίες θέλει διόρθωση',
    },
    nmea: {
      empty: 'Συμφωνούν τα στοιχεία της γέφυρας;',
      emptyLead: 'Επικολλήστε ένα αρχείο από τα όργανα ναυσιπλοΐας για έλεγχο γραμμή προς γραμμή.',
      odd: (n) => `Προειδοποιήσεις θέσης: ${n}`,
      fine: 'Η καταγραφή είναι συνεπής',
      lines: (ok, all, bad) => `Διαβάστηκαν ${ok} από ${all} γραμμές, ${bad} με σφάλμα ελέγχου.`,
    },
    dossier: {
      ready: 'Ο φάκελος είναι έτοιμος',
      open: (n) => `Κενά πεδία: ${n}`,
      docs: (d, p) => `${d} έγγραφα για ${p}. Τα κενά μένουν κενά στο χαρτί, τίποτα δεν εικάζεται.`,
    },
  },
  fr: {
    turnaround: {
      noShip: 'Combien de temps à quai ?',
      noShipLead: 'Passagers et voitures dépendent du navire. Choisissez-en un pour le calcul.',
      back: (m) => `De retour en mer en ${m} minutes`,
      late: (m) => `C’est ${m} minutes de plus que l’horaire.`,
      intime: (s) => `Les ${s} minutes de l’horaire sont tenues.`,
      backlog: 'Les guichets ne suffisent pas aux passagers, la file ne cesse de grandir.',
    },
    schedule: {
      clear: (s, n) => `${s} navires, ${n} voyages, aucun conflit`,
      clash: (n) => `${n} ${n === 1 ? 'conflit' : 'conflits'} à quai`,
      gap: (h, g) => `Un départ toutes les ${h} minutes${g === null ? '' : g < 0 ? `, avec ${Math.abs(g)} minutes de chevauchement à quai` : `, au moins ${g} minutes entre deux navires`}.`,
    },
    pda: {
      noShip: 'Que coûtera ce port ?',
      noShipLead: 'Les frais de port suivent la jauge brute. Choisissez un navire.',
      cost: (e) => `Frais de port d’environ ${e}`,
      estimate: 'Estimation sur un tarif d’exemple. Changez l’échelle dès que vous avez celui du port.',
      over: (e, of) => `Le compte final dépasse de ${e} sur les lignes saisies (${of}).`,
      under: (e, of) => `Le compte final est inférieur de ${e} sur les lignes saisies (${of}).`,
    },
    diversion: {
      best: (p) => `Le meilleur port est ${p}`,
      none: 'Aucun port adapté à portée',
      extra: (f, nm, m) => `${nm} milles de plus que ${f}, ${m} minutes.`,
      closer: (f, nm, m) => `${nm} milles plus près que ${f}, ${m} minutes plus tôt.`,
      noneLead: 'Augmentez le rayon ou assouplissez les conditions.',
    },
    laytime: {
      owes: (d) => `${d} de surestaries sont dues`,
      earns: (d) => `${d} de dispatch sont dus`,
      even: 'Le temps a juste suffi',
      days: (a, c) => `Temps alloué ${a}, temps compté ${c}.`,
      example: 'Ces chiffres viennent d’un exemple. Écrivez vos dates pour les changer.',
      fix: 'Une date est à corriger',
    },
    nmea: {
      empty: 'Les données de passerelle sont-elles cohérentes ?',
      emptyLead: 'Collez un journal des instruments pour le contrôler ligne par ligne.',
      odd: (n) => `${n} ${n === 1 ? 'alerte' : 'alertes'} de position`,
      fine: 'Le journal est cohérent',
      lines: (ok, all, bad) => `${ok} lignes lues sur ${all}, ${bad} avec une erreur de contrôle.`,
    },
    dossier: {
      ready: 'Votre dossier est prêt',
      open: (n) => `${n} ${n === 1 ? 'champ reste vide' : 'champs restent vides'}`,
      docs: (d, p) => `${d} documents pour ${p}. Un champ vide reste vide sur le papier, rien n’est deviné.`,
    },
  },
};
