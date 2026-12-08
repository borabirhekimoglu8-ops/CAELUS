/**
 * CAELUS OS — Single-Source `Cmd+K` Command & Shortcut Registry
 *
 * Collects all operations, safety, Wave 2 autonomous intelligence, personalization,
 * marketing, Zen Mode (`Space`), ECDIS night palette, and Airplane Mode shortcuts.
 */

import { pickLocaleText } from '../i18n/activeLocale';

export type CommandRegistryGroup =
  | 'navigation'
  | 'operations'
  | 'wave2_ai'
  | 'personalization'
  | 'marketing'
  | 'display_system';

export interface RegisteredShortcutCommand {
  id: string;
  group: CommandRegistryGroup;
  groupLabelTr: string;
  titleTr: string;
  descriptionTr: string;
  shortcut: string;
  keyCombo: {
    key: string;
    ctrlOrMeta?: boolean;
    alt?: boolean;
    shift?: boolean;
  };
  keywords: string[];
  offlineSafe: true;
}

interface LocalizedCommandSeed {
  id: string;
  group: CommandRegistryGroup;
  groupLabel: { tr: string; en: string };
  title: { tr: string; en: string };
  description: { tr: string; en: string };
  shortcut: string;
  keyCombo: RegisteredShortcutCommand['keyCombo'];
  keywords: string[];
  offlineSafe: true;
}

