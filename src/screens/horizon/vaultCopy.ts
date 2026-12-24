/** Words of the vault page in the app's first four languages; the others show English until translated. */
import type { CaelusLocale } from '../../i18n';

export const VAULT_DOC_TYPES = ['CLASS_CERT', 'P_AND_I_BLUE_CARD', 'BERTH_PERMIT', 'ISM_SMC', 'CONTRACT', 'OTHER'] as const;
export type VaultDocType = (typeof VAULT_DOC_TYPES)[number];

export interface VaultCopy {
  readonly locale: string;
  readonly question: string;
  readonly over: (n: number) => string;
  readonly soon: (days: number) => string;
  readonly calm: string;
  readonly noDates: string;
  readonly loading: string;
  readonly empty: string;
  readonly writeDates: string;
  readonly first: (name: string) => string;
  readonly documents: string;
  readonly documentsNote: string;
  readonly docName: string;
  readonly docType: string;
  readonly docImo: string;
  readonly docUntil: string;
  readonly badImo: string;
  readonly addDocument: string;
  readonly types: Record<VaultDocType, string>;
  readonly left: (days: number | null) => string;
  readonly decisions: string;
  readonly decisionsNote: string;
  readonly decision: string;
  readonly ground: string;
  readonly route: string;
  readonly target: string;
  readonly badFigure: string;
  readonly addDecision: string;
  readonly total: (euros: string) => string;
  readonly search: string;
  readonly searchNote: string;
  readonly searchExample: string;
  readonly nothingFound: string;
  readonly keeping: string;
  readonly keepingNote: string;
  readonly seals: string;
  readonly sealsNote: string;
  readonly noSeal: string;
  readonly whole: (n: number) => string;
  readonly broken: string;
  readonly sync: string;
  readonly syncedStation: string;
  readonly syncedDevice: string;
  readonly syncedCloud: string;
  readonly noStation: string;
  readonly verify: string;
}

const tr: VaultCopy = {
  locale: 'tr-TR',
  question: 'Hangi belge bitiyor?',
  over: (n) => (n === 1 ? 'Bir belgenin süresi doldu' : `${n} belgenin süresi doldu`),
  soon: (d) => (d === 0 ? 'Bir belge bugün bitiyor' : `İlk belge ${d} gün sonra bitiyor`),
  calm: '90 gün içinde biten belge yok',
  noDates: 'Belgelerin bitiş günü yazılmamış',
  loading: 'Kayıtlar açılıyor.',
  empty: 'Kasada henüz belge yok. İlkini aşağıdan ekleyin.',
  writeDates: 'Bitiş gününü yazarsanız sıradakini söylerim.',
  first: (n) => `Sırada: ${n}`,
  documents: 'Belgeler',
  documentsNote: 'Dosyanın kendisi değil, adı ve bitiş günü saklanır.',
  docName: 'Belgenin adı',
  docType: 'Türü',
  docImo: 'Geminin IMO numarası',
  docUntil: 'Geçerlilik sonu',
  badImo: 'Bu bir IMO numarası değil, son rakamı tutmuyor.',
  addDocument: 'Kasaya koy',
  types: { CLASS_CERT: 'Klas sertifikası', P_AND_I_BLUE_CARD: 'P&I mavi kart', BERTH_PERMIT: 'Rıhtım izni', ISM_SMC: 'ISM emniyet belgesi', CONTRACT: 'Sözleşme', OTHER: 'Diğer' },
  left: (d) => (d === null ? 'bitiş günü yazılmamış' : d < 0 ? `${-d} gün önce doldu` : d === 0 ? 'bugün bitiyor' : `${d} gün kaldı`),
  decisions: 'Kararlar',
  decisionsNote: 'Her karar, dayandığı belgeyle birlikte saklanır.',
  decision: 'Karar',
  ground: 'Dayandığı belge',
  route: 'Hat',
  target: 'Yıllık hedef, €',
  badFigure: 'Bunu bir rakam olarak okuyamadım.',
  addDecision: 'Hafızaya yaz',
  total: (e) => `Kararların yıllık hedefi toplam ${e}.`,
  search: 'Kasada ara',
  searchNote: 'Türkçe yazın, İngilizce, Yunanca ve Fransızca kayıtlar da bulunur.',
  searchExample: 'mavi kart',
  nothingFound: 'Buna uyan bir kayıt yok.',
  keeping: 'Kayıtlar nerede?',
  keepingNote: 'Bu tarayıcıda, şifrelenmeden durur. Ortak kullanılan bir bilgisayara gizli bilgi yazmayın.',
  seals: 'Bu oturumda mühürlenen karar',
  sealsNote: 'Mühür anahtarı sayfa yenilenince değişir, eski kararlar yeniden mühürlenmez.',
  noSeal: 'yok',
  whole: (n) => `${n}, zincir tutuyor`,
  broken: 'zincir tutmuyor',
  sync: 'Şimdi eşitle',
  syncedStation: 'Kayıtlar istasyonla eşitlendi.',
  syncedDevice: 'Kayıtlar bu cihazın şifreli deposuna yazıldı.',
  syncedCloud: 'Kayıtlar diğer cihazlarınızla eşitlendi.',
  noStation: 'Bağlı istasyon yok, kayıtlar yalnız bu cihazda.',
  verify: 'Doğrulama ve yazılım envanteri',
};

