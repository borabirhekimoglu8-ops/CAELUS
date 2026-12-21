import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import type maplibregl from 'maplibre-gl';
import type { LiveAisVesselTarget } from '../services/liveMaritimeFeeds';
import type { SeaTwinAccuracy, SeaTwinHorizon } from '../domain/seaTwin/accuracy';
import { SEA_TWIN_HORIZONS_H } from '../domain/seaTwin/accuracy';
import type { ProjectionContext, ProjectionMethod } from '../domain/seaTwin/project';
import {
  accuracyRows,
  futureViewToGeoJson,
  offeredHorizons,
  projectFleet,
  scoredDays,
  type FutureViewVessel,
} from '../domain/seaTwin/futureView';
import { loadClientProjectionContext } from '../domain/seaTwin/clientRouteContext';
import { QUEUE_HORIZONS_H, type QueueSummary } from '../domain/seaTwin/queue';
import { queueRows, type QueueRow } from '../domain/seaTwin/queueView';
import { liveQueue, pulseAt, type LiveQueue } from '../domain/seaTwin/queueMap';
import {
  fetchAisHistoryCoverage,
  fetchAisReplay,
  type AisHistoryCoverageReply,
  type AisReplayReply,
} from '../contracts/aisHistory';
import {
  computePastSliderBounds,
  normalizeMapBbox,
  replayShipsToGeoJson,
  snapTimeSliderValue,
} from '../domain/seaTwin/pastReplay';
import type { CongestionSummary } from '../domain/seaTwin/congestion';
import type { WindowStateValue, WindowsSummary } from '../domain/seaTwin/windows';
import { PORT_TWINS } from '../domain/seaTwin/portTwin';
import { portRows, windowRows, type PortRow, type WindowRow } from '../domain/seaTwin/portWindowView';

/**
 * Sea twin future view (prompt 13 §4, Track A2) behind `sea_twin_beta`.
 *
 * A time control moves the live AIS fleet to +1/+6/+24/+48 h. Each projected ship carries the
 * p90 error circle that the hourly accuracy loop measured for its area, horizon and projection
 * method; a ship whose band is not measured yet, that is outside the six scored areas, or whose
 * AIS fix is too old stays at its last position, faded. A horizon no area has measured cannot be
 * picked. The accuracy tab shows every area and horizon against the "stays where it is" baseline.
 */

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const SRC = {
  bands: 'caelus-seatwin-bands',
  tracks: 'caelus-seatwin-tracks',
  points: 'caelus-seatwin-points',
  faded: 'caelus-seatwin-faded',
  replay: 'caelus-seatwin-replay',
  queueShips: 'caelus-seatwin-queue-ships',
  queueBoxes: 'caelus-seatwin-queue-boxes',
} as const;

type Lang = 'tr' | 'en' | 'el' | 'fr';
type Tab = 'future' | 'accuracy' | 'queue' | 'ports' | 'windows' | 'twin';

/** The 3D port twin (Track A4) loads three.js only when it is opened. */
const PortTwin3DLazy = lazy(() => import('./PortTwin3D'));

const TWIN_COPY: Record<Lang, { tab: string; what: string; ports: Record<string, string> }> = {
  tr: {
    tab: '3B ikiz',
    what: 'Liman 3B: OSM rıhtım, iskele ve demir yerleri; saatlik AIS gemileri boylarıyla. Zaman düğmeleri yalnız o alanın ölçülmüş ufuklarını açar. Bir liman seç:',
    ports: { NLRTM: 'Rotterdam', SGSIN: 'Singapur', USHOU: 'Houston' },
  },
  en: {
    tab: '3D twin',
    what: 'Port in 3D: OSM quays, piers and anchorages; hourly AIS ships at their length. The time buttons open that area’s measured horizons only. Pick a port:',
    ports: { NLRTM: 'Rotterdam', SGSIN: 'Singapore', USHOU: 'Houston' },
  },
  el: {
    tab: '3Δ δίδυμο',
    what: 'Λιμάνι σε 3Δ: κρηπιδώματα, προβλήτες και αγκυροβόλια από το OSM· ωριαία πλοία AIS στο μήκος τους. Μόνο μετρημένοι ορίζοντες της περιοχής. Επιλέξτε λιμάνι:',
    ports: { NLRTM: 'Ρότερνταμ', SGSIN: 'Σιγκαπούρη', USHOU: 'Χιούστον' },
  },
  fr: {
    tab: 'Jumeau 3D',
    what: 'Port en 3D : quais, jetées et mouillages OSM ; navires AIS horaires à leur longueur. Seuls les horizons mesurés de la zone sont proposés. Choisir un port :',
    ports: { NLRTM: 'Rotterdam', SGSIN: 'Singapour', USHOU: 'Houston' },
  },
};

/** Strait and anchorage queue tab (Track A3). */
const QUEUE_COPY: Record<Lang, {
  tab: string;
  loading: string;
  unreachable: string;
  notYet: string;
  colArea: string;
  colNow: string;
  colWait: string;
  what: string;
  bandNote: string;
  noCoverage: string;
  waitDone: (n: number, p50: string, p90: string) => string;
  waitNone: string;
  waitForecast: (h: string, e50: string, e90: string) => string;
  waitForecastNotYet: (n: number, need: number) => string;
  measuring: (n: number, need: number) => string;
  hoursShort: (x: number) => string;
  liveTitle: string;
  liveWhat: string;
  liveCount: (n: number, anchored: number) => string;
  show: string;
}> = {
  tr: {
    tab: 'Kuyruk',
    loading: 'kuyruk ölçümleri okunuyor…',
    unreachable: 'Kuyruk ölçümlerine ulaşılamadı; tahmin gösterilmiyor.',
    notYet: 'Kuyruk henüz yayımlanmadı; ilk saatlik sayım bekleniyor.',
    colArea: 'Alan',
    colNow: 'Bekleyen',
    colWait: 'Bekleme',
    what: 'Bekleyen: demirde ya da 0,5 knotun altında duran, rıhtıma bağlı olmayan gemiler (son 2 saatteki AIS konumu).',
    bandNote: '± p50 / p90: bu alan ve ufuk için ölçülen tahmin hatası (gemi sayısı). Ölçülmemiş ufuk gösterilmez.',
    noCoverage: 'son 48 saatte hiç gemi sayılmadı: AIS kaynağı bu alanı kapsamıyor olabilir',
    waitDone: (n, p50, p90) => `${n} bekleme bitti (7 gün): ortanca ${p50}, p90 ${p90}`,
    waitNone: 'bitmiş bekleme yok (7 gün)',
    waitForecast: (h, e50, e90) => `şimdi sıraya girene tahmin ${h} (hata p50 ${e50}, p90 ${e90})`,
    waitForecastNotYet: (n, need) => `bekleme tahmini ölçülüyor (${n}/${need})`,
    measuring: (n, need) => `ölçülüyor ${n}/${need}`,
    hoursShort: (x) => `${x.toFixed(1)} sa`,
    liveTitle: 'Haritada şimdi',
    liveWhat: 'Bu haritanın AIS akışında son 2 saatte demirde ya da 0,5 kn altında görülen gemiler (rıhtımdakiler hariç). Yayımlanan sayı daha geniş bir akıştan geldiği için farklı olabilir.',
    liveCount: (n, a) => `${n} gemi bekliyor (${a} demirde)`,
    show: 'Haritada göster',
  },
  en: {
    tab: 'Queue',
    loading: 'reading queue measurements…',
    unreachable: 'Queue measurements unreachable; no forecast is shown.',
    notYet: 'The queue is not published yet; waiting for the first hourly count.',
    colArea: 'Area',
    colNow: 'Waiting',
    colWait: 'Wait',
    what: 'Waiting: ships at anchor or below 0.5 kn and not moored at a berth (AIS fix within the last 2 h).',
    bandNote: '± p50 / p90: measured forecast error for this area and horizon (ships). Unmeasured horizons are not shown.',
    noCoverage: 'no ship counted in 48 h: the AIS feed may not cover this area',
    waitDone: (n, p50, p90) => `${n} waits ended (7 days): median ${p50}, p90 ${p90}`,
    waitNone: 'no completed wait (7 days)',
    waitForecast: (h, e50, e90) => `forecast for a ship joining now ${h} (error p50 ${e50}, p90 ${e90})`,
    waitForecastNotYet: (n, need) => `wait forecast being measured (${n}/${need})`,
    measuring: (n, need) => `measuring ${n}/${need}`,
    hoursShort: (x) => `${x.toFixed(1)} h`,
    liveTitle: 'On the map now',
    liveWhat: 'Ships this map’s AIS feed saw at anchor or below 0.5 kn in the last 2 h (moored ships left out). The published count reads a wider feed, so it can differ.',
    liveCount: (n, a) => `${n} ships waiting (${a} at anchor)`,
    show: 'Show on map',
  },
  el: {
    tab: 'Ουρά',
    loading: 'ανάγνωση μετρήσεων ουράς…',
    unreachable: 'Οι μετρήσεις ουράς δεν είναι διαθέσιμες· δεν εμφανίζεται πρόβλεψη.',
    notYet: 'Η ουρά δεν έχει δημοσιευθεί ακόμη.',
    colArea: 'Περιοχή',
    colNow: 'Σε αναμονή',
    colWait: 'Αναμονή',
    what: 'Σε αναμονή: πλοία σε αγκυροβολία ή κάτω από 0,5 κόμβους, όχι δεμένα σε προβλήτα (στίγμα AIS εντός 2 ωρών).',
    bandNote: '± p50 / p90: μετρημένο σφάλμα πρόβλεψης (πλοία). Μη μετρημένοι ορίζοντες δεν εμφανίζονται.',
    noCoverage: 'κανένα πλοίο σε 48 ώρες: η πηγή AIS ίσως δεν καλύπτει την περιοχή',
    waitDone: (n, p50, p90) => `${n} αναμονές ολοκληρώθηκαν (7 ημέρες): διάμεσος ${p50}, p90 ${p90}`,
    waitNone: 'καμία ολοκληρωμένη αναμονή (7 ημέρες)',
    waitForecast: (h, e50, e90) => `πρόβλεψη για πλοίο που μπαίνει τώρα ${h} (σφάλμα p50 ${e50}, p90 ${e90})`,
    waitForecastNotYet: (n, need) => `η πρόβλεψη αναμονής μετριέται (${n}/${need})`,
    measuring: (n, need) => `μέτρηση ${n}/${need}`,
    hoursShort: (x) => `${x.toFixed(1)} ώ`,
    liveTitle: 'Στον χάρτη τώρα',
    liveWhat: 'Πλοία που η ροή AIS του χάρτη είδε αγκυροβολημένα ή κάτω από 0,5 κόμβους τις τελευταίες 2 ώρες (χωρίς τα δεμένα). Ο δημοσιευμένος αριθμός προέρχεται από ευρύτερη ροή.',
    liveCount: (n, a) => `${n} πλοία σε αναμονή (${a} αγκυροβολημένα)`,
    show: 'Εμφάνιση στον χάρτη',
  },
  fr: {
    tab: 'File',
    loading: 'lecture des mesures de file…',
    unreachable: 'Mesures de file indisponibles ; aucune prévision affichée.',
    notYet: 'La file n’est pas encore publiée ; premier comptage horaire attendu.',
    colArea: 'Zone',
    colNow: 'En attente',
    colWait: 'Attente',
    what: 'En attente : navires au mouillage ou sous 0,5 nœud, non amarrés à quai (position AIS de moins de 2 h).',
    bandNote: '± p50 / p90 : erreur de prévision mesurée pour cette zone et cet horizon (navires). Les horizons non mesurés ne sont pas affichés.',
    noCoverage: 'aucun navire compté en 48 h : la source AIS ne couvre peut-être pas cette zone',
    waitDone: (n, p50, p90) => `${n} attentes terminées (7 jours) : médiane ${p50}, p90 ${p90}`,
    waitNone: 'aucune attente terminée (7 jours)',
    waitForecast: (h, e50, e90) => `prévision pour un navire entrant maintenant ${h} (erreur p50 ${e50}, p90 ${e90})`,
    waitForecastNotYet: (n, need) => `prévision d’attente en cours de mesure (${n}/${need})`,
    measuring: (n, need) => `mesure ${n}/${need}`,
    hoursShort: (x) => `${x.toFixed(1)} h`,
    liveTitle: 'Sur la carte maintenant',
    liveWhat: 'Navires vus par le flux AIS de cette carte au mouillage ou sous 0,5 nd ces 2 dernières heures (hors navires à quai). Le chiffre publié vient d’un flux plus large et peut différer.',
    liveCount: (n, a) => `${n} navires en attente (${a} au mouillage)`,
    show: 'Voir sur la carte',
  },
};

