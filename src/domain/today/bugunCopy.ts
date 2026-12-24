import type { CaelusLocale } from '../../i18n';
import type { MenuPersonaId } from '../navigation/menuModel';

export interface BugunLocaleCopy {
  readonly kicker: string;
  readonly questionTitle: string;
  readonly roleLensAria: string;
  readonly roleShortSubtitle: Record<MenuPersonaId, string>;
  readonly roleMetricTitles: Record<MenuPersonaId, readonly [string, string, string]>;
  readonly noData: string;
  readonly noShipSelected: string;
  readonly noActiveRoute: string;
  readonly morningBriefTitle: string;
  readonly morningBriefCachedBadge: string;
  readonly morningBriefLiveBadge: string;
  readonly morningBriefDeterministicBadge: string;
  readonly morningBriefQuotaFallbackNote: string;
  readonly morningBriefLoading: string;
  readonly speakStart: string;
  readonly speakStop: string;
  readonly speakUnsupported: string;
  readonly speakAria: string;
  readonly evidenceShow: string;
  readonly evidenceHide: string;
  readonly evidenceRuleLabel: string;
  readonly evidenceSourceLabel: string;
  readonly evidenceObservedLabel: string;
  readonly severityLabels: Record<'critical' | 'warning' | 'action', string>;
  readonly calmHeadline: string;
  readonly calmReason: string;
  readonly calmCtaByRole: Record<MenuPersonaId, string>;
  readonly actionReviewCert: string;
  readonly actionCheckPortWeather: string;
  readonly actionOpenStraits: string;
  readonly actionOpenVoyage: string;
  readonly actionReviewDocs: string;
  readonly certExpiresInDays: (ship: string, certTitle: string, days: number) => string;
  readonly certExpiredDaysAgo: (ship: string, certTitle: string, days: number) => string;
  readonly certReasonExpiry: (expiryIso: string, issuer: string | null) => string;
  /** What was not measured is null and is said to be unknown. */
  readonly weatherBreachHeadline: (portName: string, windKn: number | null, waveM: number | null) => string;
  readonly weatherBreachReason: (rules: string) => string;
  readonly straitQueueHeadline: (straitName: string, queueCount: number) => string;
  readonly straitQueueReason: (inTransit: number) => string;
  readonly watchNavWarnHeadline: (portId: string, count: number) => string;
  readonly watchNavWarnReason: string;
  readonly watchConflictHeadline: (subject: string) => string;
  readonly watchConflictReason: string;
  readonly watchRegHeadline: (subject: string) => string;
  readonly watchRegReason: string;
  readonly openVoyageHeadline: (originName: string, destName: string) => string;
  readonly openVoyageReason: (stepLabel: string) => string;
  readonly openDocsHeadline: (count: number) => string;
  readonly openDocsReason: string;
  readonly briefGreeting: string;
  readonly briefNoAlerts: string;
  readonly briefTopPrefix: string;
  readonly briefWeatherClause: (summary: string) => string;
  readonly briefRoleFocus: Record<MenuPersonaId, string>;
  readonly speechLang: string;
}

