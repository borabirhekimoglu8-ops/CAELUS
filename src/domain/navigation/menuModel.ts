/**
 * CAELUS Task 11 PR 1 — Pure 3-Heading Navigation Model (`Filo / Sefer / Şirket`)
 *
 * Implements the owner-approved information architecture (15 Dec 2026):
 *   - Three headings: Filo (Fleet), Sefer (Voyage), Şirket (Company)
 *   - Role-driven heading order (captain -> Sefer first, finance -> Şirket first, fleet_manager -> Filo first)
 *   - Real-data-only live badges (zero invented counts)
 *   - Pinned favourites (max 4) & last 3 visited ships/ports persisted in localStorage
 *   - Zero-deletion before -> after function parity map (every legacy item <= 2 clicks or Hızlı git)
 */
import type { CaelusLocale } from '../../i18n';
import type { CompanyRole } from '../company/shipFields';
import type { RoleId } from '../../platform/types';

export type PrimaryDomainId =
  | 'globe'
  | 'fleet'
  | 'ports_authorities'
  | 'manifests_commercial'
  | 'executive_finance'
  | 'worldmonitor'
  | 'market_watch'
  | 'local_vault'
  | 'assistant';

export type MenuHeadingId = 'filo' | 'sefer' | 'sirket';
export type MenuPersonaId = 'fleet_manager' | 'captain' | 'finance' | 'agent';

/** K7 product surfaces wired into existing Voyage (`sefer`) and Company (`sirket`) menu groups (Paket J). */
export type K7SurfaceId = 'notary' | 'notary_verify' | 'wait_killer' | 'negotiation_room';

export interface K7MenuSurface {
  readonly id: K7SurfaceId;
  readonly heading: Extract<MenuHeadingId, 'sefer' | 'sirket'>;
  readonly hash: string;
  /** Cross-language search keywords for Ctrl+K and menu search (never rendered as module codes). */
  readonly keywords: string;
}

export const K7_MENU_SURFACES: readonly K7MenuSurface[] = [
  {
    id: 'notary',
    heading: 'sefer',
    hash: '#/notary',
    keywords: 'notary deniz noteri port-call laytime sof seal muhur ed25519',
  },
  {
    id: 'notary_verify',
    heading: 'sirket',
    hash: '#/notary/verify',
    keywords: 'notary verify muhur dogrula seal verification sha256 ed25519 offline',
  },
  {
    id: 'wait_killer',
    heading: 'sefer',
    hash: '#/wait-killer',
    keywords: 'wait-killer wait killer bekleme katili anchorage speed fuel slow steam',
  },
  {
    id: 'negotiation_room',
    heading: 'sefer',
    hash: '#/agencies?tab=negotiation',
    keywords: 'negotiation room iki taraf tek oda two sides one room bilateral offer agencies',
  },
];

export function k7SurfaceHash(id: string): string | null {
  return K7_MENU_SURFACES.find((s) => s.id === id)?.hash ?? null;
}

export const MENU_PERSONA_STORAGE_KEY = 'caelus_menu_persona_v1';
export const NAV_FAVOURITES_STORAGE_KEY = 'caelus_nav_favourites_v1';
export const NAV_RECENTS_STORAGE_KEY = 'caelus_nav_recents_v1';
export const MAX_NAV_FAVOURITES = 4;
export const MAX_NAV_RECENTS = 3;

export interface MenuHeadingGroup {
  readonly id: MenuHeadingId;
  readonly domains: readonly PrimaryDomainId[];
}

export const MENU_HEADING_GROUPS: Record<MenuHeadingId, MenuHeadingGroup> = {
  filo: {
    id: 'filo',
    domains: ['globe', 'fleet', 'worldmonitor'],
  },
  sefer: {
    id: 'sefer',
    domains: ['ports_authorities', 'manifests_commercial'],
  },
  sirket: {
    id: 'sirket',
    domains: ['executive_finance', 'market_watch', 'local_vault'],
  },
};

export function headingForDomain(domain: PrimaryDomainId): MenuHeadingId | null {
  if (MENU_HEADING_GROUPS.filo.domains.includes(domain)) return 'filo';
  if (MENU_HEADING_GROUPS.sefer.domains.includes(domain)) return 'sefer';
  if (MENU_HEADING_GROUPS.sirket.domains.includes(domain)) return 'sirket';
  return null;
}

