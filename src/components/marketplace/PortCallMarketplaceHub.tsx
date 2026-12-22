import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AGENCY_PREFILL_COPY, matchShipByImo, subscribeAgencyPrefill, type AgencyRequestPrefill } from '../../domain/marketplace/agencyRequestPrefill';
import {
  Briefcase,
  Mail,
  ShieldCheck,
  RefreshCw,
  Bell,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  MapPin,
} from 'lucide-react';
import { useI18n, type CaelusLocale } from '../../i18n';
import {
  DA_LINE_CODES,
  RFQ_SERVICE_CODES,
  type DaLineCode,
  type DaLineItem,
  type PortCostBenchmark,
  type RfqServiceCode,
} from '../../domain/marketplace/daBenchmarkAndVariance';

type HubTabId = 'rfq' | 'inbox' | 'coverage';

interface CompanyMembershipSummary {
  id: string;
  legal_name: string;
  role: 'owner' | 'admin' | 'fleet_manager' | 'viewer';
}

interface CompanyShipSummary {
  id: string;
  imo: string;
  name: string;
  ship_type: string | null;
  gross_tonnage: number | null;
}

interface RfqSummary {
  id: string;
  owner_company_id: string;
  vessel_imo: string;
  vessel_name: string;
  ship_category: string;
  unlocode: string;
  eta_from_utc: string;
  eta_to_utc: string;
  days_alongside: number;
  cargo_type: string | null;
  cargo_quantity: number | null;
  cargo_unit: string | null;
  services: string[];
  flagged_missing_certificates: Array<{ id: string; title_tr: string; title_en: string; status: string }>;
  status: 'open' | 'awarded' | 'cancelled';
  offer_count?: number;
}

interface OfferSummary {
  id: string;
  request_id: string;
  agent_company_id: string;
  agent_entity_id: string;
  agent_entity_name?: string;
  agent_company_name?: string;
  currency: string;
  total_amount: number;
  valid_until_utc: string;
  notes: string | null;
  status: string;
  lines: DaLineItem[];
  port_cost_benchmark?: PortCostBenchmark;
}

interface PortCallSummary {
  id: string;
  vessel_imo: string;
  vessel_name: string;
  unlocode: string;
  terminal_name: string | null;
  proforma_currency: string | null;
  proforma_total: number | null;
  final_da_currency: string | null;
  final_da_total: number | null;
  final_da_variance: { delta_amount: number; delta_pct: number | null } | null;
  evidence_id: string | null;
  source_kind: string;
  status: string;
}

interface NotificationItem {
  id: string;
  kind: string;
  title: string;
  body: string;
  read_at: string | null;
  created_at: string;
}

interface InboxSettingsSummary {
  company_id: string;
  inbox_slug: string;
  inbox_address: string;
  allowed_sender_domains: string[];
  retain_encrypted_raw: boolean;
  consent_anonymised_benchmarks: boolean;
  vault_key_id: string;
  daily_neuron_budget: number;
  neurons_used_today: number;
  domain_proofs?: InboxDomainProof[];
}

interface InboxDomainProof {
  domain: string;
  verified: boolean;
  verified_utc: string | null;
  last_checked_utc: string | null;
  last_check_detail: string | null;
  txt_record_names: string[];
  txt_record_value: string;
}

interface InboxExtractionItem {
  id: string;
  doc_kind: string;
  subject: string;
  envelope_from: string;
  source_snippet: string;
  confidence: number;
  status: 'pending' | 'accepted' | 'rejected';
  spf_result: string;
  dkim_result: string;
  raw_encrypted_retained: boolean;
  raw_purged_utc: string | null;
  applied_evidence_id: string | null;
  extracted: {
    vessel_imo: string | null;
    vessel_name: string | null;
    unlocode: string | null;
    port_name: string | null;
    eta_utc: string | null;
    nor_tendered_utc: string | null;
    all_fast_utc: string | null;
    sailed_utc: string | null;
    agent_name: string | null;
    terminal_name: string | null;
    cargo_type: string | null;
    currency: string | null;
    total_amount: number | null;
  };
}

interface PortCoverageSummary {
  db_bound: boolean;
  /** false when nothing could be counted (no database): every figure below is then null. */
  data_available?: boolean;
  unlocode: string;
  country_iso2: string;
  agents_total: number | null;
  agents_verified: number | null;
  agents_claimed: number | null;
  agents_verified_share_pct: number | null;
  tugs_identified: number | null;
  pilots_identified: number | null;
  tugs_and_pilots_verified: number | null;
  authorities_listed: number | null;
  authorities_verified: number | null;
  lineup_coverage: {
    has_active_feed: boolean;
    approved_extractors: number;
    pending_proposals: number;
  } | null;
  active_owners: number | null;
  active_offering_agents: number | null;
  open_rfqs: number | null;
  awarded_port_calls: number | null;
  consented_da_samples: number | null;
  benchmark_min_samples: number;
  benchmark_ready: boolean | null;
  fetched_at_utc: string;
}