export const BUGUN_COPY_BY_LOCALE: Record<CaelusLocale, BugunLocaleCopy> = {
  tr: {
    kicker: 'BUGÜN · CAELUS ÇEKİRDEK',
    questionTitle: 'Bugün ne yapmalıyım?',
    roleLensAria: 'Bugün ekranı rol seçimi',
    roleShortSubtitle: {
      captain: 'Kendi gemin, aktif rota, deniz havası ve boğaz güvenliği',
      fleet_manager: 'Filo hazırlığı, sertifika bitişleri ve yaklaşan varışlar',
      finance: 'Sefer ekonomisi, demoraj takibi ve açık masraf/belgeler',
      agent: 'Gelen gemiler, liman giriş evrakları ve rıhtım pencereleri',
    },
    roleMetricTitles: {
      captain: ['Aktif gemi', 'Rota / Açık sefer', 'Deniz havası'],
      fleet_manager: ['Filo hazırlığı', 'Süresi yaklaşan sertifika', 'Açık varış / sefer'],
      finance: ['Sefer net tahmini', 'Açık sefer / laytime', 'Açık belge / DA'],
      agent: ['Gelen sefer / çağrı', 'Boğaz geçiş & sıra', 'Liman / hava uyarısı'],
    },
    noData: 'Veri yok',
    noShipSelected: 'Seçili gemi yok',
    noActiveRoute: 'Seçili rota yok',
    morningBriefTitle: 'Sabah Özeti · CAELUS Çekirdek',
    morningBriefCachedBadge: 'Günlük önbellek (1×/gün)',
    morningBriefLiveBadge: 'Canlı üretim',
    morningBriefDeterministicBadge: 'Deterministik özet',
    morningBriefQuotaFallbackNote: 'Günlük yapay zekâ kotası korundu; gerçek verilerden deterministik özet üretildi.',
    morningBriefLoading: 'Günlük özet hazırlanıyor...',
    speakStart: 'Dinle',
    speakStop: 'Durdur',
    speakUnsupported: 'Tarayıcı seslendirme desteklemiyor',
    speakAria: 'Sabah özetini tarayıcı sesiyle dinle veya durdur',
    evidenceShow: 'Kanıt',
    evidenceHide: 'Kanıtı gizle',
    evidenceRuleLabel: 'Kural',
    evidenceSourceLabel: 'Kaynak',
    evidenceObservedLabel: 'Zaman',
    severityLabels: {
      critical: 'KRİTİK',
      warning: 'UYARI',
      action: 'SIRADAKİ ADIM',
    },
    calmHeadline: 'Şu an kritik uyarı yok',
    calmReason: 'İzlenen filo, sertifika, hava ve boğaz akışlarında eşiği aşan bir durum algılanmadı.',
    calmCtaByRole: {
      captain: 'Rota ve hava kontrolü aç',
      fleet_manager: 'Filoya gemi veya sertifika ekle',
      finance: 'Finans ve sefer hesabını aç',
      agent: 'Liman ve acente ekranını aç',
    },
    actionReviewCert: 'Sertifikayı incele',
    actionCheckPortWeather: 'Liman girişini kontrol et',
    actionOpenStraits: 'Boğaz trafiğini aç',
    actionOpenVoyage: 'Seferi aç',
    actionReviewDocs: 'Belgeleri aç',
    certExpiresInDays: (ship, certTitle, days) => `${ship}: ${certTitle} ${days} gün içinde doluyor`,
    certExpiredDaysAgo: (ship, certTitle, days) => `${ship}: ${certTitle} süresi ${days} gün önce doldu`,
    certReasonExpiry: (expiryIso, issuer) =>
      issuer ? `Bitiş: ${expiryIso} · Düzenleyen: ${issuer} (liman girişi için geçerli olmalı)` : `Bitiş: ${expiryIso} (liman girişi ve PSC denetimi için yenilenmeli)`,
    weatherBreachHeadline: (portName, windKn, waveM) =>
      `${portName}: rüzgâr ${windKn === null ? 'bilinmiyor' : `${windKn.toFixed(0)} kn`}, dalga ${waveM === null ? 'bilinmiyor' : `${waveM.toFixed(1)} m`} — yanaşma penceresini kontrol et`,
    weatherBreachReason: (rules) => `Durum motoru hava/yanaşma eşiği uyarısı (${rules}).`,
    straitQueueHeadline: (straitName, queueCount) => `${straitName}: ${queueCount} gemi sırada bekliyor`,
    straitQueueReason: (inTransit) => `Canlı AIS akışında ${inTransit} gemi geçişte; geçiş penceresi planlaması gerekir.`,
    watchNavWarnHeadline: (portId, count) => `${portId}: ${count} aktif seyir uyarısı (NAVAREA)`,
    watchNavWarnReason: 'Gözcü ajanı liman çevresinde güncel seyir ikazı tespit etti.',
    watchConflictHeadline: (subject) => `${subject}: kaynaklar arası veri çelişkisi`,
    watchConflictReason: 'İki bağımsız kaynak farklı değer bildirdi; karar öncesi kanıtı doğrula.',
    watchRegHeadline: (subject) => `${subject}: mevzuat / kural güncellemesi`,
    watchRegReason: 'Gözcü ajanı bu yetki bölgesinde yeni mevzuat olayı kaydetti.',
    openVoyageHeadline: (originName, destName) => `${originName} → ${destName} açık sefer`,
    openVoyageReason: (stepLabel) => `Sıradaki operasyon adımı: ${stepLabel}.`,
    openDocsHeadline: (count) => `${count} açık belge / manifesto bekliyor`,
    openDocsReason: 'Gelen belge işleri henüz kapatılmadı; liman çağrısı öncesi doğrula.',
    briefGreeting: 'Günaydın.',
    briefNoAlerts: 'Şu an eşiği aşan kritik bir uyarı görünmüyor.',
    briefTopPrefix: 'Öncelikli gündem:',
    briefWeatherClause: (summary) => `Ölçülen deniz havası: ${summary}.`,
    briefRoleFocus: {
      captain: 'Kaptan görünümü aktif gemi, rota ve deniz havasını öne çıkarıyor.',
      fleet_manager: 'Filo görünümü sertifika bitişlerini ve yaklaşan seferleri sıralıyor.',
      finance: 'Finans görünümü açık sefer ekonomisini ve bekleyen evrakları öne çıkarıyor.',
      agent: 'Acente görünümü gelen seferleri ve liman giriş koşullarını öne çıkarıyor.',
    },
    speechLang: 'tr-TR',
  },
  en: {
    kicker: 'TODAY · CAELUS CORE',
    questionTitle: 'What needs my attention today?',
    roleLensAria: 'Today screen role selection',
    roleShortSubtitle: {
      captain: 'Own ship, active route, marine weather and strait clearance',
      fleet_manager: 'Fleet readiness, certificate expiries and upcoming arrivals',
      finance: 'Voyage economics, demurrage watch and open DAs/documents',
      agent: 'Arriving ships, port-entry clearances and berthing windows',
    },
    roleMetricTitles: {
      captain: ['Active ship', 'Route / Open voyages', 'Marine weather'],
      fleet_manager: ['Fleet readiness', 'Expiring certificates', 'Open arrivals / voyages'],
      finance: ['Voyage net estimate', 'Open voyages / laytime', 'Open docs / DAs'],
      agent: ['Arriving voyages', 'Strait transit & queue', 'Port / weather alerts'],
    },
    noData: 'No data',
    noShipSelected: 'No ship selected',
    noActiveRoute: 'No active route',
    morningBriefTitle: 'Morning Brief · CAELUS Core',
    morningBriefCachedBadge: 'Cached today (1x/day)',
    morningBriefLiveBadge: 'Generated today',
    morningBriefDeterministicBadge: 'Deterministic brief',
    morningBriefQuotaFallbackNote: 'Daily AI neuron quota preserved; brief built deterministically from live facts.',
    morningBriefLoading: 'Preparing daily brief...',
    speakStart: 'Listen',
    speakStop: 'Stop',
    speakUnsupported: 'Browser speech unavailable',
    speakAria: 'Listen to or stop the morning brief via browser speech',
    evidenceShow: 'Evidence',
    evidenceHide: 'Hide evidence',
    evidenceRuleLabel: 'Rule',
    evidenceSourceLabel: 'Source',
    evidenceObservedLabel: 'Observed',
    severityLabels: {
      critical: 'CRITICAL',
      warning: 'WARNING',
      action: 'NEXT STEP',
    },
    calmHeadline: 'No active alerts right now',
    calmReason: 'No threshold breaches detected across your tracked fleet, certificates, weather, or strait feeds.',
    calmCtaByRole: {
      captain: 'Check route and marine weather',
      fleet_manager: 'Add a ship or certificate to fleet',
      finance: 'Open finance and voyage summary',
      agent: 'Open port calls and agents',
    },
    actionReviewCert: 'Review certificate',
    actionCheckPortWeather: 'Check port entry',
    actionOpenStraits: 'Open strait traffic',
    actionOpenVoyage: 'Open voyage',
    actionReviewDocs: 'Review documents',
    certExpiresInDays: (ship, certTitle, days) => `${ship}: ${certTitle} expires in ${days} days`,
    certExpiredDaysAgo: (ship, certTitle, days) => `${ship}: ${certTitle} expired ${days} days ago`,
    certReasonExpiry: (expiryIso, issuer) =>
      issuer ? `Expiry: ${expiryIso} · Issuer: ${issuer} (required valid for port entry)` : `Expiry: ${expiryIso} (renew before port entry and PSC inspection)`,
    weatherBreachHeadline: (portName, windKn, waveM) =>
      `${portName}: wind ${windKn === null ? 'unknown' : `${windKn.toFixed(0)} kn`}, wave ${waveM === null ? 'unknown' : `${waveM.toFixed(1)} m`} — check berthing window`,
    weatherBreachReason: (rules) => `Situation engine weather/berthing threshold flagged (${rules}).`,
    straitQueueHeadline: (straitName, queueCount) => `${straitName}: ${queueCount} vessels queued`,
    straitQueueReason: (inTransit) => `Live AIS reports ${inTransit} vessels in transit; review transit window.`,
    watchNavWarnHeadline: (portId, count) => `${portId}: ${count} active navigational warnings (NAVAREA)`,
    watchNavWarnReason: 'Watch agent detected active navigational warnings near this port.',
    watchConflictHeadline: (subject) => `${subject}: multi-source data conflict`,
    watchConflictReason: 'Independent sources disagree; inspect evidence before deciding.',
    watchRegHeadline: (subject) => `${subject}: regulatory update recorded`,
    watchRegReason: 'Watch agent logged a new regulatory event for this jurisdiction.',
    openVoyageHeadline: (originName, destName) => `${originName} → ${destName} open voyage`,
    openVoyageReason: (stepLabel) => `Next operational step: ${stepLabel}.`,
    openDocsHeadline: (count) => `${count} open documents / manifests pending`,
    openDocsReason: 'Pending document jobs require review before port clearance.',
    briefGreeting: 'Good morning.',
    briefNoAlerts: 'No critical threshold alerts are active right now.',
    briefTopPrefix: 'Top priority:',
    briefWeatherClause: (summary) => `Measured marine weather: ${summary}.`,
    briefRoleFocus: {
      captain: 'Captain view highlights your active vessel, route and sea state.',
      fleet_manager: 'Fleet view prioritizes certificate expiries and active voyages.',
      finance: 'Finance view prioritizes voyage economics and open disbursement documents.',
      agent: 'Agent view highlights arriving vessels and port-entry readiness.',
    },
    speechLang: 'en-US',
  },
  el: {
    kicker: 'ΣΗΜΕΡΑ · ΠΥΡΗΝΑΣ CAELUS',
    questionTitle: 'Τι χρειάζεται την προσοχή μου σήμερα;',
    roleLensAria: 'Επιλογή ρόλου για την αρχική Σήμερα',
    roleShortSubtitle: {
      captain: 'Πλοίο, ενεργή διαδρομή, θαλάσσιος καιρός και διέλευση στενών',
      fleet_manager: 'Ετοιμότητα στόλου, λήξεις πιστοποιητικών και αφίξεις',
      finance: 'Οικονομικά ταξιδιού, επισταλίες και ανοιχτά έγγραφα/DA',
      agent: 'Αφικνούμενα πλοία, απαιτήσεις εισόδου λιμένα και θέσεις πρόσδεσης',
    },
    roleMetricTitles: {
      captain: ['Ενεργό πλοίο', 'Διαδρομή / Ανοιχτά ταξίδια', 'Θαλάσσιος καιρός'],
      fleet_manager: ['Ετοιμότητα στόλου', 'Πιστοποιητικά προς λήξη', 'Ανοιχτές αφίξεις'],
      finance: ['Καθαρή εκτίμηση ταξιδιού', 'Ανοιχτά ταξίδια / laytime', 'Ανοιχτά έγγραφα / DA'],
      agent: ['Αφικνούμενα ταξίδια', 'Διέλευση & ουρά στενών', 'Ειδοποιήσεις λιμένα'],
    },
    noData: 'Χωρίς δεδομένα',
    noShipSelected: 'Κανένα επιλεγμένο πλοίο',
    noActiveRoute: 'Καμία ενεργή διαδρομή',
    morningBriefTitle: 'Πρωινή Σύνοψη · Πυρήνας CAELUS',
    morningBriefCachedBadge: 'Ημερήσια μνήμη (1×/ημέρα)',
    morningBriefLiveBadge: 'Σημερινή παραγωγή',
    morningBriefDeterministicBadge: 'Ντετερμινιστική σύνοψη',
    morningBriefQuotaFallbackNote: 'Διατηρήθηκε το ημερήσιο όριο AI· η σύνοψη συντέθηκε ντετερμινιστικά από πραγματικά δεδομένα.',
    morningBriefLoading: 'Προετοιμασία πρωινής σύνοψης...',
    speakStart: 'Ακρόαση',
    speakStop: 'Διακοπή',
    speakUnsupported: 'Η φωνητική ανάγνωση δεν υποστηρίζεται',
    speakAria: 'Ακρόαση ή διακοπή πρωινής σύνοψης μέσω προγράμματος περιήγησης',
    evidenceShow: 'Τεκμήρια',
    evidenceHide: 'Απόκρυψη τεκμηρίων',
    evidenceRuleLabel: 'Κανόνας',
    evidenceSourceLabel: 'Πηγή',
    evidenceObservedLabel: 'Χρόνος',
    severityLabels: {
      critical: 'ΚΡΙΣΙΜΟ',
      warning: 'ΠΡΟΕΙΔΟΠΟΙΗΣΗ',
      action: 'ΕΠΟΜΕΝΟ ΒΗΜΑ',
    },
    calmHeadline: 'Καμία ενεργή ειδοποίηση τώρα',
    calmReason: 'Δεν εντοπίστηκαν υπερβάσεις ορίων σε στόλο, πιστοποιητικά, καιρό ή στενά.',
    calmCtaByRole: {
      captain: 'Έλεγχος διαδρομής και καιρού',
      fleet_manager: 'Προσθήκη πλοίου ή πιστοποιητικού',
      finance: 'Άνοιγμα οικονομικών ταξιδιού',
      agent: 'Άνοιγμα λιμένων και πρακτόρων',
    },
    actionReviewCert: 'Έλεγχος πιστοποιητικού',
    actionCheckPortWeather: 'Έλεγχος εισόδου λιμένα',
    actionOpenStraits: 'Κίνηση στενών',
    actionOpenVoyage: 'Άνοιγμα ταξιδιού',
    actionReviewDocs: 'Έλεγχος εγγράφων',
    certExpiresInDays: (ship, certTitle, days) => `${ship}: ${certTitle} λήγει σε ${days} ημέρες`,
    certExpiredDaysAgo: (ship, certTitle, days) => `${ship}: ${certTitle} έληξε πριν από ${days} ημέρες`,
    certReasonExpiry: (expiryIso, issuer) =>
      issuer ? `Λήξη: ${expiryIso} · Εκδότης: ${issuer}` : `Λήξη: ${expiryIso} (απαιτείται ανανέωση πριν τον κατάπλου)`,
    weatherBreachHeadline: (portName, windKn, waveM) =>
      `${portName}: άνεμος ${windKn === null ? 'άγνωστος' : `${windKn.toFixed(0)} kn`}, κύμα ${waveM === null ? 'άγνωστο' : `${waveM.toFixed(1)} m`} — έλεγχος πρόσδεσης`,
    weatherBreachReason: (rules) => `Υπέρβαση ορίου καιρού/πρόσδεσης μηχανής κατάστασης (${rules}).`,
    straitQueueHeadline: (straitName, queueCount) => `${straitName}: ${queueCount} πλοία σε αναμονή`,
    straitQueueReason: (inTransit) => `Ζωντανό AIS: ${inTransit} πλοία σε διέλευση.`,
    watchNavWarnHeadline: (portId, count) => `${portId}: ${count} ενεργές αγγελίες ναυτιλομένων (NAVAREA)`,
    watchNavWarnReason: 'Ο πράκτορας επιτήρησης εντόπισε ενεργές προειδοποιήσεις.',
    watchConflictHeadline: (subject) => `${subject}: σύγκρουση δεδομένων πηγών`,
    watchConflictReason: 'Ανεξάρτητες πηγές διαφωνούν· επαληθεύστε τα τεκμήρια.',
    watchRegHeadline: (subject) => `${subject}: ενημέρωση κανονισμού`,
    watchRegReason: 'Καταγράφηκε νέα κανονιστική μεταβολή.',
    openVoyageHeadline: (originName, destName) => `${originName} → ${destName} ανοιχτό ταξίδι`,
    openVoyageReason: (stepLabel) => `Επόμενο βήμα: ${stepLabel}.`,
    openDocsHeadline: (count) => `${count} εκκρεμή έγγραφα / δηλωτικά`,
    openDocsReason: 'Απαιτείται έλεγχος εγγράφων πριν τον κατάπλου.',
    briefGreeting: 'Καλημέρα.',
    briefNoAlerts: 'Δεν υπάρχουν κρίσιμες ειδοποιήσεις αυτή τη στιγμή.',
    briefTopPrefix: 'Κύρια προτεραιότητα:',
    briefWeatherClause: (summary) => `Θαλάσσιος καιρός: ${summary}.`,
    briefRoleFocus: {
      captain: 'Η προβολή πλοιάρχου προβάλλει το πλοίο, τη διαδρομή και τον καιρό.',
      fleet_manager: 'Η προβολή στόλου προβάλλει πιστοποιητικά και ενεργά ταξίδια.',
      finance: 'Η προβολή οικονομικών προβάλλει εκτιμήσεις και ανοιχτά έγγραφα.',
      agent: 'Η προβολή πράκτορα προβάλλει αφικνούμενα πλοία και ετοιμότητα λιμένα.',
    },
    speechLang: 'el-GR',
  },
  fr: {
    kicker: 'AUJOURD’HUI · NOYAU CAELUS',
    questionTitle: 'Que dois-je traiter aujourd’hui ?',
    roleLensAria: 'Choix du rôle pour la vue Aujourd’hui',
    roleShortSubtitle: {
      captain: 'Navire actif, route, météo marine et passage des détroits',
      fleet_manager: 'Disponibilité flotte, échéances certificats et arrivées',
      finance: 'Économie de voyage, surestaries et dossiers/DA ouverts',
      agent: 'Navires attendus, formalités portuaires et créneaux de quai',
    },
    roleMetricTitles: {
      captain: ['Navire actif', 'Route / Voyages ouverts', 'Météo marine'],
      fleet_manager: ['Disponibilité flotte', 'Certificats à échéance', 'Arrivées / voyages ouverts'],
      finance: ['Estimation nette voyage', 'Voyages / planche', 'Documents / DA ouverts'],
      agent: ['Voyages attendus', 'Transit & attente détroits', 'Alertes port / météo'],
    },
    noData: 'Aucune donnée',
    noShipSelected: 'Aucun navire sélectionné',
    noActiveRoute: 'Aucune route active',
    morningBriefTitle: 'Synthèse Matinale · Noyau CAELUS',
    morningBriefCachedBadge: 'Cache du jour (1×/jour)',
    morningBriefLiveBadge: 'Générée aujourd’hui',
    morningBriefDeterministicBadge: 'Synthèse déterministe',
    morningBriefQuotaFallbackNote: 'Quota IA quotidien préservé ; synthèse construite de façon déterministe sur les faits réels.',
    morningBriefLoading: 'Préparation de la synthèse matinale...',
    speakStart: 'Écouter',
    speakStop: 'Arrêter',
    speakUnsupported: 'Synthèse vocale indisponible',
    speakAria: 'Écouter ou arrêter la synthèse matinale via le navigateur',
    evidenceShow: 'Preuve',
    evidenceHide: 'Masquer la preuve',
    evidenceRuleLabel: 'Règle',
    evidenceSourceLabel: 'Source',
    evidenceObservedLabel: 'Observé',
    severityLabels: {
      critical: 'CRITIQUE',
      warning: 'ALERTE',
      action: 'PROCHAINE ÉTAPE',
    },
    calmHeadline: 'Aucune alerte active',
    calmReason: 'Aucun franchissement de seuil détecté sur votre flotte, vos certificats, la météo ou les détroits.',
    calmCtaByRole: {
      captain: 'Vérifier la route et la météo',
      fleet_manager: 'Ajouter un navire ou un certificat',
      finance: 'Ouvrir les finances et voyages',
      agent: 'Ouvrir les escales et agents',
    },
    actionReviewCert: 'Vérifier le certificat',
    actionCheckPortWeather: 'Vérifier l’entrée au port',
    actionOpenStraits: 'Ouvrir le trafic détroits',
    actionOpenVoyage: 'Ouvrir le voyage',
    actionReviewDocs: 'Ouvrir les documents',
    certExpiresInDays: (ship, certTitle, days) => `${ship} : ${certTitle} expire dans ${days} jours`,
    certExpiredDaysAgo: (ship, certTitle, days) => `${ship} : ${certTitle} a expiré il y a ${days} jours`,
    certReasonExpiry: (expiryIso, issuer) =>
      issuer ? `Échéance : ${expiryIso} · Émetteur : ${issuer}` : `Échéance : ${expiryIso} (à renouveler avant escale)`,
    weatherBreachHeadline: (portName, windKn, waveM) =>
      `${portName} : vent ${windKn === null ? 'inconnu' : `${windKn.toFixed(0)} kn`}, houle ${waveM === null ? 'inconnue' : `${waveM.toFixed(1)} m`} — vérifier le créneau de quai`,
    weatherBreachReason: (rules) => `Seuil météo/accostage signalé par le moteur de situation (${rules}).`,
    straitQueueHeadline: (straitName, queueCount) => `${straitName} : ${queueCount} navires en attente`,
    straitQueueReason: (inTransit) => `AIS en direct : ${inTransit} navires en transit.`,
    watchNavWarnHeadline: (portId, count) => `${portId} : ${count} avis aux navigateurs actifs (NAVAREA)`,
    watchNavWarnReason: 'L’agent de veille signale des avertissements nautiques actifs.',
    watchConflictHeadline: (subject) => `${subject} : divergence entre sources`,
    watchConflictReason: 'Des sources indépendantes divergent ; vérifiez les preuves.',
    watchRegHeadline: (subject) => `${subject} : mise à jour réglementaire`,
    watchRegReason: 'Un changement réglementaire a été enregistré pour cette juridiction.',
    openVoyageHeadline: (originName, destName) => `Voyage ouvert ${originName} → ${destName}`,
    openVoyageReason: (stepLabel) => `Prochaine étape : ${stepLabel}.`,
    openDocsHeadline: (count) => `${count} documents / manifestes ouverts`,
    openDocsReason: 'Des documents en attente doivent être validés avant l’escale.',
    briefGreeting: 'Bonjour.',
    briefNoAlerts: 'Aucune alerte critique n’est active pour le moment.',
    briefTopPrefix: 'Priorité du jour :',
    briefWeatherClause: (summary) => `Météo marine mesurée : ${summary}.`,
    briefRoleFocus: {
      captain: 'La vue capitaine met en avant le navire actif, la route et l’état de la mer.',
      fleet_manager: 'La vue flotte priorise les échéances de certificats et les voyages ouverts.',
      finance: 'La vue finance priorise l’économie des voyages et les dossiers ouverts.',
      agent: 'La vue agent met en avant les navires attendus et la préparation d’escale.',
    },
    speechLang: 'fr-FR',
  },
};

