/**
 * CAELUS — Piyasa Takibi (günlük gazete) ve Boğaz İzleme için istemci veri katmanı.
 *
 * Tüm veri `functions/api/v1/*` uçlarından canlı akar. Ağ yoksa yalnızca son BAŞARILI canlı yanıt,
 * kendi zaman damgasıyla gösterilir; hiçbir yerde sabit/örnek veri üretilmez.
 */

export type GazetteSection = 'mevzuat' | 'piyasa' | 'bogaz' | 'sosyal' | 'sektor';
export type GazetteKind = 'news' | 'market' | 'regulation' | 'official' | 'strait' | 'security' | 'social';

export interface GazetteItem {
  id: string;
  title: string;
  summary: string;
  url: string;
  source: string;
  source_id: string;
  kind: GazetteKind;
  section: GazetteSection;
  lang: 'tr' | 'en';
  published_at: string;
  age_minutes: number;
  image: string | null;
  score: number;
  also_in: string[];
  flags: string[];
}

export interface GazetteSourceStatus {
  id: string;
  name: string;
  kind: GazetteKind;
  ok: boolean;
  count: number;
  ms: number;
  error?: string;
}

export interface GazetteFx {
  base: 'EUR';
  date: string;
  pairs: Array<{ code: string; rate: number; prev: number | null; change_pct: number | null }>;
  source_url: string;
}

export interface GazettePayload {
  ok: boolean;
  fetched_at: string;
  sha256: string;
  edition: { date_iso: string; date_tr: string; weekday_tr: string; issue_no: number };
  sources: GazetteSourceStatus[];
  items: GazetteItem[];
  counts: Record<GazetteSection, number>;
  fx: GazetteFx | null;
}

export type StraitVesselRole = 'transit_forward' | 'transit_backward' | 'anchored_queue' | 'moored_or_other';

export interface StraitWatchVessel {
  mmsi: string;
  imo: string;
  name: string;
  category: string;
  ais_type: number;
  lat: number;
  lon: number;
  sog_knots: number;
  cog_deg: number;
  heading_deg: number;
  length_m: number | null;
  beam_m: number | null;
  draught_m: number | null;
  destination: string;
  eta: string;
  flag: string;
  nav_status: number;
  seen_at: string;
  age_s: number;
  strait_id: string;
  role: StraitVesselRole;
  anchorage_id: string | null;
  source?: string;
  source_url?: string;
  freshness?: 'live' | 'stale';
  stale?: boolean;
  estimated?: boolean;
}

export interface StraitMet {
  wave_height_m: number | null;
  wave_period_s: number | null;
  sea_temp_c: number | null;
  current_kn: number | null;
  wind_kn: number | null;
  wind_dir_deg: number | null;
  visibility_m: number | null;
}

export interface DeclaredBoundVessel {
  mmsi: string;
  name: string;
  destination: string;
  category: string;
  distance_nm: number;
  sog_knots: number;
  eta: string;
  age_s: number;
}

export interface StraitWatchSummary {
  id: string;
  name: string;
  treaty: string;
  min_width_nm: number;
  min_depth_m: number;
  pilotage_mandatory: boolean;
  forward_label: string;
  backward_label: string;
  region_bbox: [number, number, number, number];
  centerline: Array<[number, number]>;
  anchorages: Array<{ id: string; label: string; side: string; center: [number, number]; radius_nm: number; waiting: number }>;
  in_transit: number;
  transit_forward: number;
  transit_backward: number;
  queue_total: number;
  avg_transit_sog_knots: number | null;
  largest_loa_m: number | null;
  deepest_draught_m: number | null;
  by_category: Record<string, number>;
  risk_level: 'normal' | 'elevated' | 'high';
  risk_reasons: string[];
  weather: StraitMet;
  ais_ok: boolean;
  newest_report_age_s: number | null;
  source_url: string;
  declared_bound: DeclaredBoundVessel[];
  declared_bound_total: number;
  coverage: 'strait' | 'region_only' | 'none';
}

export interface StraitWatchPayload {
  ok: boolean;
  mode: 'CANLI AIS' | 'ÇEVRİMDIŞI';
  fetched_at: string;
  sha256: string;
  coverage_note: string;
  sources?: Array<{ id: string; url: string; count: number; newestUtc: string | null }>;
  straits: StraitWatchSummary[];
  vessels: StraitWatchVessel[];
}

