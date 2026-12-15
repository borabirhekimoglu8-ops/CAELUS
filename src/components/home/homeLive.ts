import { useEffect, useRef, useState } from 'react';
import { keepIfSame, usePolling } from '../../services/usePolling';
import { recordStraitTrend } from '../../services/straitTrend';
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
const RETRY_MS = 15 * 1000;
const RETRY_MAX = 6;

/**
 * Ana sayfa kartlarının canlı verisi. Ağ yanıtı gelene kadar son gerçek canlı kayıt (zaman damgalı)
 * gösterilir; hiçbir sayı uydurulmaz.
 */
export function useHomeLive(): HomeLiveState {
  const [state, setState] = useState<HomeLiveState>(() => ({ straits: peekStraitWatch(), gazette: peekGazette() }));

  const alive = useRef(true);
  const retryTimer = useRef(0);
  const attempts = useRef(0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      window.clearTimeout(retryTimer.current);
    };
  }, []);

  const run = (): void => {
    // A request that failed before any data arrived is retried soon instead of after the full 5 minutes.
    const retryIfEmpty = (hasData: boolean) => {
      if (hasData || !alive.current || attempts.current >= RETRY_MAX) return;
      attempts.current += 1;
      window.clearTimeout(retryTimer.current);
      retryTimer.current = window.setTimeout(run, RETRY_MS);
    };
    void loadStraitWatch().then((straits) => {
      if (!straits.fromCache) recordStraitTrend(straits.data);
      if (alive.current) setState((s) => ({ ...s, straits: keepIfSame(s.straits, straits) }));
      retryIfEmpty(Boolean(straits.data) && !straits.fromCache);
    });
    void loadGazette().then((gazette) => {
      if (alive.current) setState((s) => ({ ...s, gazette: keepIfSame(s.gazette, gazette) }));
      retryIfEmpty(Boolean(gazette.data) && !gazette.fromCache);
    });
  };

  usePolling(run, REFRESH_MS);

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

const el: HomeLiveCopy = {
  straitsKickerLive: 'ΣΤΕΝΑ · ΖΩΝΤΑΝΟ AIS',
  straitsKickerCached: 'ΣΤΕΝΑ · ΤΕΛΕΥΤΑΙΑ ΖΩΝΤΑΝΗ ΚΑΤΑΓΡΑΦΗ',
  straitsKickerWait: 'ΣΤΕΝΑ · ΛΗΨΗ AIS',
  straitsTitle: 'Στενά · Πραγματική κίνηση',
  straitsWaiting: 'Λήψη ζωντανών θέσεων AIS για την Κωνσταντινούπολη και το Τσανάκαλε.',
  straitsNoCoverage: 'χωρίς κάλυψη AIS',
  straitsRow: (name, transit, queue) => `${name}: ${transit} σε διέλευση, ${queue} σε αγκυροβόλιο`,
  straitsAction: 'Άνοιγμα κίνησης στενών →',
  marketKickerLive: 'ΠΑΡΑΚΟΛΟΥΘΗΣΗ ΑΓΟΡΑΣ · ΗΜΕΡΗΣΙΑ ΕΦΗΜΕΡΙΔΑ',
  marketKickerCached: 'ΠΑΡΑΚΟΛΟΥΘΗΣΗ ΑΓΟΡΑΣ · ΤΕΛΕΥΤΑΙΑ ΖΩΝΤΑΝΗ ΚΑΤΑΓΡΑΦΗ',
  marketKickerWait: 'ΠΑΡΑΚΟΛΟΥΘΗΣΗ ΑΓΟΡΑΣ · ΣΑΡΩΣΗ ΠΗΓΩΝ',
  marketTitleFallback: 'Παρακολούθηση αγοράς · Ημερήσια εφημερίδα',
  marketWaiting: 'Σάρωση ειδήσεων, ανακοινώσεων, κανονισμών και κοινωνικών δικτύων.',
  marketCounts: (c) => `${c.mevzuat} κανονισμοί · ${c.piyasa} αγορές · ${c.bogaz} στενά · ${c.sosyal} κοινωνικά`,
  marketAction: 'Άνοιγμα και ακρόαση →',
  routeDistance: (nm) => `Απόσταση μεγάλου κύκλου ${nm.toLocaleString('el-GR')} NM`,
  routeStraitsLive: 'Στενά αυτή τη στιγμή',
  routeNeedPorts: 'Επιλέξτε λιμάνι αναχώρησης και προορισμού για να ξεκινήσετε',
  routeNeedDestination: 'Τώρα επιλέξτε το λιμάνι προορισμού',
  routeNeedOrigin: 'Τώρα επιλέξτε το λιμάνι αναχώρησης',
  routeExample: 'Δοκιμάστε ένα παράδειγμα: Τσεσμέ → Χίος',
  routeEtaAt14: (h) => `Περίπου ${h} ώρ. στους 14 κόμβους`,
  routeEtaAt: (h, kn) => `Περίπου ${h} ώρ. στους ${kn} κόμβους`,
  routeSpeedLabel: 'Ταχύτητα (κόμβοι)',
  routeShare: 'Κοινοποίηση διαδρομής',
  routeShareCopied: 'Ο σύνδεσμος αντιγράφηκε',
  recentPorts: 'Πρόσφατα:',
};