const COMMAND_SEEDS: readonly LocalizedCommandSeed[] = [
  {
    id: 'sys-cmd-palette',
    group: 'display_system',
    groupLabel: { tr: 'Sistem ve Görünüm', en: 'System & Display' },
    title: { tr: 'Tek Komut Paletini Aç / Kapat', en: 'Toggle Command Palette' },
    description: {
      tr: 'Liman, IMO gemisi, mevzuat, acente, rapor ve modüllere anında ulaşın',
      en: 'Jump immediately to ports, IMO vessels, regulations, agents, reports, and modules',
    },
    shortcut: 'Ctrl+K / Cmd+K',
    keyCombo: { key: 'k', ctrlOrMeta: true },
    keywords: ['command', 'search', 'palette', 'port', 'imo', 'komut', 'arama', 'cmd+k', 'ctrl+k', 'liman'],
    offlineSafe: true,
  },
  {
    id: 'sys-zen-mode',
    group: 'display_system',
    groupLabel: { tr: 'Sistem ve Görünüm', en: 'System & Display' },
    title: { tr: 'Zen Modu — %100 Açık 3B Harita Sahnesi', en: 'Zen Mode — 100% Open 3D Map Stage' },
    description: {
      tr: 'Sol çubuğu, çekmeceleri ve üst kontrolleri gizleyerek tam sahneye odaklanır',
      en: 'Hides sidebars, drawers, and top controls to focus on the full maritime stage',
    },
    shortcut: 'Space',
    keyCombo: { key: ' ' },
    keywords: ['zen', 'fullscreen', 'space', 'map', 'tam ekran', 'bosluk', 'harita'],
    offlineSafe: true,
  },
  {
    id: 'sys-ecdis-night',
    group: 'display_system',
    groupLabel: { tr: 'Sistem ve Görünüm', en: 'System & Display' },
    title: {
      tr: 'Köprüüstü Aydınlatma Paletini Değiştir (Gündüz / Alacakaranlık / Gece)',
      en: 'Cycle Bridge Lighting Palette (Day / Dusk / Night)',
    },
    description: {
      tr: 'ECDIS Kırmızı-Amber gece görüşü, alacakaranlık ve gündüz paletleri arasında geçer',
      en: 'Switches between ECDIS red-amber night vision, dusk, and daylight palettes',
    },
    shortcut: 'Alt+L',
    keyCombo: { key: 'l', alt: true },
    keywords: ['ecdis', 'night', 'palette', 'lighting', 'bridge', 'red', 'gece', 'palet', 'aydinlatma', 'kopruustu', 'kirmizi'],
    offlineSafe: true,
  },
  {
    id: 'sys-airplane-mode',
    group: 'display_system',
    groupLabel: { tr: 'Sistem ve Görünüm', en: 'System & Display' },
    title: { tr: 'Çevrimdışı / Uçak Modu Canlı Test Anahtarı', en: 'Offline / Airplane Mode Live Toggle' },
    description: {
      tr: 'Tüm harici ağ çağrılarını keserek %100 cihaz içi çalışmayı doğrular',
      en: 'Cuts all external network calls to verify 100% on-device operation',
    },
    shortcut: 'Alt+O',
    keyCombo: { key: 'o', alt: true },
    keywords: ['offline', 'airplane', 'airgap', 'ucak', 'cevrimdisi'],
    offlineSafe: true,
  },
  {
    id: 'sys-language-cycle',
    group: 'display_system',
    groupLabel: { tr: 'Sistem ve Görünüm', en: 'System & Display' },
    title: { tr: '4 Dil Geçişi (EN / TR / EL / FR)', en: 'Cycle 4 Languages (EN / TR / EL / FR)' },
    description: {
      tr: 'Tüm arayüz, CAELUS Çekirdek ve rapor dilini tek tıkla çevirir',
      en: 'Switches the full interface, CAELUS Core, and report language in one click',
    },
    shortcut: 'Alt+G',
    keyCombo: { key: 'g', alt: true },
    keywords: ['language', 'locale', 'dil', 'tr', 'en', 'el', 'fr'],
    offlineSafe: true,
  },
  {
    id: 'nav-open-route-safety',
    group: 'operations',
    groupLabel: { tr: 'Seyir ve Emniyet', en: 'Navigation & Safety' },
    title: { tr: 'Rota Emniyeti ve Hız Optimizasyonu', en: 'Route Safety & Speed Optimization' },
    description: {
      tr: 'UKC, çökme, SOLAS emniyet kuralları ve yakıt-hız optimumu',
      en: 'Under-keel clearance, squat, SOLAS safety checks, and fuel-speed optimum',
    },
    shortcut: 'Alt+1',
    keyCombo: { key: '1', alt: true },
    keywords: ['route', 'safety', 'ukc', 'speed', 'solas', 'rota', 'emniyet', 'hiz'],
    offlineSafe: true,
  },
  {
    id: 'nav-deck-logbook',
    group: 'operations',
    groupLabel: { tr: 'Seyir ve Emniyet', en: 'Navigation & Safety' },
    title: { tr: 'Çevrimdışı Sesli Seyir & Olay Defteri (Ed25519)', en: 'Offline Voice Deck & Event Logbook (Ed25519)' },
    description: {
      tr: 'Koordinat, hava ve Ed25519 kriptografik imzalı resmi seyir defteri',
      en: 'Official bridge logbook with coordinates, weather, and Ed25519 cryptographic signatures',
    },
    shortcut: 'Alt+2',
    keyCombo: { key: '2', alt: true },
    keywords: ['deck', 'logbook', 'ed25519', 'mooring', 'signature', 'seyir', 'defter', 'palamar', 'imza'],
    offlineSafe: true,
  },
  {
    id: 'nav-correspondence',
    group: 'operations',
    groupLabel: { tr: 'Seyir ve Emniyet', en: 'Navigation & Safety' },
    title: { tr: 'Çok Dilli Yazışma Çevirmeni & Şablon Kasası', en: 'Multilingual Correspondence Translator & Template Vault' },
    description: {
      tr: 'EN/EL/FR e-posta triyajı ve 4 dilde resmi liman/acente/AB 1177 mektupları',
      en: 'EN/EL/FR email triage and official port, agency, and EU 1177 letters in 4 languages',
    },
    shortcut: 'Alt+3',
    keyCombo: { key: '3', alt: true },
    keywords: ['correspondence', 'letter', 'translate', 'eu 1177', 'agent', 'yazisma', 'mektup', 'ceviri', 'ab 1177', 'acente'],
    offlineSafe: true,
  },
  {
    id: 'nav-executive-report',
    group: 'operations',
    groupLabel: { tr: 'Seyir ve Emniyet', en: 'Navigation & Safety' },
    title: { tr: 'Yönetici Nihai Fizibilite Raporu (4 KPI & PDF/HTML)', en: 'Executive Feasibility Report (4 KPIs & PDF/HTML)' },
    description: {
      tr: 'FAVÖK, başabaş doluluk, 5 yıllık NBD ve klas bütçesi raporu',
      en: 'EBITDA, breakeven load factor, 5-year NPV, and class maintenance budget report',
    },
    shortcut: 'Alt+4',
    keyCombo: { key: '4', alt: true },
    keywords: ['report', 'feasibility', 'kpi', 'pdf', 'html', 'ebitda', 'rapor', 'fizibilite', 'favok'],
    offlineSafe: true,
  },
  {
    id: 'w2-red-team',
    group: 'wave2_ai',
    groupLabel: { tr: 'Otonom Zekâ (Dalga 2)', en: 'Autonomous Intelligence (Wave 2)' },
    title: { tr: 'Kırmızı Takım — En Sert 5 Karşı-Argüman', en: 'Red Team — Top 5 Hardest Counter-Arguments' },
    description: {
      tr: 'Monte Carlo kuyruk riski, bileşik kriz şoku ve fiyat savaşı stres analizi',
      en: 'Monte Carlo tail risk, compound crisis shock, and price-war stress analysis',
    },
    shortcut: 'Alt+R',
    keyCombo: { key: 'r', alt: true },
    keywords: ['red team', 'stress', 'monte carlo', 'shock', 'kirmizi takim', 'stres', 'sok'],
    offlineSafe: true,
  },
  {
    id: 'w2-whitespace',
    group: 'wave2_ai',
    groupLabel: { tr: 'Otonom Zekâ (Dalga 2)', en: 'Autonomous Intelligence (Wave 2)' },
    title: { tr: 'Küresel Boş Hat Keşifçisi', en: 'Global White-Space Corridor Finder' },
    description: {
      tr: 'Düşük rekabetli ve yüksek kârlı yeni deniz koridorlarını haritada keşfeder',
      en: 'Discovers underserved, high-yield maritime corridors directly on the map',
    },
    shortcut: 'Alt+W',
    keyCombo: { key: 'w', alt: true },
    keywords: ['white space', 'new route', 'corridor', 'bos hat', 'yeni rota', 'koridor'],
    offlineSafe: true,
  },
  {
    id: 'w2-eod-variance',
    group: 'wave2_ai',
    groupLabel: { tr: 'Otonom Zekâ (Dalga 2)', en: 'Autonomous Intelligence (Wave 2)' },
    title: { tr: '60 Sn Gün Sonu Kapanış & Sapma Brifingi', en: '60-Sec End-of-Day Closing & Variance Briefing' },
    description: {
      tr: 'En büyük 3 parasal sapma nedeni ve yarın için tek somut aksiyon',
      en: 'Top 3 financial variance drivers and one concrete priority action for tomorrow',
    },
    shortcut: 'Alt+E',
    keyCombo: { key: 'e', alt: true },
    keywords: ['end of day', 'variance', 'briefing', '60s', 'gun sonu', 'sapma', 'brifing', '60 sn'],
    offlineSafe: true,
  },
  {
    id: 'w2-guided-demo',
    group: 'wave2_ai',
    groupLabel: { tr: 'Otonom Zekâ (Dalga 2)', en: 'Autonomous Intelligence (Wave 2)' },
    title: { tr: '3-Dk Sinematik Jüri Sunum Modu (NATO DIANA / Lloyd’s)', en: '3-Min Guided Jury Presentation Mode (NATO DIANA / Lloyd’s)' },
    description: {
      tr: 'Otomatik kamera, çekmece, Uçak Modu ve 360° Gemi geçişli canlı sunum',
      en: 'Automated camera, drawer, Airplane Mode, and 360° Ship Studio presentation flow',
    },
    shortcut: 'Alt+D',
    keyCombo: { key: 'd', alt: true },
    keywords: ['demo', 'jury', 'nato', 'diana', 'lloyds', 'juri'],
    offlineSafe: true,
  },
  {
    id: 'pers-my-desk',
    group: 'personalization',
    groupLabel: { tr: 'Kişiselleştirme', en: 'Personalization' },
    title: { tr: 'Benim Masam — Kişisel Çalışma Alanı Ön Ayarları', en: 'My Desk — Personal Workspace Presets' },
    description: {
      tr: 'Favori limanlar, gemiler, para birimi, varsayılan rol ve 4 KPI seçimi',
      en: 'Favorite ports, vessels, currency, default role, and 4-KPI selection',
    },
    shortcut: 'Alt+M',
    keyCombo: { key: 'm', alt: true },
    keywords: ['my desk', 'favorites', 'kpi', 'currency', 'preset', 'benim masam', 'favori', 'para birimi'],
    offlineSafe: true,
  },
  {
    id: 'pers-brand-theme',
    group: 'personalization',
    groupLabel: { tr: 'Kişiselleştirme', en: 'Personalization' },
    title: { tr: 'Kurumsal Tema & White-Label Markalama (AAA >= 7:1)', en: 'Corporate Theme & White-Label Branding (AAA >= 7:1)' },
    description: {
      tr: 'Şirket renkleri ve logosuyla sunum/rapor temalarını tek tıkla değiştirir',
      en: 'Applies company colors and logo across presentation and report themes in one click',
    },
    shortcut: 'Alt+T',
    keyCombo: { key: 't', alt: true },
    keywords: ['theme', 'white label', 'brand', 'logo', 'contrast', 'tema', 'marka', 'kontrast'],
    offlineSafe: true,
  },
  {
    id: 'pers-decision-accuracy',
    group: 'personalization',
    groupLabel: { tr: 'Kişiselleştirme', en: 'Personalization' },
    title: { tr: 'Kişisel Karar Hafızası & Tahmin Karnesi', en: 'Personal Decision Memory & Forecast Accuracy Card' },
    description: {
      tr: 'Önceki karar tahminlerini gerçekleşen sonuçlarla kıyaslar ve sapmayı ölçer',
      en: 'Compares prior decision forecasts against actual outcomes and measures variance',
    },
    shortcut: 'Alt+A',
    keyCombo: { key: 'a', alt: true },
    keywords: ['decision', 'accuracy', 'forecast', 'variance', 'karar', 'karne', 'isabet', 'sapma', 'tahmin'],
    offlineSafe: true,
  },
  {
    id: 'mkt-campaign-poster',
    group: 'marketing',
    groupLabel: { tr: 'Ticari ve Pazarlama', en: 'Commercial & Marketing' },
    title: { tr: 'Kampanya & Sefer Afişi Üreticisi (A4 / WhatsApp / LinkedIn)', en: 'Campaign & Sailing Poster Generator (A4 / WhatsApp / LinkedIn)' },
    description: {
      tr: 'Gerçek saat, fiyat ve gemiyle gişe posteri ve acente tarife kartı üretir',
      en: 'Generates box-office posters and agency tariff cards from real schedules, fares, and vessels',
    },
    shortcut: 'Alt+P',
    keyCombo: { key: 'p', alt: true },
    keywords: ['poster', 'campaign', 'whatsapp', 'linkedin', 'tariff', 'afis', 'kampanya', 'tarife'],
    offlineSafe: true,
  },
  {
    id: 'mkt-b2b-proposal',
    group: 'marketing',
    groupLabel: { tr: 'Ticari ve Pazarlama', en: 'Commercial & Marketing' },
    title: { tr: 'B2B Acente & Kurumsal Teklif Kiti (30 Sn)', en: 'B2B Agency & Corporate Proposal Kit (30s)' },
    description: {
      tr: 'Kontenjan, komisyon ve sezonluk teklif PDF’i + hazır e-posta/WhatsApp metni',
      en: 'Allotment, commission, and seasonal proposal PDF plus ready email/WhatsApp copy',
    },
    shortcut: 'Alt+B',
    keyCombo: { key: 'b', alt: true },
    keywords: ['b2b', 'proposal', 'agency', 'allotment', 'commission', 'teklif', 'acente', 'kontenjan', 'komisyon'],
    offlineSafe: true,
  },
  {
    id: 'mkt-flash-yield',
    group: 'marketing',
    groupLabel: { tr: 'Ticari ve Pazarlama', en: 'Commercial & Marketing' },
    title: { tr: 'Otomatik Boş Koltuk Kurtarma (6–24 Saat)', en: 'Automated Empty-Seat Recovery (6–24 Hours)' },
    description: {
      tr: 'Taban marj kilidini bozmadan son dakika B2B/VIP kontenjan teklifi oluşturur',
      en: 'Builds last-minute B2B/VIP allotment offers without breaching the floor margin lock',
    },
    shortcut: 'Alt+F',
    keyCombo: { key: 'f', alt: true },
    keywords: ['empty seat', 'recovery', 'flash', 'last minute', 'margin', 'bos koltuk', 'kurtarma', 'son dakika', 'marj'],
    offlineSafe: true,
  },
  {
    id: 'mkt-executive-storyboard',
    group: 'marketing',
    groupLabel: { tr: 'Ticari ve Pazarlama', en: 'Commercial & Marketing' },
    title: { tr: '5 Kartlık Yönetici Hikâye Oynatıcısı', en: '5-Card Executive Storyboard Player' },
    description: {
      tr: 'Durum → Rakip Hamlesi → Gizli Risk → Fırsat → Tek Karar akışı',
      en: 'Situation → Competitor Move → Hidden Risk → Opportunity → Single Decision flow',
    },
    shortcut: 'Alt+S',
    keyCombo: { key: 's', alt: true },
    keywords: ['story', 'storyboard', 'presentation', 'board', 'decision', 'hikaye', 'sunum', 'kurul', 'karar'],
    offlineSafe: true,
  },
  {
    id: 'mkt-retention-radar',
    group: 'marketing',
    groupLabel: { tr: 'Ticari ve Pazarlama', en: 'Commercial & Marketing' },
    title: { tr: 'Acente & Yolcu Kaçağı (Churn) Radarı', en: 'Agency & Passenger Churn Radar' },
    description: {
      tr: 'Son 30 günde rakibe kayan acenteler, hassas saatler ve kayıp segmentler',
      en: 'Agencies shifting to competitors over the last 30 days, sensitive departures, and lost segments',
    },
    shortcut: 'Alt+C',
    keyCombo: { key: 'c', alt: true },
    keywords: ['churn', 'radar', 'agency', 'retention', 'kacak', 'acente', 'kayip'],
    offlineSafe: true,
  },
];

export const CAELUS_COMMAND_REGISTRY: readonly RegisteredShortcutCommand[] = COMMAND_SEEDS.map(
  (seed) => ({
    id: seed.id,
    group: seed.group,
    get groupLabelTr(): string {
      return pickLocaleText(seed.groupLabel);
    },
    get titleTr(): string {
      return pickLocaleText(seed.title);
    },
    get descriptionTr(): string {
      return pickLocaleText(seed.description);
    },
    shortcut: seed.shortcut,
    keyCombo: seed.keyCombo,
    keywords: seed.keywords,
    offlineSafe: seed.offlineSafe,
  })
);

export function searchRegisteredCommands(query: string): RegisteredShortcutCommand[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...CAELUS_COMMAND_REGISTRY];
  return CAELUS_COMMAND_REGISTRY.filter(
    (cmd) =>
      cmd.titleTr.toLowerCase().includes(q) ||
      cmd.descriptionTr.toLowerCase().includes(q) ||
      cmd.shortcut.toLowerCase().includes(q) ||
      cmd.keywords.some((k) => k.toLowerCase().includes(q))
  );
}

export function getCommandById(id: string): RegisteredShortcutCommand | undefined {
  return CAELUS_COMMAND_REGISTRY.find((c) => c.id === id);
}
