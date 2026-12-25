/** Words of the How It Works page (K5.31), in the app's first four languages. */
import type { CaelusLocale } from '../../i18n';

export interface HowItWorksCopy {
  readonly title: string;
  readonly lead: string;
  readonly startVoyage: string;
  readonly stepsHeading: string;
  readonly stepsNote: string;
  readonly steps: ReadonlyArray<{ readonly title: string; readonly body: string }>;
  readonly formulasHeading: string;
  readonly formulasNote: string;
  readonly formulas: ReadonlyArray<{ readonly name: string; readonly detail: string }>;
  readonly honestHeading: string;
  readonly honestBody: string;
  readonly openDataStatus: string;
  readonly openVerification: string;
}

const tr: HowItWorksCopy = {
  title: 'CAELUS nasıl çalışır?',
  lead: 'Bir deniz rotasının yapılabilir olup olmadığını dakikalar içinde, kaynağı görünür verilerle gösteren karar aracı.',
  startVoyage: 'Sefer başlat',
  stepsHeading: 'Dört adım',
  stepsNote: 'Baştan sona aynı akış.',
  steps: [
    { title: '1. Limanları seç', body: 'Çıkış ve varış limanını seçersiniz. Mesafe ve geçilen boğazlar hemen hesaplanır.' },
    { title: '2. Veriyi topla', body: 'Hava, deniz durumu ve boğaz trafiği bağlı olan kaynaklardan çekilir. Bağlı olmayan kaynak boş görünür, uydurulmaz.' },
    { title: '3. Kuralları kontrol et', body: 'Rota; derinlik, hız ve güvenlik kurallarından geçirilir. Kuralı geçemeyen rota önerilmez.' },
    { title: '4. Kararı paylaş', body: 'Sonuç, yönetim için tek sayfalık özet ve indirilebilir kurul paketi olarak hazırlanır.' },
  ],
  formulasHeading: 'Temel hesaplar',
  formulasNote: 'Her sayısal sonuç deterministik formüllere ve kayıtlı girdilere dayanır.',
  formulas: [
    { name: 'Omurga altı su derinliği (UKC) ve squat', detail: 'Barrass dinamik çökme modeli ve liman derinliği üzerinden hesaplanır; haritanın yerini almaz.' },
    { name: 'Yakıt, IMO CII ve AB ETS', detail: 'Hız-güç küp yasası, gemi yakıt tüketimi ve karbon katsayılarıyla hesaplanır; gemi bilgisi yoksa sıfır varsayılmaz.' },
    { name: 'STCW dinlenme saatleri', detail: '24 saatte en az 10 saat ve 7 günde en az 77 saat dinlenme kuralı vardiya çizelgesi üzerinde denetlenir.' },
    { name: 'İmzalı kayıt ve kasa', detail: 'Seyir defteri, SBOM ve yerel kasa paketleri Ed25519 ve NIST FIPS 203 ML-KEM-768 ile mühürlenir.' },
  ],
  honestHeading: 'Bugün ne hazır ve sınırları',
  honestBody:
    'Rota, mesafe, liman rehberi, ticari/finans hesapları ve raporlar tarayıcıda çevrimdışı çalışır. Canlı AIS, yerel SPARK/Lean 4 doğrulaması ve öğrenen motor yerel motor (caelus_daemon) bağlıyken çalışır. Tüm çıktılar karar desteğidir; son karar kaptan ve operasyon ekibindedir.',
  openDataStatus: 'Veri durumunu aç',
  openVerification: 'Doğrulama ve yazılım envanteri',
};

const en: HowItWorksCopy = {
  title: 'How does CAELUS work?',
  lead: 'A decision tool that shows in minutes whether a sea route is feasible, with every data source visible.',
  startVoyage: 'Start a voyage',
  stepsHeading: 'Four steps',
  stepsNote: 'The same sequence from start to finish.',
  steps: [
    { title: '1. Pick the ports', body: 'Choose an origin and destination port. Distance and the straits along the corridor are computed at once.' },
    { title: '2. Gather the data', body: 'Weather, sea state and strait traffic come from connected sources. Disconnected sources stay empty and are never guessed.' },
    { title: '3. Check the rules', body: 'The route is checked against depth, speed and safety rules. A route that fails a rule is not recommended.' },
    { title: '4. Share the decision', body: 'The outcome becomes a one-page management summary and a downloadable board pack.' },
  ],
  formulasHeading: 'Core calculations',
  formulasNote: 'Every figure rests on deterministic formulas and recorded inputs.',
  formulas: [
    { name: 'Under-keel clearance (UKC) and squat', detail: 'Computed with the Barrass dynamic squat model against recorded port depth; never replaces official charts.' },
    { name: 'Fuel, IMO CII and EU ETS', detail: 'Calculated from speed-power cube law, entered vessel fuel figures and carbon factors; missing ship figures are never assumed zero.' },
    { name: 'STCW hours of rest', detail: 'Checks the minimum 10 hours in 24 hours and 77 hours in 7 days across the watch schedule.' },
    { name: 'Signed records and vault', detail: 'Deck logs, SBOM and local vault bundles are sealed with Ed25519 and NIST FIPS 203 ML-KEM-768.' },
  ],
  honestHeading: 'What is ready today and its limits',
  honestBody:
    'Routes, distances, port directory, commercial/financial engines and reports run offline in the browser. Live AIS, native Ada SPARK / Lean 4 verification and the learning engine run when the local engine (caelus_daemon) is connected. Every output is decision support; final authority remains with the master and operations team.',
  openDataStatus: 'Open data status',
  openVerification: 'Verification and software inventory',
};

