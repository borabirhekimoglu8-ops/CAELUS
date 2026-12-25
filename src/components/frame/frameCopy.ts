/**
 * Words of the horizon frame in all 14 languages. The first four (`tr`, `en`, `el`, `fr`) are
 * bundled with the frame; the 10 extra languages (`es`, `de`, `it`, `pl`, `nb`, `hr`, `ru`, `uk`,
 * `zh`, `ar`) load on demand as lazy chunks so the entry JS stays within its 250 KB gzip budget.
 */
import { useEffect, useState } from 'react';
import { useI18n, type CaelusLocale, type UiLocale } from '../../i18n';
import { isExtraLocale, type ExtraLocale } from '../../i18n/extraLocales';
import type { FuzzySearchDoc } from '../../lib/localFuzzySearch';
import type { FramePlace, WorkScreenId } from '../../domain/navigation/workScreens';

/** Name and one line of what it is for. */
type Entry = readonly [title: string, summary: string];

export interface FrameCopy {
  readonly places: Record<FramePlace, string>;
  /** The menu's group headings; the last place is called CAELUS there. */
  readonly groups: Record<FramePlace, string>;
  readonly placesAria: string;
  readonly home: string;
  readonly emergency: string;
  readonly search: string;
  readonly menu: string;
  readonly close: string;
  readonly searchHint: string;
  readonly shortcut: string;
  readonly noHit: string;
  readonly askCaelus: (q: string) => string;
  readonly askCaelusSummary: string;
  readonly searchAll: (q: string) => string;
  readonly searchAllSummary: string;
  /** Headings of the search's hits. */
  readonly searchGroups: Record<FuzzySearchDoc['category'], string>;
  readonly thisScreen: string;
  readonly pin: (name: string) => string;
  readonly unpin: (name: string) => string;
  readonly pinned: string;
  readonly lastSeen: string;
  readonly shipPage: string;
  readonly shipPapers: string;
  readonly shipRoute: string;
  readonly thisVoyage: string;
  readonly export: string;
  readonly actions: string;
  readonly redaction: Entry;
  readonly board: Entry;
  readonly bridgeNight: Entry;
  readonly language: string;
  readonly on: string;
  readonly modesOn: (names: string) => string;
  readonly screens: Record<WorkScreenId, Entry>;
}

