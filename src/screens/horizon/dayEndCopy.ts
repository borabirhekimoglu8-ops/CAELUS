/** Words of the end-of-day page in the app's first four languages; the others show English until translated. */
import type { DayField } from '../../domain/dayEnd/variance';
import type { CaelusLocale } from '../../i18n';

export interface DayEndCopy {
  readonly locale: string;
  readonly question: string;
  readonly held: string;
  readonly off: (euros: string, better: boolean) => string;
  readonly lead: string;
  readonly partial: { readonly tickets: string; readonly fuel: string };
  readonly speak: string;
  readonly day: string;
  readonly dayNote: string;
  readonly what: string;
  readonly planned: string;
  readonly actual: string;
  readonly fields: Record<DayField, string>;
  /** What moved the money, one name for each figure. */
  readonly moved: Record<DayField, string>;
  readonly file: string;
  readonly pastedFile: string;
  readonly listen: string;
  readonly listening: string;
  readonly cannotListen: string;
  readonly meeting: string;
  readonly meetingNote: string;
  readonly meetingLabel: string;
  readonly meetingExample: string;
  readonly extract: string;
  readonly noJobs: string;
  readonly jobs: (jobs: number, decisions: number) => string;
  readonly decision: (by: string) => string;
  readonly ownerGuess: (who: string) => string;
  readonly tariff: string;
  readonly tariffNote: string;
  readonly tariffLabel: string;
  readonly tariffExample: string;
  readonly readTariff: string;
  readonly notGiven: string;
  readonly sameDay: string;
  readonly openReturn: string;
  readonly counter: string;
  readonly counterNote: string;
  readonly counterNeeds: string;
  readonly basis: (fare: string, load: string, fuel: string) => string;
  readonly runCounter: string;
  readonly counting: string;
  readonly answer: (move: string) => string;
  readonly routes: string;
  readonly routesNote: string;
  readonly findRoutes: string;
}

const tr: DayEndCopy = {
  locale: 'tr-TR',
  question: 'Plan tuttu mu?',
  held: 'Gün plana uydu',
  off: (e, better) => `Plandan ${e} € ${better ? 'iyi' : 'kötü'}`,
  lead: 'Planı ve gerçekleşeni girin, farkın nereden geldiğini görün.',
  partial: { tickets: 'Yalnız bilet geliri. Yakıt rakamları eksik.', fuel: 'Yalnız yakıt. Bilet rakamları eksik.' },
  speak: 'Sesli oku',
  day: 'Günün rakamları',
  dayNote: 'Yalnız sizin yazdığınız rakamlar hesaba girer.',
  what: 'Kalem',
  planned: 'Plan',
  actual: 'Gerçekleşen',
  fields: { passengers: 'Yolcu', fareEur: 'Ortalama bilet, €', fuelKg: 'Yakıt, kg', fuelEurPerTon: 'Yakıt fiyatı, €/ton' },
  moved: { passengers: 'Yolcu sayısı', fareEur: 'Bilet fiyatı', fuelKg: 'Yakıt miktarı', fuelEurPerTon: 'Yakıt fiyatı' },
  file: 'Dosya seçin',
  pastedFile: 'yapıştırılan-tarife.txt',
  listen: 'Dinle ve yaz',
  listening: 'Dinliyorum',
  cannotListen: 'Mikrofon ya da konuşma tanıma burada kapalı. Notu yazın ya da yapıştırın.',
  meeting: 'Toplantıdan iş çıkar',
  meetingNote: 'Notu ya da telsiz dökümünü yapıştırın. Bulunan kararlar ve işler kasanıza yazılır.',
  meetingLabel: 'Toplantı notu',
  meetingExample: 'Ayşe: Cumaya kadar klas teklifi hazırlanmalı.',
  extract: 'İşleri çıkar',
  noJobs: 'Bu notta yapılacak bir iş ya da karar bulamadım.',
  jobs: (j, d) => [j > 0 && `${j} iş`, d > 0 && `${d} karar`].filter(Boolean).join(' ve ') + ' çıktı.',
  decision: (by) => `Karar. Söyleyen: ${by}`,
  ownerGuess: (w) => `Sorumlu, tahminim: ${w}`,
  tariff: 'Rakip tarifesi',
  tariffNote: 'Metin ya da CSV. Belgede yazmayan fiyat boş kalır.',
  tariffLabel: 'Rakip tarifesinin metni',
  tariffExample: '08:30 Tek yön 35 EUR, gidiş dönüş 55 EUR',
  readTariff: 'Tarifeyi oku',
  notGiven: 'yazmıyor',
  sameDay: 'aynı gün dönüş',
  openReturn: 'açık dönüş',
  counter: 'Karşı görüş',
  counterNote: 'Planınızın en zayıf beş yeri.',
  counterNeeds: 'Bir rota ile hızı, kapasitesi ve yakıtı bilinen bir gemi seçince hesaplanır.',
  basis: (f, l, y) => `Hesabın dayanağı: bilet ${f} €, doluluk %${l}, yakıt ${y} €/ton. Bunlar senaryo varsayımıdır, ölçüm değildir.`,
  runCounter: 'Planı zorla',
  counting: 'Hesaplıyorum',
  answer: (m) => `Karşı hamle: ${m}`,
  routes: 'Boş hat var mı?',
  routesNote: 'Seçili limandan, geminizin menzilindeki limanlar.',
  findRoutes: 'Hatları tara',
};