const el: HowItWorksCopy = {
  title: 'Πώς λειτουργεί το CAELUS;',
  lead: 'Ένα εργαλείο αποφάσεων που δείχνει σε λίγα λεπτά αν μια θαλάσσια διαδρομή είναι εφικτή, με ορατή την πηγή κάθε δεδομένου.',
  startVoyage: 'Έναρξη πλου',
  stepsHeading: 'Τέσσερα βήματα',
  stepsNote: 'Η ίδια σειρά από την αρχή ως το τέλος.',
  steps: [
    { title: '1. Επιλογή λιμένων', body: 'Επιλέγετε λιμένα αναχώρησης και άφιξης. Η απόσταση και τα στενά υπολογίζονται αμέσως.' },
    { title: '2. Συλλογή δεδομένων', body: 'Ο καιρός, η κατάσταση θάλασσας και η κυκλοφορία προέρχονται από συνδεδεμένες πηγές. Ό,τι δεν είναι συνδεδεμένο μένει κενό.' },
    { title: '3. Έλεγχος κανόνων', body: 'Η διαδρομή ελέγχεται ως προς βάθος, ταχύτητα και κανόνες ασφαλείας.' },
    { title: '4. Κοινοποίηση απόφασης', body: 'Το αποτέλεσμα εξάγεται σε μονοσέλιδη σύνοψη και πακέτο διοίκησης.' },
  ],
  formulasHeading: 'Βασικοί υπολογισμοί',
  formulasNote: 'Κάθε αριθμητικό αποτέλεσμα βασίζεται σε ντετερμινιστικούς τύπους και καταγεγραμμένα στοιχεία.',
  formulas: [
    { name: 'Βάθος κάτω από την τρόπιδα (UKC) & squat', detail: 'Υπολογισμός με το δυναμικό μοντέλο Barrass· δεν αντικαθιστά τους επίσημους ναυτικούς χάρτες.' },
    { name: 'Καύσιμα, IMO CII & ΣΕΔΕ ΕΕ', detail: 'Υπολογισμός με τον κυβικό νόμο ταχύτητας-ισχύος και πραγματικά στοιχεία κατανάλωσης πλοίου.' },
    { name: 'Ώρες ανάπαυσης STCW', detail: 'Έλεγχος ελάχιστης ανάπαυσης 10 ωρών ανά 24ωρο και 77 ωρών ανά 7 ημέρες.' },
    { name: 'Υπογεγραμμένες εγγραφές', detail: 'Ημερολόγιο, SBOM και θησαυροφυλάκιο σφραγίζονται με Ed25519 και NIST FIPS 203 ML-KEM-768.' },
  ],
  honestHeading: 'Τι είναι έτοιμο σήμερα και όρια',
  honestBody:
    'Διαδρομές, αποστάσεις, οδηγός λιμένων και αναφορές λειτουργούν εκτός σύνδεσης. Το ζωντανό AIS και η εγγενής επαλήθευση Ada SPARK / Lean 4 απαιτούν τη σύνδεση της τοπικής μηχανής (caelus_daemon). Η τελική απόφαση ανήκει πάντα στον πλοίαρχο.',
  openDataStatus: 'Άνοιγμα κατάστασης δεδομένων',
  openVerification: 'Έλεγχοι και απογραφή λογισμικού',
};

const fr: HowItWorksCopy = {
  title: 'Comment fonctionne CAELUS ?',
  lead: 'Un outil d’aide à la décision qui montre en quelques minutes la faisabilité d’une route maritime, avec chaque source visible.',
  startVoyage: 'Lancer un voyage',
  stepsHeading: 'Quatre étapes',
  stepsNote: 'Le même parcours du début à la fin.',
  steps: [
    { title: '1. Choisir les ports', body: 'Vous sélectionnez le port de départ et d’arrivée. La distance et les détroits sont calculés immédiatement.' },
    { title: '2. Rassembler les données', body: 'La météo, l’état de la mer et le trafic proviennent des sources connectées. Toute source absente reste vide.' },
    { title: '3. Vérifier les règles', body: 'La route passe les contrôles de profondeur, vitesse et sécurité. Une route non conforme n’est pas recommandée.' },
    { title: '4. Partager la décision', body: 'Le résultat produit une synthèse d’une page et un dossier de direction téléchargeable.' },
  ],
  formulasHeading: 'Calculs principaux',
  formulasNote: 'Chaque chiffre repose sur des formules déterministes et des entrées tracées.',
  formulas: [
    { name: 'Pied de pilote (UKC) et squat', detail: 'Calculé selon le modèle dynamique de Barrass sur la profondeur du port ; ne remplace pas les cartes officielles.' },
    { name: 'Carburant, IMO CII et SEQE UE', detail: 'Calculé par la loi cubique vitesse-puissance et les chiffres saisis du navire.' },
    { name: 'Heures de repos STCW', detail: 'Vérifie le minimum de 10 h par 24 h et 77 h sur 7 jours dans le tableau des quarts.' },
    { name: 'Enregistrements signés et coffre', detail: 'Journal de bord, SBOM et coffre local scellés en Ed25519 et NIST FIPS 203 ML-KEM-768.' },
  ],
  honestHeading: 'Ce qui est prêt aujourd’hui et ses limites',
  honestBody:
    'Routes, distances, annuaire des ports et rapports fonctionnent hors ligne dans le navigateur. L’AIS en direct et la vérification native Ada SPARK / Lean 4 nécessitent le moteur local (caelus_daemon). La décision finale appartient toujours au capitaine et à l’équipe d’exploitation.',
  openDataStatus: 'Ouvrir l’état des données',
  openVerification: 'Contrôles et inventaire logiciel',
};

export const HOW_IT_WORKS_COPY: Record<CaelusLocale, HowItWorksCopy> = { tr, en, el, fr };