const tr: FrameCopy = {
  places: { filo: 'Filo', sefer: 'Sefer', cekirdek: 'Çekirdek', sirket: 'Şirket' },
  groups: { filo: 'Filo', sefer: 'Sefer', cekirdek: 'CAELUS', sirket: 'Şirket' },
  placesAria: 'Ana yerler',
  home: 'CAELUS, denize dön',
  emergency: 'Acil durum',
  search: 'Ara',
  menu: 'Menü',
  close: 'Kapat',
  searchHint: 'İş, liman, gemi ya da soru',
  shortcut: 'Klavyede Ctrl K ile her yerden açılır.',
  noHit: 'Bu adla bir ekran yok.',
  askCaelus: (q) => `CAELUS’a sor: ${q}`,
  askCaelusSummary: 'Çekirdek cevaplar',
  searchAll: (q) => `Gemi ve limanlarda ara: ${q}`,
  searchAllSummary: 'Gemiler, limanlar, göstergeler ve kasa',
  searchGroups: { screen: 'Ekranlar', module: 'Göstergeler', port: 'Limanlar', vessel: 'Gemiler', action: 'İşlem' },
  thisScreen: 'Bu ekran',
  pin: (n) => `${n} ekranını sabitle`,
  unpin: (n) => `${n} sabitlemesini kaldır`,
  pinned: 'Sabitledikleriniz',
  lastSeen: 'Son baktıklarınız',
  shipPage: 'Gemi sayfası',
  shipPapers: 'Belgeleri',
  shipRoute: 'Rotası',
  thisVoyage: 'Bu sefer',
  export: 'Dışa aktar',
  actions: 'İşlem',
  redaction: ['Karartma', 'Para ve kimlik bilgilerini gizler'],
  board: ['Kurul kipi', 'Büyük rakamlar, yalnız sonuç'],
  bridgeNight: ['Köprüüstü gecesi', 'Kırmızı ve siyah, büyük düğmeler'],
  language: 'Dil',
  on: 'açık',
  modesOn: (n) => `${n} açık. Kapat`,
  screens: {
    fleet: ['Filo Stüdyosu', 'Gemileriniz, 3B ikizleri ve belgeleri'],
    class_fleet: ['Klas, sertifika ve filo uyumu', 'Sörvey takvimi, CII ve AB ETS'],
    crew_stcw: ['Mürettebat ve dinlenme saatleri', '77 saat kuralı ve vardiya uyumu'],
    world: ['Harita ve deniz sahnesi', 'Dünya, gemiler ve deniz'],
    worldmonitor: ['Boğazlar ve deniz izleme', 'Anlık geçiş ve bekleyen gemiler'],
    voyage_start: ['Sefer başlat', 'Gemi, rota, yük, belge, acente'],
    globe: ['Rota planlayıcı', 'Kalkış ve varış limanını seçin'],
    route_alternatives: ['Rota seçenekleri', 'Kısa yol, dolanan yol ve kapanan geçit'],
    fuel_emissions: ['Yakıt ve emisyon', 'CII notu ve karbon'],
    compare: ['Karşılaştır', 'İki gemi ya da iki liman yan yana'],
    route_safety: ['Rota ve derinlik senaryoları', 'Güvenlik payı, hız ve yakıt'],
    emergency_cards: ['Acil durum kartları', 'Yangın, denize adam, çatışma, kirlilik'],
    ports_authorities: ['Liman, acente ve otoriteler', 'Limanda kim çalışıyor, hangi belge gerekiyor'],
    port_agents: ['Acenteler ve olay beyanı', 'Limanda kim çalışıyor, limanda kaç saat geçti'],
    agents_competitors: ['Rakipler ve tarifeler', 'Saat dağılımı ve tarife karşılaştırması'],
    operations_ports: ['Liman operasyonu ve rıhtım', 'Rıhtım uyumu, rampa açısı, dönüş süresi'],
    manifests_commercial: ['Yük, manifesto ve sefer akışı', 'Seferin yükü, evrakı ve adımları'],
    marketplace: ['Liman uğrağı pazarı', 'Teklif isteyin, acenteler yarışsın'],
    correspondence: ['Gelen kutusu ve çeviri', 'Mektup ne istiyor, cevabı hazır'],
    deck_logbook: ['Seyir defteri', 'Yazılı ve sesli, bağlantısız çalışır'],
    suppliers_legal: ['Tedarikçi, otorite ve hukuk', 'Teklif puanlama ve yaptırım taraması'],
    port_dossier: ['Liman ziyareti dosyası', 'FAL 1–7 formları ve tek ZIP'],
    season_calendar: ['Sezon ve ek sefer', 'Yoğun dönem kapasitesi'],
    notary: ['Deniz Noteri', 'İki taraflı liman zaman çizelgesi, sürastarya ve mühürlü kayıt'],
    notary_verify: ['Mühür Doğrulama', 'Mühürlü liman kaydını cihazınızda hesap açmadan doğrulayın'],
    wait_killer: ['Bekleme Katili', 'Demirde beklemeyi ve yakıtı azaltan varış hızı penceresi'],
    negotiation_room: ['İki Taraf, Tek Oda', 'Özel sınırlarla ikili teklif odası ve ortak onay mührü'],
    executive_finance: ['Yönetim ve finans', 'Kâr, nakit ve yatırım'],
    commercial_class: ['Satış, fiyat ve altı kanal', 'Tarife, komisyon ve doluluk'],
    finance_cash: ['52 haftalık nakit akışı', 'Tahsilat vadeleri ve kasa'],
    fleet_investment: ['Filo yatırımı ve dönüşüm', 'Yenileme ve geri dönüş süresi'],
    network_strategy: ['Hat ağı ve filo stratejisi', 'Boş hatların keşfi'],
    executive_report: ['Yönetici raporu ve kurul paketi', 'A4, Excel ve sunum sayfası'],
    market_watch: ['CAELUS Gazetesi', 'Piyasa, navlun ve haberler, sesli bülten'],
    company_team: ['Şirket ve ekip', 'Profil, roller, davet ve vitrin'],
    autonomous_wave2: ['Gün sonu ve toplantı', 'Plan tuttu mu, kim ne yapacak'],
    local_vault: ['Belgeler ve kasa', 'Cihazınızda mühürlü belgeler'],
    notebook: ['Bilgi defteri', 'Kaynaklı mevzuat ve belge araması'],
    assistant: ['CAELUS Çekirdek', 'Sorun, dinleyin, içine bakın'],
    gauges: ['Göstergeler', 'Köprüüstü göstergeleri yan panelde'],
    guided_demo: ['Üç dakikalık sunum', 'Uygulamayı baştan sona izleyin'],
    how_it_works: ['Nasıl çalışır', 'Hesapların kısa anlatımı'],
    data_status: ['Veri durumu', 'Hangi kaynak ne zaman güncellendi'],
    field_mode: ['Saha modu', 'Eldivenle kullanılan büyük düğmeler'],
    verification: ['Doğrulama ve yazılım envanteri', 'Son denetim sonuçları, imzalı SBOM'],
    exports: ['Dışa aktar ve pazarlama stüdyosu', 'A4, NATO DIANA veri odası, SBOM ve ticari stüdyo'],
    design_system: ['Tasarım sistemi', 'Renkler, yazı ve bileşenler'],
    settings: ['Ayarlar', 'Tema, ışık, birim, saat, para birimi, tanılama'],
  },
};

