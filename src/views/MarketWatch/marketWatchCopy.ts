import type { GazetteSection } from '../../services/marketIntel';

export interface MarketWatchCopy {
  brand: string;
  stageName: string;
  editionLabel: string;
  issueLabel: string;
  live: string;
  cachedLive: string;
  loading: string;
  loadFailed: string;
  retry: string;
  refresh: string;
  fxHeading: string;
  fxNote: string;
  straitsHeading: string;
  straitsQueue: string;
  straitsTransit: string;
  straitsNoCoverage: string;
  openStraits: string;
  leadLabel: string;
  alsoIn: string;
  flashHeading: string;
  flashAlert: string;
  bulletinHeading: string;
  bulletinSub: string;
  bulletinPlay: string;
  bulletinPause: string;
  bulletinResume: string;
  bulletinPrev: string;
  bulletinNext: string;
  bulletinStop: string;
  bulletinRate: string;
  bulletinNow: string;
  bulletinIdle: string;
  bulletinUnsupported: string;
  bulletinIntro: string;
  bulletinSourcePrefix: string;
  bulletinOutro: string;
  bulletinVoice: string;
  searchPlaceholder: string;
  filterAll: string;
  sections: Record<GazetteSection, string>;
  sectionBlurbs: Record<GazetteSection, string>;
  archivePhoto: string;
  openSource: string;
  official: string;
  empty: string;
  emptyHint: string;
  sourcesHeading: string;
  sourceOk: string;
  sourceFail: string;
  rightsNote: string;
  age: { min: string; hour: string; day: string; now: string };
  socialHeading: string;
  regulationHeading: string;
}

const tr: MarketWatchCopy = {
  brand: 'CAELUS GAZETE',
  stageName: 'Piyasa Takibi',
  editionLabel: 'Canlı baskı',
  issueLabel: 'Sayı',
  live: 'CANLI',
  cachedLive: 'SON CANLI KAYIT',
  loading: 'Kaynaklar taranıyor',
  loadFailed: 'Gazete kaynaklarına ulaşılamadı',
  retry: 'Yeniden dene',
  refresh: 'Yenile',
  fxHeading: 'Kurlar',
  fxNote: 'Avrupa Merkez Bankası referans kurları',
  straitsHeading: 'Boğazlar',
  straitsQueue: 'demirde',
  straitsTransit: 'geçişte',
  straitsNoCoverage: 'AIS kapsamı yok',
  openStraits: 'Boğaz sayfasını aç',
  leadLabel: 'Günün haberi',
  alsoIn: 'Ayrıca',
  flashHeading: 'Son dakika',
  flashAlert: 'Uyarı',
  bulletinHeading: 'Sesli bülten',
  bulletinSub: 'Günün öne çıkan haberlerini sesli dinleyin',
  bulletinPlay: 'Bülteni oku',
  bulletinPause: 'Duraklat',
  bulletinResume: 'Sürdür',
  bulletinPrev: 'Önceki haber',
  bulletinNext: 'Sonraki haber',
  bulletinStop: 'Durdur',
  bulletinRate: 'Hız',
  bulletinNow: 'Şimdi okunuyor',
  bulletinIdle: 'Hazır',
  bulletinUnsupported: 'Bu tarayıcıda konuşma motoru yok',
  bulletinIntro: 'CAELUS Gazete, {{date}} baskısı. Günün öne çıkan {{count}} haberi.',
  bulletinSourcePrefix: 'Kaynak:',
  bulletinOutro: 'Bülten sona erdi. Haberlerin tamamı sayfadadır.',
  bulletinVoice: 'Ses',
  searchPlaceholder: 'Haber, kurum veya konu ara',
  filterAll: 'Tümü',
  sections: {
    mevzuat: 'Mevzuat ve kararlar',
    piyasa: 'Piyasa ve navlun',
    bogaz: 'Boğazlar ve güvenlik',
    sosyal: 'Sosyal medya',
    sektor: 'Sektör',
  },
  sectionBlurbs: {
    mevzuat: 'Resmî Gazete, IMO, AB ve sahil güvenlik düzenlemeleri',
    piyasa: 'Navlun, kiralama, yakıt ve gemi alım satım',
    bogaz: 'Boğazlar, kanallar ve deniz güvenliği',
    sosyal: 'Denizcilik toplulukları ve açık sosyal akışlar',
    sektor: 'Armatörler, limanlar ve teknoloji',
  },
  archivePhoto: 'arşiv görseli',
  openSource: 'Kaynağı aç',
  official: 'Resmî',
  empty: 'Bu filtreyle eşleşen haber yok',
  emptyHint: 'Aramayı temizleyin veya başka bir bölüm seçin.',
  sourcesHeading: 'Kaynak durumu',
  sourceOk: 'çalışıyor',
  sourceFail: 'yanıt vermedi',
  rightsNote:
    'Haber metinleri kaynaklarına aittir. Burada yalnızca başlık, kısa özet ve bağlantı gösterilir; tam metin için kaynağı açın.',
  age: { min: 'dk önce', hour: 'sa önce', day: 'gün önce', now: 'şimdi' },
  socialHeading: 'Sosyal medyada denizcilik',
  regulationHeading: 'Mevzuat ve kararlar',
};

