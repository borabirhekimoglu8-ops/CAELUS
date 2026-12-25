import React, { useCallback, useEffect, useState } from 'react';
import {
  Radio,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
  Copy,
  Check,
  Play,
  Square,
  Usb,
  Link2,
  Wifi,
} from 'lucide-react';
import { pickLocaleText, useI18n, type CaelusLocale } from '../i18n';
import {
  buildDesktopStationCommands,
  DEFAULT_DESKTOP_STATION_CONFIG,
  fetchDesktopSerialPorts,
  fetchDesktopStationStatus,
  isNativeStationVisible,
  linkDesktopStationToCompany,
  startDesktopStation,
  stopDesktopStation,
  type DesktopSerialPortInfo,
  type DesktopStationInputMode,
  type DesktopStationStatus,
  type LinkDesktopStationResult,
} from '../network/stationDesktopBridge';
import {
  refreshHeardShipsFromDesktop,
  useLocalHeardShips,
} from '../network/heardShipsStore';
import { isAndroidTauriRuntime } from '../platform/mobilePlatform';

export interface CaelusNetworkPanelProps {
  /** Test / preview override to render the desktop "İstasyonum" station panel outside Tauri. */
  forceDesktopStation?: boolean;
  /** Test / preview override to render Android Tauri UDP-only station UI without mutating global UA. */
  forceAndroidPlatform?: boolean;
}

interface PublicStationSummary {
  station_id: string;
  label: string;
  station_kind: 'shore' | 'ship' | 'desktop';
  lat: number | null;
  lon: number | null;
  precision_deg: number;
  messages_per_hour: number;
  unique_vessels_24h: number;
  range_nm: number;
  uptime_7d_pct: number;
  total_messages: number;
  pro_unlocked: boolean;
  last_seen_utc: string | null;
}

interface NetworkCoverageResponse {
  ok: boolean;
  db_bound: boolean;
  active_stations: number;
  quarantined_stations: number;
  live_vessels: number;
  messages_last_hour: number;
  stations: PublicStationSummary[];
  free_tier_capacity: {
    d1_daily_write_limit: number;
    worker_daily_request_limit: number;
    estimated_max_raw_messages_per_day_free_plan: number;
    aggregation_window_s: number;
  };
  contributor_programme: {
    min_avg_vessels_per_day: number;
    min_uptime_7d_pct: number;
  };
  fetched_at_utc: string;
}

interface MyStationEntry {
  station_id: string;
  label: string;
  station_kind: 'shore' | 'ship' | 'desktop';
  status: 'active' | 'quarantined';
  quarantine_reason: string | null;
  public_lat: number | null;
  public_lon: number | null;
  location_opt_in: boolean;
  linked_to_company: boolean;
  total_messages: number;
  total_dropped: number;
  range_nm: number;
  avg_vessels_per_day_7d: number;
  uptime_7d_pct: number;
  active_hours_7d: number;
  pro_unlocked: boolean;
  created_utc: string;
  last_seen_utc: string | null;
}

interface MyStationsResponse {
  ok: boolean;
  signed_in: boolean;
  company_pro_unlocked: boolean;
  thresholds: {
    min_avg_vessels_per_day: number;
    min_uptime_7d_pct: number;
  };
  stations: MyStationEntry[];
  fetched_at_utc: string;
}

interface NetworkCopy {
  sectionTitle: string;
  sectionSubtitle: string;
  tabCoverage: string;
  tabMyStation: string;
  refreshBtn: string;
  kpiActiveStations: string;
  kpiLiveVessels: string;
  kpiMsgHour: string;
  kpiQuarantined: string;
  colStation: string;
  colKind: string;
  colCoords: string;
  colMsgHour: string;
  colVessels24h: string;
  colRangeNm: string;
  colUptime7d: string;
  colPro: string;
  emptyStations: string;
  privacyNote: string;
  proRuleSummary: string;
  proUnlockedBadge: string;
  proInProgressBadge: string;
  statusActive: string;
  statusQuarantined: string;
  lookupPlaceholder: string;
  lookupBtn: string;
  setupHeading: string;
  setupSub: string;
  copyCmdBtn: string;
  copiedBtn: string;
  kindShore: string;
  kindShip: string;
  kindDesktop: string;
  avgVesselsLabel: string;
  uptimeLabel: string;
  capacityLabel: string;
  unknownCoord: string;
}

interface DesktopStationCopy {
  title: string;
  subtitle: string;
  statusRunning: string;
  statusStopped: string;
  stationIdLabel: string;
  batchesSentLabel: string;
  sentencesReceivedLabel: string;
  lastFlushLabel: string;
  lastErrorLabel: string;
  notFlushedYet: string;
  inputModeLabel: string;
  modeUdp: string;
  modeSerial: string;
  udpAddressLabel: string;
  serialPortLabel: string;
  baudRateLabel: string;
  refreshPortsBtn: string;
  serialEmpty: string;
  startBtn: string;
  stopBtn: string;
  workingBtn: string;
  linkCompanyBtn: string;
  linkingBtn: string;
  linkSuccessCompany: string;
  linkSuccessAnon: string;
  linkFailedPrefix: string;
  heardHeading: string;
  colMmsi: string;
  colVesselName: string;
  colSog: string;
  colPosition: string;
  colHeardUtc: string;
  heardEmpty: string;
  unknownValue: string;
  isolationTitle: string;
  isolationBody: string;
  gplSeparationBody: string;
  androidUdpOnlyNotice: string;
}

