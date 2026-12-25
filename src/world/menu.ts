/**
 * The world screen's slim menu (tek dünya Phase 5.1): Filo, Sefer, Şirket. Every screen of the
 * app is listed under one of them, or is the Core. The route planner sits under Sefer.
 */
import type { MenuHeadingId, PrimaryDomainId } from '../domain/navigation/menuModel';

export const SCREEN_PATHS: Record<PrimaryDomainId, string> = {
  globe: '#/passage',
  fleet: '#/fleet',
  worldmonitor: '#/worldmonitor',
  ports_authorities: '#/agencies',
  manifests_commercial: '#/manifests',
  executive_finance: '#/executive',
  market_watch: '#/market',
  local_vault: '#/vault',
  assistant: '#/assistant',
};

export const WORLD_MENU: readonly { readonly id: MenuHeadingId; readonly domains: readonly PrimaryDomainId[] }[] = [
  { id: 'filo', domains: ['fleet', 'worldmonitor'] },
  { id: 'sefer', domains: ['globe', 'ports_authorities', 'manifests_commercial'] },
  { id: 'sirket', domains: ['executive_finance', 'market_watch', 'local_vault'] },
];

export interface WorldParityLink {
  readonly id: string;
  readonly path: string;
  readonly tr: string;
  readonly en: string;
  readonly el?: string;
  readonly fr?: string;
  readonly keywords: string;
}

/** Direct 2-click utility links nested inside the slim menu so Settings & Exports are never >2 clicks away. */
export const WORLD_UTILITY_LINKS: readonly WorldParityLink[] = [
  {
    id: 'exports',
    path: '#/work/exports',
    tr: 'Dışa aktar (PDF, Otorite, SBOM)',
    en: 'Export (PDF, Authority, SBOM)',
    el: 'Εξαγωγή (PDF, Αρχές, SBOM)',
    fr: 'Exporter (PDF, Autorité, SBOM)',
    keywords: 'exports pdf a4 authority 5-line sbom cyclonedx glb usdz',
  },
  {
    id: 'settings',
    path: '#/work/settings',
    tr: 'Ayarlar (Tema, Bölge, Tanılama)',
    en: 'Settings (Theme, Region, Diagnostics)',
    el: 'Ρυθμίσεις (Θέμα, Περιοχή, Διαγνωστικά)',
    fr: 'Paramètres (Thème, Région, Diagnostic)',
    keywords: 'settings ayarlar theme tema light isik bridge night region units currency timezone diagnostics z3',
  },
];

/**
 * Additional promoted Horizon work screens & quick routes reachable via Ctrl+K from the world screen
 * for 100% parity with `docs/roadmap/world-function-inventory.md`.
 */
export const WORLD_PARITY_SCREENS: readonly WorldParityLink[] = [
  ...WORLD_UTILITY_LINKS,
  {
    id: 'home',
    path: '#/home',
    tr: 'Ana ekran (Bugün)',
    en: 'Home (Today)',
    el: 'Αρχική (Σήμερα)',
    fr: 'Accueil (Aujourd’hui)',
    keywords: 'home bugun today ana ekran dashboard app',
  },
  {
    id: 'voyage_start',
    path: '#/work/voyage_start',
    tr: 'Sefer başlat',
    en: 'Start a voyage',
    keywords: 'voyage start sefer baslat',
  },
  {
    id: 'port_agents',
    path: '#/work/port_agents',
    tr: 'Acenteler, karne ve SOF (M31–M40)',
    en: 'Agencies, scorecard & SOF (M31–M40)',
    keywords: 'port_agents acente sof scorecard m31 m32 m33 m34 m35 m36 m37 m38 m39 m40 auth',
  },
  {
    id: 'marketplace',
    path: '#/work/marketplace',
    tr: 'Liman uğrağı pazarı (RFQ)',
    en: 'Port call marketplace (RFQ)',
    keywords: 'marketplace pazar rfq agency request',
  },
  {
    id: 'route_alternatives',
    path: '#/work/route_alternatives',
    tr: 'Rota seçenekleri ve kapanan geçit',
    en: 'Route options & closure scenario',
    keywords: 'route_alternatives rota secenekleri closure scenario',
  },
  {
    id: 'fuel_emissions',
    path: '#/work/fuel_emissions',
    tr: 'Yakıt ve emisyon (CII / CO2)',
    en: 'Fuel and emissions (CII / CO2)',
    keywords: 'fuel_emissions yakit emisyon cii co2 bunker',
  },
  {
    id: 'compare',
    path: '#/work/compare',
    tr: 'Karşılaştır (iki gemi veya iki liman)',
    en: 'Compare (two ships or two ports)',
    keywords: 'compare karsilastir side by side',
  },
  {
    id: 'company_team',
    path: '#/work/company_team',
    tr: 'Şirket, ekip ve kamu vitrini',
    en: 'Company, team & public showcase',
    keywords: 'company_team sirket ekip vitrin showcase roles',
  },
  {
    id: 'gauges',
    path: '#/work/gauges',
    tr: 'Göstergeler (M01–M50 vizyon modülleri)',
    en: 'Gauges (M01–M50 vision modules)',
    keywords: 'gauges gostergeler vision modules m11 m12 m13 m14 m15 m16 m17 m18 m19 m20 m21 m25 m30 m41 m45 m50 brg pax exec wrk',
  },
  {
    id: 'data_status',
    path: '#/work/data_status',
    tr: 'Veri durumu ve kaynaklar',
    en: 'Data status & sources',
    keywords: 'data_status veri durumu freshness airgap offline',
  },
  {
    id: 'verification',
    path: '#/work/verification',
    tr: 'Doğrulama, SPARK/Lean4 ve imzalı SBOM',
    en: 'Verification, SPARK/Lean4 & signed SBOM',
    keywords: 'verification dogrulama sbom z3 spark lean4 ed25519 ml-kem',
  },
  {
    id: 'field_mode',
    path: '#/work/field_mode',
    tr: 'Saha modu (eldiven uyumlu)',
    en: 'Field mode (gloved hands)',
    keywords: 'field_mode saha modu',
  },
  {
    id: 'guided_demo',
    path: '#/work/guided_demo',
    tr: 'Üç dakikalık sunum',
    en: 'Three-minute tour',
    keywords: 'guided_demo demo sunum',
  },
  {
    id: 'how_it_works',
    path: '#/work/how_it_works',
    tr: 'Nasıl çalışır',
    en: 'How it works',
    keywords: 'how_it_works nasil calisir',
  },
  {
    id: 'design_system',
    path: '#/work/design_system',
    tr: 'Tasarım sistemi',
    en: 'Design system',
    keywords: 'design_system tasarim sistemi',
  },
  {
    id: 'open_trsef_grsmi',
    path: '#/passage?origin=TRSEF&dest=GRSMI',
    tr: 'Seferihisar → Samos koridoru (TRSEF–GRSMI)',
    en: 'Seferihisar → Samos corridor (TRSEF–GRSMI)',
    keywords: 'open_trsef_grsmi trsef grsmi seferihisar samos',
  },
];