const en: VaultCopy = {
  locale: 'en-GB',
  question: 'Which document is running out?',
  over: (n) => (n === 1 ? 'One document has run out' : `${n} documents have run out`),
  soon: (d) => (d === 0 ? 'A document runs out today' : `The first document runs out in ${d} ${d === 1 ? 'day' : 'days'}`),
  calm: 'Nothing runs out within 90 days',
  noDates: 'No document has an end date',
  loading: 'Opening the records.',
  empty: 'The vault is empty. Add the first document below.',
  writeDates: 'Write the end dates and I will tell you which comes first.',
  first: (n) => `Next: ${n}`,
  documents: 'Documents',
  documentsNote: 'The name and the end date are kept, not the file itself.',
  docName: 'Name of the document',
  docType: 'Kind',
  docImo: 'IMO number of the ship',
  docUntil: 'Valid until',
  badImo: 'This is no IMO number: its last digit does not fit.',
  addDocument: 'Put in the vault',
  types: { CLASS_CERT: 'Class certificate', P_AND_I_BLUE_CARD: 'P&I blue card', BERTH_PERMIT: 'Berth permit', ISM_SMC: 'ISM safety certificate', CONTRACT: 'Contract', OTHER: 'Other' },
  left: (d) => (d === null ? 'no end date' : d < 0 ? `ran out ${-d} ${d === -1 ? 'day' : 'days'} ago` : d === 0 ? 'runs out today' : `${d} ${d === 1 ? 'day' : 'days'} left`),
  decisions: 'Decisions',
  decisionsNote: 'Each decision is kept with the document it rests on.',
  decision: 'Decision',
  ground: 'Document it rests on',
  route: 'Route',
  target: 'Yearly target, €',
  badFigure: 'I could not read this as a figure.',
  addDecision: 'Remember it',
  total: (e) => `The decisions aim for ${e} a year in total.`,
  search: 'Search the vault',
  searchNote: 'Write in English; Turkish, Greek and French records are found too.',
  searchExample: 'blue card',
  nothingFound: 'No record fits this.',
  keeping: 'Where are the records?',
  keepingNote: 'In this browser, not encrypted. Do not write anything secret on a shared computer.',
  seals: 'Decisions sealed in this session',
  sealsNote: 'The sealing key changes when the page is reloaded; earlier decisions are not sealed again.',
  noSeal: 'none',
  whole: (n) => `${n}, the chain holds`,
  broken: 'the chain does not hold',
  sync: 'Synchronise now',
  syncedStation: 'The records are in step with the station.',
  syncedDevice: 'The records are in this device’s encrypted store.',
  syncedCloud: 'The records are in step with your other devices.',
  noStation: 'No station is connected; the records are on this device only.',
  verify: 'Verification and software inventory',
};