export interface LoadResult<T> {
  data: T | null;
  /** true ise ağ yanıtı alınamadı ve gösterilen veri son başarılı canlı yanıttır. */
  fromCache: boolean;
  /** Gösterilen verinin alındığı an (ISO). */
  asOf: string | null;
  error: string | null;
}

const CACHE_PREFIX = 'caelus_live_cache_v1:';

function readCache<T>(key: string): { data: T; savedAt: string } | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { data: T; savedAt: string };
    return parsed && parsed.data && typeof parsed.savedAt === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

function writeCache<T>(key: string, data: T, savedAt: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ data, savedAt }));
  } catch {
    // depolama dolu olabilir; önbellek isteğe bağlıdır
  }
}

async function loadLive<T extends { ok: boolean; fetched_at: string }>(
  path: string,
  cacheKey: string,
  timeoutMs: number
): Promise<LoadResult<T>> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(path, { signal: ctl.signal, headers: { Accept: 'application/json' } });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || !type.includes('json')) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as T;
    if (!data.ok) throw new Error('kaynak boş döndü');
    writeCache(cacheKey, data, data.fetched_at);
    return { data, fromCache: false, asOf: data.fetched_at, error: null };
  } catch (e) {
    const cached = readCache<T>(cacheKey);
    const error = e instanceof Error ? e.message : 'bağlantı hatası';
    if (cached) return { data: cached.data, fromCache: true, asOf: cached.savedAt, error };
    return { data: null, fromCache: false, asOf: null, error };
  } finally {
    clearTimeout(timer);
  }
}

function peek<T>(cacheKey: string): LoadResult<T> | null {
  const cached = readCache<T>(cacheKey);
  return cached ? { data: cached.data, fromCache: true, asOf: cached.savedAt, error: null } : null;
}

/** Ağ yanıtı beklenirken gösterilecek son gerçek canlı kayıt (varsa). */
export function peekGazette(): LoadResult<GazettePayload> | null {
  return peek<GazettePayload>('gazette');
}

export function peekStraitWatch(): LoadResult<StraitWatchPayload> | null {
  return peek<StraitWatchPayload>('strait-watch');
}

export function loadGazette(): Promise<LoadResult<GazettePayload>> {
  return loadLive<GazettePayload>('/api/v1/market/gazette', 'gazette', 30000);
}

export function loadStraitWatch(): Promise<LoadResult<StraitWatchPayload>> {
  return loadLive<StraitWatchPayload>('/api/v1/traffic/strait-watch', 'strait-watch', 40000);
}

/* --------------------------------- biçimleme -------------------------------- */

export function formatAge(minutes: number, units: { min: string; hour: string; day: string; now: string }): string {
  if (minutes < 2) return units.now;
  if (minutes < 60) return `${minutes} ${units.min}`;
  if (minutes < 60 * 48) return `${Math.round(minutes / 60)} ${units.hour}`;
  return `${Math.round(minutes / 1440)} ${units.day}`;
}

export function formatAgeSeconds(seconds: number | null, units: { sec: string; min: string; none: string }): string {
  if (seconds === null) return units.none;
  if (seconds < 90) return `${seconds} ${units.sec}`;
  return `${Math.round(seconds / 60)} ${units.min}`;
}

/* ------------------------------- sesli bülten ------------------------------- */

export type SpeechLang = 'tr-TR' | 'en-US' | 'el-GR' | 'fr-FR';

/** Arayüz dilinin konuşma ve tarih biçimi etiketleri. */
export function speechLangFor(locale: string): SpeechLang {
  return locale === 'tr' ? 'tr-TR' : locale === 'el' ? 'el-GR' : locale === 'fr' ? 'fr-FR' : 'en-US';
}

export function dateLocaleFor(locale: string): string {
  return locale === 'tr' ? 'tr-TR' : locale === 'el' ? 'el-GR' : locale === 'fr' ? 'fr-FR' : 'en-GB';
}

export interface BulletinSegment {
  id: string;
  text: string;
  lang: SpeechLang;
  /** Gazete öğesi kimliği; giriş/kapanış parçalarında boştur. */
  itemId: string | null;
}

export interface BulletinLabels {
  /** Giriş ve kapanış cümlelerinin dili (arayüz dili). */
  chromeLang: SpeechLang;
  intro: string;
  sectionTitles: Record<GazetteSection, string>;
  sourcePrefix: string;
  outro: string;
}

