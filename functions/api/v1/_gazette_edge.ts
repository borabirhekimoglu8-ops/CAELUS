/**
 * CAELUS Gazete — günlük canlı denizcilik gazetesinin kaynak toplayıcısı.
 *
 * Yalnızca yayıncıların sendikasyon için sunduğu RSS/Atom uçları ve resmî JSON API'ler kullanılır
 * (CAPTCHA/WAF aşılmaz, sayfa kazıma yapılmaz). Her kaynak bağımsız çekilir; biri düşerse diğerleri
 * akmaya devam eder ve kaynak durumu çıktıda raporlanır. Metin yeniden yayımlanmaz: başlık, kısa
 * özet ve kaynağa bağlantı verilir.
 */

import { CAELUS_EDGE_UA, sha256Hex } from './_live_maritime_edge';

export type GazetteKind = 'news' | 'market' | 'regulation' | 'official' | 'strait' | 'security' | 'social';
export type GazetteSection = 'mevzuat' | 'piyasa' | 'bogaz' | 'sosyal' | 'sektor';
export type GazetteFeedScope = 'global' | 'regional';

interface FeedDef {
  id: string;
  name: string;
  kind: GazetteKind;
  scope: GazetteFeedScope;
  lang: 'tr' | 'en';
  url: string;
  type: 'rss' | 'federalregister';
  weight: number;
}

const gn = (q: string, lang: 'tr' | 'en') =>
  lang === 'tr'
    ? `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=tr&gl=TR&ceid=TR:tr`
    : `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`;

