/** Words of the port-call market shared by the old hub and the redrawn page. */
import type { CaelusLocale } from '../../i18n';
import type { DaLineCode, RfqServiceCode } from '../../domain/marketplace/daBenchmarkAndVariance';

export const COVERAGE_PRESETS = ['NLRTM', 'SGSIN', 'USHOU', 'BRSSZ', 'TRMER', 'GRPIR'] as const;
type CoveragePreset = (typeof COVERAGE_PRESETS)[number];

interface HubCopy {
  title: string;
  subtitle: string;
  tabRfq: string;
  tabInbox: string;
  tabCoverage: string;
  refreshBtn: string;
  signInRequiredNote: string;
  viewerReadOnlyNote: string;
  companySelectorLabel: string;
  rfqFormTitle: string;
  shipLabel: string;
  portLabel: string;
  etaFromLabel: string;
  etaToLabel: string;
  daysLabel: string;
  cargoLabel: string;
  servicesLabel: string;
  createRfqBtn: string;
  rfqListTitle: string;
  emptyRfqs: string;
  flaggedCertsPrefix: string;
  inspectOffersBtn: string;
  offersTitle: string;
  acceptOfferBtn: string;
  benchmarkLabel: string;
  benchmarkInsufficient: string;
  portCallsTitle: string;
  emptyPortCalls: string;
  notificationsTitle: string;
  emptyNotifications: string;
  inboxSetupTitle: string;
  inboxAddressLabel: string;
  inboxDomainsLabel: string;
  inboxDomainsPlaceholder: string;
  inboxSlugLabel: string;
  inboxRetainRawLabel: string;
  inboxConsentBenchLabel: string;
  saveInboxBtn: string;
  privacyNoticeTitle: string;
  privacyNoticeBody: string;
  reviewQueueTitle: string;
  emptyQueue: string;
  acceptExtractionBtn: string;
  rejectExtractionBtn: string;
  rawPurgedLabel: string;
  rawEncryptedLabel: string;
  coverageTitle: string;
  coverageSubtitle: string;
  presetPorts: Record<CoveragePreset, string>;
  portInputPlaceholder: string;
  loadCoverageBtn: string;
  kpiAgentsVerified: string;
  kpiTugsPilots: string;
  kpiAuthorities: string;
  kpiLineup: string;
  kpiActiveOwners: string;
  kpiOpenRfqs: string;
  kpiBenchmarkSamples: string;
  lineupActive: string;
  lineupNone: string;
  noDataText: string;
  domainProofTitle: string;
  domainProofHelp: string;
  domainProofVerified: string;
  domainProofPending: string;
  domainProofCheckBtn: string;
  domainProofLastChecked: string;
  unknownText: string;
  serviceLabels: Record<RfqServiceCode, string>;
  lineLabels: Record<DaLineCode, string>;
}

