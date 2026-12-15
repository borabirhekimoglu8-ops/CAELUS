import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Wind,
  Clock,
  Search,
  Film,
  Compass,
  Ship,
  Building2,
  ClipboardCheck,
  TrendingUp,
  Globe2,
  Database,
  Cpu,
  ShieldCheck,
  Newspaper,
} from 'lucide-react';
import { TelemetryNumber } from './motion/TelemetryNumber';
import { homeEntryLabels, homeLiveCopy, useHomeLive } from './home/homeLive';
import { formatAgeSeconds, straitDisplayName } from '../services/marketIntel';
import { haversineNm } from '../domain/math/geo';
import { WEATHER_ATTRIBUTION } from '../domain/seaState/seaState';
import { homeStatCopy } from './home/homeStats';
import {
  useI18n,
  localizePortRegionLabel,
  localizeV7OnnxSlotState,
  type CaelusLocale,
} from '../i18n';
import { useCarbonDaemonStore } from '../modules/carbonDaemonStore';
import {
  fetchV7Status,
  type AutonomousMindStatusReport,
} from '../services/v7LivingMindClient';
import { V7_COPY } from './v7/v7Copy';
import {
  searchMaritimePortsDynamic,
  VERIFIED_MARITIME_PORTS,
  type MaritimePort,
} from '../data/portsRegistry';
import {
  fetchPortLiveWeather,
  type PortWeatherSnapshot,
} from '../data/liveWeather';
import { isOnlineOptInActive } from '../core/offlineModeController';
import {
  fetchLiveFeedsStatus,
  fetchLiveInvariants,
  fetchLiveSbomReport,
  fetchLiveVaultCryptoStatus,
  type LiveFeedsStatusPayload,
  type LiveInvariantsPayload,
  type LiveSbomReport,
  type LiveVaultCryptoStatus,
} from '../services/liveMaritimeFeeds';
import {
  resolveStraitRiskVisual,
  type HomeHubTab,
  type StraitRiskLevel,
} from '../theme/caelusPalette';
import type { PrimaryDomainId } from './layout/PrimaryNavigationRail';
import type { ModuleId } from '../platform/types';
import { BosphorusLoop, BOSPHORUS_LOOP_CREDIT, BOSPHORUS_LOOP_CREDIT_FULL } from './home/BosphorusLoop';
import { WORLD_HERO_COPY, WORLD_PORT_GALLERY, type WorldPortPhotoEntry } from '../data/worldPortGallery';

import type { MenuPersonaId } from '../domain/navigation/menuModel';
import { formatDailyCoverSentence } from '../domain/today/dailyCoverSentence';
import {
  AskCoreContextButton,
  type CoreScreenContextPayload,
} from './ui/AskCoreContextButton';
import type {
  BugunActionTarget,
  BugunFleetVesselLite,
  BugunLiveWeatherInput,
  BugunStraitInput,
} from '../domain/today/bugunEngine';
import type { GlobalHeroFleetMarker } from './home/GlobalHeroGlobe';
import type { ShipCertificate } from '../domain/portEntry/certificateTracker';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import { openVoyagesForToday, weatherFlags } from '../voyage/dayPlan';

const DESIGN_SYSTEM_OPEN_LABEL: Record<CaelusLocale, string> = {
  tr: 'Tasarım sistemi',
  en: 'Design system',
  el: 'Σύστημα σχεδιασμού',
  fr: 'Système de design',
};

function readBrowserCertificatesLite(): ShipCertificate[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem('caelus.ship-certificates.v1');
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (c): c is ShipCertificate =>
        Boolean(c) &&
        typeof (c as ShipCertificate).id === 'string' &&
        typeof (c as ShipCertificate).imo === 'string' &&
        typeof (c as ShipCertificate).kind === 'string'
    );
  } catch {
    return [];
  }
}

const GlobalHeroGlobeLazy = lazy(() =>
  import('./home/GlobalHeroGlobe').then((m) => ({ default: m.GlobalHeroGlobe }))
);
const BugunRoleHomeLazy = lazy(() =>
  import('./home/BugunRoleHome').then((m) => ({ default: m.BugunRoleHome }))
);
const HowItWorksDialogLazy = lazy(() =>
  import('./home/HowItWorks').then((m) => ({ default: m.HowItWorksDialog }))
);
const DesignSystemDialogLazy = lazy(() =>
  import('./home/DesignSystem').then((m) => ({ default: m.DesignSystemDialog }))
);
const DataStatusDialogLazy = lazy(() =>
  import('./home/DataStatus').then((m) => ({ default: m.DataStatusDialog }))
);
const FieldModeScreenLazy = lazy(() =>
  import('./home/FieldMode').then((m) => ({ default: m.FieldModeScreen }))
);
import { VoyageDialog, VoyagesStrip, useVoyages, voyagesCopy } from './home/Voyages';
import type { DataSourceRow, DataSourceState } from './home/DataStatus';
import { DayPlanBand } from './home/DayPlan';
import {
  addVoyageDecision,
  type VoyageEvidence,
  addVoyageEvent,
  createVoyage,
  findOpenVoyage,
  markVoyageLaunched,
  removeVoyage,
  setVoyageStatus,
} from '../voyage/voyageStore';

interface HomeHubScreenProps {
  originPort: MaritimePort | null;
  destinationPort: MaritimePort | null;
  onSelectOrigin: (port: MaritimePort) => void;
  onSelectDestination: (port: MaritimePort) => void;
  onLaunchPassage: () => void;
  activeTab: HomeHubTab;
  tabContentRenderer?: (tab: Exclude<HomeHubTab, 'passage'>) => React.ReactNode;
  offlineMode?: boolean;
  onStartGuidedDemo?: () => void;
  passageExtra?: React.ReactNode;
  onSelectDomain?: (domain: PrimaryDomainId) => void;
  onOpenModule?: (moduleId: ModuleId) => void;
  /** "CAELUS'a sor" box shown beside the route form on the home screen (rendered by App). */
  homeAsk?: React.ReactNode;
  /** Feature flag `new_menu` (Task 11 PR 1 global globe hero + multi-port gallery). */
  newMenuEnabled?: boolean;
  /** Real count of registered fleet ships (never static/invented). */
  fleetCount?: number;
  /** Task 11 PR 2: active user role lens synced with 3-heading menu. */
  menuPersona?: MenuPersonaId;
  onChangeMenuPersona?: (next: MenuPersonaId) => void;
  fleetVessels?: readonly BugunFleetVesselLite[];
  selectedVessel?: BugunFleetVesselLite | null;
  openIngestCount?: number;
  commercialNetEur?: number | null;
  logoResetPulse?: number;
  onSelectVesselByImo?: (imo: string) => void;
  onAskCore?: (context: CoreScreenContextPayload) => void;
  onShipOnboarded?: (vessel: VerifiedImoVessel, elapsedMs: number) => void;
}

type ModuleGroupFilter = 'all' | 'nav' | 'fleet' | 'comm' | 'vault';

interface CachedLiveWeatherRecord {
  snapshot: PortWeatherSnapshot;
  fetchedAtIso: string;
  sourceLabel: string;
}

const LIVE_WEATHER_CACHE_KEY = 'caelus_v6_last_live_weather_v1';

function readCachedLiveWeather(): CachedLiveWeatherRecord | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(LIVE_WEATHER_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedLiveWeatherRecord;
    if (parsed && parsed.snapshot && typeof parsed.fetchedAtIso === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function writeCachedLiveWeather(rec: CachedLiveWeatherRecord): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(LIVE_WEATHER_CACHE_KEY, JSON.stringify(rec));
  } catch {
    // Ignore storage quota errors in restricted contexts
  }
}

const V6_HOME_COPY: Record<
  CaelusLocale,
  {
    heroEyebrow: string;
    originHint: string;
    destHint: string;
    schengenGate: string;
    nationalGate: string;
    depthPrefix: string;
    waitingLiveWeather: string;
    offlineCachePrefix: string;
    liveWeatherTag: string;
    quickFleet: string;
    quickStraits: string;
    quickCore: string;
    quickSecurity: string;
    opsKicker: string;
    opsTitle: string;
    opsSubtitle: string;
    cardBosporusTitle: string;
    cardBosporusSub: string;
    cardBosporusTag: string;
    cardBosporusAction: string;
    cardEastmedTitle: string;
    cardEastmedSub: string;
    cardEastmedTag: string;
    cardEastmedAction: string;
    cardSuezTitle: string;
    cardSuezSub: string;
    cardSuezTag: string;
    cardSuezAction: string;
    cardStudioTitle: string;
    cardStudioSub: string;
    cardStudioTag: string;
    cardStudioAction: string;
    dirKicker: string;
    dirTitle: string;
    dirDesc: string;
    dirSearchPlaceholder: string;
    dirSearchEmpty: string;
    domainsHeading: string;
    modulesHeading: string;
    filterAll: string;
    filterNav: string;
    filterFleet: string;
    filterComm: string;
    filterVault: string;
    openDomainAction: string;
    openModuleAction: string;
    techKicker: string;
    techTitle: string;
    openAuditAction: string;
    statusLive: string;
    /** Canlı kontrolü olmayan, yalnız kullanılan teknoloji rozeti. */
    statusInUse: string;
    statusWaiting: string;
    /** Doğrulama tamamlanmadığında gösterilir; "yerel doğrulandı" demez, çünkü doğrulanmadı. */
    statusOfflineCache: string;
    footerBrand: string;
    footerTech: string;
    footerContact: string;
  }