/** Port arrivals and weather windows tabs (Track A3). */
const PW_COPY: Record<Lang, {
  tabPorts: string;
  tabWindows: string;
  loading: string;
  unreachable: string;
  notYet: string;
  portsWhat: string;
  colPort: string;
  colArrived: string;
  colForecast: string;
  measuring: (n: number, need: number) => string;
  portsNone: string;
  windowsWhat: (wave: number, wind: number) => string;
  states: Record<WindowStateValue, string>;
  now: string;
  nextChanges: (h: number) => string;
  noChange: (h: number) => string;
  callMeasuring: (n: number, need: number) => string;
  hitRate: (pct: number, windErr: string) => string;
  limitsNote: string;
  basis: string;
  hoursAhead: (h: number) => string;
}> = {
  tr: {
    tabPorts: 'Liman',
    tabWindows: 'Pencere',
    loading: 'ölçümler okunuyor…',
    unreachable: 'Ölçümlere ulaşılamadı; tahmin gösterilmiyor.',
    notYet: 'Henüz yayımlanmadı; ilk saatlik çalıştırma bekleniyor.',
    portsWhat: 'Yalnız AIS’te varış limanı olarak bu limanı yazan gemiler sayılır. Gelen: son 24 saatte alanda durmuş olarak görülen gemi.',
    colPort: 'Liman',
    colArrived: 'Gelen (24 sa)',
    colForecast: 'Önümüzdeki 24 sa',
    measuring: (n, need) => `ölçülüyor ${n}/${need}`,
    portsNone: 'Henüz varış limanı bildiren gemi görülmedi.',
    windowsWhat: (wave, wind) => `Açık: dalga ≤ ${wave} m ve rüzgâr ≤ ${wind} kn. Genel küçük tekne ve kılavuz biniş sınırı; her liman ve gemi kendi sınırını belirler.`,
    states: { open: 'açık', closed: 'kapalı', unknown: 'bilinmiyor' },
    now: 'şimdi',
    nextChanges: (h) => `sonraki ${h} saat`,
    noChange: (h) => `${h} saat içinde değişiklik beklenmiyor`,
    callMeasuring: (n, need) => `açık/kapalı tahmini ölçülüyor (${n}/${need}); değişiklik saatleri gösterilmiyor`,
    hitRate: (pct, windErr) => `açık/kapalı isabeti %${pct}, rüzgâr hatası p50 ${windErr}`,
    limitsNote: 'Karşılaştırma, CAELUS hava servisinin sonraki saatteki kendi değerine göre; şamandıra ölçümü değildir.',
    basis: 'Kaynak',
    hoursAhead: (h) => `+${h} sa`,
  },
  en: {
    tabPorts: 'Ports',
    tabWindows: 'Windows',
    loading: 'reading measurements…',
    unreachable: 'Measurements unreachable; no forecast is shown.',
    notYet: 'Not published yet; waiting for the first hourly run.',
    portsWhat: 'Only ships naming the port as their AIS destination count. Arrived: seen stopped in the area in the last 24 h.',
    colPort: 'Port',
    colArrived: 'Arrived (24 h)',
    colForecast: 'Next 24 h',
    measuring: (n, need) => `measuring ${n}/${need}`,
    portsNone: 'No ship naming a port in these areas has been seen yet.',
    windowsWhat: (wave, wind) => `Open: wave ≤ ${wave} m and wind ≤ ${wind} kn. A general small-craft and pilot-boarding limit; each port and ship sets its own.`,
    states: { open: 'open', closed: 'closed', unknown: 'unknown' },
    now: 'now',
    nextChanges: (h) => `next ${h} h`,
    noChange: (h) => `no change expected within ${h} h`,
    callMeasuring: (n, need) => `open/closed forecast being measured (${n}/${need}); change times not shown`,
    hitRate: (pct, windErr) => `open/closed right ${pct}%, wind error p50 ${windErr}`,
    limitsNote: 'Scored against the CAELUS weather service’s own later value, not a buoy.',
    basis: 'Source',
    hoursAhead: (h) => `+${h} h`,
  },
  el: {
    tabPorts: 'Λιμάνια',
    tabWindows: 'Παράθυρα',
    loading: 'ανάγνωση μετρήσεων…',
    unreachable: 'Οι μετρήσεις δεν είναι διαθέσιμες· δεν εμφανίζεται πρόβλεψη.',
    notYet: 'Δεν έχει δημοσιευθεί ακόμη.',
    portsWhat: 'Μετρώνται μόνο πλοία που δηλώνουν το λιμάνι ως προορισμό AIS. Αφίξεις: σταματημένα στην περιοχή τις τελευταίες 24 ώρες.',
    colPort: 'Λιμάνι',
    colArrived: 'Αφίξεις (24 ώ)',
    colForecast: 'Επόμενες 24 ώ',
    measuring: (n, need) => `μέτρηση ${n}/${need}`,
    portsNone: 'Δεν έχει εντοπιστεί ακόμη πλοίο με δηλωμένο λιμάνι.',
    windowsWhat: (wave, wind) => `Ανοιχτό: κύμα ≤ ${wave} m και άνεμος ≤ ${wind} kn. Γενικό όριο· κάθε λιμάνι και πλοίο ορίζει το δικό του.`,
    states: { open: 'ανοιχτό', closed: 'κλειστό', unknown: 'άγνωστο' },
    now: 'τώρα',
    nextChanges: (h) => `επόμενες ${h} ώ`,
    noChange: (h) => `καμία αλλαγή εντός ${h} ώ`,
    callMeasuring: (n, need) => `η πρόβλεψη μετριέται (${n}/${need})`,
    hitRate: (pct, windErr) => `ορθή πρόβλεψη ${pct}%, σφάλμα ανέμου p50 ${windErr}`,
    limitsNote: 'Σύγκριση με τη μεταγενέστερη τιμή της ίδιας υπηρεσίας καιρού, όχι με σημαδούρα.',
    basis: 'Πηγή',
    hoursAhead: (h) => `+${h} ώ`,
  },
  fr: {
    tabPorts: 'Ports',
    tabWindows: 'Fenêtres',
    loading: 'lecture des mesures…',
    unreachable: 'Mesures indisponibles ; aucune prévision affichée.',
    notYet: 'Pas encore publié ; premier passage horaire attendu.',
    portsWhat: 'Seuls les navires indiquant ce port comme destination AIS comptent. Arrivés : vus à l’arrêt dans la zone sur 24 h.',
    colPort: 'Port',
    colArrived: 'Arrivés (24 h)',
    colForecast: 'Prochaines 24 h',
    measuring: (n, need) => `mesure ${n}/${need}`,
    portsNone: 'Aucun navire indiquant un port de ces zones n’a encore été vu.',
    windowsWhat: (wave, wind) => `Ouverte : vague ≤ ${wave} m et vent ≤ ${wind} nœuds. Limite générale ; chaque port et navire fixe la sienne.`,
    states: { open: 'ouverte', closed: 'fermée', unknown: 'inconnue' },
    now: 'maintenant',
    nextChanges: (h) => `prochaines ${h} h`,
    noChange: (h) => `aucun changement prévu sous ${h} h`,
    callMeasuring: (n, need) => `prévision ouverte/fermée en cours de mesure (${n}/${need})`,
    hitRate: (pct, windErr) => `ouverte/fermée juste à ${pct} %, erreur de vent p50 ${windErr}`,
    limitsNote: 'Comparée à la valeur ultérieure du même service météo, pas à une bouée.',
    basis: 'Source',
    hoursAhead: (h) => `+${h} h`,
  },
};