const fr: HomeLiveCopy = {
  straitsKickerLive: 'DÉTROITS · AIS EN DIRECT',
  straitsKickerCached: 'DÉTROITS · DERNIER RELEVÉ EN DIRECT',
  straitsKickerWait: 'DÉTROITS · RÉCEPTION AIS',
  straitsTitle: 'Détroits · Trafic réel',
  straitsWaiting: 'Réception des positions AIS en direct pour Istanbul et Çanakkale.',
  straitsNoCoverage: 'pas de couverture AIS',
  straitsRow: (name, transit, queue) => `${name} : ${transit} en transit, ${queue} au mouillage`,
  straitsAction: 'Ouvrir le trafic des détroits →',
  marketKickerLive: 'VEILLE MARCHÉ · GAZETTE DU JOUR',
  marketKickerCached: 'VEILLE MARCHÉ · DERNIER RELEVÉ EN DIRECT',
  marketKickerWait: 'VEILLE MARCHÉ · ANALYSE DES SOURCES',
  marketTitleFallback: 'Veille marché · Gazette du jour',
  marketWaiting: 'Analyse des actualités, annonces, réglementations et réseaux sociaux.',
  marketCounts: (c) => `${c.mevzuat} réglementations · ${c.piyasa} marchés · ${c.bogaz} détroits · ${c.sosyal} réseaux`,
  marketAction: 'Ouvrir et écouter →',
  routeDistance: (nm) => `Distance orthodromique ${nm.toLocaleString('fr-FR')} NM`,
  routeStraitsLive: 'Détroits en ce moment',
  routeNeedPorts: 'Choisissez un port de départ et un port d’arrivée pour commencer',
  routeNeedDestination: 'Choisissez maintenant le port d’arrivée',
  routeNeedOrigin: 'Choisissez maintenant le port de départ',
  routeExample: 'Essayer un exemple : Çeşme → Chios',
  routeEtaAt14: (h) => `Environ ${h} h à 14 nœuds`,
  routeEtaAt: (h, kn) => `Environ ${h} h à ${kn} nœuds`,
  routeSpeedLabel: 'Vitesse (nœuds)',
  routeShare: 'Partager la route',
  routeShareCopied: 'Lien copié',
  recentPorts: 'Récents :',
};

export function homeLiveCopy(locale: string): HomeLiveCopy {
  if (locale === 'tr') return tr;
  if (locale === 'el') return el;
  if (locale === 'fr') return fr;
  return en;
}

/** Ana ekran başlığının altındaki ikincil girişlerin adları (dört dilde). */
export interface HomeEntryLabels {
  howItWorks: string;
  dataStatus: string;
  fieldMode: string;
}

const ENTRY_LABELS: Record<'tr' | 'en' | 'el' | 'fr', HomeEntryLabels> = {
  tr: { howItWorks: 'Nasıl çalışır', dataStatus: 'Veri durumu', fieldMode: 'Saha modu' },
  en: { howItWorks: 'How it works', dataStatus: 'Data status', fieldMode: 'Field mode' },
  el: { howItWorks: 'Πώς λειτουργεί', dataStatus: 'Κατάσταση δεδομένων', fieldMode: 'Λειτουργία πεδίου' },
  fr: { howItWorks: 'Comment ça marche', dataStatus: 'État des données', fieldMode: 'Mode terrain' },
};

export function homeEntryLabels(locale: string): HomeEntryLabels {
  return locale === 'tr' || locale === 'el' || locale === 'fr' ? ENTRY_LABELS[locale] : ENTRY_LABELS.en;
}