export const GAZETTE_FEEDS: readonly FeedDef[] = [
  { id: 'gcaptain', name: 'gCaptain', kind: 'news', scope: 'global', lang: 'en', url: 'https://gcaptain.com/feed/', type: 'rss', weight: 1 },
  { id: 'splash247', name: 'Splash247', kind: 'news', scope: 'global', lang: 'en', url: 'https://splash247.com/feed/', type: 'rss', weight: 1 },
  { id: 'hellenic', name: 'Hellenic Shipping News', kind: 'market', scope: 'global', lang: 'en', url: 'https://www.hellenicshippingnews.com/feed/', type: 'rss', weight: 1 },
  { id: 'seatrade', name: 'Seatrade Maritime', kind: 'news', scope: 'global', lang: 'en', url: 'https://www.seatrade-maritime.com/rss.xml', type: 'rss', weight: 1 },
  { id: 'shiptech', name: 'Ship Technology', kind: 'news', scope: 'global', lang: 'en', url: 'https://www.ship-technology.com/feed/', type: 'rss', weight: 0.9 },
  { id: 'marinelink', name: 'MarineLink', kind: 'news', scope: 'global', lang: 'en', url: 'https://www.marinelink.com/rss', type: 'rss', weight: 0.9 },
  { id: 'cyprus', name: 'Maritime Cyprus', kind: 'news', scope: 'regional', lang: 'en', url: 'https://maritimecyprus.com/feed/', type: 'rss', weight: 0.8 },
  { id: 'gn-mevzuat', name: 'Resmî Gazete ve mevzuat', kind: 'regulation', scope: 'regional', lang: 'tr', url: gn('denizcilik (yönetmelik OR tebliğ OR "Resmi Gazete" OR karar) when:7d', 'tr'), type: 'rss', weight: 0.9 },
  { id: 'gn-kegm', name: 'Kıyı Emniyeti duyuruları', kind: 'official', scope: 'regional', lang: 'tr', url: gn('"Kıyı Emniyeti Genel Müdürlüğü" OR "Ulaştırma ve Altyapı Bakanlığı" denizcilik duyuru when:7d', 'tr'), type: 'rss', weight: 0.9 },
  { id: 'gn-bogaz', name: 'Boğaz haberleri', kind: 'strait', scope: 'regional', lang: 'tr', url: gn('(İstanbul Boğazı OR Çanakkale Boğazı) gemi geçiş when:3d', 'tr'), type: 'rss', weight: 0.9 },
  { id: 'gn-piyasa-tr', name: 'Denizcilik piyasası', kind: 'market', scope: 'regional', lang: 'tr', url: gn('(armatör OR navlun OR denizcilik OR gemi) piyasa when:3d', 'tr'), type: 'rss', weight: 0.85 },
  { id: 'gn-imo', name: 'IMO ve AB düzenlemeleri', kind: 'regulation', scope: 'global', lang: 'en', url: gn('(IMO OR MEPC OR "EU ETS" OR FuelEU) shipping regulation when:7d', 'en'), type: 'rss', weight: 1.1 },
  { id: 'gn-security', name: 'Deniz güvenliği', kind: 'security', scope: 'global', lang: 'en', url: gn('(Red Sea OR Hormuz OR Black Sea OR Bosphorus) shipping (attack OR disruption OR closure OR sanctions) when:2d', 'en'), type: 'rss', weight: 1.1 },
  { id: 'gn-freight', name: 'Navlun ve kuru yük', kind: 'market', scope: 'global', lang: 'en', url: gn('(Baltic Dry Index OR freight rates OR tanker rates OR container rates) when:3d', 'en'), type: 'rss', weight: 1 },
  { id: 'mstd-shipping', name: 'Mastodon #shipping', kind: 'social', scope: 'global', lang: 'en', url: 'https://mastodon.social/tags/shipping.rss', type: 'rss', weight: 0.6 },
  { id: 'mstd-maritime', name: 'Mastodon #maritime', kind: 'social', scope: 'global', lang: 'en', url: 'https://mastodon.social/tags/maritime.rss', type: 'rss', weight: 0.6 },
  {
    id: 'fedreg',
    name: 'Federal Register (ABD Sahil Güvenlik)',
    kind: 'official',
    scope: 'regional',
    lang: 'en',
    url: 'https://www.federalregister.gov/api/v1/documents.json?per_page=12&order=newest&conditions[agencies][]=coast-guard&fields[]=title&fields[]=abstract&fields[]=html_url&fields[]=publication_date&fields[]=type',
    type: 'federalregister',
    weight: 0.9,
  },
];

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
  pending?: boolean;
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
  data_status: 'CANLI' | 'VERİ YOK';
  fetched_at: string;
  generated_at: string;
  stale: boolean;
  age_seconds: number;
  sources_pending: string[];
  last_live_cache: string | null;
  sha256: string;
  edition: { date_iso: string; date_tr: string; weekday_tr: string; issue_no: number };
  sources: GazetteSourceStatus[];
  items: GazetteItem[];
  counts: Record<GazetteSection, number>;
  fx: GazetteFx | null;
}

export interface GazetteBuildOptions {
  /** Per-source HTTP timeout ceiling (ms). Defaults to 4500 ms. */
  perSourceTimeoutMs?: number;
  /** Overall cold first-content deadline (ms); slower sources are reported in `sources_pending`. Defaults to 2200 ms. */
  deadlineMs?: number;
  /** Custom fetch implementation for unit tests. */
  fetchImpl?: typeof fetch;
  /** Custom clock timestamp in ms for deterministic tests. */
  nowMs?: number;
}

interface RawEntry {
  title: string;
  summary: string;
  url: string;
  published: number;
  image: string | null;
  publisher?: string;
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
  ndash: '–',
  mdash: '—',
  hellip: '…',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, g: string) => {
    if (g[0] === '#') {
      const code = g[1].toLowerCase() === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[g.toLowerCase()] ?? m;
  });
}