type SummaryState<T> = { kind: 'idle' } | { kind: 'loading' } | { kind: 'unreachable' } | { kind: 'not_yet' } | { kind: 'ok'; data: T };

async function loadSummary<T>(url: string, listKey: string): Promise<SummaryState<T>> {
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' } });
    const body = (await r.json().catch(() => null)) as (Record<string, unknown> & { ok?: boolean; error?: string }) | null;
    if (r.ok && body?.ok && Array.isArray(body[listKey])) return { kind: 'ok', data: body as unknown as T };
    if (body?.error === 'NOT_MEASURED_YET') return { kind: 'not_yet' };
    return { kind: 'unreachable' };
  } catch {
    return { kind: 'unreachable' };
  }
}

type QueueState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'unreachable' }
  | { kind: 'not_yet' }
  | { kind: 'ok'; data: QueueSummary };

const COPY: Record<Lang, {
  btn: string;
  title: string;
  close: string;
  now: string;
  hours: (h: number) => string;
  notMeasured: string;
  tabFuture: string;
  tabAccuracy: string;
  loading: string;
  unreachable: string;
  notYet: string;
  routeLoading: string;
  routeFailed: string;
  summary: (p: number, f: number) => string;
  fadedWhy: string;
  bandNote: string;
  days: (d: number, runs: number) => string;
  colArea: string;
  colModel: string;
  colBase: string;
  methods: Record<ProjectionMethod, string>;
  source: string;
  sliderLabel: string;
  pastHours: (h: number) => string;
  pastCoverage: (days: number) => string;
  pastCoverageLoading: string;
  pastCoverageUnreachable: string;
  replayLoading: string;
  replayUnreachable: string;
  replaySummary: (count: number, atLabel: string, truncated: boolean) => string;
  replayEmpty: (atLabel: string) => string;
  weatherHistoryNote: string;
}> = {
  tr: {
    btn: 'Deniz İkizi (beta)',
    title: 'Deniz ikizi: geleceği izle',
    close: 'Kapat',
    now: 'Şimdi',
    hours: (h) => `+${h} sa`,
    notMeasured: 'ölçülmedi',
    tabFuture: 'Gelecek',
    tabAccuracy: 'Doğruluk',
    loading: 'doğruluk ölçümleri okunuyor…',
    unreachable: 'Doğruluk ölçümlerine ulaşılamadı; tahmin gösterilmiyor.',
    notYet: 'Henüz ölçülmüş tahmin yok; ilk saatlik ölçümler bekleniyor.',
    routeLoading: 'deniz yolu verisi yükleniyor…',
    routeFailed: 'Deniz yolu verisi yüklenemedi; rota yöntemi kapalı, gemiler soluk kalır.',
    summary: (p, f) => `${p} gemi öngörüldü, ${f} gemi soluk`,
    fadedWhy: 'Soluk gemiler: alan dışında, ölçülmemiş yöntem ya da eski AIS konumu.',
    bandNote: 'Halka, bu alan, ufuk ve yöntem için ölçülen p90 hatasıdır (tahminlerin %90’ı içinde).',
    days: (d, r) => `${d} gün ölçüldü (${r} saatlik çalıştırma); kabul için en az 7 gün gerekli.`,
    colArea: 'Alan · ufuk',
    colModel: 'Model p50 / p90',
    colBase: 'Yerinde kalır p50 / p90',
    methods: { stationary: 'duran', route: 'rota', dead_reckoning: 'rota yönü' },
    source: 'Kaynak',
    sliderLabel: 'Zaman kaydırıcısı (−7 gün … +48 sa)',
    pastHours: (h) => (h <= -24 && h % 24 === 0 ? `−${Math.abs(h) / 24} gün` : `−${Math.abs(h)} sa`),
    pastCoverage: (d) =>
      d < 7 ? `Geçmiş: ${d} günlük kayıt (bugünden itibaren toplanıyor)` : `Geçmiş: ${d} günlük kayıt`,
    pastCoverageLoading: 'geçmiş AIS kayıt kapsamı okunuyor…',
    pastCoverageUnreachable: 'Geçmiş AIS kayıt kapsamına ulaşılamadı.',
    replayLoading: 'kayıtlı AIS konumları okunuyor…',
    replayUnreachable: 'Geçmiş AIS kayıtlarına ulaşılamadı.',
    replaySummary: (n, atLabel, truncated) =>
      truncated
        ? `${n} kayıtlı gemi (${atLabel} ±10 dk, 2.000 gemi sınırı)`
        : `${n} kayıtlı gemi (${atLabel} ±10 dk)`,
    replayEmpty: (atLabel) => `${atLabel} ±10 dk penceresinde bu görünümde kayıtlı AIS konumu yok.`,
    weatherHistoryNote: 'Hava ve dalga geçmişi tutulmaz; geçmiş görünümde yalnızca kayıtlı gemi konumları gösterilir.',
  },
  en: {
    btn: 'Sea Twin (beta)',
    title: 'Sea twin: watch the future',
    close: 'Close',
    now: 'Now',
    hours: (h) => `+${h} h`,
    notMeasured: 'not measured',
    tabFuture: 'Future',
    tabAccuracy: 'Accuracy',
    loading: 'reading accuracy measurements…',
    unreachable: 'Accuracy measurements unreachable; no forecast is shown.',
    notYet: 'No measured forecast yet; waiting for the first hourly scores.',
    routeLoading: 'loading sea-lane data…',
    routeFailed: 'Sea-lane data failed to load; the route method is off and those ships stay faded.',
    summary: (p, f) => `${p} ships projected, ${f} faded`,
    fadedWhy: 'Faded ships: outside the areas, unmeasured method or old AIS fix.',
    bandNote: 'The ring is the measured p90 error for this area, horizon and method (90% of forecasts fall inside).',
    days: (d, r) => `${d} days measured (${r} hourly runs); acceptance needs at least 7 days.`,
    colArea: 'Area · horizon',
    colModel: 'Model p50 / p90',
    colBase: 'Stays put p50 / p90',
    methods: { stationary: 'stationary', route: 'route', dead_reckoning: 'dead reckoning' },
    source: 'Source',
    sliderLabel: 'Time slider (−7 days … +48 h)',
    pastHours: (h) => (h <= -24 && h % 24 === 0 ? `−${Math.abs(h) / 24} d` : `−${Math.abs(h)} h`),
    pastCoverage: (d) =>
      d < 7 ? `History: ${d} days of records (collecting from today)` : `History: ${d} days of records`,
    pastCoverageLoading: 'reading recorded AIS history coverage…',
    pastCoverageUnreachable: 'Recorded AIS history coverage unreachable.',
    replayLoading: 'reading recorded AIS positions…',
    replayUnreachable: 'Recorded AIS history unreachable.',
    replaySummary: (n, atLabel, truncated) =>
      truncated
        ? `${n} recorded ships (${atLabel} ±10 min, capped at 2,000)`
        : `${n} recorded ships (${atLabel} ±10 min)`,
    replayEmpty: (atLabel) => `No recorded AIS positions in this view within ±10 min of ${atLabel}.`,
    weatherHistoryNote: 'Weather history is not kept; the past view shows recorded ships only.',
  },
  el: {
    btn: 'Θαλάσσιο δίδυμο (beta)',
    title: 'Θαλάσσιο δίδυμο: δείτε το μέλλον',
    close: 'Κλείσιμο',
    now: 'Τώρα',
    hours: (h) => `+${h} ώ`,
    notMeasured: 'δεν μετρήθηκε',
    tabFuture: 'Μέλλον',
    tabAccuracy: 'Ακρίβεια',
    loading: 'ανάγνωση μετρήσεων ακρίβειας…',
    unreachable: 'Οι μετρήσεις ακρίβειας δεν είναι διαθέσιμες· δεν εμφανίζεται πρόβλεψη.',
    notYet: 'Καμία μετρημένη πρόβλεψη ακόμη.',
    routeLoading: 'φόρτωση θαλάσσιων διαδρόμων…',
    routeFailed: 'Οι θαλάσσιοι διάδρομοι δεν φορτώθηκαν· η μέθοδος διαδρομής είναι ανενεργή.',
    summary: (p, f) => `${p} πλοία προβλέφθηκαν, ${f} αχνά`,
    fadedWhy: 'Αχνά πλοία: εκτός περιοχών, μη μετρημένη μέθοδος ή παλιό στίγμα AIS.',
    bandNote: 'Ο δακτύλιος είναι το μετρημένο σφάλμα p90 για την περιοχή, τον ορίζοντα και τη μέθοδο.',
    days: (d, r) => `${d} ημέρες μετρήθηκαν (${r} ωριαίες εκτελέσεις)· απαιτούνται τουλάχιστον 7.`,
    colArea: 'Περιοχή · ορίζοντας',
    colModel: 'Μοντέλο p50 / p90',
    colBase: 'Μένει στη θέση p50 / p90',
    methods: { stationary: 'στάσιμο', route: 'διαδρομή', dead_reckoning: 'εκτιμώμενη πορεία' },
    source: 'Πηγή',
    sliderLabel: 'Γραμμή χρόνου (−7 ημέρες … +48 ώ)',
    pastHours: (h) => (h <= -24 && h % 24 === 0 ? `−${Math.abs(h) / 24} ημ` : `−${Math.abs(h)} ώ`),
    pastCoverage: (d) =>
      d < 7 ? `Ιστορικό: καταγραφή ${d} ημερών (συλλέγεται από σήμερα)` : `Ιστορικό: καταγραφή ${d} ημερών`,
    pastCoverageLoading: 'ανάγνωση κάλυψης ιστορικού AIS…',
    pastCoverageUnreachable: 'Η κάλυψη ιστορικού AIS δεν είναι διαθέσιμη.',
    replayLoading: 'ανάγνωση καταγεγραμμένων θέσεων AIS…',
    replayUnreachable: 'Το καταγεγραμμένο ιστορικό AIS δεν είναι διαθέσιμο.',
    replaySummary: (n, atLabel, truncated) =>
      truncated
        ? `${n} καταγεγραμμένα πλοία (${atLabel} ±10 λεπτά, όριο 2.000)`
        : `${n} καταγεγραμμένα πλοία (${atLabel} ±10 λεπτά)`,
    replayEmpty: (atLabel) => `Δεν υπάρχουν καταγεγραμμένες θέσεις AIS σε αυτή την προβολή εντός ±10 λεπτών από ${atLabel}.`,
    weatherHistoryNote: 'Δεν τηρείται ιστορικό καιρού· η προβολή παρελθόντος δείχνει μόνο καταγεγραμμένα πλοία.',
  },
  fr: {
    btn: 'Jumeau marin (bêta)',
    title: 'Jumeau marin : voir le futur',
    close: 'Fermer',
    now: 'Maintenant',
    hours: (h) => `+${h} h`,
    notMeasured: 'non mesuré',
    tabFuture: 'Futur',
    tabAccuracy: 'Précision',
    loading: 'lecture des mesures de précision…',
    unreachable: 'Mesures de précision inaccessibles ; aucune prévision affichée.',
    notYet: 'Aucune prévision mesurée pour l’instant.',
    routeLoading: 'chargement des voies maritimes…',
    routeFailed: 'Voies maritimes non chargées ; la méthode route est désactivée.',
    summary: (p, f) => `${p} navires projetés, ${f} estompés`,
    fadedWhy: 'Navires estompés : hors zones, méthode non mesurée ou position AIS ancienne.',
    bandNote: 'L’anneau est l’erreur p90 mesurée pour cette zone, cet horizon et cette méthode.',
    days: (d, r) => `${d} jours mesurés (${r} exécutions horaires) ; au moins 7 jours requis.`,
    colArea: 'Zone · horizon',
    colModel: 'Modèle p50 / p90',
    colBase: 'Reste sur place p50 / p90',
    methods: { stationary: 'immobile', route: 'route', dead_reckoning: 'estime' },
    source: 'Source',
    sliderLabel: 'Curseur temporel (−7 jours … +48 h)',
    pastHours: (h) => (h <= -24 && h % 24 === 0 ? `−${Math.abs(h) / 24} j` : `−${Math.abs(h)} h`),
    pastCoverage: (d) =>
      d < 7
        ? `Historique : ${d} jours d’enregistrements (collecte à partir d’aujourd’hui)`
        : `Historique : ${d} jours d’enregistrements`,
    pastCoverageLoading: 'lecture de la couverture historique AIS…',
    pastCoverageUnreachable: 'Couverture historique AIS inaccessible.',
    replayLoading: 'lecture des positions AIS enregistrées…',
    replayUnreachable: 'Historique AIS enregistré inaccessible.',
    replaySummary: (n, atLabel, truncated) =>
      truncated
        ? `${n} navires enregistrés (${atLabel} ±10 min, limité à 2 000)`
        : `${n} navires enregistrés (${atLabel} ±10 min)`,
    replayEmpty: (atLabel) => `Aucune position AIS enregistrée dans cette vue à ±10 min de ${atLabel}.`,
    weatherHistoryNote: 'L’historique météo n’est pas conservé ; la vue passée affiche uniquement les navires enregistrés.',
  },
};