> = {
  tr: {
    heroEyebrow: 'CAELUS MARITIME OS',
    originHint: 'Liman adı ya da koduyla arayın',
    destHint: 'Liman adı ya da koduyla arayın',
    schengenGate: 'Schengen Kapısı',
    nationalGate: 'Ulusal Kapı',
    depthPrefix: 'Su derinliği',
    waitingLiveWeather: 'Canlı deniz verisi bağlanınca burada görünür',
    offlineCachePrefix: 'ÇEVRİMDIŞI ÖNBELLEK (Son Canlı:',
    liveWeatherTag: 'CANLI DENİZ VERİSİ',
    quickFleet: 'Filo Stüdyosu',
    quickStraits: 'Canlı Boğaz İzleme',
    quickCore: 'CAELUS Çekirdek',
    quickSecurity: 'Doğrulama ve yazılım envanteri',
    opsKicker: '01 · SEFER, BOĞAZ TRAFİĞİ VE 3B GEMİ STÜDYOSU',
    opsTitle: 'Açık denizde bağlantı kopar. Hesap durmaz.',
    opsSubtitle:
      'Bağlantı varken resmi AIS, uydu ve liman kaynaklarından gerçek zamanlı veri akar; kesintide tüm rota fiziği, güvenlik kapıları ve yerel kasa cihaz içinde çalışmaya devam eder.',
    cardBosporusTitle: 'İstanbul Boğazı · Gerçek Deniz Trafiği',
    cardBosporusSub: 'AIS + NMEA 0183 / 2000 akışı, yönlü hedef sembolleri ve boğaz geçiş güvenliği',
    cardBosporusTag: 'İSTANBUL BOĞAZI · AIS / VTS',
    cardBosporusAction: 'Boğaz İzlemeyi Aç →',
    cardEastmedTitle: 'Türk Boğazları ve Doğu Akdeniz · MapLibre v5',
    cardEastmedSub: 'Çevrimdışı basemap.pmtiles, 3B küre ↔ düz harita geçişi ve TSS koridorları',
    cardEastmedTag: 'NASA · MAPLIBRE V5 + PMTILES',
    cardEastmedAction: 'Küresel İzlemeyi Aç →',
    cardSuezTitle: 'Süveyş Kanalı · ISS Uydu ve Darboğaz Analizi',
    cardSuezSub: 'Kanal yoğunluğu, Ümit Burnu rota sapması ve savaş primi maliyet etkisi',
    cardSuezTag: 'SÜVEYŞ · ISS UYDU',
    cardSuezAction: 'Darboğazları İzle →',
    cardStudioTitle: 'Filo Stüdyosu · IMO Fotoğraf & OpenUSD (.GLB / .USDZ)',
    cardStudioSub: '7 haneli IMO doğrulaması, 3B iç kesit anatomi ve 64-byte hizalı OpenUSD paketi',
    cardStudioTag: 'THREE.JS · OPENUSD 1.0',
    cardStudioAction: 'IMO ile Gemi Ara →',
    dirKicker: '02 · KURUMSAL SİSTEM DİZİNİ',
    dirTitle: '9 Çalışma Alanı, 15 Operasyon Modülü.',
    dirSearchPlaceholder: 'Çalışma alanı ara (ör. hava, liman, rapor)',
    dirSearchEmpty: 'Bu aramaya uyan çalışma alanı yok',
    dirDesc:
      'Uygulamadaki tüm aktif bölümler, operasyonel modüller ve 6 canlı çekirdek teknoloji aşağıda kırpılmadan listelenir. Herhangi bir karta tıklayarak doğrudan ilgili ekrana geçebilirsiniz.',
    domainsHeading: 'ÇALIŞMA ALANLARI VE GERÇEK FONKSİYONLARI',
    modulesHeading: '15 OPERASYON MODÜLÜ (M01–M15)',
    filterAll: 'Tümü (15)',
    filterNav: 'Seyir ve Köprüüstü',
    filterFleet: 'Filo, Klas ve Hukuk',
    filterComm: 'Ticari ve Finans',
    filterVault: 'Kasa ve Raporlama',
    openDomainAction: 'Aç →',
    openModuleAction: 'Modüle Geç →',
    techKicker: '03 · ALTYAPI VE KONTROLLER',
    techTitle: 'Kullanılan teknolojiler ve son kontrol sonucu',
    openAuditAction: 'Tam Güvenlik & SBOM Denetimi →',
    statusLive: 'KONTROL GEÇTİ',
    statusInUse: 'KULLANIMDA',
    statusWaiting: 'Yerel motor bağlı değil',
    statusOfflineCache: 'KONTROL EDİLMEDİ',
    footerBrand: 'CAELUS MARITIME OS',
    footerTech: 'Deniz operasyonları için rota, liman ve fizibilite aracı',
    footerContact: 'contact@caelusmaritime.dev',
  },
  en: {
    heroEyebrow: 'CAELUS MARITIME OS',
    originHint: 'Search by port name or code',
    destHint: 'Search by port name or code',
    schengenGate: 'Schengen Gate',
    nationalGate: 'National Gate',
    depthPrefix: 'Depth',
    waitingLiveWeather: 'Live sea data appears here once connected',
    offlineCachePrefix: 'OFFLINE CACHE (Last Live:',
    liveWeatherTag: 'LIVE MARINE FEED',
    quickFleet: 'Fleet Studio',
    quickStraits: 'Live Strait Monitor',
    quickCore: 'CAELUS Core',
    quickSecurity: 'Verification and software inventory',
    opsKicker: '01 · PASSAGE, STRAIT TRAFFIC & 3D VESSEL STUDIO',
    opsTitle: 'Connectivity drops at sea. Computation never stops.',
    opsSubtitle:
      'Streams live AIS, satellite, and port telemetry when connected; sustains full route physics, formal safety gates, and local cryptographic vault offline.',
    cardBosporusTitle: 'Istanbul Strait · Live Maritime Traffic',
    cardBosporusSub: 'AIS + NMEA 0183 / 2000 feed, heading symbols, and strait transit safety',
    cardBosporusTag: 'BOSPHORUS · AIS / VTS',
    cardBosporusAction: 'Open Strait Monitor →',
    cardEastmedTitle: 'Turkish Straits & Eastern Med · MapLibre v5',
    cardEastmedSub: 'Offline basemap.pmtiles, 3D globe ↔ mercator toggle, and TSS corridors',
    cardEastmedTag: 'NASA · MAPLIBRE V5 + PMTILES',
    cardEastmedAction: 'Open Global Monitor →',
    cardSuezTitle: 'Suez Canal · ISS Satellite & Chokepoint Analysis',
    cardSuezSub: 'Canal transit pressure, Cape rerouting delta, and war-risk impact',
    cardSuezTag: 'SUEZ · ISS IMAGERY',
    cardSuezAction: 'Monitor Chokepoints →',
    cardStudioTitle: 'Fleet Studio · IMO Photo & OpenUSD (.GLB / .USDZ)',
    cardStudioSub: '7-digit IMO check, 3D cutaway anatomy, and 64-byte aligned OpenUSD package',
    cardStudioTag: 'THREE.JS · OPENUSD 1.0',
    cardStudioAction: 'Search Vessel by IMO →',
    dirKicker: '02 · ENTERPRISE SYSTEM DIRECTORY',
    dirTitle: '9 Workspaces, 15 Operational Modules.',
    dirSearchPlaceholder: 'Search workspaces (e.g. weather, port, report)',
    dirSearchEmpty: 'No workspace matches this search',
    dirDesc:
      'Every active domain, operational module, and core verification technology is listed below with zero omissions. Click any card to launch directly.',
    domainsHeading: 'WORKSPACES AND THEIR REAL FUNCTIONS',
    modulesHeading: '15 OPERATIONAL MODULES (M01–M15)',
    filterAll: 'All (15)',
    filterNav: 'Navigation & Bridge',
    filterFleet: 'Fleet, Class & Legal',
    filterComm: 'Commercial & Finance',
    filterVault: 'Vault & Reporting',
    openDomainAction: 'Open →',
    openModuleAction: 'Launch Module →',
    techKicker: '03 · FOUNDATIONS AND CHECKS',
    techTitle: 'Technologies in use and their last check',
    openAuditAction: 'Open Full Security & SBOM Audit →',
    statusLive: 'CHECK PASSED',
    statusInUse: 'IN USE',
    statusWaiting: 'Local engine not connected',
    statusOfflineCache: 'NOT CHECKED',
    footerBrand: 'CAELUS MARITIME OS',
    footerTech: 'Route, port and feasibility tool for maritime operations',
    footerContact: 'contact@caelusmaritime.dev',
  },
  el: {
    heroEyebrow: 'CAELUS MARITIME OS',
    originHint: 'Αναζήτηση με όνομα ή κωδικό λιμένα',
    destHint: 'Αναζήτηση με όνομα ή κωδικό λιμένα',
    schengenGate: 'Πύλη Σένγκεν',
    nationalGate: 'Εθνική Πύλη',
    depthPrefix: 'Βάθος',
    waitingLiveWeather: 'Τα ζωντανά θαλάσσια δεδομένα εμφανίζονται εδώ μόλις συνδεθεί',
    offlineCachePrefix: 'ΠΡΟΣΩΡΙΝΗ ΜΝΗΜΗ ΕΚΤΟΣ ΣΥΝΔΕΣΗΣ (Τελευταία:',
    liveWeatherTag: 'ΖΩΝΤΑΝΑ ΔΕΔΟΜΕΝΑ',
    quickFleet: 'Στούντιο Στόλου',
    quickStraits: 'Παρακολούθηση Στενών',
    quickCore: 'Πυρήνας CAELUS',
    quickSecurity: 'Επαλήθευση και κατάλογος λογισμικού',
    opsKicker: '01 · ΠΛΟΥΣ, ΚΥΚΛΟΦΟΡΙΑ ΣΤΕΝΩΝ & ΣΤΟΥΝΤΙΟ 3D',
    opsTitle: 'Στην ανοιχτή θάλασσα η σύνδεση πέφτει. Ο υπολογισμός συνεχίζει.',
    opsSubtitle:
      'Ζωντανή ροή AIS και δορυφορικών δεδομένων σε σύνδεση· πλήρης φυσική διαδρομής και κρυπτογραφικό θησαυροφυλάκιο εκτός σύνδεσης.',
    cardBosporusTitle: 'Βόσπορος · Ζωντανή Θαλάσσια Κυκλοφορία',
    cardBosporusSub: 'Ροή AIS + NMEA 0183 / 2000 και ασφάλεια διέλευσης στενών',
    cardBosporusTag: 'ΒΟΣΠΟΡΟΣ · AIS / VTS',
    cardBosporusAction: 'Άνοιγμα Στενών →',
    cardEastmedTitle: 'Ανατολική Μεσόγειος · MapLibre v5',
    cardEastmedSub: 'Εκτός σύνδεσης basemap.pmtiles, 3D σφαίρα και διάδρομοι TSS',
    cardEastmedTag: 'NASA · MAPLIBRE V5',
    cardEastmedAction: 'Άνοιγμα Χάρτη →',
    cardSuezTitle: 'Διώρυγα Σουέζ · Δορυφορική Ανάλυση ISS',
    cardSuezSub: 'Συμφόρηση διώρυγας και επίδραση κόστους διαδρομής',
    cardSuezTag: 'ΣΟΥΕΖ · ISS',
    cardSuezAction: 'Παρακολούθηση →',
    cardStudioTitle: 'Στούντιο Στόλου · IMO & OpenUSD (.GLB / .USDZ)',
    cardStudioSub: 'Επαλήθευση IMO, τομή 3D και πακέτο OpenUSD 64-byte',
    cardStudioTag: 'THREE.JS · OPENUSD 1.0',
    cardStudioAction: 'Αναζήτηση IMO →',
    dirKicker: '02 · ΕΤΑΙΡΙΚΟΣ ΚΑΤΑΛΟΓΟΣ ΣΥΣΤΗΜΑΤΟΣ',
    dirTitle: '9 Τομείς, 15 Επιχειρησιακές Ενότητες.',
    dirSearchPlaceholder: 'Αναζήτηση χώρων εργασίας (π.χ. καιρός, λιμάνι, αναφορά)',
    dirSearchEmpty: 'Κανένας χώρος εργασίας δεν ταιριάζει',
    dirDesc: 'Όλες οι ενεργές ενότητες και τεχνολογίες επαλήθευσης παρατίθενται παρακάτω.',
    domainsHeading: 'ΧΩΡΟΙ ΕΡΓΑΣΙΑΣ ΚΑΙ ΟΙ ΛΕΙΤΟΥΡΓΙΕΣ ΤΟΥΣ',
    modulesHeading: '15 ΕΠΙΧΕΙΡΗΣΙΑΚΕΣ ΕΝΟΤΗΤΕΣ (M01–M15)',
    filterAll: 'Όλα (15)',
    filterNav: 'Ναυσιπλοΐα & Γέφυρα',
    filterFleet: 'Στόλος, Κλάση & Νομικά',
    filterComm: 'Εμπορικά & Οικονομικά',
    filterVault: 'Αρχείο & Αναφορές',
    openDomainAction: 'Άνοιγμα →',
    openModuleAction: 'Μετάβαση →',
    techKicker: '03 · ΥΠΟΔΟΜΗ ΚΑΙ ΕΛΕΓΧΟΙ',
    techTitle: 'Τεχνολογίες σε χρήση και ο τελευταίος έλεγχος',
    openAuditAction: 'Πλήρης Έλεγχος Ασφαλείας & SBOM →',
    statusLive: 'ΕΛΕΓΧΟΣ ΟΚ',
    statusInUse: 'ΣΕ ΧΡΗΣΗ',
    statusWaiting: 'Η τοπική μηχανή δεν είναι συνδεδεμένη',
    statusOfflineCache: 'ΧΩΡΙΣ ΕΛΕΓΧΟ',
    footerBrand: 'CAELUS MARITIME OS',
    footerTech: 'Εργαλείο διαδρομών, λιμένων και σκοπιμότητας για ναυτιλιακές εργασίες',
    footerContact: 'contact@caelusmaritime.dev',
  },
  fr: {
    heroEyebrow: 'CAELUS MARITIME OS',
    originHint: 'Rechercher par nom ou code de port',
    destHint: 'Rechercher par nom ou code de port',
    schengenGate: 'Porte Schengen',
    nationalGate: 'Porte Nationale',
    depthPrefix: 'Profondeur',
    waitingLiveWeather: 'Les données marines en direct apparaissent ici une fois connecté',
    offlineCachePrefix: 'CACHE HORS LIGNE (Dernier direct :',
    liveWeatherTag: 'DONNÉES MARITIMES DIRECT',
    quickFleet: 'Studio Flotte',
    quickStraits: 'Suivi Détroits',
    quickCore: 'Noyau CAELUS',
    quickSecurity: 'Vérification et inventaire logiciel',
    opsKicker: '01 · TRAVERSÉE, DÉTROITS ET STUDIO 3D',
    opsTitle: 'En haute mer le réseau coupe. Le calcul continue.',
    opsSubtitle:
      'Flux AIS et satellites réels en ligne ; physique de route complète, portes formelles et coffre local hors ligne.',
    cardBosporusTitle: 'Bosphore · Trafic Maritime Réel',
    cardBosporusSub: 'Flux AIS + NMEA 0183 / 2000 et sécurité de transit des détroits',
    cardBosporusTag: 'BOSPHORE · AIS / VTS',
    cardBosporusAction: 'Ouvrir les Détroits →',
    cardEastmedTitle: 'Détroits Turcs & Méditerranée · MapLibre v5',
    cardEastmedSub: 'basemap.pmtiles hors ligne, globe 3D ↔ mercator et corridors TSS',
    cardEastmedTag: 'NASA · MAPLIBRE V5',
    cardEastmedAction: 'Ouvrir le Suivi →',
    cardSuezTitle: 'Canal de Suez · Satellite ISS & Goulots',
    cardSuezSub: 'Congestion du canal, déviation Cap de Bonne-Espérance et primes',
    cardSuezTag: 'SUEZ · SATELLITE ISS',
    cardSuezAction: 'Suivre les Goulots →',
    cardStudioTitle: 'Studio Flotte · Photo IMO & OpenUSD (.GLB / .USDZ)',
    cardStudioSub: 'Vérification IMO, coupe interne 3D et archive OpenUSD alignée 64 octets',
    cardStudioTag: 'THREE.JS · OPENUSD 1.0',
    cardStudioAction: 'Chercher par IMO →',
    dirKicker: '02 · RÉPERTOIRE SYSTÈME ENTREPRISE',
    dirTitle: '9 Domaines, 15 Modules Opérationnels.',
    dirSearchPlaceholder: 'Rechercher un espace (ex. météo, port, rapport)',
    dirSearchEmpty: 'Aucun espace ne correspond à cette recherche',
    dirDesc: 'Tous les domaines actifs, modules opérationnels et 6 technologies clés vérifiées en direct.',
    domainsHeading: 'ESPACES DE TRAVAIL ET LEURS FONCTIONS',
    modulesHeading: '15 MODULES OPÉRATIONNELS (M01–M15)',
    filterAll: 'Tous (15)',
    filterNav: 'Navigation & Passerelle',
    filterFleet: 'Flotte, Classe & Juridique',
    filterComm: 'Commercial & Finance',
    filterVault: 'Coffre & Rapports',
    openDomainAction: 'Ouvrir →',
    openModuleAction: 'Accéder →',
    techKicker: '03 · FONDATIONS ET CONTRÔLES',
    techTitle: 'Technologies utilisées et dernier contrôle',
    openAuditAction: 'Audit Sécurité & SBOM Complet →',
    statusLive: 'CONTRÔLE RÉUSSI',
    statusInUse: 'EN SERVICE',
    statusWaiting: 'Moteur local non connecté',
    statusOfflineCache: 'NON CONTRÔLÉ',
    footerBrand: 'CAELUS MARITIME OS',
    footerTech: 'Outil de route, de port et de faisabilité pour les opérations maritimes',
    footerContact: 'contact@caelusmaritime.dev',
  },
};

