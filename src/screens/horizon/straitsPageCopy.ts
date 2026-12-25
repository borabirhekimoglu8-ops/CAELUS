/**
 * Self-contained 4-locale copy (`tr`, `en`, `el`, `fr`) for the Horizon Straits & Sea Watch page (`K5.04` `gecit`).
 * Zero module codes, zero banned phrases.
 */
import type { CaelusLocale } from '../../i18n';
import type { StraitVesselRole } from '../../services/marketIntel';

export interface StraitsPageCopy {
  readonly tabsAria: string;
  readonly tabs: {
    readonly watch: string;
    readonly chokepoints: string;
    readonly operator: string;
  };
  readonly loadingTitle: string;
  readonly loadingLead: string;
  readonly failedTitle: string;
  readonly failedLead: string;
  readonly retry: string;
  readonly refresh: string;
  readonly openWorld: string;
  readonly showMap: string;
  readonly hideMap: string;
  readonly mapYieldNote: string;
  readonly liveBadge: string;
  readonly cachedBadge: string;
  readonly updatedAt: (clock: string) => string;
  readonly headline: (straitName: string, transit: number, queue: number) => string;
  readonly headlineRegion: (straitName: string) => string;
  readonly coverageRegion: string;
  readonly coverageNone: string;
  readonly sectionCorridors: string;
  readonly sectionCorridorsNote: string;
  readonly sectionTraffic: string;
  readonly sectionWeather: string;
  readonly sectionWeatherNote: string;
  readonly sectionApproaching: string;
  readonly sectionApproachingNote: string;
  readonly sectionRules: string;
  readonly sectionVessels: (count: number) => string;
  readonly inTransit: string;
  readonly atAnchor: string;
  readonly risk: string;
  readonly riskClear: string;
  readonly riskLabels: {
    readonly normal: string;
    readonly elevated: string;
    readonly high: string;
  };
  readonly trendTitle: string;
  readonly trendBuilding: string;
  readonly trendSummary: (queue: number, maxQ: number, transit: number, maxT: number, samples: number, mins: number) => string;
  readonly noWeather: string;
  readonly wind: string;
  readonly waves: string;
  readonly visibility: string;
  readonly current: string;
  readonly seaTemp: string;
  readonly noneDeclared: string;
  readonly pilotage: string;
  readonly pilotageYes: string;
  readonly pilotageNo: string;
  readonly minWidth: string;
  readonly minDepth: string;
  readonly avgSpeed: string;
  readonly largestLoa: string;
  readonly deepestDraft: string;
  readonly treaty: string;
  readonly newestReport: string;
  readonly filterAll: string;
  readonly filterTransit: string;
  readonly filterQueue: string;
  readonly searchLabel: string;
  readonly searchPlaceholder: string;
  readonly noVessels: string;
  readonly roles: Record<StraitVesselRole, string>;
  readonly colState: string;
  readonly colSpeedCourse: string;
  readonly colSizeDraft: string;
  readonly colDestination: string;
  readonly colAgeSource: string;
  readonly units: {
    readonly kn: string;
    readonly m: string;
    readonly nm: string;
    readonly sec: string;
    readonly min: string;
    readonly none: string;
  };
  readonly chokepoints: {
    readonly title: string;
    readonly lead: (disrupted: number, total: number) => string;
    readonly loading: string;
    readonly unavailable: string;
    readonly filterAll: (count: number) => string;
    readonly filterDisrupted: string;
    readonly noRows: string;
    readonly avg7d: string;
    readonly baseline1y: string;
    readonly delta: string;
    readonly zScore: string;
    readonly latestDay: string;
    readonly statusDrop: string;
    readonly statusSurge: string;
    readonly statusNormal: string;
    readonly sourceLabel: string;
  };
  readonly operator: {
    readonly title: string;
    readonly leadLive: (count: number) => string;
    readonly leadWaiting: string;
    readonly kpiSection: string;
    readonly corridorsSection: string;
    readonly feedsSection: string;
    readonly citationsSection: string;
    readonly networkSection: string;
    readonly kpiCorridorVessels: string;
    readonly kpiAisTargets: string;
    readonly kpiWaveHeight: string;
    readonly kpiFeedSync: string;
    readonly liveMode: string;
    readonly offlineCache: string;
    readonly awaitingLive: string;
    readonly awaitingDetail: string;
    readonly editWithSource: string;
    readonly resetToLive: string;
    readonly saveWithSha: string;
    readonly cancel: string;
    readonly overrideBadge: string;
    readonly waitNb: string;
    readonly waitSb: string;
    readonly waitPair: string;
    readonly surfaceCurrent: string;
    readonly vessels60nm: string;
    readonly sourceRequiredLabel: string;
    readonly sourcePlaceholder: string;
    readonly sourceRequiredError: string;
    readonly noteLabel: string;
    readonly hourUnit: string;
    readonly citationsEmpty: string;
  };
}