const en: DayEndCopy = {
  locale: 'en-GB',
  question: 'Did the plan hold?',
  held: 'The day went to plan',
  off: (e, better) => `${e} € ${better ? 'better' : 'worse'} than planned`,
  lead: 'Enter the plan and what happened, and see where the difference comes from.',
  partial: { tickets: 'Ticket income only. The fuel figures are missing.', fuel: 'Fuel only. The ticket figures are missing.' },
  speak: 'Read it aloud',
  day: 'The day in figures',
  dayNote: 'Only the figures you type are counted.',
  what: 'Item',
  planned: 'Plan',
  actual: 'Actual',
  fields: { passengers: 'Passengers', fareEur: 'Average ticket, €', fuelKg: 'Fuel, kg', fuelEurPerTon: 'Fuel price, €/t' },
  moved: { passengers: 'Number of passengers', fareEur: 'Ticket price', fuelKg: 'Amount of fuel', fuelEurPerTon: 'Fuel price' },
  file: 'Choose a file',
  pastedFile: 'pasted-tariff.txt',
  listen: 'Listen and write',
  listening: 'Listening',
  cannotListen: 'The microphone or speech recognition is off here. Type or paste the note.',
  meeting: 'Jobs from a meeting',
  meetingNote: 'Paste the note or the radio transcript. Decisions and jobs found are written to your vault.',
  meetingLabel: 'Meeting note',
  meetingExample: 'Ayşe: Prepare the class quotation by Friday.',
  extract: 'Pick out the jobs',
  noJobs: 'I found no job and no decision in this note.',
  jobs: (j, d) => `Found: ${[j > 0 && `${j} ${j === 1 ? 'job' : 'jobs'}`, d > 0 && `${d} ${d === 1 ? 'decision' : 'decisions'}`].filter(Boolean).join(' and ')}.`,
  decision: (by) => `Decision. Said by: ${by}`,
  ownerGuess: (w) => `For, my guess: ${w}`,
  tariff: 'A rival’s tariff',
  tariffNote: 'Text or CSV. A price the document does not give stays empty.',
  tariffLabel: 'Text of the rival’s tariff',
  tariffExample: '08:30 One way 35 EUR, return 55 EUR',
  readTariff: 'Read the tariff',
  notGiven: 'not given',
  sameDay: 'same-day return',
  openReturn: 'open return',
  counter: 'The other side',
  counterNote: 'The five weakest points of your plan.',
  counterNeeds: 'Worked out once you choose a route and a ship whose speed, capacity and fuel are known.',
  basis: (f, l, y) => `Worked out from: ticket ${f} €, load ${l}%, fuel ${y} €/t. These are scenario assumptions, not measurements.`,
  runCounter: 'Test the plan',
  counting: 'Working it out',
  answer: (m) => `Answer: ${m}`,
  routes: 'Is there a free route?',
  routesNote: 'Ports within your ship’s range of the port you chose.',
  findRoutes: 'Look for routes',
};