const en: FrameCopy = {
  places: { filo: 'Fleet', sefer: 'Voyage', cekirdek: 'Core', sirket: 'Company' },
  groups: { filo: 'Fleet', sefer: 'Voyage', cekirdek: 'CAELUS', sirket: 'Company' },
  placesAria: 'Main places',
  home: 'CAELUS, back to the sea',
  emergency: 'Emergency',
  search: 'Search',
  menu: 'Menu',
  close: 'Close',
  searchHint: 'A task, port, ship or question',
  shortcut: 'Ctrl K opens it from anywhere.',
  noHit: 'No screen has that name.',
  askCaelus: (q) => `Ask CAELUS: ${q}`,
  askCaelusSummary: 'The Core answers',
  searchAll: (q) => `Search ships and ports: ${q}`,
  searchAllSummary: 'Ships, ports, gauges and the vault',
  searchGroups: { screen: 'Screens', module: 'Gauges', port: 'Ports', vessel: 'Ships', action: 'Actions' },
  thisScreen: 'This screen',
  pin: (n) => `Pin ${n}`,
  unpin: (n) => `Unpin ${n}`,
  pinned: 'Pinned',
  lastSeen: 'Last visited',
  shipPage: 'Ship page',
  shipPapers: 'Certificates',
  shipRoute: 'Route',
  thisVoyage: 'This voyage',
  export: 'Export',
  actions: 'Actions',
  redaction: ['Redaction', 'Hides money and identity details'],
  board: ['Board mode', 'Large figures, results only'],
  bridgeNight: ['Bridge night', 'Red on black, large buttons'],
  language: 'Language',
  on: 'on',
  modesOn: (n) => `${n} on. Turn off`,
  screens: {
    fleet: ['Fleet Studio', 'Your ships, their 3D twins and papers'],
    class_fleet: ['Class, certificates and compliance', 'Survey calendar, CII and EU ETS'],
    crew_stcw: ['Crew and hours of rest', 'The 77-hour rule and watch planning'],
    world: ['Map and sea stage', 'The world, its ships and its sea'],
    worldmonitor: ['Straits and sea watch', 'Passages now and ships waiting'],
    voyage_start: ['Start a voyage', 'Ship, route, cargo, papers, agent'],
    globe: ['Route planner', 'Pick the departure and arrival ports'],
    route_alternatives: ['Route options', 'The short way, the way round, a closed strait'],
    fuel_emissions: ['Fuel and emissions', 'CII grade and carbon'],
    compare: ['Compare', 'Two ships or two ports side by side'],
    route_safety: ['Route and depth scenarios', 'Safety margin, speed and fuel'],
    emergency_cards: ['Emergency cards', 'Fire, man overboard, collision, pollution'],
    ports_authorities: ['Ports, agents and authorities', 'Who works there and which papers it asks for'],
    port_agents: ['Agencies and statement of facts', 'Who works at the port, how long the call took'],
    agents_competitors: ['Competitors and tariffs', 'Departure slots and tariff comparison'],
    operations_ports: ['Port operations and berth', 'Berth fit, ramp angle, turnaround'],
    manifests_commercial: ['Cargo, manifest and port call', 'The voyage’s cargo, papers and steps'],
    marketplace: ['Port call market', 'Ask for quotes, agents compete'],
    correspondence: ['Inbox and translation', 'What the letter wants, with a reply ready'],
    deck_logbook: ['Deck logbook', 'Written or spoken, works offline'],
    suppliers_legal: ['Suppliers, authorities and law', 'Quote scoring and sanctions screening'],
    port_dossier: ['Port call dossier', 'FAL forms 1–7 and one ZIP'],
    season_calendar: ['Season and extra sailings', 'Peak season capacity'],
    notary: ['Port-call Notary', 'Two-sided port timeline, laytime and sealed record'],
    notary_verify: ['Verify Seal', 'Check a sealed port record on your device, no account needed'],
    wait_killer: ['Wait Killer', 'Arrival speed window to cut anchorage waiting and fuel'],
    negotiation_room: ['Two Sides, One Room', 'Bilateral offer room with private limits and shared seal'],
    executive_finance: ['Management and finance', 'Profit, cash and investment'],
    commercial_class: ['Sales, prices and six channels', 'Fares, commission and load'],
    finance_cash: ['52-week cash flow', 'Collection terms and cash in hand'],
    fleet_investment: ['Fleet investment and retrofit', 'Renewal and payback time'],
    network_strategy: ['Route network and fleet strategy', 'Finding unserved routes'],
    executive_report: ['Executive report and board pack', 'A4, Excel and a slide page'],
    market_watch: ['CAELUS Gazette', 'Market, freight and news, spoken bulletin'],
    company_team: ['Company and team', 'Profile, roles, invitations and showcase'],
    autonomous_wave2: ['End of day and meetings', 'Did the plan hold, who does what'],
    local_vault: ['Documents and vault', 'Papers sealed on your device'],
    notebook: ['Knowledge notebook', 'Search in cited rules and documents'],
    assistant: ['CAELUS Core', 'Ask, listen, look inside'],
    gauges: ['Gauges', 'Bridge gauges in the side panel'],
    guided_demo: ['Three-minute tour', 'See the app from start to end'],
    how_it_works: ['How it works', 'The calculations in short'],
    data_status: ['Data status', 'Which source was updated when'],
    field_mode: ['Field mode', 'Large buttons for gloved hands'],
    verification: ['Checks and software inventory', 'Latest check results, signed SBOM'],
    exports: ['Exports and marketing studio', 'A4, NATO DIANA data room, SBOM and commercial studio'],
    design_system: ['Design system', 'Colours, type and components'],
    settings: ['Settings', 'Theme, light, units, time, currency, diagnostics'],
  },
};