const tr: StraitsPageCopy = {
  tabsAria: 'Boğaz izleme bölümleri',
  tabs: {
    watch: 'Boğaz geçişleri',
    chokepoints: 'Küresel geçitler (24)',
    operator: 'Canlı kaynaklar ve kanıt',
  },
  loadingTitle: 'Boğaz geçiş verisi okunuyor…',
  loadingLead: 'Canlı AIS ve meteoroloji kaynakları sorgulanıyor.',
  failedTitle: 'Boğaz verisine şu an ulaşılamadı',
  failedLead: 'Bağlantı kesik olduğunda uydurma sayı gösterilmez; yeniden deneyebilir veya küresel geçitleri inceleyebilirsiniz.',
  retry: 'Yeniden dene',
  refresh: 'Yenile',
  openWorld: 'Tam dünya sahnesini aç',
  showMap: 'Koridor haritasını göster',
  hideMap: 'Koridor haritasını kapat',
  mapYieldNote: 'Haritayı görmek için sayfayı aşağı kaydırın; ufuk denizi grafik belleğini haritaya devreder.',
  liveBadge: 'Canlı AIS',
  cachedBadge: 'Son canlı önbellek',
  updatedAt: (clock) => `Son okuma: ${clock}`,
  headline: (name, transit, queue) => `${name}: ${transit} geçişte, ${queue} demirde`,
  headlineRegion: (name) => `${name}: koridor durumu`,
  coverageRegion: 'Ücretsiz karasal AIS bu boğazın açıklarını kısmen kapsar; aşağıdaki sayılar yalnızca gerçek alınan raporlardır.',
  coverageNone: 'Bu geçit karasal AIS menzili dışındadır; doğrulanmamış gemi sayısı gösterilmez.',
  sectionCorridors: 'İzlenen boğazlar',
  sectionCorridorsNote: 'Geçiş yoğunluğu, demirde bekleyenler ve anlık risk düzeyi.',
  sectionTraffic: 'Geçiş ve bekleme dengesi',
  sectionWeather: 'Boğazda hava ve su',
  sectionWeatherNote: 'Ölçüm gelmeyen alanlar bilinmiyor olarak işaretlenir.',
  sectionApproaching: 'Boğaza yaklaşan gemiler',
  sectionApproachingNote: 'AIS varış bildiriminde bu geçidi beyan eden gemiler.',
  sectionRules: 'Geçiş kuralları ve ölçüler',
  sectionVessels: (n) => `Koridordaki gemiler (${n})`,
  inTransit: 'Geçişte',
  atAnchor: 'Demirde bekleyen',
  risk: 'Geçiş riski',
  riskClear: 'Yoğunluk, rüzgâr ve görüş olağan aralıkta.',
  riskLabels: {
    normal: 'Normal',
    elevated: 'Yüksek dikkat',
    high: 'Yüksek',
  },
  trendTitle: 'Oturum geçiş eğilimi',
  trendBuilding: 'Eğilim çizgisi için en az iki canlı okuma bekleniyor.',
  trendSummary: (q, maxQ, t, maxT, n, mins) =>
    `Demirde: ${q} (en çok ${maxQ}) · Geçişte: ${t} (en çok ${maxT}) · ${n} okuma / ${mins} dk`,
  noWeather: 'Hava verisi yok',
  wind: 'Rüzgâr',
  waves: 'Dalga boyu',
  visibility: 'Görüş mesafesi',
  current: 'Yüzey akıntısı',
  seaTemp: 'Deniz suyu sıcaklığı',
  noneDeclared: 'Şu an bu geçidi varış olarak bildiren yaklaşan gemi yok.',
  pilotage: 'Kılavuzluk',
  pilotageYes: 'Zorunlu / şiddetle tavsiye',
  pilotageNo: 'İsteğe bağlı',
  minWidth: 'En dar genişlik',
  minDepth: 'En sığ derinlik',
  avgSpeed: 'Ortalama geçiş hızı',
  largestLoa: 'İçerideki en uzun gemi',
  deepestDraft: 'En derin su çekimi',
  treaty: 'Hukuki rejim',
  newestReport: 'En taze AIS raporu',
  filterAll: 'Tümü',
  filterTransit: 'Geçişte',
  filterQueue: 'Demirde',
  searchLabel: 'Gemi, MMSI veya varış ara',
  searchPlaceholder: 'Gemi adı, MMSI veya liman',
  noVessels: 'Bu filtreye uyan canlı gemi kaydı yok.',
  roles: {
    transit_forward: 'İleri yön geçiş',
    transit_backward: 'Ters yön geçiş',
    anchored_queue: 'Demirde sıra',
    moored_or_other: 'Bağlı / limanda',
  },
  colState: 'Durum ve yön',
  colSpeedCourse: 'Hız ve rota',
  colSizeDraft: 'Boy / su çekimi',
  colDestination: 'Beyan edilen varış',
  colAgeSource: 'Rapor yaşı ve kaynak',
  units: { kn: 'kn', m: 'm', nm: 'NM', sec: 'sn', min: 'dk', none: 'bilinmiyor' },
  chokepoints: {
    title: 'Küresel deniz geçitleri (IMF PortWatch)',
    lead: (disrupted, total) =>
      disrupted > 0
        ? `${total} küresel geçidin ${disrupted} tanesinde 1 yıllık tabana göre sapma (|z| > 2) var.`
        : `${total} küresel geçitte 1 yıllık tabana göre olağan dışı aksama görünmüyor.`,
    loading: 'IMF PortWatch uydu AIS tahmini okunuyor…',
    unavailable: 'Küresel geçit akışına şu an ulaşılamadı; veri uydurulmaz.',
    filterAll: (n) => `Tümü (${n})`,
    filterDisrupted: 'Yalnızca sapma olanlar (|z| > 2)',
    noRows: 'Seçilen filtrede geçit kaydı yok.',
    avg7d: '7 günlük ortalama (gemi/gün)',
    baseline1y: '1 yıllık taban (gemi/gün)',
    delta: 'Tabana göre fark',
    zScore: 'Standart sapma (z)',
    latestDay: 'Son ölçüm günü',
    statusDrop: 'Geçiş düşüşü',
    statusSurge: 'Yoğunluk artışı',
    statusNormal: 'Olağan',
    sourceLabel: 'Kaynak: IMF PortWatch / UN Global Platform (uydu AIS tahmini)',
  },
  operator: {
    title: 'Canlı istasyon akışları ve SHA-256 kanıt defteri',
    leadLive: (n) => `${n} koridor canlı istasyon akışından SHA-256 özetiyle doğrulandı.`,
    leadWaiting: 'Yerel istasyon bağlı değil; statik sayı üretilmez, yalnızca kaynaklı kasa kayıtları korunur.',
    kpiSection: 'Anlık akış özeti',
    corridorsSection: 'VTS koridorları ve kaynaklı düzenleme',
    feedsSection: 'Veri akışları ve zaman damgaları',
    citationsSection: 'Resmi mevzuat ve seyir bültenleri',
    networkSection: 'CAELUS AIS istasyon ağı',
    kpiCorridorVessels: 'Koridorlardaki canlı gemi',
    kpiAisTargets: 'Canlı AIS / NMEA hedefi',
    kpiWaveHeight: 'Anlamlı dalga yüksekliği (Hs)',
    kpiFeedSync: 'Eşitleme durumu',
    liveMode: 'Canlı',
    offlineCache: 'Çevrimdışı önbellek',
    awaitingLive: 'Canlı veri bekleniyor',
    awaitingDetail: 'Yerel istasyon bağlandığında koridor sayıları SHA-256 mührüyle gerçek zamanlı akar.',
    editWithSource: 'Kaynakla düzenle',
    resetToLive: 'Canlı veriye sıfırla',
    saveWithSha: 'SHA-256 kanıtıyla kaydet',
    cancel: 'Vazgeç',
    overrideBadge: 'Yerel kasa kaydı',
    waitNb: 'Kuzey bekleme (saat)',
    waitSb: 'Güney bekleme (saat)',
    waitPair: 'Kuzey / Güney bekleme',
    surfaceCurrent: 'Yüzey akıntısı',
    vessels60nm: '60 mil içindeki gemi',
    sourceRequiredLabel: 'Resmi kaynak adresi veya bülten kodu (zorunlu)',
    sourcePlaceholder: 'navtex://TR-2026-041 veya https://…',
    sourceRequiredError: 'Resmi kaynak adresi veya bülten kodu girilmeden kayıt mühürlenemez.',
    noteLabel: 'Operasyon notu',
    hourUnit: 'sa',
    citationsEmpty: 'Henüz önbelleğe alınmış canlı mevzuat/VTS bülteni yok; Yenile ile sorgulayın.',
  },
};