const NETWORK_COPY: Record<CaelusLocale, NetworkCopy> = {
  tr: {
    sectionTitle: 'CAELUS Ağı — Küresel Gönüllü & Gemi AIS Alıcı Ağı',
    sectionSubtitle: 'Kıyı gönüllüleri ve Starlink bağlı müşteri gemilerinden Ed25519 imzalı, gümrüksüz/anahtarsız canlı AIS kapsama ağı.',
    tabCoverage: 'Genel Kapsama Haritası',
    tabMyStation: 'İstasyonum & Katkı Programı',
    refreshBtn: 'Ağı Yenile',
    kpiActiveStations: 'Aktif İstasyon',
    kpiLiveVessels: 'Ağ Canlı Gemi',
    kpiMsgHour: 'Mesaj / Saat',
    kpiQuarantined: 'Karantina',
    colStation: 'İSTASYON',
    colKind: 'TÜR',
    colCoords: 'KONUM (0.1°)',
    colMsgHour: 'MESAJ/SA',
    colVessels24h: '24S GEMİ',
    colRangeNm: 'MENZİL (NM)',
    colUptime7d: '7G ÇALIŞMA',
    colPro: 'CAELUS PRO',
    emptyStations: 'Henüz bağlı aktif alıcı istasyonu yok. İlk istasyonu kurmak için İstasyonum sekmesindeki komutu çalıştırın.',
    privacyNote: 'Gizlilik: Açık haritada istasyon konumları açık onay olmadıkça 0.1° hassasiyete yuvarlanır; operatör kimliği yayımlanmaz.',
    proRuleSummary: 'Katkı Programı: 7 gün ortalamasında günde en az 10 tekil gemi ve %90 çalışma süresi sağlayan istasyon bağlı hesapta CAELUS Pro açar.',
    proUnlockedBadge: 'CAELUS PRO AÇIK',
    proInProgressBadge: 'GELİŞİMDE',
    statusActive: 'AKTİF',
    statusQuarantined: 'KARANTİNA',
    lookupPlaceholder: 'İstasyon kimliği sorgula (stn_...)',
    lookupBtn: 'Sorgula',
    setupHeading: 'Hızlı İstasyon Kurulumu (Dış AIS-catcher UDP -> caelus-station)',
    setupSub: 'Gemilerde yalnızca mürettebat/Starlink internetine bağlayın; köprüüstü seyir veya OT ağına asla bağlamayın (IACS UR E26/E27).',
    copyCmdBtn: 'Komutu Kopyala',
    copiedBtn: 'Kopyalandı',
    kindShore: 'KIYI',
    kindShip: 'GEMİ',
    kindDesktop: 'MASAÜSTÜ',
    avgVesselsLabel: '7G Ort. Gemi/Gün',
    uptimeLabel: '7G Çalışma Süresi',
    capacityLabel: 'Ücretsiz Plan Kapasite (1 dk toplulaştırma)',
    unknownCoord: 'bilinmiyor',
  },
  en: {
    sectionTitle: 'CAELUS Network — Global Shore & Ship AIS Receiver Network',
    sectionSubtitle: 'Ed25519-signed, passwordless live AIS coverage from shore volunteers and Starlink-connected customer ships.',
    tabCoverage: 'Public Coverage',
    tabMyStation: 'My Station & Contributor Pro',
    refreshBtn: 'Refresh Network',
    kpiActiveStations: 'Active Stations',
    kpiLiveVessels: 'Network Vessels',
    kpiMsgHour: 'Messages / Hour',
    kpiQuarantined: 'Quarantined',
    colStation: 'STATION',
    colKind: 'TYPE',
    colCoords: 'POS (0.1°)',
    colMsgHour: 'MSG/H',
    colVessels24h: '24H SHIPS',
    colRangeNm: 'RANGE (NM)',
    colUptime7d: '7D UPTIME',
    colPro: 'CAELUS PRO',
    emptyStations: 'No active receiver stations reporting yet. Use the My Station tab to register your first shore or ship receiver.',
    privacyNote: 'Privacy: public station coordinates are rounded to 0.1° unless explicitly opted in; operator identity is never published.',
    proRuleSummary: 'Contributor Programme: stations averaging >= 10 unique vessels/day and >= 90% uptime over 7 days unlock CAELUS Pro for the linked account.',
    proUnlockedBadge: 'CAELUS PRO ACTIVE',
    proInProgressBadge: 'IN PROGRESS',
    statusActive: 'ACTIVE',
    statusQuarantined: 'QUARANTINED',
    lookupPlaceholder: 'Lookup station ID (stn_...)',
    lookupBtn: 'Lookup',
    setupHeading: 'Quick Station Setup (External AIS-catcher UDP -> caelus-station)',
    setupSub: 'On ships, connect ONLY to crew/Starlink internet — never to bridge navigation or OT networks (IACS UR E26/E27).',
    copyCmdBtn: 'Copy Command',
    copiedBtn: 'Copied',
    kindShore: 'SHORE',
    kindShip: 'SHIP',
    kindDesktop: 'DESKTOP',
    avgVesselsLabel: '7d Avg Ships/Day',
    uptimeLabel: '7d Uptime',
    capacityLabel: 'Free-Plan Capacity (60s aggregation)',
    unknownCoord: 'unknown',
  },
  el: {
    sectionTitle: 'Δίκτυο CAELUS — Παγκόσμιο Δίκτυο Δεκτών AIS Ακτής & Πλοίων',
    sectionSubtitle: 'Ζωντανή κάλυψη AIS με υπογραφή Ed25519 από εθελοντές ακτής και πλοία με Starlink.',
    tabCoverage: 'Δημόσια Κάλυψη',
    tabMyStation: 'Ο Σταθμός μου & CAELUS Pro',
    refreshBtn: 'Ανανέωση Δικτύου',
    kpiActiveStations: 'Ενεργοί Σταθμοί',
    kpiLiveVessels: 'Πλοία Δικτύου',
    kpiMsgHour: 'Μηνύματα / Ώρα',
    kpiQuarantined: 'Καραντίνα',
    colStation: 'ΣΤΑΘΜΟΣ',
    colKind: 'ΤΥΠΟΣ',
    colCoords: 'ΘΕΣΗ (0.1°)',
    colMsgHour: 'ΜΗΝ/Ω',
    colVessels24h: '24Ω ΠΛΟΙΑ',
    colRangeNm: 'ΕΜΒΕΛΕΙΑ (NM)',
    colUptime7d: '7Η ΛΕΙΤΟΥΡΓΙΑ',
    colPro: 'CAELUS PRO',
    emptyStations: 'Δεν υπάρχουν ακόμη ενεργοί σταθμοί. Χρησιμοποιήστε την καρτέλα Ο Σταθμός μου για εγκατάσταση.',
    privacyNote: 'Απόρρητο: οι συντεταγμένες στρογγυλοποιούνται σε 0.1° χωρίς ρητή συναίνεση· δεν δημοσιεύεται ταυτότητα χειριστή.',
    proRuleSummary: 'Πρόγραμμα Συνεισφοράς: >= 10 μοναδικά πλοία/ημέρα και >= 90% διαθεσιμότητα 7 ημερών ξεκλειδώνουν το CAELUS Pro.',
    proUnlockedBadge: 'CAELUS PRO ΕΝΕΡΓΟ',
    proInProgressBadge: 'ΣΕ ΕΞΕΛΙΞΗ',
    statusActive: 'ΕΝΕΡΓΟΣ',
    statusQuarantined: 'ΚΑΡΑΝΤΙΝΑ',
    lookupPlaceholder: 'Αναζήτηση ID σταθμού (stn_...)',
    lookupBtn: 'Αναζήτηση',
    setupHeading: 'Γρήγορη Ρύθμιση Σταθμού (Εξωτερικό AIS-catcher UDP -> caelus-station)',
    setupSub: 'Σε πλοία, σύνδεση ΜΟΝΟ σε internet πληρώματος/Starlink — ποτέ σε συστήματα γέφυρας ή OT (IACS UR E26/E27).',
    copyCmdBtn: 'Αντιγραφή Εντολής',
    copiedBtn: 'Αντιγράφηκε',
    kindShore: 'ΑΚΤΗ',
    kindShip: 'ΠΛΟΙΟ',
    kindDesktop: 'ΥΠΟΛΟΓΙΣΤΗΣ',
    avgVesselsLabel: 'Μ.Ο. Πλοία/Ημέρα (7η)',
    uptimeLabel: 'Διαθεσιμότητα 7η',
    capacityLabel: 'Χωρητικότητα Δωρεάν Πλάνου (60δ)',
    unknownCoord: 'άγνωστο',
  },
  fr: {
    sectionTitle: 'Réseau CAELUS — Réseau Mondial de Récepteurs AIS Côtiers & Navires',
    sectionSubtitle: 'Couverture AIS en direct signée Ed25519 depuis les stations côtières bénévoles et navires équipés Starlink.',
    tabCoverage: 'Couverture Publique',
    tabMyStation: 'Ma Station & Programme Pro',
    refreshBtn: 'Actualiser le Réseau',
    kpiActiveStations: 'Stations Actives',
    kpiLiveVessels: 'Navires Réseau',
    kpiMsgHour: 'Messages / Heure',
    kpiQuarantined: 'Quarantaine',
    colStation: 'STATION',
    colKind: 'TYPE',
    colCoords: 'POS (0.1°)',
    colMsgHour: 'MSG/H',
    colVessels24h: 'NAVIRES 24H',
    colRangeNm: 'PORTÉE (NM)',
    colUptime7d: 'DISPO 7J',
    colPro: 'CAELUS PRO',
    emptyStations: 'Aucune station active enregistrée. Utilisez Ma Station pour démarrer votre premier récepteur.',
    privacyNote: 'Confidentialité : positions arrondies à 0.1° sans consentement explicite ; aucune identité opérateur publiée.',
    proRuleSummary: 'Programme Contributeur : >= 10 navires uniques/jour en moyenne et >= 90 % de disponibilité sur 7 jours débloquent CAELUS Pro.',
    proUnlockedBadge: 'CAELUS PRO ACTIF',
    proInProgressBadge: 'EN COURS',
    statusActive: 'ACTIF',
    statusQuarantined: 'QUARANTAINE',
    lookupPlaceholder: 'Rechercher ID station (stn_...)',
    lookupBtn: 'Rechercher',
    setupHeading: 'Installation Rapide (AIS-catcher externe UDP -> caelus-station)',
    setupSub: 'À bord, connectez UNIQUEMENT au réseau équipage/Starlink — jamais à la passerelle ni au réseau OT (IACS UR E26/E27).',
    copyCmdBtn: 'Copier la Commande',
    copiedBtn: 'Copié',
    kindShore: 'CÔTE',
    kindShip: 'NAVIRE',
    kindDesktop: 'BUREAU',
    avgVesselsLabel: 'Moy. Navires/Jour (7j)',
    uptimeLabel: 'Disponibilité 7j',
    capacityLabel: 'Capacité Plan Gratuit (agrégation 60s)',
    unknownCoord: 'inconnu',
  },
};

