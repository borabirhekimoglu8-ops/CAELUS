/** Names of the six sales channels, class societies and yearly upkeep lines, for the old drawer and its page. */
import type { MaintenanceScenarioId } from '../commercial/salesAndClassMaintenance';
import type { ClassificationSocietyId } from '../data/imoVesselsRegistry';
import type { CaelusLocale } from '../i18n';

export const CHANNEL_TITLES_BY_LOCALE: Record<CaelusLocale, Record<string, string>> = {
  tr: {
    direct_web: '1. Doğrudan Web ve Mobil Satış',
    b2b_tursab: '2. B2B TÜRSAB Seyahat Acenteleri',
    global_ota: '3. Küresel Çevrimiçi Bilet Platformları',
    tour_cruise: '4. Tur Operatörü ve Kruvaziyer Grupları',
    corporate_fleet: '5. Kurumsal ve Filo Anlaşmaları',
    port_box_office: '6. Liman Gişe ve Son Dakika Satışı',
  },
  en: {
    direct_web: '1. Direct Web & Mobile Sales',
    b2b_tursab: '2. B2B Licensed Travel Agencies',
    global_ota: '3. Global Online Ferry OTAs',
    tour_cruise: '4. Tour Operator & Cruise Groups',
    corporate_fleet: '5. Corporate & Fleet Contracts',
    port_box_office: '6. Port Terminal Walk-In Box Office',
  },
  el: {
    direct_web: '1. Άμεσες Πωλήσεις Ιστού & Κινητών',
    b2b_tursab: '2. Πρακτορεία Ταξιδίων B2B',
    global_ota: '3. Διεθνείς Πλατφόρμες Εισιτηρίων OTA',
    tour_cruise: '4. Ταξιδιωτικοί Οργανισμοί & Κρουαζιέρες',
    corporate_fleet: '5. Εταιρικές Συμβάσεις Στόλου',
    port_box_office: '6. Εκδοτήρια Λιμένα Τελευταίας Στιγμής',
  },
  fr: {
    direct_web: '1. Vente Directe Web & Mobile',
    b2b_tursab: '2. Agences de Voyages Agréées B2B',
    global_ota: '3. Plateformes Billetterie Globales OTA',
    tour_cruise: '4. Tour-Opérateurs & Groupes Croisière',
    corporate_fleet: '5. Contrats Entreprises & Flottes',
    port_box_office: '6. Guichet Terminal Portuaire',
  },
};

export const SCENARIO_LABELS_BY_LOCALE: Record<CaelusLocale, Record<MaintenanceScenarioId, string>> = {
  tr: { optimistic: 'İyimser', baseline: 'Baz Plan', conservative_overhaul: 'Ağır Bakım' },
  en: { optimistic: 'Optimistic', baseline: 'Baseline', conservative_overhaul: 'Major Overhaul' },
  el: { optimistic: 'Αισιόδοξο', baseline: 'Βασικό Πλάνο', conservative_overhaul: 'Βαριά Επισκευή' },
  fr: { optimistic: 'Optimiste', baseline: 'Plan de Base', conservative_overhaul: 'Grand Carénage' },
};

export const CLASS_SOCIETY_I18N: Record<
  CaelusLocale,
  Record<ClassificationSocietyId, { name: string; cycle: string; note: string }>