const el: DayEndCopy = {
  locale: 'el-GR',
  question: 'Τηρήθηκε το πλάνο;',
  held: 'Η μέρα πήγε όπως στο πλάνο',
  off: (e, better) => `${e} € ${better ? 'καλύτερα' : 'χειρότερα'} από το πλάνο`,
  lead: 'Βάλτε το πλάνο και το αποτέλεσμα και δείτε από πού προκύπτει η διαφορά.',
  partial: { tickets: 'Μόνο έσοδα εισιτηρίων. Λείπουν τα στοιχεία καυσίμου.', fuel: 'Μόνο καύσιμο. Λείπουν τα στοιχεία εισιτηρίων.' },
  speak: 'Ανάγνωση',
  day: 'Η μέρα σε αριθμούς',
  dayNote: 'Μετρούν μόνο όσα γράφετε εσείς.',
  what: 'Στοιχείο',
  planned: 'Πλάνο',
  actual: 'Πραγματικό',
  fields: { passengers: 'Επιβάτες', fareEur: 'Μέσο εισιτήριο, €', fuelKg: 'Καύσιμο, kg', fuelEurPerTon: 'Τιμή καυσίμου, €/t' },
  moved: { passengers: 'Αριθμός επιβατών', fareEur: 'Τιμή εισιτηρίου', fuelKg: 'Ποσότητα καυσίμου', fuelEurPerTon: 'Τιμή καυσίμου' },
  file: 'Επιλέξτε αρχείο',
  pastedFile: 'pasted-tariff.txt',
  listen: 'Άκου και γράψε',
  listening: 'Ακούω',
  cannotListen: 'Το μικρόφωνο ή η αναγνώριση ομιλίας δεν λειτουργεί εδώ. Γράψτε ή επικολλήστε τη σημείωση.',
  meeting: 'Εργασίες από σύσκεψη',
  meetingNote: 'Επικολλήστε τη σημείωση ή την απομαγνητοφώνηση. Αποφάσεις και εργασίες γράφονται στο θησαυροφυλάκιό σας.',
  meetingLabel: 'Σημείωση σύσκεψης',
  meetingExample: 'Ayşe: Prepare the class quotation by Friday.',
  extract: 'Βρες τις εργασίες',
  noJobs: 'Δεν βρήκα εργασία ή απόφαση σε αυτή τη σημείωση.',
  jobs: (j, d) => `Βρέθηκαν: ${[j > 0 && `εργασίες ${j}`, d > 0 && `αποφάσεις ${d}`].filter(Boolean).join(', ')}.`,
  decision: (by) => `Απόφαση. Το είπε: ${by}`,
  ownerGuess: (w) => `Υπεύθυνος, κατά την εκτίμησή μου: ${w}`,
  tariff: 'Τιμοκατάλογος ανταγωνιστή',
  tariffNote: 'Κείμενο ή CSV. Τιμή που δεν αναφέρεται μένει κενή.',
  tariffLabel: 'Κείμενο τιμοκαταλόγου',
  tariffExample: '08:30 One way 35 EUR, return 55 EUR',
  readTariff: 'Διάβασε τον τιμοκατάλογο',
  notGiven: 'δεν αναφέρεται',
  sameDay: 'αυθημερόν επιστροφή',
  openReturn: 'ανοιχτή επιστροφή',
  counter: 'Η άλλη άποψη',
  counterNote: 'Τα πέντε πιο αδύναμα σημεία του πλάνου σας.',
  counterNeeds: 'Υπολογίζεται όταν επιλέξετε διαδρομή και πλοίο με γνωστή ταχύτητα, χωρητικότητα και καύσιμο.',
  basis: (f, l, y) => `Βάση υπολογισμού: εισιτήριο ${f} €, πληρότητα ${l}%, καύσιμο ${y} €/t. Είναι παραδοχές σεναρίου, όχι μετρήσεις.`,
  runCounter: 'Δοκίμασε το πλάνο',
  counting: 'Υπολογίζω',
  answer: (m) => `Απάντηση: ${m}`,
  routes: 'Υπάρχει ελεύθερη γραμμή;',
  routesNote: 'Λιμάνια στην ακτίνα του πλοίου σας από το επιλεγμένο λιμάνι.',
  findRoutes: 'Αναζήτηση γραμμών',
};