function pickLang(locale: string | undefined): Lang {
  const l = (locale ?? 'tr').slice(0, 2).toLowerCase();
  return l === 'en' || l === 'el' || l === 'fr' ? l : 'tr';
}

type AccuracyState =
  | { kind: 'loading' }
  | { kind: 'ok'; data: SeaTwinAccuracy; sourceUrl: string | null }
  | { kind: 'not_yet' }
  | { kind: 'unreachable' };

type RouteCtxState = { kind: 'idle' | 'loading' } | { kind: 'ok'; ctx: ProjectionContext } | { kind: 'failed' };

type CoverageState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'unreachable' }
  | { kind: 'ok'; data: AisHistoryCoverageReply };

type ReplayState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'unreachable' }
  | { kind: 'ok'; data: AisReplayReply };

function setData(map: maplibregl.Map, id: string, data: GeoJSON.FeatureCollection) {
  (map.getSource(id) as maplibregl.GeoJSONSource | undefined)?.setData(data);
}

function ensureLayers(map: maplibregl.Map) {
  for (const id of Object.values(SRC)) if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: EMPTY });
  const add = (spec: maplibregl.LayerSpecification) => {
    if (!map.getLayer(spec.id)) map.addLayer(spec);
  };
  add({ id: 'seatwin-band-fill', type: 'fill', source: SRC.bands, paint: { 'fill-color': '#F59E0B', 'fill-opacity': 0.12 } });
  add({ id: 'seatwin-band-line', type: 'line', source: SRC.bands, paint: { 'line-color': '#FBBF24', 'line-width': 1, 'line-opacity': 0.7 } });
  add({ id: 'seatwin-track', type: 'line', source: SRC.tracks, paint: { 'line-color': '#FDE68A', 'line-width': 1.2, 'line-dasharray': [2, 2], 'line-opacity': 0.8 } });
  add({ id: 'seatwin-faded', type: 'circle', source: SRC.faded, paint: { 'circle-radius': 3, 'circle-color': '#64748B', 'circle-opacity': 0.35 } });
  add({
    id: 'seatwin-point',
    type: 'circle',
    source: SRC.points,
    paint: { 'circle-radius': 4, 'circle-color': '#FBBF24', 'circle-stroke-color': '#1C1917', 'circle-stroke-width': 1 },
  });
  add({
    id: 'seatwin-replay-point',
    type: 'circle',
    source: SRC.replay,
    paint: { 'circle-radius': 4, 'circle-color': '#38BDF8', 'circle-stroke-color': '#0C0A09', 'circle-stroke-width': 1 },
  });
  add({ id: 'seatwin-queue-box', type: 'line', source: SRC.queueBoxes, paint: { 'line-color': '#FBBF24', 'line-width': 1, 'line-dasharray': [3, 2], 'line-opacity': 0.7 } });
  add({
    id: 'seatwin-queue-pulse',
    type: 'circle',
    source: SRC.queueShips,
    paint: { 'circle-radius': 5, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#FBBF24', 'circle-stroke-width': 1.5, 'circle-stroke-opacity': 0.85 },
  });
  add({
    id: 'seatwin-queue-ship',
    type: 'circle',
    source: SRC.queueShips,
    paint: {
      'circle-radius': 3.5,
      'circle-color': ['case', ['get', 'anchored'], '#F59E0B', '#FDE68A'],
      'circle-stroke-color': '#1C1917',
      'circle-stroke-width': 1,
    },
  });
}