const el: FrameCopy = {
  places: { filo: 'Στόλος', sefer: 'Πλους', cekirdek: 'Πυρήνας', sirket: 'Εταιρεία' },
  groups: { filo: 'Στόλος', sefer: 'Πλους', cekirdek: 'CAELUS', sirket: 'Εταιρεία' },
  placesAria: 'Κύρια σημεία',
  home: 'CAELUS, πίσω στη θάλασσα',
  emergency: 'Ανάγκη',
  search: 'Εύρεση',
  menu: 'Μενού',
  close: 'Κλείσιμο',
  searchHint: 'Εργασία, λιμάνι, πλοίο ή ερώτηση',
  shortcut: 'Με Ctrl K ανοίγει από παντού.',
  noHit: 'Καμία οθόνη με αυτό το όνομα.',
  askCaelus: (q) => `Ρωτήστε τον CAELUS: ${q}`,
  askCaelusSummary: 'Απαντά ο Πυρήνας',
  searchAll: (q) => `Εύρεση σε πλοία και λιμάνια: ${q}`,
  searchAllSummary: 'Πλοία, λιμάνια, δείκτες και θησαυροφυλάκιο',
  searchGroups: { screen: 'Οθόνες', module: 'Δείκτες', port: 'Λιμένες', vessel: 'Πλοία', action: 'Ενέργειες' },
  thisScreen: 'Αυτή η οθόνη',
  pin: (n) => `Καρφίτσωμα: ${n}`,
  unpin: (n) => `Ξεκαρφίτσωμα: ${n}`,
  pinned: 'Καρφιτσωμένα',
  lastSeen: 'Τελευταίες επισκέψεις',
  shipPage: 'Σελίδα πλοίου',
  shipPapers: 'Πιστοποιητικά',
  shipRoute: 'Διαδρομή',
  thisVoyage: 'Αυτός ο πλους',
  export: 'Εξαγωγή',
  actions: 'Ενέργειες',
  redaction: ['Απόκρυψη', 'Κρύβει ποσά και στοιχεία ταυτότητας'],
  board: ['Λειτουργία συμβουλίου', 'Μεγάλοι αριθμοί, μόνο το αποτέλεσμα'],
  bridgeNight: ['Νύχτα γέφυρας', 'Κόκκινο σε μαύρο, μεγάλα κουμπιά'],
  language: 'Γλώσσα',
  on: 'ενεργό',
  modesOn: (n) => `${n}: ενεργό. Κλείσιμο`,
  screens: {
    fleet: ['Στούντιο Στόλου', 'Τα πλοία σας, τα 3D δίδυμα και τα έγγραφά τους'],
    class_fleet: ['Κλάση, πιστοποιητικά και συμμόρφωση', 'Επιθεωρήσεις, CII και ΣΕΔΕ ΕΕ'],
    crew_stcw: ['Πλήρωμα και ώρες ανάπαυσης', 'Κανόνας 77 ωρών και βάρδιες'],
    world: ['Χάρτης και θαλάσσια σκηνή', 'Ο κόσμος, τα πλοία και η θάλασσα'],
    worldmonitor: ['Στενά και επιτήρηση', 'Διελεύσεις τώρα και πλοία σε αναμονή'],
    voyage_start: ['Έναρξη πλου', 'Πλοίο, διαδρομή, φορτίο, έγγραφα, πράκτορας'],
    globe: ['Σχεδίαση διαδρομής', 'Επιλέξτε λιμένα αναχώρησης και άφιξης'],
    route_alternatives: ['Επιλογές διαδρομής', 'Ο σύντομος δρόμος, ο γύρος, ένα κλειστό στενό'],
    fuel_emissions: ['Καύσιμα και εκπομπές', 'Βαθμός CII και άνθρακας'],
    compare: ['Σύγκριση', 'Δύο πλοία ή δύο λιμάνια δίπλα δίπλα'],
    route_safety: ['Σενάρια διαδρομής και βάθους', 'Περιθώριο ασφαλείας, ταχύτητα και καύσιμα'],
    emergency_cards: ['Κάρτες έκτακτης ανάγκης', 'Φωτιά, άνθρωπος στη θάλασσα, σύγκρουση, ρύπανση'],
    ports_authorities: ['Λιμάνια, πράκτορες και αρχές', 'Ποιος εργάζεται εκεί και ποια έγγραφα ζητούνται'],
    port_agents: ['Πράκτορες και δήλωση γεγονότων', 'Ποιος εργάζεται στο λιμάνι, πόση ώρα κράτησε'],
    agents_competitors: ['Ανταγωνιστές και τιμολόγια', 'Ώρες αναχώρησης και σύγκριση τιμών'],
    operations_ports: ['Λιμενικές εργασίες και θέση', 'Καταλληλότητα θέσης, κλίση ράμπας, χρόνος'],
    manifests_commercial: ['Φορτίο, δηλωτικό και προσέγγιση', 'Φορτίο, έγγραφα και βήματα του πλου'],
    marketplace: ['Αγορά προσεγγίσεων', 'Ζητήστε προσφορές, οι πράκτορες ανταγωνίζονται'],
    correspondence: ['Εισερχόμενα και μετάφραση', 'Τι ζητά η επιστολή, με έτοιμη απάντηση'],
    deck_logbook: ['Ημερολόγιο γέφυρας', 'Γραπτά ή προφορικά, και εκτός σύνδεσης'],
    suppliers_legal: ['Προμηθευτές, αρχές και δίκαιο', 'Βαθμολόγηση προσφορών και έλεγχος κυρώσεων'],
    port_dossier: ['Φάκελος προσέγγισης', 'Έντυπα FAL 1–7 και ένα ZIP'],
    season_calendar: ['Σεζόν και έκτακτα δρομολόγια', 'Χωρητικότητα αιχμής'],
    notary: ['Ναυτικός Συμβολαιογράφος', 'Αμφίπλευρο χρονολόγιο προσέγγισης, σταλίες και σφραγισμένο αρχείο'],
    notary_verify: ['Έλεγχος Σφραγίδας', 'Επαλήθευση σφραγισμένου αρχείου στη συσκευή χωρίς λογαριασμό'],
    wait_killer: ['Μείωση Αναμονής', 'Παράθυρο ταχύτητας άφιξης για λιγότερη αναμονή και καύσιμα'],
    negotiation_room: ['Δύο Πλευρές, Ένας Χώρος', 'Διμερής αίθουσα προσφορών με ιδιωτικά όρια και κοινή σφραγίδα'],
    executive_finance: ['Διοίκηση και οικονομικά', 'Κέρδος, ταμείο και επενδύσεις'],
    commercial_class: ['Πωλήσεις, τιμές και έξι κανάλια', 'Ναύλοι, προμήθεια και πληρότητα'],
    finance_cash: ['Ταμειακή ροή 52 εβδομάδων', 'Προθεσμίες είσπραξης και ταμείο'],
    fleet_investment: ['Επένδυση και ανανέωση στόλου', 'Ανανέωση και χρόνος απόσβεσης'],
    network_strategy: ['Δίκτυο γραμμών και στρατηγική', 'Εύρεση ακάλυπτων γραμμών'],
    executive_report: ['Έκθεση διοίκησης και συμβουλίου', 'A4, Excel και σελίδα παρουσίασης'],
    market_watch: ['Εφημερίδα CAELUS', 'Αγορά, ναύλοι και νέα, ηχητικό δελτίο'],
    company_team: ['Εταιρεία και ομάδα', 'Προφίλ, ρόλοι, προσκλήσεις και βιτρίνα'],
    autonomous_wave2: ['Τέλος ημέρας και συσκέψεις', 'Τηρήθηκε το πλάνο, ποιος κάνει τι'],
    local_vault: ['Έγγραφα και θησαυροφυλάκιο', 'Σφραγισμένα έγγραφα στη συσκευή σας'],
    notebook: ['Σημειωματάριο γνώσης', 'Αναζήτηση σε κανόνες και έγγραφα με πηγή'],
    assistant: ['Πυρήνας CAELUS', 'Ρωτήστε, ακούστε, δείτε μέσα'],
    gauges: ['Δείκτες', 'Δείκτες γέφυρας στο πλαϊνό πλαίσιο'],
    guided_demo: ['Παρουσίαση τριών λεπτών', 'Δείτε την εφαρμογή από την αρχή ως το τέλος'],
    how_it_works: ['Πώς λειτουργεί', 'Οι υπολογισμοί με λίγα λόγια'],
    data_status: ['Κατάσταση δεδομένων', 'Ποια πηγή ενημερώθηκε πότε'],
    field_mode: ['Λειτουργία πεδίου', 'Μεγάλα κουμπιά για χέρια με γάντια'],
    verification: ['Έλεγχοι και απογραφή λογισμικού', 'Τελευταίοι έλεγχοι, υπογεγραμμένο SBOM'],
    exports: ['Εξαγωγές και εμπορικό στούντιο', 'A4, αίθουσα δεδομένων NATO DIANA, SBOM και εμπορικό στούντιο'],
    design_system: ['Σύστημα σχεδίασης', 'Χρώματα, γράμματα και στοιχεία'],
    settings: ['Ρυθμίσεις', 'Θέμα, φως, μονάδες, ώρα, νόμισμα, διαγνωστικά'],
  },
};

