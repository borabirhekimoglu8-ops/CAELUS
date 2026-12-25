/** Words of the Data Status page (K5.25), in the app's first four languages. */
import type { CaelusLocale } from '../../i18n';
import type { DataSourceState } from '../../components/home/DataStatus';

export interface DataStatusCopy {
  readonly titleAllLive: string;
  readonly titlePartial: (live: number, total: number) => string;
  readonly titleOffline: string;
  readonly lead: string;
  readonly refresh: string;
  readonly refreshing: string;
  readonly sourcesHeading: string;
  readonly sourcesNote: string;
  readonly feedsHeading: string;
  readonly feedsNote: string;
  readonly feedsEmpty: string;
  readonly state: Record<DataSourceState, string>;
  readonly asOf: (when: string) => string;
  readonly ruleHeading: string;
  readonly rule: string;
  readonly offlineNotice: string;
  readonly sourceNames: {
    readonly localEngine: string;
    readonly seaFeeds: string;
    readonly seaWave: string;
    readonly voyages: string;
    readonly invariants: string;
    readonly sbom: string;
  };
  readonly details: {
    readonly feedCount: (n: number) => string;
    readonly voyageCount: (n: number) => string;
    readonly offlineModeOn: string;
    readonly airgapStrict: string;
    readonly nativeVerified: string;
    readonly edgeUnverified: string;
    readonly sbomComponents: (n: number) => string;
    readonly notConnected: string;
    readonly unknown: string;
  };
  readonly openVerification: string;
  readonly openSettings: string;
}

const tr: DataStatusCopy = {
  titleAllLive: 'Bağlı kaynaklar canlı akıyor',
  titlePartial: (live, total) => `${total} kaynaktan ${live} tanesi canlı`,
  titleOffline: 'Canlı kaynak bağlı değil',
  lead: 'Ekrandaki her bilginin kaynağı ve şu anki durumu. Eksik veri tahminle doldurulmaz.',
  refresh: 'Kaynakları yeniden kontrol et',
  refreshing: 'Kontrol ediliyor…',
  sourcesHeading: 'Veri kaynakları',
  sourcesNote: 'Her satır o anki gerçek bağlantıyı gösterir.',
  feedsHeading: 'Canlı deniz akışları',
  feedsNote: 'Yerel istasyondan veya son gerçek önbellekten okunan akışlar.',
  feedsEmpty: 'Bağlı deniz akışı yok. Bağlı olmayan kaynak boş görünür.',
  state: {
    live: 'Canlı',
    cached: 'Son kayıt',
    waiting: 'Bekleniyor',
    off: 'Bağlı değil',
    local: 'Bu tarayıcıda',
  },
  asOf: (w) => `alındı: ${w}`,
  ruleHeading: 'Veri ilkesi',
  rule: 'Bağlı olmayan kaynak boş görünür. CAELUS eksik veriyi tahminle doldurmaz; çevrimdışı modda yalnızca son gerçek canlı kayıt zaman damgasıyla gösterilir.',
  offlineNotice: 'Çevrimdışı kip açık — dış ağ istekleri durduruldu.',
  sourceNames: {
    localEngine: 'Yerel motor (caelus_daemon)',
    seaFeeds: 'Deniz verisi akışları',
    seaWave: 'Deniz durumu (dalga)',
    voyages: 'Seferlerim',
    invariants: 'Biçimsel güvenlik kanıtları',
    sbom: 'Yazılım envanteri (SBOM)',
  },
  details: {
    feedCount: (n) => `${n} akış`,
    voyageCount: (n) => `${n} kayıtlı sefer`,
    offlineModeOn: 'Çevrimdışı kip açık',
    airgapStrict: 'Dış ağ kapalı (air-gap)',
    nativeVerified: 'Yerel SPARK + Lean 4 doğrulandı',
    edgeUnverified: 'doğrulanmadı (yerel motor bağlı değil)',
    sbomComponents: (n) => `${n} bileşen`,
    notConnected: 'bağlı değil',
    unknown: 'bilinmiyor',
  },
  openVerification: 'Doğrulama ve yazılım envanteri',
  openSettings: 'Bağlantı ve görünüm ayarları',
};