export function toFutureVessel(v: LiveAisVesselTarget, nowMs: number): FutureViewVessel {
  const reported = v.reported_at_utc ? Date.parse(v.reported_at_utc) : NaN;
  const fetched = Date.parse(v.fetched_at);
  const reportedAtMs = Number.isFinite(reported)
    ? reported
    : Number.isFinite(fetched)
      ? fetched - (v.age_seconds ?? 0) * 1000
      : nowMs - (v.age_seconds ?? Number.POSITIVE_INFINITY) * 1000;
  return {
    mmsi: v.mmsi || v.id,
    name: v.name,
    lat: v.lat,
    lon: v.lon,
    sogKn: Number.isFinite(v.sog_knots) ? v.sog_knots : null,
    cogDeg: Number.isFinite(v.cog_deg) && v.cog_deg >= 0 && v.cog_deg < 360 ? v.cog_deg : null,
    destination: v.destination || null,
    reportedAtMs,
    navStatus: v.nav_status ?? 0,
  };
}

const fmtNm = (x: number | null) => (x === null ? '—' : `${x < 10 ? x.toFixed(2) : x.toFixed(1)} nm`);

export interface SeaTwinMapControlProps {
  map: maplibregl.Map | null;
  styleVersion: number;
  locale?: string;
  enabled: boolean;
  vessels: readonly LiveAisVesselTarget[];
}