const en: StraitsPageCopy = {
  tabsAria: 'Strait watch sections',
  tabs: {
    watch: 'Strait passages',
    chokepoints: 'Global passages (24)',
    operator: 'Live feeds & proof',
  },
  loadingTitle: 'Reading strait traffic…',
  loadingLead: 'Querying live AIS and marine weather sources.',
  failedTitle: 'Strait feed is currently unreachable',
  failedLead: 'No synthetic figures are shown offline; retry or inspect global satellite passages.',
  retry: 'Try again',
  refresh: 'Refresh',
  openWorld: 'Open full world stage',
  showMap: 'Show corridor map',
  hideMap: 'Close corridor map',
  mapYieldNote: 'Scroll down to the map section; the horizon sea releases graphics memory to the map automatically.',
  liveBadge: 'Live AIS',
  cachedBadge: 'Last live cache',
  updatedAt: (clock) => `Last read: ${clock}`,
  headline: (name, transit, queue) => `${name}: ${transit} in passage, ${queue} at anchor`,
  headlineRegion: (name) => `${name}: corridor status`,
  coverageRegion: 'Free terrestrial AIS covers approaches only; counts reflect actual received reports.',
  coverageNone: 'Outside free terrestrial AIS range; unverified ship counts are never fabricated.',
  sectionCorridors: 'Watched straits',
  sectionCorridorsNote: 'Active passages, anchorage queues, and current risk level.',
  sectionTraffic: 'Passage and anchorage balance',
  sectionWeather: 'Water and weather in the strait',
  sectionWeatherNote: 'Unmeasured fields remain marked as unknown.',
  sectionApproaching: 'Vessels bound for this strait',
  sectionApproachingNote: 'Ships declaring this waterway in their AIS destination.',
  sectionRules: 'Passage rules and dimensions',
  sectionVessels: (n) => `Vessels in corridor (${n})`,
  inTransit: 'In passage',
  atAnchor: 'Waiting at anchor',
  risk: 'Passage risk',
  riskClear: 'Traffic, wind, and visibility are within normal limits.',
  riskLabels: {
    normal: 'Normal',
    elevated: 'Elevated',
    high: 'High',
  },
  trendTitle: 'Session passage trend',
  trendBuilding: 'At least two live readings are needed to draw the session trend.',
  trendSummary: (q, maxQ, t, maxT, n, mins) =>
    `At anchor: ${q} (peak ${maxQ}) · In passage: ${t} (peak ${maxT}) · ${n} samples / ${mins} min`,
  noWeather: 'No weather data',
  wind: 'Wind',
  waves: 'Wave height',
  visibility: 'Visibility',
  current: 'Surface current',
  seaTemp: 'Sea temperature',
  noneDeclared: 'No approaching vessel currently declares this strait as destination.',
  pilotage: 'Pilotage',
  pilotageYes: 'Compulsory / strongly advised',
  pilotageNo: 'Optional',
  minWidth: 'Narrowest width',
  minDepth: 'Shallowest depth',
  avgSpeed: 'Mean transit speed',
  largestLoa: 'Longest ship in corridor',
  deepestDraft: 'Deepest draught',
  treaty: 'Governing regime',
  newestReport: 'Freshest AIS report',
  filterAll: 'All',
  filterTransit: 'In passage',
  filterQueue: 'At anchor',
  searchLabel: 'Search ship, MMSI or destination',
  searchPlaceholder: 'Ship name, MMSI or port',
  noVessels: 'No live vessel matches this filter.',
  roles: {
    transit_forward: 'Forward passage',
    transit_backward: 'Reverse passage',
    anchored_queue: 'Anchored queue',
    moored_or_other: 'Moored / in port',
  },
  colState: 'State & direction',
  colSpeedCourse: 'Speed & course',
  colSizeDraft: 'Length / draught',
  colDestination: 'Declared destination',
  colAgeSource: 'Report age & source',
  units: { kn: 'kn', m: 'm', nm: 'NM', sec: 's', min: 'm', none: 'unknown' },
  chokepoints: {
    title: 'Global maritime passages (IMF PortWatch)',
    lead: (disrupted, total) =>
      disrupted > 0
        ? `${disrupted} of ${total} global passages show a baseline deviation (|z| > 2).`
        : `None of the ${total} global passages show an abnormal deviation against the 1-year baseline.`,
    loading: 'Loading IMF PortWatch satellite AIS estimates…',
    unavailable: 'Global passage feed is currently unavailable; no fallback numbers are fabricated.',
    filterAll: (n) => `All (${n})`,
    filterDisrupted: 'Deviations only (|z| > 2)',
    noRows: 'No passages match this filter.',
    avg7d: '7-day mean (ships/day)',
    baseline1y: '1-year baseline (ships/day)',
    delta: 'Delta vs baseline',
    zScore: 'Standard score (z)',
    latestDay: 'Latest observed day',
    statusDrop: 'Traffic drop',
    statusSurge: 'Traffic surge',
    statusNormal: 'Normal',
    sourceLabel: 'Source: IMF PortWatch / UN Global Platform (satellite AIS estimate)',
  },
  operator: {
    title: 'Live station feeds and SHA-256 provenance ledger',
    leadLive: (n) => `${n} corridors verified from live station feeds with SHA-256 seals.`,
    leadWaiting: 'Local station is offline; zero static figures are generated, while sourced vault records stay intact.',
    kpiSection: 'Live feed summary',
    corridorsSection: 'VTS corridors and sourced overrides',
    feedsSection: 'Active data feeds and timestamps',
    citationsSection: 'Official regulatory and VTS notices',
    networkSection: 'CAELUS AIS station network',
    kpiCorridorVessels: 'Live corridor vessels',
    kpiAisTargets: 'Live AIS / NMEA targets',
    kpiWaveHeight: 'Significant wave height (Hs)',
    kpiFeedSync: 'Feed sync state',
    liveMode: 'Live',
    offlineCache: 'Offline cache',
    awaitingLive: 'Awaiting live feed',
    awaitingDetail: 'Connect the local station to stream SHA-256-sealed corridor counts in real time.',
    editWithSource: 'Edit with source',
    resetToLive: 'Reset to live',
    saveWithSha: 'Save with SHA-256 proof',
    cancel: 'Cancel',
    overrideBadge: 'Local vault override',
    waitNb: 'Northbound wait (h)',
    waitSb: 'Southbound wait (h)',
    waitPair: 'North / South wait',
    surfaceCurrent: 'Surface current',
    vessels60nm: 'Vessels within 60 NM',
    sourceRequiredLabel: 'Official source URI or bulletin code (required)',
    sourcePlaceholder: 'navtex://TR-2026-041 or https://…',
    sourceRequiredError: 'An official source URI or bulletin reference is required.',
    noteLabel: 'Operational note',
    hourUnit: 'h',
    citationsEmpty: 'No live regulatory or VTS citations cached yet; press Refresh to query.',
  },
};