export function buildBulletin(
  edition: GazettePayload['edition'],
  items: GazetteItem[],
  labels: BulletinLabels,
  max = 8,
  dateLabel = `${edition.date_tr} ${edition.weekday_tr}`
): BulletinSegment[] {
  const picked = items.slice(0, max);
  const segs: BulletinSegment[] = [
    {
      id: 'intro',
      text: labels.intro.replace('{{date}}', dateLabel).replace('{{count}}', String(picked.length)),
      lang: labels.chromeLang,
      itemId: null,
    },
  ];
  for (const it of picked) {
    const clean = it.title.replace(/\s+/g, ' ').trim();
    segs.push({
      id: it.id,
      text: `${labels.sectionTitles[it.section]}. ${clean}. ${labels.sourcePrefix} ${it.source}.`,
      lang: it.lang === 'tr' ? 'tr-TR' : 'en-US',
      itemId: it.id,
    });
  }
  segs.push({ id: 'outro', text: labels.outro, lang: labels.chromeLang, itemId: null });
  return segs;
}

export interface BulletinState {
  status: 'idle' | 'playing' | 'paused';
  index: number;
  supported: boolean;
  voiceName: string | null;
}

export interface BulletinPlayer {
  play(from?: number): void;
  pause(): void;
  resume(): void;
  stop(): void;
  next(): void;
  prev(): void;
  setRate(rate: number): void;
  dispose(): void;
}

function pickVoice(voices: SpeechSynthesisVoice[], lang: string): SpeechSynthesisVoice | null {
  const base = lang.slice(0, 2).toLowerCase();
  const matches = voices.filter((v) => v.lang.toLowerCase().startsWith(base));
  if (matches.length === 0) return null;
  const score = (v: SpeechSynthesisVoice) =>
    (/online|natural|neural/i.test(v.name) ? 4 : 0) + (v.lang.toLowerCase() === lang.toLowerCase() ? 2 : 0) + (v.localService ? 0 : 1);
  return [...matches].sort((a, b) => score(b) - score(a))[0];
}

/** Tarayıcının yerleşik konuşma motoruyla (Web Speech API) çalışan sesli bülten; ağ/anahtar gerektirmez. */
export function createBulletinPlayer(
  segments: BulletinSegment[],
  onState: (s: BulletinState) => void
): BulletinPlayer {
  const synth: SpeechSynthesis | null = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
  let index = 0;
  let status: BulletinState['status'] = 'idle';
  let rate = 1;
  let voiceName: string | null = null;
  let token = 0;
  let speakTimer: ReturnType<typeof setTimeout> | null = null;

  const clearPendingSpeak = () => {
    if (speakTimer !== null) {
      clearTimeout(speakTimer);
      speakTimer = null;
    }
  };

  const emit = () => onState({ status, index, supported: Boolean(synth), voiceName });

  const speak = (i: number) => {
    if (!synth) return;
    clearPendingSpeak();
    if (i >= segments.length) {
      status = 'idle';
      index = 0;
      emit();
      return;
    }
    const myToken = ++token;
    index = i;
    status = 'playing';
    const seg = segments[i];
    const u = new SpeechSynthesisUtterance(seg.text);
    u.lang = seg.lang;
    u.rate = rate;
    const voice = pickVoice(synth.getVoices(), seg.lang);
    if (voice) {
      u.voice = voice;
      voiceName = voice.name;
    }
    u.onend = () => {
      if (myToken !== token || status !== 'playing') return;
      speak(i + 1);
    };
    u.onerror = () => {
      if (myToken !== token) return;
      status = 'idle';
      emit();
    };
    const wasBusy = Boolean(synth.speaking || synth.pending);
    if (wasBusy) {
      synth.cancel();
      speakTimer = setTimeout(() => {
        speakTimer = null;
        if (myToken !== token || status !== 'playing') return;
        synth.speak(u);
      }, 40);
    } else {
      synth.speak(u);
    }
    emit();
  };

  return {
    play(from = 0) {
      speak(Math.max(0, Math.min(from, segments.length - 1)));
    },
    pause() {
      if (!synth || status !== 'playing') return;
      synth.pause();
      status = 'paused';
      emit();
    },
    resume() {
      if (!synth || status !== 'paused') return;
      synth.resume();
      status = 'playing';
      emit();
    },
    stop() {
      token += 1;
      clearPendingSpeak();
      synth?.cancel();
      status = 'idle';
      index = 0;
      emit();
    },
    next() {
      speak(Math.min(index + 1, segments.length - 1));
    },
    prev() {
      speak(Math.max(index - 1, 0));
    },
    setRate(r) {
      rate = r;
      if (status === 'playing') speak(index);
    },
    dispose() {
      token += 1;
      clearPendingSpeak();
      if (synth?.speaking || synth?.pending) {
        synth.cancel();
      }
    },
  };
}