export function SeaTwinMapControl({ map, styleVersion, locale, enabled, vessels }: SeaTwinMapControlProps) {
  const c = COPY[pickLang(locale)];
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('future');
  const [timeOffsetH, setTimeOffsetH] = useState<number>(0);
  const [anchorNowMs, setAnchorNowMs] = useState<number>(() => Date.now());
  const [acc, setAcc] = useState<AccuracyState>({ kind: 'loading' });
  const [routeCtx, setRouteCtx] = useState<RouteCtxState>({ kind: 'idle' });
  const [queue, setQueue] = useState<QueueState>({ kind: 'idle' });
  const [coverage, setCoverage] = useState<CoverageState>({ kind: 'idle' });
  const [replay, setReplay] = useState<ReplayState>({ kind: 'idle' });
  const [viewportTick, setViewportTick] = useState(0);
  const qc = QUEUE_COPY[pickLang(locale)];
  const horizon: SeaTwinHorizon | 0 = timeOffsetH > 0 ? (timeOffsetH as SeaTwinHorizon) : 0;
  const pw = PW_COPY[pickLang(locale)];
  const [ports, setPorts] = useState<SummaryState<CongestionSummary>>({ kind: 'idle' });
  const [windows, setWindows] = useState<SummaryState<WindowsSummary>>({ kind: 'idle' });
  const tw = TWIN_COPY[pickLang(locale)];
  const [twinPort, setTwinPort] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || !open || tab !== 'ports' || ports.kind !== 'idle') return;
    setPorts({ kind: 'loading' });
    void loadSummary<CongestionSummary>('/api/v1/sea-twin/congestion', 'ports').then(setPorts);
  }, [enabled, open, tab, ports.kind]);

  useEffect(() => {
    if (!enabled || !open || tab !== 'windows' || windows.kind !== 'idle') return;
    setWindows({ kind: 'loading' });
    void loadSummary<WindowsSummary>('/api/v1/sea-twin/windows', 'areas').then(setWindows);
  }, [enabled, open, tab, windows.kind]);

  // The queue summary loads the first time its tab is opened.
  useEffect(() => {
    if (!enabled || !open || tab !== 'queue' || queue.kind !== 'idle') return;
    setQueue({ kind: 'loading' });
    void (async () => {
      let next: QueueState;
      try {
        const r = await fetch('/api/v1/sea-twin/queue', { headers: { Accept: 'application/json' } });
        const body = (await r.json().catch(() => null)) as (QueueSummary & { ok?: boolean; error?: string }) | null;
        if (r.ok && body?.ok && Array.isArray(body.areas)) next = { kind: 'ok', data: body };
        else if (body?.error === 'NOT_MEASURED_YET') next = { kind: 'not_yet' };
        else next = { kind: 'unreachable' };
      } catch {
        next = { kind: 'unreachable' };
      }
      setQueue(next);
    })();
  }, [enabled, open, tab, queue.kind]);

  useEffect(() => {
    if (!enabled || !open) return;
    let cancelled = false;
    setAcc({ kind: 'loading' });
    void (async () => {
      let next: AccuracyState;
      try {
        const r = await fetch('/api/v1/sea-twin/accuracy', { headers: { Accept: 'application/json' } });
        const body = (await r.json().catch(() => null)) as (SeaTwinAccuracy & { ok?: boolean; error?: string; source_url?: string }) | null;
        if (r.ok && body?.ok && Array.isArray(body.buckets)) next = { kind: 'ok', data: body, sourceUrl: body.source_url ?? null };
        else if (body?.error === 'NOT_MEASURED_YET') next = { kind: 'not_yet' };
        else next = { kind: 'unreachable' };
      } catch {
        next = { kind: 'unreachable' };
      }
      if (!cancelled) setAcc(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, open]);

  // Prompt 26.3: fetch recorded AIS history coverage when the drawer opens to bound the past slider.
  useEffect(() => {
    if (!enabled || !open) return;
    const ctrl = new AbortController();
    setCoverage({ kind: 'loading' });
    fetchAisHistoryCoverage(fetch, ctrl.signal)
      .then((data) => setCoverage({ kind: 'ok', data }))
      .catch(() => {
        if (!ctrl.signal.aborted) setCoverage({ kind: 'unreachable' });
      });
    return () => {
      ctrl.abort();
    };
  }, [enabled, open]);

  // Re-fetch past AIS replay when the map viewport moves while scrubbing in the past.
  useEffect(() => {
    if (!map || !enabled || !open || timeOffsetH >= 0) return;
    const onMoveEnd = () => setViewportTick((t) => t + 1);
    map.on('moveend', onMoveEnd);
    return () => {
      map.off('moveend', onMoveEnd);
    };
  }, [map, enabled, open, timeOffsetH]);

  // Fetch recorded past positions from D1 when `timeOffsetH < 0`.
  useEffect(() => {
    if (!enabled || !open || timeOffsetH >= 0) {
      setReplay({ kind: 'idle' });
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      setReplay({ kind: 'loading' });
      const b = map?.getBounds?.();
      const bbox: [number, number, number, number] = b
        ? normalizeMapBbox(b.getWest(), b.getSouth(), b.getEast(), b.getNorth())
        : [-180, -85, 180, 85];
      const atUtc = new Date(anchorNowMs + timeOffsetH * 3_600_000).toISOString();
      fetchAisReplay({ bbox, atUtc }, fetch, ctrl.signal)
        .then((data) => setReplay({ kind: 'ok', data }))
        .catch(() => {
          if (!ctrl.signal.aborted) setReplay({ kind: 'unreachable' });
        });
    }, 150);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [map, enabled, open, timeOffsetH, anchorNowMs, viewportTick]);

  // The sea-lane graph and port index load only once a future horizon is picked.
  useEffect(() => {
    if (!enabled || horizon === 0 || routeCtx.kind !== 'idle') return;
    setRouteCtx({ kind: 'loading' });
    loadClientProjectionContext()
      .then((ctx) => setRouteCtx({ kind: 'ok', ctx }))
      .catch(() => setRouteCtx({ kind: 'failed' }));
  }, [enabled, horizon, routeCtx.kind]);

  const offered = useMemo(() => (acc.kind === 'ok' ? offeredHorizons(acc.data) : []), [acc]);

  const sliderBounds = useMemo(
    () => computePastSliderBounds(coverage.kind === 'ok' ? coverage.data : null, offered, anchorNowMs),
    [coverage, offered, anchorNowMs]
  );

  const items = useMemo(() => {
    if (!open || horizon === 0 || acc.kind !== 'ok' || routeCtx.kind === 'idle' || routeCtx.kind === 'loading') return null;
    const now = Date.now();
    const ctx = routeCtx.kind === 'ok' ? routeCtx.ctx : {};
    return projectFleet(vessels.map((v) => toFutureVessel(v, now)), horizon, acc.data, now, ctx);
  }, [open, horizon, acc, routeCtx, vessels]);

  const replayGeo = useMemo(
    () => (open && timeOffsetH < 0 && replay.kind === 'ok' ? replayShipsToGeoJson(replay.data.ships) : EMPTY),
    [open, timeOffsetH, replay]
  );

  // Live queue on the map while the queue tab is open (Track A2 strait queue map view).
  const queueOnMap = enabled && open && tab === 'queue';
  const live = useMemo<LiveQueue | null>(
    () => (queueOnMap ? liveQueue(vessels.map((v) => toFutureVessel(v, Date.now())), Date.now()) : null),
    [queueOnMap, vessels]
  );

  useEffect(() => {
    if (!map || !enabled) return;
    try {
      ensureLayers(map);
      setData(map, SRC.queueShips, live?.ships ?? EMPTY);
      setData(map, SRC.queueBoxes, live?.boxes ?? EMPTY);
    } catch {
      // style may be reloading; the next styleVersion redraws
    }
  }, [map, enabled, styleVersion, live]);

  // The waiting ships pulse, unless the reader asked for reduced motion.
  useEffect(() => {
    if (!map || !live || live.ships.features.length === 0) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    let last = 0;
    const tick = (t: number) => {
      if (t - last > 80) {
        last = t;
        const p = pulseAt(t);
        try {
          if (map.getLayer('seatwin-queue-pulse')) {
            map.setPaintProperty('seatwin-queue-pulse', 'circle-radius', p.radius);
            map.setPaintProperty('seatwin-queue-pulse', 'circle-stroke-opacity', p.opacity);
          }
        } catch {
          // style reloading
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [map, live]);

  useEffect(() => {
    if (!map || !enabled) return;
    try {
      ensureLayers(map);
      const geo = timeOffsetH > 0 && items ? futureViewToGeoJson(items) : null;
      setData(map, SRC.bands, geo?.bands ?? EMPTY);
      setData(map, SRC.tracks, geo?.tracks ?? EMPTY);
      setData(map, SRC.points, geo?.points ?? EMPTY);
      setData(map, SRC.faded, geo?.faded ?? EMPTY);
      setData(map, SRC.replay, replayGeo);
    } catch {
      // style may be reloading; the next styleVersion redraws
    }
  }, [map, enabled, styleVersion, items, timeOffsetH, replayGeo]);

  if (!enabled) return null;

  const projected = items?.filter((i) => i.kind === 'projected').length ?? 0;
  const faded = items ? items.length - projected : 0;

  const tabBtn = (t: Tab, label: string) => (
    <button
      type="button"
      data-testid={`sea-twin-tab-${t}`}
      aria-pressed={tab === t}
      onClick={() => setTab(t)}
      style={{
        background: tab === t ? '#FBBF24' : 'transparent',
        color: tab === t ? '#1C1917' : '#FDE68A',
        border: '1px solid #FBBF24',
        borderRadius: '0px',
        padding: '3px 8px',
        fontSize: '11px',
        fontWeight: 700,
        cursor: 'pointer',
      }}
    >
      {label}
    </button>
  );

  return (
    <div
      data-testid="sea-twin-control"
      style={{ position: 'absolute', right: 12, bottom: 132, zIndex: 12, display: 'flex', flexDirection: 'column-reverse', alignItems: 'flex-end', gap: 6 }}
    >
      <button
        type="button"
        data-testid="sea-twin-toggle"
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => !v);
          setTimeOffsetH(0);
          setAnchorNowMs(Date.now());
        }}
        style={{
          background: open ? '#FBBF24' : 'rgba(0, 0, 0, 0.86)',
          color: open ? '#1C1917' : '#FDE68A',
          border: '1px solid #FBBF24',
          borderRadius: '0px',
          padding: '6px 10px',
          fontSize: '12px',
          fontWeight: 700,
          cursor: 'pointer',
        }}
      >
        {c.btn}
      </button>
      {open && (
        <aside
          data-testid="sea-twin-drawer"
          aria-label={c.title}
          style={{
            width: 360,
            maxHeight: 'min(480px, 60vh)',
            overflowY: 'auto',
            background: 'rgba(12, 10, 6, 0.95)',
            border: '1px solid #FBBF24',
            borderRadius: '0px',
            padding: '10px',
            color: '#F5F5F4',
            fontSize: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
            <strong style={{ color: '#FDE68A' }}>{c.title}</strong>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setTimeOffsetH(0);
              }}
              style={{ background: 'transparent', color: '#D6D3D1', border: '1px solid #57534E', borderRadius: '0px', padding: '2px 6px', fontSize: '11px', cursor: 'pointer' }}
            >
              {c.close}
            </button>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {tabBtn('future', c.tabFuture)}
            {tabBtn('accuracy', c.tabAccuracy)}
            {tabBtn('queue', qc.tab)}
            {tabBtn('ports', pw.tabPorts)}
            {tabBtn('windows', pw.tabWindows)}
            {tabBtn('twin', tw.tab)}
          </div>
          {(tab === 'future' || tab === 'accuracy') && acc.kind === 'loading' && <span style={{ color: '#A8A29E' }}>{c.loading}</span>}
          {(tab === 'future' || tab === 'accuracy') && acc.kind === 'unreachable' && (
            <span data-testid="sea-twin-unreachable" style={{ color: '#FCD34D', fontWeight: 600 }}>
              {c.unreachable}
            </span>
          )}
          {(tab === 'future' || tab === 'accuracy') && acc.kind === 'not_yet' && (
            <span data-testid="sea-twin-not-yet" style={{ color: '#FCD34D', fontWeight: 600 }}>
              {c.notYet}
            </span>
          )}
          {tab === 'future' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {acc.kind === 'ok' && (
                <div role="group" aria-label={c.title} style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {([0, ...SEA_TWIN_HORIZONS_H] as const).map((h) => {
                    const measured = h === 0 || offered.includes(h);
                    const active = timeOffsetH === h;
                    return (
                      <button
                        key={h}
                        type="button"
                        data-testid={`sea-twin-horizon-${h}`}
                        disabled={!measured}
                        aria-pressed={active}
                        title={measured ? undefined : c.notMeasured}
                        onClick={() => setTimeOffsetH(h)}
                        style={{
                          background: active ? '#FBBF24' : 'transparent',
                          color: active ? '#1C1917' : measured ? '#FDE68A' : '#A8A29E',
                          border: `1px solid ${measured ? '#FBBF24' : '#57534E'}`,
                          borderRadius: '0px',
                          padding: '4px 8px',
                          fontSize: '11px',
                          fontWeight: 700,
                          cursor: measured ? 'pointer' : 'not-allowed',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                        }}
                      >
                        <span>{h === 0 ? c.now : c.hours(h)}</span>
                        {!measured && <span style={{ fontSize: '10px', fontWeight: 400 }}>{c.notMeasured}</span>}
                      </button>
                    );
                  })}
                </div>
              )}
              <div
                style={{
                  border: '1px solid #44403C',
                  borderRadius: '0px',
                  padding: '6px 8px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  background: 'rgba(28, 25, 23, 0.72)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', color: '#D6D3D1' }}>
                  <span>{sliderBounds.minOffsetHours < 0 ? c.pastHours(sliderBounds.minOffsetHours) : c.now}</span>
                  <strong
                    data-testid="sea-twin-slider-value"
                    style={{ color: timeOffsetH < 0 ? '#38BDF8' : '#FDE68A' }}
                  >
                    {timeOffsetH < 0 ? c.pastHours(timeOffsetH) : timeOffsetH === 0 ? c.now : c.hours(timeOffsetH)}
                  </strong>
                  <span>{sliderBounds.maxOffsetHours > 0 ? c.hours(sliderBounds.maxOffsetHours) : c.now}</span>
                </div>
                <input
                  type="range"
                  data-testid="sea-twin-time-slider"
                  aria-label={c.sliderLabel}
                  min={sliderBounds.minOffsetHours}
                  max={sliderBounds.maxOffsetHours}
                  step={1}
                  value={Math.max(sliderBounds.minOffsetHours, Math.min(sliderBounds.maxOffsetHours, timeOffsetH))}
                  disabled={sliderBounds.minOffsetHours === 0 && sliderBounds.maxOffsetHours === 0}
                  onChange={(e) =>
                    setTimeOffsetH(snapTimeSliderValue(Number(e.currentTarget.value), sliderBounds, offered))
                  }
                  style={{
                    width: '100%',
                    accentColor: timeOffsetH < 0 ? '#38BDF8' : '#FBBF24',
                    borderRadius: '0px',
                    cursor:
                      sliderBounds.minOffsetHours === 0 && sliderBounds.maxOffsetHours === 0
                        ? 'not-allowed'
                        : 'pointer',
                  }}
                />
                {coverage.kind === 'loading' && (
                  <span style={{ color: '#A8A29E', fontSize: '11px' }}>{c.pastCoverageLoading}</span>
                )}
                {coverage.kind === 'unreachable' && (
                  <span style={{ color: '#FCD34D', fontSize: '11px' }}>{c.pastCoverageUnreachable}</span>
                )}
                {coverage.kind === 'ok' && (
                  <span
                    data-testid="sea-twin-past-coverage"
                    data-recorded-days={sliderBounds.recordedDays}
                    data-first-day={sliderBounds.firstDay ?? ''}
                    style={{ color: '#D6D3D1', fontSize: '11px' }}
                  >
                    {c.pastCoverage(sliderBounds.recordedDays)}
                  </span>
                )}
              </div>
              {timeOffsetH < 0 && (
                <>
                  {replay.kind === 'loading' && <span style={{ color: '#A8A29E' }}>{c.replayLoading}</span>}
                  {replay.kind === 'unreachable' && (
                    <span data-testid="sea-twin-replay-unreachable" style={{ color: '#FCD34D', fontWeight: 600 }}>
                      {c.replayUnreachable}
                    </span>
                  )}
                  {replay.kind === 'ok' && (
                    <span
                      data-testid="sea-twin-replay-summary"
                      data-ships={replay.data.ships.length}
                      data-truncated={replay.data.truncated}
                      style={{ color: '#BAE6FD', fontWeight: 600 }}
                    >
                      {replay.data.ships.length > 0
                        ? c.replaySummary(
                            replay.data.ships.length,
                            `${replay.data.atUtc.slice(0, 16).replace('T', ' ')} UTC`,
                            replay.data.truncated
                          )
                        : c.replayEmpty(`${replay.data.atUtc.slice(0, 16).replace('T', ' ')} UTC`)}
                    </span>
                  )}
                  <span
                    data-testid="sea-twin-weather-history-note"
                    style={{ color: '#A8A29E', fontSize: '11px' }}
                  >
                    {c.weatherHistoryNote}
                  </span>
                </>
              )}
              {acc.kind === 'ok' && timeOffsetH > 0 && routeCtx.kind === 'loading' && (
                <span style={{ color: '#A8A29E' }}>{c.routeLoading}</span>
              )}
              {acc.kind === 'ok' && timeOffsetH > 0 && routeCtx.kind === 'failed' && (
                <span style={{ color: '#FCD34D' }}>{c.routeFailed}</span>
              )}
              {acc.kind === 'ok' && timeOffsetH > 0 && items && (
                <span data-testid="sea-twin-summary" data-projected={projected} data-faded={faded} style={{ color: '#E7E5E4', fontWeight: 600 }}>
                  {c.summary(projected, faded)}
                </span>
              )}
              {acc.kind === 'ok' && timeOffsetH > 0 && items && <span style={{ color: '#A8A29E' }}>{c.bandNote}</span>}
              {acc.kind === 'ok' && timeOffsetH > 0 && items && faded > 0 && (
                <span style={{ color: '#A8A29E' }}>{c.fadedWhy}</span>
              )}
            </div>
          )}
          {acc.kind === 'ok' && tab === 'accuracy' && <AccuracyTable acc={acc.data} c={c} />}
          {tab === 'queue' && <QueuePanel state={queue} qc={qc} c={c} />}
          {tab === 'queue' && live && <LiveQueueList live={live} qc={qc} map={map} />}
          {tab === 'ports' && <PortsPanel state={ports} pw={pw} />}
          {tab === 'windows' && <WindowsPanel state={windows} pw={pw} />}
          {tab === 'twin' && (
            <>
              <span style={{ color: '#D6D3D1' }}>{tw.what}</span>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {PORT_TWINS.map((p) => (
                  <button
                    key={p.unlocode}
                    type="button"
                    data-testid={`port-twin-open-${p.unlocode}`}
                    title={p.name}
                    onClick={() => setTwinPort(p.unlocode)}
                    style={{ background: '#FBBF24', color: '#1C1917', border: '1px solid #FBBF24', borderRadius: '0px', padding: '4px 10px', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                  >
                    {tw.ports[p.unlocode] ?? p.unlocode}
                  </button>
                ))}
              </div>
            </>
          )}
          {acc.kind === 'ok' && (tab === 'future' || tab === 'accuracy') && (
            <span style={{ color: '#A8A29E', fontSize: '11px' }}>
              {`${c.days(acc.data.daysScored ?? scoredDays(acc.data.firstRunAtUtc, Date.now()), acc.data.runs)} ${c.source}: AIS (Digitraffic, AISHub) · ${acc.data.generatedAtUtc.slice(0, 16).replace('T', ' ')} UTC`}
            </span>
          )}
        </aside>
      )}
      {twinPort && (
        <Suspense fallback={null}>
          <PortTwin3DLazy key={twinPort} port={twinPort} locale={locale} accuracy={acc.kind === 'ok' ? acc.data : null} onClose={() => setTwinPort(null)} />
        </Suspense>
      )}
    </div>
  );
}

function AccuracyTable({ acc, c }: { acc: SeaTwinAccuracy; c: (typeof COPY)[Lang] }) {
  const rows = accuracyRows(acc);
  const cell = { padding: '3px 4px', borderBottom: '1px solid #292524', textAlign: 'right' as const, whiteSpace: 'nowrap' as const };
  return (
    <table data-testid="sea-twin-accuracy-table" style={{ borderCollapse: 'collapse', width: '100%', fontSize: '11px' }}>
      <thead>
        <tr style={{ color: '#FDE68A' }}>
          <th style={{ ...cell, textAlign: 'left' }}>{c.colArea}</th>
          <th style={cell}>n</th>
          <th style={cell}>{c.colModel}</th>
          <th style={cell}>{c.colBase}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <FragmentRows key={`${r.area}-${r.horizonH}`} r={r} c={c} cell={cell} />
        ))}
      </tbody>
    </table>
  );
}

function FragmentRows({
  r,
  c,
  cell,
}: {
  r: ReturnType<typeof accuracyRows>[number];
  c: (typeof COPY)[Lang];
  cell: React.CSSProperties;
}) {
  return (
    <>
      <tr data-testid={`sea-twin-acc-${r.area}-${r.horizonH}`} data-measured={r.measured} style={{ color: r.measured ? '#F5F5F4' : '#A8A29E' }}>
        <td style={{ ...cell, textAlign: 'left' }}>{`${r.areaName} · ${c.hours(r.horizonH)}`}</td>
        <td style={cell}>{r.n}</td>
        <td style={cell}>{r.measured ? `${fmtNm(r.p50Nm)} / ${fmtNm(r.p90Nm)}` : c.notMeasured}</td>
        <td style={cell}>{r.measured ? `${fmtNm(r.baselineP50Nm)} / ${fmtNm(r.baselineP90Nm)}` : '—'}</td>
      </tr>
      {r.measured &&
        r.methods.map((m) => {
          const ok = m.n >= 50 && m.p50Nm !== null;
          return (
            <tr key={m.method} style={{ color: ok ? '#D6D3D1' : '#78716C' }}>
              <td style={{ ...cell, textAlign: 'left', paddingLeft: 14 }}>{c.methods[m.method]}</td>
              <td style={cell}>{m.n}</td>
              <td style={cell}>{ok ? `${fmtNm(m.p50Nm)} / ${fmtNm(m.p90Nm)}` : c.notMeasured}</td>
              <td style={cell}>{ok ? `${fmtNm(m.baselineP50Nm)} / ${fmtNm(m.baselineP90Nm)}` : '—'}</td>
            </tr>
          );
        })}
    </>
  );
}

const fmtShips = (x: number | null) => (x === null ? '—' : Number.isInteger(x) ? String(x) : x.toFixed(1));

function QueuePanel({ state, qc, c }: { state: QueueState; qc: (typeof QUEUE_COPY)[Lang]; c: (typeof COPY)[Lang] }) {
  if (state.kind === 'idle' || state.kind === 'loading') return <span style={{ color: '#A8A29E' }}>{qc.loading}</span>;
  if (state.kind === 'unreachable') {
    return (
      <span data-testid="sea-twin-queue-unreachable" style={{ color: '#FCD34D', fontWeight: 600 }}>
        {qc.unreachable}
      </span>
    );
  }
  if (state.kind === 'not_yet') {
    return (
      <span data-testid="sea-twin-queue-not-yet" style={{ color: '#FCD34D', fontWeight: 600 }}>
        {qc.notYet}
      </span>
    );
  }
  const rows = queueRows(state.data);
  const cell = { padding: '3px 4px', borderBottom: '1px solid #292524', textAlign: 'right' as const, whiteSpace: 'nowrap' as const };
  return (
    <>
      <span style={{ color: '#A8A29E', fontSize: '11px' }}>{qc.what}</span>
      <table data-testid="sea-twin-queue-table" style={{ borderCollapse: 'collapse', width: '100%', fontSize: '11px' }}>
        <thead>
          <tr style={{ color: '#FDE68A' }}>
            <th style={{ ...cell, textAlign: 'left' }}>{qc.colArea}</th>
            <th style={cell}>{qc.colNow}</th>
            {QUEUE_HORIZONS_H.map((h) => (
              <th key={h} style={cell}>
                {c.hours(h)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <QueueRows key={r.area} r={r} qc={qc} cell={cell} minSamples={state.data.minSamplesToShow} />
          ))}
        </tbody>
      </table>
      <span style={{ color: '#A8A29E', fontSize: '11px' }}>{qc.bandNote}</span>
      <span style={{ color: '#A8A29E', fontSize: '11px' }}>
        {`${c.source}: AIS (Open Waters) · ${state.data.generatedAtUtc.slice(0, 16).replace('T', ' ')} UTC`}
      </span>
    </>
  );
}

function LiveQueueList({ live, qc, map }: { live: LiveQueue; qc: (typeof QUEUE_COPY)[Lang]; map: maplibregl.Map | null }) {
  return (
    <div data-testid="sea-twin-live-queue" style={{ display: 'flex', flexDirection: 'column', gap: 3, borderTop: '1px solid #292524', paddingTop: 6 }}>
      <strong style={{ color: '#FDE68A', fontSize: '11px' }}>{qc.liveTitle}</strong>
      <span style={{ color: '#A8A29E', fontSize: '11px' }}>{qc.liveWhat}</span>
      {live.areas.map((a) => (
        <div
          key={a.area}
          data-testid={`sea-twin-live-queue-${a.area}`}
          data-count={a.count}
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, fontSize: '11px' }}
        >
          <span>{`${a.areaName}: ${qc.liveCount(a.count, a.anchored)}`}</span>
          <button
            type="button"
            data-testid={`sea-twin-live-queue-show-${a.area}`}
            onClick={() => map?.fitBounds([[a.box[1], a.box[0]], [a.box[3], a.box[2]]], { padding: 40, duration: 800 })}
            style={{ background: 'transparent', color: '#FDE68A', border: '1px solid #FBBF24', borderRadius: '0px', padding: '1px 6px', fontSize: '10px', cursor: 'pointer' }}
          >
            {qc.show}
          </button>
        </div>
      ))}
    </div>
  );
}

function QueueRows({ r, qc, cell, minSamples }: { r: QueueRow; qc: (typeof QUEUE_COPY)[Lang]; cell: React.CSSProperties; minSamples: number }) {
  const wait =
    r.waitsDone7d > 0 && r.waitP50H !== null && r.waitP90H !== null
      ? qc.waitDone(r.waitsDone7d, qc.hoursShort(r.waitP50H), qc.hoursShort(r.waitP90H))
      : qc.waitNone;
  const waitForecast =
    r.waitForecastH !== null && r.waitForecastErrorP50H !== null && r.waitForecastErrorP90H !== null
      ? qc.waitForecast(qc.hoursShort(r.waitForecastH), qc.hoursShort(r.waitForecastErrorP50H), qc.hoursShort(r.waitForecastErrorP90H))
      : r.waitsDone7d > 0
        ? qc.waitForecastNotYet(r.waitForecastScored, 10)
        : null;
  return (
    <>
      <tr data-testid={`sea-twin-queue-${r.area}`} data-count={r.count ?? ''} style={{ color: '#F5F5F4' }}>
        <td style={{ ...cell, textAlign: 'left', whiteSpace: 'normal' }}>{r.areaName}</td>
        <td style={{ ...cell, fontWeight: 700 }}>{r.noCoverage ? '—' : fmtShips(r.count)}</td>
        {r.forecasts.map((f) => (
          <td
            key={f.horizonH}
            data-testid={`sea-twin-queue-${r.area}-${f.horizonH}`}
            data-measured={f.measured}
            style={{ ...cell, color: f.measured ? '#F5F5F4' : '#78716C' }}
          >
            {f.measured ? `${fmtShips(f.predicted)} ± ${fmtShips(f.p50Ships)} / ${fmtShips(f.p90Ships)}` : qc.measuring(f.n, minSamples)}
          </td>
        ))}
      </tr>
      <tr style={{ color: '#A8A29E' }}>
        <td colSpan={2 + QUEUE_HORIZONS_H.length} style={{ ...cell, textAlign: 'left', whiteSpace: 'normal', paddingLeft: 14 }}>
          {r.noCoverage ? qc.noCoverage : [`${qc.colWait}: ${wait}`, waitForecast].filter(Boolean).join(' · ')}
        </td>
      </tr>
    </>
  );
}

function SummaryStatus({ state, pw, testId }: { state: SummaryState<unknown>; pw: (typeof PW_COPY)[Lang]; testId: string }) {
  if (state.kind === 'idle' || state.kind === 'loading') return <span style={{ color: '#A8A29E' }}>{pw.loading}</span>;
  if (state.kind === 'unreachable') {
    return (
      <span data-testid={`${testId}-unreachable`} style={{ color: '#FCD34D', fontWeight: 600 }}>
        {pw.unreachable}
      </span>
    );
  }
  return (
    <span data-testid={`${testId}-not-yet`} style={{ color: '#FCD34D', fontWeight: 600 }}>
      {pw.notYet}
    </span>
  );
}

const pwCell = { padding: '3px 4px', borderBottom: '1px solid #292524', textAlign: 'right' as const, whiteSpace: 'nowrap' as const };

function PortsPanel({ state, pw }: { state: SummaryState<CongestionSummary>; pw: (typeof PW_COPY)[Lang] }) {
  if (state.kind !== 'ok') return <SummaryStatus state={state} pw={pw} testId="sea-twin-ports" />;
  const rows = portRows(state.data);
  return (
    <>
      <span style={{ color: '#A8A29E', fontSize: '11px' }}>{pw.portsWhat}</span>
      {rows.length === 0 ? (
        <span data-testid="sea-twin-ports-none" style={{ color: '#A8A29E' }}>
          {pw.portsNone}
        </span>
      ) : (
        <table data-testid="sea-twin-ports-table" style={{ borderCollapse: 'collapse', width: '100%', fontSize: '11px' }}>
          <thead>
            <tr style={{ color: '#FDE68A' }}>
              <th style={{ ...pwCell, textAlign: 'left' }}>{pw.colPort}</th>
              <th style={pwCell}>{pw.colArrived}</th>
              <th style={pwCell}>{pw.colForecast}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <PortTr key={r.unlocode} r={r} pw={pw} minSamples={state.data.minSamplesToShow} />
            ))}
          </tbody>
        </table>
      )}
      <span style={{ color: '#A8A29E', fontSize: '11px' }}>{`${pw.basis}: AIS (Open Waters) · ${state.data.generatedAtUtc.slice(0, 16).replace('T', ' ')} UTC`}</span>
    </>
  );
}