> = {
  tr: {
    TURK_LOYDU: { name: 'Türk Loydu', cycle: 'Her 12 ayda bir karina / kızaklama muayenesi', note: 'Yerli tersane erişimiyle hızlı sörvey ve su jeti şaft/kovan kontrolü.' },
    DNV: { name: 'DNV Maritime', cycle: 'SOLAS Bölüm X yıllık karina ve yapısal yorulma kontrolü', note: 'Alüminyum gövde kaynak yorulma taraması ve yüksek devir titreşim izleme.' },
    BUREAU_VERITAS: { name: 'Bureau Veritas (BV)', cycle: 'Yıllık HSC Emniyet Belgesi ve su altı karina denetimi', note: 'Su jeti impeller boşluk toleransı ve yangın yalıtım sörveyi.' },
    LLOYDS_REGISTER: { name: "Lloyd's Register (LR)", cycle: 'Yıllık HSC sörveyi ve şaft/su jeti sızdırmazlık testi', note: 'Yüksek güçlü ana makine TBO kayıt denetimi ve acil duruş testleri.' },
    RINA: { name: 'RINA Services', cycle: 'Akdeniz yolcu/HSC standardında yıllık karina ve MES testi', note: 'Hızlı katamaran tahliye kızakları (MES) ve su jeti hidrolik aktüatör kontrolü.' },
  },
  en: {
    TURK_LOYDU: { name: 'Turkish Lloyd (TL)', cycle: 'Annual hull bottom & slipway inspection every 12 months', note: 'Rapid regional shipyard survey & waterjet shaft/sleeve clearance check.' },
    DNV: { name: 'DNV Maritime', cycle: 'SOLAS Ch. X annual bottom & structural fatigue inspection', note: 'Aluminum hull weld fatigue scan and high-RPM vibration monitoring.' },
    BUREAU_VERITAS: { name: 'Bureau Veritas (BV)', cycle: 'Annual HSC Safety Certificate & underwater hull survey', note: 'Waterjet impeller tip-clearance tolerance & fire-insulation survey.' },
    LLOYDS_REGISTER: { name: "Lloyd's Register (LR)", cycle: 'Annual HSC survey & shaft/waterjet seal integrity test', note: 'High-output main engine TBO log audit and crash-stop trials.' },
    RINA: { name: 'RINA Services', cycle: 'Mediterranean passenger/HSC annual bottom & MES deployment test', note: 'Fast catamaran Marine Evacuation Slides (MES) & hydraulic actuator check.' },
  },
  el: {
    TURK_LOYDU: { name: 'Turkish Lloyd (TL)', cycle: 'Ετήσια επιθεώρηση υφάλων και ανέλκυσης ανά 12 μήνες', note: 'Ταχεία επιθεώρηση ναυπηγείου και έλεγχος άξονα/υδροπροωθητή.' },
    DNV: { name: 'DNV Maritime', cycle: 'Ετήσιος έλεγχος υφάλων & δομικής κόπωσης κατά SOLAS Κεφ. X', note: 'Έλεγχος κόπωσης συγκολλήσεων αλουμινίου και κραδασμών υψηλών στροφών.' },
    BUREAU_VERITAS: { name: 'Bureau Veritas (BV)', cycle: 'Ετήσιο Πιστοποιητικό Ασφαλείας HSC & υποβρύχια επιθεώρηση', note: 'Έλεγχος διάκενου πτερωτής waterjet & πυρομόνωσης.' },
    LLOYDS_REGISTER: { name: "Lloyd's Register (LR)", cycle: 'Ετήσια επιθεώρηση HSC & δοκιμή στεγανότητας υδροπροωθητή', note: 'Έλεγχος ωρών TBO κύριας μηχανής και δοκιμές κράτει έκτακτης ανάγκης.' },
    RINA: { name: 'RINA Services', cycle: 'Ετήσια επιθεώρηση υφάλων & δοκιμή συστήματος εκκένωσης MES', note: 'Έλεγχος τσουληθρών εκκένωσης (MES) και υδραυλικών ενεργοποιητών.' },
  },
  fr: {
    TURK_LOYDU: { name: 'Turkish Lloyd (TL)', cycle: 'Inspection annuelle de carène et mise à sec tous les 12 mois', note: 'Visite chantier rapide et contrôle d’arbre/manchon hydrojet.' },
    DNV: { name: 'DNV Maritime', cycle: 'Contrôle annuel de carène et fatigue structurelle SOLAS Chap. X', note: 'Inspection fatigue des soudures aluminium et suivi vibratoire haut régime.', },
    BUREAU_VERITAS: { name: 'Bureau Veritas (BV)', cycle: 'Certificat annuel de sécurité HSC et visite sous-marine de coque', note: 'Contrôle du jeu de roue hydrojet et de l’isolation coupe-feu.' },
    LLOYDS_REGISTER: { name: "Lloyd's Register (LR)", cycle: 'Visite annuelle HSC et essai d’étanchéité arbre/hydrojet', note: 'Audit TBO moteurs principaux et essais d’arrêt d’urgence.' },
    RINA: { name: 'RINA Services', cycle: 'Inspection annuelle de carène HSC et test d’évacuation MES', note: 'Contrôle des toboggans d’évacuation (MES) et vérins hydrauliques.' },
  },
};

export const MAINT_LINE_LABELS_BY_LOCALE: Record<CaelusLocale, [string, string, string, string, string]> = {
  tr: [
    'Yıllık Klas Sörvey ve Belgelendirme',
    'Havuzlama (Dry-Dock) ve Karina Boya Payı',
    'Ana Makine Çalışma Saati ve Revizyon Fonu',
    'Su Jeti (Impeller, Kovan, Hidrolik) Bakımı',
    'Can Kurtarma Kızakları ve Yangın Sertifikası',
  ],
  en: [
    'Annual Class Survey & Certification',
    'Dry-Docking & Anti-Fouling Hull Coatings',
    'Main Engine Running-Hour Overhaul Reserve',
    'Waterjet (Impeller, Liner & Hydraulics) Maintenance',
    'MES Lifesaving Slides & Fire Certification',
  ],
  el: [
    'Ετήσια Επιθεώρηση & Πιστοποίηση Νηογνώμονα',
    'Δεξαμενισμός (Dry-Dock) & Υφαλοχρώματα',
    'Αποθεματικό Γενικής Επισκευής Κύριων Μηχανών',
    'Συντήρηση Υδροπροωθητών (Waterjet & Υδραυλικά)',
    'Πιστοποίηση Συστημάτων Διάσωσης & Πυρασφάλειας',
  ],
  fr: [
    'Visite Annuelle de Classe & Certification',
    'Passage en Cale Sèche & Peinture Antifouling',
    'Provision Révision Heures Moteurs Principaux',
    'Maintenance Hydrojets (Roue, Chemise & Hydraulique)',
    'Certification Toboggans Sauvetage & Incendie',
  ],
};