function getDesktopStationCopy(locale: CaelusLocale): DesktopStationCopy {
  return pickLocaleText<DesktopStationCopy>(
    {
      tr: {
        title: 'İstasyonum',
        subtitle: 'Yerel masaüstü AIS alıcı akışı, Ed25519 kimliği ve şirket hesabı bağlantısı.',
        statusRunning: 'ÇALIŞIYOR',
        statusStopped: 'DURDURULDU',
        stationIdLabel: 'İstasyon Kimliği',
        batchesSentLabel: 'Gönderilen Paket',
        sentencesReceivedLabel: 'Alınan NMEA Satırı',
        lastFlushLabel: 'Son Gönderim (UTC)',
        lastErrorLabel: 'Son Hata',
        notFlushedYet: 'henüz gönderilmedi',
        inputModeLabel: 'Giriş Kaynağı',
        modeUdp: 'UDP (127.0.0.1:10110)',
        modeSerial: 'USB Seri Port',
        udpAddressLabel: 'Yerel UDP Dinleme Adresi',
        serialPortLabel: 'USB AIS Seri Portu',
        baudRateLabel: 'Baud Hızı',
        refreshPortsBtn: 'Portları Tara',
        serialEmpty: 'Bağlı USB AIS alıcısı bulunamadı',
        startBtn: 'İstasyonu Başlat',
        stopBtn: 'İstasyonu Durdur',
        workingBtn: 'İşleniyor...',
        linkCompanyBtn: 'Şirketime Bağla (Pro)',
        linkingBtn: 'Bağlanıyor...',
        linkSuccessCompany: 'İstasyon şirket hesabına imzalı olarak bağlandı',
        linkSuccessAnon: 'İstasyon imzalı olarak kaydedildi (oturum açılmadığı için şirket bağlantısı beklemede)',
        linkFailedPrefix: 'Bağlama başarısız',
        heardHeading: 'Yerel Olarak Duyulan Gemiler (Canlı AIVDM)',
        colMmsi: 'MMSI',
        colVesselName: 'GEMİ ADI',
        colSog: 'SOG (KN)',
        colPosition: 'KONUM',
        colHeardUtc: 'DUYULDU (UTC)',
        heardEmpty: 'Henüz yerel alıcıdan geçerli AIVDM mesajı duyulmadı.',
        unknownValue: 'bilinmiyor',
        isolationTitle: 'Gemi Ağı İzolasyonu (IACS UR E26/E27) ve Lisans Sınırı',
        isolationBody:
          'Gemilerde bu masaüstü istasyonunu yalnızca mürettebat veya Starlink internetine bağlayın; köprüüstü seyir veya OT ağlarına asla bağlamayın (IACS UR E26/E27).',
        gplSeparationBody:
          'Lisans sınırı: AIS-catcher GPL-3.0 lisanslıdır ve CAELUS içine gömülmez veya bağlanmaz; yalnızca kullanıcının ayrı kurduğu dış işlem olarak yerel UDP (127.0.0.1:10110) üzerinden veri aktarır.',
        androidUdpOnlyNotice:
          'Android istasyonu yalnızca uygulama açıkken yerel UDP (127.0.0.1:10110) dinler; USB seri AIS alıcıları Android sürümünde kapsam dışıdır.',
      },
      en: {
        title: 'My Station',
        subtitle: 'Local desktop AIS receiver stream, Ed25519 device identity, and company account link.',
        statusRunning: 'RUNNING',
        statusStopped: 'STOPPED',
        stationIdLabel: 'Station ID',
        batchesSentLabel: 'Batches Sent',
        sentencesReceivedLabel: 'NMEA Lines Received',
        lastFlushLabel: 'Last Flush (UTC)',
        lastErrorLabel: 'Last Error',
        notFlushedYet: 'not sent yet',
        inputModeLabel: 'Input Source',
        modeUdp: 'UDP (127.0.0.1:10110)',
        modeSerial: 'USB Serial Port',
        udpAddressLabel: 'Local UDP Listen Address',
        serialPortLabel: 'USB AIS Serial Port',
        baudRateLabel: 'Baud Rate',
        refreshPortsBtn: 'Scan Ports',
        serialEmpty: 'No USB AIS receiver connected',
        startBtn: 'Start Station',
        stopBtn: 'Stop Station',
        workingBtn: 'Working...',
        linkCompanyBtn: 'Link to My Company (Pro)',
        linkingBtn: 'Linking...',
        linkSuccessCompany: 'Station signed and linked to your company account',
        linkSuccessAnon: 'Station registered anonymously (sign in to link to your company)',
        linkFailedPrefix: 'Link failed',
        heardHeading: 'Locally Heard Vessels (Live AIVDM)',
        colMmsi: 'MMSI',
        colVesselName: 'VESSEL NAME',
        colSog: 'SOG (KN)',
        colPosition: 'POSITION',
        colHeardUtc: 'HEARD (UTC)',
        heardEmpty: 'No valid AIVDM messages decoded from the local receiver yet.',
        unknownValue: 'unknown',
        isolationTitle: 'Shipboard Isolation (IACS UR E26/E27) & Licence Boundary',
        isolationBody:
          'On ships, connect this desktop station ONLY to crew or Starlink internet — never to bridge navigation or OT networks (IACS UR E26/E27).',
        gplSeparationBody:
          'Licence boundary: AIS-catcher is GPL-3.0 and is never bundled or linked inside CAELUS; run it strictly as a separate user-installed external process feeding localhost UDP (127.0.0.1:10110).',
        androidUdpOnlyNotice:
          'Android station listens on local UDP (127.0.0.1:10110) only while the app is open; USB serial AIS receivers are out of scope on Android.',
      },
      el: {
        title: 'Ο Σταθμός μου',
        subtitle: 'Τοπική ροή δέκτη AIS υπολογιστή, ταυτότητα Ed25519 και σύνδεση εταιρικού λογαριασμού.',
        statusRunning: 'ΣΕ ΛΕΙΤΟΥΡΓΙΑ',
        statusStopped: 'ΣΤΑΜΑΤΗΜΕΝΟΣ',
        stationIdLabel: 'Κωδικός Σταθμού',
        batchesSentLabel: 'Απεσταλμένα Πακέτα',
        sentencesReceivedLabel: 'Γραμμές NMEA',
        lastFlushLabel: 'Τελευταία Αποστολή (UTC)',
        lastErrorLabel: 'Τελευταίο Σφάλμα',
        notFlushedYet: 'δεν στάλθηκε ακόμη',
        inputModeLabel: 'Πηγή Εισόδου',
        modeUdp: 'UDP (127.0.0.1:10110)',
        modeSerial: 'Σειριακή Θύρα USB',
        udpAddressLabel: 'Τοπική Διεύθυνση UDP',
        serialPortLabel: 'Σειριακή Θύρα USB AIS',
        baudRateLabel: 'Ρυθμός Baud',
        refreshPortsBtn: 'Σάρωση Θυρών',
        serialEmpty: 'Δεν βρέθηκε συνδεδεμένος δέκτης USB AIS',
        startBtn: 'Εκκίνηση Σταθμού',
        stopBtn: 'Διακοπή Σταθμού',
        workingBtn: 'Επεξεργασία...',
        linkCompanyBtn: 'Σύνδεση με την Εταιρεία μου (Pro)',
        linkingBtn: 'Σύνδεση...',
        linkSuccessCompany: 'Ο σταθμός υπογράφηκε και συνδέθηκε με τον εταιρικό λογαριασμό',
        linkSuccessAnon: 'Ο σταθμός καταχωρήθηκε ανώνυμα (συνδεθείτε για σύνδεση εταιρείας)',
        linkFailedPrefix: 'Αποτυχία σύνδεσης',
        heardHeading: 'Πλοία που Ακούστηκαν Τοπικά (Ζωντανό AIVDM)',
        colMmsi: 'MMSI',
        colVesselName: 'ΟΝΟΜΑ ΠΛΟΙΟΥ',
        colSog: 'SOG (KN)',
        colPosition: 'ΘΕΣΗ',
        colHeardUtc: 'ΛΗΨΗ (UTC)',
        heardEmpty: 'Δεν έχουν αποκωδικοποιηθεί ακόμη έγκυρα μηνύματα AIVDM από τον τοπικό δέκτη.',
        unknownValue: 'άγνωστο',
        isolationTitle: 'Απομόνωση Δικτύου Πλοίου (IACS UR E26/E27) & Όριο Άδειας',
        isolationBody:
          'Σε πλοία, συνδέστε τον σταθμό ΜΟΝΟ σε δίκτυο πληρώματος ή Starlink — ποτέ σε δίκτυα γέφυρας ή OT (IACS UR E26/E27).',
        gplSeparationBody:
          'Όριο άδειας: το AIS-catcher έχει άδεια GPL-3.0 και δεν ενσωματώνεται ποτέ στο CAELUS· εκτελείται μόνο ως ξεχωριστή εξωτερική διεργασία μέσω τοπικού UDP (127.0.0.1:10110).',
        androidUdpOnlyNotice:
          'Ο σταθμός Android ακούει μόνο τοπικό UDP (127.0.0.1:10110) όσο η εφαρμογή είναι ανοιχτή· οι σειριακοί δέκτες USB AIS είναι εκτός πεδίου στο Android.',
      },
      fr: {
        title: 'Ma Station',
        subtitle: 'Flux local du récepteur AIS bureau, identité Ed25519 et liaison au compte entreprise.',
        statusRunning: 'EN MARCHE',
        statusStopped: 'ARRÊTÉE',
        stationIdLabel: 'Identifiant Station',
        batchesSentLabel: 'Lots Envoyés',
        sentencesReceivedLabel: 'Lignes NMEA Reçues',
        lastFlushLabel: 'Dernier Envoi (UTC)',
        lastErrorLabel: 'Dernière Erreur',
        notFlushedYet: 'aucun envoi',
        inputModeLabel: 'Source d’Entrée',
        modeUdp: 'UDP (127.0.0.1:10110)',
        modeSerial: 'Port Série USB',
        udpAddressLabel: 'Adresse d’Écoute UDP Locale',
        serialPortLabel: 'Port Série AIS USB',
        baudRateLabel: 'Débit (Bauds)',
        refreshPortsBtn: 'Scanner les Ports',
        serialEmpty: 'Aucun récepteur AIS USB connecté',
        startBtn: 'Démarrer la Station',
        stopBtn: 'Arrêter la Station',
        workingBtn: 'En cours...',
        linkCompanyBtn: 'Lier à Mon Entreprise (Pro)',
        linkingBtn: 'Liaison...',
        linkSuccessCompany: 'Station signée et liée au compte de votre entreprise',
        linkSuccessAnon: 'Station enregistrée de manière anonyme (connectez-vous pour la lier)',
        linkFailedPrefix: 'Échec de liaison',
        heardHeading: 'Navires Captés Localement (AIVDM en direct)',
        colMmsi: 'MMSI',
        colVesselName: 'NOM DU NAVIRE',
        colSog: 'SOG (KN)',
        colPosition: 'POSITION',
        colHeardUtc: 'CAPTÉ (UTC)',
        heardEmpty: 'Aucun message AIVDM valide décodé depuis le récepteur local pour le moment.',
        unknownValue: 'inconnu',
        isolationTitle: 'Isolation Navire (IACS UR E26/E27) & Frontière de Licence',
        isolationBody:
          'À bord, connectez cette station UNIQUEMENT au réseau équipage ou Starlink — jamais aux réseaux passerelle ni OT (IACS UR E26/E27).',
        gplSeparationBody:
          'Frontière de licence : AIS-catcher est sous GPL-3.0 et n’est jamais intégré ni lié à CAELUS ; il s’exécute uniquement comme processus externe installé par l’utilisateur via UDP local (127.0.0.1:10110).',
        androidUdpOnlyNotice:
          "La station Android écoute uniquement en UDP local (127.0.0.1:10110) tant que l'application est ouverte ; les récepteurs AIS série USB sont hors périmètre sur Android.",
      },
    },
    locale
  );
}