function PortTr({ r, pw, minSamples }: { r: PortRow; pw: (typeof PW_COPY)[Lang]; minSamples: number }) {
  return (
    <tr data-testid={`sea-twin-port-${r.unlocode}`} data-measured={r.measured} style={{ color: '#F5F5F4' }}>
      <td style={{ ...pwCell, textAlign: 'left', whiteSpace: 'normal' }}>{`${r.name} (${r.unlocode})`}</td>
      <td style={{ ...pwCell, fontWeight: 700 }}>{r.arrivalsLast24h}</td>
      <td style={{ ...pwCell, color: r.measured ? '#F5F5F4' : '#78716C' }}>
        {r.measured ? `${r.forecastNext24h} ± ${fmtShips(r.p50Ships)} / ${fmtShips(r.p90Ships)}` : pw.measuring(r.n, minSamples)}
      </td>
    </tr>
  );
}

function WindowsPanel({ state, pw }: { state: SummaryState<WindowsSummary>; pw: (typeof PW_COPY)[Lang] }) {
  if (state.kind !== 'ok') return <SummaryStatus state={state} pw={pw} testId="sea-twin-windows" />;
  const rows = windowRows(state.data);
  return (
    <>
      <span style={{ color: '#A8A29E', fontSize: '11px' }}>{pw.windowsWhat(state.data.limits.waveHeightM, state.data.limits.windKn)}</span>
      <div data-testid="sea-twin-windows-list" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {rows.map((r) => (
          <WindowItem key={r.area} r={r} pw={pw} minSamples={state.data.minSamplesToShow} />
        ))}
      </div>
      <span style={{ color: '#A8A29E', fontSize: '11px' }}>{pw.limitsNote}</span>
      <span style={{ color: '#A8A29E', fontSize: '11px' }}>{`${pw.basis}: CAELUS sea state · ${state.data.generatedAtUtc.slice(0, 16).replace('T', ' ')} UTC`}</span>
    </>
  );
}