export function stripHtml(s: string): string {
  return decodeEntities(
    s
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>|<\/p>|<\/li>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function tag(block: string, name: string): string {
  const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, 'i');
  const m = re.exec(block);
  return m ? m[1] : '';
}

function attr(block: string, tagName: string, attrName: string): string {
  const re = new RegExp(`<${tagName}\\b[^>]*?\\s${attrName}\\s*=\\s*["']([^"']+)["']`, 'i');
  const m = re.exec(block);
  return m ? decodeEntities(m[1]) : '';
}

function firstImage(block: string): string | null {
  const cands = [
    attr(block, 'media:content', 'url'),
    attr(block, 'media:thumbnail', 'url'),
    /<enclosure\b[^>]*type=["']image\/[^"']+["'][^>]*>/i.test(block) ? attr(block, 'enclosure', 'url') : '',
    (() => {
      const m = /<img\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']/i.exec(decodeEntities(block));
      return m ? m[1] : '';
    })(),
  ];
  for (const c of cands) {
    if (c && /^https:\/\//i.test(c) && !/\.(svg|gif)(\?|$)/i.test(c) && !/1x1|pixel|spacer|logo/i.test(c)) return c;
  }
  return null;
}

export function parseFeedXml(xml: string, maxItems = 30): RawEntry[] {
  const out: RawEntry[] = [];
  const isAtom = /<feed[\s>]/i.test(xml) && !/<rss[\s>]/i.test(xml);
  const re = isAtom ? /<entry[\s>][\s\S]*?<\/entry>/gi : /<item[\s>][\s\S]*?<\/item>/gi;
  const blocks = xml.match(re) ?? [];
  for (const b of blocks) {
    let title = stripHtml(tag(b, 'title'));
    const bodyText = stripHtml(tag(b, 'description') || tag(b, 'summary') || tag(b, 'content:encoded') || tag(b, 'content'));
    // Mastodon gibi başlıksız akışlarda gönderinin ilk cümlesi başlık olur.
    if (!title && bodyText) title = bodyText.length > 120 ? `${bodyText.slice(0, 117).replace(/\s+\S*$/, '')}…` : bodyText;
    if (!title) continue;
    let url = '';
    if (isAtom) url = attr(b, 'link', 'href');
    else url = stripHtml(tag(b, 'link')) || stripHtml(tag(b, 'guid'));
    if (!/^https?:\/\//i.test(url)) continue;
    const rawSummary = tag(b, 'description') || tag(b, 'summary') || tag(b, 'content:encoded') || tag(b, 'content');
    let summary = stripHtml(rawSummary);
    const dateStr = tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date');
    const ts = Date.parse(stripHtml(dateStr));
    const publisher = stripHtml(tag(b, 'source'));
    // Google Haberler özetleri başlık tekrarı + ilgili bağlantı listesidir; kullanışsız olduğundan atılır.
    if (/news\.google\.com/i.test(url)) summary = '';
    if (summary.length > 320) summary = `${summary.slice(0, 317).replace(/\s+\S*$/, '')}…`;
    out.push({
      title: publisher && title.endsWith(` - ${publisher}`) ? title.slice(0, -(publisher.length + 3)) : title,
      summary,
      url,
      published: Number.isFinite(ts) ? ts : Date.now(),
      image: firstImage(b),
      publisher: publisher || undefined,
    });
    if (out.length >= maxItems) break;
  }
  return out;
}

async function fetchText(
  url: string,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch,
  externalSignal?: AbortSignal
): Promise<string> {
  const ctl = new AbortController();
  const onExternalAbort = () => ctl.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      ctl.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      signal: ctl.signal,
      headers: {
        'User-Agent': CAELUS_EDGE_UA,
        Accept: 'application/rss+xml, application/atom+xml, application/xml, application/json;q=0.9, */*;q=0.5',
      },
      redirect: 'follow',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

interface FedRegDoc {
  title?: string;
  abstract?: string | null;
  html_url?: string;
  publication_date?: string;
  type?: string;
}

interface FeedFetchOutcome {
  entries: RawEntry[];
  status: GazetteSourceStatus;
  pending: boolean;
}

async function fetchFeed(
  def: FeedDef,
  perSourceTimeoutMs: number,
  deadlineMs: number,
  fetchImpl: typeof fetch
): Promise<FeedFetchOutcome> {
  const t0 = Date.now();
  const effectiveTimeout = Math.max(100, Math.min(perSourceTimeoutMs, deadlineMs));
  const deadlineCtl = new AbortController();
  let timedOutByDeadline = false;
  const deadlineTimer = setTimeout(() => {
    timedOutByDeadline = true;
    deadlineCtl.abort();
  }, effectiveTimeout);

  try {
    const text = await fetchText(def.url, effectiveTimeout, fetchImpl, deadlineCtl.signal);
    let entries: RawEntry[];
    if (def.type === 'federalregister') {
      const j = JSON.parse(text) as { results?: FedRegDoc[] };
      entries = (j.results ?? [])
        .filter((d) => d.title && d.html_url)
        .map((d) => ({
          title: d.title as string,
          summary: stripHtml(d.abstract ?? '').slice(0, 320),
          url: d.html_url as string,
          published: Date.parse(`${d.publication_date}T12:00:00Z`) || Date.now(),
          image: null,
          publisher: d.type ? `ABD Federal Register · ${d.type}` : undefined,
        }));
    } else {
      entries = parseFeedXml(text, 30);
    }
    return {
      entries,
      pending: false,
      status: { id: def.id, name: def.name, kind: def.kind, ok: entries.length > 0, count: entries.length, ms: Date.now() - t0 },
    };
  } catch (e) {
    const isAbort =
      timedOutByDeadline ||
      (e instanceof Error && (e.name === 'AbortError' || /abort|timeout/i.test(e.message)));
    return {
      entries: [],
      pending: isAbort,
      status: {
        id: def.id,
        name: def.name,
        kind: def.kind,
        ok: false,
        count: 0,
        ms: Date.now() - t0,
        ...(isAbort ? { pending: true } : {}),
        error: isAbort ? 'deadline_exceeded' : e instanceof Error ? e.message.slice(0, 80) : 'hata',
      },
    };
  } finally {
    clearTimeout(deadlineTimer);
  }
}

/* ------------------------------ sınıflandırma ------------------------------ */

const norm = (s: string) =>
  s
    .toLocaleLowerCase('tr')
    .replace(/[’'`´]/g, '')
    .replace(/ı/g, 'i')
    .replace(/[âä]/g, 'a')
    .replace(/[ö]/g, 'o')
    .replace(/[ü]/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g');

const RE_REG =
  /(regulation|directive|amendment|resolution|mepc|msc |solas|marpol|imo |eu ets|fueleu|sanction|ban |circular|rulemaking|final rule|proposed rule|notice|yonetmelik|teblig|resmi gazete|karar|mevzuat|kanun|genelge|duyuru|tarife|yaptirim)/;
const RE_MARKET =
  /(freight|rates?\b|baltic dry|baltic exchange|bdi|charter|tanker market|container rates|orderbook|newbuild|scrap|bunker|demurrage|earnings|price|navlun|piyasa|armator|kiralama|fiyat|yakit|ihracat|ithalat|tonaj|vessel sales|secondhand)/;
const RE_STRAIT =
  /(bosphorus|bosporus|dardanelles|istanbul strait|canakkale|bogaz|montreux|montro|strait of|suez|panama canal|hormuz|bab el|red sea|kizildeniz|black sea|karadeniz|transit|convoy)/;
const RE_ALERT =
  /(attack|missile|drone|explosion|collision|grounding|aground|sinks|sunk|fire|piracy|hijack|spill|casualty|closure|closed|suspend|strike|blockade|saldiri|carpisma|karaya|yangin|batti|kapandi|grev|ablukasi|korsan)/;

function sectionFor(kind: GazetteKind, text: string): GazetteSection {
  if (kind === 'social') return 'sosyal';
  if (kind === 'regulation' || kind === 'official') return RE_STRAIT.test(text) ? 'bogaz' : 'mevzuat';
  if (kind === 'strait' || kind === 'security') return 'bogaz';
  if (RE_REG.test(text)) return 'mevzuat';
  if (RE_STRAIT.test(text)) return 'bogaz';
  if (kind === 'market' || RE_MARKET.test(text)) return 'piyasa';
  return 'sektor';
}

const IMAGE_HOST_SUFFIXES = [
  'gcaptain.com',
  'splash247.com',
  'hellenicshippingnews.com',
  'seatrade-maritime.com',
  'ship-technology.com',
  'marinelink.com',
  'maritimecyprus.com',
  'wp.com',
  'wordpress.com',
  'mastodon.social',
  'masto.host',
  'verdict.co.uk',
  'cloudfront.net',
];

export function isAllowedImageHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return IMAGE_HOST_SUFFIXES.some((s) => h === s || h.endsWith(`.${s}`));
}

function proxiedImage(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || !isAllowedImageHost(u.hostname)) return null;
    return `/api/v1/market/img?u=${encodeURIComponent(raw)}`;
  } catch {
    return null;
  }
}

function tokens(title: string): Set<string> {
  return new Set(
    norm(title)
      .replace(/[^a-z0-9 ]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 3)
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter += 1;
  return inter / (a.size + b.size - inter);
}

function scoreItem(def: FeedDef, e: RawEntry, section: GazetteSection, text: string, now: number): { score: number; flags: string[] } {
  const ageH = Math.max(0, (now - e.published) / 3_600_000);
  let s = 100 * Math.exp(-ageH / 20) * def.weight;
  const flags: string[] = [];
  if (RE_ALERT.test(text)) {
    s += 22;
    flags.push('uyarı');
  }
  if (section === 'mevzuat') s += 14;
  if (def.kind === 'official') {
    s += 12;
    flags.push('resmî');
  }
  if (e.image) s += 6;
  if (ageH > 72) s *= 0.5;
  return { score: Math.round(s * 10) / 10, flags };
}

const TR_MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const TR_DAYS = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];

function buildEdition(now: number) {
  // İstanbul saati (UTC+3, yaz saati uygulaması yok).
  const d = new Date(now + 3 * 3_600_000);
  const y = d.getUTCFullYear();
  const start = Date.UTC(y, 0, 1);
  const issue = Math.floor((Date.UTC(y, d.getUTCMonth(), d.getUTCDate()) - start) / 86_400_000) + 1;
  return {
    date_iso: d.toISOString().slice(0, 10),
    date_tr: `${d.getUTCDate()} ${TR_MONTHS[d.getUTCMonth()]} ${y}`,
    weekday_tr: TR_DAYS[d.getUTCDay()],
    issue_no: issue,
  };
}

interface FxSeries {
  rates?: Record<string, Record<string, number>>;
}

async function fetchFx(
  now: number,
  timeoutMs: number,
  fetchImpl: typeof fetch
): Promise<{ fx: GazetteFx | null; pending: boolean }> {
  const effectiveTimeout = Math.max(100, timeoutMs);
  const ctl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctl.abort();
  }, effectiveTimeout);
  try {
    const start = new Date(now - 9 * 86_400_000).toISOString().slice(0, 10);
    const url = `https://api.frankfurter.app/${start}..?from=EUR&to=USD,TRY,GBP`;
    const j = JSON.parse(await fetchText(url, effectiveTimeout, fetchImpl, ctl.signal)) as FxSeries;
    const days = Object.keys(j.rates ?? {}).sort();
    if (days.length === 0 || !j.rates) return { fx: null, pending: false };
    const last = days[days.length - 1];
    const prev = days.length > 1 ? days[days.length - 2] : null;
    const pairs = ['USD', 'TRY', 'GBP'].map((code) => {
      const rate = j.rates?.[last]?.[code];
      const p = prev ? j.rates?.[prev]?.[code] : undefined;
      return {
        code,
        rate: Number(rate ?? 0),
        prev: typeof p === 'number' ? p : null,
        change_pct: typeof rate === 'number' && typeof p === 'number' && p > 0 ? Number((((rate - p) / p) * 100).toFixed(2)) : null,
      };
    });
    return {
      fx: { base: 'EUR', date: last, pairs: pairs.filter((x) => x.rate > 0), source_url: 'https://api.frankfurter.app (AMB referans kurları)' },
      pending: false,
    };
  } catch (e) {
    const isAbort =
      timedOut || (e instanceof Error && (e.name === 'AbortError' || /abort|timeout/i.test(e.message)));
    return { fx: null, pending: isAbort };
  } finally {
    clearTimeout(timer);
  }
}

export async function buildGazettePayload(options: GazetteBuildOptions = {}): Promise<GazettePayload> {
  const now = options.nowMs ?? Date.now();
  const perSourceTimeoutMs = options.perSourceTimeoutMs ?? 4500;
  const deadlineMs = options.deadlineMs ?? 2200;
  const fetchImpl = options.fetchImpl ?? fetch;

  const [fetched, fxResult] = await Promise.all([
    Promise.all(GAZETTE_FEEDS.map((d) => fetchFeed(d, perSourceTimeoutMs, deadlineMs, fetchImpl))),
    fetchFx(now, Math.min(perSourceTimeoutMs, deadlineMs), fetchImpl),
  ]);
  const fx = fxResult.fx;
  const sourcesPending = fetched.filter((f) => f.pending).map((f) => f.status.id);
  if (fxResult.pending) sourcesPending.push('fx');

  const pool: GazetteItem[] = [];
  for (let i = 0; i < GAZETTE_FEEDS.length; i++) {
    const def = GAZETTE_FEEDS[i];
    for (const e of fetched[i].entries) {
      if (e.published > now + 3_600_000) continue; // gelecek tarihli kayıtlar atılır
      const ageMin = Math.max(0, Math.round((now - e.published) / 60_000));
      if (ageMin > 60 * 24 * 14) continue; // 14 günden eski içerik gazeteye girmez
      const text = norm(`${e.title} ${e.summary}`);
      const section = sectionFor(def.kind, text);
      const { score, flags } = scoreItem(def, e, section, text, now);
      pool.push({
        id: '',
        title: e.title,
        summary: e.summary,
        url: e.url,
        source: e.publisher && def.id.startsWith('gn-') ? e.publisher : def.name,
        source_id: def.id,
        kind: def.kind,
        section,
        lang: def.lang,
        published_at: new Date(e.published).toISOString(),
        age_minutes: ageMin,
        image: proxiedImage(e.image),
        score,
        also_in: [],
        flags,
      });
    }
  }

  // Tekilleştirme: benzer başlıklar tek habere indirgenir, diğer yayıncılar "ayrıca" olarak eklenir.
  pool.sort((a, b) => b.score - a.score);
  const kept: Array<{ item: GazetteItem; tok: Set<string> }> = [];
  const seenUrl = new Set<string>();
  for (const it of pool) {
    if (seenUrl.has(it.url)) continue;
    seenUrl.add(it.url);
    const tok = tokens(it.title);
    const dupe = kept.find((k) => jaccard(k.tok, tok) >= 0.55);
    if (dupe) {
      if (it.source !== dupe.item.source && !dupe.item.also_in.includes(it.source)) dupe.item.also_in.push(it.source);
      if (!dupe.item.image && it.image) dupe.item.image = it.image;
      continue;
    }
    kept.push({ item: it, tok });
  }

  // Her bölümden en fazla 36 haber: düşük puanlı sosyal akış bile görünür kalır.
  const perSection: Record<string, number> = {};
  const items = kept
    .map((k) => k.item)
    .filter((it) => {
      perSection[it.section] = (perSection[it.section] ?? 0) + 1;
      return perSection[it.section] <= 36;
    });
  await Promise.all(
    items.map(async (it) => {
      it.id = (await sha256Hex(`${it.url}|${it.title}`)).slice(0, 16);
    })
  );

  const counts: Record<GazetteSection, number> = { mevzuat: 0, piyasa: 0, bogaz: 0, sosyal: 0, sektor: 0 };
  for (const it of items) counts[it.section] += 1;

  const fetchedAt = new Date(now).toISOString();
  const sha = await sha256Hex(`GAZETTE|${fetchedAt}|${items.map((i) => i.id).join('')}`);
  return {
    ok: items.length > 0,
    data_status: items.length > 0 ? 'CANLI' : 'VERİ YOK',
    fetched_at: fetchedAt,
    generated_at: fetchedAt,
    stale: false,
    age_seconds: 0,
    sources_pending: sourcesPending,
    last_live_cache: null,
    sha256: sha,
    edition: buildEdition(now),
    sources: fetched.map((f) => f.status),
    items,
    counts,
    fx,
  };
}