/** Boğaz adı arayüz diliyle gösterilir; kaynak veri Türkçe adı taşır. */
export function straitDisplayName(s: { id: string; name: string }, locale: string): string {
  if (locale === 'tr') return s.name;
  const names: Record<string, Record<string, string>> = {
    istanbul: { el: 'Βόσπορος', fr: 'Bosphore', en: 'Bosphorus' },
    canakkale: { el: 'Δαρδανέλια', fr: 'Dardanelles', en: 'Dardanelles' },
  };
  return names[s.id]?.[locale === 'el' || locale === 'fr' ? locale : 'en'] ?? s.name;
}

export function straitTreatyLabel(s: { treaty: string }, locale: string): string {
  if (locale === 'tr') return s.treaty;
  const montreux = locale === 'el' ? 'Σύμβαση του Μοντρέ' : locale === 'fr' ? 'Convention de Montreux' : 'Montreux Convention';
  const vts = locale === 'el' ? 'VTS στενών KEGM' : locale === 'fr' ? 'VTS des détroits KEGM' : 'KEGM strait VTS';
  return s.treaty.replace('Montrö Boğazlar Sözleşmesi', montreux).replace('KEGM Boğaz VTS', vts);
}

const STRAIT_TEXT_RULES: Record<'en' | 'el' | 'fr', Array<[RegExp, string]>> = {
  en: [
    [/(\d+) gemi demirde bekliyor/g, '$1 ships waiting at anchor'],
    [/Rüzgâr ([\d.,]+) kn/g, 'Wind $1 kn'],
    [/Görüş ([\d.,]+) m/g, 'Visibility $1 m'],
    [/Dalga ([\d.,]+) m/g, 'Waves $1 m'],
    [/Karadeniz yönü/g, 'Black Sea-bound'],
    [/Marmara yönü/g, 'Marmara-bound'],
    [/Ege yönü/g, 'Aegean-bound'],
    [/Karadeniz demirleme/g, 'Black Sea anchorage'],
    [/Marmara demirleme/g, 'Marmara anchorage'],
    [/Ege demirleme/g, 'Aegean anchorage'],
  ],
  el: [
    [/(\d+) gemi demirde bekliyor/g, '$1 πλοία σε αναμονή στο αγκυροβόλιο'],
    [/Rüzgâr ([\d.,]+) kn/g, 'Άνεμος $1 kn'],
    [/Görüş ([\d.,]+) m/g, 'Ορατότητα $1 m'],
    [/Dalga ([\d.,]+) m/g, 'Κύματα $1 m'],
    [/Karadeniz yönü/g, 'Προς Εύξεινο Πόντο'],
    [/Marmara yönü/g, 'Προς Προποντίδα'],
    [/Ege yönü/g, 'Προς Αιγαίο'],
    [/Karadeniz demirleme/g, 'Αγκυροβόλιο Εύξεινου Πόντου'],
    [/Marmara demirleme/g, 'Αγκυροβόλιο Προποντίδας'],
    [/Ege demirleme/g, 'Αγκυροβόλιο Αιγαίου'],
  ],
  fr: [
    [/(\d+) gemi demirde bekliyor/g, '$1 navires en attente au mouillage'],
    [/Rüzgâr ([\d.,]+) kn/g, 'Vent $1 kn'],
    [/Görüş ([\d.,]+) m/g, 'Visibilité $1 m'],
    [/Dalga ([\d.,]+) m/g, 'Vagues $1 m'],
    [/Karadeniz yönü/g, 'Vers la mer Noire'],
    [/Marmara yönü/g, 'Vers Marmara'],
    [/Ege yönü/g, 'Vers la mer Égée'],
    [/Karadeniz demirleme/g, 'Mouillage mer Noire'],
    [/Marmara demirleme/g, 'Mouillage Marmara'],
    [/Ege demirleme/g, 'Mouillage mer Égée'],
  ],
};

/** Kaynak veri Türkçe yön, demirleme ve uyarı metni taşır; arayüz diline çevirir. */
export function localizeStraitText(text: string, locale: string): string {
  if (locale === 'tr') return text;
  const rules = STRAIT_TEXT_RULES[locale === 'el' || locale === 'fr' ? locale : 'en'];
  return rules.reduce((out, [re, to]) => out.replace(re, to), text);
}