const STATE_COLOR: Record<WindowStateValue, string> = { open: '#86EFAC', closed: '#FCA5A5', unknown: '#A8A29E' };

function WindowItem({ r, pw, minSamples }: { r: WindowRow; pw: (typeof PW_COPY)[Lang]; minSamples: number }) {
  const values = [r.waveHeightM !== null ? `${r.waveHeightM.toFixed(1)} m` : null, r.windKn !== null ? `${r.windKn.toFixed(0)} kn` : null].filter(Boolean).join(' · ');
  return (
    <div data-testid={`sea-twin-window-${r.area}`} data-state={r.stateNow} data-measured-h={r.measuredHorizonH} style={{ borderBottom: '1px solid #292524', paddingBottom: 4 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
        <span style={{ color: '#F5F5F4', fontWeight: 600 }}>{r.areaName}</span>
        <span style={{ color: STATE_COLOR[r.stateNow], fontWeight: 700 }}>{`${pw.now}: ${pw.states[r.stateNow]}`}</span>
      </div>
      <div style={{ color: '#A8A29E', fontSize: '11px' }}>{[r.pointLabel, values].filter(Boolean).join(' · ')}</div>
      <div style={{ color: '#D6D3D1', fontSize: '11px' }}>
        {r.measuredHorizonH === 0
          ? pw.callMeasuring(r.scored, minSamples)
          : r.changes.length
            ? `${pw.nextChanges(r.measuredHorizonH)}: ${r.changes.map((ch) => `${pw.hoursAhead(ch.hoursAhead)} ${pw.states[ch.state]}`).join(', ')}`
            : pw.noChange(r.measuredHorizonH)}
      </div>
      {r.measuredHorizonH > 0 && r.hitRate !== null && (
        <div style={{ color: '#A8A29E', fontSize: '11px' }}>{pw.hitRate(Math.round(r.hitRate * 100), r.windErrP50Kn !== null ? `${r.windErrP50Kn} kn` : '—')}</div>
      )}
    </div>
  );
}