const STRAIT_LABELS_BY_LOCALE: Record<CaelusLocale, Record<string, string>> = {
  tr: {
    istanbul: 'İstanbul Boğazı',
    canakkale: 'Çanakkale Boğazı',
    suez: 'Süveyş Kanalı',
    gibraltar: 'Cebelitarık Boğazı',
    hormuz: 'Hürmüz Boğazı',
    bab_el_mandeb: 'Babülmendep',
    malacca: 'Malakka Boğazı',
    panama: 'Panama Kanalı',
  },
  en: {
    istanbul: 'Istanbul Strait (Bosporus)',
    canakkale: 'Canakkale Strait (Dardanelles)',
    suez: 'Suez Canal',
    gibraltar: 'Strait of Gibraltar',
    hormuz: 'Strait of Hormuz',
    bab_el_mandeb: 'Bab el-Mandeb',
    malacca: 'Strait of Malacca',
    panama: 'Panama Canal',
  },
  el: {
    istanbul: 'Στενό Βοσπόρου',
    canakkale: 'Στενό Δαρδανελίων',
    suez: 'Διώρυγα Σουέζ',
    gibraltar: 'Στενό Γιβραλτάρ',
    hormuz: 'Στενό Ορμούζ',
    bab_el_mandeb: 'Μπαμπ ελ-Μαντέμπ',
    malacca: 'Στενό Μαλάκα',
    panama: 'Διώρυγα Παναμά',
  },
  fr: {
    istanbul: 'Détroit du Bosphore',
    canakkale: 'Détroit des Dardanelles',
    suez: 'Canal de Suez',
    gibraltar: 'Détroit de Gibraltar',
    hormuz: 'Détroit d’Ormuz',
    bab_el_mandeb: 'Bab el-Mandeb',
    malacca: 'Détroit de Malacca',
    panama: 'Canal de Panama',
  },
};

export function localizeStraitIdSafe(id: string, fallbackName: string | undefined, locale: CaelusLocale): string {
  const key = id.trim().toLowerCase();
  const mapped = STRAIT_LABELS_BY_LOCALE[locale]?.[key];
  if (mapped) return mapped;
  const raw = (fallbackName || id).trim();
  if (locale === 'tr') return raw;
  // Prevent Turkish-only glyph leakage into English/Greek/French UI
  return raw
    .replace(/İ/g, 'I')
    .replace(/ı/g, 'i')
    .replace(/Ğ/g, 'G')
    .replace(/ğ/g, 'g')
    .replace(/Ş/g, 'S')
    .replace(/ş/g, 's');
}

export { formatDailyCoverSentence } from './dailyCoverSentence';