const UTC_FORMAT_HINT = 'YYYY-MM-DDTHH:MM:SSZ';
const COVERAGE_PRESETS = ['NLRTM', 'SGSIN', 'USHOU', 'BRSSZ', 'TRMER', 'GRPIR'] as const;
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

/** A count the server could not measure stays "no data"; it is never shown as 0. */
function formatCoverageCount(value: number | null | undefined, noDataText: string): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : noDataText;
}

const MARKETPLACE_COPY: Record<CaelusLocale, HubCopy> = {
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

export interface PortCallMarketplaceHubProps {
  initialUnlocode?: string;
}

export const PortCallMarketplaceHub: React.FC<PortCallMarketplaceHubProps> = ({
  initialUnlocode = '',
}) => {
  const { locale } = useI18n();
  const copy = MARKETPLACE_COPY[locale] ?? MARKETPLACE_COPY.en;

  const [activeTab, setActiveTab] = useState<HubTabId>('coverage');
  const [companies, setCompanies] = useState<CompanyMembershipSummary[]>([]);
  const [activeCompanyId, setActiveCompanyId] = useState<string>('');
  const [ships, setShips] = useState<CompanyShipSummary[]>([]);
  const [rfqs, setRfqs] = useState<RfqSummary[]>([]);
  const [selectedRfqId, setSelectedRfqId] = useState<string | null>(null);
  const [selectedRfqOffers, setSelectedRfqOffers] = useState<OfferSummary[]>([]);
  const [selectedBenchmark, setSelectedBenchmark] = useState<PortCostBenchmark | null>(null);
  const [portCalls, setPortCalls] = useState<PortCallSummary[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  // RFQ creation form state
  const [formShipId, setFormShipId] = useState<string>('');
  const [formPort, setFormPort] = useState<string>(initialUnlocode);
  const [formEtaFrom, setFormEtaFrom] = useState<string>('');
  const [formEtaTo, setFormEtaTo] = useState<string>('');
  const [formDays, setFormDays] = useState<string>('3');
  const [formCargo, setFormCargo] = useState<string>('');
  const [formServices, setFormServices] = useState<RfqServiceCode[]>(['husbandry']);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  // Inbox state
  const [inboxSettings, setInboxSettings] = useState<InboxSettingsSummary | null>(null);
  const [inboxSlugInput, setInboxSlugInput] = useState<string>('');
  const [inboxDomainsInput, setInboxDomainsInput] = useState<string>('');
  const [retainRawInput, setRetainRawInput] = useState<boolean>(false);
  const [consentBenchInput, setConsentBenchInput] = useState<boolean>(false);
  const [extractions, setExtractions] = useState<InboxExtractionItem[]>([]);

  // Coverage scoreboard state
  const [coveragePortInput, setCoveragePortInput] = useState<string>(initialUnlocode);
  const [coverage, setCoverage] = useState<PortCoverageSummary | null>(null);

  // Prompt 27 (Part A.10): a port page can hand over its port (and ship) for a one-click agency request.
  const prefillCopy = AGENCY_PREFILL_COPY[locale] ?? AGENCY_PREFILL_COPY.en;
  const hubRef = useRef<HTMLElement | null>(null);
  const [prefill, setPrefill] = useState<AgencyRequestPrefill | null>(null);
  useEffect(
    () =>
      subscribeAgencyPrefill((p) => {
        setPrefill(p);
        setActiveTab('rfq');
        setFormPort(p.unlocode);
        setCoveragePortInput(p.unlocode);
        // The arrival window is the user's to enter; the old example dates are not carried over.
        setFormEtaFrom('');
        setFormEtaTo('');
        hubRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      }),
    []
  );
  const prefillShip = prefill ? matchShipByImo(ships, prefill.shipImo) : null;
  useEffect(() => {
    if (prefillShip) setFormShipId(prefillShip.id);
  }, [prefillShip]);

  const activeCompany = companies.find((c) => c.id === activeCompanyId) ?? null;
  const canMutate = activeCompany ? activeCompany.role !== 'viewer' : false;
  const canAdmin = activeCompany ? activeCompany.role === 'owner' || activeCompany.role === 'admin' : false;

  const loadCoverage = useCallback(async (portCode: string) => {
    const clean = portCode.trim().toUpperCase();
    if (!/^[A-Z]{2}[A-Z0-9]{3}$/.test(clean)) return;
    try {
      const res = await fetch(`/api/v1/marketplace/port-coverage?unlocode=${encodeURIComponent(clean)}`);
      if (!res.ok) return;
      const data = (await res.json()) as PortCoverageSummary & { ok?: boolean };
      if (data.ok) setCoverage(data);
    } catch {
      // keep clean non-error UI
    }
  }, []);

  const refreshWorkspace = useCallback(async () => {
    try {
      const meRes = await fetch('/api/v1/auth/me');
      let nextCompanyId = activeCompanyId;
      if (meRes.ok) {
        const meData = (await meRes.json()) as {
          companies?: CompanyMembershipSummary[];
        };
        const list = Array.isArray(meData.companies) ? meData.companies : [];
        setCompanies(list);
        if (!nextCompanyId && list.length > 0) {
          nextCompanyId = list[0].id;
          setActiveCompanyId(nextCompanyId);
        }
      }

      const [rfqRes, pcRes, notifRes] = await Promise.all([
        fetch(`/api/v1/marketplace/requests${nextCompanyId ? `?company_id=${encodeURIComponent(nextCompanyId)}` : ''}`),
        fetch(`/api/v1/marketplace/port-calls${nextCompanyId ? `?company_id=${encodeURIComponent(nextCompanyId)}` : ''}`),
        fetch(`/api/v1/marketplace/notifications${nextCompanyId ? `?company_id=${encodeURIComponent(nextCompanyId)}` : ''}`),
      ]);

      if (rfqRes.ok) {
        const d = (await rfqRes.json()) as { requests?: RfqSummary[] };
        setRfqs(Array.isArray(d.requests) ? d.requests : []);
      }
      if (pcRes.ok) {
        const d = (await pcRes.json()) as { port_calls?: PortCallSummary[] };
        setPortCalls(Array.isArray(d.port_calls) ? d.port_calls : []);
      }
      if (notifRes.ok) {
        const d = (await notifRes.json()) as { notifications?: NotificationItem[] };
        setNotifications(Array.isArray(d.notifications) ? d.notifications : []);
      }

      if (nextCompanyId) {
        const [shipRes, setRes, extRes] = await Promise.all([
          fetch(`/api/v1/companies/${encodeURIComponent(nextCompanyId)}/ships`),
          fetch(`/api/v1/inbox/settings?company_id=${encodeURIComponent(nextCompanyId)}`),
          fetch(`/api/v1/inbox/extractions?company_id=${encodeURIComponent(nextCompanyId)}`),
        ]);
        if (shipRes.ok) {
          const sd = (await shipRes.json()) as { ships?: CompanyShipSummary[] };
          const sList = Array.isArray(sd.ships) ? sd.ships : [];
          setShips(sList);
          if (!formShipId && sList.length > 0) setFormShipId(sList[0].id);
        }
        if (setRes.ok) {
          const isd = (await setRes.json()) as { settings?: InboxSettingsSummary | null };
          const st = isd.settings ?? null;
          setInboxSettings(st);
          if (st) {
            setInboxSlugInput(st.inbox_slug);
            setInboxDomainsInput(st.allowed_sender_domains.join(', '));
            setRetainRawInput(st.retain_encrypted_raw);
            setConsentBenchInput(st.consent_anonymised_benchmarks);
          }
        }
        if (extRes.ok) {
          const ed = (await extRes.json()) as { extractions?: InboxExtractionItem[] };
          setExtractions(Array.isArray(ed.extractions) ? ed.extractions : []);
        }
      }
    } catch {
      // fail silently without throwing console errors
    }
  }, [activeCompanyId, formShipId]);

  useEffect(() => {
    void loadCoverage(coveragePortInput);
  }, [loadCoverage, coveragePortInput]);

  useEffect(() => {
    void refreshWorkspace();
  }, [refreshWorkspace]);

  const inspectRfqOffers = async (rfqId: string) => {
    setSelectedRfqId(rfqId);
    try {
      const res = await fetch(`/api/v1/marketplace/requests/${encodeURIComponent(rfqId)}`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        offers?: OfferSummary[];
        port_cost_benchmark?: PortCostBenchmark;
      };
      setSelectedRfqOffers(Array.isArray(data.offers) ? data.offers : []);
      setSelectedBenchmark(data.port_cost_benchmark ?? null);
    } catch {
      // ignore
    }
  };

  const handlePublishRfq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCompanyId || !formShipId || !canMutate) return;
    setActionMessage(null);
    const res = await fetch('/api/v1/marketplace/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        company_id: activeCompanyId,
        ship_id: formShipId,
        unlocode: formPort,
        eta_from_utc: formEtaFrom,
        eta_to_utc: formEtaTo,
        days_alongside: Number(formDays) || 2,
        cargo_type: formCargo || null,
        services: formServices,
      }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    setActionMessage(data.ok ? 'OK' : data.error || 'ERR');
    await refreshWorkspace();
    await loadCoverage(coveragePortInput);
  };

  const handleAcceptOffer = async (rfqId: string, offerId: string) => {
    if (!canMutate) return;
    const res = await fetch(`/api/v1/marketplace/requests/${encodeURIComponent(rfqId)}/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ offer_id: offerId }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    setActionMessage(data.ok ? 'OK' : data.error || 'ERR');
    await refreshWorkspace();
    await inspectRfqOffers(rfqId);
  };

  const handleSaveInbox = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCompanyId || !canAdmin) return;
    const domains = inboxDomainsInput
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await fetch('/api/v1/inbox/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        company_id: activeCompanyId,
        inbox_slug: inboxSlugInput || undefined,
        allowed_sender_domains: domains,
        retain_encrypted_raw: retainRawInput,
        consent_anonymised_benchmarks: consentBenchInput,
      }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    setActionMessage(data.ok ? 'OK' : data.error || 'ERR');
    await refreshWorkspace();
  };

  const [domainCheckBusy, setDomainCheckBusy] = useState<string | null>(null);

  const handleCheckDomainProof = async (domain: string) => {
    if (!activeCompanyId || !canAdmin) return;
    setDomainCheckBusy(domain);
    try {
      const res = await fetch('/api/v1/inbox/domains/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: activeCompanyId, domain }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; check?: { detail?: string } };
      setActionMessage(data.ok ? data.check?.detail || 'OK' : data.error || 'ERR');
    } catch {
      setActionMessage('DNS_LOOKUP_UNAVAILABLE');
    } finally {
      setDomainCheckBusy(null);
      await refreshWorkspace();
    }
  };

  const handleReviewExtraction = async (extractionId: string, decision: 'accept' | 'reject') => {
    if (!canMutate) return;
    const res = await fetch(`/api/v1/inbox/extractions/${encodeURIComponent(extractionId)}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    setActionMessage(data.ok ? 'OK' : data.error || 'ERR');
    await refreshWorkspace();
  };

  const toggleService = (svc: RfqServiceCode) => {
    setFormServices((prev) => (prev.includes(svc) ? prev.filter((x) => x !== svc) : [...prev, svc]));
  };

  const borderStyle = '1px solid var(--caelus-border-strong, #2d3748)';

  return (
    <section
      ref={hubRef}
      data-testid="port-call-marketplace-hub"
      aria-label={copy.title}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
        background: 'var(--caelus-surface, #0a0a0a)',
        color: 'var(--caelus-ink-primary, #f8fafc)',
        padding: '18px',
        borderRadius: '0px',
        border: borderStyle,
        width: '100%',
        maxWidth: '1240px',
        margin: '0 auto',
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, letterSpacing: '-0.01em' }}>
            {copy.title}
          </h2>
          <p style={{ margin: 0, fontSize: '12px', color: 'var(--caelus-ink-secondary, #cbd5e1)', lineHeight: 1.5 }}>
            {copy.subtitle}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {companies.length > 0 && (
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}>
              <span>{copy.companySelectorLabel}</span>
              <select
                data-testid="marketplace-company-select"
                value={activeCompanyId}
                onChange={(e) => setActiveCompanyId(e.target.value)}
                style={{
                  borderRadius: '0px',
                  border: borderStyle,
                  background: 'var(--caelus-bg, #000000)',
                  color: 'var(--caelus-ink-primary, #ffffff)',
                  padding: '5px 8px',
                  fontSize: '12px',
                }}
              >
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {`${c.legal_name} (${c.role})`}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            data-testid="marketplace-refresh-btn"
            onClick={() => {
              void refreshWorkspace();
              void loadCoverage(coveragePortInput);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 10px',
              borderRadius: '0px',
              border: borderStyle,
              background: 'transparent',
              color: 'var(--caelus-ink-primary, #ffffff)',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={13} />
            <span>{copy.refreshBtn}</span>
          </button>
        </div>
      </div>

      {/* Tab bar */}
      <div
        role="tablist"
        aria-label={copy.title}
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '6px',
          borderBottom: borderStyle,
          paddingBottom: '10px',
        }}
      >
        {(
          [
            { id: 'coverage' as const, label: copy.tabCoverage, icon: MapPin },
            { id: 'rfq' as const, label: copy.tabRfq, icon: Briefcase },
            { id: 'inbox' as const, label: copy.tabInbox, icon: Mail },
          ]
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`marketplace-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                borderRadius: '0px',
                border: borderStyle,
                background: active ? 'var(--caelus-ink-primary, #ffffff)' : 'transparent',
                color: active ? 'var(--caelus-bg, #000000)' : 'var(--caelus-ink-primary, #e2e8f0)',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Icon size={14} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {prefill && activeTab === 'rfq' && (
        <div
          role="status"
          data-testid="marketplace-prefill-banner"
          style={{ padding: '8px 12px', borderRadius: '0px', border: borderStyle, fontSize: '12px' }}
        >
          {prefillCopy.banner}
          {prefill.shipImo && !prefillShip ? ` ${prefillCopy.shipNotInCompany}` : ''}
        </div>
      )}

      {actionMessage && (
        <div
          data-testid="marketplace-action-status"
          style={{
            padding: '8px 12px',
            borderRadius: '0px',
            border: borderStyle,
            fontSize: '12px',
            fontWeight: 600,
          }}
        >
          {actionMessage}
        </div>
      )}

      {/* ── TAB 3 (Default): Part C One-Port Beachhead Scoreboard ── */}
      {activeTab === 'coverage' && (
        <div data-testid="marketplace-coverage-view" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700 }}>{copy.coverageTitle}</h3>
              <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--caelus-ink-secondary, #cbd5e1)' }}>
                {copy.coverageSubtitle}
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              {COVERAGE_PRESETS.map((code) => (
                <button
                  key={code}
                  type="button"
                  data-testid={`coverage-preset-${code.toLowerCase()}`}
                  aria-pressed={coveragePortInput === code}
                  onClick={() => setCoveragePortInput(code)}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '0px',
                    border: borderStyle,
                    background: coveragePortInput === code ? 'var(--caelus-ink-primary, #ffffff)' : 'transparent',
                    color: coveragePortInput === code ? 'var(--caelus-bg, #000000)' : 'var(--caelus-ink-primary, #ffffff)',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {copy.presetPorts[code]}
                </button>
              ))}
              <input
                type="text"
                data-testid="coverage-port-input"
                aria-label={copy.portLabel}
                placeholder={copy.portInputPlaceholder}
                value={coveragePortInput}
                onChange={(e) => setCoveragePortInput(e.target.value.toUpperCase())}
                style={{
                  width: '120px',
                  padding: '6px 8px',
                  borderRadius: '0px',
                  border: borderStyle,
                  background: 'var(--caelus-bg, #000000)',
                  color: 'var(--caelus-ink-primary, #ffffff)',
                  fontSize: '12px',
                }}
              />
              <button
                type="button"
                data-testid="coverage-load-btn"
                onClick={() => void loadCoverage(coveragePortInput)}
                style={{
                  padding: '6px 10px',
                  borderRadius: '0px',
                  border: borderStyle,
                  background: 'transparent',
                  color: 'var(--caelus-ink-primary, #ffffff)',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {copy.loadCoverageBtn}
              </button>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))',
              gap: '10px',
            }}
          >
            {[
              {
                id: 'agents-verified',
                label: copy.kpiAgentsVerified,
                value:
                  coverage && coverage.agents_verified_share_pct !== null && coverage.agents_total !== null
                    ? `${coverage.agents_verified_share_pct}% (${coverage.agents_verified}/${coverage.agents_total})`
                    : coverage && coverage.agents_verified !== null && coverage.agents_total !== null
                      ? `${coverage.agents_verified}/${coverage.agents_total}`
                      : copy.noDataText,
              },
              {
                id: 'tugs-pilots',
                label: copy.kpiTugsPilots,
                value:
                  coverage && coverage.tugs_identified !== null && coverage.pilots_identified !== null
                    ? `${coverage.tugs_identified + coverage.pilots_identified}`
                    : copy.noDataText,
              },
              {
                id: 'authorities',
                label: copy.kpiAuthorities,
                value: formatCoverageCount(coverage?.authorities_listed, copy.noDataText),
              },
              {
                id: 'lineup',
                label: copy.kpiLineup,
                value: !coverage?.lineup_coverage
                  ? copy.noDataText
                  : coverage.lineup_coverage.has_active_feed
                    ? copy.lineupActive
                    : copy.lineupNone,
              },
              {
                id: 'active-owners',
                label: copy.kpiActiveOwners,
                value: formatCoverageCount(coverage?.active_owners, copy.noDataText),
              },
              {
                id: 'open-rfqs',
                label: copy.kpiOpenRfqs,
                value: formatCoverageCount(coverage?.open_rfqs, copy.noDataText),
              },
              {
                id: 'benchmark-samples',
                label: copy.kpiBenchmarkSamples,
                value:
                  coverage && coverage.consented_da_samples !== null
                    ? `${coverage.consented_da_samples}/${coverage.benchmark_min_samples}`
                    : copy.noDataText,
              },
            ].map((card) => (
              <div
                key={card.id}
                data-testid={`coverage-kpi-${card.id}`}
                style={{
                  padding: '12px',
                  borderRadius: '0px',
                  border: borderStyle,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <span style={{ fontSize: '11px', color: 'var(--caelus-ink-secondary, #cbd5e1)', fontWeight: 600 }}>
                  {card.label}
                </span>
                <strong style={{ fontSize: '18px', fontWeight: 700 }}>{card.value}</strong>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── TAB 1: Part A Port-Call RFQ Marketplace ── */}
      {activeTab === 'rfq' && (
        <div data-testid="marketplace-rfq-view" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {!activeCompany && (
            <div style={{ padding: '10px 12px', borderRadius: '0px', border: borderStyle, fontSize: '12px' }}>
              {copy.signInRequiredNote}
            </div>
          )}
          {activeCompany && !canMutate && (
            <div style={{ padding: '10px 12px', borderRadius: '0px', border: borderStyle, fontSize: '12px' }}>
              {copy.viewerReadOnlyNote}
            </div>
          )}

          {activeCompany && canMutate && (
            <form
              onSubmit={handlePublishRfq}
              data-testid="marketplace-rfq-form"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                padding: '14px',
                borderRadius: '0px',
                border: borderStyle,
              }}
            >
              <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700 }}>{copy.rfqFormTitle}</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                  <span>{copy.shipLabel}</span>
                  <select
                    value={formShipId}
                    onChange={(e) => setFormShipId(e.target.value)}
                    style={{ padding: '6px', borderRadius: '0px', border: borderStyle, background: 'var(--caelus-bg, #000)', color: 'var(--caelus-ink-primary, #fff)' }}
                  >
                    {ships.map((s) => (
                      <option key={s.id} value={s.id}>
                        {`${s.name} (IMO ${s.imo})`}
                      </option>
                    ))}
                  </select>
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                  <span>{copy.portLabel}</span>
                  <input
                    type="text"
                    value={formPort}
                    onChange={(e) => setFormPort(e.target.value.toUpperCase())}
                    style={{ padding: '6px', borderRadius: '0px', border: borderStyle, background: 'var(--caelus-bg, #000)', color: 'var(--caelus-ink-primary, #fff)' }}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                  <span>{copy.etaFromLabel}</span>
                  <input
                    type="text"
                    value={formEtaFrom}
                    placeholder={UTC_FORMAT_HINT}
                    onChange={(e) => setFormEtaFrom(e.target.value)}
                    style={{ padding: '6px', borderRadius: '0px', border: borderStyle, background: 'var(--caelus-bg, #000)', color: 'var(--caelus-ink-primary, #fff)' }}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                  <span>{copy.etaToLabel}</span>
                  <input
                    type="text"
                    value={formEtaTo}
                    placeholder={UTC_FORMAT_HINT}
                    onChange={(e) => setFormEtaTo(e.target.value)}
                    style={{ padding: '6px', borderRadius: '0px', border: borderStyle, background: 'var(--caelus-bg, #000)', color: 'var(--caelus-ink-primary, #fff)' }}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                  <span>{copy.daysLabel}</span>
                  <input
                    type="number"
                    min="0.5"
                    step="0.5"
                    value={formDays}
                    onChange={(e) => setFormDays(e.target.value)}
                    style={{ padding: '6px', borderRadius: '0px', border: borderStyle, background: 'var(--caelus-bg, #000)', color: 'var(--caelus-ink-primary, #fff)' }}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                  <span>{copy.cargoLabel}</span>
                  <input
                    type="text"
                    value={formCargo}
                    onChange={(e) => setFormCargo(e.target.value)}
                    style={{ padding: '6px', borderRadius: '0px', border: borderStyle, background: 'var(--caelus-bg, #000)', color: 'var(--caelus-ink-primary, #fff)' }}
                  />
                </label>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                <span style={{ fontSize: '12px', fontWeight: 600 }}>{copy.servicesLabel}</span>
                {RFQ_SERVICE_CODES.map((svc) => (
                  <label key={svc} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}>
                    <input
                      type="checkbox"
                      checked={formServices.includes(svc)}
                      onChange={() => toggleService(svc)}
                    />
                    <span>{copy.serviceLabels[svc]}</span>
                  </label>
                ))}
              </div>

              <div>
                <button
                  type="submit"
                  data-testid="marketplace-publish-rfq-btn"
                  style={{
                    padding: '8px 14px',
                    borderRadius: '0px',
                    border: borderStyle,
                    background: 'var(--caelus-ink-primary, #ffffff)',
                    color: 'var(--caelus-bg, #000000)',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {copy.createRfqBtn}
                </button>
              </div>
            </form>
          )}

          {/* RFQs list */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700 }}>{copy.rfqListTitle}</h3>
            {rfqs.length === 0 ? (
              <p style={{ margin: 0, fontSize: '12px', color: 'var(--caelus-ink-secondary, #cbd5e1)' }}>{copy.emptyRfqs}</p>
            ) : (
              rfqs.map((r) => (
                <div
                  key={r.id}
                  data-testid={`marketplace-rfq-${r.id}`}
                  style={{
                    padding: '12px',
                    borderRadius: '0px',
                    border: borderStyle,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                    <strong>{`${r.vessel_name} (${r.vessel_imo}) — ${r.unlocode} · ${r.status.toUpperCase()}`}</strong>
                    <button
                      type="button"
                      onClick={() => void inspectRfqOffers(r.id)}
                      style={{
                        padding: '4px 10px',
                        borderRadius: '0px',
                        border: borderStyle,
                        background: 'transparent',
                        color: 'var(--caelus-ink-primary, #fff)',
                        fontSize: '11px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {copy.inspectOffersBtn}
                    </button>
                  </div>
                  {r.flagged_missing_certificates.length > 0 && (
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11px' }}>
                      <AlertTriangle size={13} />
                      <span>{`${copy.flaggedCertsPrefix}: ${r.flagged_missing_certificates.length}`}</span>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Offers + Port Cost Benchmark */}
          {selectedRfqId && (
            <div style={{ padding: '14px', borderRadius: '0px', border: borderStyle, display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700 }}>{copy.offersTitle}</h3>
              {selectedBenchmark && (
                <div data-testid="marketplace-benchmark-card" style={{ padding: '8px 10px', border: borderStyle, fontSize: '12px' }}>
                  <strong>{copy.benchmarkLabel}</strong>
                  {' — '}
                  {selectedBenchmark.status === 'ready' && selectedBenchmark.median_total !== null
                    ? `${selectedBenchmark.currency} ${selectedBenchmark.median_total.toFixed(2)} (${selectedBenchmark.sample_count})`
                    : `${copy.benchmarkInsufficient} (${selectedBenchmark.sample_count}/${selectedBenchmark.min_samples_required})`}
                </div>
              )}
              {selectedRfqOffers.map((o) => (
                <div key={o.id} style={{ padding: '10px', border: borderStyle, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <strong>{`${o.agent_entity_name ?? o.agent_entity_id} — ${o.currency} ${o.total_amount.toFixed(2)}`}</strong>
                    {canMutate && o.status === 'submitted' && (
                      <button
                        type="button"
                        onClick={() => void handleAcceptOffer(selectedRfqId, o.id)}
                        style={{
                          padding: '6px 10px',
                          borderRadius: '0px',
                          border: borderStyle,
                          background: 'var(--caelus-ink-primary, #ffffff)',
                          color: 'var(--caelus-bg, #000000)',
                          fontSize: '11px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {copy.acceptOfferBtn}
                      </button>
                    )}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', fontSize: '11px' }}>
                    {o.lines.map((l, idx) => (
                      <span key={`${o.id}-${idx}`}>
                        {`${DA_LINE_CODES.includes(l.line_code) ? copy.lineLabels[l.line_code] : l.line_code}: ${l.amount.toFixed(2)} ${l.currency}`}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Recorded Port Calls + Notifications */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '12px' }}>
            <div style={{ padding: '12px', borderRadius: '0px', border: borderStyle, display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <h3 style={{ margin: 0, fontSize: '13px', fontWeight: 700 }}>{copy.portCallsTitle}</h3>
              {portCalls.length === 0 ? (
                <span style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary, #cbd5e1)' }}>{copy.emptyPortCalls}</span>
              ) : (
                portCalls.map((pc) => (
                  <div key={pc.id} style={{ fontSize: '12px', borderTop: borderStyle, paddingTop: '6px' }}>
                    <strong>{`${pc.vessel_name} · ${pc.unlocode}`}</strong>
                    {' — '}
                    <span>
                      {pc.final_da_total !== null
                        ? `${pc.final_da_currency ?? ''} ${pc.final_da_total.toFixed(2)}`
                        : pc.proforma_total !== null
                          ? `${pc.proforma_currency ?? ''} ${pc.proforma_total.toFixed(2)}`
                          : copy.unknownText}
                    </span>
                  </div>
                ))
              )}
            </div>

            <div style={{ padding: '12px', borderRadius: '0px', border: borderStyle, display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Bell size={13} />
                <h3 style={{ margin: 0, fontSize: '13px', fontWeight: 700 }}>{copy.notificationsTitle}</h3>
              </div>
              {notifications.length === 0 ? (
                <span style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary, #cbd5e1)' }}>{copy.emptyNotifications}</span>
              ) : (
                notifications.slice(0, 6).map((n) => (
                  <div key={n.id} style={{ fontSize: '12px', borderTop: borderStyle, paddingTop: '6px' }}>
                    <strong>{n.title}</strong>
                    <div style={{ fontSize: '11px', color: 'var(--caelus-ink-secondary, #cbd5e1)' }}>{n.body}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── TAB 2: Part B Inbox-to-Company-Twin ── */}
      {activeTab === 'inbox' && (
        <div data-testid="marketplace-inbox-view" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Plain-language Data & Privacy Notice */}
          <div
            data-testid="inbox-privacy-notice"
            style={{
              padding: '12px 14px',
              borderRadius: '0px',
              border: borderStyle,
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 700 }}>
              <ShieldCheck size={14} />
              <span>{copy.privacyNoticeTitle}</span>
            </div>
            <p style={{ margin: 0, fontSize: '12px', color: 'var(--caelus-ink-secondary, #cbd5e1)', lineHeight: 1.55 }}>
              {copy.privacyNoticeBody}
            </p>
          </div>

          {!activeCompany ? (
            <div style={{ padding: '10px 12px', borderRadius: '0px', border: borderStyle, fontSize: '12px' }}>
              {copy.signInRequiredNote}
            </div>
          ) : (
            <>
              {!canMutate && (
                <div style={{ padding: '10px 12px', borderRadius: '0px', border: borderStyle, fontSize: '12px' }}>
                  {copy.viewerReadOnlyNote}
                </div>
              )}

              <form
                onSubmit={handleSaveInbox}
                data-testid="inbox-settings-form"
                style={{
                  padding: '14px',
                  borderRadius: '0px',
                  border: borderStyle,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700 }}>{copy.inboxSetupTitle}</h3>
                {inboxSettings && (
                  <div style={{ fontSize: '12px' }}>
                    <strong>{copy.inboxAddressLabel}</strong>
                    {': '}
                    <code>{inboxSettings.inbox_address}</code>
                  </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                    <span>{copy.inboxSlugLabel}</span>
                    <input
                      type="text"
                      value={inboxSlugInput}
                      onChange={(e) => setInboxSlugInput(e.target.value)}
                      disabled={!canAdmin}
                      style={{ padding: '6px', borderRadius: '0px', border: borderStyle, background: 'var(--caelus-bg, #000)', color: 'var(--caelus-ink-primary, #fff)' }}
                    />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                    <span>{copy.inboxDomainsLabel}</span>
                    <input
                      type="text"
                      placeholder={copy.inboxDomainsPlaceholder}
                      value={inboxDomainsInput}
                      onChange={(e) => setInboxDomainsInput(e.target.value)}
                      disabled={!canAdmin}
                      style={{ padding: '6px', borderRadius: '0px', border: borderStyle, background: 'var(--caelus-bg, #000)', color: 'var(--caelus-ink-primary, #fff)' }}
                    />
                  </label>
                </div>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
                  <input
                    type="checkbox"
                    checked={retainRawInput}
                    onChange={(e) => setRetainRawInput(e.target.checked)}
                    disabled={!canAdmin}
                  />
                  <span>{copy.inboxRetainRawLabel}</span>
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
                  <input
                    type="checkbox"
                    checked={consentBenchInput}
                    onChange={(e) => setConsentBenchInput(e.target.checked)}
                    disabled={!canAdmin}
                  />
                  <span>{copy.inboxConsentBenchLabel}</span>
                </label>
                {canAdmin && (
                  <div>
                    <button
                      type="submit"
                      data-testid="inbox-save-settings-btn"
                      style={{
                        padding: '8px 14px',
                        borderRadius: '0px',
                        border: borderStyle,
                        background: 'var(--caelus-ink-primary, #ffffff)',
                        color: 'var(--caelus-bg, #000000)',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {copy.saveInboxBtn}
                    </button>
                  </div>
                )}
              </form>

              {inboxSettings && (inboxSettings.domain_proofs ?? []).length > 0 && (
                <div
                  data-testid="inbox-domain-proofs"
                  style={{
                    padding: '14px',
                    borderRadius: '0px',
                    border: borderStyle,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700 }}>{copy.domainProofTitle}</h3>
                  <p style={{ margin: 0, fontSize: '12px', color: 'var(--caelus-ink-secondary, #cbd5e1)', lineHeight: 1.55 }}>
                    {copy.domainProofHelp}
                  </p>
                  {(inboxSettings.domain_proofs ?? []).map((proof) => (
                    <div
                      key={proof.domain}
                      data-testid={`inbox-domain-proof-${proof.domain}`}
                      data-verified={String(proof.verified)}
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        padding: '10px',
                        borderRadius: '0px',
                        border: borderStyle,
                        fontSize: '12px',
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0, flex: '1 1 260px' }}>
                        <strong>{proof.domain}</strong>
                        <code style={{ wordBreak: 'break-all' }}>{`TXT ${proof.txt_record_names.join(' | ')}`}</code>
                        <code style={{ wordBreak: 'break-all' }}>{proof.txt_record_value}</code>
                        {proof.last_checked_utc && (
                          <span style={{ color: 'var(--caelus-ink-secondary, #cbd5e1)' }}>
                            {`${copy.domainProofLastChecked}: ${proof.last_checked_utc.replace('T', ' ').slice(0, 16)} UTC`}
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontWeight: 700 }}>
                          {proof.verified ? copy.domainProofVerified : copy.domainProofPending}
                        </span>
                        {canAdmin && (
                          <button
                            type="button"
                            data-testid={`inbox-domain-proof-check-${proof.domain}`}
                            disabled={domainCheckBusy !== null}
                            onClick={() => {
                              void handleCheckDomainProof(proof.domain);
                            }}
                            style={{
                              padding: '6px 10px',
                              borderRadius: '0px',
                              border: borderStyle,
                              background: 'transparent',
                              color: 'var(--caelus-ink-primary, #ffffff)',
                              fontSize: '12px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            {copy.domainProofCheckBtn}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Human Review Queue */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700 }}>{copy.reviewQueueTitle}</h3>
                {extractions.length === 0 ? (
                  <p style={{ margin: 0, fontSize: '12px', color: 'var(--caelus-ink-secondary, #cbd5e1)' }}>{copy.emptyQueue}</p>
                ) : (
                  extractions.map((item) => (
                    <div
                      key={item.id}
                      data-testid={`inbox-extraction-${item.id}`}
                      style={{
                        padding: '12px',
                        borderRadius: '0px',
                        border: borderStyle,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', fontSize: '12px' }}>
                        <strong>{`[${item.doc_kind}] ${item.extracted.vessel_name ?? copy.unknownText} · ${item.extracted.unlocode ?? item.extracted.port_name ?? copy.unknownText}`}</strong>
                        <span>{item.raw_encrypted_retained ? copy.rawEncryptedLabel : copy.rawPurgedLabel}</span>
                      </div>
                      <p style={{ margin: 0, fontSize: '11px', color: 'var(--caelus-ink-secondary, #cbd5e1)' }}>
                        {item.source_snippet}
                      </p>
                      {item.status === 'pending' && canMutate && (
                        <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                          <button
                            type="button"
                            onClick={() => void handleReviewExtraction(item.id, 'accept')}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '6px 10px',
                              borderRadius: '0px',
                              border: borderStyle,
                              background: 'var(--caelus-ink-primary, #ffffff)',
                              color: 'var(--caelus-bg, #000000)',
                              fontSize: '11px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            <CheckCircle2 size={13} />
                            <span>{copy.acceptExtractionBtn}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleReviewExtraction(item.id, 'reject')}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '6px 10px',
                              borderRadius: '0px',
                              border: borderStyle,
                              background: 'transparent',
                              color: 'var(--caelus-ink-primary, #ffffff)',
                              fontSize: '11px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            <XCircle size={13} />
                            <span>{copy.rejectExtractionBtn}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
};
