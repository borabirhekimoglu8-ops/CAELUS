/** Words of the letters page in the app's first four languages; the others show English until translated. */
import type { CaelusLocale } from '../../i18n';
import type { CorrespondenceActionItem, CorrespondenceEngineUsed, CorrespondenceLang } from '../../operations/correspondenceTranslator';

interface LettersCopy {
  readonly question: string;
  readonly lead: string;
  readonly reading: string;
  readonly found: (jobs: number) => string;
  readonly checkIt: string;
  readonly letter: string;
  readonly another: string;
  readonly privacy: string;
  readonly paste: string;
  readonly pastedFile: string;
  readonly file: string;
  readonly samples: string;
  readonly read: string;
  readonly emptyFile: string;
  readonly says: string;
  readonly deadlines: string;
  readonly amounts: string;
  readonly notWritten: string;
  readonly sender: string;
  readonly senderNote: string;
  readonly language: string;
  readonly reader: string;
  readonly readers: Record<CorrespondenceEngineUsed, string>;
  readonly toDo: string;
  readonly toDoNote: string;
  readonly until: (when: string) => string;
  readonly suggested: (when: string) => string;
  readonly owner: (who: string) => string;
  readonly priorities: Record<CorrespondenceActionItem['priority'], string>;
  readonly reply: string;
  readonly replyNote: (language: string) => string;
  readonly replyLanguages: Record<CorrespondenceLang, string>;
  readonly copy: string;
  readonly copied: string;
  readonly copyFailed: string;
}

const tr: LettersCopy = {
  question: 'Mektup ne istiyor?',
  lead: 'Liman, acente ya da klas mektubunu yapıştırın. Son tarihleri, tutarları ve istenen işleri ayırır, cevabını mektubun dilinde hazırlarım.',
  reading: 'Okuyorum',
  found: (n) => (n === 1 ? 'Bir iş çıkıyor' : `${n} iş çıkıyor`),
  checkIt: 'Aşağıdakileri mektuptan okudum. Göndermeden önce bakın.',
  letter: 'Mektup',
  another: 'Başka bir mektup',
  privacy: 'İngilizce, Yunanca ya da Fransızca. Metin okunmak için CAELUS sunucusuna gider. Bağlantı yoksa cihazınızdaki denizcilik sözlüğü okur.',
  paste: 'Mektubu buraya yapıştırın',
  pastedFile: 'yapıştırılan-yazışma.eml',
  file: 'Dosya seçin (.eml, .msg, .txt)',
  samples: 'Örnek mektuplar',
  read: 'Oku',
  emptyFile: 'Bu dosyada okunacak metin bulamadım.',
  says: 'Ne diyor?',
  deadlines: 'Son tarihler',
  amounts: 'Tutarlar',
  notWritten: 'mektupta yazmıyor',
  sender: 'Yazan',
  senderNote: 'Metinden tahmin',
  language: 'Dil',
  reader: 'Okuyan',
  readers: {
    carbon_daemon: 'Bilgisayarınızdaki CAELUS',
    local_slm_ollama: 'Bilgisayarınızdaki dil modeli (Ollama)',
    local_slm_llamacpp: 'Bilgisayarınızdaki dil modeli (llama.cpp)',
    cloudflare_edge: 'CAELUS sunucusu',
    deterministic_glossary: 'Cihazınızdaki denizcilik sözlüğü',
  },
  toDo: 'Yapılacaklar',
  toDoNote: 'Çizgili olanlar kritik.',
  until: (w) => `Son tarih: ${w}`,
  suggested: (w) => `Mektupta tarih yok. Önerim: ${w}`,
  owner: (w) => `Sorumlu: ${w}.`,
  priorities: { Kritik: 'kritik', Critical: 'kritik', Yüksek: 'önemli', High: 'önemli', Normal: 'olağan' },
  reply: 'Hazır cevap',
  replyNote: (l) => `${l}, mektubun kendi dilinde. Köşeli ayraçlı yerleri ve imzayı siz tamamlayın.`,
  replyLanguages: { en: 'İngilizce', el: 'Yunanca', fr: 'Fransızca' },
  copy: 'Cevabı kopyala',
  copied: 'Kopyalandı',
  copyFailed: 'Kopyalayamadım. Metni seçip kopyalayın.',
};