const fr: FrameCopy = {
  places: { filo: 'Flotte', sefer: 'Voyage', cekirdek: 'Noyau', sirket: 'Société' },
  groups: { filo: 'Flotte', sefer: 'Voyage', cekirdek: 'CAELUS', sirket: 'Société' },
  placesAria: 'Lieux principaux',
  home: 'CAELUS, retour à la mer',
  emergency: 'Urgence',
  search: 'Chercher',
  menu: 'Menu',
  close: 'Fermer',
  searchHint: 'Une tâche, un port, un navire ou une question',
  shortcut: 'Ctrl K l’ouvre de partout.',
  noHit: 'Aucun écran ne porte ce nom.',
  askCaelus: (q) => `Demander à CAELUS : ${q}`,
  askCaelusSummary: 'Le Noyau répond',
  searchAll: (q) => `Chercher navires et ports : ${q}`,
  searchAllSummary: 'Navires, ports, indicateurs et coffre',
  searchGroups: { screen: 'Écrans', module: 'Indicateurs', port: 'Ports', vessel: 'Navires', action: 'Actions' },
  thisScreen: 'Cet écran',
  pin: (n) => `Épingler : ${n}`,
  unpin: (n) => `Désépingler : ${n}`,
  pinned: 'Épinglés',
  lastSeen: 'Dernières visites',
  shipPage: 'Page du navire',
  shipPapers: 'Certificats',
  shipRoute: 'Route',
  thisVoyage: 'Ce voyage',
  export: 'Exporter',
  actions: 'Actions',
  redaction: ['Masquage', 'Cache les montants et les identités'],
  board: ['Mode conseil', 'Grands chiffres, résultats seuls'],
  bridgeNight: ['Nuit passerelle', 'Rouge sur noir, grandes touches'],
  language: 'Langue',
  on: 'activé',
  modesOn: (n) => `${n} : activé. Désactiver`,
  screens: {
    fleet: ['Studio Flotte', 'Vos navires, leurs jumeaux 3D et leurs papiers'],
    class_fleet: ['Classe, certificats et conformité', 'Visites, CII et SEQE de l’UE'],
    crew_stcw: ['Équipage et heures de repos', 'Règle des 77 heures et quarts'],
    world: ['Carte et scène maritime', 'Le monde, ses navires et sa mer'],
    worldmonitor: ['Détroits et veille', 'Passages en cours et navires en attente'],
    voyage_start: ['Lancer un voyage', 'Navire, route, cargaison, papiers, agent'],
    globe: ['Planificateur de route', 'Choisissez les ports de départ et d’arrivée'],
    route_alternatives: ['Options de route', 'La voie courte, le détour, un détroit fermé'],
    fuel_emissions: ['Carburant et émissions', 'Note CII et carbone'],
    compare: ['Comparer', 'Deux navires ou deux ports côte à côte'],
    route_safety: ['Scénarios de route et de fond', 'Marge de sécurité, vitesse et carburant'],
    emergency_cards: ['Fiches d’urgence', 'Incendie, homme à la mer, abordage, pollution'],
    ports_authorities: ['Ports, agents et autorités', 'Qui y travaille et quels papiers sont demandés'],
    port_agents: ['Agences et relevé des faits', 'Qui travaille au port, combien a duré l’escale'],
    agents_competitors: ['Concurrents et tarifs', 'Créneaux de départ et comparaison des tarifs'],
    operations_ports: ['Opérations portuaires et quai', 'Compatibilité du quai, rampe, escale'],
    manifests_commercial: ['Cargaison, manifeste et escale', 'Cargaison, papiers et étapes du voyage'],
    marketplace: ['Marché des escales', 'Demandez des devis, les agents se font concurrence'],
    correspondence: ['Boîte de réception et traduction', 'Ce que veut la lettre, réponse prête'],
    deck_logbook: ['Journal de bord', 'Écrit ou parlé, même hors ligne'],
    suppliers_legal: ['Fournisseurs, autorités et droit', 'Notation des devis et contrôle des sanctions'],
    port_dossier: ['Dossier d’escale', 'Formulaires FAL 1–7 et un seul ZIP'],
    season_calendar: ['Saison et traversées en plus', 'Capacité en haute saison'],
    notary: ['Notaire d’escale', 'Chronologie portuaire bilatérale, surestaries et acte scellé'],
    notary_verify: ['Vérification de sceau', 'Contrôlez un acte d’escale scellé sur votre appareil, sans compte'],
    wait_killer: ['Réducteur d’attente', 'Fenêtre de vitesse d’arrivée pour réduire attente au mouillage et carburant'],
    negotiation_room: ['Deux camps, une salle', 'Salle d’offres bilatérale avec limites privées et sceau commun'],
    executive_finance: ['Direction et finances', 'Bénéfice, trésorerie et investissement'],
    commercial_class: ['Ventes, prix et six canaux', 'Tarifs, commission et remplissage'],
    finance_cash: ['Trésorerie sur 52 semaines', 'Délais d’encaissement et caisse'],
    fleet_investment: ['Investissement et rénovation', 'Renouvellement et temps de retour'],
    network_strategy: ['Réseau de lignes et stratégie', 'Repérer les lignes non desservies'],
    executive_report: ['Rapport de direction et conseil', 'A4, Excel et page de présentation'],
    market_watch: ['Gazette CAELUS', 'Marché, fret et nouvelles, bulletin parlé'],
    company_team: ['Société et équipe', 'Profil, rôles, invitations et vitrine'],
    autonomous_wave2: ['Fin de journée et réunions', 'Le plan a-t-il tenu, qui fait quoi'],
    local_vault: ['Documents et coffre', 'Papiers scellés sur votre appareil'],
    notebook: ['Carnet de connaissances', 'Recherche dans les règles et documents cités'],
    assistant: ['Noyau CAELUS', 'Demandez, écoutez, regardez à l’intérieur'],
    gauges: ['Indicateurs', 'Indicateurs de passerelle dans le volet'],
    guided_demo: ['Visite en trois minutes', 'L’application du début à la fin'],
    how_it_works: ['Comment ça marche', 'Les calculs en bref'],
    data_status: ['État des données', 'Quelle source, mise à jour quand'],
    field_mode: ['Mode terrain', 'Grandes touches pour mains gantées'],
    verification: ['Contrôles et inventaire logiciel', 'Derniers contrôles, SBOM signé'],
    exports: ['Exports et studio marketing', 'A4, salle de données NATO DIANA, SBOM et studio commercial'],
    design_system: ['Système de design', 'Couleurs, typographie et composants'],
    settings: ['Paramètres', 'Thème, lumière, unités, heure, devise, diagnostic'],
  },
};

