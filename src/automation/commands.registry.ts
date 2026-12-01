/**
 * CAELUS OS — Tek Merkezli `Cmd+K` Komut & Kısayol Kayıt Defteri
 *
 * Tüm operasyon, emniyet, Dalga 2 otonom zekâ, kişiselleştirme, pazarlama,
 * Zen Modu (`Space`), ECDIS gece paleti ve Uçak Modu kısayollarını tek kaynakta toplar.
 */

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

export const CAELUS_COMMAND_REGISTRY: readonly RegisteredShortcutCommand[] = [
  {
    id: 'sys-cmd-palette',
    group: 'display_system',
    groupLabelTr: 'Sistem ve Görünüm',
    titleTr: 'Tek Komut Paletini Aç / Kapat',
    descriptionTr: 'Liman, IMO gemisi, mevzuat, acente, rapor ve modüllere anında ulaşın',
    shortcut: 'Ctrl+K / Cmd+K',
    keyCombo: { key: 'k', ctrlOrMeta: true },
    keywords: ['komut', 'arama', 'cmd+k', 'ctrl+k', 'liman', 'imo'],
    offlineSafe: true,
  },
  {
    id: 'sys-zen-mode',
    group: 'display_system',
    groupLabelTr: 'Sistem ve Görünüm',
    titleTr: 'Zen Modu — %100 Açık 3B Harita Sahnesi',
    descriptionTr: 'Sol çubuğu, çekmeceleri ve üst kontrolleri gizleyerek tam sahneye odaklanır',
    shortcut: 'Space',
    keyCombo: { key: ' ' },
    keywords: ['zen', 'tam ekran', 'space', 'bosluk', 'harita'],
    offlineSafe: true,
  },
  {
    id: 'sys-ecdis-night',
    group: 'display_system',
    groupLabelTr: 'Sistem ve Görünüm',
    titleTr: 'Köprüüstü Aydınlatma Paletini Değiştir (Gündüz / Alacakaranlık / Gece)',
    descriptionTr: 'ECDIS Kırmızı-Amber gece görüşü, alacakaranlık ve gündüz paletleri arasında geçer',
    shortcut: 'Alt+L',
    keyCombo: { key: 'l', alt: true },
    keywords: ['ecdis', 'gece', 'palet', 'aydinlatma', 'kopruustu', 'kirmizi'],
    offlineSafe: true,
  },
  {
    id: 'sys-airplane-mode',
    group: 'display_system',
    groupLabelTr: 'Sistem ve Görünüm',
    titleTr: 'Çevrimdışı / Uçak Modu Canlı Test Anahtarı',
    descriptionTr: 'Tüm harici ağ çağrılarını keserek %100 cihaz içi çalışmayı doğrular',
    shortcut: 'Alt+O',
    keyCombo: { key: 'o', alt: true },
    keywords: ['ucak', 'cevrimdisi', 'offline', 'airplane'],
    offlineSafe: true,
  },
  {
    id: 'sys-language-cycle',
    group: 'display_system',
    groupLabelTr: 'Sistem ve Görünüm',
    titleTr: '4 Dil Geçişi (TR / EN / EL / FR)',
    descriptionTr: 'Tüm arayüz, sesli asistan ve rapor dilini tek tıkla çevirir',
    shortcut: 'Alt+G',
    keyCombo: { key: 'g', alt: true },
    keywords: ['dil', 'language', 'tr', 'en', 'el', 'fr'],
    offlineSafe: true,
  },
  {
    id: 'nav-open-route-safety',
    group: 'operations',
    groupLabelTr: 'Seyir ve Emniyet',
    titleTr: 'Rota Emniyeti ve Hız Optimizasyonu',
    descriptionTr: 'UKC, çökme, SOLAS emniyet kuralları ve yakıt-hız optimumu',
    shortcut: 'Alt+1',
    keyCombo: { key: '1', alt: true },
    keywords: ['rota', 'emniyet', 'ukc', 'hiz', 'solas'],
    offlineSafe: true,
  },
  {
    id: 'nav-deck-logbook',
    group: 'operations',
    groupLabelTr: 'Seyir ve Emniyet',
    titleTr: 'Çevrimdışı Sesli Seyir & Olay Defteri (Ed25519)',
    descriptionTr: 'Koordinat, hava ve Ed25519 kriptografik imzalı resmi seyir defteri',
    shortcut: 'Alt+2',
    keyCombo: { key: '2', alt: true },
    keywords: ['seyir', 'defter', 'ed25519', 'palamar', 'imza'],
    offlineSafe: true,
  },
  {
    id: 'nav-correspondence',
    group: 'operations',
    groupLabelTr: 'Seyir ve Emniyet',
    titleTr: 'Çok Dilli Yazışma Çevirmeni & Şablon Kasası',
    descriptionTr: 'EN/EL/FR e-posta triyajı ve 4 dilde resmi liman/acente/AB 1177 mektupları',
    shortcut: 'Alt+3',
    keyCombo: { key: '3', alt: true },
    keywords: ['yazisma', 'mektup', 'ceviri', 'ab 1177', 'acente'],
    offlineSafe: true,
  },
  {
    id: 'nav-executive-report',
    group: 'operations',
    groupLabelTr: 'Seyir ve Emniyet',
    titleTr: 'Yönetici Nihai Fizibilite Raporu (4 KPI & PDF/HTML)',
    descriptionTr: 'FAVÖK, başabaş doluluk, 5 yıllık NBD ve klas bütçesi raporu',
    shortcut: 'Alt+4',
    keyCombo: { key: '4', alt: true },
    keywords: ['rapor', 'fizibilite', 'kpi', 'pdf', 'html', 'favok'],
    offlineSafe: true,
  },
  {
    id: 'w2-red-team',
    group: 'wave2_ai',
    groupLabelTr: 'Otonom Zekâ (Dalga 2)',
    titleTr: 'Kırmızı Takım — En Sert 5 Karşı-Argüman',
    descriptionTr: 'Monte Carlo kuyruk riski, bileşik kriz şoku ve fiyat savaşı stres analizi',
    shortcut: 'Alt+R',
    keyCombo: { key: 'r', alt: true },
    keywords: ['kirmizi takim', 'red team', 'stres', 'monte carlo', 'sok'],
    offlineSafe: true,
  },
  {
    id: 'w2-whitespace',
    group: 'wave2_ai',
    groupLabelTr: 'Otonom Zekâ (Dalga 2)',
    titleTr: 'Küresel Boş Hat Keşifçisi',
    descriptionTr: 'Düşük rekabetli ve yüksek kârlı yeni deniz koridorlarını haritada keşfeder',
    shortcut: 'Alt+W',
    keyCombo: { key: 'w', alt: true },
    keywords: ['bos hat', 'white space', 'yeni rota', 'koridor'],
    offlineSafe: true,
  },
  {
    id: 'w2-eod-variance',
    group: 'wave2_ai',
    groupLabelTr: 'Otonom Zekâ (Dalga 2)',
    titleTr: '60 Sn Gün Sonu Kapanış & Sapma Brifingi',
    descriptionTr: 'En büyük 3 parasal sapma nedeni ve yarın için tek somut aksiyon',
    shortcut: 'Alt+E',
    keyCombo: { key: 'e', alt: true },
    keywords: ['gun sonu', 'sapma', 'brifing', '60 sn'],
    offlineSafe: true,
  },
  {
    id: 'w2-guided-demo',
    group: 'wave2_ai',
    groupLabelTr: 'Otonom Zekâ (Dalga 2)',
    titleTr: '3-Dk Sinematik Jüri Sunum Modu (NATO DIANA / Lloyd’s)',
    descriptionTr: 'Otomatik kamera, çekmece, Uçak Modu ve 360° Gemi geçişli canlı sunum',
    shortcut: 'Alt+D',
    keyCombo: { key: 'd', alt: true },
    keywords: ['demo', 'juri', 'nato', 'diana', 'lloyds'],
    offlineSafe: true,
  },
  {
    id: 'pers-my-desk',
    group: 'personalization',
    groupLabelTr: 'Kişiselleştirme',
    titleTr: 'Benim Masam — Kişisel Çalışma Alanı Ön Ayarları',
    descriptionTr: 'Favori limanlar, gemiler, para birimi, varsayılan rol ve 4 KPI seçimi',
    shortcut: 'Alt+M',
    keyCombo: { key: 'm', alt: true },
    keywords: ['benim masam', 'favori', 'kpi', 'para birimi', 'preset'],
    offlineSafe: true,
  },
  {
    id: 'pers-brand-theme',
    group: 'personalization',
    groupLabelTr: 'Kişiselleştirme',
    titleTr: 'Kurumsal Tema & White-Label Markalama (AAA >= 7:1)',
    descriptionTr: 'Şirket renkleri ve logosuyla sunum/rapor temalarını tek tıkla değiştirir',
    shortcut: 'Alt+T',
    keyCombo: { key: 't', alt: true },
    keywords: ['tema', 'white label', 'marka', 'logo', 'kontrast'],
    offlineSafe: true,
  },
  {
    id: 'pers-decision-accuracy',
    group: 'personalization',
    groupLabelTr: 'Kişiselleştirme',
    titleTr: 'Kişisel Karar Hafızası & Tahmin Karnesi',
    descriptionTr: 'Önceki karar tahminlerini gerçekleşen sonuçlarla kıyaslar ve sapmayı ölçer',
    shortcut: 'Alt+A',
    keyCombo: { key: 'a', alt: true },
    keywords: ['karar', 'karne', 'isabet', 'sapma', 'tahmin'],
    offlineSafe: true,
  },
  {
    id: 'mkt-campaign-poster',
    group: 'marketing',
    groupLabelTr: 'Ticari ve Pazarlama',
    titleTr: 'Kampanya & Sefer Afişi Üreticisi (A4 / WhatsApp / LinkedIn)',
    descriptionTr: 'Gerçek saat, fiyat ve gemiyle gişe posteri ve acente tarife kartı üretir',
    shortcut: 'Alt+P',
    keyCombo: { key: 'p', alt: true },
    keywords: ['afis', 'poster', 'kampanya', 'whatsapp', 'linkedin', 'tarife'],
    offlineSafe: true,
  },
  {
    id: 'mkt-b2b-proposal',
    group: 'marketing',
    groupLabelTr: 'Ticari ve Pazarlama',
    titleTr: 'B2B Acente & Kurumsal Teklif Kiti (30 Sn)',
    descriptionTr: 'Kontenjan, komisyon ve sezonluk teklif PDF’i + hazır e-posta/WhatsApp metni',
    shortcut: 'Alt+B',
    keyCombo: { key: 'b', alt: true },
    keywords: ['b2b', 'teklif', 'acente', 'kontenjan', 'komisyon'],
    offlineSafe: true,
  },
  {
    id: 'mkt-flash-yield',
    group: 'marketing',
    groupLabelTr: 'Ticari ve Pazarlama',
    titleTr: 'Otomatik Boş Koltuk Kurtarma (6–24 Saat)',
    descriptionTr: 'Taban marj kilidini bozmadan son dakika B2B/VIP kontenjan teklifi oluşturur',
    shortcut: 'Alt+F',
    keyCombo: { key: 'f', alt: true },
    keywords: ['bos koltuk', 'kurtarma', 'flash', 'son dakika', 'marj'],
    offlineSafe: true,
  },
  {
    id: 'mkt-executive-storyboard',
    group: 'marketing',
    groupLabelTr: 'Ticari ve Pazarlama',
    titleTr: '5 Kartlık Yönetici Hikâye Oynatıcısı',
    descriptionTr: 'Durum → Rakip Hamlesi → Gizli Risk → Fırsat → Tek Karar akışı',
    shortcut: 'Alt+S',
    keyCombo: { key: 's', alt: true },
    keywords: ['hikaye', 'storyboard', 'sunum', 'kurul', 'karar'],
    offlineSafe: true,
  },
  {
    id: 'mkt-retention-radar',
    group: 'marketing',
    groupLabelTr: 'Ticari ve Pazarlama',
    titleTr: 'Acente & Yolcu Kaçağı (Churn) Radarı',
    descriptionTr: 'Son 30 günde rakibe kayan acenteler, hassas saatler ve kayıp segmentler',
    shortcut: 'Alt+C',
    keyCombo: { key: 'c', alt: true },
    keywords: ['kacak', 'churn', 'radar', 'acente', 'kayip'],
    offlineSafe: true,
  },
];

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