const en: LettersCopy = {
  question: 'What does the letter want?',
  lead: 'Paste a letter from a port, an agent or a class society. I pick out its deadlines, its amounts and the jobs it asks for, and write a reply in its own language.',
  reading: 'Reading',
  found: (n) => (n === 1 ? 'One job in it' : `${n} jobs in it`),
  checkIt: 'This is what I read in the letter. Look it over before you send anything.',
  letter: 'Letter',
  another: 'Another letter',
  privacy: 'English, Greek or French. The text goes to the CAELUS server to be read. Without a connection the maritime glossary on your device reads it.',
  paste: 'Paste the letter here',
  pastedFile: 'pasted-correspondence.eml',
  file: 'Choose a file (.eml, .msg, .txt)',
  samples: 'Sample letters',
  read: 'Read it',
  emptyFile: 'I found no text to read in this file.',
  says: 'What it says',
  deadlines: 'Deadlines',
  amounts: 'Amounts',
  notWritten: 'not in the letter',
  sender: 'From',
  senderNote: 'Guessed from the text',
  language: 'Language',
  reader: 'Read by',
  readers: {
    carbon_daemon: 'CAELUS on your computer',
    local_slm_ollama: 'The language model on your computer (Ollama)',
    local_slm_llamacpp: 'The language model on your computer (llama.cpp)',
    cloudflare_edge: 'The CAELUS server',
    deterministic_glossary: 'The maritime glossary on your device',
  },
  toDo: 'To do',
  toDoNote: 'The ones with a line are critical.',
  until: (w) => `Deadline: ${w}`,
  suggested: (w) => `No date in the letter. My suggestion: ${w}`,
  owner: (w) => `For: ${w}.`,
  priorities: { Kritik: 'critical', Critical: 'critical', Yüksek: 'high priority', High: 'high priority', Normal: 'normal priority' },
  reply: 'Reply, ready to send',
  replyNote: (l) => `In ${l}, the letter's own language. Fill in anything in square brackets and sign it yourself.`,
  replyLanguages: { en: 'English', el: 'Greek', fr: 'French' },
  copy: 'Copy the reply',
  copied: 'Copied',
  copyFailed: 'I could not copy it. Select the text and copy it.',
};

const el: LettersCopy = {
  question: 'Τι ζητά η επιστολή;',
  lead: 'Επικολλήστε επιστολή λιμένα, πράκτορα ή νηογνώμονα. Ξεχωρίζω προθεσμίες, ποσά και εργασίες και ετοιμάζω απάντηση στη γλώσσα της.',
  reading: 'Διαβάζω',
  found: (n) => (n === 1 ? 'Προκύπτει μία εργασία' : `Προκύπτουν ${n} εργασίες`),
  checkIt: 'Αυτά διάβασα στην επιστολή. Ελέγξτε τα πριν στείλετε κάτι.',
  letter: 'Επιστολή',
  another: 'Άλλη επιστολή',
  privacy: 'Αγγλικά, ελληνικά ή γαλλικά. Το κείμενο πηγαίνει στον διακομιστή του CAELUS για ανάγνωση. Χωρίς σύνδεση το διαβάζει το ναυτιλιακό γλωσσάρι της συσκευής σας.',
  paste: 'Επικολλήστε την επιστολή εδώ',
  pastedFile: 'pasted-correspondence.eml',
  file: 'Επιλέξτε αρχείο (.eml, .msg, .txt)',
  samples: 'Δείγματα επιστολών',
  read: 'Διάβασέ την',
  emptyFile: 'Δεν βρήκα κείμενο σε αυτό το αρχείο.',
  says: 'Τι λέει',
  deadlines: 'Προθεσμίες',
  amounts: 'Ποσά',
  notWritten: 'δεν αναφέρεται',
  sender: 'Από',
  senderNote: 'Εκτίμηση από το κείμενο',
  language: 'Γλώσσα',
  reader: 'Ανάγνωση από',
  readers: {
    carbon_daemon: 'Το CAELUS στον υπολογιστή σας',
    local_slm_ollama: 'Το γλωσσικό μοντέλο στον υπολογιστή σας (Ollama)',
    local_slm_llamacpp: 'Το γλωσσικό μοντέλο στον υπολογιστή σας (llama.cpp)',
    cloudflare_edge: 'Ο διακομιστής του CAELUS',
    deterministic_glossary: 'Το ναυτιλιακό γλωσσάρι της συσκευής σας',
  },
  toDo: 'Εκκρεμότητες',
  toDoNote: 'Όσες έχουν γραμμή είναι κρίσιμες.',
  until: (w) => `Προθεσμία: ${w}`,
  suggested: (w) => `Η επιστολή δεν δίνει ημερομηνία. Προτείνω: ${w}`,
  owner: (w) => `Υπεύθυνος: ${w}.`,
  priorities: { Kritik: 'κρίσιμο', Critical: 'κρίσιμο', Yüksek: 'υψηλή προτεραιότητα', High: 'υψηλή προτεραιότητα', Normal: 'κανονική προτεραιότητα' },
  reply: 'Έτοιμη απάντηση',
  replyNote: (l) => `Στα ${l}, τη γλώσσα της επιστολής. Συμπληρώστε ό,τι είναι σε αγκύλες και υπογράψτε εσείς.`,
  replyLanguages: { en: 'αγγλικά', el: 'ελληνικά', fr: 'γαλλικά' },
  copy: 'Αντιγραφή απάντησης',
  copied: 'Αντιγράφηκε',
  copyFailed: 'Δεν μπόρεσα να την αντιγράψω. Επιλέξτε το κείμενο και αντιγράψτε το.',
};