const en: MarketWatchCopy = {
  brand: 'CAELUS GAZETTE',
  stageName: 'Market Watch',
  editionLabel: 'Live edition',
  issueLabel: 'Issue',
  live: 'LIVE',
  cachedLive: 'LAST LIVE RECORD',
  loading: 'Scanning sources',
  loadFailed: 'Could not reach the gazette sources',
  retry: 'Try again',
  refresh: 'Refresh',
  fxHeading: 'FX',
  fxNote: 'European Central Bank reference rates',
  straitsHeading: 'Straits',
  straitsQueue: 'at anchor',
  straitsTransit: 'in transit',
  straitsNoCoverage: 'No AIS coverage',
  openStraits: 'Open the straits page',
  leadLabel: 'Lead story',
  alsoIn: 'Also in',
  flashHeading: 'Breaking',
  flashAlert: 'Alert',
  bulletinHeading: 'Audio bulletin',
  bulletinSub: 'Listen to the day’s top stories',
  bulletinPlay: 'Read the bulletin',
  bulletinPause: 'Pause',
  bulletinResume: 'Resume',
  bulletinPrev: 'Previous story',
  bulletinNext: 'Next story',
  bulletinStop: 'Stop',
  bulletinRate: 'Speed',
  bulletinNow: 'Now reading',
  bulletinIdle: 'Ready',
  bulletinUnsupported: 'This browser has no speech engine',
  bulletinIntro: 'CAELUS Gazette, {{date}} edition. The {{count}} top stories of the day.',
  bulletinSourcePrefix: 'Source:',
  bulletinOutro: 'End of bulletin. Every story is on the page.',
  bulletinVoice: 'Voice',
  searchPlaceholder: 'Search stories, agencies or topics',
  filterAll: 'All',
  sections: {
    mevzuat: 'Rules and decisions',
    piyasa: 'Markets and freight',
    bogaz: 'Straits and security',
    sosyal: 'Social media',
    sektor: 'Industry',
  },
  sectionBlurbs: {
    mevzuat: 'Official Gazette, IMO, EU and coast guard rules',
    piyasa: 'Freight, charters, fuel and ship sales',
    bogaz: 'Straits, canals and maritime security',
    sosyal: 'Maritime communities and open social feeds',
    sektor: 'Owners, ports and technology',
  },
  archivePhoto: 'archive photo',
  openSource: 'Open source',
  official: 'Official',
  empty: 'No stories match this filter',
  emptyHint: 'Clear the search or pick another section.',
  sourcesHeading: 'Source status',
  sourceOk: 'online',
  sourceFail: 'no response',
  rightsNote:
    'Story text belongs to its publishers. Only the headline, a short summary and a link are shown here; open the source for the full text.',
  age: { min: 'min ago', hour: 'h ago', day: 'd ago', now: 'now' },
  socialHeading: 'Maritime on social media',
  regulationHeading: 'Rules and decisions',
};

export const MARKET_WATCH_COPY: Record<'tr' | 'en', MarketWatchCopy> = { tr, en };

/** Haber öğesi görseli yoksa kullanılan gerçek arşiv fotoğrafları (yerel, `public/assets/v6`). */
export const ARCHIVE_PHOTOS: Record<GazetteSection, string> = {
  bogaz: '/assets/v7/bosphorus-photo-art.webp',
  piyasa: '/assets/v6/hero-container-ship.jpg',
  mevzuat: '/assets/v6/vessel-bridge.jpg',
  sosyal: '/assets/v7/bosphorus-photo-art.webp',
  sektor: '/assets/v6/hero-container-ship.jpg',
};
