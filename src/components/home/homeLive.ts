import { useEffect, useState } from 'react';
import {
  loadGazette,
  loadStraitWatch,
  peekGazette,
  peekStraitWatch,
  type GazettePayload,
  type LoadResult,
  type StraitWatchPayload,
} from '../../services/marketIntel';

export interface HomeLiveState {
  straits: LoadResult<StraitWatchPayload> | null;
  gazette: LoadResult<GazettePayload> | null;
}

const REFRESH_MS = 5 * 60 * 1000;

/**
 * Ana sayfa kartlarının canlı verisi. Ağ yanıtı gelene kadar son gerçek canlı kayıt (zaman damgalı)
 * gösterilir; hiçbir sayı uydurulmaz.
 */
export function useHomeLive(): HomeLiveState {
  const [state, setState] = useState<HomeLiveState>(() => ({ straits: peekStraitWatch(), gazette: peekGazette() }));

  useEffect(() => {
    let alive = true;
    const run = () => {
      void loadStraitWatch().then((straits) => {
        if (alive) setState((s) => ({ ...s, straits }));
      });
      void loadGazette().then((gazette) => {
        if (alive) setState((s) => ({ ...s, gazette }));
      });
    };
    run();
    const t = window.setInterval(run, REFRESH_MS);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, []);

  return state;
}

export interface HomeLiveCopy {
  straitsKickerLive: string;
  straitsKickerCached: string;
  straitsKickerWait: string;
  straitsTitle: string;
  straitsWaiting: string;
  straitsNoCoverage: string;
  straitsRow: (name: string, transit: number, queue: number) => string;
  straitsAction: string;
  marketKickerLive: string;
  marketKickerCached: string;
  marketKickerWait: string;
  marketTitleFallback: string;
  marketWaiting: string;
  marketCounts: (c: GazettePayload['counts']) => string;
  marketAction: string;
  routeDistance: (nm: number) => string;
  routeStraitsLive: string;
  routeNeedPorts: string;
  /** Yalnız kalkış seçiliyken pasif düğmenin nedeni. */
  routeNeedDestination: string;
  /** Yalnız varış seçiliyken pasif düğmenin nedeni. */
  routeNeedOrigin: string;
  /** Boş formda tek dokunuşla doldurulan örnek rota düğmesi. */
  routeExample: string;
  /** 14 knot sabit hızla kaba süre; varsayım açıkça yazılır. */
  routeEtaAt14: (hours: number) => string;
  /** Ne olursa tezgâhı: seçilen sabit hızla kaba süre. */
  routeEtaAt: (hours: number, knots: number) => string;
  routeSpeedLabel: string;
  routeShare: string;
  routeShareCopied: string;
  recentPorts: string;
}

const tr: HomeLiveCopy = {
  straitsKickerLive: 'BOĞAZLAR · CANLI AIS',
  straitsKickerCached: 'BOĞAZLAR · SON CANLI KAYIT',
  straitsKickerWait: 'BOĞAZLAR · AIS ALINIYOR',
  straitsTitle: 'Boğazlar · Gerçek Boğaz Trafiği',
  straitsWaiting: 'İstanbul ve Çanakkale için canlı AIS konumları alınıyor.',
  straitsNoCoverage: 'AIS kapsamı yok',
  straitsRow: (name, transit, queue) => `${name}: ${transit} geçişte, ${queue} demirde bekliyor`,
  straitsAction: 'Boğaz Trafiğini Aç →',
  marketKickerLive: 'PİYASA TAKİBİ · GÜNLÜK CANLI GAZETE',
  marketKickerCached: 'PİYASA TAKİBİ · SON CANLI KAYIT',
  marketKickerWait: 'PİYASA TAKİBİ · KAYNAKLAR TARANIYOR',
  marketTitleFallback: 'Piyasa Takibi · Günlük Canlı Gazete',
  marketWaiting: 'Haber, duyuru, mevzuat ve sosyal akışlar taranıyor.',
  marketCounts: (c) => `${c.mevzuat} mevzuat · ${c.piyasa} piyasa · ${c.bogaz} boğaz · ${c.sosyal} sosyal`,
  marketAction: 'Gazeteyi Aç ve Dinle →',
  routeDistance: (nm) => `Büyük daire mesafesi ${nm.toLocaleString('tr-TR')} NM`,
  routeStraitsLive: 'Boğazlarda şu an',
  routeNeedPorts: 'Başlamak için çıkış ve varış limanını seçin',
  routeNeedDestination: 'Şimdi varış limanını seçin',
  routeNeedOrigin: 'Şimdi çıkış limanını seçin',
  routeExample: 'Örnek rota: Çeşme → Sakız',
  routeEtaAt14: (h) => `14 knotta yaklaşık ${h} sa`,
  routeEtaAt: (h, kn) => `${kn} knotta yaklaşık ${h} sa`,
  routeSpeedLabel: 'Hız (knot)',
  routeShare: 'Rotayı paylaş',
  routeShareCopied: 'Bağlantı kopyalandı',
  recentPorts: 'Son kullanılan:',
};

const en: HomeLiveCopy = {
  straitsKickerLive: 'STRAITS · LIVE AIS',
  straitsKickerCached: 'STRAITS · LAST LIVE RECORD',
  straitsKickerWait: 'STRAITS · FETCHING AIS',
  straitsTitle: 'Straits · Real Strait Traffic',
  straitsWaiting: 'Fetching live AIS positions for Istanbul and Çanakkale.',
  straitsNoCoverage: 'no AIS coverage',
  straitsRow: (name, transit, queue) => `${name}: ${transit} in transit, ${queue} waiting at anchor`,
  straitsAction: 'Open Strait Traffic →',
  marketKickerLive: 'MARKET WATCH · DAILY LIVE GAZETTE',
  marketKickerCached: 'MARKET WATCH · LAST LIVE RECORD',
  marketKickerWait: 'MARKET WATCH · SCANNING SOURCES',
  marketTitleFallback: 'Market Watch · Daily Live Gazette',
  marketWaiting: 'Scanning news, announcements, regulations and social feeds.',
  marketCounts: (c) => `${c.mevzuat} regulations · ${c.piyasa} markets · ${c.bogaz} straits · ${c.sosyal} social`,
  marketAction: 'Open and Listen →',
  routeDistance: (nm) => `Great-circle distance ${nm.toLocaleString('en-GB')} NM`,
  routeStraitsLive: 'Straits right now',
  routeNeedPorts: 'Pick an origin and a destination port to start',
  routeNeedDestination: 'Now pick the destination port',
  routeNeedOrigin: 'Now pick the origin port',
  routeExample: 'Try an example: Cesme → Chios',
  routeEtaAt14: (h) => `About ${h} h at 14 kn`,
  routeEtaAt: (h, kn) => `About ${h} h at ${kn} kn`,
  routeSpeedLabel: 'Speed (knots)',
  routeShare: 'Share route',
  routeShareCopied: 'Link copied',
  recentPorts: 'Recent:',
};

export function homeLiveCopy(locale: string): HomeLiveCopy {
  return locale === 'tr' ? tr : en;
}