export function computeMenuHeadingOrder(persona: MenuPersonaId): readonly MenuHeadingId[] {
  if (persona === 'captain' || persona === 'agent') return ['sefer', 'filo', 'sirket'];
  if (persona === 'finance') return ['sirket', 'filo', 'sefer'];
  return ['filo', 'sefer', 'sirket'];
}

export function isMenuPersonaId(value: string | null | undefined): value is MenuPersonaId {
  return value === 'fleet_manager' || value === 'captain' || value === 'finance' || value === 'agent';
}

export function readStoredMenuPersona(): MenuPersonaId | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(MENU_PERSONA_STORAGE_KEY);
      if (isMenuPersonaId(saved)) return saved;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function writeStoredMenuPersona(persona: MenuPersonaId): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(MENU_PERSONA_STORAGE_KEY, persona);
    }
  } catch {
    // ignore storage errors
  }
}

export function resolveMenuPersona(opts: {
  explicitPersona?: MenuPersonaId | null;
  companyRole?: CompanyRole | null;
  platformRole?: RoleId | null;
}): MenuPersonaId {
  if (opts.explicitPersona && isMenuPersonaId(opts.explicitPersona)) {
    return opts.explicitPersona;
  }
  if (opts.platformRole === 'operations_captain') return 'captain';
  if (opts.companyRole === 'fleet_manager' || opts.companyRole === 'owner' || opts.companyRole === 'admin') {
    return 'fleet_manager';
  }
  return 'fleet_manager';
}

export interface MenuBadgeCountsInput {
  fleetCount: number;
  activeVoyageCount: number;
  openIngestCount: number;
  warningCount: number;
}

export interface MenuBadgeDisplay {
  readonly filo: { text: string; tone: 'neutral' | 'alert' } | null;
  readonly sefer: { text: string; tone: 'neutral' | 'alert' } | null;
  readonly sirket: { text: string; tone: 'neutral' | 'alert' } | null;
}

/**
 * Pure real-data badge formatter. Returns null when count is 0 (never displays invented badges).
 */
export function computeMenuBadges(input: MenuBadgeCountsInput): MenuBadgeDisplay {
  const fleetN = Math.max(0, Math.floor(input.fleetCount || 0));
  const seferN = Math.max(0, Math.floor((input.activeVoyageCount || 0) + (input.openIngestCount || 0)));
  const warnN = Math.max(0, Math.floor(input.warningCount || 0));
  return {
    filo: fleetN > 0 ? { text: String(fleetN), tone: 'neutral' } : null,
    sefer: seferN > 0 ? { text: String(seferN), tone: 'neutral' } : null,
    sirket: warnN > 0 ? { text: `⚠${warnN}`, tone: 'alert' } : null,
  };
}

export interface NavRecentEntry {
  readonly kind: 'ship' | 'port';
  readonly id: string;
  readonly label: string;
  readonly sublabel: string;
  readonly visitedAtIso: string;
}

export function readNavFavourites(storage?: Pick<Storage, 'getItem'> | null): PrimaryDomainId[] {
  try {
    const st = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    const raw = st?.getItem(NAV_FAVOURITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is PrimaryDomainId => typeof x === 'string').slice(0, MAX_NAV_FAVOURITES);
  } catch {
    return [];
  }
}