const OPERATIONAL_MODULES_15: ReadonlyArray<{
  code: string;
  id: ModuleId;
  group: Exclude<ModuleGroupFilter, 'all'>;
  titleTr: string;
  titleEn: string;
  summaryTr: string;
  summaryEn: string;
}> = [
  { code: 'M01', id: 'route_safety', group: 'nav', titleTr: 'Rota, UKC ve What-If Senaryoları', titleEn: 'Route, UKC & What-If Scenarios', summaryTr: 'SOLAS emniyet kapısı, çökme hesabı ve hız-yakıt optimumu', summaryEn: 'SOLAS safety gates, squat & speed-fuel optimization' },
  { code: 'M02', id: 'commercial_class', group: 'comm', titleTr: 'Ticari Satış, Fiyatlama ve 6 Kanal', titleEn: 'Commercial Sales & 6-Channel Pricing', summaryTr: 'Dinamik tarife, komisyon ve doluluk katkı analizi', summaryEn: 'Dynamic fare, commission & load-factor yield analysis' },
  { code: 'M03', id: 'agents_competitors', group: 'comm', titleTr: 'Liman Acenteleri ve Rakip Analizi', titleEn: 'Port Agencies & Competitor Analysis', summaryTr: 'Altın slot dağılımı, tarife karşılaştırması ve acente rehberi', summaryEn: 'Golden slots, tariff benchmarks & port agency directory' },
  { code: 'M04', id: 'operations_ports', group: 'nav', titleTr: 'Liman Operasyonu ve Rıhtım', titleEn: 'Port Operations & Berthing', summaryTr: 'Rıhtım uyumu, rampa açısı ve dönüş süresi yönetimi', summaryEn: 'Berth compatibility, ramp angle & turnaround ops' },
  { code: 'M05', id: 'port_dossier', group: 'vault', titleTr: 'Liman Ziyareti Dosyası (FAL 1–7)', titleEn: 'Port Call Dossier (FAL 1–7)', summaryTr: 'IMO FAL 1–7 formları, BIMCO SOF ve tek-tık ZIP arşivi', summaryEn: 'IMO FAL 1–7 forms, BIMCO SOF & 1-click ZIP package' },
  { code: 'M06', id: 'class_fleet', group: 'fleet', titleTr: 'Klas, Sertifika ve Filo Uyumu', titleEn: 'Class, Certificates & Fleet Compliance', summaryTr: '5 klas kuruluşu sörvey takvimi, CII ve AB ETS takibi', summaryEn: '5 class societies survey schedule, CII & EU ETS' },
  { code: 'M07', id: 'suppliers_legal', group: 'fleet', titleTr: 'Tedarikçi, Otorite ve Hukuk Masası', titleEn: 'Suppliers, Authorities & Legal Desk', summaryTr: 'Teklif skorlama, yaptırım taraması ve mevzuat uyumu', summaryEn: 'Quote scoring, sanctions screening & maritime law' },
  { code: 'M08', id: 'finance_cash', group: 'comm', titleTr: '52 Haftalık Nakit Akışı ve NPV/IRR', titleEn: '52-Week Cashflow & NPV/IRR', summaryTr: 'OTA tahsilat vadeleri, yakıt duyarlılığı ve kasa projeksiyonu', summaryEn: 'OTA collections, bunker sensitivity & cash projections' },
  { code: 'M09', id: 'crew_stcw', group: 'nav', titleTr: 'Mürettebat STCW ve Dinlenme Saatleri', titleEn: 'Crew STCW & Rest Hours', summaryTr: 'MLC/STCW 77 saat dinlenme kapısı ve vardiya uyumu', summaryEn: 'MLC/STCW 77h rest gate & watchkeeping compliance' },
  { code: 'M10', id: 'season_calendar', group: 'comm', titleTr: 'Sezonluk Doluluk ve Ek Sefer', titleEn: 'Season Calendar & Extra Sailings', summaryTr: 'Yoğun dönem kapasite planlaması ve sefer takvimi', summaryEn: 'Peak season capacity planning & sailing calendar' },
  { code: 'M11', id: 'fleet_investment', group: 'fleet', titleTr: 'Filo Yatırımı ve Dönüşüm Analizi', titleEn: 'Fleet Investment & Retrofit Analysis', summaryTr: 'Gemi yenileme, hibrit tahrik ve CAPEX geri dönüşü', summaryEn: 'Vessel renewal, hybrid propulsion & CAPEX payback' },
  { code: 'M12', id: 'network_strategy', group: 'comm', titleTr: 'Hat Ağı ve Filo Stratejisi', titleEn: 'Route Network & Fleet Strategy', summaryTr: 'Boş koridor keşfi ve çoklu hat kaynak dağılımı', summaryEn: 'Whitespace corridor discovery & multi-line allocation' },
  { code: 'M13', id: 'emergency_cards', group: 'nav', titleTr: 'Köprüüstü Acil Durum Kartları', titleEn: 'Bridge Emergency Action Cards', summaryTr: 'Yangın, karaya oturma, dümen arızası ve tahliye kontrolü', summaryEn: 'Fire, grounding, steering failure & evacuation checklists' },
  { code: 'M14', id: 'notebook', group: 'vault', titleTr: 'Yerel Bilgi Defteri ve Kaynaklar', titleEn: 'Local Knowledge Notebook & Sources', summaryTr: 'Atıflı mevzuat/belge indeksi ve çevrimdışı hibrit arama', summaryEn: 'Cited regulatory archive & offline hybrid search' },
  { code: 'M15', id: 'executive_report', group: 'vault', titleTr: 'Yönetici Raporu ve Kurul Paketi', titleEn: 'Executive Report & Board Pack', summaryTr: 'A4 PDF, formüllü .xlsx ve NATO DIANA Quad Chart dışa aktarımı', summaryEn: 'A4 PDF, live-formula .xlsx & NATO DIANA Quad Chart' },
];

/** Ne olursa tezgâhı için hız seçenekleri (knot): yavaş yük gemisinden hızlı feribota. */
const ETA_SPEED_OPTIONS: readonly number[] = [10, 14, 18, 24, 30, 36];

/** Filo Stüdyosu kapak görseli: hızlı feribot burnu, CAELUS paletine makyajlanmış fotoğraf. */
const STUDIO_PHOTO_CREDIT = 'Photo retouched for CAELUS';

/** Her operasyon modülünün (M01–M15) ait olduğu çalışma alanı. */
const MODULE_DOMAIN: Record<ModuleId, PrimaryDomainId> = {
  route_safety: 'globe',
  emergency_cards: 'globe',
  class_fleet: 'fleet',
  crew_stcw: 'fleet',
  agents_competitors: 'ports_authorities',
  operations_ports: 'ports_authorities',
  suppliers_legal: 'ports_authorities',
  commercial_class: 'manifests_commercial',
  port_dossier: 'manifests_commercial',
  season_calendar: 'manifests_commercial',
  finance_cash: 'executive_finance',
  fleet_investment: 'executive_finance',
  network_strategy: 'executive_finance',
  executive_report: 'executive_finance',
  notebook: 'local_vault',
};

/** Çalışma alanı sekmesinin hangi alana ait olduğu; fonksiyon çubuğu bu alanın M-modüllerini listeler. */
const TAB_DOMAIN: Partial<Record<HomeHubTab, PrimaryDomainId>> = {
  fleet_studio: 'fleet',
  agencies: 'ports_authorities',
  manifests: 'manifests_commercial',
  executive: 'executive_finance',
  gbrain: 'local_vault',
};