const fr: DayEndCopy = {
  locale: 'fr-FR',
  question: 'Le plan a-t-il tenu ?',
  held: 'La journée a suivi le plan',
  off: (e, better) => `${e} € de ${better ? 'mieux' : 'moins'} que prévu`,
  lead: 'Saisissez le plan et le réel, et voyez d’où vient l’écart.',
  partial: { tickets: 'Billetterie seulement. Il manque les chiffres du carburant.', fuel: 'Carburant seulement. Il manque les chiffres des billets.' },
  speak: 'Lire à voix haute',
  day: 'La journée en chiffres',
  dayNote: 'Seuls les chiffres que vous saisissez comptent.',
  what: 'Poste',
  planned: 'Prévu',
  actual: 'Réel',
  fields: { passengers: 'Passagers', fareEur: 'Billet moyen, €', fuelKg: 'Carburant, kg', fuelEurPerTon: 'Prix du carburant, €/t' },
  moved: { passengers: 'Nombre de passagers', fareEur: 'Prix du billet', fuelKg: 'Quantité de carburant', fuelEurPerTon: 'Prix du carburant' },
  file: 'Choisir un fichier',
  pastedFile: 'pasted-tariff.txt',
  listen: 'Écouter et écrire',
  listening: 'J’écoute',
  cannotListen: 'Le microphone ou la reconnaissance vocale ne marche pas ici. Écrivez ou collez la note.',
  meeting: 'Les tâches d’une réunion',
  meetingNote: 'Collez la note ou la transcription radio. Les décisions et tâches trouvées vont dans votre coffre.',
  meetingLabel: 'Note de réunion',
  meetingExample: 'Ayşe: Prepare the class quotation by Friday.',
  extract: 'Relever les tâches',
  noJobs: 'Je n’ai trouvé ni tâche ni décision dans cette note.',
  jobs: (j, d) => `Trouvé : ${[j > 0 && `${j} ${j === 1 ? 'tâche' : 'tâches'}`, d > 0 && `${d} ${d === 1 ? 'décision' : 'décisions'}`].filter(Boolean).join(' et ')}.`,
  decision: (by) => `Décision. Dite par : ${by}`,
  ownerGuess: (w) => `Pour, à mon avis : ${w}`,
  tariff: 'Le tarif d’un concurrent',
  tariffNote: 'Texte ou CSV. Un prix absent du document reste vide.',
  tariffLabel: 'Texte du tarif concurrent',
  tariffExample: '08:30 One way 35 EUR, return 55 EUR',
  readTariff: 'Lire le tarif',
  notGiven: 'non indiqué',
  sameDay: 'retour le jour même',
  openReturn: 'retour libre',
  counter: 'L’avis contraire',
  counterNote: 'Les cinq points les plus faibles de votre plan.',
  counterNeeds: 'Calculé dès que vous choisissez une ligne et un navire dont la vitesse, la capacité et le carburant sont connus.',
  basis: (f, l, y) => `Base du calcul : billet ${f} €, remplissage ${l} %, carburant ${y} €/t. Ce sont des hypothèses, pas des mesures.`,
  runCounter: 'Éprouver le plan',
  counting: 'Je calcule',
  answer: (m) => `Réponse : ${m}`,
  routes: 'Une ligne libre ?',
  routesNote: 'Les ports à portée de votre navire depuis le port choisi.',
  findRoutes: 'Chercher des lignes',
};

export const DAY_END_COPY: Record<CaelusLocale, DayEndCopy> = { tr, en, el, fr };
