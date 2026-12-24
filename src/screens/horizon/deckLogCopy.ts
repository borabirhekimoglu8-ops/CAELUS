/** Words of the deck log page in the first four languages; the other ten are in `words/`. */
import type { CaelusLocale } from '../../i18n';

export interface DeckLogCopy {
  readonly locale: string;
  readonly question: string;
  readonly today: (rows: number) => string;
  readonly lead: string;
  readonly speak: string;
  readonly listening: string;
  readonly download: string;
  readonly write: string;
  readonly writeNote: string;
  readonly example: string;
  readonly sign: string;
  readonly phrasesAria: string;
  readonly phrases: readonly string[];
  readonly added: string;
  readonly cannotListen: string;
  readonly rows: string;
  readonly rowsNote: string;
  readonly empty: string;
  readonly noShip: string;
  readonly changed: string;
  readonly changedNote: string;
  readonly check: string;
  readonly whole: (rows: number) => string;
  readonly brokenAt: (rows: string) => string;
  readonly lastLink: string;
  readonly key: string;
  readonly keyNote: string;
  readonly engine: string;
  readonly engineNote: string;
}

const tr: DeckLogCopy = {
  locale: 'tr-TR',
  question: 'Bugün ne oldu?',
  today: (n) => (n === 1 ? 'Bugün bir kayıt var' : `Bugün ${n} kayıt var`),
  lead: 'Yazın ya da söyleyin. Bağlantı yokken de kaydeder.',
  speak: 'Sesli not al',
  listening: 'Dinliyorum',
  download: 'İmzalı dosya indir',
  write: 'Kayıt yazın',
  writeNote: 'Saat, rıhtım, rüzgâr ve dalga yazarsanız ayrıca işlenir. Yazmadığınız bilgi boş kalır.',
  example: '04.00, rüzgâr kuzeye döndü',
  sign: 'Yaz',
  phrasesAria: 'Hazır cümleler',
  phrases: ['Demir alındı', 'Kılavuz gemide', 'Makine hazır', 'Yanaşma tamam', 'Vardiya değişti'],
  added: 'Kayıt imzalanıp deftere eklendi.',
  cannotListen: 'Mikrofon ya da konuşma tanıma burada kapalı. Notunuzu yazın.',
  rows: 'Kayıtlar',
  rowsNote: 'En yenisi üstte. Bu cihazda saklanır.',
  empty: 'Defterde henüz kayıt yok.',
  noShip: 'gemi seçilmemiş',
  changed: 'Defter değişti mi?',
  changedNote: 'Her kayıt bir öncekine bağlanır. Biri silinir ya da değişirse zincir tutmaz.',
  check: 'Zinciri denetle',
  whole: (n) => `${n} kayıt denetlendi, hiçbiri değişmemiş.`,
  brokenAt: (r) => `Zincir şu kayıtlarda tutmuyor: ${r}.`,
  lastLink: 'Son halka',
  key: 'Bu cihazın anahtarı',
  keyNote: 'İmza, kaydın bu cihazda yazıldığını gösterir. Kimin yazdığını göstermez.',
  engine: 'Sesi yazıya çeviren',
  engineNote: 'Ses, tarayıcınızı yapan şirketin sunucusuna gidebilir.',
};

const en: DeckLogCopy = {
  locale: 'en-GB',
  question: 'What happened today?',
  today: (n) => (n === 1 ? 'One entry today' : `${n} entries today`),
  lead: 'Write it or say it. It is kept without a connection too.',
  speak: 'Take a spoken note',
  listening: 'Listening',
  download: 'Download the signed file',
  write: 'Write an entry',
  writeNote: 'A time, a berth, wind and waves are picked out when you write them. What you leave out stays empty.',
  example: '04:00, wind backed to the north',
  sign: 'Add',
  phrasesAria: 'Ready phrases',
  phrases: ['Anchor aweigh', 'Pilot on board', 'Engines ready', 'All fast', 'Watch relieved'],
  added: 'Entry signed and added to the log.',
  cannotListen: 'The microphone or speech recognition is off here. Please write the note.',
  rows: 'Entries',
  rowsNote: 'Newest first. Kept on this device.',
  empty: 'No entries in the log yet.',
  noShip: 'no ship chosen',
  changed: 'Has the log been changed?',
  changedNote: 'Each entry is tied to the one before. If one is deleted or changed, the chain no longer holds.',
  check: 'Check the chain',
  whole: (n) => (n === 1 ? 'One entry checked, unchanged.' : `${n} entries checked, none changed.`),
  brokenAt: (r) => `The chain does not hold at: ${r}.`,
  lastLink: 'Last link',
  key: 'This device’s key',
  keyNote: 'The signature shows that the entry was written on this device. It does not show by whom.',
  engine: 'Speech is written down by',
  engineNote: 'The sound may go to a server of the company that makes your browser.',
};