const en: DataStatusCopy = {
  titleAllLive: 'Connected sources are live',
  titlePartial: (live, total) => `${live} of ${total} sources live`,
  titleOffline: 'No live source connected',
  lead: 'Where each piece of information on screen comes from, and its state right now. Missing data is never guessed.',
  refresh: 'Check sources again',
  refreshing: 'Checking…',
  sourcesHeading: 'Data sources',
  sourcesNote: 'Each line reflects the actual state right now.',
  feedsHeading: 'Live sea feeds',
  feedsNote: 'Feeds reported by the local station or the last real cache.',
  feedsEmpty: 'No sea feed connected. A disconnected source stays empty.',
  state: {
    live: 'Live',
    cached: 'Last record',
    waiting: 'Waiting',
    off: 'Not connected',
    local: 'In this browser',
  },
  asOf: (w) => `fetched ${w}`,
  ruleHeading: 'Data rule',
  rule: 'A source that is not connected stays empty. CAELUS never fills missing data with guesses; offline mode shows only the last real cached snapshot with its timestamp.',
  offlineNotice: 'Offline mode is on — external network requests are paused.',
  sourceNames: {
    localEngine: 'Local engine (caelus_daemon)',
    seaFeeds: 'Sea data feeds',
    seaWave: 'Sea state (wave)',
    voyages: 'My voyages',
    invariants: 'Formal safety proofs',
    sbom: 'Software inventory (SBOM)',
  },
  details: {
    feedCount: (n) => `${n} feeds`,
    voyageCount: (n) => `${n} saved voyages`,
    offlineModeOn: 'Offline mode on',
    airgapStrict: 'External network closed (air-gap)',
    nativeVerified: 'Native SPARK + Lean 4 verified',
    edgeUnverified: 'unverified (local engine not connected)',
    sbomComponents: (n) => `${n} components`,
    notConnected: 'not connected',
    unknown: 'unknown',
  },
  openVerification: 'Verification and software inventory',
  openSettings: 'Connection and appearance settings',
};

const el: DataStatusCopy = {
  titleAllLive: 'Οι συνδεδεμένες πηγές είναι ζωντανές',
  titlePartial: (live, total) => `${live} από ${total} πηγές ζωντανές`,
  titleOffline: 'Καμία ζωντανή πηγή συνδεδεμένη',
  lead: 'Από πού προέρχεται κάθε πληροφορία στην οθόνη και ποια είναι η κατάστασή της τώρα. Τα ελλιπή δεδομένα δεν συμπληρώνονται με εικασίες.',
  refresh: 'Επανέλεγχος πηγών',
  refreshing: 'Έλεγχος…',
  sourcesHeading: 'Πηγές δεδομένων',
  sourcesNote: 'Κάθε γραμμή δείχνει την πραγματική τρέχουσα κατάσταση.',
  feedsHeading: 'Ζωντανές θαλάσσιες ροές',
  feedsNote: 'Ροές από τον τοπικό σταθμό ή την τελευταία πραγματική αποθήκευση.',
  feedsEmpty: 'Καμία συνδεδεμένη θαλάσσια ροή. Μια αποσυνδεδεμένη πηγή μένει κενή.',
  state: {
    live: 'Ζωντανό',
    cached: 'Τελευταία εγγραφή',
    waiting: 'Αναμονή',
    off: 'Μη συνδεδεμένο',
    local: 'Σε αυτόν τον περιηγητή',
  },
  asOf: (w) => `λήψη ${w}`,
  ruleHeading: 'Κανόνας δεδομένων',
  rule: 'Μια μη συνδεδεμένη πηγή μένει κενή. Το CAELUS δεν συμπληρώνει ποτέ ελλιπή δεδομένα με εικασίες.',
  offlineNotice: 'Η λειτουργία εκτός σύνδεσης είναι ενεργή — οι εξωτερικές κλήσεις έχουν σταματήσει.',
  sourceNames: {
    localEngine: 'Τοπική μηχανή (caelus_daemon)',
    seaFeeds: 'Θαλάσσιες ροές δεδομένων',
    seaWave: 'Κατάσταση θάλασσας (κύμα)',
    voyages: 'Τα ταξίδια μου',
    invariants: 'Τυπικές αποδείξεις ασφαλείας',
    sbom: 'Απογραφή λογισμικού (SBOM)',
  },
  details: {
    feedCount: (n) => `${n} ροές`,
    voyageCount: (n) => `${n} αποθηκευμένα ταξίδια`,
    offlineModeOn: 'Εκτός σύνδεσης ενεργό',
    airgapStrict: 'Κλειστό εξωτερικό δίκτυο (air-gap)',
    nativeVerified: 'Εγγενές SPARK + Lean 4 επαληθευμένο',
    edgeUnverified: 'ανεπιβεβαίωτο (τοπική μηχανή εκτός σύνδεσης)',
    sbomComponents: (n) => `${n} στοιχεία`,
    notConnected: 'μη συνδεδεμένο',
    unknown: 'άγνωστο',
  },
  openVerification: 'Έλεγχοι και απογραφή λογισμικού',
  openSettings: 'Ρυθμίσεις σύνδεσης και εμφάνισης',
};