export const CaelusNetworkPanel: React.FC<CaelusNetworkPanelProps> = ({
  forceDesktopStation = false,
  forceAndroidPlatform = false,
}) => {
  const { locale, fmtUtc } = useI18n();
  const copy = NETWORK_COPY[locale] ?? NETWORK_COPY.en;
  const desktopCopy = getDesktopStationCopy(locale);

  const isAndroid = Boolean(forceAndroidPlatform) || isAndroidTauriRuntime();
  const showDesktopStation =
    forceDesktopStation || Boolean(forceAndroidPlatform) || isNativeStationVisible();
  const heardShips = useLocalHeardShips();

  const [subTab, setSubTab] = useState<'coverage' | 'mystation'>(() =>
    showDesktopStation ? 'mystation' : 'coverage'
  );
  const [coverage, setCoverage] = useState<NetworkCoverageResponse | null>(null);
  const [myStations, setMyStations] = useState<MyStationsResponse | null>(null);
  const [lookupId, setLookupId] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  // Desktop "İstasyonum" state (active strictly when `showDesktopStation` is true)
  const [stationStatus, setStationStatus] = useState<DesktopStationStatus | null>(null);
  const [inputMode, setInputMode] = useState<DesktopStationInputMode>('udp');
  const [udpAddr, setUdpAddr] = useState<string>(DEFAULT_DESKTOP_STATION_CONFIG.udpListenAddr);
  const [serialPorts, setSerialPorts] = useState<DesktopSerialPortInfo[]>([]);
  const [selectedPort, setSelectedPort] = useState<string>('');
  const [baudRate, setBaudRate] = useState<number>(38_400);
  const [stationBusy, setStationBusy] = useState(false);
  const [portsBusy, setPortsBusy] = useState(false);
  const [linkingCompany, setLinkingCompany] = useState(false);
  const [linkResult, setLinkResult] = useState<LinkDesktopStationResult | null>(null);

  const loadNetwork = useCallback(async (stationQuery?: string) => {
    setLoading(true);
    try {
      const qs =
        stationQuery && /^stn_[0-9a-f]{24}$/.test(stationQuery.trim())
          ? `?station_id=${encodeURIComponent(stationQuery.trim())}`
          : '';
      const [covRes, myRes] = await Promise.all([
        fetch('/api/v1/network/coverage')
          .then((r) => (r.ok ? (r.json() as Promise<NetworkCoverageResponse>) : null))
          .catch(() => null),
        fetch(`/api/v1/network/my-stations${qs}`)
          .then((r) => (r.ok ? (r.json() as Promise<MyStationsResponse>) : null))
          .catch(() => null),
      ]);
      if (covRes?.ok) setCoverage(covRes);
      if (myRes?.ok) setMyStations(myRes);
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshSerialPorts = useCallback(async () => {
    if (isAndroid) return;
    setPortsBusy(true);
    try {
      const res = await fetchDesktopSerialPorts();
      setSerialPorts(res.ports);
      setSelectedPort((prev) => {
        if (prev && res.ports.some((p) => p.port_name === prev)) return prev;
        return res.ports[0]?.port_name ?? '';
      });
    } finally {
      setPortsBusy(false);
    }
  }, [isAndroid]);

  const refreshDesktopStation = useCallback(async () => {
    const [status] = await Promise.all([
      fetchDesktopStationStatus(),
      refreshHeardShipsFromDesktop(),
    ]);
    setStationStatus(status);
    if (isAndroid) {
      setInputMode('udp');
    } else if (status.input_mode === 'udp' || status.input_mode === 'serial') {
      setInputMode(status.input_mode);
    }
    if (status.udp_listen_addr) {
      setUdpAddr(status.udp_listen_addr);
    }
    if (!isAndroid && status.serial_port) {
      setSelectedPort(status.serial_port);
    }
    if (!isAndroid && typeof status.baud_rate === 'number' && status.baud_rate > 0) {
      setBaudRate(status.baud_rate);
    }
  }, [isAndroid]);

  useEffect(() => {
    void loadNetwork();
  }, [loadNetwork]);

  useEffect(() => {
    if (!showDesktopStation) return;
    void refreshDesktopStation();
    if (!isAndroid) {
      void refreshSerialPorts();
    }
  }, [showDesktopStation, isAndroid, refreshDesktopStation, refreshSerialPorts]);

  useEffect(() => {
    if (!showDesktopStation || !stationStatus?.running) return;
    const timer = window.setInterval(() => {
      void refreshDesktopStation();
    }, 5_000);
    return () => {
      window.clearInterval(timer);
    };
  }, [showDesktopStation, stationStatus?.running, refreshDesktopStation]);

  const effectiveInputMode: DesktopStationInputMode = isAndroid ? 'udp' : inputMode;

  const handleToggleStation = async () => {
    setStationBusy(true);
    try {
      const next = stationStatus?.running
        ? await stopDesktopStation()
        : await startDesktopStation({
            mode: effectiveInputMode,
            udp_listen_addr: effectiveInputMode === 'udp' ? udpAddr : undefined,
            serial_port: effectiveInputMode === 'serial' ? selectedPort : undefined,
            baud_rate: effectiveInputMode === 'serial' ? baudRate : undefined,
            station_kind: 'desktop',
          });
      setStationStatus(next);
      if (next.ok && next.running) {
        await refreshHeardShipsFromDesktop();
      }
    } finally {
      setStationBusy(false);
    }
  };

  const handleLinkCompany = async () => {
    setLinkingCompany(true);
    try {
      const res = await linkDesktopStationToCompany({
        station_kind: 'desktop',
      });
      setLinkResult(res);
      if (res.ok && res.station_id) {
        void loadNetwork(res.station_id);
      }
    } finally {
      setLinkingCompany(false);
    }
  };

  const cmdPlan = buildDesktopStationCommands();
  const cliSnippet = `AIS-catcher ${cmdPlan.aisCatcherArgs.join(' ')} &\ncaelus-station register --endpoint https://app.caelusmaritime.dev --kind shore --lat 38.3 --lon 26.3\ncaelus-station ${cmdPlan.stationForwarderArgs.join(' ')}`;

  const kindLabel = (k: 'shore' | 'ship' | 'desktop'): string =>
    k === 'ship' ? copy.kindShip : k === 'desktop' ? copy.kindDesktop : copy.kindShore;

  const handleCopyCommand = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(cliSnippet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const isRunning = Boolean(stationStatus?.running);
  const canToggleStation =
    !stationBusy && (isRunning || effectiveInputMode === 'udp' || selectedPort.trim().length > 0);

  return (
    <div
      data-testid="caelus-network-panel"
      className="caelus-frosted-panel"
      style={{
        borderRadius: '0px',
        padding: '18px',
        border: '1px solid var(--caelus-border-subtle)',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Radio size={16} color="var(--caelus-accent-cyan)" />
            <span style={{ fontSize: '15px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
              {copy.sectionTitle}
            </span>
          </div>
          <span style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)' }}>
            {copy.sectionSubtitle}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            data-testid="caelus-network-tab-coverage"
            onClick={() => setSubTab('coverage')}
            style={{
              borderRadius: '0px',
              padding: '6px 12px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              border: '1px solid var(--caelus-border-subtle)',
              background: subTab === 'coverage' ? 'var(--caelus-ink-primary)' : 'transparent',
              color:
                subTab === 'coverage'
                  ? 'var(--caelus-surface-primary, #000000)'
                  : 'var(--caelus-ink-primary)',
            }}
          >
            {copy.tabCoverage}
          </button>
          <button
            type="button"
            data-testid="caelus-network-tab-mystation"
            onClick={() => setSubTab('mystation')}
            style={{
              borderRadius: '0px',
              padding: '6px 12px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              border: '1px solid var(--caelus-border-subtle)',
              background: subTab === 'mystation' ? 'var(--caelus-ink-primary)' : 'transparent',
              color:
                subTab === 'mystation'
                  ? 'var(--caelus-surface-primary, #000000)'
                  : 'var(--caelus-ink-primary)',
            }}
          >
            {copy.tabMyStation}
          </button>
          <button
            type="button"
            onClick={() => {
              void loadNetwork(lookupId);
              if (showDesktopStation) {
                void refreshDesktopStation();
              }
            }}
            disabled={loading}
            aria-label={copy.refreshBtn}
            style={{
              borderRadius: '0px',
              padding: '6px 10px',
              fontSize: '12px',
              cursor: 'pointer',
              border: '1px solid var(--caelus-border-subtle)',
              background: 'transparent',
              color: 'var(--caelus-ink-primary)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <RefreshCw size={13} />
            <span>{copy.refreshBtn}</span>
          </button>
        </div>
      </div>

      {/* Live Network KPI Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(140px, 1fr))',
          gap: '10px',
        }}
      >
        {[
          { label: copy.kpiActiveStations, value: String(coverage?.active_stations ?? 0) },
          { label: copy.kpiLiveVessels, value: String(coverage?.live_vessels ?? 0) },
          { label: copy.kpiMsgHour, value: String(coverage?.messages_last_hour ?? 0) },
          { label: copy.kpiQuarantined, value: String(coverage?.quarantined_stations ?? 0) },
        ].map((item, idx) => (
          <div
            key={idx}
            style={{
              borderRadius: '0px',
              border: '1px solid var(--caelus-border-subtle)',
              padding: '10px 12px',
            }}
          >
            <div style={{ fontSize: '11px', color: 'var(--caelus-ink-muted)', textTransform: 'uppercase' }}>
              {item.label}
            </div>
            <div className="caelus-telemetry-num" style={{ fontSize: '18px', fontWeight: 700, marginTop: '4px' }}>
              {item.value}
            </div>
          </div>
        ))}
      </div>

      {subTab === 'coverage' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {!coverage || coverage.stations.length === 0 ? (
            <div
              data-testid="caelus-network-empty"
              style={{
                borderRadius: '0px',
                border: '1px solid var(--caelus-border-subtle)',
                padding: '14px',
                fontSize: '13px',
                color: 'var(--caelus-ink-muted)',
              }}
            >
              {copy.emptyStations}
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--caelus-border-subtle)', textAlign: 'left' }}>
                    <th style={{ padding: '8px 6px' }}>{copy.colStation}</th>
                    <th style={{ padding: '8px 6px' }}>{copy.colKind}</th>
                    <th style={{ padding: '8px 6px' }}>{copy.colCoords}</th>
                    <th style={{ padding: '8px 6px' }}>{copy.colMsgHour}</th>
                    <th style={{ padding: '8px 6px' }}>{copy.colVessels24h}</th>
                    <th style={{ padding: '8px 6px' }}>{copy.colRangeNm}</th>
                    <th style={{ padding: '8px 6px' }}>{copy.colUptime7d}</th>
                    <th style={{ padding: '8px 6px' }}>{copy.colPro}</th>
                  </tr>
                </thead>
                <tbody>
                  {coverage.stations.map((st) => (
                    <tr key={st.station_id} style={{ borderBottom: '1px solid var(--caelus-border-subtle)' }}>
                      <td className="caelus-telemetry-num" style={{ padding: '8px 6px', fontWeight: 600 }}>
                        {st.label}
                      </td>
                      <td style={{ padding: '8px 6px' }}>{kindLabel(st.station_kind)}</td>
                      <td className="caelus-telemetry-num" style={{ padding: '8px 6px' }}>
                        {st.lat !== null && st.lon !== null
                          ? `${st.lat.toFixed(1)}, ${st.lon.toFixed(1)}`
                          : copy.unknownCoord}
                      </td>
                      <td className="caelus-telemetry-num" style={{ padding: '8px 6px' }}>
                        {st.messages_per_hour}
                      </td>
                      <td className="caelus-telemetry-num" style={{ padding: '8px 6px' }}>
                        {st.unique_vessels_24h}
                      </td>
                      <td className="caelus-telemetry-num" style={{ padding: '8px 6px' }}>
                        {st.range_nm.toFixed(1)}
                      </td>
                      <td className="caelus-telemetry-num" style={{ padding: '8px 6px' }}>
                        {`${st.uptime_7d_pct.toFixed(1)}%`}
                      </td>
                      <td style={{ padding: '8px 6px', fontWeight: 600 }}>
                        {st.pro_unlocked ? copy.proUnlockedBadge : copy.proInProgressBadge}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
              fontSize: '11px',
              color: 'var(--caelus-ink-muted)',
            }}
          >
            <span>{copy.privacyNote}</span>
            <span className="caelus-telemetry-num">
              {`${copy.capacityLabel}: ${(coverage?.free_tier_capacity.estimated_max_raw_messages_per_day_free_plan ?? 1_800_000).toLocaleString()} / 24h`}
            </span>
          </div>
        </div>
      ) : (
        <div data-testid="caelus-my-station-view" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {showDesktopStation && (
            <section
              data-testid="my-station-panel"
              aria-label={desktopCopy.title}
              style={{
                borderRadius: '0px',
                border: '1px solid var(--caelus-ink-primary, #FFFFFF)',
                background: 'var(--caelus-surface-primary, #000000)',
                color: 'var(--caelus-ink-primary, #FFFFFF)',
                padding: '18px',
                display: 'flex',
                flexDirection: 'column',
                gap: '16px',
                fontSize: '14px',
                lineHeight: 1.5,
              }}
            >
              {/* Header & Live Status */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: '12px',
                  flexWrap: 'wrap',
                  borderBottom: '1px solid var(--caelus-border-subtle)',
                  paddingBottom: '12px',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--caelus-ink-primary, #FFFFFF)' }}>
                    {desktopCopy.title}
                  </div>
                  <div style={{ fontSize: '14px', color: 'var(--caelus-ink-primary, #FFFFFF)' }}>
                    {desktopCopy.subtitle}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <span
                    data-testid="my-station-status"
                    style={{
                      borderRadius: '0px',
                      border: '1px solid var(--caelus-ink-primary, #FFFFFF)',
                      padding: '4px 10px',
                      fontSize: '14px',
                      fontWeight: 700,
                      background: isRunning ? 'var(--caelus-ink-primary, #FFFFFF)' : 'transparent',
                      color: isRunning
                        ? 'var(--caelus-surface-primary, #000000)'
                        : 'var(--caelus-ink-primary, #FFFFFF)',
                    }}
                  >
                    {isRunning ? desktopCopy.statusRunning : desktopCopy.statusStopped}
                  </span>
                </div>
              </div>

              {/* Station Identity & Real Counters */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                  gap: '10px',
                }}
              >
                <div
                  style={{
                    borderRadius: '0px',
                    border: '1px solid var(--caelus-border-subtle)',
                    padding: '10px 12px',
                  }}
                >
                  <div style={{ fontSize: '14px', fontWeight: 600 }}>{desktopCopy.stationIdLabel}</div>
                  <div
                    data-testid="my-station-id"
                    className="caelus-telemetry-num"
                    style={{ fontSize: '14px', fontWeight: 700, marginTop: '4px', wordBreak: 'break-all' }}
                  >
                    {stationStatus?.station_id ?? desktopCopy.unknownValue}
                  </div>
                </div>
                <div
                  style={{
                    borderRadius: '0px',
                    border: '1px solid var(--caelus-border-subtle)',
                    padding: '10px 12px',
                  }}
                >
                  <div style={{ fontSize: '14px', fontWeight: 600 }}>{desktopCopy.batchesSentLabel}</div>
                  <div
                    data-testid="my-station-batches-sent"
                    className="caelus-telemetry-num"
                    style={{ fontSize: '18px', fontWeight: 700, marginTop: '4px' }}
                  >
                    {stationStatus ? String(stationStatus.batches_sent) : '—'}
                  </div>
                </div>
                <div
                  style={{
                    borderRadius: '0px',
                    border: '1px solid var(--caelus-border-subtle)',
                    padding: '10px 12px',
                  }}
                >
                  <div style={{ fontSize: '14px', fontWeight: 600 }}>{desktopCopy.sentencesReceivedLabel}</div>
                  <div
                    data-testid="my-station-sentences-received"
                    className="caelus-telemetry-num"
                    style={{ fontSize: '18px', fontWeight: 700, marginTop: '4px' }}
                  >
                    {stationStatus ? String(stationStatus.sentences_received) : '—'}
                  </div>
                </div>
                <div
                  style={{
                    borderRadius: '0px',
                    border: '1px solid var(--caelus-border-subtle)',
                    padding: '10px 12px',
                  }}
                >
                  <div style={{ fontSize: '14px', fontWeight: 600 }}>{desktopCopy.lastFlushLabel}</div>
                  <div
                    data-testid="my-station-last-flush"
                    className="caelus-telemetry-num"
                    style={{ fontSize: '14px', fontWeight: 700, marginTop: '4px' }}
                  >
                    {stationStatus?.last_flush_utc
                      ? fmtUtc(stationStatus.last_flush_utc)
                      : desktopCopy.notFlushedYet}
                  </div>
                </div>
              </div>

              {stationStatus?.last_error && (
                <div
                  data-testid="my-station-last-error"
                  role="alert"
                  style={{
                    borderRadius: '0px',
                    border: '1px solid var(--caelus-ink-primary, #FFFFFF)',
                    padding: '10px 12px',
                    fontSize: '14px',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <ShieldAlert size={16} />
                  <span>{`${desktopCopy.lastErrorLabel}: ${stationStatus.last_error}`}</span>
                </div>
              )}

              {/* Input Source Switcher (UDP vs USB Serial Port; UDP-only on Android) */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ fontSize: '14px', fontWeight: 700 }}>{desktopCopy.inputModeLabel}</div>
                {isAndroid && (
                  <div
                    data-testid="android-station-udp-only-notice"
                    role="note"
                    style={{
                      borderRadius: '0px',
                      border: '1px solid var(--caelus-ink-primary, #FFFFFF)',
                      padding: '10px 12px',
                      fontSize: '14px',
                      fontWeight: 600,
                    }}
                  >
                    {desktopCopy.androidUdpOnlyNotice}
                  </div>
                )}
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    data-testid="my-station-mode-udp"
                    aria-pressed={effectiveInputMode === 'udp'}
                    onClick={() => setInputMode('udp')}
                    style={{
                      borderRadius: '0px',
                      padding: '8px 14px',
                      fontSize: '14px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      border: '1px solid var(--caelus-ink-primary, #FFFFFF)',
                      background:
                        effectiveInputMode === 'udp'
                          ? 'var(--caelus-ink-primary, #FFFFFF)'
                          : 'transparent',
                      color:
                        effectiveInputMode === 'udp'
                          ? 'var(--caelus-surface-primary, #000000)'
                          : 'var(--caelus-ink-primary, #FFFFFF)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <Wifi size={15} />
                    <span>{desktopCopy.modeUdp}</span>
                  </button>
                  {!isAndroid && (
                    <button
                      type="button"
                      data-testid="my-station-mode-serial"
                      aria-pressed={effectiveInputMode === 'serial'}
                      onClick={() => {
                        setInputMode('serial');
                        void refreshSerialPorts();
                      }}
                      style={{
                        borderRadius: '0px',
                        padding: '8px 14px',
                        fontSize: '14px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        border: '1px solid var(--caelus-ink-primary, #FFFFFF)',
                        background:
                          effectiveInputMode === 'serial'
                            ? 'var(--caelus-ink-primary, #FFFFFF)'
                            : 'transparent',
                        color:
                          effectiveInputMode === 'serial'
                            ? 'var(--caelus-surface-primary, #000000)'
                            : 'var(--caelus-ink-primary, #FFFFFF)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <Usb size={15} />
                      <span>{desktopCopy.modeSerial}</span>
                    </button>
                  )}
                </div>

                {effectiveInputMode === 'udp' ? (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxWidth: '340px' }}>
                    <span style={{ fontSize: '14px', fontWeight: 600 }}>{desktopCopy.udpAddressLabel}</span>
                    <input
                      type="text"
                      data-testid="my-station-udp-input"
                      aria-label={desktopCopy.udpAddressLabel}
                      value={udpAddr}
                      onChange={(e) => setUdpAddr(e.target.value)}
                      style={{
                        borderRadius: '0px',
                        border: '1px solid var(--caelus-ink-primary, #FFFFFF)',
                        padding: '8px 10px',
                        fontSize: '14px',
                        background: 'var(--caelus-surface-primary, #000000)',
                        color: 'var(--caelus-ink-primary, #FFFFFF)',
                      }}
                    />
                  </label>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '14px', fontWeight: 600 }}>{desktopCopy.serialPortLabel}</span>
                      <button
                        type="button"
                        data-testid="my-station-refresh-ports-btn"
                        disabled={portsBusy}
                        onClick={() => void refreshSerialPorts()}
                        style={{
                          borderRadius: '0px',
                          border: '1px solid var(--caelus-ink-primary, #FFFFFF)',
                          padding: '6px 12px',
                          fontSize: '14px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          background: 'transparent',
                          color: 'var(--caelus-ink-primary, #FFFFFF)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                        }}
                      >
                        <RefreshCw size={14} />
                        <span>{desktopCopy.refreshPortsBtn}</span>
                      </button>
                    </div>

                    {serialPorts.length === 0 ? (
                      <div
                        data-testid="my-station-serial-empty"
                        style={{
                          borderRadius: '0px',
                          border: '1px solid var(--caelus-border-subtle)',
                          padding: '10px 12px',
                          fontSize: '14px',
                        }}
                      >
                        {desktopCopy.serialEmpty}
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: '240px' }}>
                          <span style={{ fontSize: '14px', fontWeight: 600 }}>
                            {desktopCopy.serialPortLabel}
                          </span>
                          <select
                            data-testid="my-station-serial-select"
                            aria-label={desktopCopy.serialPortLabel}
                            value={selectedPort}
                            onChange={(e) => setSelectedPort(e.target.value)}
                            style={{
                              borderRadius: '0px',
                              border: '1px solid var(--caelus-ink-primary, #FFFFFF)',
                              padding: '8px 10px',
                              fontSize: '14px',
                              background: 'var(--caelus-surface-primary, #000000)',
                              color: 'var(--caelus-ink-primary, #FFFFFF)',
                            }}
                          >
                            {serialPorts.map((port) => {
                              const desc = [port.manufacturer, port.product].filter(Boolean).join(' ');
                              return (
                                <option key={port.port_name} value={port.port_name}>
                                  {desc ? `${port.port_name} — ${desc}` : port.port_name}
                                </option>
                              );
                            })}
                          </select>
                        </label>
                        <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: '140px' }}>
                          <span style={{ fontSize: '14px', fontWeight: 600 }}>
                            {desktopCopy.baudRateLabel}
                          </span>
                          <select
                            data-testid="my-station-baud-select"
                            aria-label={desktopCopy.baudRateLabel}
                            value={baudRate}
                            onChange={(e) => setBaudRate(Number(e.target.value))}
                            style={{
                              borderRadius: '0px',
                              border: '1px solid var(--caelus-ink-primary, #FFFFFF)',
                              padding: '8px 10px',
                              fontSize: '14px',
                              background: 'var(--caelus-surface-primary, #000000)',
                              color: 'var(--caelus-ink-primary, #FFFFFF)',
                            }}
                          >
                            <option value={38400}>38400</option>
                            <option value={4800}>4800</option>
                          </select>
                        </label>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Start / Stop & Link to Company Controls */}
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button"
                  data-testid="my-station-toggle-btn"
                  disabled={!canToggleStation}
                  onClick={() => void handleToggleStation()}
                  style={{
                    borderRadius: '0px',
                    border: '1px solid var(--caelus-ink-primary, #FFFFFF)',
                    padding: '10px 16px',
                    fontSize: '14px',
                    fontWeight: 700,
                    cursor: canToggleStation ? 'pointer' : 'not-allowed',
                    background: 'var(--caelus-ink-primary, #FFFFFF)',
                    color: 'var(--caelus-surface-primary, #000000)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  {isRunning ? <Square size={15} /> : <Play size={15} />}
                  <span>
                    {stationBusy
                      ? desktopCopy.workingBtn
                      : isRunning
                        ? desktopCopy.stopBtn
                        : desktopCopy.startBtn}
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="my-station-link-company-btn"
                  disabled={linkingCompany}
                  onClick={() => void handleLinkCompany()}
                  style={{
                    borderRadius: '0px',
                    border: '1px solid var(--caelus-ink-primary, #FFFFFF)',
                    padding: '10px 16px',
                    fontSize: '14px',
                    fontWeight: 700,
                    cursor: linkingCompany ? 'not-allowed' : 'pointer',
                    background: 'transparent',
                    color: 'var(--caelus-ink-primary, #FFFFFF)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <Link2 size={15} />
                  <span>{linkingCompany ? desktopCopy.linkingBtn : desktopCopy.linkCompanyBtn}</span>
                </button>
              </div>

              {linkResult && (
                <div
                  data-testid="my-station-link-feedback"
                  role="status"
                  style={{
                    borderRadius: '0px',
                    border: '1px solid var(--caelus-ink-primary, #FFFFFF)',
                    padding: '10px 12px',
                    fontSize: '14px',
                    fontWeight: 600,
                  }}
                >
                  {linkResult.ok
                    ? linkResult.linked_company
                      ? `${desktopCopy.linkSuccessCompany}${linkResult.station_id ? ` (${linkResult.station_id})` : ''}`
                      : `${desktopCopy.linkSuccessAnon}${linkResult.station_id ? ` (${linkResult.station_id})` : ''}`
                    : `${desktopCopy.linkFailedPrefix}: ${linkResult.error ?? desktopCopy.unknownValue}`}
                </div>
              )}

              {/* Live Locally-Decoded Heard-Ships Table */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ fontSize: '15px', fontWeight: 700 }}>{desktopCopy.heardHeading}</div>
                <div style={{ overflowX: 'auto' }}>
                  <table
                    data-testid="my-station-heard-table"
                    style={{
                      width: '100%',
                      borderCollapse: 'collapse',
                      fontSize: '14px',
                      color: 'var(--caelus-ink-primary, #FFFFFF)',
                    }}
                  >
                    <thead>
                      <tr
                        style={{
                          borderBottom: '1px solid var(--caelus-ink-primary, #FFFFFF)',
                          textAlign: 'left',
                        }}
                      >
                        <th style={{ padding: '8px 6px' }}>{desktopCopy.colMmsi}</th>
                        <th style={{ padding: '8px 6px' }}>{desktopCopy.colVesselName}</th>
                        <th style={{ padding: '8px 6px' }}>{desktopCopy.colSog}</th>
                        <th style={{ padding: '8px 6px' }}>{desktopCopy.colPosition}</th>
                        <th style={{ padding: '8px 6px' }}>{desktopCopy.colHeardUtc}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {heardShips.length === 0 ? (
                        <tr>
                          <td
                            colSpan={5}
                            data-testid="my-station-heard-empty"
                            style={{
                              padding: '12px 6px',
                              borderBottom: '1px solid var(--caelus-border-subtle)',
                              fontSize: '14px',
                            }}
                          >
                            {desktopCopy.heardEmpty}
                          </td>
                        </tr>
                      ) : (
                        heardShips.map((ship) => (
                          <tr
                            key={ship.mmsi}
                            data-testid={`my-station-heard-row-${ship.mmsi}`}
                            style={{ borderBottom: '1px solid var(--caelus-border-subtle)' }}
                          >
                            <td className="caelus-telemetry-num" style={{ padding: '8px 6px', fontWeight: 700 }}>
                              {ship.mmsi}
                            </td>
                            <td style={{ padding: '8px 6px' }}>
                              {ship.name ?? desktopCopy.unknownValue}
                            </td>
                            <td className="caelus-telemetry-num" style={{ padding: '8px 6px' }}>
                              {ship.sogKn !== null ? ship.sogKn.toFixed(1) : '—'}
                            </td>
                            <td className="caelus-telemetry-num" style={{ padding: '8px 6px' }}>
                              {ship.lat !== null && ship.lon !== null
                                ? `${ship.lat.toFixed(4)}, ${ship.lon.toFixed(4)}`
                                : desktopCopy.unknownValue}
                            </td>
                            <td className="caelus-telemetry-num" style={{ padding: '8px 6px' }}>
                              {fmtUtc(ship.heardAtUtc)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* IACS UR E26/E27 Isolation Reminder & GPL-3.0 Separation Notice */}
              <div
                data-testid="my-station-isolation-note"
                style={{
                  borderRadius: '0px',
                  border: '1px solid var(--caelus-border-subtle)',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                  fontSize: '14px',
                }}
              >
                <div style={{ fontWeight: 700 }}>{desktopCopy.isolationTitle}</div>
                <div>{desktopCopy.isolationBody}</div>
                <div>{desktopCopy.gplSeparationBody}</div>
              </div>
            </section>
          )}

          <div style={{ fontSize: '12px', color: 'var(--caelus-ink-primary)' }}>
            {copy.proRuleSummary}
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <input
              type="text"
              value={lookupId}
              onChange={(e) => setLookupId(e.target.value)}
              placeholder={copy.lookupPlaceholder}
              aria-label={copy.lookupPlaceholder}
              style={{
                borderRadius: '0px',
                border: '1px solid var(--caelus-border-subtle)',
                padding: '7px 10px',
                fontSize: '12px',
                minWidth: '240px',
                background: 'transparent',
                color: 'var(--caelus-ink-primary)',
              }}
            />
            <button
              type="button"
              onClick={() => void loadNetwork(lookupId)}
              style={{
                borderRadius: '0px',
                border: '1px solid var(--caelus-border-subtle)',
                padding: '7px 14px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                background: 'var(--caelus-ink-primary)',
                color: 'var(--caelus-surface-primary, #000000)',
              }}
            >
              {copy.lookupBtn}
            </button>
          </div>

          {myStations && myStations.stations.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '10px' }}>
              {myStations.stations.map((st) => (
                <div
                  key={st.station_id}
                  style={{
                    borderRadius: '0px',
                    border: '1px solid var(--caelus-border-subtle)',
                    padding: '12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="caelus-telemetry-num" style={{ fontWeight: 700, fontSize: '13px' }}>
                      {st.label}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 700 }}>
                      {st.status === 'active' ? <ShieldCheck size={13} /> : <ShieldAlert size={13} />}
                      {st.status === 'active' ? copy.statusActive : copy.statusQuarantined}
                    </span>
                  </div>
                  <div className="caelus-telemetry-num" style={{ fontSize: '11px', color: 'var(--caelus-ink-muted)' }}>
                    {`${st.station_id} · ${kindLabel(st.station_kind)}`}
                  </div>
                  <div className="caelus-telemetry-num" style={{ fontSize: '12px' }}>
                    {`${copy.avgVesselsLabel}: ${st.avg_vessels_per_day_7d} / ${myStations.thresholds.min_avg_vessels_per_day}`}
                  </div>
                  <div className="caelus-telemetry-num" style={{ fontSize: '12px' }}>
                    {`${copy.uptimeLabel}: ${st.uptime_7d_pct}% / ${myStations.thresholds.min_uptime_7d_pct}%`}
                  </div>
                  <div style={{ fontSize: '12px', fontWeight: 700 }}>
                    {st.pro_unlocked ? copy.proUnlockedBadge : copy.proInProgressBadge}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div
            style={{
              borderRadius: '0px',
              border: '1px solid var(--caelus-border-subtle)',
              padding: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '12px', fontWeight: 700 }}>{copy.setupHeading}</span>
              <button
                type="button"
                onClick={handleCopyCommand}
                style={{
                  borderRadius: '0px',
                  border: '1px solid var(--caelus-border-subtle)',
                  padding: '5px 10px',
                  fontSize: '11px',
                  cursor: 'pointer',
                  background: 'transparent',
                  color: 'var(--caelus-ink-primary)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                }}
              >
                {copied ? <Check size={12} /> : <Copy size={12} />}
                <span>{copied ? copy.copiedBtn : copy.copyCmdBtn}</span>
              </button>
            </div>
            <pre
              className="caelus-telemetry-num"
              style={{
                margin: 0,
                padding: '10px',
                borderRadius: '0px',
                border: '1px solid var(--caelus-border-subtle)',
                fontSize: '11px',
                overflowX: 'auto',
                whiteSpace: 'pre-wrap',
              }}
            >
              {cliSnippet}
            </pre>
            <div style={{ fontSize: '11px', color: 'var(--caelus-ink-muted)' }}>
              {copy.setupSub}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