export const MARKETPLACE_COPY: Record<CaelusLocale, HubCopy> = {
  tr: {
    title: 'Liman Uğrağı Pazaryeri, Gelen Kutusu İkizi & Liman Kapsama',
    subtitle: 'Armatör RFQ talepleri, doğrulanmış acente proforma DA teklifleri, şirket e-posta ikizi (CAELUS Çekirdek) ve tek-liman kapsama puan kartı.',
    tabRfq: 'Uğrak Pazaryeri (RFQ)',
    tabInbox: 'Gelen Kutusu İkizi',
    tabCoverage: 'Liman Kapsama (Puan Kartı)',
    refreshBtn: 'Yenile',
    signInRequiredNote: 'RFQ açmak, teklif vermek veya gelen kutusu önerilerini onaylamak için Filo Stüdyosu üzerinden şirket hesabınızla giriş yapın.',
    viewerReadOnlyNote: 'Görüntüleyici (viewer) rolü teklif veya çıkarım onaylayamaz; en az filo yöneticisi (fleet_manager) rolü gereklidir.',
    companySelectorLabel: 'Aktif Şirket',
    rfqFormTitle: 'Yeni Liman Uğrağı Talebi (RFQ) — Sertifika Ön Denetimli',
    shipLabel: 'Filo Gemisi',
    portLabel: 'Liman (UN/LOCODE)',
    etaFromLabel: 'ETA Başlangıç',
    etaToLabel: 'ETA Bitiş',
    daysLabel: 'Rıhtım Günü',
    cargoLabel: 'Yük Türü',
    servicesLabel: 'İstenen Hizmetler',
    createRfqBtn: 'RFQ Yayınla',
    rfqListTitle: 'Liman Uğrağı Talepleri',
    emptyRfqs: 'Kayıtlı açık veya geçmiş liman uğrağı talebi bulunmuyor.',
    flaggedCertsPrefix: 'Bayraklanan zorunlu belge / bilinmeyen gemi bilgisi',
    inspectOffersBtn: 'Teklifleri ve Emsali Gör',
    offersTitle: 'Acente Proforma DA Teklifleri',
    acceptOfferBtn: 'Teklifi Kabul Et (Uğrak + Activity Kanıtı)',
    benchmarkLabel: 'Liman Maliyet Emsali (Onaylı Anonim Medyan)',
    benchmarkInsufficient: 'Yeterli veri yok (en az 5 onaylı DA gerekir)',
    portCallsTitle: 'Kayıtlı Liman Uğrakları & Final DA Sapması',
    emptyPortCalls: 'Henüz kabul edilmiş liman uğrağı yok.',
    notificationsTitle: 'Uygulama İçi Bildirimler',
    emptyNotifications: 'Yeni bildirim yok.',
    inboxSetupTitle: 'Şirket Operasyon E-posta Yönlendirmesi',
    inboxAddressLabel: 'CAELUS Gelen Kutusu Adresi',
    inboxDomainsLabel: 'Yetkili Gönderen Alan Adları (SPF/DKIM doğrulanır)',
    inboxDomainsPlaceholder: 'ornekdenizcilik.com.tr, ops.ornek.com',
    inboxSlugLabel: 'Şirket Kısa Adı (slug)',
    inboxRetainRawLabel: 'Ham e-postayı şirket PQC anahtarıyla (ML-KEM-768) şifreli sakla (varsayılan: çıkarım sonrası hemen sil)',
    inboxConsentBenchLabel: 'Anonimleştirilmiş DA tutarlarının liman maliyet emsaline (>= 5 örnek) katılmasına açık onay ver',
    saveInboxBtn: 'Gelen Kutusu Ayarlarını Kaydet',
    privacyNoticeTitle: 'Açık Veri ve Gizlilik Bildirimi',
    privacyNoticeBody: 'Yönlendirdiğiniz operasyon e-postaları (NOR, SOF, DA, ETA) önce SPF/DKIM alan adı sahipliği ile doğrulanır. Ham e-posta varsayılan olarak çıkarım tamamlanır tamamlanmaz silinir; saklama seçeneğini açarsanız yalnızca şirketinizin kuantum-dayanıklı kasa anahtarıyla şifrelenir. Verileriniz başka şirketlerle paylaşılmaz; yalnızca açık onay verdiğinizde kimliksiz medyan maliyet emsalinde kullanılır. Filo ve uğrak kayıtları filo yöneticisi onaylamadan asla değişmez.',
    reviewQueueTitle: 'İnsan Onay Kuyruğu (CAELUS Çekirdek Çıkarımları)',
    emptyQueue: 'Onay bekleyen e-posta çıkarımı bulunmuyor.',
    acceptExtractionBtn: 'Onayla (Document Kanıtı Yaz)',
    rejectExtractionBtn: 'Reddet',
    rawPurgedLabel: 'Ham e-posta silindi',
    rawEncryptedLabel: 'PQC şifreli saklandı',
    coverageTitle: 'Tek-Liman Kıyıbaşı Kapsama Puan Kartı',
    coverageSubtitle: 'Bir sonraki limana geçmeden önce hedef limandaki doğrulanmış acente, römorkör/kılavuz, otorite, line-up ve aktif RFQ kapsamını ölçün.',
    presetPorts: {
      NLRTM: 'Rotterdam (NLRTM)',
      SGSIN: 'Singapur (SGSIN)',
      USHOU: 'Houston (USHOU)',
      BRSSZ: 'Santos (BRSSZ)',
      TRMER: 'Mersin (TRMER)',
      GRPIR: 'Pire (GRPIR)',
    },
    portInputPlaceholder: 'UN/LOCODE (örn. NLRTM)',
    loadCoverageBtn: 'Limanı Ölç',
    kpiAgentsVerified: 'Doğrulanmış Acente Payı',
    kpiTugsPilots: 'Römorkör & Kılavuz',
    kpiAuthorities: 'Listelenen Otoriteler',
    kpiLineup: 'Line-up Kapsama',
    kpiActiveOwners: 'Aktif Armatör',
    kpiOpenRfqs: 'Açık RFQ',
    kpiBenchmarkSamples: 'Onaylı DA Emsal Örneği',
    lineupActive: 'AKTİF BESLEME',
    lineupNone: 'BESLEME YOK',
    noDataText: "VERİ YOK",
    domainProofTitle: "Alan Adı Sahipliği (DNS TXT)",
    domainProofHelp: "Listelenen her alan adı, aşağıdaki TXT kaydını alan adının kendisine ya da _caelus-verify alt adına ekleyip doğruladığınızda sayılır. O zamana kadar bu alan adından gelen e-posta işlenmez.",
    domainProofVerified: "DOĞRULANDI",
    domainProofPending: "KAYIT BEKLENİYOR",
    domainProofCheckBtn: "DNS'i Kontrol Et",
    domainProofLastChecked: "Son kontrol",
    unknownText: 'bilinmiyor',
    serviceLabels: {
      husbandry: 'Husbandry',
      crew_change: 'Mürettebat Değişimi',
      bunkers: 'Yakıt (Bunker)',
      provisions: 'Kumanya',
      fresh_water: 'Tatlı Su',
      sludge_disposal: 'Atık / MARPOL',
      spares_customs: 'Yedek Parça Gümrük',
    },
    lineLabels: {
      port_dues: 'Liman Resmi',
      pilotage: 'Kılavuzluk',
      towage: 'Römorkör',
      mooring: 'Palamar',
      agency_fee: 'Acente Ücreti',
      light_dues: 'Fener / Tahlisiye',
      customs_health: 'Gümrük & Sağlık',
      launch_boat: 'Servis Motoru',
      waste_marpol: 'Atık Alım',
      other: 'Diğer',
    },
  },
  en: {
    title: 'Port-Call RFQ Marketplace, Inbox Twin & Port Coverage',
    subtitle: 'Owner port-call RFQs, verified agent Proforma DA offers, company email twin (CAELUS Core), and one-port beachhead scoreboard.',
    tabRfq: 'Port-Call Marketplace',
    tabInbox: 'Inbox to Company Twin',
    tabCoverage: 'Port Coverage Scoreboard',
    refreshBtn: 'Refresh',
    signInRequiredNote: 'Sign in to your company account in Fleet Studio to open RFQs, submit agent offers, or review inbox extractions.',
    viewerReadOnlyNote: 'Viewer role cannot accept offers or inbox extractions; at least fleet_manager role is required.',
    companySelectorLabel: 'Active Company',
    rfqFormTitle: 'New Port-Call Request (RFQ) — Port-Entry Certificate Pre-Check',
    shipLabel: 'Fleet Vessel',
    portLabel: 'Port (UN/LOCODE)',
    etaFromLabel: 'ETA Window Start',
    etaToLabel: 'ETA Window End',
    daysLabel: 'Days Alongside',
    cargoLabel: 'Cargo Type',
    servicesLabel: 'Services Needed',
    createRfqBtn: 'Publish RFQ',
    rfqListTitle: 'Port-Call Requests',
    emptyRfqs: 'No open or awarded port-call requests yet.',
    flaggedCertsPrefix: 'Flagged statutory certificates / unknown vessel specs',
    inspectOffersBtn: 'Inspect Offers & Benchmark',
    offersTitle: 'Agent Proforma DA Offers',
    acceptOfferBtn: 'Accept Offer (Port Call + Activity Evidence)',
    benchmarkLabel: 'Port Cost Benchmark (Consented Anonymised Median)',
    benchmarkInsufficient: 'Not enough data (requires at least 5 consented DAs)',
    portCallsTitle: 'Recorded Port Calls & Final DA Variance',
    emptyPortCalls: 'No accepted port calls yet.',
    notificationsTitle: 'In-App Notifications',
    emptyNotifications: 'No notifications yet.',
    inboxSetupTitle: 'Company Ops Email Forwarding',
    inboxAddressLabel: 'CAELUS Inbox Address',
    inboxDomainsLabel: 'Owned Sender Domains (SPF/DKIM verified)',
    inboxDomainsPlaceholder: 'shippingcompany.com, ops.shippingcompany.com',
    inboxSlugLabel: 'Company Mailbox Slug',
    inboxRetainRawLabel: 'Store raw email encrypted with company PQC key (ML-KEM-768) (default: delete immediately after extraction)',
    inboxConsentBenchLabel: 'Explicitly consent to include anonymised DA totals in port cost benchmarks (>= 5 samples)',
    saveInboxBtn: 'Save Inbox Settings',
    privacyNoticeTitle: 'Plain-Language Data & Privacy Notice',
    privacyNoticeBody: 'Forwarded ops emails (NOR, SOF, DA, ETA) are checked for sending-domain ownership and SPF/DKIM pass before processing. Raw emails are deleted immediately after extraction unless you explicitly opt in to company-key encrypted retention. Your emails are never shared across companies; only anonymised DA aggregates are used in port benchmarks when you grant explicit consent. Nothing changes your fleet or port calls until a fleet_manager accepts the suggestion.',
    reviewQueueTitle: 'Human Review Queue (CAELUS Core Extractions)',
    emptyQueue: 'No inbox extraction suggestions waiting for review.',
    acceptExtractionBtn: 'Accept (Write Document Evidence)',
    rejectExtractionBtn: 'Reject',
    rawPurgedLabel: 'Raw email purged',
    rawEncryptedLabel: 'Encrypted with company vault key',
    coverageTitle: 'One-Port Beachhead Scoreboard',
    coverageSubtitle: 'Track verified agent share, identified tugs/pilots, authorities, line-up coverage, active owners, and open RFQs for one target port before expanding.',
    presetPorts: {
      NLRTM: 'Rotterdam (NLRTM)',
      SGSIN: 'Singapore (SGSIN)',
      USHOU: 'Houston (USHOU)',
      BRSSZ: 'Santos (BRSSZ)',
      TRMER: 'Mersin (TRMER)',
      GRPIR: 'Piraeus (GRPIR)',
    },
    portInputPlaceholder: 'UN/LOCODE (e.g. NLRTM)',
    loadCoverageBtn: 'Score Port',
    kpiAgentsVerified: 'Verified Agents Share',
    kpiTugsPilots: 'Tugs & Pilots Identified',
    kpiAuthorities: 'Authorities Listed',
    kpiLineup: 'Line-Up Coverage',
    kpiActiveOwners: 'Active Owners',
    kpiOpenRfqs: 'Open RFQs',
    kpiBenchmarkSamples: 'Consented DA Samples',
    lineupActive: 'ACTIVE FEED',
    lineupNone: 'NO FEED',
    noDataText: "NO DATA",
    domainProofTitle: "Domain Ownership (DNS TXT)",
    domainProofHelp: "Each listed domain counts once you add the TXT record below on the domain itself or on its _caelus-verify name and check it. Until then, mail from that domain is not processed.",
    domainProofVerified: "VERIFIED",
    domainProofPending: "AWAITING RECORD",
    domainProofCheckBtn: "Check DNS",
    domainProofLastChecked: "Last checked",
    unknownText: 'unknown',
    serviceLabels: {
      husbandry: 'Husbandry',
      crew_change: 'Crew Change',
      bunkers: 'Bunkers',
      provisions: 'Provisions',
      fresh_water: 'Fresh Water',
      sludge_disposal: 'Sludge / MARPOL',
      spares_customs: 'Spares & Customs',
    },
    lineLabels: {
      port_dues: 'Port Dues',
      pilotage: 'Pilotage',
      towage: 'Towage',
      mooring: 'Mooring',
      agency_fee: 'Agency Fee',
      light_dues: 'Light Dues',
      customs_health: 'Customs & Health',
      launch_boat: 'Launch Boat',
      waste_marpol: 'MARPOL Waste',
      other: 'Other',
    },
  },
  el: {
    title: 'Αγορά Προσεγγίσεων Λιμένα, Εισερχόμενα Εταιρείας & Κάλυψη Λιμένα',
    subtitle: 'Αιτήματα RFQ πλοιοκτητών, προσφορές Proforma DA πρακτόρων, ψηφιακό δίδυμο email (Πυρήνας CAELUS) και πίνακας κάλυψης λιμένα.',
    tabRfq: 'Αγορά Προσεγγίσεων',
    tabInbox: 'Εισερχόμενα Εταιρείας',
    tabCoverage: 'Κάλυψη Λιμένα',
    refreshBtn: 'Ανανέωση',
    signInRequiredNote: 'Συνδεθείτε στον εταιρικό λογαριασμό στο Στούντιο Στόλου για RFQ, προσφορές ή έγκριση εξαγωγών.',
    viewerReadOnlyNote: 'Ο ρόλος viewer δεν μπορεί να εγκρίνει προσφορές ή εξαγωγές· απαιτείται τουλάχιστον fleet_manager.',
    companySelectorLabel: 'Ενεργή Εταιρεία',
    rfqFormTitle: 'Νέο Αίτημα Προσέγγισης (RFQ) — Έλεγχος Πιστοποιητικών',
    shipLabel: 'Πλοίο Στόλου',
    portLabel: 'Λιμένας (UN/LOCODE)',
    etaFromLabel: 'Έναρξη ETA',
    etaToLabel: 'Λήξη ETA',
    daysLabel: 'Ημέρες Παραμονής',
    cargoLabel: 'Φορτίο',
    servicesLabel: 'Απαιτούμενες Υπηρεσίες',
    createRfqBtn: 'Δημοσίευση RFQ',
    rfqListTitle: 'Αιτήματα Προσέγγισης Λιμένα',
    emptyRfqs: 'Δεν υπάρχουν ακόμη αιτήματα προσέγγισης.',
    flaggedCertsPrefix: 'Επισημασμένα πιστοποιητικά / άγνωστα στοιχεία πλοίου',
    inspectOffersBtn: 'Προβολή Προσφορών & Δείκτη',
    offersTitle: 'Προσφορές Proforma DA Πρακτόρων',
    acceptOfferBtn: 'Αποδοχή Προσφοράς (Προσέγγιση + Activity)',
    benchmarkLabel: 'Δείκτης Κόστους Λιμένα (Διάμεσος >= 5 DA)',
    benchmarkInsufficient: 'Ανεπαρκή δεδομένα (απαιτούνται >= 5 συναινετικά DA)',
    portCallsTitle: 'Καταχωρημένες Προσεγγίσεις & Απόκλιση Final DA',
    emptyPortCalls: 'Δεν υπάρχουν ακόμη εγκεκριμένες προσεγγίσεις.',
    notificationsTitle: 'Ειδοποιήσεις Εφαρμογής',
    emptyNotifications: 'Καμία ειδοποίηση.',
    inboxSetupTitle: 'Προώθηση Εταιρικών Email Λειτουργίας',
    inboxAddressLabel: 'Διεύθυνση CAELUS Inbox',
    inboxDomainsLabel: 'Εξουσιοδοτημένοι Τομείς Αποστολέα (SPF/DKIM)',
    inboxDomainsPlaceholder: 'shippingcompany.gr, ops.company.gr',
    inboxSlugLabel: 'Σύντομο Όνομα Εταιρείας (slug)',
    inboxRetainRawLabel: 'Κρυπτογραφημένη διατήρηση email με κλειδί PQC (προεπιλογή: άμεση διαγραφή μετά την εξαγωγή)',
    inboxConsentBenchLabel: 'Ρητή συναίνεση για ανώνυμη συμμετοχή σε δείκτες κόστους λιμένα (>= 5 δείγματα)',
    saveInboxBtn: 'Αποθήκευση Ρυθμίσεων',
    privacyNoticeTitle: 'Σαφής Ενημέρωση Δεδομένων & Απορρήτου',
    privacyNoticeBody: 'Τα προωθημένα email ελέγχονται με SPF/DKIM. Τα ακατέργαστα email διαγράφονται αμέσως μετά την εξαγωγή εκτός εάν επιλέξετε κρυπτογραφημένη διατήρηση με εταιρικό κλειδί. Δεν κοινοποιούνται σε άλλες εταιρείες και καμία αλλαγή δεν εφαρμόζεται χωρίς έγκριση fleet_manager.',
    reviewQueueTitle: 'Ουρά Ανθρώπινης Έγκρισης (Πυρήνας CAELUS)',
    emptyQueue: 'Καμία εκκρεμής πρόταση εξαγωγής.',
    acceptExtractionBtn: 'Έγκριση (Εγγραφή Document)',
    rejectExtractionBtn: 'Απόρριψη',
    rawPurgedLabel: 'Διαγράφηκε μετά την εξαγωγή',
    rawEncryptedLabel: 'Κρυπτογραφημένο PQC',
    coverageTitle: 'Πίνακας Κάλυψης Στοχευμένου Λιμένα',
    coverageSubtitle: 'Μετρήστε το ποσοστό επαληθευμένων πρακτόρων, ρυμουλκών/πλοηγών, αρχών, line-up, ενεργών πλοιοκτητών και ανοιχτών RFQ.',
    presetPorts: {
      NLRTM: 'Ρότερνταμ (NLRTM)',
      SGSIN: 'Σιγκαπούρη (SGSIN)',
      USHOU: 'Χιούστον (USHOU)',
      BRSSZ: 'Σάντος (BRSSZ)',
      TRMER: 'Μερσίνη (TRMER)',
      GRPIR: 'Πειραιάς (GRPIR)',
    },
    portInputPlaceholder: 'UN/LOCODE (π.χ. NLRTM)',
    loadCoverageBtn: 'Έλεγχος Λιμένα',
    kpiAgentsVerified: 'Επαληθευμένοι Πράκτορες',
    kpiTugsPilots: 'Ρυμουλκά & Πλοηγοί',
    kpiAuthorities: 'Λιμενικές Αρχές',
    kpiLineup: 'Κάλυψη Line-Up',
    kpiActiveOwners: 'Ενεργοί Πλοιοκτήτες',
    kpiOpenRfqs: 'Ανοιχτά RFQ',
    kpiBenchmarkSamples: 'Συναινετικά Δείγματα DA',
    lineupActive: 'ΕΝΕΡΓΗ ΡΟΗ',
    lineupNone: 'ΧΩΡΙΣ ΡΟΗ',
    noDataText: "ΧΩΡΙΣ ΔΕΔΟΜΕΝΑ",
    domainProofTitle: "Κυριότητα Τομέα (DNS TXT)",
    domainProofHelp: "Κάθε τομέας μετράει μόλις προσθέσετε την παρακάτω εγγραφή TXT στον ίδιο τον τομέα ή στο όνομα _caelus-verify και την ελέγξετε. Μέχρι τότε, η αλληλογραφία από αυτόν τον τομέα δεν επεξεργάζεται.",
    domainProofVerified: "ΕΠΑΛΗΘΕΥΜΕΝΟ",
    domainProofPending: "ΑΝΑΜΟΝΗ ΕΓΓΡΑΦΗΣ",
    domainProofCheckBtn: "Έλεγχος DNS",
    domainProofLastChecked: "Τελευταίος έλεγχος",
    unknownText: 'άγνωστο',
    serviceLabels: {
      husbandry: 'Husbandry',
      crew_change: 'Αλλαγή Πληρώματος',
      bunkers: 'Καύσιμα',
      provisions: 'Εφόδια',
      fresh_water: 'Γλυκό Νερό',
      sludge_disposal: 'Απόβλητα MARPOL',
      spares_customs: 'Ανταλλακτικά / Τελωνείο',
    },
    lineLabels: {
      port_dues: 'Λιμενικά Τέλη',
      pilotage: 'Πλοήγηση',
      towage: 'Ρυμούλκηση',
      mooring: 'Πρόσδεση',
      agency_fee: 'Αμοιβή Πράκτορα',
      light_dues: 'Φαρικά Τέλη',
      customs_health: 'Τελωνείο & Υγεία',
      launch_boat: 'Λάντζα',
      waste_marpol: 'Απόβλητα MARPOL',
      other: 'Λοιπά',
    },
  },
  fr: {
    title: 'Place de Marché Escales, Boîte Opérations & Couverture Portuaire',
    subtitle: 'Demandes RFQ armateurs, devis Proforma DA vérifiés, jumeau e-mail entreprise (Noyau CAELUS) et tableau de couverture portuaire.',
    tabRfq: 'Marché Escales (RFQ)',
    tabInbox: 'Boîte Jumeau Entreprise',
    tabCoverage: 'Couverture Portuaire',
    refreshBtn: 'Actualiser',
    signInRequiredNote: 'Connectez-vous à votre compte entreprise dans le Studio Flotte pour publier un RFQ ou valider des extractions.',
    viewerReadOnlyNote: 'Le rôle viewer ne peut pas accepter d’offres ni d’extractions ; le rôle fleet_manager minimum est requis.',
    companySelectorLabel: 'Entreprise Active',
    rfqFormTitle: 'Nouvelle Demande d’Escale (RFQ) — Pré-contrôle Certificats',
    shipLabel: 'Navire de la Flotte',
    portLabel: 'Port (UN/LOCODE)',
    etaFromLabel: 'Début Fenêtre ETA',
    etaToLabel: 'Fin Fenêtre ETA',
    daysLabel: 'Jours à Quai',
    cargoLabel: 'Type de Cargaison',
    servicesLabel: 'Services Demandés',
    createRfqBtn: 'Publier le RFQ',
    rfqListTitle: 'Demandes d’Escale',
    emptyRfqs: 'Aucune demande d’escale enregistrée.',
    flaggedCertsPrefix: 'Certificats obligatoires / données navire manquantes',
    inspectOffersBtn: 'Voir Offres & Médiane',
    offersTitle: 'Offres Proforma DA des Agents',
    acceptOfferBtn: 'Accepter l’Offre (Escale + Preuve Activity)',
    benchmarkLabel: 'Repère de Coût Portuaire (Médiane Anonyme >= 5 DA)',
    benchmarkInsufficient: 'Données insuffisantes (minimum 5 DA consentis)',
    portCallsTitle: 'Escales Enregistrées & Écart DA Final',
    emptyPortCalls: 'Aucune escale acceptée pour le moment.',
    notificationsTitle: 'Notifications Intégrées',
    emptyNotifications: 'Aucune notification.',
    inboxSetupTitle: 'Transfert des E-mails d’Opérations',
    inboxAddressLabel: 'Adresse de Réception CAELUS',
    inboxDomainsLabel: 'Domaines Expéditeurs Autorisés (SPF/DKIM)',
    inboxDomainsPlaceholder: 'armement.fr, ops.armement.fr',
    inboxSlugLabel: 'Identifiant Boîte (slug)',
    inboxRetainRawLabel: 'Conserver l’e-mail brut chiffré clé PQC (par défaut : suppression immédiate après extraction)',
    inboxConsentBenchLabel: 'Consentir à inclure les totaux DA anonymisés dans les repères portuaires (>= 5 échantillons)',
    saveInboxBtn: 'Enregistrer la Boîte',
    privacyNoticeTitle: 'Notice Claire de Confidentialité',
    privacyNoticeBody: 'Les e-mails transférés sont vérifiés via SPF/DKIM. Les e-mails bruts sont supprimés immédiatement après extraction sauf option explicite de conservation chiffrée par clé entreprise. Aucune donnée n’est partagée entre entreprises hors agrégats anonymisés avec consentement explicite. Rien ne modifie votre flotte sans validation fleet_manager.',
    reviewQueueTitle: 'File de Validation Humaine (Noyau CAELUS)',
    emptyQueue: 'Aucune suggestion d’extraction en attente.',
    acceptExtractionBtn: 'Valider (Preuve Document)',
    rejectExtractionBtn: 'Rejeter',
    rawPurgedLabel: 'Brut supprimé',
    rawEncryptedLabel: 'Chiffré PQC',
    coverageTitle: 'Tableau de Bord Port Cible',
    coverageSubtitle: 'Mesurez la part d’agents vérifiés, remorqueurs/pilotes identifiés, autorités, line-up, armateurs actifs et RFQ ouverts pour un port cible.',
    presetPorts: {
      NLRTM: 'Rotterdam (NLRTM)',
      SGSIN: 'Singapour (SGSIN)',
      USHOU: 'Houston (USHOU)',
      BRSSZ: 'Santos (BRSSZ)',
      TRMER: 'Mersin (TRMER)',
      GRPIR: 'Le Pirée (GRPIR)',
    },
    portInputPlaceholder: 'UN/LOCODE (ex. NLRTM)',
    loadCoverageBtn: 'Mesurer le Port',
    kpiAgentsVerified: 'Part Agents Vérifiés',
    kpiTugsPilots: 'Remorqueurs & Pilotes',
    kpiAuthorities: 'Autorités Listées',
    kpiLineup: 'Couverture Line-Up',
    kpiActiveOwners: 'Armateurs Actifs',
    kpiOpenRfqs: 'RFQ Ouverts',
    kpiBenchmarkSamples: 'Échantillons DA Consentis',
    lineupActive: 'FLUX ACTIF',
    lineupNone: 'AUCUN FLUX',
    noDataText: "AUCUNE DONNÉE",
    domainProofTitle: "Propriété du Domaine (DNS TXT)",
    domainProofHelp: "Chaque domaine listé compte dès que vous ajoutez l'enregistrement TXT ci-dessous sur le domaine lui-même ou sur son nom _caelus-verify, puis le vérifiez. D'ici là, le courrier de ce domaine n'est pas traité.",
    domainProofVerified: "VÉRIFIÉ",
    domainProofPending: "ENREGISTREMENT ATTENDU",
    domainProofCheckBtn: "Vérifier le DNS",
    domainProofLastChecked: "Dernière vérification",
    unknownText: 'inconnu',
    serviceLabels: {
      husbandry: 'Consignation',
      crew_change: 'Relève Équipage',
      bunkers: 'Soutes',
      provisions: 'Avitaillement',
      fresh_water: 'Eau Douce',
      sludge_disposal: 'Déchets MARPOL',
      spares_customs: 'Pièces & Douane',
    },
    lineLabels: {
      port_dues: 'Droits de Port',
      pilotage: 'Pilotage',
      towage: 'Remorquage',
      mooring: 'Lamanage',
      agency_fee: 'Honoraires Agence',
      light_dues: 'Droits de Phare',
      customs_health: 'Douane & Santé',
      launch_boat: 'Vedette',
      waste_marpol: 'Déchets MARPOL',
      other: 'Autre',
    },
  },
};