const el: DeckLogCopy = {
  locale: 'el-GR',
  question: 'Τι έγινε σήμερα;',
  today: (n) => (n === 1 ? 'Μία εγγραφή σήμερα' : `${n} εγγραφές σήμερα`),
  lead: 'Γράψτε το ή πείτε το. Αποθηκεύεται και χωρίς σύνδεση.',
  speak: 'Προφορική σημείωση',
  listening: 'Ακούω',
  download: 'Λήψη υπογεγραμμένου αρχείου',
  write: 'Γράψτε εγγραφή',
  writeNote: 'Άνεμος και κύμα ξεχωρίζουν όταν τα γράφετε στα αγγλικά: wind 12, wave 1.5 m. Ό,τι παραλείπετε μένει κενό.',
  example: '04:00, ο άνεμος γύρισε βόρειος',
  sign: 'Προσθήκη',
  phrasesAria: 'Έτοιμες φράσεις',
  phrases: ['Απάρθηκε η άγκυρα', 'Πλοηγός στο πλοίο', 'Μηχανές έτοιμες', 'Πρόσδεση πλήρης', 'Αλλαγή βάρδιας'],
  added: 'Η εγγραφή υπογράφηκε και προστέθηκε.',
  cannotListen: 'Το μικρόφωνο ή η αναγνώριση ομιλίας δεν λειτουργεί εδώ. Γράψτε τη σημείωση.',
  rows: 'Εγγραφές',
  rowsNote: 'Οι νεότερες πρώτα. Φυλάσσονται σε αυτή τη συσκευή.',
  empty: 'Δεν υπάρχουν ακόμη εγγραφές.',
  noShip: 'δεν επιλέχθηκε πλοίο',
  changed: 'Άλλαξε το ημερολόγιο;',
  changedNote: 'Κάθε εγγραφή δένεται με την προηγούμενη. Αν μία σβηστεί ή αλλάξει, η αλυσίδα σπάει.',
  check: 'Έλεγχος αλυσίδας',
  whole: (n) => (n === 1 ? 'Ελέγχθηκε μία εγγραφή, αμετάβλητη.' : `Ελέγχθηκαν ${n} εγγραφές, καμία δεν άλλαξε.`),
  brokenAt: (r) => `Η αλυσίδα σπάει στις εγγραφές: ${r}.`,
  lastLink: 'Τελευταίος κρίκος',
  key: 'Κλειδί αυτής της συσκευής',
  keyNote: 'Η υπογραφή δείχνει ότι η εγγραφή γράφτηκε σε αυτή τη συσκευή. Δεν δείχνει από ποιον.',
  engine: 'Την ομιλία γράφει',
  engineNote: 'Ο ήχος μπορεί να σταλεί σε διακομιστή της εταιρείας του προγράμματος περιήγησης.',
};

const fr: DeckLogCopy = {
  locale: 'fr-FR',
  question: 'Que s’est-il passé aujourd’hui ?',
  today: (n) => (n === 1 ? 'Une entrée aujourd’hui' : `${n} entrées aujourd’hui`),
  lead: 'Écrivez-le ou dites-le. C’est gardé même sans connexion.',
  speak: 'Dicter une note',
  listening: 'J’écoute',
  download: 'Télécharger le fichier signé',
  write: 'Écrire une entrée',
  writeNote: 'Le vent et les vagues sont relevés à part quand vous les écrivez en anglais : wind 12, wave 1.5 m. Ce que vous omettez reste vide.',
  example: '04:00, vent passé au nord',
  sign: 'Ajouter',
  phrasesAria: 'Phrases prêtes',
  phrases: ['Ancre levée', 'Pilote à bord', 'Machines prêtes', 'Amarrage terminé', 'Quart relevé'],
  added: 'Entrée signée et ajoutée au journal.',
  cannotListen: 'Le microphone ou la reconnaissance vocale ne marche pas ici. Écrivez la note.',
  rows: 'Entrées',
  rowsNote: 'Les plus récentes d’abord. Gardées sur cet appareil.',
  empty: 'Aucune entrée pour l’instant.',
  noShip: 'aucun navire choisi',
  changed: 'Le journal a-t-il changé ?',
  changedNote: 'Chaque entrée est liée à la précédente. Si l’une est effacée ou modifiée, la chaîne ne tient plus.',
  check: 'Vérifier la chaîne',
  whole: (n) => (n === 1 ? 'Une entrée vérifiée, inchangée.' : `${n} entrées vérifiées, aucune n’a changé.`),
  brokenAt: (r) => `La chaîne ne tient pas aux entrées : ${r}.`,
  lastLink: 'Dernier maillon',
  key: 'Clé de cet appareil',
  keyNote: 'La signature montre que l’entrée a été écrite sur cet appareil. Elle ne montre pas par qui.',
  engine: 'La parole est transcrite par',
  engineNote: 'Le son peut être envoyé à un serveur de l’éditeur de votre navigateur.',
};

export const DECK_LOG_COPY: Record<CaelusLocale, DeckLogCopy> = { tr, en, el, fr };
