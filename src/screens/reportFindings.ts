/** The answers of the report, board pack, data room and notebook, for the sky of their pages. */
import type { CaelusLocale } from '../i18n';

type Say<A extends string[]> = (...words: A) => string;

interface ReportFindings {
  readonly report: { readonly leaves: Say<[euros: string]>; readonly loses: Say<[euros: string]>; readonly pays: Say<[years: string, price: string]>; readonly never: Say<[price: string]>; readonly price: string; readonly assumed: string; readonly income: string; readonly running: string; readonly upkeep: string; readonly left: string };
  readonly pack: { readonly title: string; readonly lead: string; readonly done: Say<[n: string]>; readonly bare: string };
  readonly room: { readonly trl: Say<[level: string]>; readonly lead: string };
  readonly notebook: {
    readonly ask: string;
    readonly in: Say<[n: string]>;
    readonly hits: Say<[n: string]>;
    readonly none: string;
    readonly under: string;
    readonly noneLead: string;
    readonly search: string;
    readonly notes: string;
    readonly ready: string;
    readonly add: string;
    readonly route: string;
  };
}

export const REPORT_FINDINGS: Record<CaelusLocale, ReportFindings> = {
  tr: {
    report: {
      leaves: (e) => `Hat yılda ${e} bırakıyor`,
      loses: (e) => `Hat yılda ${e} kaybettiriyor`,
      pays: (y, p) => `Gemi ${p} olursa ${y} yılda kendini öder.`,
      never: (p) => `Bu sonuçla ${p} değerindeki bir gemi kendini ödemez.`,
      price: 'Geminin fiyatı (€)', assumed: 'Fiyat tonaja göre kaba bir varsayım. Kendi teklifinizi yazın, rapor da onunla çıkar.',
      income: 'Bilet ve yan gelir', running: 'Yakıt, liman, karbon, mürettebat', upkeep: 'Klas, havuzlama, bakım', left: 'Yıldan kalan',
    },
    pack: {
      title: 'Kurul paketi',
      lead: 'Kapak, satış, bakım ve doldurduğunuz ekranlar tek dosyada. Kâğıda beyaz çıkar.',
      done: (n) => `Paketiniz indi, ${n} bölüm`,
      bare: 'Rota ve geminin hızı, koltuğu, yakıtı yazılmadan hat sonucu pakette boş kalır.',
    },
    room: { trl: (l) => `Olgunluk düzeyi TRL ${l}`, lead: 'Kendi değerlendirmemiz, bağımsız bir kurumun onayı değil.' },
    notebook: {
      ask: 'Ne öğrenmek istiyorsunuz?',
      in: (n) => `Seçili ${n} belgede arar.`,
      hits: (n) => `${n} belgede geçiyor`,
      none: 'Defterde yok',
      under: 'Her sonucun üstünde geldiği belge yazar.',
      noneLead: 'Başka bir sözcükle arayın ya da belgenizi ekleyin.',
      search: 'Defterde ara', notes: 'Belgeler', add: 'Belge ekle',
      ready: 'Uygulamayla gelen not, kaynağı doğrulanmadı',
      route: 'Hat özeti için önce rota seçin ve geminin hızını, koltuğunu, yakıtını yazın.',
    },
  },
  en: {
    report: {
      leaves: (e) => `The line leaves ${e} a year`,
      loses: (e) => `The line loses ${e} a year`,
      pays: (y, p) => `At ${p} the ship pays for itself in ${y} years.`,
      never: (p) => `With this result a ship worth ${p} never pays for itself.`,
      price: 'Price of the ship (€)', assumed: 'The price is a rough guess by tonnage. Write your own quote and the report uses it.',
      income: 'Tickets and extra income', running: 'Fuel, ports, carbon, crew', upkeep: 'Class, dry dock, upkeep', left: 'Left from the year',
    },
    pack: {
      title: 'Board pack',
      lead: 'Cover, sales, upkeep and the screens you filled in, in one file. It prints on white.',
      done: (n) => `Your pack is down, ${n} sections`,
      bare: 'Without a route and the ship’s speed, seats and fuel, the result of the line stays empty in the pack.',
    },
    room: { trl: (l) => `Readiness level TRL ${l}`, lead: 'Our own assessment, not approved by an independent body.' },
    notebook: {
      ask: 'What do you want to learn?',
      in: (n) => `Searches the ${n} chosen documents.`,
      hits: (n) => `Found in ${n} documents`,
      none: 'Not in the notebook',
      under: 'The document it came from stands above each result.',
      noneLead: 'Try another word, or add your own document.',
      search: 'Search the notebook', notes: 'Documents', add: 'Add a document',
      ready: 'A note that came with the app, source not verified',
      route: 'For a summary of the line, choose a route and write the ship’s speed, seats and fuel first.',
    },
  },
  el: {
    report: {
      leaves: (e) => `Η γραμμή αφήνει ${e} τον χρόνο`,
      loses: (e) => `Η γραμμή χάνει ${e} τον χρόνο`,
      pays: (y, p) => `Με τιμή ${p} το πλοίο αποσβένεται σε ${y} χρόνια.`,
      never: (p) => `Με αυτό το αποτέλεσμα ένα πλοίο αξίας ${p} δεν αποσβένεται.`,
      price: 'Τιμή του πλοίου (€)', assumed: 'Η τιμή είναι πρόχειρη εκτίμηση κατά χωρητικότητα. Γράψτε τη δική σας προσφορά.',
      income: 'Εισιτήρια και άλλα έσοδα', running: 'Καύσιμα, λιμάνια, άνθρακας, πλήρωμα', upkeep: 'Κλάση, δεξαμενισμός, συντήρηση', left: 'Μένει από τον χρόνο',
    },
    pack: {
      title: 'Φάκελος Δ.Σ.',
      lead: 'Εξώφυλλο, πωλήσεις, συντήρηση και οι οθόνες που συμπληρώσατε σε ένα αρχείο. Τυπώνεται σε λευκό.',
      done: (n) => `Ο φάκελος κατέβηκε, ${n} ενότητες`,
      bare: 'Χωρίς διαδρομή και ταχύτητα, θέσεις και καύσιμα του πλοίου, το αποτέλεσμα της γραμμής μένει κενό.',
    },
    room: { trl: (l) => `Επίπεδο ωριμότητας TRL ${l}`, lead: 'Δική μας εκτίμηση, όχι έγκριση ανεξάρτητου φορέα.' },
    notebook: {
      ask: 'Τι θέλετε να μάθετε;',
      in: (n) => `Αναζητά στα ${n} επιλεγμένα έγγραφα.`,
      hits: (n) => `Βρέθηκε σε ${n} έγγραφα`,
      none: 'Δεν υπάρχει στο σημειωματάριο',
      under: 'Πάνω από κάθε αποτέλεσμα γράφεται το έγγραφο από όπου προέρχεται.',
      noneLead: 'Δοκιμάστε άλλη λέξη ή προσθέστε δικό σας έγγραφο.',
      search: 'Αναζήτηση στο σημειωματάριο', notes: 'Έγγραφα', add: 'Προσθήκη εγγράφου',
      ready: 'Σημείωση της εφαρμογής, πηγή μη επαληθευμένη',
      route: 'Για σύνοψη της γραμμής επιλέξτε διαδρομή και γράψτε ταχύτητα, θέσεις και καύσιμα του πλοίου.',
    },
  },
  fr: {
    report: {
      leaves: (e) => `La ligne laisse ${e} par an`,
      loses: (e) => `La ligne perd ${e} par an`,
      pays: (y, p) => `À ${p}, le navire se rembourse en ${y} ans.`,
      never: (p) => `Avec ce résultat, un navire de ${p} ne se rembourse jamais.`,
      price: 'Prix du navire (€)', assumed: 'Le prix est une estimation grossière selon la jauge. Écrivez votre devis, le rapport l’utilise.',
      income: 'Billets et autres recettes', running: 'Carburant, ports, carbone, équipage', upkeep: 'Classe, carénage, entretien', left: 'Reste de l’année',
    },
    pack: {
      title: 'Dossier du conseil',
      lead: 'Couverture, ventes, entretien et les écrans que vous avez remplis, en un fichier. Il s’imprime sur blanc.',
      done: (n) => `Votre dossier est téléchargé, ${n} sections`,
      bare: 'Sans route ni vitesse, places et carburant du navire, le résultat de la ligne reste vide dans le dossier.',
    },
    room: { trl: (l) => `Niveau de maturité TRL ${l}`, lead: 'Notre propre évaluation, pas l’avis d’un organisme indépendant.' },
    notebook: {
      ask: 'Que voulez-vous apprendre ?',
      in: (n) => `Cherche dans les ${n} documents choisis.`,
      hits: (n) => `Trouvé dans ${n} documents`,
      none: 'Pas dans le carnet',
      under: 'Le document d’origine est écrit au-dessus de chaque résultat.',
      noneLead: 'Essayez un autre mot ou ajoutez votre document.',
      search: 'Chercher dans le carnet', notes: 'Documents', add: 'Ajouter un document',
      ready: 'Note fournie avec l’application, source non vérifiée',
      route: 'Pour un résumé de la ligne, choisissez une route et écrivez la vitesse, les places et le carburant du navire.',
    },
  },
};