const fr: LettersCopy = {
  question: 'Que demande la lettre ?',
  lead: 'Collez une lettre d’un port, d’un agent ou d’une société de classification. J’en tire les échéances, les montants et les tâches, et je prépare une réponse dans sa langue.',
  reading: 'Je lis',
  found: (n) => (n === 1 ? 'Une tâche en ressort' : `${n} tâches en ressortent`),
  checkIt: 'Voici ce que j’ai lu dans la lettre. Vérifiez avant tout envoi.',
  letter: 'Lettre',
  another: 'Une autre lettre',
  privacy: 'Anglais, grec ou français. Le texte est envoyé au serveur de CAELUS pour être lu. Sans connexion, le glossaire maritime de votre appareil le lit.',
  paste: 'Collez la lettre ici',
  pastedFile: 'pasted-correspondence.eml',
  file: 'Choisir un fichier (.eml, .msg, .txt)',
  samples: 'Lettres d’exemple',
  read: 'Lire',
  emptyFile: 'Je n’ai trouvé aucun texte dans ce fichier.',
  says: 'Ce qu’elle dit',
  deadlines: 'Échéances',
  amounts: 'Montants',
  notWritten: 'absent de la lettre',
  sender: 'De',
  senderNote: 'Déduit du texte',
  language: 'Langue',
  reader: 'Lue par',
  readers: {
    carbon_daemon: 'CAELUS sur votre ordinateur',
    local_slm_ollama: 'Le modèle de langue de votre ordinateur (Ollama)',
    local_slm_llamacpp: 'Le modèle de langue de votre ordinateur (llama.cpp)',
    cloudflare_edge: 'Le serveur de CAELUS',
    deterministic_glossary: 'Le glossaire maritime de votre appareil',
  },
  toDo: 'À faire',
  toDoNote: 'Les tâches marquées d’un trait sont critiques.',
  until: (w) => `Échéance : ${w}`,
  suggested: (w) => `Pas de date dans la lettre. Ma suggestion : ${w}`,
  owner: (w) => `Responsable : ${w}.`,
  priorities: { Kritik: 'critique', Critical: 'critique', Yüksek: 'priorité haute', High: 'priorité haute', Normal: 'priorité normale' },
  reply: 'Réponse prête',
  replyNote: (l) => `En ${l}, la langue de la lettre. Complétez ce qui est entre crochets et signez vous-même.`,
  replyLanguages: { en: 'anglais', el: 'grec', fr: 'français' },
  copy: 'Copier la réponse',
  copied: 'Copié',
  copyFailed: 'Je n’ai pas pu la copier. Sélectionnez le texte et copiez-le.',
};

export const LETTERS_COPY: Record<CaelusLocale, LettersCopy> = { tr, en, el, fr };