const el: StraitsPageCopy = {
  tabsAria: 'Ενότητες επιτήρησης στενών',
  tabs: {
    watch: 'Διελεύσεις στενών',
    chokepoints: 'Παγκόσμια στενά (24)',
    operator: 'Ζωντανές ροές & τεκμήρια',
  },
  loadingTitle: 'Ανάγνωση κίνησης στενών…',
  loadingLead: 'Ερώτηση ζωντανών πηγών AIS και καιρού.',
  failedTitle: 'Η ροή στενών δεν είναι διαθέσιμη',
  failedLead: 'Δεν εμφανίζονται εικονικοί αριθμοί εκτός σύνδεσης· δοκιμάστε ξανά ή δείτε τα παγκόσμια στενά.',
  retry: 'Δοκιμάστε ξανά',
  refresh: 'Ανανέωση',
  openWorld: 'Άνοιγμα πλήρους σκηνής κόσμου',
  showMap: 'Εμφάνιση χάρτη διαύλου',
  hideMap: 'Κλείσιμο χάρτη διαύλου',
  mapYieldNote: 'Κυλήστε προς τον χάρτη· η θάλασσα ορίζοντα αποδεσμεύει αυτόματα τη μνήμη γραφικών.',
  liveBadge: 'Ζωντανό AIS',
  cachedBadge: 'Τελευταία μνήμη',
  updatedAt: (clock) => `Τελευταία λήψη: ${clock}`,
  headline: (name, transit, queue) => `${name}: ${transit} σε διέλευση, ${queue} σε αγκυροβόλιο`,
  headlineRegion: (name) => `${name}: κατάσταση διαύλου`,
  coverageRegion: 'Το επίγειο AIS καλύπτει μερικώς τις προσβάσεις· οι αριθμοί είναι μόνο πραγματικές αναφορές.',
  coverageNone: 'Εκτός εμβέλειας επίγειου AIS· δεν εμφανίζονται μη επιβεβαιωμένοι αριθμοί.',
  sectionCorridors: 'Επιτηρούμενα στενά',
  sectionCorridorsNote: 'Ενεργές διελεύσεις, αναμονή και επίπεδο κινδύνου.',
  sectionTraffic: 'Ισοζύγιο διέλευσης και αναμονής',
  sectionWeather: 'Καιρός και θάλασσα στο στενό',
  sectionWeatherNote: 'Όσα μεγέθη δεν μετρήθηκαν μένουν ως άγνωστα.',
  sectionApproaching: 'Πλοία με προορισμό το στενό',
  sectionApproachingNote: 'Πλοία που δηλώνουν το στενό στον προορισμό AIS.',
  sectionRules: 'Κανόνες διέλευσης και διαστάσεις',
  sectionVessels: (n) => `Πλοία στον δίαυλο (${n})`,
  inTransit: 'Σε διέλευση',
  atAnchor: 'Σε αγκυροβόλιο',
  risk: 'Κίνδυνος διέλευσης',
  riskClear: 'Κίνηση, άνεμος και ορατότητα εντός κανονικών ορίων.',
  riskLabels: {
    normal: 'Κανονικός',
    elevated: 'Αυξημένος',
    high: 'Υψηλός',
  },
  trendTitle: 'Τάση συνεδρίας',
  trendBuilding: 'Απαιτούνται τουλάχιστον δύο ζωντανές λήψεις για την καμπύλη τάσης.',
  trendSummary: (q, maxQ, t, maxT, n, mins) =>
    `Αγκυροβόλιο: ${q} (μέγ. ${maxQ}) · Διέλευση: ${t} (μέγ. ${maxT}) · ${n} δείγματα / ${mins} λεπτά`,
  noWeather: 'Χωρίς δεδομένα καιρού',
  wind: 'Άνεμος',
  waves: 'Ύψος κύματος',
  visibility: 'Ορατότητα',
  current: 'Επιφανειακό ρεύμα',
  seaTemp: 'Θερμοκρασία θάλασσας',
  noneDeclared: 'Κανένα προσεγγίζον πλοίο δεν δηλώνει αυτή τη στιγμή το στενό.',
  pilotage: 'Πλοήγηση',
  pilotageYes: 'Υποχρεωτική / συνιστάται',
  pilotageNo: 'Προαιρετική',
  minWidth: 'Ελάχιστο πλάτος',
  minDepth: 'Ελάχιστο βάθος',
  avgSpeed: 'Μέση ταχύτητα διέλευσης',
  largestLoa: 'Μεγαλύτερο μήκος πλοίου',
  deepestDraft: 'Μέγιστο βύθισμα',
  treaty: 'Νομικό καθεστώς',
  newestReport: 'Νεότερη αναφορά AIS',
  filterAll: 'Όλα',
  filterTransit: 'Σε διέλευση',
  filterQueue: 'Σε αναμονή',
  searchLabel: 'Αναζήτηση πλοίου, MMSI ή προορισμού',
  searchPlaceholder: 'Όνομα πλοίου, MMSI ή λιμάνι',
  noVessels: 'Κανένα ζωντανό πλοίο σε αυτό το φίλτρο.',
  roles: {
    transit_forward: 'Διέλευση εμπρός',
    transit_backward: 'Αντίθετη διέλευση',
    anchored_queue: 'Αναμονή αγκυροβολίου',
    moored_or_other: 'Πρυμνοδετημένο / λιμένας',
  },
  colState: 'Κατάσταση & κατεύθυνση',
  colSpeedCourse: 'Ταχύτητα & πορεία',
  colSizeDraft: 'Μήκος / βύθισμα',
  colDestination: 'Δηλωμένος προορισμός',
  colAgeSource: 'Ηλικία αναφοράς & πηγή',
  units: { kn: 'kn', m: 'm', nm: 'NM', sec: 'δ', min: 'λ', none: 'άγνωστο' },
  chokepoints: {
    title: 'Παγκόσμια θαλάσσια στενά (IMF PortWatch)',
    lead: (disrupted, total) =>
      disrupted > 0
        ? `${disrupted} από τα ${total} παγκόσμια στενά εμφανίζουν απόκλιση (|z| > 2).`
        : `Κανένα από τα ${total} παγκόσμια στενά δεν εμφανίζει ασυνήθιστη απόκλιση.`,
    loading: 'Φόρτωση δορυφορικών εκτιμήσεων IMF PortWatch…',
    unavailable: 'Η παγκόσμια ροή στενών δεν είναι διαθέσιμη αυτή τη στιγμή.',
    filterAll: (n) => `Όλα (${n})`,
    filterDisrupted: 'Μόνο αποκλίσεις (|z| > 2)',
    noRows: 'Κανένα στενό σε αυτό το φίλτρο.',
    avg7d: 'Μέσος όρος 7 ημερών (πλοία/ημέρα)',
    baseline1y: 'Βάση 1 έτους (πλοία/ημέρα)',
    delta: 'Μεταβολή έναντι βάσης',
    zScore: 'Τυπική απόκλιση (z)',
    latestDay: 'Τελευταία ημέρα μέτρησης',
    statusDrop: 'Πτώση κίνησης',
    statusSurge: 'Αύξηση κίνησης',
    statusNormal: 'Κανονική',
    sourceLabel: 'Πηγή: IMF PortWatch / UN Global Platform (δορυφορική εκτίμηση AIS)',
  },
  operator: {
    title: 'Ζωντανές ροές σταθμού και μητρώο SHA-256',
    leadLive: (n) => `${n} δίαυλοι επαληθεύτηκαν ζωντανά με σφραγίδα SHA-256.`,
    leadWaiting: 'Ο τοπικός σταθμός είναι εκτός σύνδεσης· δεν παράγονται στατικά δεδομένα.',
    kpiSection: 'Σύνοψη ζωντανής ροής',
    corridorsSection: 'Δίαυλοι VTS και τεκμηριωμένες ενημερώσεις',
    feedsSection: 'Ενεργές ροές και χρονοσφραγίδες',
    citationsSection: 'Επίσημες ναυτιλιακές αγγελίες',
    networkSection: 'Δίκτυο σταθμών AIS CAELUS',
    kpiCorridorVessels: 'Ζωντανά πλοία διαύλων',
    kpiAisTargets: 'Στόχοι AIS / NMEA',
    kpiWaveHeight: 'Σημαντικό ύψος κύματος (Hs)',
    kpiFeedSync: 'Κατάσταση συγχρονισμού',
    liveMode: 'Ζωντανά',
    offlineCache: 'Μνήμη εκτός σύνδεσης',
    awaitingLive: 'Αναμονή ζωντανής ροής',
    awaitingDetail: 'Συνδέστε τον τοπικό σταθμό για ζωντανή ροή με σφραγίδα SHA-256.',
    editWithSource: 'Επεξεργασία με πηγή',
    resetToLive: 'Επαναφορά σε ζωντανά',
    saveWithSha: 'Αποθήκευση με SHA-256',
    cancel: 'Άκυρο',
    overrideBadge: 'Τοπική εγγραφή θυρίδας',
    waitNb: 'Αναμονή Βορρά (ώρες)',
    waitSb: 'Αναμονή Νότου (ώρες)',
    waitPair: 'Αναμονή Βορρά / Νότου',
    surfaceCurrent: 'Επιφανειακό ρεύμα',
    vessels60nm: 'Πλοία εντός 60 NM',
    sourceRequiredLabel: 'Επίσημη πηγή URI ή κωδικός αγγελίας (υποχρεωτικό)',
    sourcePlaceholder: 'navtex://GR-2026-14 ή https://…',
    sourceRequiredError: 'Απαιτείται επίσημη πηγή ή κωδικός αγγελίας.',
    noteLabel: 'Επιχειρησιακή σημείωση',
    hourUnit: 'ω',
    citationsEmpty: 'Δεν υπάρχουν αποθηκευμένες αγγελίες· πατήστε Ανανέωση.',
  },
};