export const FRAME_COPY: Record<CaelusLocale, FrameCopy> = { tr, en, el, fr };

const EXTRA_FRAME_LOADERS: Record<ExtraLocale, () => Promise<{ frameCopy: FrameCopy }>> = {
  es: () => import('../../i18n/extra/frame/es'),
  de: () => import('../../i18n/extra/frame/de'),
  it: () => import('../../i18n/extra/frame/it'),
  pl: () => import('../../i18n/extra/frame/pl'),
  nb: () => import('../../i18n/extra/frame/nb'),
  hr: () => import('../../i18n/extra/frame/hr'),
  ru: () => import('../../i18n/extra/frame/ru'),
  uk: () => import('../../i18n/extra/frame/uk'),
  zh: () => import('../../i18n/extra/frame/zh'),
  ar: () => import('../../i18n/extra/frame/ar'),
};

const EXTRA_FRAME_CACHE: Partial<Record<ExtraLocale, FrameCopy>> = {};
const PENDING_FRAME_LOADS = new Map<ExtraLocale, Promise<FrameCopy>>();

/** Loads the horizon frame copy for any of the 14 UI languages; extra languages load on demand. */
export async function loadFrameCopy(locale: UiLocale): Promise<FrameCopy> {
  if (!isExtraLocale(locale)) return FRAME_COPY[locale] ?? FRAME_COPY.en;
  const cached = EXTRA_FRAME_CACHE[locale];
  if (cached) return cached;
  const pending = PENDING_FRAME_LOADS.get(locale);
  if (pending) return pending;
  const task = EXTRA_FRAME_LOADERS[locale]()
    .then((mod) => {
      EXTRA_FRAME_CACHE[locale] = mod.frameCopy;
      return mod.frameCopy;
    })
    .catch(() => FRAME_COPY.en)
    .finally(() => {
      PENDING_FRAME_LOADS.delete(locale);
    });
  PENDING_FRAME_LOADS.set(locale, task);
  return task;
}

/** Synchronous lookup: returns the loaded copy for `locale`, falling back to English while an extra chunk loads. */
export function getFrameCopy(locale: UiLocale): FrameCopy {
  if (!isExtraLocale(locale)) return FRAME_COPY[locale] ?? FRAME_COPY.en;
  return EXTRA_FRAME_CACHE[locale] ?? FRAME_COPY.en;
}

/** React hook returning the horizon frame copy for the active UI language (lazy-loading extra languages). */
export function useFrameCopy(): FrameCopy {
  const { uiLocale } = useI18n();
  const [copy, setCopy] = useState<FrameCopy>(() => getFrameCopy(uiLocale));

  useEffect(() => {
    let active = true;
    const immediate = getFrameCopy(uiLocale);
    setCopy(immediate);
    if (isExtraLocale(uiLocale) && !EXTRA_FRAME_CACHE[uiLocale]) {
      void loadFrameCopy(uiLocale).then((loaded) => {
        if (active) setCopy(loaded);
      });
    }
    return () => {
      active = false;
    };
  }, [uiLocale]);

  return copy;
}