const el: VaultCopy = {
  locale: 'el-GR',
  question: 'Ποιο έγγραφο λήγει;',
  over: (n) => (n === 1 ? 'Ένα έγγραφο έχει λήξει' : `${n} έγγραφα έχουν λήξει`),
  soon: (d) => (d === 0 ? 'Ένα έγγραφο λήγει σήμερα' : `Το πρώτο έγγραφο λήγει σε ${d} ${d === 1 ? 'ημέρα' : 'ημέρες'}`),
  calm: 'Τίποτα δεν λήγει σε 90 ημέρες',
  noDates: 'Κανένα έγγραφο δεν έχει ημερομηνία λήξης',
  loading: 'Άνοιγμα εγγραφών.',
  empty: 'Δεν υπάρχουν ακόμη έγγραφα. Προσθέστε το πρώτο παρακάτω.',
  writeDates: 'Γράψτε τις ημερομηνίες λήξης και θα σας πω ποιο είναι πρώτο.',
  first: (n) => `Επόμενο: ${n}`,
  documents: 'Έγγραφα',
  documentsNote: 'Κρατάμε το όνομα και τη λήξη, όχι το ίδιο το αρχείο.',
  docName: 'Όνομα εγγράφου',
  docType: 'Είδος',
  docImo: 'Αριθμός IMO του πλοίου',
  docUntil: 'Ισχύει έως',
  badImo: 'Δεν είναι αριθμός IMO: το τελευταίο ψηφίο δεν ταιριάζει.',
  addDocument: 'Στο θησαυροφυλάκιο',
  types: { CLASS_CERT: 'Πιστοποιητικό κλάσης', P_AND_I_BLUE_CARD: 'Μπλε κάρτα P&I', BERTH_PERMIT: 'Άδεια προβλήτας', ISM_SMC: 'Πιστοποιητικό ασφάλειας ISM', CONTRACT: 'Σύμβαση', OTHER: 'Άλλο' },
  left: (d) => (d === null ? 'χωρίς ημερομηνία λήξης' : d < 0 ? `έληξε πριν από ${-d} ${d === -1 ? 'ημέρα' : 'ημέρες'}` : d === 0 ? 'λήγει σήμερα' : `απομένουν ${d} ${d === 1 ? 'ημέρα' : 'ημέρες'}`),
  decisions: 'Αποφάσεις',
  decisionsNote: 'Κάθε απόφαση φυλάσσεται μαζί με το έγγραφο στο οποίο βασίζεται.',
  decision: 'Απόφαση',
  ground: 'Έγγραφο στο οποίο βασίζεται',
  route: 'Γραμμή',
  target: 'Ετήσιος στόχος, €',
  badFigure: 'Δεν μπόρεσα να το διαβάσω ως αριθμό.',
  addDecision: 'Να το θυμάσαι',
  total: (e) => `Ο ετήσιος στόχος των αποφάσεων είναι συνολικά ${e}.`,
  search: 'Αναζήτηση',
  searchNote: 'Γράψτε ελληνικά· βρίσκονται και τουρκικές, αγγλικές και γαλλικές εγγραφές.',
  searchExample: 'μπλε κάρτα',
  nothingFound: 'Καμία εγγραφή δεν ταιριάζει.',
  keeping: 'Πού είναι οι εγγραφές;',
  keepingNote: 'Σε αυτόν τον περιηγητή, χωρίς κρυπτογράφηση. Μη γράφετε απόρρητα σε κοινόχρηστο υπολογιστή.',
  seals: 'Αποφάσεις που σφραγίστηκαν τώρα',
  sealsNote: 'Το κλειδί αλλάζει με την ανανέωση της σελίδας· οι παλιές αποφάσεις δεν σφραγίζονται ξανά.',
  noSeal: 'καμία',
  whole: (n) => `${n}, η αλυσίδα ισχύει`,
  broken: 'η αλυσίδα δεν ισχύει',
  sync: 'Συγχρονισμός τώρα',
  syncedStation: 'Οι εγγραφές συγχρονίστηκαν με τον σταθμό.',
  syncedDevice: 'Οι εγγραφές είναι στην κρυπτογραφημένη αποθήκη της συσκευής.',
  syncedCloud: 'Οι εγγραφές συγχρονίστηκαν με τις άλλες συσκευές σας.',
  noStation: 'Δεν υπάρχει συνδεδεμένος σταθμός· οι εγγραφές είναι μόνο σε αυτή τη συσκευή.',
  verify: 'Επαλήθευση και κατάλογος λογισμικού',
};