export function toggleNavFavourite(
  current: readonly PrimaryDomainId[],
  domain: PrimaryDomainId,
  storage?: Pick<Storage, 'setItem'> | null
): PrimaryDomainId[] {
  const exists = current.includes(domain);
  const next = exists
    ? current.filter((id) => id !== domain)
    : [...current, domain].slice(-MAX_NAV_FAVOURITES);
  try {
    const st = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    st?.setItem(NAV_FAVOURITES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function readNavRecents(storage?: Pick<Storage, 'getItem'> | null): NavRecentEntry[] {
  try {
    const st = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    const raw = st?.getItem(NAV_RECENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is NavRecentEntry =>
          Boolean(x) &&
          typeof x === 'object' &&
          (x.kind === 'ship' || x.kind === 'port') &&
          typeof x.id === 'string' &&
          typeof x.label === 'string'
      )
      .slice(0, MAX_NAV_RECENTS);
  } catch {
    return [];
  }
}

export function recordNavRecent(
  current: readonly NavRecentEntry[],
  entry: Omit<NavRecentEntry, 'visitedAtIso'>,
  nowIso: string = new Date().toISOString(),
  storage?: Pick<Storage, 'setItem'> | null
): NavRecentEntry[] {
  const deduped = current.filter((item) => !(item.kind === entry.kind && item.id === entry.id));
  const next: NavRecentEntry[] = [{ ...entry, visitedAtIso: nowIso }, ...deduped].slice(0, MAX_NAV_RECENTS);
  try {
    const st = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    st?.setItem(NAV_RECENTS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export interface MenuCopy {
  readonly headings: Record<MenuHeadingId, string>;
  readonly domainLabels: Record<PrimaryDomainId, string>;
  readonly coreSearchPlaceholder: string;
  readonly coreSearchAria: string;
  readonly coreOpenLabel: string;
  readonly shipContextTitle: string;
  readonly shipShortcutCerts: string;
  readonly shipShortcutRoute: string;
  readonly shipShortcutTwin: string;
  readonly favouritesHeading: string;
  readonly recentsHeading: string;
  readonly pinAria: string;
  readonly unpinAria: string;
  readonly exportLabel: string;
  readonly exportAria: string;
  readonly exportA4: string;
  readonly exportAuthority: string;
  readonly exportSummary: string;
  readonly exportStudio3d: string;
  readonly exportSbom: string;
  readonly settingsLabel: string;
  readonly settingsAria: string;
  readonly appearanceGroup: string;
  readonly diagnosticsGroup: string;
  readonly roleOrderLabel: string;
  readonly personaLabels: Record<MenuPersonaId, string>;
  readonly colorBlindLabel: string;
  readonly largeTextLabel: string;
  readonly statusOffline: string;
  readonly overviewBreadcrumb: string;
  readonly diagnosticsZ3Label: string;
  readonly diagnosticsFlagsLabel: string;
}

export const MENU_COPY_BY_LOCALE: Record<CaelusLocale, MenuCopy> = {
  tr: {
    headings: { filo: 'Filo', sefer: 'Sefer', sirket: 'Şirket' },
    domainLabels: {
      globe: 'Harita & Deniz Sahnesi',
      fleet: 'Gemiler & 3B İkiz',
      worldmonitor: 'Boğazlar & Deniz İzleme',
      ports_authorities: 'Liman, Acente & Otoriteler',
      manifests_commercial: 'Yük, Manifesto & Sefer Akışı',
      executive_finance: 'Yönetim & Finans',
      market_watch: 'Piyasa & Navlun',
      local_vault: 'Belgeler & Kasa',
      assistant: 'CAELUS Çekirdek',
    },
    coreSearchPlaceholder: 'Çekirdek veya Hızlı git...',
    coreSearchAria: 'CAELUS Çekirdek araması veya Hızlı git',
    coreOpenLabel: 'CAELUS Çekirdek',
    shipContextTitle: 'Seçili Gemi',
    shipShortcutCerts: 'Sertifikalar',
    shipShortcutRoute: 'Rota',
    shipShortcutTwin: 'İkiz',
    favouritesHeading: 'Sabitlenenler',
    recentsHeading: 'Son Ziyaretler',
    pinAria: 'Sık kullanılanlara sabitle',
    unpinAria: 'Sabitlemeyi kaldır',
    exportLabel: 'Dışa aktar',
    exportAria: 'Mevcut ekranı dışa aktar',
    exportA4: 'Beyaz A4 Rapor Yazdır / PDF',
    exportAuthority: 'Otorite Özet Çıktısı (Gizlenmiş)',
    exportSummary: '5 Satırlık Özeti Kopyala',
    exportStudio3d: '3B İkiz (.GLB / .USDZ) Stüdyosu',
    exportSbom: 'İmzalı SBOM (CycloneDX 1.5 JSON)',
    settingsLabel: 'Ayarlar',
    settingsAria: 'Ayarlar, görünüm ve tanılama panelini aç veya kapat',
    appearanceGroup: 'GÖRÜNÜM & ERİŞİLEBİLİRLİK',
    diagnosticsGroup: 'AYARLAR › TANILAMA',
    roleOrderLabel: 'Menü Rolü',
    personaLabels: {
      fleet_manager: 'Filo Yöneticisi',
      captain: 'Kaptan',
      finance: 'Finans',
      agent: 'Acente',
    },
    colorBlindLabel: 'Renk körü dostu',
    largeTextLabel: 'Büyük metin',
    statusOffline: 'Çevrimdışı',
    overviewBreadcrumb: 'Filo · Sefer · Şirket',
    diagnosticsZ3Label: 'Z3 Kapısı: Hazır',
    diagnosticsFlagsLabel: 'Bayraklar',
  },
  en: {
    headings: { filo: 'Fleet', sefer: 'Voyage', sirket: 'Company' },
    domainLabels: {
      globe: 'Map & Sea Stage',
      fleet: 'Ships & 3D Twin',
      worldmonitor: 'Straits & Sea Watch',
      ports_authorities: 'Ports, Agents & Authorities',
      manifests_commercial: 'Cargo, Manifest & Port Call',
      executive_finance: 'Management & Finance',
      market_watch: 'Market & Freight',
      local_vault: 'Documents & Vault',
      assistant: 'CAELUS Core',
    },
    coreSearchPlaceholder: 'Ask Core or Quick jump...',
    coreSearchAria: 'Search CAELUS Core or Quick jump',
    coreOpenLabel: 'CAELUS Core',
    shipContextTitle: 'Selected Ship',
    shipShortcutCerts: 'Certificates',
    shipShortcutRoute: 'Route',
    shipShortcutTwin: '3D Twin',
    favouritesHeading: 'Pinned',
    recentsHeading: 'Recent',
    pinAria: 'Pin to favourites',
    unpinAria: 'Remove from favourites',
    exportLabel: 'Export',
    exportAria: 'Export current screen',
    exportA4: 'Print White A4 Report / PDF',
    exportAuthority: 'Redacted Authority Print',
    exportSummary: 'Copy 5-Line Summary',
    exportStudio3d: '3D Twin (.GLB / .USDZ) Studio',
    exportSbom: 'Signed SBOM (CycloneDX 1.5 JSON)',
    settingsLabel: 'Settings',
    settingsAria: 'Toggle settings, appearance, and diagnostics panel',
    appearanceGroup: 'APPEARANCE & ACCESSIBILITY',
    diagnosticsGroup: 'SETTINGS › DIAGNOSTICS',
    roleOrderLabel: 'Menu Role',
    personaLabels: {
      fleet_manager: 'Fleet Manager',
      captain: 'Captain',
      finance: 'Finance',
      agent: 'Agent',
    },
    colorBlindLabel: 'Colour-blind safe',
    largeTextLabel: 'Large text',
    statusOffline: 'Offline',
    overviewBreadcrumb: 'Fleet · Voyage · Company',
    diagnosticsZ3Label: 'Z3 Gate: Ready',
    diagnosticsFlagsLabel: 'Flags',
  },
  el: {
    headings: { filo: 'Στόλος', sefer: 'Πλους', sirket: 'Εταιρεία' },
    domainLabels: {
      globe: 'Χάρτης & Θαλάσσια Σκηνή',
      fleet: 'Πλοία & 3D Δίδυμο',
      worldmonitor: 'Στενά & Επιτήρηση',
      ports_authorities: 'Λιμένες, Πράκτορες & Αρχές',
      manifests_commercial: 'Φορτίο, Δηλωτικά & Πλους',
      executive_finance: 'Διοίκηση & Οικονομικά',
      market_watch: 'Αγορά & Ναύλοι',
      local_vault: 'Έγγραφα & Θησαυροφυλάκιο',
      assistant: 'Πυρήνας CAELUS',
    },
    coreSearchPlaceholder: 'Πυρήνας ή Γρήγορη μετάβαση...',
    coreSearchAria: 'Αναζήτηση στον Πυρήνα CAELUS ή Γρήγορη μετάβαση',
    coreOpenLabel: 'Πυρήνας CAELUS',
    shipContextTitle: 'Επιλεγμένο Πλοίο',
    shipShortcutCerts: 'Πιστοποιητικά',
    shipShortcutRoute: 'Διαδρομή',
    shipShortcutTwin: '3D Δίδυμο',
    favouritesHeading: 'Καρφιτσωμένα',
    recentsHeading: 'Πρόσφατα',
    pinAria: 'Καρφίτσωμα στα αγαπημένα',
    unpinAria: 'Αφαίρεση από τα αγαπημένα',
    exportLabel: 'Εξαγωγή',
    exportAria: 'Εξαγωγή τρέχουσας οθόνης',
    exportA4: 'Εκτύπωση Λευκής Αναφοράς A4 / PDF',
    exportAuthority: 'Εκτύπωση Αρχών (Απόκρυψη)',
    exportSummary: 'Αντιγραφή Σύνοψης 5 Γραμμών',
    exportStudio3d: 'Στούντιο 3D Διδύμου (.GLB / .USDZ)',
    exportSbom: 'Υπογεγραμμένο SBOM (CycloneDX 1.5 JSON)',
    settingsLabel: 'Ρυθμίσεις',
    settingsAria: 'Άνοιγμα ή κλείσιμο ρυθμίσεων, εμφάνισης και διαγνωστικών',
    appearanceGroup: 'ΕΜΦΑΝΙΣΗ & ΠΡΟΣΒΑΣΙΜΟΤΗΤΑ',
    diagnosticsGroup: 'ΡΥΘΜΙΣΕΙΣ › ΔΙΑΓΝΩΣΤΙΚΑ',
    roleOrderLabel: 'Ρόλος Μενού',
    personaLabels: {
      fleet_manager: 'Διαχειριστής Στόλου',
      captain: 'Πλοίαρχος',
      finance: 'Οικονομικά',
      agent: 'Πράκτορας',
    },
    colorBlindLabel: 'Φιλικό σε αχρωματοψία',
    largeTextLabel: 'Μεγάλο κείμενο',
    statusOffline: 'Εκτός σύνδεσης',
    overviewBreadcrumb: 'Στόλος · Πλους · Εταιρεία',
    diagnosticsZ3Label: 'Πύλη Z3: Έτοιμη',
    diagnosticsFlagsLabel: 'Σημαίες',
  },
  fr: {
    headings: { filo: 'Flotte', sefer: 'Voyage', sirket: 'Société' },
    domainLabels: {
      globe: 'Carte & Scène Maritime',
      fleet: 'Navires & Jumeau 3D',
      worldmonitor: 'Détroits & Veille',
      ports_authorities: 'Ports, Agents & Autorités',
      manifests_commercial: 'Cargaison, Manifeste & Escale',
      executive_finance: 'Direction & Finances',
      market_watch: 'Marché & Fret',
      local_vault: 'Documents & Coffre',
      assistant: 'Noyau CAELUS',
    },
    coreSearchPlaceholder: 'Noyau ou Accès rapide...',
    coreSearchAria: 'Rechercher dans le Noyau CAELUS ou Accès rapide',
    coreOpenLabel: 'Noyau CAELUS',
    shipContextTitle: 'Navire Sélectionné',
    shipShortcutCerts: 'Certificats',
    shipShortcutRoute: 'Route',
    shipShortcutTwin: 'Jumeau 3D',
    favouritesHeading: 'Épinglés',
    recentsHeading: 'Récents',
    pinAria: 'Épingler aux favoris',
    unpinAria: 'Retirer des favoris',
    exportLabel: 'Exporter',
    exportAria: 'Exporter l’écran actuel',
    exportA4: 'Imprimer Rapport A4 Blanc / PDF',
    exportAuthority: 'Impression Autorité (Masquée)',
    exportSummary: 'Copier le Résumé 5 Lignes',
    exportStudio3d: 'Studio Jumeau 3D (.GLB / .USDZ)',
    exportSbom: 'SBOM Signé (CycloneDX 1.5 JSON)',
    settingsLabel: 'Paramètres',
    settingsAria: 'Ouvrir ou fermer les paramètres, l’apparence et le diagnostic',
    appearanceGroup: 'APPARENCE & ACCESSIBILITÉ',
    diagnosticsGroup: 'PARAMÈTRES › DIAGNOSTIC',
    roleOrderLabel: 'Rôle Menu',
    personaLabels: {
      fleet_manager: 'Gestionnaire Flotte',
      captain: 'Commandant',
      finance: 'Finances',
      agent: 'Agent',
    },
    colorBlindLabel: 'Daltonisme sûr',
    largeTextLabel: 'Grand texte',
    statusOffline: 'Hors ligne',
    overviewBreadcrumb: 'Flotte · Voyage · Société',
    diagnosticsZ3Label: 'Porte Z3 : Prête',
    diagnosticsFlagsLabel: 'Drapeaux',
  },
};

export interface FunctionParityRecord {
  readonly id: string;
  readonly legacySurface: string;
  readonly legacyRouteOrTestId: string;
  readonly newLocation: string;
  readonly maxClicks: 1 | 2;
  readonly quickJumpAvailable: boolean;
}

/**
 * Machine-verifiable before -> after function parity registry (zero deletions).
 * Asserted by `tests/ui-pr1-menu-and-parity.test.tsx`.
 */
export const MENU_PARITY_MAP: readonly FunctionParityRecord[] = [
  { id: 'domain-globe', legacySurface: 'Planla › Sefer ve Harita', legacyRouteOrTestId: '/#/passage · primary-rail-globe', newLocation: 'Filo › Harita & Deniz Sahnesi', maxClicks: 1, quickJumpAvailable: true },
  { id: 'domain-fleet', legacySurface: 'Planla › Filo Stüdyosu (3B İkiz / GLB / USDZ)', legacyRouteOrTestId: '/#/fleet · primary-rail-fleet', newLocation: 'Filo › Gemiler & 3B İkiz', maxClicks: 1, quickJumpAvailable: true },
  { id: 'domain-worldmonitor', legacySurface: 'İzle › Boğazlar & Küresel İzleme / CAELUS Ağı', legacyRouteOrTestId: '/#/worldmonitor · primary-rail-worldmonitor', newLocation: 'Filo › Boğazlar & Deniz İzleme', maxClicks: 1, quickJumpAvailable: true },
  { id: 'domain-ports', legacySurface: 'Limanlar › Liman, Acente & Otoriteler / RFQ Pazaryeri / Gelen Kutusu', legacyRouteOrTestId: '/#/agencies · primary-rail-ports_authorities', newLocation: 'Sefer › Liman, Acente & Otoriteler', maxClicks: 1, quickJumpAvailable: true },
  { id: 'domain-manifests', legacySurface: 'Limanlar › Manifesto ve Ticaret', legacyRouteOrTestId: '/#/manifests · primary-rail-manifests_commercial', newLocation: 'Sefer › Yük, Manifesto & Sefer Akışı', maxClicks: 1, quickJumpAvailable: true },
  { id: 'domain-executive', legacySurface: 'Raporlar › Yönetici ve Finans', legacyRouteOrTestId: '/#/executive · primary-rail-executive_finance', newLocation: 'Şirket › Yönetim & Finans + Her ekranda Dışa aktar', maxClicks: 1, quickJumpAvailable: true },
  { id: 'domain-market', legacySurface: 'İzle › Piyasa ve Navlun', legacyRouteOrTestId: '/#/market · primary-rail-market_watch', newLocation: 'Şirket › Piyasa & Navlun', maxClicks: 1, quickJumpAvailable: true },
  { id: 'domain-vault', legacySurface: 'Raporlar › Kurumsal Hafıza & Yerel Kasa', legacyRouteOrTestId: '/#/vault · primary-rail-local_vault', newLocation: 'Şirket › Belgeler & Kasa (arka planda Çekirdek belleği)', maxClicks: 1, quickJumpAvailable: true },
  { id: 'domain-core', legacySurface: 'Laboratuvar (LAB) › CAELUS Çekirdek & v7', legacyRouteOrTestId: '/#/assistant · primary-rail-assistant', newLocation: 'Menü Üstü CAELUS Çekirdek Arama + Doğrudan Giriş', maxClicks: 1, quickJumpAvailable: true },
  { id: 'exports-all', legacySurface: 'Raporlar Bölümü (A4 PDF, Otorite Çıktısı, 5 Satır, GLB/USDZ, SBOM)', legacyRouteOrTestId: 'screen-export-btn', newLocation: 'Her Ekranda Üst Bar "Dışa aktar" Menüsü', maxClicks: 2, quickJumpAvailable: true },
  { id: 'quick-jump', legacySurface: 'CTRL+K Komut Paleti', legacyRouteOrTestId: 'topbar-cmd-os-btn · Ctrl+K', newLocation: 'Üst Bar & Menü Üstü "Hızlı git" (Ctrl+K)', maxClicks: 1, quickJumpAvailable: true },
  { id: 'settings-theme', legacySurface: 'Araçlar › Gündüz/Alacakaranlık/Gece & Siyah-Beyaz', legacyRouteOrTestId: 'topbar-tools-drawer-btn · topbar-lighting-selector', newLocation: 'Ayarlar › Görünüm & Erişilebilirlik (+ Renk Körü / Büyük Metin)', maxClicks: 2, quickJumpAvailable: true },
  { id: 'settings-diagnostics', legacySurface: 'Üst Bar Local Mode / LAB / VRAM-FPS / Airgap / Forensic HUD / Z3', legacyRouteOrTestId: 'settings-diagnostics-section · topbar-vram-fps-pill', newLocation: 'Ayarlar › Tanılama', maxClicks: 2, quickJumpAvailable: true },
  { id: 'modules-m01-m15', legacySurface: '15 Operasyonel Modül (M01–M15) ve 18 Sefer Çekmecesi', legacyRouteOrTestId: 'v6-module-card-M01..M15 · PassageDrawerId', newLocation: 'Filo/Sefer/Şirket Çalışma Alanları + Hızlı git', maxClicks: 2, quickJumpAvailable: true },
  { id: 'ship-shortcuts', legacySurface: 'Seçili Gemi Sertifika / Rota / İkiz Geçişleri', legacyRouteOrTestId: 'rail-selected-ship-context', newLocation: 'Menü Üstü Seçili Gemi Bağlam Bloğu (Sertifikalar / Rota / İkiz)', maxClicks: 1, quickJumpAvailable: true },
  { id: 'mobile-bottom-tabs', legacySurface: 'Mobil Gezinme (Filo / Sefer / Çekirdek / Şirket)', legacyRouteOrTestId: 'mobile-bottom-tab-bar · mobile-heading-subbar', newLocation: 'Alt Sekme Çubuğu (Filo / Sefer / Çekirdek / Şirket) + 2-Dokunuş Alt Şeridi', maxClicks: 2, quickJumpAvailable: true },
  { id: 'bridge-night-mode', legacySurface: 'Köprüüstü Gece Görüşü (Kırmızı Işık / Otomatik Karartma / Tam Ekran)', legacyRouteOrTestId: 'settings-bridge-night-btn · bridge-night-mode-overlay', newLocation: 'Ayarlar › Köprü Gece + Hızlı git (Ctrl+K) — ECDIS/OT bağlantısız ortak bileşen', maxClicks: 2, quickJumpAvailable: true },
  { id: 'regional-user-prefs', legacySurface: 'Dil, Birimler, Saat Dilimi & Para Birimi Tercihleri', legacyRouteOrTestId: 'settings-regional-prefs · port-units', newLocation: 'Ayarlar › Bölge & Birimler (Tüm ekranlarda senkronize, sahte kur yok)', maxClicks: 2, quickJumpAvailable: true },
  { id: 'k7-notary', legacySurface: 'K7 Faz 6 › Deniz Noteri (Liman Uğrağı Zaman Çizelgesi & Mühür)', legacyRouteOrTestId: '#/notary · primary-rail-notary', newLocation: 'Sefer › Deniz Noteri + Hızlı git (Ctrl+K)', maxClicks: 2, quickJumpAvailable: true },
  { id: 'k7-notary-verify', legacySurface: 'K7 Faz 6 › Hesapsız Mühür Doğrulama (Çevrimdışı Ed25519)', legacyRouteOrTestId: '#/notary/verify · primary-rail-notary_verify', newLocation: 'Şirket › Mühür Doğrulama + Hızlı git (Ctrl+K)', maxClicks: 2, quickJumpAvailable: true },
  { id: 'k7-wait-killer', legacySurface: 'K7 Faz 7 › Bekleme Katili (Demirde Bekleme & Hız Penceresi)', legacyRouteOrTestId: '#/wait-killer · primary-rail-wait_killer', newLocation: 'Sefer › Bekleme Katili + Hızlı git (Ctrl+K)', maxClicks: 2, quickJumpAvailable: true },
  { id: 'k7-negotiation-room', legacySurface: 'K7 Faz 9 › İki Taraf, Tek Oda (İkili Müzakere Odası)', legacyRouteOrTestId: '#/agencies?tab=negotiation · primary-rail-negotiation_room', newLocation: 'Sefer › İki Taraf, Tek Oda + Hızlı git (Ctrl+K)', maxClicks: 2, quickJumpAvailable: true },
];