export const HomeHubScreen: React.FC<HomeHubScreenProps> = ({
  originPort,
  destinationPort,
  onSelectOrigin,
  onSelectDestination,
  onLaunchPassage,
  activeTab,
  tabContentRenderer,
  offlineMode = false,
  onStartGuidedDemo,
  passageExtra,
  onSelectDomain,
  onOpenModule,
  homeAsk,
  newMenuEnabled = true,
  fleetCount = 0,
  menuPersona = 'fleet_manager',
  onChangeMenuPersona,
  fleetVessels = [],
  selectedVessel = null,
  openIngestCount = 0,
  commercialNetEur = null,
  logoResetPulse = 0,
  onSelectVesselByImo,
  onAskCore,
  onShipOnboarded,
}) => {
  const { t, tf, locale } = useI18n();
  const copy = V6_HOME_COPY[locale] ?? V6_HOME_COPY.en;
  const worldCopy = WORLD_HERO_COPY[locale] ?? WORLD_HERO_COPY.en;
  const isTr = locale === 'tr';
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const [focusedWorldPort, setFocusedWorldPort] = useState<WorldPortPhotoEntry>(WORLD_PORT_GALLERY[0]);
  const [certificates, setCertificates] = useState<ShipCertificate[]>(() => readBrowserCertificatesLite());
  const [bugunAlertCount, setBugunAlertCount] = useState<number | null>(null);

  useEffect(() => {
    setCertificates(readBrowserCertificatesLite());
    const onStorage = () => setCertificates(readBrowserCertificatesLite());
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [activeTab]);

  useEffect(() => {
    if (!logoResetPulse || !mainScrollRef.current) return;
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (typeof mainScrollRef.current.scrollTo === 'function') {
      mainScrollRef.current.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
    } else {
      mainScrollRef.current.scrollTop = 0;
    }
  }, [logoResetPulse]);

  const refLat = originPort?.lat ?? focusedWorldPort.lat;
  const refLon = originPort?.lon ?? focusedWorldPort.lon;

  // ZERO STATIC WEATHER: only populated from real live fetch or timestamped prior live cache
  const [liveWeatherRec, setLiveWeatherRec] = useState<CachedLiveWeatherRecord | null>(() =>
    readCachedLiveWeather()
  );
  const [liveWeatherFresh, setLiveWeatherFresh] = useState<boolean>(false);
  const [dirQuery, setDirQuery] = useState<string>('');
  const [howOpen, setHowOpen] = useState<boolean>(false);
  const [dataStatusOpen, setDataStatusOpen] = useState<boolean>(false);
  const [designOpen, setDesignOpen] = useState<boolean>(false);
  const [fieldOpen, setFieldOpen] = useState<boolean>(false);

  // Live 6-technology telemetry (populated from live local/daemon APIs — zero static badges)
  const [feedsStatus, setFeedsStatus] = useState<LiveFeedsStatusPayload | null>(null);
  const [invariants, setInvariants] = useState<LiveInvariantsPayload | null>(null);
  const [cryptoStatus, setCryptoStatus] = useState<LiveVaultCryptoStatus | null>(null);
  const [sbom, setSbom] = useState<LiveSbomReport | null>(null);
  const [v7Status, setV7Status] = useState<AutonomousMindStatusReport | null>(null);
  const daemonState = useCarbonDaemonStore();
  const v7Copy = V7_COPY[locale] ?? V7_COPY.en;

  const live = useHomeLive();
  const liveCopy = homeLiveCopy(locale);
  const entryLabels = homeEntryLabels(locale);
  const [originSearch, setOriginSearch] = useState('');
  const [destSearch, setDestSearch] = useState('');
  const [originOptions, setOriginOptions] = useState<MaritimePort[]>([...VERIFIED_MARITIME_PORTS]);
  // Boş formda önerilen örnek rota (Çeşme → Sakız); kayıtta yoksa düğme hiç görünmez.
  const exampleOrigin = VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === 'TRCES');
  const exampleDestination = VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === 'GRJKH');
  const [destOptions, setDestOptions] = useState<MaritimePort[]>([...VERIFIED_MARITIME_PORTS]);
  const [openDropdown, setOpenDropdown] = useState<'origin' | 'dest' | null>(null);
  // Son kullanılan limanlar (en fazla 4) ve paylaşım bağlantısı durumu
  const [recentCodes, setRecentCodes] = useState<string[]>(() => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem('caelus.recentPorts') : null;
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 4) : [];
    } catch {
      return [];
    }
  });
  const [shareCopied, setShareCopied] = useState<boolean>(false);
  // Ne olursa tezgâhı: kaba süre için sabit hız seçimi (varsayılan 14 knot).
  const [etaKnots, setEtaKnots] = useState<number>(14);
  useEffect(() => {
    const picked = [originPort?.unlocode, destinationPort?.unlocode].filter((x): x is string => Boolean(x));
    if (picked.length === 0) return;
    setRecentCodes((prev) => {
      const next = [...picked, ...prev.filter((c) => !picked.includes(c))].slice(0, 4);
      try {
        window.localStorage.setItem('caelus.recentPorts', JSON.stringify(next));
      } catch {
        /* depolama kapalıysa yalnız bu oturumda tut */
      }
      return next;
    });
  }, [originPort?.unlocode, destinationPort?.unlocode]);
  const recentPorts = recentCodes
    .map((c) => VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === c))
    .filter((p): p is MaritimePort => Boolean(p))
    .filter((p) => p.unlocode !== originPort?.unlocode && p.unlocode !== destinationPort?.unlocode);
  // Sefer nesnesi: kaydedilen rota, plandan rapora tek kayıtta izlenir.
  const [voyages, applyVoyages] = useVoyages();
  const [openVoyageId, setOpenVoyageId] = useState<string | null>(null);
  const voyCopy = voyagesCopy(locale);
  const voyagePortName = (code: string) => VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === code)?.name ?? code;
  const currentVoyage =
    originPort && destinationPort ? findOpenVoyage(voyages, originPort.unlocode, destinationPort.unlocode) : undefined;
  const openVoyage = openVoyageId ? voyages.find((v) => v.id === openVoyageId) : undefined;
  const saveCurrentVoyage = () => {
    if (!originPort || !destinationPort) return;
    if (currentVoyage) {
      setOpenVoyageId(currentVoyage.id);
      return;
    }
    const now = new Date().toISOString();
    applyVoyages((prev) => createVoyage(prev, originPort.unlocode, destinationPort.unlocode, now).list);
  };
  const launchPassage = () => {
    if (currentVoyage) {
      const id = currentVoyage.id;
      applyVoyages((prev) => markVoyageLaunched(prev, id, new Date().toISOString()));
    }
    onLaunchPassage();
  };
  // Veri durumu merkezi: yalnız ana ekranın zaten okuduğu gerçek durumdan kurulur.
  /** Kaynak damgası: karar yazıldığı andaki hava değerleri, kaynağı ve alındığı zamanla. Veri yoksa damga yok. */
  const decisionEvidence = (): VoyageEvidence | null =>
    liveWeatherRec
      ? {
          source: liveWeatherRec.sourceLabel,
          asOf: liveWeatherRec.fetchedAtIso,
          state: liveWeatherFresh ? 'live' : 'cached',
          windKnots: liveWeatherRec.snapshot.windSpeedKnots,
          waveMeters: liveWeatherRec.snapshot.waveHeightMeters,
          visibilityNm: liveWeatherRec.snapshot.visibilityNm,
        }
      : null;

  const dataStatusRows = (): DataSourceRow[] => {
    const tr = locale === 'tr';
    const fromLoad = (r: { data: unknown; fromCache: boolean; asOf: string | null; error: string | null } | null): DataSourceState =>
      !r ? 'waiting' : r.data ? (r.fromCache ? 'cached' : 'live') : r.error ? 'off' : 'waiting';
    const feeds = feedsStatus;
    return [
      {
        id: 'straits-ais',
        name: tr ? 'Boğaz trafiği (AIS)' : 'Strait traffic (AIS)',
        state: fromLoad(live.straits),
        asOf: live.straits?.asOf ?? null,
      },
      {
        id: 'market-gazette',
        name: tr ? 'Piyasa gazetesi' : 'Market gazette',
        state: fromLoad(live.gazette),
        asOf: live.gazette?.asOf ?? null,
      },
      {
        id: 'port-weather',
        name: tr ? 'Liman havası' : 'Port weather',
        state: liveWeatherRec ? (liveWeatherFresh ? 'live' : 'cached') : 'off',
        asOf: liveWeatherRec?.fetchedAtIso ?? null,
        detail: liveWeatherRec?.sourceLabel,
      },
      {
        id: 'local-engine',
        name: tr ? 'Yerel motor' : 'Local engine',
        state: daemonState.connected ? 'live' : 'off',
        asOf: null,
      },
      {
        id: 'sea-feeds',
        name: tr ? 'Deniz verisi akışları' : 'Sea data feeds',
        state: feeds ? (feeds.isOfflineCache ? 'cached' : 'live') : 'off',
        asOf: feeds ? (feeds.isOfflineCache ? feeds.lastLiveAt ?? null : feeds.fetched_at) : null,
        detail: feeds ? (tr ? `${feeds.feeds.length} akış` : `${feeds.feeds.length} feeds`) : undefined,
      },
      {
        id: 'voyages',
        name: tr ? 'Seferlerim' : 'My voyages',
        state: 'local',
        asOf: null,
        detail: tr ? `${voyages.length} sefer` : `${voyages.length} voyages`,
      },
    ];
  };
  const copyShareLink = () => {
    if (!originPort || !destinationPort || typeof window === 'undefined') return;
    if (currentVoyage) {
      const id = currentVoyage.id;
      applyVoyages((prev) => addVoyageEvent(prev, id, 'shared', new Date().toISOString()));
    }
    const qs = new URLSearchParams({ origin: originPort.unlocode, dest: destinationPort.unlocode });
    const url = `${window.location.origin}/#/passage?${qs.toString()}`;
    void navigator.clipboard
      ?.writeText(url)
      .then(() => {
        setShareCopied(true);
        window.setTimeout(() => setShareCopied(false), 2000);
      })
      .catch(() => {});
  };
  const portCardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openDropdown) return;
    const onPointerDown = (e: MouseEvent) => {
      if (portCardRef.current && !portCardRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenDropdown(null);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openDropdown]);

  // Load real live feeds & 6-core-technology verification status (strictly local daemon / same-origin — zero external calls)
  useEffect(() => {
    if (activeTab !== 'passage') return;
    let active = true;
    void Promise.all([
      fetchLiveFeedsStatus().catch(() => null),
      fetchLiveInvariants().catch(() => null),
      fetchLiveVaultCryptoStatus().catch(() => null),
      fetchLiveSbomReport().catch(() => null),
    ]).then(([f, inv, cry, s]) => {
      if (!active) return;
      if (f) setFeedsStatus(f);
      if (inv) setInvariants(inv);
      if (cry) setCryptoStatus(cry);
      if (s) setSbom(s);
    });
    return () => {
      active = false;
    };
  }, [activeTab]);

  // Poll live CAELUS Core v7 autonomous mind status ONLY when local daemon is connected
  useEffect(() => {
    if (activeTab !== 'passage' || !daemonState.connected) return;
    let active = true;
    void fetchV7Status()
      .then((res) => {
        if (active && res.ok && res.data?.status) {
          setV7Status(res.data.status);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [activeTab, daemonState.connected]);

  // Fetch real live port marine weather ONLY when online opt-in is active & not in offline airplane mode
  useEffect(() => {
    if (activeTab !== 'passage') return;
    if (offlineMode || !isOnlineOptInActive()) {
      setLiveWeatherFresh(false);
      return;
    }
    let active = true;
    void fetchPortLiveWeather(refLat, refLon)
      .then((snap) => {
        if (!active) return;
        const rec: CachedLiveWeatherRecord = {
          snapshot: snap,
          fetchedAtIso: new Date().toISOString(),
          sourceLabel: WEATHER_ATTRIBUTION,
        };
        setLiveWeatherRec(rec);
        setLiveWeatherFresh(true);
        writeCachedLiveWeather(rec);
      })
      .catch(() => {
        if (active) setLiveWeatherFresh(false);
      });
    return () => {
      active = false;
    };
  }, [activeTab, refLat, refLon, offlineMode]);

  useEffect(() => {
    let active = true;
    searchMaritimePortsDynamic(originSearch).then((list) => {
      if (active) setOriginOptions(list);
    });
    return () => {
      active = false;
    };
  }, [originSearch]);

  useEffect(() => {
    let active = true;
    searchMaritimePortsDynamic(destSearch).then((list) => {
      if (active) setDestOptions(list);
    });
    return () => {
      active = false;
    };
  }, [destSearch]);

  const canLaunch =
    Boolean(originPort) &&
    Boolean(destinationPort) &&
    originPort?.unlocode !== destinationPort?.unlocode;

  const domainsList: Array<{
    id: PrimaryDomainId;
    code: string;
    label: string;
    icon: React.ComponentType<{ size?: number }>;
  }> = [
    { id: 'globe', code: 'D01', label: t('nav.passage'), icon: Globe2 },
    { id: 'fleet', code: 'D02', label: t('nav.fleet_studio'), icon: Ship },
    { id: 'ports_authorities', code: 'D03', label: t('nav.agencies'), icon: Building2 },
    { id: 'manifests_commercial', code: 'D04', label: t('nav.manifests'), icon: ClipboardCheck },
    { id: 'executive_finance', code: 'D05', label: t('nav.executive'), icon: TrendingUp },
    { id: 'worldmonitor', code: 'D06', label: t('nav.worldmonitor'), icon: Compass },
    { id: 'market_watch', code: 'D09', label: t('nav.market_watch'), icon: Newspaper },
    { id: 'local_vault', code: 'D07', label: t('nav.gbrain'), icon: Database },
    { id: 'assistant', code: 'D08', label: t('nav.assistant'), icon: Cpu },
  ];

  const straitsPayload = live.straits?.data ?? null;
  const highestStraitRisk: StraitRiskLevel | null = (() => {
    const list = straitsPayload?.straits ?? [];
    if (list.length === 0) return null;
    if (list.some((st) => st.risk_level === 'high')) return 'high';
    if (list.some((st) => st.risk_level === 'elevated')) return 'elevated';
    return 'normal';
  })();
  const homeStraitsRiskVisual = highestStraitRisk
    ? resolveStraitRiskVisual(highestStraitRisk, 'night', locale)
    : null;
  const statCopy = homeStatCopy(locale);
  // Only values that come from a real source are shown; a row without a live source shows no counter.
  const domainStat = (id: PrimaryDomainId): string | null => {
    if (id === 'worldmonitor') {
      const covered = straitsPayload?.straits.filter((st) => st.coverage === 'strait') ?? [];
      if (covered.length === 0) return null;
      return statCopy.straits(
        covered.reduce((a, st) => a + st.in_transit, 0),
        covered.reduce((a, st) => a + st.queue_total, 0)
      );
    }
    if (id === 'market_watch') {
      const counts = live.gazette?.data?.counts;
      if (!counts) return null;
      return statCopy.market(Object.values(counts).reduce((a, n) => a + n, 0));
    }
    if (id === 'globe' && originPort && destinationPort && canLaunch) {
      return statCopy.route(Math.round(haversineNm(originPort.lat, originPort.lon, destinationPort.lat, destinationPort.lon)));
    }
    return null;
  };
  const straitsCard = (() => {
    if (!straitsPayload) return { tag: liveCopy.straitsKickerWait, sub: liveCopy.straitsWaiting };
    const rows = straitsPayload.straits.map((st) =>
      st.coverage === 'strait'
        ? liveCopy.straitsRow(straitDisplayName(st, locale), st.in_transit, st.queue_total)
        : `${straitDisplayName(st, locale)}: ${liveCopy.straitsNoCoverage}`
    );
    const newest = Math.min(...straitsPayload.straits.map((st) => st.newest_report_age_s ?? Number.POSITIVE_INFINITY));
    const age = Number.isFinite(newest)
      ? ` · ${formatAgeSeconds(newest, { sec: isTr ? 'sn' : 's', min: isTr ? 'dk' : 'min', none: '—' })}`
      : '';
    return {
      tag: (live.straits?.fromCache ? liveCopy.straitsKickerCached : liveCopy.straitsKickerLive) + age,
      sub: rows.join(' | '),
    };
  })();
  const gazettePayload = live.gazette?.data ?? null;
  const marketCard = (() => {
    if (!gazettePayload) {
      return { tag: liveCopy.marketKickerWait, title: liveCopy.marketTitleFallback, sub: liveCopy.marketWaiting };
    }
    const lead = (isTr ? gazettePayload.items[0] : gazettePayload.items.find((it) => it.lang === 'en')) ?? gazettePayload.items[0];
    return {
      tag: live.gazette?.fromCache ? liveCopy.marketKickerCached : liveCopy.marketKickerLive,
      title: lead ? lead.title : liveCopy.marketTitleFallback,
      sub: liveCopy.marketCounts(gazettePayload.counts),
    };
  })();

  const handleDomainJump = (domain: PrimaryDomainId) => {
    if (onSelectDomain) {
      onSelectDomain(domain);
    }
  };

  const handleModuleJump = (modId: ModuleId) => {
    if (onOpenModule) {
      onOpenModule(modId);
    } else if (onSelectDomain) {
      onSelectDomain('globe');
    }
  };

  const sparkLive = Boolean(invariants?.spark_ada_native);
  const lean4Live = Boolean(invariants?.lean4_verified);
  const pqcLive = Boolean(cryptoStatus?.ml_kem_768_fips203);
  const sbomCount = sbom?.component_count ?? null;
  const sbomGpl = sbom?.gpl_agpl_count ?? 0;
  const sbomVerified = Boolean(sbom?.ed25519_verified);
  const daemonConnected = Boolean(feedsStatus?.daemon_live || sparkLive);

  // Task 11 PR 2: Real counts & inputs for 3D Daily Fleet Cover and "Bugün" role home
  const openVoyages = openVoyagesForToday(voyages);
  const shipsAtSeaCount = openVoyages.length > 0 ? openVoyages.length : canLaunch ? 1 : 0;
  const bugunWeatherInput: BugunLiveWeatherInput | null = liveWeatherRec
    ? {
        portName: originPort?.name ?? focusedWorldPort.portName,
        portUnlocode: originPort?.unlocode ?? focusedWorldPort.unlocode,
        countryIso2: originPort?.country ?? focusedWorldPort.unlocode.slice(0, 2),
        depthMeters: originPort?.maxDepthMeters ?? null,
        windKnots: liveWeatherRec.snapshot.windSpeedKnots,
        waveMeters: liveWeatherRec.snapshot.waveHeightMeters,
        visibilityNm: liveWeatherRec.snapshot.visibilityNm,
        fetchedAtIso: liveWeatherRec.fetchedAtIso,
        sourceLabel: liveWeatherRec.sourceLabel,
      }
    : null;
  const bugunStraitsInput: BugunStraitInput[] = (straitsPayload?.straits ?? []).map((st) => ({
    id: st.id,
    name: straitDisplayName(st, locale),
    queueTotal: st.queue_total,
    inTransit: st.in_transit,
    riskLevel: st.risk_level,
    fetchedAtIso: straitsPayload?.fetched_at,
    sourceUrl: '/api/v1/traffic/straits',
  }));
  const immediateAlertCount = (() => {
    const todayMs = Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
    let count = 0;
    for (const c of certificates) {
      if (typeof c.expiresOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.expiresOn)) {
        const expMs = Date.parse(`${c.expiresOn}T00:00:00Z`);
        if (Number.isFinite(expMs) && Math.round((expMs - todayMs) / 86_400_000) <= 30) {
          count += 1;
        }
      }
    }
    if (
      bugunWeatherInput &&
      weatherFlags({
        windKnots: bugunWeatherInput.windKnots,
        waveMeters: bugunWeatherInput.waveMeters,
        visibilityNm: bugunWeatherInput.visibilityNm,
      }).length > 0
    ) {
      count += 1;
    }
    for (const st of bugunStraitsInput) {
      const risk = String(st.riskLevel || '').toUpperCase();
      if (st.queueTotal >= 40 || risk === 'HIGH' || risk === 'CRITICAL') count += 1;
    }
    return count;
  })();
  const effectiveAlertCount = bugunAlertCount !== null ? bugunAlertCount : immediateAlertCount;
  const dailyCoverSentence = formatDailyCoverSentence(locale, shipsAtSeaCount, effectiveAlertCount);

  const fleetGlobeMarkers: GlobalHeroFleetMarker[] = (() => {
    const markers: GlobalHeroFleetMarker[] = [];
    for (const v of openVoyages.slice(0, 6)) {
      const dest = VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === v.destCode);
      const orig = VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === v.originCode);
      if (orig && dest) {
        markers.push({
          id: `voy-${v.id}`,
          name: `${orig.unlocode} → ${dest.unlocode}`,
          lon: (orig.lon + dest.lon) / 2,
          lat: (orig.lat + dest.lat) / 2,
          tone: effectiveAlertCount > 0 ? 'warn' : 'ok',
        });
      }
    }
    if (markers.length === 0 && originPort && destinationPort && canLaunch) {
      markers.push({
        id: `route-${originPort.unlocode}-${destinationPort.unlocode}`,
        name: `${originPort.unlocode} → ${destinationPort.unlocode}`,
        lon: (originPort.lon + destinationPort.lon) / 2,
        lat: (originPort.lat + destinationPort.lat) / 2,
        tone: effectiveAlertCount > 0 ? 'warn' : 'ok',
      });
    }
    return markers;
  })();

  const handleBugunSituationAction = (target: BugunActionTarget) => {
    if (target.kind === 'open_fleet_ship') {
      if (target.imo) onSelectVesselByImo?.(target.imo);
      handleDomainJump('fleet');
    } else if (target.kind === 'open_ports_entry') {
      if (target.unlocode) {
        const match = VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === target.unlocode);
        if (match) onSelectDestination(match);
      }
      handleDomainJump('ports_authorities');
    } else if (target.kind === 'open_straits') {
      handleDomainJump('worldmonitor');
    } else if (target.kind === 'open_voyage') {
      setOpenVoyageId(target.voyageId);
    } else if (target.kind === 'open_manifests') {
      handleDomainJump('manifests_commercial');
    } else if (target.kind === 'open_finance') {
      handleDomainJump('executive_finance');
    } else if (target.kind === 'focus_route_planner') {
      portCardRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    }
  };

  return (
    <div
      data-testid="home-hub-screen"
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        minHeight: 0,
        overflow: 'hidden',
        backgroundColor: activeTab === 'passage' ? 'var(--caelus-canvas, #040B14)' : 'var(--caelus-canvas, #040B14)',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <main
        ref={mainScrollRef}
        style={{
          position: 'relative',
          zIndex: 5,
          flex: 1,
          minHeight: 0,
          overflowY: activeTab === 'fleet_studio' ? 'hidden' : 'auto',
          overflowX: 'hidden',
          display: activeTab === 'fleet_studio' ? 'flex' : 'block',
          alignItems: activeTab === 'fleet_studio' ? 'stretch' : undefined,
          justifyContent: activeTab === 'fleet_studio' ? 'center' : undefined,
          padding: activeTab === 'passage' ? 0 : activeTab === 'fleet_studio' ? '12px 16px' : '20px 24px 36px',
          scrollPaddingTop: '24px',
        }}
      >
        {activeTab === 'passage' ? (
          <div style={{ width: '100%', background: 'var(--caelus-canvas, #040B14)' }}>
            {/* ================================================================
                BAND 1: GLOBAL MARITIME STAGE (MAPLIBRE v5 GLOBE + WORLD PORT PHOTOS)
                ================================================================ */}
            <section
              data-testid="v6-hero-band"
              className="caelus-home-hero"
            >
              {/* Global Globe & Multi-Port Hero (falls back to legacy Bosphorus header when ?flags=new_menu=0) */}
              <div
                data-testid="home-hero-photo-header"
                className="caelus-home-photo-header"
                style={
                  newMenuEnabled
                    ? {
                        minHeight: '300px',
                        background: 'linear-gradient(180deg, #071729 0%, #040B14 100%)',
                        borderBottom: '1px solid var(--caelus-border-subtle, #16304D)',
                      }
                    : undefined
                }
              >
              {/* Clipped backdrop layer */}
              <div
                aria-hidden={newMenuEnabled ? undefined : true}
                style={{
                  position: 'absolute',
                  inset: 0,
                  overflow: 'hidden',
                  pointerEvents: newMenuEnabled ? 'auto' : 'none',
                }}
              >
                {newMenuEnabled ? (
                  <Suspense fallback={null}>
                    <GlobalHeroGlobeLazy
                      focusCoord={{ lon: focusedWorldPort.lon, lat: focusedWorldPort.lat }}
                      routeLine={
                        originPort && destinationPort
                          ? { from: [originPort.lon, originPort.lat], to: [destinationPort.lon, destinationPort.lat] }
                          : null
                      }
                      fleetMarkers={fleetGlobeMarkers}
                    />
                  </Suspense>
                ) : (
                  <BosphorusLoop alt="" imgTestId="v6-hero-photo" />
                )}
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    pointerEvents: 'none',
                    background: newMenuEnabled
                      ? 'linear-gradient(90deg, rgba(4,11,20,0.92) 0%, rgba(7,23,41,0.72) 48%, rgba(4,11,20,0.28) 100%), linear-gradient(180deg, rgba(4,11,20,0.18) 0%, rgba(4,11,20,0.88) 100%)'
                      : 'linear-gradient(90deg, rgba(5,10,18,0.72) 0%, rgba(5,10,18,0.35) 42%, rgba(5,10,18,0) 70%), linear-gradient(180deg, rgba(5,10,18,0) 55%, rgba(5,10,18,0.85) 100%)',
                  }}
                />
              </div>

              {/* Hero Foreground Content */}
              <div className="caelus-home-photo-foreground" style={{ position: 'relative', zIndex: 2, pointerEvents: 'none' }}>
                <div
                  className={newMenuEnabled ? 'caelus-glass-float' : undefined}
                  style={
                    newMenuEnabled
                      ? {
                          maxWidth: '760px',
                          padding: '18px 20px',
                          pointerEvents: 'auto',
                          background: 'rgba(7, 23, 41, 0.86)',
                          borderColor: 'rgba(196, 166, 111, 0.34)',
                          color: '#F8FAFC',
                        }
                      : { pointerEvents: 'auto' }
                  }
                >
                {/* Eyebrow */}
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                  <span
                    data-testid="deterministic-hero-badge"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      color: newMenuEnabled ? '#F5E7C6' : '#B4BCC6',
                      fontSize: '12px',
                      fontWeight: 700,
                      letterSpacing: '0.12em',
                      textTransform: 'uppercase',
                    }}
                  >
                    <span>{newMenuEnabled ? worldCopy.stageEyebrow : copy.heroEyebrow}</span>
                  </span>
                </div>

                {/* Display Heading & Operational Lead */}
                <div style={{ maxWidth: '720px' }}>
                  <h1
                    style={{
                      fontFamily: 'var(--font-sans)',
                      fontSize: 'clamp(24px, 2.8vw, 36px)',
                      fontWeight: 600,
                      letterSpacing: '-0.02em',
                      color: '#FFFFFF',
                      margin: '0 0 10px 0',
                      lineHeight: 1.12,
                    }}
                  >
                    {t('app.heroTitle')}
                  </h1>
                  <p
                    style={{
                      color: '#D6E1EE',
                      fontSize: '14.5px',
                      maxWidth: '640px',
                      margin: 0,
                      lineHeight: 1.55,
                    }}
                  >
                    {t('app.heroSubtitle')}
                  </p>

                  {/* Task 11 PR 2: Real-count Daily Fleet Cover Sentence ("Bugün N gemi seferde, M uyarı") */}
                  {newMenuEnabled && (
                    <div
                      data-testid="bugun-daily-cover-sentence"
                      className="caelus-telemetry-num"
                      style={{
                        marginTop: '12px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '6px 10px',
                        background: 'rgba(4, 11, 20, 0.72)',
                        border: '1px solid rgba(196, 166, 111, 0.45)',
                        borderLeft: `3px solid ${effectiveAlertCount > 0 ? '#F59E0B' : '#2DD4BF'}`,
                        color: '#F5E7C6',
                        fontSize: '13px',
                        fontWeight: 700,
                        letterSpacing: '0.02em',
                      }}
                    >
                      <span>{dailyCoverSentence}</span>
                    </div>
                  )}

                  {/* At most 3 glanceable real-count facts (zero fake numbers) */}
                  {newMenuEnabled && (
                    <div
                      data-testid="hero-three-facts"
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: '16px',
                        marginTop: '14px',
                        paddingTop: '12px',
                        borderTop: '1px solid rgba(196, 166, 111, 0.24)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                        <span className="caelus-telemetry-num" style={{ fontSize: '16px', fontWeight: 700, color: '#2DD4BF' }}>
                          {VERIFIED_MARITIME_PORTS.length}
                        </span>
                        <span style={{ fontSize: '12px', color: '#D6E1EE' }}>{worldCopy.factPortsLabel}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                        <span className="caelus-telemetry-num" style={{ fontSize: '16px', fontWeight: 700, color: '#F5E7C6' }}>
                          {fleetCount}
                        </span>
                        <span style={{ fontSize: '12px', color: '#D6E1EE' }}>{worldCopy.factFleetLabel}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                        <span className="caelus-telemetry-num" style={{ fontSize: '16px', fontWeight: 700, color: '#2DD4BF' }}>
                          {WORLD_PORT_GALLERY.length}
                        </span>
                        <span style={{ fontSize: '12px', color: '#D6E1EE' }}>{worldCopy.factWatchLabel}</span>
                      </div>
                    </div>
                  )}

                  {/* Secondary links below headline */}
                  <div className="caelus-home-secondary-links" data-testid="home-secondary-links">
                    {onStartGuidedDemo && (
                      <button
                        type="button"
                        data-testid="guided-demo-launch-btn"
                        onClick={onStartGuidedDemo}
                        title={t('wave2.demoBannerTitle')}
                      >
                        <Film size={13} />
                        <span>{t('app.juryDemoBtn')}</span>
                      </button>
                    )}
                    <button type="button" data-testid="how-it-works-btn" onClick={() => setHowOpen(true)}>
                      <span>{entryLabels.howItWorks}</span>
                    </button>
                    <button type="button" data-testid="data-status-btn" onClick={() => setDataStatusOpen(true)}>
                      <span>{entryLabels.dataStatus}</span>
                    </button>
                    <button type="button" data-testid="field-mode-btn" onClick={() => setFieldOpen(true)}>
                      <span>{entryLabels.fieldMode}</span>
                    </button>
                  </div>
                </div>
                </div>
              </div>
              </div>

              {/* Multi-Continent Real World Port Photography Strip (Explicit Author & Licence Credits) */}
              {newMenuEnabled && (
                <div
                  data-testid="global-world-ports-gallery"
                  style={{
                    background: 'var(--caelus-canvas, #040B14)',
                    borderBottom: '1px solid var(--caelus-border-subtle, #16304D)',
                    padding: '16px 28px',
                  }}
                >
                  <div style={{ maxWidth: '1240px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div
                      className="caelus-telemetry-num"
                      style={{
                        fontSize: '11.5px',
                        fontWeight: 700,
                        letterSpacing: '0.14em',
                        textTransform: 'uppercase',
                        color: 'var(--caelus-gold-text, #F5E7C6)',
                      }}
                    >
                      {worldCopy.galleryHeading}
                    </div>
                    <div className="caelus-world-ports-grid">
                      {WORLD_PORT_GALLERY.map((entry, idx) => {
                        const isFocused = focusedWorldPort.unlocode === entry.unlocode;
                        return (
                          <button
                            key={entry.unlocode}
                            type="button"
                            data-testid={`world-port-card-${entry.unlocode}`}
                            aria-label={`${worldCopy.focusPortAriaPrefix}: ${entry.portName} (${entry.unlocode})`}
                            onClick={() => {
                              setFocusedWorldPort(entry);
                              const matched = VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === entry.unlocode);
                              if (matched) {
                                if (!originPort || originPort.unlocode === matched.unlocode) onSelectOrigin(matched);
                                else onSelectDestination(matched);
                              }
                            }}
                            style={{
                              padding: 0,
                              textAlign: 'left',
                              cursor: 'pointer',
                              background: 'var(--caelus-surface, #071729)',
                              border: `1px solid ${isFocused ? 'var(--caelus-gold, #C4A66F)' : 'var(--caelus-border-subtle, #16304D)'}`,
                              borderTop: `2px solid ${isFocused ? 'var(--caelus-gold, #C4A66F)' : 'var(--caelus-border-subtle, #16304D)'}`,
                              display: 'flex',
                              flexDirection: 'column',
                              overflow: 'hidden',
                              color: 'var(--caelus-ink-primary, #F8FAFC)',
                            }}
                          >
                            <img
                              src={entry.imageSrc}
                              alt={`${entry.portName} (${entry.unlocode})`}
                              data-testid={idx === 0 ? 'v6-hero-photo' : `world-port-img-${entry.unlocode}`}
                              loading="eager"
                              decoding="async"
                              style={{
                                width: '100%',
                                height: '132px',
                                objectFit: 'cover',
                                display: 'block',
                                flexShrink: 0,
                              }}
                            />
                            <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                                <span style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
                                  {entry.portName}
                                </span>
                                <span
                                  className="caelus-telemetry-num"
                                  style={{
                                    fontSize: '11px',
                                    fontWeight: 700,
                                    color: 'var(--caelus-gold-text, #F5E7C6)',
                                    border: '1px solid var(--caelus-border-strong)',
                                    padding: '1px 5px',
                                  }}
                                >
                                  {entry.unlocode}
                                </span>
                              </div>
                              <div style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary)' }}>
                                {entry.continent[locale] ?? entry.continent.en}
                              </div>
                              <div
                                data-testid={`world-port-credit-${entry.unlocode}`}
                                style={{ fontSize: '11px', color: 'var(--caelus-ink-muted)', marginTop: '2px' }}
                              >
                                {`${entry.author} · ${entry.license}`}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Task 11 PR 2: "Bugün" Role-Based Home (Ranked Situation Cards + Cached 1x/Day Morning Brief) */}
              {newMenuEnabled && (
                <Suspense fallback={null}>
                  <BugunRoleHomeLazy
                    role={menuPersona}
                    onChangeRole={(next) => onChangeMenuPersona?.(next)}
                    fleetVessels={fleetVessels}
                    selectedVessel={selectedVessel}
                    certificates={certificates}
                    openVoyages={openVoyages}
                    portNameLookup={voyagePortName}
                    voyageStepLabelLookup={(status) => voyCopy.status[status]}
                    liveWeather={bugunWeatherInput}
                    straits={bugunStraitsInput}
                    openIngestCount={openIngestCount}
                    activeCorridorLabel={
                      originPort && destinationPort
                        ? `${originPort.name} → ${destinationPort.name}`
                        : null
                    }
                    commercialNetEur={commercialNetEur}
                    shipsAtSeaCount={shipsAtSeaCount}
                    onSituationAction={handleBugunSituationAction}
                    onAlertCountChange={setBugunAlertCount}
                    onAskCore={onAskCore}
                    onShipOnboarded={onShipOnboarded}
                  />
                </Suspense>
              )}

              <div data-testid="home-launcher-surface" className="caelus-home-launcher-surface">
              <div className="caelus-home-work-grid">
                {/* Zero-Overlap Dynamic UN/LOCODE Origin & Destination Port Launcher */}
                <div
                  ref={portCardRef}
                  data-testid="v6-corridor-launcher-card"
                  style={{
                    position: 'relative',
                    zIndex: openDropdown ? 60 : 12,
                    padding: '20px',
                    background: 'var(--caelus-home-card-bg, #0A0D12)',
                    border: '1px solid var(--caelus-home-card-border, #334155)',
                  }}
                >
                  <div className="caelus-v6-port-grid">
                    {/* Origin Port Selector Column (Dedicated label above auto-height button — 0px overlap) */}
                    <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0 }}>
                      <span
                        data-testid="origin-port-label"
                        className="caelus-home-field-label"
                        style={{ display: 'block', lineHeight: 1.35, color: '#D8DDE4', margin: 0 }}
                      >
                        {t('app.originLabel')}
                      </span>
                      <button
                        type="button"
                        data-testid="origin-port-trigger"
                        onClick={() => setOpenDropdown(openDropdown === 'origin' ? null : 'origin')}
                        style={{
                          width: '100%',
                          flex: '1 1 auto',
                          minHeight: '62px',
                          height: 'auto',
                          background: '#0A0D12',
                          border: '1px solid #3E4656',
                          borderRadius: '0px',
                          padding: '10px 14px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                          color: '#FFFFFF',
                          cursor: 'pointer',
                          textAlign: 'left',
                          overflow: 'hidden',
                        }}
                      >
                        <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                          <div
                            style={{
                              fontSize: '13.5px',
                              fontWeight: 600,
                              color: '#FFFFFF',
                              lineHeight: 1.3,
                              overflowWrap: 'anywhere',
                            }}
                          >
                            {originPort ? originPort.name : t('app.selectOriginPlaceholder')}
                          </div>
                          <div
                            style={{
                              fontSize: '12px',
                              color: '#9BA3B0',
                              lineHeight: 1.35,
                              marginTop: '2px',
                              overflowWrap: 'anywhere',
                            }}
                          >
                            {originPort
                              ? `${originPort.unlocode} · ${copy.depthPrefix} ${originPort.maxDepthMeters} ${t('ui.unitMeter')}`
                              : copy.originHint}
                          </div>
                        </div>
                        {originPort ? (
                          <span
                            className="caelus-mono-num"
                            style={{
                              flexShrink: 0,
                              fontSize: '12px',
                              color: '#E5CE9F',
                              fontWeight: 700,
                              padding: '3px 7px',
                              border: '1px solid #2A303B',
                              background: '#000000',
                            }}
                          >
                            {originPort.unlocode}
                          </span>
                        ) : null}
                      </button>

                      {openDropdown === 'origin' && (
                        <div
                          data-testid="origin-port-dropdown"
                          style={{
                            position: 'absolute',
                            top: 'calc(100% + 4px)',
                            left: 0,
                            right: 0,
                            maxHeight: '320px',
                            background: '#05070A',
                            border: '1px solid #FFFFFF',
                            padding: '10px',
                            zIndex: 80,
                            overflow: 'hidden',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '8px',
                            color: '#FFFFFF',
                          }}
                        >
                          <div
                            style={{
                              flexShrink: 0,
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              background: '#000000',
                              padding: '7px 10px',
                              border: '1px solid #3E4656',
                            }}
                          >
                            <Search size={14} color="#9BA3B0" />
                            <input
                              type="text"
                              aria-label={t('ui.searchDeparturePortAria')}
                              value={originSearch}
                              onChange={(e) => setOriginSearch(e.target.value)}
                              placeholder={t('ui.departurePortPlaceholder')}
                              style={{
                                flex: 1,
                                background: 'transparent',
                                border: 'none',
                                outline: 'none',
                                color: '#FFFFFF',
                                fontSize: '12px',
                                fontFamily: 'var(--font-mono)',
                              }}
                            />
                          </div>
                          <div
                            style={{
                              flex: '1 1 auto',
                              minHeight: 0,
                              overflowY: 'auto',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '4px',
                            }}
                          >
                            {originOptions.map((p) => (
                              <button
                                key={p.unlocode}
                                type="button"
                                onClick={() => {
                                  onSelectOrigin(p);
                                  setOpenDropdown(null);
                                }}
                                style={{
                                  flexShrink: 0,
                                  width: '100%',
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  gap: '10px',
                                  padding: '8px 10px',
                                  border:
                                    originPort?.unlocode === p.unlocode
                                      ? '1px solid #FFFFFF'
                                      : '1px solid transparent',
                                  background:
                                    originPort?.unlocode === p.unlocode ? '#00205B' : 'transparent',
                                  color: '#FFFFFF',
                                  cursor: 'pointer',
                                  textAlign: 'left',
                                }}
                              >
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#FFFFFF' }}>
                                    {p.name}
                                  </div>
                                  <div style={{ fontSize: '12px', color: '#B4BCC6' }}>
                                    {localizePortRegionLabel(p.regionLabel, locale)} {t('ui.maxBullet')} {p.maxDepthMeters} {t('ui.unitMeter')}
                                  </div>
                                </div>
                                <span
                                  className="caelus-mono-num"
                                  style={{ flexShrink: 0, fontSize: '12px', color: '#E5CE9F', fontWeight: 700 }}
                                >
                                  {p.unlocode}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Kalkış → varış tek satırda okunsun diye ara ok */}
                    <span aria-hidden="true" className="caelus-v6-port-arrow">
                      <ArrowRight size={16} />
                    </span>

                    {/* Destination Port Selector Column (Dedicated label above auto-height button — 0px overlap) */}
                    <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0 }}>
                      <span
                        data-testid="dest-port-label"
                        className="caelus-home-field-label"
                        style={{ display: 'block', lineHeight: 1.35, color: '#D8DDE4', margin: 0 }}
                      >
                        {t('app.destinationLabel')}
                      </span>
                      <button
                        type="button"
                        data-testid="dest-port-trigger"
                        onClick={() => setOpenDropdown(openDropdown === 'dest' ? null : 'dest')}
                        style={{
                          width: '100%',
                          flex: '1 1 auto',
                          minHeight: '62px',
                          height: 'auto',
                          background: '#0A0D12',
                          border: '1px solid #3E4656',
                          borderRadius: '0px',
                          padding: '10px 14px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                          color: '#FFFFFF',
                          cursor: 'pointer',
                          textAlign: 'left',
                          overflow: 'hidden',
                        }}
                      >
                        <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                          <div
                            style={{
                              fontSize: '13.5px',
                              fontWeight: 600,
                              color: '#FFFFFF',
                              lineHeight: 1.3,
                              overflowWrap: 'anywhere',
                            }}
                          >
                            {destinationPort ? destinationPort.name : t('app.selectDestinationPlaceholder')}
                          </div>
                          <div
                            style={{
                              fontSize: '12px',
                              color: '#9BA3B0',
                              lineHeight: 1.35,
                              marginTop: '2px',
                              overflowWrap: 'anywhere',
                            }}
                          >
                            {destinationPort
                              ? `${destinationPort.unlocode} · ${destinationPort.schengenGate ? copy.schengenGate : copy.nationalGate}`
                              : copy.destHint}
                          </div>
                        </div>
                        {destinationPort ? (
                          <span
                            className="caelus-mono-num"
                            style={{
                              flexShrink: 0,
                              fontSize: '12px',
                              color: '#E5CE9F',
                              fontWeight: 700,
                              padding: '3px 7px',
                              border: '1px solid #2A303B',
                              background: '#000000',
                            }}
                          >
                            {destinationPort.unlocode}
                          </span>
                        ) : null}
                      </button>

                      {openDropdown === 'dest' && (
                        <div
                          data-testid="dest-port-dropdown"
                          style={{
                            position: 'absolute',
                            top: 'calc(100% + 4px)',
                            left: 0,
                            right: 0,
                            maxHeight: '320px',
                            background: '#05070A',
                            border: '1px solid #FFFFFF',
                            padding: '10px',
                            zIndex: 80,
                            overflow: 'hidden',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '8px',
                            color: '#FFFFFF',
                          }}
                        >
                          <div
                            style={{
                              flexShrink: 0,
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              background: '#000000',
                              padding: '7px 10px',
                              border: '1px solid #3E4656',
                            }}
                          >
                            <Search size={14} color="#9BA3B0" />
                            <input
                              type="text"
                              aria-label={t('ui.searchArrivalPortAria')}
                              value={destSearch}
                              onChange={(e) => setDestSearch(e.target.value)}
                              placeholder={t('ui.arrivalPortPlaceholder')}
                              style={{
                                flex: 1,
                                background: 'transparent',
                                border: 'none',
                                outline: 'none',
                                color: '#FFFFFF',
                                fontSize: '12px',
                                fontFamily: 'var(--font-mono)',
                              }}
                            />
                          </div>
                          <div
                            style={{
                              flex: '1 1 auto',
                              minHeight: 0,
                              overflowY: 'auto',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '4px',
                            }}
                          >
                            {destOptions.map((p) => (
                              <button
                                key={p.unlocode}
                                type="button"
                                onClick={() => {
                                  onSelectDestination(p);
                                  setOpenDropdown(null);
                                }}
                                style={{
                                  flexShrink: 0,
                                  width: '100%',
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  gap: '10px',
                                  padding: '8px 10px',
                                  border:
                                    destinationPort?.unlocode === p.unlocode
                                      ? '1px solid #FFFFFF'
                                      : '1px solid transparent',
                                  background:
                                    destinationPort?.unlocode === p.unlocode ? '#00205B' : 'transparent',
                                  color: '#FFFFFF',
                                  cursor: 'pointer',
                                  textAlign: 'left',
                                }}
                              >
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#FFFFFF' }}>
                                    {p.name}
                                  </div>
                                  <div style={{ fontSize: '12px', color: '#B4BCC6' }}>
                                    {localizePortRegionLabel(p.regionLabel, locale)} {t('ui.maxBullet')} {p.maxDepthMeters} {t('ui.unitMeter')}
                                  </div>
                                </div>
                                <span
                                  className="caelus-mono-num"
                                  style={{ flexShrink: 0, fontSize: '12px', color: '#E5CE9F', fontWeight: 700 }}
                                >
                                  {p.unlocode}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Launch 3D Passage CTA */}
                    <button
                      type="button"
                      data-testid="launch-passage-btn"
                      disabled={!canLaunch}
                      aria-describedby={canLaunch ? undefined : 'home-launch-help'}
                      title={canLaunch ? undefined : originPort && destinationPort ? tf('home-route-same-port') : originPort ? liveCopy.routeNeedDestination : destinationPort ? liveCopy.routeNeedOrigin : liveCopy.routeNeedPorts}
                      onClick={launchPassage}
                      className="caelus-btn-primary caelus-v6-launch-btn"
                      style={{
                        minHeight: '48px',
                        alignSelf: 'end',
                        padding: '0 24px',
                        fontSize: '14px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      <span>{t('app.launchPassageBtn')}</span>
                      <ArrowRight size={15} />
                    </button>
                  </div>

                  {/* Seçilen koridor için canlı ön izleme: gerçek mesafe + boğazlardaki anlık AIS durumu */}
                  <div
                    data-testid="v6-route-live-preview"
                    data-ready={canLaunch ? 'true' : 'false'}
                    className="caelus-route-summary"
                    style={{ marginTop: '12px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 20px', fontSize: '12.5px', color: '#B4BCC6' }}
                  >
                    {originPort && destinationPort && canLaunch ? (
                      <>
                        <span className="caelus-telemetry-num" style={{ color: '#FFFFFF', fontWeight: 700 }}>
                          {`${originPort.name} → ${destinationPort.name}`}
                        </span>
                        <span className="caelus-telemetry-num">
                          {liveCopy.routeDistance(Math.round(haversineNm(originPort.lat, originPort.lon, destinationPort.lat, destinationPort.lon)))}
                        </span>
                        <span className="caelus-telemetry-num" data-testid="home-route-eta">
                          {liveCopy.routeEtaAt(
                            Math.max(1, Math.round(haversineNm(originPort.lat, originPort.lon, destinationPort.lat, destinationPort.lon) / etaKnots)),
                            etaKnots,
                          )}
                        </span>
                        <select
                          data-testid="home-route-speed"
                          aria-label={liveCopy.routeSpeedLabel}
                          title={liveCopy.routeSpeedLabel}
                          value={etaKnots}
                          onChange={(e) => setEtaKnots(Number(e.target.value))}
                          className="caelus-input"
                          style={{ height: '32px', padding: '0 8px', fontSize: '12px', background: '#000000', color: '#FFFFFF', border: '1px solid #333842' }}
                        >
                          {ETA_SPEED_OPTIONS.map((kn) => (
                            <option key={kn} value={kn}>
                              {`${kn} kn`}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          data-testid="home-route-share-btn"
                          className="caelus-btn-ghost"
                          onClick={copyShareLink}
                          aria-live="polite"
                          style={{ height: '32px', padding: '0 12px', fontSize: '12px', background: '#000000' }}
                        >
                          {shareCopied ? liveCopy.routeShareCopied : liveCopy.routeShare}
                        </button>
                        <button
                          type="button"
                          data-testid="home-route-save-voyage-btn"
                          className="caelus-btn-ghost"
                          onClick={saveCurrentVoyage}
                          aria-pressed={Boolean(currentVoyage)}
                          style={{ height: '32px', padding: '0 12px', fontSize: '12px', background: '#000000' }}
                        >
                          {currentVoyage ? voyCopy.saved : voyCopy.save}
                        </button>
                        {straitsPayload ? (
                          <span className="caelus-telemetry-num">
                            {`${liveCopy.routeStraitsLive}: ${straitsPayload.straits
                              .filter((st) => st.coverage === 'strait')
                              .map((st) => liveCopy.straitsRow(straitDisplayName(st, locale), st.in_transit, st.queue_total))
                              .join(' | ')}`}
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <>
                        <span id="home-launch-help" data-testid="home-launch-help">
                          {originPort && destinationPort ? tf('home-route-same-port') : originPort ? liveCopy.routeNeedDestination : destinationPort ? liveCopy.routeNeedOrigin : liveCopy.routeNeedPorts}
                        </span>
                        {!originPort && !destinationPort && exampleOrigin && exampleDestination ? (
                          <button
                            type="button"
                            data-testid="home-route-example-btn"
                            className="caelus-btn-ghost"
                            onClick={() => {
                              onSelectOrigin(exampleOrigin);
                              onSelectDestination(exampleDestination);
                            }}
                            style={{ height: '32px', padding: '0 12px', fontSize: '12px', background: '#000000' }}
                          >
                            {liveCopy.routeExample}
                          </button>
                        ) : null}
                        {recentPorts.length > 0 ? (
                          <span data-testid="home-recent-ports" style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
                            <span>{liveCopy.recentPorts}</span>
                            {recentPorts.map((p) => (
                              <button
                                key={p.unlocode}
                                type="button"
                                data-testid={`home-recent-port-${p.unlocode}`}
                                className="caelus-btn-ghost"
                                onClick={() => (originPort ? onSelectDestination(p) : onSelectOrigin(p))}
                                style={{ height: '32px', padding: '0 10px', fontSize: '12px', background: '#000000' }}
                              >
                                {p.name}
                              </button>
                            ))}
                          </span>
                        ) : null}
                      </>
                    )}
                  </div>

                  <VoyagesStrip locale={locale} voyages={voyages} portName={voyagePortName} onOpen={setOpenVoyageId} />

                  {/* Quick Transitions Row (Fleet Studio / Live Straits / CAELUS Çekirdek / Verification) */}
                  <div
                    style={{
                      marginTop: '14px',
                      paddingTop: '12px',
                      borderTop: '1px solid #222222',
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                    }}
                  >

                    {/* Honest Live Marine Feed Strip (ZERO HARDCODED 16.6 kn / 21.4 °C / 10.0 NM) */}
                    <div
                      data-testid="home-live-marine-strip"
                      style={{
                        display: 'inline-flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: '10px',
                        fontSize: '12px',
                        color: '#D8DDE4',
                      }}
                    >
                      {liveWeatherRec ? (
                        <>
                          <span
                            style={{
                              padding: '2px 7px',
                              border: `1px solid ${liveWeatherFresh ? '#10B981' : '#F59E0B'}`,
                              color: liveWeatherFresh ? '#34D399' : '#FBBF24',
                              fontSize: '12px',
                              fontWeight: 700,
                            }}
                          >
                            {liveWeatherFresh
                              ? `${copy.liveWeatherTag} · ${liveWeatherRec.sourceLabel}`
                              : `${copy.offlineCachePrefix} ${liveWeatherRec.fetchedAtIso.slice(0, 16).replace('T', ' ')}Z)`}
                          </span>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <Clock size={11} /> {liveWeatherRec.snapshot.localTimeFormatted}
                          </span>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <Wind size={11} />{' '}
                            <TelemetryNumber value={liveWeatherRec.snapshot.windSpeedKnots} unit="kn" decimals={1} />
                          </span>
                          <span>
                            {t('ui.waterShortCaps')}{' '}
                            <TelemetryNumber value={liveWeatherRec.snapshot.seaTempCelsius} unit="°C" decimals={1} />
                          </span>
                          <span>
                            {t('ui.visibilityShortCaps')}{' '}
                            <TelemetryNumber value={liveWeatherRec.snapshot.visibilityNm} unit="NM" decimals={1} />
                          </span>
                        </>
                      ) : !newMenuEnabled ? (
                        <span className="caelus-home-quiet-note" data-daemon={daemonConnected ? 'connected' : 'waiting'}>
                          {copy.waitingLiveWeather}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
                {homeAsk ? (
                  <div data-testid="home-ask-card" className="caelus-home-ask-card">
                    {homeAsk}
                  </div>
                ) : null}
              </div>
              </div>
            </section>

            {howOpen ? (
              <Suspense fallback={null}>
                <HowItWorksDialogLazy locale={locale} onClose={() => setHowOpen(false)} />
              </Suspense>
            ) : null}
            {dataStatusOpen ? (
              <Suspense fallback={null}>
                <DataStatusDialogLazy locale={locale} rows={dataStatusRows()} onClose={() => setDataStatusOpen(false)} />
              </Suspense>
            ) : null}
            {fieldOpen ? (
              <Suspense fallback={null}>
                <FieldModeScreenLazy
                  locale={locale}
                  voyages={voyages}
                  initialVoyageId={currentVoyage?.id}
                  portName={voyagePortName}
                  weather={
                    liveWeatherRec
                      ? {
                          windKnots: liveWeatherRec.snapshot.windSpeedKnots,
                          waveMeters: liveWeatherRec.snapshot.waveHeightMeters,
                          visibilityNm: liveWeatherRec.snapshot.visibilityNm,
                          asOf: liveWeatherRec.fetchedAtIso,
                          fresh: liveWeatherFresh,
                          source: liveWeatherRec.sourceLabel,
                        }
                      : null
                  }
                  sources={dataStatusRows()}
                  onAdvance={(id, next) => applyVoyages((prev) => setVoyageStatus(prev, id, next, new Date().toISOString()))}
                  onAddDecision={(id, text) => applyVoyages((prev) => addVoyageDecision(prev, id, text, new Date().toISOString(), decisionEvidence()))}
                  onClose={() => setFieldOpen(false)}
                />
              </Suspense>
            ) : null}
            {openVoyage ? (
              <VoyageDialog
                locale={locale}
                voyage={openVoyage}
                portName={voyagePortName}
                onLoad={() => {
                  const o = VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === openVoyage.originCode);
                  const d = VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === openVoyage.destCode);
                  if (o) onSelectOrigin(o);
                  if (d) onSelectDestination(d);
                  setOpenVoyageId(null);
                }}
                onAdvance={(next) => {
                  const id = openVoyage.id;
                  applyVoyages((prev) => setVoyageStatus(prev, id, next, new Date().toISOString()));
                }}
                onRemove={() => {
                  const id = openVoyage.id;
                  applyVoyages((prev) => removeVoyage(prev, id));
                  setOpenVoyageId(null);
                }}
                onClose={() => setOpenVoyageId(null)}
                onAddDecision={(text) => {
                  const id = openVoyage.id;
                  applyVoyages((prev) => addVoyageDecision(prev, id, text, new Date().toISOString(), decisionEvidence()));
                }}
              />
            ) : null}

            {/* Gün planı: bugünkü açık seferler, sıradaki adımları ve o anki hava uyarıları tek bantta. */}
            <DayPlanBand
              locale={locale}
              voyages={voyages}
              portName={voyagePortName}
              hideWhenEmpty={newMenuEnabled}
              weather={
                liveWeatherRec
                  ? {
                      windKnots: liveWeatherRec.snapshot.windSpeedKnots,
                      waveMeters: liveWeatherRec.snapshot.waveHeightMeters,
                      visibilityNm: liveWeatherRec.snapshot.visibilityNm,
                      asOf: liveWeatherRec.fetchedAtIso,
                      fresh: liveWeatherFresh,
                      source: liveWeatherRec.sourceLabel,
                    }
                  : null
              }
              onOpen={setOpenVoyageId}
              onAdvance={(id, next) => applyVoyages((prev) => setVoyageStatus(prev, id, next, new Date().toISOString()))}
            />

            {/* Sabah özeti: kapalı bölümden ana ekrana, rota bandının hemen altına taşındı (silme yok). */}
            {passageExtra && (!newMenuEnabled || canLaunch) ? (
              <section
                data-testid="home-morning-brief-band"
                style={{ background: '#000000', borderTop: '1px solid #222222', color: '#FFFFFF' }}
              >
                <div className="caelus-home-brief-inner" style={{ maxWidth: '1240px', margin: '0 auto', padding: '20px 28px' }}>
                  <div
                    style={{
                      background: '#0A0D12',
                      border: '1px solid #222222',
                      padding: '16px',
                      color: '#FFFFFF',
                    }}
                  >
                    {passageExtra}
                  </div>
                </div>
              </section>
            ) : null}

            {/* Aşamalı gösterim: ana ekranın tek işi rota fizibilitesi. Fotoğraflı kartlar, 15 modül dizini ve
                doğrulama bandı silinmedi; tek tıkla açılan "Tüm çalışma alanları ve doğrulama" bölümünde duruyor. */}
            <details
              className="caelus-disclosure"
              data-testid="home-more-disclosure"
              style={{ margin: 0, borderTop: '1px solid #222222', background: '#000000', color: '#FFFFFF' }}
            >
              <summary data-testid="home-more-toggle" style={{ maxWidth: '1240px', margin: '0 auto', padding: '16px 28px' }}>
                {tf("home-more-sections")}
              </summary>

              {/* Kısayollar: sol menüdeki çalışma alanlarına doğrudan geçiş (ana kartta tekrar etmesin diye burada). */}
              <div
                data-testid="home-quick-links"
                style={{ maxWidth: '1240px', margin: '0 auto', padding: '0 28px 16px', display: 'flex', flexWrap: 'wrap', gap: '8px' }}
              >
                <button
                  type="button"
                  data-testid="v6-quick-fleet-btn"
                  className="caelus-btn-ghost"
                  onClick={() => handleDomainJump('fleet')}
                  style={{ height: '32px', padding: '0 12px', fontSize: '12px', background: '#000000', color: '#FFFFFF', borderColor: '#3E4656' }}
                >
                  {copy.quickFleet}
                </button>
                <button
                  type="button"
                  data-testid="v6-quick-straits-btn"
                  className="caelus-btn-ghost"
                  onClick={() => handleDomainJump('worldmonitor')}
                  style={{ height: '32px', padding: '0 12px', fontSize: '12px', background: '#000000', color: '#FFFFFF', borderColor: '#3E4656' }}
                >
                  {copy.quickStraits}
                </button>
                <button
                  type="button"
                  data-testid="v6-quick-core-btn"
                  className="caelus-btn-ghost"
                  onClick={() => handleDomainJump('assistant')}
                  style={{ height: '32px', padding: '0 12px', fontSize: '12px', background: '#000000', color: '#FFFFFF', borderColor: '#3E4656' }}
                >
                  {copy.quickCore}
                </button>
                <button
                  type="button"
                  data-testid="v6-quick-security-btn"
                  className="caelus-btn-ghost"
                  onClick={() => handleDomainJump('local_vault')}
                  style={{ height: '32px', padding: '0 12px', fontSize: '12px', background: '#000000', color: '#FFFFFF', borderColor: '#3E4656' }}
                >
                  {copy.quickSecurity}
                </button>
              </div>

            {/* ================================================================
                BAND 2: PURE #000000 REAL MARITIME OPERATIONS & STRAITS PHOTOGRAPHY
                ================================================================ */}
            <section
              className="caelus-v6-offscreen"
              data-testid="v6-photo-operations-band"
              style={{
                width: '100%',
                background: '#000000',
                borderBottom: '1px solid #222222',
                padding: '44px 28px',
              }}
            >
              <div style={{ maxWidth: '1240px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '24px' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-end', gap: '16px' }}>
                  <div style={{ maxWidth: '640px' }}>
                    <div
                      className="caelus-telemetry-num"
                      style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.18em', color: '#E5CE9F', marginBottom: '6px' }}
                    >
                      {copy.opsKicker}
                    </div>
                    <h2 style={{ margin: '0 0 8px 0', fontSize: 'clamp(22px, 2.6vw, 32px)', fontWeight: 600, color: '#FFFFFF', lineHeight: 1.16 }}>
                      {copy.opsTitle}
                    </h2>
                    <p style={{ margin: 0, fontSize: '14px', color: '#B4BCC6', lineHeight: 1.55 }}>
                      {copy.opsSubtitle}
                    </p>
                  </div>
                </div>

                <div className="caelus-v6-photo-grid">
                  {[
                    {
                      tid: 'v6-photo-card-straits',
                      img: '/assets/v6/bosporus-traffic.jpg',
                      loop: true,
                      tag: straitsCard.tag,
                      title: liveCopy.straitsTitle,
                      sub: straitsCard.sub,
                      action: liveCopy.straitsAction,
                      domain: 'worldmonitor' as PrimaryDomainId,
                    },
                    {
                      tid: 'v6-photo-card-market',
                      img: '/assets/v6/hero-container-ship.jpg',
                      tag: marketCard.tag,
                      title: marketCard.title,
                      sub: marketCard.sub,
                      action: liveCopy.marketAction,
                      domain: 'market_watch' as PrimaryDomainId,
                    },
                    {
                      tid: 'v6-photo-card-studio',
                      img: '/assets/v7/fleet-studio-photo-art.webp',
                      credit: STUDIO_PHOTO_CREDIT,
                      tag: copy.cardStudioTag,
                      title: copy.cardStudioTitle,
                      sub: copy.cardStudioSub,
                      action: copy.cardStudioAction,
                      domain: 'fleet' as PrimaryDomainId,
                    },
                  ].map((card) => (
                    <article
                      key={card.tid}
                      data-testid={card.tid}
                      data-risk={card.tid === 'v6-photo-card-straits' && highestStraitRisk ? highestStraitRisk : undefined}
                      style={{
                        background: '#080A0E',
                        border:
                          card.tid === 'v6-photo-card-straits' && homeStraitsRiskVisual
                            ? `1px solid ${homeStraitsRiskVisual.border}`
                            : '1px solid #222222',
                        borderTop:
                          card.tid === 'v6-photo-card-straits' && homeStraitsRiskVisual
                            ? `3px solid ${homeStraitsRiskVisual.border}`
                            : '1px solid #222222',
                        display: 'flex',
                        flexDirection: 'column',
                      }}
                    >
                      <div style={{ position: 'relative', width: '100%', height: '210px', overflow: 'hidden', background: '#000000' }}>
                        {'loop' in card && card.loop ? (
                          <BosphorusLoop alt={card.title} />
                        ) : (
                          <img
                            src={card.img}
                            alt={card.title}
                            style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center 55%', display: 'block' }}
                          />
                        )}
                        {'loop' in card && card.loop ? (
                          <span
                            data-testid="v6-video-credit"
                            title={BOSPHORUS_LOOP_CREDIT_FULL}
                            style={{ position: 'absolute', right: 0, bottom: 0, padding: '2px 8px', fontSize: '12px', background: 'rgba(0,0,0,0.72)', color: '#D5DAE1' }}
                          >
                            {BOSPHORUS_LOOP_CREDIT}
                          </span>
                        ) : null}
                        {'credit' in card && card.credit ? (
                          <span
                            data-testid="v6-photo-credit"
                            style={{ position: 'absolute', right: 0, bottom: 0, padding: '2px 8px', fontSize: '12px', background: 'rgba(0,0,0,0.72)', color: '#D5DAE1' }}
                          >
                            {card.credit}
                          </span>
                        ) : null}
                      </div>
                      <div
                        style={{
                          padding: '16px 18px',
                          borderTop: '1px solid #222222',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                          flex: 1,
                        }}
                      >
                        <div
                          className="caelus-telemetry-num"
                          style={{
                            fontSize: '12px',
                            color: '#E5CE9F',
                            letterSpacing: '0.12em',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                            flexWrap: 'wrap',
                          }}
                        >
                          <span>{card.tag}</span>
                          {card.tid === 'v6-photo-card-straits' && homeStraitsRiskVisual && highestStraitRisk ? (
                            <span
                              data-testid="v6-straits-card-risk-badge"
                              data-risk={highestStraitRisk}
                              style={{
                                padding: '2px 6px',
                                border: `1px solid ${homeStraitsRiskVisual.border}`,
                                background: homeStraitsRiskVisual.bgTint,
                                color: homeStraitsRiskVisual.text,
                                fontSize: '11px',
                                fontWeight: 700,
                                letterSpacing: '0.06em',
                              }}
                            >
                              {homeStraitsRiskVisual.label}
                            </span>
                          ) : null}
                        </div>
                        <div style={{ fontSize: '16px', fontWeight: 600, color: '#FFFFFF', lineHeight: 1.25 }}>
                          {card.title}
                        </div>
                        <div style={{ fontSize: '13px', color: '#B4BCC6', lineHeight: 1.5, flex: 1 }}>
                          {card.sub}
                        </div>
                        <div style={{ paddingTop: '8px', borderTop: '1px solid #1C2028' }}>
                          <button
                            type="button"
                            onClick={() => handleDomainJump(card.domain)}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              padding: 0,
                              color: '#FFFFFF',
                              fontFamily: 'var(--font-mono)',
                              fontSize: '12px',
                              fontWeight: 700,
                              letterSpacing: '0.06em',
                              cursor: 'pointer',
                            }}
                          >
                            {card.action}
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            </section>

            {/* ================================================================
                BAND 3: PURE DAYLIGHT CORPORATE #FFFFFF SURFACE
                (#0B1220 ink · #DCDCDC 1px hairlines · #00205B NATO Navy)
                ================================================================ */}
            <section
              className="caelus-v6-offscreen"
              data-testid="v6-white-corporate-band"
              style={{
                width: '100%',
                background: '#FFFFFF',
                color: '#0B1220',
                borderBottom: '1px solid #DCDCDC',
                padding: '52px 28px',
              }}
            >
              <div style={{ maxWidth: '1240px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '36px' }}>
                {/* Header */}
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'flex-end',
                    gap: '20px',
                    paddingBottom: '20px',
                    borderBottom: '1px solid #DCDCDC',
                  }}
                >
                  <div style={{ maxWidth: '620px' }}>
                    <div
                      className="caelus-telemetry-num"
                      style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.18em', color: '#00205B', marginBottom: '6px' }}
                    >
                      {copy.dirKicker}
                    </div>
                    <h2 style={{ margin: 0, fontSize: 'clamp(24px, 3vw, 36px)', fontWeight: 600, letterSpacing: '-0.02em', color: '#0B1220' }}>
                      {copy.dirTitle}
                    </h2>
                  </div>
                  <p style={{ margin: 0, maxWidth: '460px', fontSize: '14px', color: '#374151', lineHeight: 1.6 }}>
                    {copy.dirDesc}
                  </p>
                </div>

                {/* Çalışma alanları: her alan kendi gerçek fonksiyonlarını taşır (M01–M15 tek yerde, alana göre) */}
                <div data-testid="v6-modules-15-grid" style={{ display: 'flex', flexDirection: 'column', border: '1px solid #DCDCDC' }}>
                  <div
                    className="caelus-telemetry-num"
                    style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.14em', color: '#00205B', padding: '12px 18px', borderBottom: '1px solid #DCDCDC', background: '#F8FAFC' }}
                  >
                    {copy.domainsHeading}
                  </div>
                  <div style={{ padding: '12px 18px', borderBottom: '1px solid #DCDCDC', background: '#FFFFFF' }}>
                    <input
                      type="search"
                      data-testid="home-dir-search"
                      value={dirQuery}
                      onChange={(e) => setDirQuery(e.target.value)}
                      placeholder={copy.dirSearchPlaceholder}
                      aria-label={copy.dirSearchPlaceholder}
                      style={{
                        width: '100%',
                        height: '40px',
                        padding: '0 12px',
                        border: '1px solid #C9CED6',
                        background: '#FFFFFF',
                        color: '#0B1220',
                        fontSize: '14px',
                      }}
                    />
                  </div>
                  {(() => {
                    const q = dirQuery.trim().toLocaleLowerCase(locale);
                    if (!q) return null;
                    const any = OPERATIONAL_MODULES_15.some((m) =>
                      `${m.code} ${m.titleTr} ${m.titleEn} ${m.summaryTr} ${m.summaryEn}`.toLocaleLowerCase(locale).includes(q),
                    );
                    return any ? null : (
                      <div data-testid="home-dir-search-empty" style={{ padding: '16px 18px', fontSize: '14px', color: '#374151' }}>
                        {copy.dirSearchEmpty}
                      </div>
                    );
                  })()}
                  {domainsList.map((dom) => {
                    const Icon = dom.icon;
                    const q = dirQuery.trim().toLocaleLowerCase(locale);
                    const mods = OPERATIONAL_MODULES_15.filter(
                      (m) =>
                        MODULE_DOMAIN[m.id] === dom.id &&
                        (!q ||
                          `${m.code} ${m.titleTr} ${m.titleEn} ${m.summaryTr} ${m.summaryEn}`
                            .toLocaleLowerCase(locale)
                            .includes(q) ||
                          dom.label.toLocaleLowerCase(locale).includes(q)),
                    );
                    if (q && mods.length === 0 && !dom.label.toLocaleLowerCase(locale).includes(q)) return null;
                    return (
                      <div
                        key={dom.id}
                        data-testid={`v6-domain-row-${dom.id}`}
                        style={{ display: 'grid', gridTemplateColumns: 'minmax(190px, 240px) 1fr', borderBottom: '1px solid #DCDCDC' }}
                        className="caelus-v6-domain-row"
                      >
                        <button
                          type="button"
                          data-testid={`v6-domain-card-${dom.id}`}
                          onClick={() => handleDomainJump(dom.id)}
                          style={{
                            background: '#FFFFFF',
                            color: '#0B1220',
                            border: 'none',
                            borderRight: '1px solid #DCDCDC',
                            padding: '16px 18px',
                            textAlign: 'left',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                          }}
                        >
                          <Icon size={17} />
                          <span style={{ display: 'flex', flexDirection: 'column', gap: '3px', minWidth: 0 }}>
                            <span style={{ fontSize: '14.5px', fontWeight: 700, lineHeight: 1.3 }}>{dom.label}</span>
                            {domainStat(dom.id) ? (
                              <span data-testid={`v6-domain-stat-${dom.id}`} className="caelus-telemetry-num" style={{ fontSize: '11px', fontWeight: 600, color: '#00205B' }}>
                                {domainStat(dom.id)}
                              </span>
                            ) : null}
                          </span>
                        </button>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 0 }}>
                          {mods.length === 0 ? (
                            <button
                              type="button"
                              onClick={() => handleDomainJump(dom.id)}
                              style={{ background: '#FFFFFF', color: '#00205B', border: 'none', padding: '16px 18px', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer', textAlign: 'left' }}
                            >
                              {copy.openDomainAction}
                            </button>
                          ) : (
                            mods.map((mod) => (
                              <button
                                key={mod.code}
                                type="button"
                                data-testid={`v6-module-card-${mod.code}`}
                                onClick={() => handleModuleJump(mod.id)}
                                title={isTr ? mod.summaryTr : mod.summaryEn}
                                style={{
                                  flex: '1 1 260px',
                                  background: '#FFFFFF',
                                  color: '#0B1220',
                                  border: 'none',
                                  borderRight: '1px solid #EBEBEB',
                                  padding: '14px 18px',
                                  textAlign: 'left',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '4px',
                                }}
                              >
                                <span style={{ fontSize: '14px', fontWeight: 600, lineHeight: 1.3 }}>{isTr ? mod.titleTr : mod.titleEn}</span>
                                <span style={{ fontSize: '12.5px', color: '#4A5260', lineHeight: 1.45 }}>{isTr ? mod.summaryTr : mod.summaryEn}</span>
                              </button>
                            ))
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Live 6-Core-Technology Verification Bar on White Corporate Surface */}
                <div
                  data-testid="v6-live-tech-verification-bar"
                  style={{
                    border: '1px solid #DCDCDC',
                    background: '#F8FAFC',
                    padding: '22px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '16px',
                  }}
                >
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                    <div>
                      <div className="caelus-telemetry-num" style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.14em', color: '#00205B' }}>
                        {copy.techKicker}
                      </div>
                      <div style={{ fontSize: '18px', fontWeight: 600, color: '#0B1220', marginTop: '2px' }}>
                        {copy.techTitle}
                      </div>
                    </div>
                    <button
                      type="button"
                      data-testid="v6-open-full-audit-btn"
                      onClick={() => handleDomainJump('local_vault')}
                      style={{
                        height: '38px',
                        padding: '0 16px',
                        background: '#00205B',
                        color: '#FFFFFF',
                        border: '1px solid #00205B',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <ShieldCheck size={14} />
                      <span>{copy.openAuditAction}</span>
                    </button>
                  </div>

                  <div className="caelus-v6-tech-grid">
                    {[
                      {
                        name: 'Ada SPARK 2014',
                        ok: sparkLive,
                        detail: sparkLive
                          ? `spark_ada_native=true · ${invariants?.vc_count ?? 6} VC`
                          : copy.statusWaiting,
                      },
                      {
                        name: 'Lean 4',
                        ok: lean4Live,
                        detail: lean4Live
                          ? `lean4_verified=true · sorry=${invariants?.sorry_count ?? 0}`
                          : copy.statusWaiting,
                      },
                      {
                        name: 'Ed25519 + ML-KEM-768',
                        ok: pqcLive,
                        detail: pqcLive
                          ? `FIPS 203 ML-KEM-768 + X25519`
                          : copy.statusWaiting,
                      },
                      {
                        name: 'MapLibre v5 + PMTiles',
                        ok: true,
                        inUse: true,
                        detail: 'basemap.pmtiles · Globe ↔ Mercator · TSS',
                      },
                      {
                        name: 'OpenUSD (.USDA / .USDZ)',
                        ok: true,
                        inUse: true,
                        detail: '#usda 1.0 · 64B STORED .usdz + .glb',
                      },
                      {
                        name: 'CycloneDX 1.5 SBOM',
                        ok: sbomVerified && sbomGpl === 0,
                        detail:
                          sbomCount !== null
                            ? `${sbomCount} comp · ${sbomGpl} GPL/AGPL · Ed25519`
                            : copy.statusWaiting,
                      },
                    ].map((tech) => (
                      <div
                        key={tech.name}
                        style={{
                          background: '#FFFFFF',
                          border: '1px solid #DCDCDC',
                          padding: '14px 16px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '6px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                          <span style={{ fontSize: '13.5px', fontWeight: 700, color: '#0B1220' }}>{tech.name}</span>
                          <span
                            className="caelus-telemetry-num"
                            style={{
                              fontSize: '12px',
                              fontWeight: 700,
                              padding: '2px 6px',
                              background: tech.ok ? '#ECFDF5' : '#F1F5F9',
                              color: tech.ok ? '#065F46' : '#374151',
                              border: `1px solid ${tech.ok ? '#10B981' : '#CBD5E1'}`,
                            }}
                          >
                            {'inUse' in tech && tech.inUse ? copy.statusInUse : tech.ok ? copy.statusLive : copy.statusOfflineCache}
                          </span>
                        </div>
                        <div className="caelus-telemetry-num" style={{ fontSize: '12px', color: '#374151' }}>
                          {tech.detail}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* CAELUS Core v7 Autonomous Living Mind Live Strip */}
                  <div
                    data-testid="v7-home-living-mind-strip"
                    style={{
                      background: '#000000',
                      color: '#FFFFFF',
                      border: '1px solid #1E293B',
                      padding: '16px 18px',
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxWidth: '760px' }}>
                      <div
                        className="caelus-telemetry-num"
                        style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.14em', color: '#38BDF8' }}
                      >
                        {v7Copy.homeStripEyebrow}
                      </div>
                      <div style={{ fontSize: '14px', fontWeight: 600, color: '#FFFFFF' }}>
                        {v7Copy.homeStripTitle}
                      </div>
                      <div className="caelus-telemetry-num" style={{ fontSize: '12px', color: '#9BA3B0' }}>
                        {v7Status
                          ? `${v7Copy.metricHeartbeat}: ${v7Status.autonomous_heartbeat_ticks} · ${v7Copy.metricKernelLock}: ${v7Status.immutable_kernel_intact ? v7Copy.metricKernelIntact : v7Copy.metricKernelUnverified} · ${localizeV7OnnxSlotState(v7Status.onnx_world_model_slot.slot_state, locale)}`
                          : copy.statusWaiting}
                      </div>
                    </div>
                    <button
                      type="button"
                      data-testid="v7-home-open-living-mind-btn"
                      onClick={() => handleDomainJump('assistant')}
                      style={{
                        height: '38px',
                        padding: '0 16px',
                        background: '#FFFFFF',
                        color: '#000000',
                        border: '1px solid #FFFFFF',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <Cpu size={14} />
                      <span>{v7Copy.homeStripOpenBtn}</span>
                    </button>
                  </div>
                </div>

              </div>
            </section>

            </details>

            {/* ================================================================
                BAND 4: OFFICIAL PURE #000000 FOOTER
                ================================================================ */}
            <footer
              style={{
                width: '100%',
                background: '#000000',
                color: '#B4BCC6',
                padding: '28px',
              }}
            >
              <div
                style={{
                  maxWidth: '1240px',
                  margin: '0 auto',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '16px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <img
                    src="/brand/caelus-logo.svg"
                    alt="CAELUS"
                    width={36}
                    height={36}
                    style={{ display: 'block', flexShrink: 0 }}
                  />
                  <div>
                    <div
                      className="caelus-telemetry-num"
                      style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.2em', color: '#FFFFFF' }}
                    >
                      {copy.footerBrand}
                    </div>
                    <div style={{ fontSize: '12px', color: '#9BA3B0', marginTop: '2px' }}>
                      {copy.footerTech}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    data-testid="design-system-btn"
                    className="caelus-btn-ghost"
                    onClick={() => setDesignOpen(true)}
                    style={{ height: '30px', padding: '0 10px', fontSize: '12px', background: '#000000', color: '#FFFFFF', borderColor: '#3E4656' }}
                  >
                    {DESIGN_SYSTEM_OPEN_LABEL[locale] ?? DESIGN_SYSTEM_OPEN_LABEL.en}
                  </button>
                  <div className="caelus-telemetry-num" style={{ fontSize: '12px', color: '#FFFFFF' }}>
                    {copy.footerContact}
                  </div>
                </div>
                {designOpen ? (
                  <Suspense fallback={null}>
                    <DesignSystemDialogLazy locale={locale} onClose={() => setDesignOpen(false)} />
                  </Suspense>
                ) : null}
              </div>
            </footer>
          </div>
        ) : (
          <div
            style={{
              width: '100%',
              maxWidth: activeTab === 'fleet_studio' ? 'none' : '1340px',
              margin: activeTab === 'fleet_studio' ? undefined : '0 auto',
              height: activeTab === 'fleet_studio' ? '100%' : undefined,
              minHeight: 0,
            }}
          >
            {(() => {
              const barDomain = TAB_DOMAIN[activeTab];
              const barMods = barDomain ? OPERATIONAL_MODULES_15.filter((m) => MODULE_DOMAIN[m.id] === barDomain) : [];
              const content = tabContentRenderer ? tabContentRenderer(activeTab) : null;
              const needsExternalAskCore =
                Boolean(onAskCore) &&
                (activeTab === 'worldmonitor' ||
                  activeTab === 'market_watch' ||
                  activeTab === 'gbrain');
              const askCoreBar =
                needsExternalAskCore && onAskCore ? (
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'flex-end',
                      padding: '0 0 10px',
                    }}
                  >
                    <AskCoreContextButton
                      context={{
                        screenId: activeTab,
                        shipImo: selectedVessel?.imo ?? null,
                        shipName: selectedVessel?.name ?? null,
                        portUnlocode: destinationPort?.unlocode ?? originPort?.unlocode ?? null,
                        portName: destinationPort?.name ?? originPort?.name ?? null,
                      }}
                      onAskCore={onAskCore}
                    />
                  </div>
                ) : null;
              if (barMods.length === 0) {
                return (
                  <>
                    {askCoreBar}
                    {content}
                  </>
                );
              }
              return (
                <div style={{ display: 'flex', flexDirection: 'column', height: activeTab === 'fleet_studio' ? '100%' : undefined, minHeight: 0 }}>
                  <nav className="caelus-v6-funcbar" data-testid="v6-domain-funcbar" aria-label={copy.domainsHeading}>
                    {barMods.map((mod) => (
                      <button
                        key={mod.code}
                        type="button"
                        data-testid={`v6-funcbar-${mod.code}`}
                        onClick={() => handleModuleJump(mod.id)}
                        title={isTr ? mod.summaryTr : mod.summaryEn}
                      >
                        <span className="caelus-v6-funcbar-code">{mod.code}</span>
                        <span>{isTr ? mod.titleTr : mod.titleEn}</span>
                      </button>
                    ))}
                  </nav>
                  {askCoreBar}
                  <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>{content}</div>
                </div>
              );
            })()}
          </div>
        )}
      </main>
    </div>
  );
};