const fr: DataStatusCopy = {
  titleAllLive: 'Les sources connectées sont en direct',
  titlePartial: (live, total) => `${live} sources en direct sur ${total}`,
  titleOffline: 'Aucune source en direct connectée',
  lead: 'D’où provient chaque information affichée et son état en ce moment. Aucune donnée manquante n’est devinée.',
  refresh: 'Revérifier les sources',
  refreshing: 'Vérification…',
  sourcesHeading: 'Sources de données',
  sourcesNote: 'Chaque ligne reflète l’état réel du moment.',
  feedsHeading: 'Flux maritimes en direct',
  feedsNote: 'Flux lus depuis la station locale ou le dernier cache réel.',
  feedsEmpty: 'Aucun flux maritime connecté. Une source non connectée reste vide.',
  state: {
    live: 'En direct',
    cached: 'Dernier relevé',
    waiting: 'En attente',
    off: 'Non connecté',
    local: 'Dans ce navigateur',
  },
  asOf: (w) => `reçu le ${w}`,
  ruleHeading: 'Règle de données',
  rule: 'Une source non connectée reste vide. CAELUS ne comble jamais une donnée manquante par supposition ; hors ligne, seul le dernier cache réel horodaté est affiché.',
  offlineNotice: 'Mode hors ligne activé — les requêtes réseau externes sont coupées.',
  sourceNames: {
    localEngine: 'Moteur local (caelus_daemon)',
    seaFeeds: 'Flux de données maritimes',
    seaWave: 'État de la mer (vague)',
    voyages: 'Mes voyages',
    invariants: 'Preuves formelles de sécurité',
    sbom: 'Inventaire logiciel (SBOM)',
  },
  details: {
    feedCount: (n) => `${n} flux`,
    voyageCount: (n) => `${n} voyages enregistrés`,
    offlineModeOn: 'Mode hors ligne activé',
    airgapStrict: 'Réseau externe fermé (air-gap)',
    nativeVerified: 'SPARK + Lean 4 natifs vérifiés',
    edgeUnverified: 'non vérifié (moteur local non connecté)',
    sbomComponents: (n) => `${n} composants`,
    notConnected: 'non connecté',
    unknown: 'inconnu',
  },
  openVerification: 'Contrôles et inventaire logiciel',
  openSettings: 'Paramètres de connexion et d’apparence',
};

export const DATA_STATUS_COPY: Record<CaelusLocale, DataStatusCopy> = { tr, en, el, fr };