const fr: StraitsPageCopy = {
  tabsAria: 'Sections de veille des détroits',
  tabs: {
    watch: 'Passages des détroits',
    chokepoints: 'Détroits mondiaux (24)',
    operator: 'Flux directs & preuves',
  },
  loadingTitle: 'Lecture du trafic des détroits…',
  loadingLead: 'Interrogation des sources AIS et météo marine en direct.',
  failedTitle: 'Flux des détroits indisponible pour le moment',
  failedLead: 'Aucun chiffre fictif n’est affiché hors ligne ; réessayez ou consultez les passages mondiaux.',
  retry: 'Réessayer',
  refresh: 'Actualiser',
  openWorld: 'Ouvrir la scène mondiale',
  showMap: 'Afficher la carte du corridor',
  hideMap: 'Fermer la carte du corridor',
  mapYieldNote: 'Faites défiler vers la carte ; la mer d’horizon libère automatiquement la mémoire graphique.',
  liveBadge: 'AIS direct',
  cachedBadge: 'Dernier cache direct',
  updatedAt: (clock) => `Dernière lecture : ${clock}`,
  headline: (name, transit, queue) => `${name} : ${transit} en passage, ${queue} au mouillage`,
  headlineRegion: (name) => `${name} : état du corridor`,
  coverageRegion: 'L’AIS terrestre gratuit couvre partiellement les abords ; seuls les rapports reçus sont comptés.',
  coverageNone: 'Hors de portée de l’AIS terrestre gratuit ; aucun comptage non vérifié n’est inventé.',
  sectionCorridors: 'Détroits suivis',
  sectionCorridorsNote: 'Passages en cours, files de mouillage et niveau de risque.',
  sectionTraffic: 'Équilibre passage et mouillage',
  sectionWeather: 'Météo et mer dans le détroit',
  sectionWeatherNote: 'Les mesures absentes restent marquées comme inconnues.',
  sectionApproaching: 'Navires faisant route vers ce détroit',
  sectionApproachingNote: 'Navires déclarant ce passage comme destination AIS.',
  sectionRules: 'Règles de passage et gabarits',
  sectionVessels: (n) => `Navires dans le corridor (${n})`,
  inTransit: 'En passage',
  atAnchor: 'En attente au mouillage',
  risk: 'Risque de passage',
  riskClear: 'Trafic, vent et visibilité dans les limites habituelles.',
  riskLabels: {
    normal: 'Normal',
    elevated: 'Vigilance',
    high: 'Élevé',
  },
  trendTitle: 'Tendance de la session',
  trendBuilding: 'Au moins deux lectures directes sont requises pour tracer la tendance.',
  trendSummary: (q, maxQ, t, maxT, n, mins) =>
    `Mouillage : ${q} (max ${maxQ}) · Passage : ${t} (max ${maxT}) · ${n} lectures / ${mins} min`,
  noWeather: 'Pas de données météo',
  wind: 'Vent',
  waves: 'Hauteur de houle',
  visibility: 'Visibilité',
  current: 'Courant de surface',
  seaTemp: 'Température de la mer',
  noneDeclared: 'Aucun navire en approche ne déclare actuellement ce détroit.',
  pilotage: 'Pilotage',
  pilotageYes: 'Obligatoire / vivement conseillé',
  pilotageNo: 'Facultatif',
  minWidth: 'Largeur minimale',
  minDepth: 'Profondeur minimale',
  avgSpeed: 'Vitesse moyenne de transit',
  largestLoa: 'Plus grand navire présent',
  deepestDraft: 'Tirant d’eau maximal',
  treaty: 'Régime juridique',
  newestReport: 'Rapport AIS le plus récent',
  filterAll: 'Tous',
  filterTransit: 'En passage',
  filterQueue: 'Au mouillage',
  searchLabel: 'Chercher navire, MMSI ou destination',
  searchPlaceholder: 'Nom du navire, MMSI ou port',
  noVessels: 'Aucun navire en direct ne correspond à ce filtre.',
  roles: {
    transit_forward: 'Passage aller',
    transit_backward: 'Passage retour',
    anchored_queue: 'File au mouillage',
    moored_or_other: 'Amarré / au port',
  },
  colState: 'État & sens',
  colSpeedCourse: 'Vitesse & cap',
  colSizeDraft: 'Longueur / tirant d’eau',
  colDestination: 'Destination déclarée',
  colAgeSource: 'Âge du rapport & source',
  units: { kn: 'nd', m: 'm', nm: 'NM', sec: 's', min: 'min', none: 'inconnu' },
  chokepoints: {
    title: 'Passages maritimes mondiaux (IMF PortWatch)',
    lead: (disrupted, total) =>
      disrupted > 0
        ? `${disrupted} sur ${total} passages mondiaux présentent un écart marqué (|z| > 2).`
        : `Aucun des ${total} passages mondiaux ne présente d’écart anormal sur un an.`,
    loading: 'Chargement des estimations AIS satellitaires IMF PortWatch…',
    unavailable: 'Le flux mondial des détroits est indisponible ; aucune valeur fictive n’est produite.',
    filterAll: (n) => `Tous (${n})`,
    filterDisrupted: 'Écarts seuls (|z| > 2)',
    noRows: 'Aucun passage ne correspond à ce filtre.',
    avg7d: 'Moyenne 7 jours (navires/jour)',
    baseline1y: 'Référence 1 an (navires/jour)',
    delta: 'Écart vs référence',
    zScore: 'Score standard (z)',
    latestDay: 'Dernier jour observé',
    statusDrop: 'Baisse de trafic',
    statusSurge: 'Hausse de trafic',
    statusNormal: 'Normal',
    sourceLabel: 'Source : IMF PortWatch / UN Global Platform (estimation AIS satellitaire)',
  },
  operator: {
    title: 'Flux directs de station et registre SHA-256',
    leadLive: (n) => `${n} corridors vérifiés en direct avec empreinte SHA-256.`,
    leadWaiting: 'Station locale hors ligne ; aucune donnée statique n’est générée.',
    kpiSection: 'Résumé des flux directs',
    corridorsSection: 'Corridors VTS et corrections sourcées',
    feedsSection: 'Flux actifs et horodatages',
    citationsSection: 'Avis réglementaires et VTS officiels',
    networkSection: 'Réseau de stations AIS CAELUS',
    kpiCorridorVessels: 'Navires en corridor (direct)',
    kpiAisTargets: 'Cibles AIS / NMEA',
    kpiWaveHeight: 'Hauteur significative (Hs)',
    kpiFeedSync: 'État de synchronisation',
    liveMode: 'En direct',
    offlineCache: 'Cache hors ligne',
    awaitingLive: 'En attente de flux direct',
    awaitingDetail: 'Connectez la station locale pour recevoir les comptages scellés SHA-256 en temps réel.',
    editWithSource: 'Modifier avec source',
    resetToLive: 'Réinitialiser au direct',
    saveWithSha: 'Enregistrer avec preuve SHA-256',
    cancel: 'Annuler',
    overrideBadge: 'Correction coffre local',
    waitNb: 'Attente Nord (h)',
    waitSb: 'Attente Sud (h)',
    waitPair: 'Attente Nord / Sud',
    surfaceCurrent: 'Courant de surface',
    vessels60nm: 'Navires à moins de 60 NM',
    sourceRequiredLabel: 'URI officielle ou code d’avis (obligatoire)',
    sourcePlaceholder: 'navtex://FR-2026-09 ou https://…',
    sourceRequiredError: 'Une URI officielle ou une référence d’avis est obligatoire.',
    noteLabel: 'Note opérationnelle',
    hourUnit: 'h',
    citationsEmpty: 'Aucun avis réglementaire ou VTS en cache ; appuyez sur Actualiser.',
  },
};

export const STRAITS_PAGE_COPY: Record<CaelusLocale, StraitsPageCopy> = { tr, en, el, fr };