const fr: VaultCopy = {
  locale: 'fr-FR',
  question: 'Quel document expire ?',
  over: (n) => (n === 1 ? 'Un document a expiré' : `${n} documents ont expiré`),
  soon: (d) => (d === 0 ? 'Un document expire aujourd’hui' : `Le premier document expire dans ${d} ${d === 1 ? 'jour' : 'jours'}`),
  calm: 'Rien n’expire dans les 90 jours',
  noDates: 'Aucun document n’a de date de fin',
  loading: 'Ouverture des données.',
  empty: 'Le coffre est vide. Ajoutez le premier document ci-dessous.',
  writeDates: 'Écrivez les dates de fin et je vous dirai lequel vient en premier.',
  first: (n) => `Le prochain : ${n}`,
  documents: 'Documents',
  documentsNote: 'On garde le nom et la date de fin, pas le fichier lui-même.',
  docName: 'Nom du document',
  docType: 'Nature',
  docImo: 'Numéro IMO du navire',
  docUntil: 'Valable jusqu’au',
  badImo: 'Ce n’est pas un numéro IMO : son dernier chiffre ne convient pas.',
  addDocument: 'Mettre au coffre',
  types: { CLASS_CERT: 'Certificat de classe', P_AND_I_BLUE_CARD: 'Carte bleue P&I', BERTH_PERMIT: 'Autorisation de quai', ISM_SMC: 'Certificat de sécurité ISM', CONTRACT: 'Contrat', OTHER: 'Autre' },
  left: (d) => (d === null ? 'sans date de fin' : d < 0 ? `expiré depuis ${-d} ${d === -1 ? 'jour' : 'jours'}` : d === 0 ? 'expire aujourd’hui' : `encore ${d} ${d === 1 ? 'jour' : 'jours'}`),
  decisions: 'Décisions',
  decisionsNote: 'Chaque décision est gardée avec le document qui la fonde.',
  decision: 'Décision',
  ground: 'Document qui la fonde',
  route: 'Ligne',
  target: 'Objectif annuel, €',
  badFigure: 'Je n’ai pas pu lire ce chiffre.',
  addDecision: 'Retenir',
  total: (e) => `Les décisions visent ${e} par an au total.`,
  search: 'Chercher dans le coffre',
  searchNote: 'Écrivez en français ; les données en turc, anglais et grec sont trouvées aussi.',
  searchExample: 'carte bleue',
  nothingFound: 'Aucune donnée ne correspond.',
  keeping: 'Où sont les données ?',
  keepingNote: 'Dans ce navigateur, sans chiffrement. N’écrivez rien de secret sur un ordinateur partagé.',
  seals: 'Décisions scellées pendant cette session',
  sealsNote: 'La clé change au rechargement de la page ; les décisions passées ne sont pas scellées à nouveau.',
  noSeal: 'aucune',
  whole: (n) => `${n}, la chaîne tient`,
  broken: 'la chaîne ne tient pas',
  sync: 'Synchroniser',
  syncedStation: 'Les données sont à jour avec la station.',
  syncedDevice: 'Les données sont dans le stockage chiffré de cet appareil.',
  syncedCloud: 'Les données sont à jour avec vos autres appareils.',
  noStation: 'Aucune station connectée ; les données sont sur cet appareil seulement.',
  verify: 'Vérification et inventaire logiciel',
};

export const VAULT_COPY: Record<CaelusLocale, VaultCopy> = { tr, en, el, fr };
