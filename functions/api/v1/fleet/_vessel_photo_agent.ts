/**
 * CAELUS — Vessel Photo Agent (verified real photos for ONE specific ship).
 *
 * The old harvester ran free-text Wikimedia Commons searches such as `"<name>" ship` or
 * `<name> ferry` and used whatever came back, so a ship called "ATLANTIC" got any Atlantic
 * picture. This agent only accepts a photo when there is evidence that it shows THIS vessel:
 *
 *   Evidence (any one is enough to be "identity verified"):
 *     - wikidata_p18        the image is P18 of the Wikidata item whose P458 (IMO) / P587 (MMSI) matches
 *     - commons_imo_category the file sits in Commons `Category:IMO <imo>` (or a ship sub-category of it)
 *     - commons_ship_category the file sits in the vessel's own Commons category (Wikidata P373)
 *     - text_imo            the file title / description / categories contain the IMO number
 *     - text_mmsi           ... contain the MMSI
 *   Never enough on their own: a matching vessel NAME (names are reused by many ships).
 *
 *   Then the photo must be usable for modelling: exterior hull (no interiors, plans, logos,
 *   models, maps), landscape, >= 640x360, and no other IMO named in its text.
 *   When the Workers AI binding is present, ResNet-50 must also see a ship in it.
 *
 * Sources are official APIs that allow automated access, with an identifying User-Agent:
 *   - Wikidata Query Service + Wikimedia Commons MediaWiki API
 *   - Openverse API (openverse.org: Flickr and other open collections), only licences that allow
 *     commercial use AND modification (a 3D model is a derivative work); Wikimedia hits are skipped
 *     there because Commons is queried directly.
 * No scraping, no WAF/CAPTCHA bypass.
 *
 * A photo whose only link to the ship is its exact NAME is accepted only when Wikidata knows exactly
 * one IMO-numbered ship by that name (current, alternative or historic name) AND the vision check
 * sees a ship; reused names ("Mein Schiff 1" old/new) are never accepted on name alone.
 * The module only uses `fetch`, so it runs on Cloudflare Workers and in Node (CLI / tests).
 */

export type PhotoEvidence =
  | 'wikidata_p18'
  | 'commons_imo_category'
  | 'commons_ship_category'
  | 'text_imo'
  | 'text_mmsi'
  | 'official_api_imo'
  | 'name_match'
  /** Exact vessel name, and Wikidata knows exactly one IMO-numbered ship with that name (needs vision too). */
  | 'unique_name_match'
  | 'type_match'
  | 'vision_ship';

export interface VesselPhotoQuery {
  imo?: number | string | null;
  mmsi?: number | string | null;
  name?: string | null;
  /** Free-text ship type ("ro-ro passenger", "container ship" ...) used as a soft signal. */
  shipType?: string | null;
}

export interface AgentPhotoCandidate {
  title: string;
  directUrl: string;
  /** Smaller rendition for the vision check (falls back to directUrl). */
  visionUrl: string;
  pageUrl: string | null;
  width: number;
  height: number;
  licenseHint: string | null;
  artist: string | null;
  sourceRegistry: string;
  categories: string[];
  description: string;
  evidence: PhotoEvidence[];
}

export interface VerifiedVesselPhoto extends AgentPhotoCandidate {
  angleTag: string;
  matchScore: number;
  visionLabels: Array<{ label: string; score: number }> | null;
}

export interface RejectedVesselPhoto {
  title: string;
  directUrl: string;
  sourceRegistry: string;
  reason: string;
}

export interface AgentStep {
  step: string;
  status: 'ok' | 'empty' | 'skipped' | 'error';
  detail: string;
}

export interface VesselPhotoAgentReport {
  query: { imo: string | null; mmsi: string | null; name: string | null; shipType: string | null };
  wikidata: {
    entityUrl: string;
    label: string | null;
    imo: string | null;
    mmsi: string | null;
    commonsCategory: string | null;
    imageUrls: string[];
  } | null;
  verified: VerifiedVesselPhoto[];
  rejected: RejectedVesselPhoto[];
  steps: AgentStep[];
  visionChecked: boolean;
  /** Attribution notices the photo sources ask for (e.g. Openverse terms). */
  notices: string[];
  generatedAtUtc: string;
}

export interface AiBindingLike {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>;
}

export interface VesselPhotoAgentOptions {
  fetchImpl?: typeof fetch;
  ai?: AiBindingLike | null;
  userAgent?: string;
  /** Max photos returned as verified. */
  maxVerified?: number;
  /** Max photos sent to the vision model (each is one cheap ResNet-50 call). */
  maxVisionChecks?: number;
  timeoutMs?: number;
  /**
   * Openverse API client credentials (free registration at api.openverse.org). Anonymous requests
   * from shared Cloudflare egress IPs hit HTTP 429; an authenticated client gets its own limit.
   */
  openverseClientId?: string | null;
  openverseClientSecret?: string | null;
}

/** Openverse bearer token, shared by all agent runs in this isolate until shortly before it expires. */
let openverseToken: { token: string; clientId: string; expiresAtMs: number } | null = null;
/** One token request at a time per isolate; after a failure, do not retry for a minute (token endpoint is rate limited). */
let openverseTokenInflight: Promise<Record<string, string>> | null = null;
let openverseTokenFailedAtMs = 0;
let openverseTokenFailure = '';

const DEFAULT_UA =
  'CAELUS-Maritime-PhotoAgent/1.0 (+https://caelusmaritime.dev; vessel identity photo matching)';
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
const WDQS = 'https://query.wikidata.org/sparql';
const OPENVERSE_API = 'https://api.openverse.org/v1/images/';
/** Openverse terms ask products using the API to say so. */
export const OPENVERSE_NOTICE = 'Photos from Openverse (openverse.org); CAELUS is not endorsed or certified by Openverse.';
/** Licences that allow commercial use and derivatives (a reconstructed 3D model). */
const OPENVERSE_OK_LICENSES = new Set(['cc0', 'pdm', 'by', 'by-sa']);
export const VISION_MODEL = '@cf/microsoft/resnet-50';

/** ImageNet classes that mean "a vessel is in the picture". */
const MARITIME_IMAGENET_LABELS = [
  'container ship',
  'containership',
  'container vessel',
  'liner',
  'ocean liner',
  'fireboat',
  'lifeboat',
  'speedboat',
  'catamaran',
  'trimaran',
  'schooner',
  'yawl',
  'aircraft carrier',
  'carrier',
  'warship',
  'submarine',
  'wreck',
  'pirate',
  'paddlewheel',
  'paddle wheel',
  'dock',
  'dockage',
  'drilling platform',
  'offshore rig',
  'boathouse',
  'breakwater',
  'gondola',
  'amphibian',
];

const NON_EXTERIOR_PATTERNS: ReadonlyArray<[RegExp, string]> = [
  [/\b(interior|inside|cabin|cabins|lounge|restaurant|bar|cafeteria|dining|buffet|corridor|staircase|atrium|suite|spa|casino|theatre|theater|shop|toilet)\b/i, 'INTERIOR'],
  [/\b(engine room|engine control|machinery|bridge console|wheelhouse interior|helm|navigation bridge|cockpit)\b/i, 'INTERIOR_TECHNICAL'],
  [/\b(deck ?plan|general arrangement|plan|drawing|blueprint|diagram|schematic|layout|map|chart|route)\b/i, 'DRAWING_OR_MAP'],
  [/\b(model|scale model|miniature|toy|lego|diorama)\b/i, 'SCALE_MODEL'],
  [/\b(logo|emblem|badge|crest|flag|funnel mark|livery sketch|poster|brochure|ticket|menu|postcard|stamp|coin)\b/i, 'GRAPHIC_NOT_PHOTO'],
  [/\b(crew|captain|portrait|people|passengers on|wedding|selfie)\b/i, 'PEOPLE'],
  [/\b(lifebuoy|life ring|nameboard|name board|name sign|sign|signage|bell|anchor detail|propeller detail|detail|close-?up)\b/i, 'DETAIL_CLOSEUP'],
  [/\b(under construction|float out|floated out|keel laying|block assembly|launching ceremony)\b/i, 'UNDER_CONSTRUCTION'],
];

const SHIP_TYPE_HINTS: ReadonlyArray<[RegExp, RegExp]> = [
  [/container/i, /container|feeder|boxship/i],
  [/tanker|crude|chemical|product/i, /tanker|crude|chemical|product carrier/i],
  [/bulk/i, /bulk|bulker|ore/i],
  [/lng|lpg|gas/i, /lng|lpg|gas carrier/i],
  [/ro-?pax|ferry|passenger/i, /ferry|ro-?pax|passenger|cruise/i],
  [/cruise/i, /cruise|passenger/i],
  [/ro-?ro|vehicle|car carrier|pctc/i, /ro-?ro|vehicle|car carrier|pctc/i],
  [/tug/i, /tug/i],
  [/catamaran|high.?speed|hsc/i, /catamaran|high.?speed|hsc/i],
  [/yacht/i, /yacht/i],
  [/offshore|supply|ahts/i, /offshore|supply|ahts|psv/i],
];

export function normalizeImo(raw: unknown): string | null {
  const digits = String(raw ?? '').replace(/^IMO\s*/i, '').replace(/\D/g, '');
  if (!/^\d{7}$/.test(digits)) return null;
  const d = digits.split('').map(Number);
  const sum = d[0] * 7 + d[1] * 6 + d[2] * 5 + d[3] * 4 + d[4] * 3 + d[5] * 2;
  return sum % 10 === d[6] ? digits : null;
}

export function normalizeMmsi(raw: unknown): string | null {
  const digits = String(raw ?? '').replace(/\D/g, '');
  return /^\d{9}$/.test(digits) && !/^0+$/.test(digits) ? digits : null;
}

export function normalizeVesselName(raw: unknown): string {
  return String(raw ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/^(M\/V|MV|M\/S|MS|MT|M\/T|HSC|SS|MF|S\/S|RV|FV|MY|SY)\s+/i, '')
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripHtml(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Every 7-digit IMO-looking number written as "IMO 1234567" / "IMO:1234567" / "IMO_1234567". */
export function extractMentionedImos(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\bIMO[\s:_#-]*(\d{7})\b/gi)) {
    const v = normalizeImo(m[1]);
    if (v) out.add(v);
  }
  return [...out];
}

function containsNumberToken(text: string, num: string): boolean {
  return new RegExp(`(^|[^0-9])${num}([^0-9]|$)`).test(text);
}

/** Exact whole-phrase vessel name match (both sides normalised). */
export function nameMatches(text: string, vesselName: string | null): boolean {
  const n = normalizeVesselName(vesselName);
  if (n.length < 3) return false;
  const hay = ` ${normalizeVesselName(text)} `;
  return hay.includes(` ${n} `);
}

export function classifyNonExterior(text: string): string | null {
  for (const [rx, code] of NON_EXTERIOR_PATTERNS) {
    if (rx.test(text)) return code;
  }
  return null;
}

export function classifyAngleTag(text: string, idx: number): string {
  const l = text.toLowerCase();
  if (/aerial|drone|overhead|from above/.test(l)) return 'aerial_overview';
  if (/stern|aft\b|quarter/.test(l)) return 'stern_quarter';
  if (/\bbow\b|front/.test(l)) return 'bow_quarter';
  if (/port side|portside|\bport\b profile/.test(l)) return 'port_profile';
  if (/starboard/.test(l)) return 'starboard_profile';
  if (/broadside|profile|side view/.test(l)) return 'broadside_profile';
  return idx % 2 === 0 ? 'broadside_profile' : 'starboard_profile';
}

function commonsThumbAtWidth(url: string, width: number): string {
  // https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/File.jpg/1280px-File.jpg
  return url.replace(/\/(\d+)px-([^/]+)$/, `/${width}px-$2`);
}

interface CommonsPage {
  ns?: number;
  title?: string;
  missing?: string;
  categories?: Array<{ title?: string }>;
  imageinfo?: Array<{
    url?: string;
    thumburl?: string;
    descriptionurl?: string;
    width?: number;
    height?: number;
    thumbwidth?: number;
    thumbheight?: number;
    mime?: string;
    extmetadata?: Record<string, { value?: string } | undefined>;
  }>;
}

interface CommonsQueryJson {
  query?: { pages?: Record<string, CommonsPage> };
  continue?: Record<string, string>;
}

/** Evidence that ties a photo to the vessel on its own (unique_name_match additionally needs vision). */
const STRONG_IDENTITY: PhotoEvidence[] = [
  'wikidata_p18',
  'commons_imo_category',
  'commons_ship_category',
  'text_imo',
  'text_mmsi',
  'official_api_imo',
];

export class VesselPhotoAgent {
  private readonly fetchImpl: typeof fetch;
  private readonly ai: AiBindingLike | null;
  private readonly ua: string;
  private readonly maxVerified: number;
  private readonly maxVisionChecks: number;
  private readonly timeoutMs: number;
  private readonly ovClientId: string | null;
  private readonly ovClientSecret: string | null;

  constructor(opts: VesselPhotoAgentOptions = {}) {
    this.fetchImpl = opts.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
    this.ai = opts.ai ?? null;
    this.ua = opts.userAgent ?? DEFAULT_UA;
    this.maxVerified = opts.maxVerified ?? 6;
    this.maxVisionChecks = opts.maxVisionChecks ?? 6;
    this.timeoutMs = opts.timeoutMs ?? 6000;
    this.ovClientId = opts.openverseClientId?.trim() || null;
    this.ovClientSecret = opts.openverseClientSecret?.trim() || null;
  }

  /** client_credentials token for Openverse, or null to go anonymous. */
  private async openverseAuthHeader(): Promise<Record<string, string>> {
    if (!this.ovClientId || !this.ovClientSecret) return {};
    const now = Date.now();
    if (openverseToken && openverseToken.clientId === this.ovClientId && openverseToken.expiresAtMs > now + 60_000) {
      return { Authorization: `Bearer ${openverseToken.token}` };
    }
    if (openverseTokenFailedAtMs && now - openverseTokenFailedAtMs < 60_000) {
      this.tokenError = openverseTokenFailure;
      return {};
    }
    if (!openverseTokenInflight) {
      openverseTokenInflight = this.requestOpenverseToken(now).finally(() => {
        openverseTokenInflight = null;
      });
    }
    return openverseTokenInflight;
  }

  private async requestOpenverseToken(now: number): Promise<Record<string, string>> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    const fail = (why: string): Record<string, string> => {
      openverseTokenFailedAtMs = Date.now();
      openverseTokenFailure = why;
      this.tokenError = why;
      return {};
    };
    try {
      const res = await this.fetchImpl(`${OPENVERSE_API.replace(/images\/$/, '')}auth_tokens/token/`, {
        method: 'POST',
        headers: { 'User-Agent': this.ua, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: this.ovClientId ?? '',
          client_secret: this.ovClientSecret ?? '',
        }).toString(),
        signal: ctrl.signal,
      });
      if (!res.ok) {
        return fail(
          res.status === 401 || res.status === 400
            ? `token request HTTP ${res.status}: Openverse rejected the client id/secret (re-copy both in full; the secret is shown only once)`
            : `token request HTTP ${res.status}`
        );
      }
      const j = (await res.json()) as { access_token?: string; expires_in?: number };
      if (!j.access_token) return fail('token response without access_token');
      openverseToken = {
        token: j.access_token,
        clientId: this.ovClientId ?? '',
        expiresAtMs: now + Math.max(300, Number(j.expires_in || 3600)) * 1000,
      };
      return { Authorization: `Bearer ${j.access_token}` };
    } catch (err) {
      return fail(`token request failed (${err instanceof Error ? err.name : 'error'})`);
    } finally {
      clearTimeout(timer);
    }
  }

  private async getJson<T>(
    url: string,
    accept = 'application/json',
    edgeCacheTtlSec = 0,
    extraHeaders: Record<string, string> = {},
    timeoutMs = this.timeoutMs
  ): Promise<T | null> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const init: RequestInit & { cf?: Record<string, unknown> } = {
        headers: { 'User-Agent': this.ua, 'Api-User-Agent': this.ua, Accept: accept, ...extraHeaders },
        signal: ctrl.signal,
      };
      // Cloudflare edge cache (ignored outside Workers): keeps us far inside anonymous API rate limits.
      // Only successful answers are cached: a cached 429/5xx would keep a source "down" for the whole TTL.
      if (edgeCacheTtlSec > 0) {
        init.cf = {
          cacheEverything: true,
          cacheTtlByStatus: { '200-299': edgeCacheTtlSec, '300-599': -1 },
        };
      }
      const res = await this.fetchImpl(url, init);
      if (!res.ok) {
        const host = new URL(url).hostname;
        this.lastHttpError.set(host, `HTTP ${res.status}`);
        return null;
      }
      return (await res.json()) as T;
    } catch (err) {
      try {
        this.lastHttpError.set(new URL(url).hostname, err instanceof Error ? err.name : 'fetch error');
      } catch {
        // malformed URL
      }
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Last failure per host, surfaced in step details so an outage is not mistaken for "no photos". */
  readonly lastHttpError = new Map<string, string>();
  /** Why the Openverse token request failed (searches then continue anonymously). */
  tokenError: string | null = null;

  /** Wikidata item by IMO (P458), else by MMSI (P587). Cross-checks the other identifier. */
  async resolveWikidata(imo: string | null, mmsi: string | null): Promise<VesselPhotoAgentReport['wikidata']> {
    if (!imo && !mmsi) return null;
    const match = imo ? `?item wdt:P458 "${imo}".` : `?item wdt:P587 "${mmsi}".`;
    const sparql =
      `SELECT ?item ?itemLabel ?imo ?mmsi ?commonsCat ?image WHERE { ${match} ` +
      `OPTIONAL { ?item wdt:P458 ?imo. } OPTIONAL { ?item wdt:P587 ?mmsi. } ` +
      `OPTIONAL { ?item wdt:P373 ?commonsCat. } OPTIONAL { ?item wdt:P18 ?image. } ` +
      `SERVICE wikibase:label { bd:serviceParam wikibase:language "en,tr". } } LIMIT 12`;
    const json = await this.getJson<{
      results?: { bindings?: Array<Record<string, { value?: string } | undefined>> };
    }>(`${WDQS}?format=json&query=${encodeURIComponent(sparql)}`, 'application/sparql-results+json');
    const rows = json?.results?.bindings ?? [];
    if (rows.length === 0) return null;
    const entityUrl = rows[0].item?.value;
    if (!entityUrl) return null;
    const same = rows.filter((r) => r.item?.value === entityUrl);
    const first = (k: string) => same.map((r) => r[k]?.value).find((v) => Boolean(v)) ?? null;
    const wdImo = normalizeImo(first('imo'));
    const wdMmsi = normalizeMmsi(first('mmsi'));
    // Found by MMSI but the item carries a different IMO: it is another ship (MMSIs get reused).
    if (imo && wdImo && wdImo !== imo) return null;
    if (!imo && mmsi && wdMmsi && wdMmsi !== mmsi) return null;
    const label = first('itemLabel');
    const images = [...new Set(same.map((r) => r.image?.value).filter((v): v is string => Boolean(v)))];
    return {
      entityUrl,
      label: label && !/^Q\d+$/.test(label) ? label : null,
      imo: wdImo,
      mmsi: wdMmsi,
      commonsCategory: first('commonsCat'),
      imageUrls: images.map((u) => u.replace(/^http:\/\//, 'https://')),
    };
  }

  /**
   * True when Wikidata knows exactly one IMO-numbered ship (and, if given, that it is `entityUrl`)
   * whose label, alternative label or historic name (P2561) is exactly `name`.
   */
  async isUniqueVesselName(name: string | null, entityUrl: string | null): Promise<boolean> {
    const raw = String(name ?? '').replace(/\s+/g, ' ').trim();
    if (normalizeVesselName(raw).length < 4) return false;
    const original = String(name ?? '').trim();
    const variants = [...new Set([original, raw, raw.toUpperCase(), raw.replace(/\b\w/g, (ch) => ch.toUpperCase())])]
      .map((v) => `"${v.replace(/["\\]/g, '')}"@en`)
      .join(' ');
    const sparql =
      `SELECT DISTINCT ?item WHERE { VALUES ?n { ${variants} } ` +
      `{ ?item rdfs:label ?n } UNION { ?item skos:altLabel ?n } UNION { ?item wdt:P2561 ?n } ` +
      `?item wdt:P458 ?imo. } LIMIT 5`;
    const json = await this.getJson<{ results?: { bindings?: Array<{ item?: { value?: string } }> } }>(
      `${WDQS}?format=json&query=${encodeURIComponent(sparql)}`,
      'application/sparql-results+json',
      86400
    );
    const items = [...new Set((json?.results?.bindings ?? []).map((b) => b.item?.value).filter(Boolean))];
    return items.length === 1 && (!entityUrl || items[0] === entityUrl);
  }

  /** Openverse image search, restricted to licences that allow commercial use and modification. */
  async searchOpenverse(query: string, limit = 20): Promise<AgentPhotoCandidate[]> {
    const json = await this.getJson<{
      results?: Array<{
        title?: string;
        url?: string;
        foreign_landing_url?: string;
        width?: number;
        height?: number;
        license?: string;
        license_version?: string;
        creator?: string;
        source?: string;
        provider?: string;
        filetype?: string;
        tags?: Array<{ name?: string }>;
      }>;
    }>(
      `${OPENVERSE_API}?q=${encodeURIComponent(query)}&page_size=${limit}&license_type=commercial,modification`,
      'application/json',
      86400,
      await this.openverseAuthHeader(),
      // Openverse answers slowly (often 5-10 s); searches run in parallel with the Commons steps.
      15000
    );
    const out: AgentPhotoCandidate[] = [];
    for (const r of json?.results ?? []) {
      const url = String(r.url || '');
      const source = String(r.source || r.provider || 'openverse').toLowerCase();
      if (!url.startsWith('https://') || source.includes('wikimedia')) continue;
      const license = String(r.license || '').toLowerCase();
      if (!OPENVERSE_OK_LICENSES.has(license)) continue;
      const tags = (r.tags ?? []).map((t) => String(t.name || '')).filter(Boolean).slice(0, 40);
      out.push({
        title: String(r.title || 'Untitled'),
        directUrl: url,
        visionUrl: url,
        pageUrl: r.foreign_landing_url ?? null,
        width: Number(r.width || 0),
        height: Number(r.height || 0),
        licenseHint: `${license.toUpperCase()}${r.license_version ? ` ${r.license_version}` : ''} (${source}, via Openverse)`,
        artist: r.creator ? String(r.creator).slice(0, 160) : null,
        sourceRegistry: `Openverse:${source}`,
        categories: [],
        description: tags.join(' | '),
        evidence: [],
        ...(r.filetype ? { _mime: `image/${r.filetype === 'jpg' ? 'jpeg' : r.filetype}` } : {}),
      } as AgentPhotoCandidate);
    }
    return out;
  }

  private buildFileQuery(extra: string): string {
    return (
      `${COMMONS_API}?action=query&format=json&formatversion=1&origin=*` +
      `&prop=imageinfo|categories&iiprop=url|size|mime|extmetadata&iiurlwidth=1280` +
      `&iiextmetadatafilter=ImageDescription|ObjectName|LicenseShortName|Artist|DateTimeOriginal` +
      `&cllimit=max&clshow=!hidden&${extra}`
    );
  }

  private pagesToCandidates(
    pages: CommonsPage[],
    sourceRegistry: string,
    evidence: PhotoEvidence[]
  ): AgentPhotoCandidate[] {
    const out: AgentPhotoCandidate[] = [];
    for (const p of pages) {
      if (p.ns !== 6 || !p.title) continue;
      const info = p.imageinfo?.[0];
      if (!info) continue;
      const directUrl = info.thumburl || info.url || '';
      if (!directUrl.startsWith('https://')) continue;
      const meta = info.extmetadata ?? {};
      const description = stripHtml(
        `${meta.ObjectName?.value ?? ''} ${meta.ImageDescription?.value ?? ''}`
      ).slice(0, 1200);
      out.push({
        title: p.title,
        directUrl,
        // Commons only serves standard thumbnail steps (e.g. 500px); other widths answer HTTP 400.
        visionUrl: commonsThumbAtWidth(directUrl, 500),
        pageUrl: info.descriptionurl ?? null,
        width: Number(info.thumbwidth || info.width || 0),
        height: Number(info.thumbheight || info.height || 0),
        licenseHint: stripHtml(meta.LicenseShortName?.value ?? '') || null,
        artist: stripHtml(meta.Artist?.value ?? '').slice(0, 160) || null,
        sourceRegistry,
        categories: (p.categories ?? [])
          .map((c) => String(c.title || '').replace(/^Category:/, ''))
          .filter(Boolean),
        description,
        evidence: [...evidence],
        // mime is checked in screening
        ...(info.mime ? { _mime: info.mime } : {}),
      } as AgentPhotoCandidate);
    }
    return out;
  }

  /** Files in a Commons category and its ship sub-categories (depth <= 2). */
  async collectCategoryFiles(
    rootCategory: string,
    evidence: PhotoEvidence,
    limit = 40
  ): Promise<{ files: AgentPhotoCandidate[]; categoriesVisited: string[] }> {
    const visited: string[] = [];
    const files: AgentPhotoCandidate[] = [];
    const queue: Array<{ cat: string; depth: number }> = [
      { cat: rootCategory.replace(/^Category:/, ''), depth: 0 },
    ];
    while (queue.length > 0 && files.length < limit && visited.length < 8) {
      const { cat, depth } = queue.shift()!;
      if (visited.includes(cat)) continue;
      visited.push(cat);
      const json = await this.getJson<CommonsQueryJson>(
        this.buildFileQuery(
          `generator=categorymembers&gcmtitle=${encodeURIComponent(`Category:${cat}`)}` +
            `&gcmtype=file|subcat&gcmlimit=50`
        )
      );
      const pages = Object.values(json?.query?.pages ?? {});
      for (const sub of pages) {
        if (sub.ns === 14 && sub.title && depth < 2) {
          const subName = sub.title.replace(/^Category:/, '');
          // Only follow sub-categories that are about the ship itself, not "Interiors of ..." etc.
          if (!classifyNonExterior(subName)) queue.push({ cat: subName, depth: depth + 1 });
        }
      }
      const found = this.pagesToCandidates(pages, 'WikimediaCommons', [evidence]);
      for (const f of found) {
        f.categories = [...new Set([...f.categories, cat])];
        if (!files.some((x) => x.directUrl === f.directUrl)) files.push(f);
      }
    }
    return { files: files.slice(0, limit), categoriesVisited: visited };
  }

  async searchCommonsFiles(search: string, limit = 12): Promise<AgentPhotoCandidate[]> {
    const json = await this.getJson<CommonsQueryJson>(
      this.buildFileQuery(
        `generator=search&gsrnamespace=6&gsrlimit=${limit}&gsrsearch=${encodeURIComponent(search)}`
      )
    );
    return this.pagesToCandidates(Object.values(json?.query?.pages ?? {}), 'WikimediaCommons', []);
  }

  async filesByTitle(titles: string[]): Promise<AgentPhotoCandidate[]> {
    if (titles.length === 0) return [];
    const json = await this.getJson<CommonsQueryJson>(
      this.buildFileQuery(`titles=${encodeURIComponent(titles.slice(0, 20).join('|'))}`)
    );
    return this.pagesToCandidates(Object.values(json?.query?.pages ?? {}), 'WikimediaCommons', []);
  }

  /**
   * Adds text evidence and decides whether a candidate is identity-verified and fit for modelling.
   * Returns a rejection reason, or null when the photo is accepted.
   */
  screenCandidate(
    c: AgentPhotoCandidate & { _mime?: string },
    q: { imo: string | null; mmsi: string | null; name: string | null; shipType: string | null },
    shipCategories: string[],
    uniqueName = false
  ): string | null {
    const text = `${c.title} ${c.description} ${c.categories.join(' | ')}`;
    const add = (e: PhotoEvidence) => {
      if (!c.evidence.includes(e)) c.evidence.push(e);
    };
    if (q.imo && containsNumberToken(text, q.imo)) add('text_imo');
    if (q.mmsi && containsNumberToken(text, q.mmsi)) add('text_mmsi');
    if (q.imo && c.categories.some((cat) => cat.replace(/_/g, ' ').toUpperCase() === `IMO ${q.imo}`)) {
      add('commons_imo_category');
    }
    if (shipCategories.length > 0 && c.categories.some((cat) => shipCategories.includes(cat))) {
      add('commons_ship_category');
    }
    if (nameMatches(text, q.name)) {
      add('name_match');
      if (uniqueName) add('unique_name_match');
    }
    if (q.shipType) {
      const hint = SHIP_TYPE_HINTS.find(([rx]) => rx.test(q.shipType!));
      if (hint && hint[1].test(text)) add('type_match');
    }

    const mime = String(c._mime || '').toLowerCase();
    if (mime && !/jpeg|png|webp/.test(mime)) return `NOT_A_PHOTO_${mime.replace(/\W+/g, '_').toUpperCase()}`;

    const otherImos = extractMentionedImos(text).filter((x) => x !== q.imo);
    if (q.imo && otherImos.length > 0 && !c.evidence.includes('text_imo')) {
      return `OTHER_VESSEL_IMO_${otherImos[0]}`;
    }

    const identity: PhotoEvidence[] = [
      'wikidata_p18',
      'commons_imo_category',
      'commons_ship_category',
      'text_imo',
      'text_mmsi',
      'official_api_imo',
      'unique_name_match',
    ];
    if (!c.evidence.some((e) => identity.includes(e))) {
      return c.evidence.includes('name_match') ? 'NAME_ONLY_NOT_PROOF_OF_IDENTITY' : 'NO_IDENTITY_EVIDENCE';
    }

    const nonExterior = classifyNonExterior(`${c.title} ${c.description}`);
    if (nonExterior) return `NOT_EXTERIOR_HULL_${nonExterior}`;
    if (c.width < 640 || c.height < 360) return `LOW_RESOLUTION_${c.width}x${c.height}`;
    const aspect = c.width / Math.max(1, c.height);
    if (aspect < 1.1 || aspect > 4) return `NOT_LANDSCAPE_${aspect.toFixed(2)}`;
    return null;
  }

  static scoreCandidate(c: AgentPhotoCandidate, visionScore: number): number {
    const w: Record<PhotoEvidence, number> = {
      wikidata_p18: 40,
      commons_imo_category: 40,
      commons_ship_category: 34,
      text_imo: 30,
      text_mmsi: 24,
      official_api_imo: 38,
      name_match: 6,
      unique_name_match: 14,
      type_match: 4,
      vision_ship: 10,
    };
    const ev = c.evidence.reduce((s, e) => s + (w[e] ?? 0), 0);
    const aspect = c.width / Math.max(1, c.height);
    const aspectScore = aspect >= 1.35 && aspect <= 2.6 ? 10 : 4;
    const resScore = Math.min(1, Math.min(c.width, 1920) / 1280) * 8;
    const profile = /broadside|profile|side view|starboard|port side/i.test(`${c.title} ${c.description}`) ? 6 : 0;
    return Math.round(Math.min(100, ev * 0.55 + aspectScore + resScore + profile + visionScore * 12) * 10) / 10;
  }

  /** ResNet-50 on Workers AI: returns maritime confidence (0..1) and top labels, or null when unavailable. */
  async visionCheck(url: string, fallbackUrl?: string): Promise<{ score: number; labels: Array<{ label: string; score: number }> } | null> {
    if (!this.ai) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      let bytes: Uint8Array | null = null;
      for (const candidate of [url, fallbackUrl].filter((u, i, a): u is string => Boolean(u) && a.indexOf(u) === i)) {
        const res = await this.fetchImpl(candidate, {
          headers: { 'User-Agent': this.ua, Accept: 'image/jpeg,image/png,image/webp' },
          signal: ctrl.signal,
        });
        if (!res.ok) continue;
        const buf = new Uint8Array(await res.arrayBuffer());
        if (buf.byteLength >= 1024) {
          bytes = buf;
          break;
        }
      }
      if (!bytes) return null;
      const out = (await this.ai.run(VISION_MODEL, { image: [...bytes] })) as
        | Array<{ label?: string; score?: number }>
        | { result?: Array<{ label?: string; score?: number }> };
      const list = Array.isArray(out) ? out : out?.result ?? [];
      const labels = list
        .map((l) => ({ label: String(l.label || '').toLowerCase(), score: Number(l.score || 0) }))
        .filter((l) => l.label)
        .slice(0, 5);
      const score = labels
        .filter((l) => MARITIME_IMAGENET_LABELS.some((m) => l.label.includes(m)))
        .reduce((s, l) => s + l.score, 0);
      return { score: Math.min(1, score), labels };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async run(input: VesselPhotoQuery): Promise<VesselPhotoAgentReport> {
    const steps: AgentStep[] = [];
    const rejected: RejectedVesselPhoto[] = [];
    const imo = normalizeImo(input.imo);
    let mmsi = normalizeMmsi(input.mmsi);
    let name = input.name ? String(input.name).trim() || null : null;
    const shipType = input.shipType ? String(input.shipType).trim() || null : null;

    // 1. Identity: Wikidata item for this IMO / MMSI
    const wd = await this.resolveWikidata(imo, mmsi);
    if (wd) {
      mmsi = mmsi ?? wd.mmsi;
      name = name ?? wd.label;
      steps.push({
        step: 'wikidata_identity',
        status: 'ok',
        detail: `${wd.entityUrl} (IMO ${wd.imo ?? '-'}, MMSI ${wd.mmsi ?? '-'}, category ${wd.commonsCategory ?? '-'})`,
      });
    } else {
      steps.push({ step: 'wikidata_identity', status: 'empty', detail: 'No Wikidata item with this IMO/MMSI' });
    }
    const q = { imo, mmsi, name, shipType };

    const pool: Array<AgentPhotoCandidate & { _mime?: string }> = [];
    const addAll = (list: AgentPhotoCandidate[]) => {
      for (const c of list) {
        const existing = pool.find((p) => p.directUrl === c.directUrl || p.title === c.title);
        if (existing) {
          for (const e of c.evidence) if (!existing.evidence.includes(e)) existing.evidence.push(e);
          existing.categories = [...new Set([...existing.categories, ...c.categories])];
        } else {
          pool.push(c);
        }
      }
    };

    // 2. Wikidata P18 images (the item's own picture)
    if (wd && wd.imageUrls.length > 0) {
      const titles = wd.imageUrls
        .map((u) => decodeURIComponent(u.split('/Special:FilePath/')[1] || '').replace(/_/g, ' '))
        .filter(Boolean)
        .map((t) => `File:${t}`);
      const files = await this.filesByTitle(titles);
      files.forEach((f) => f.evidence.push('wikidata_p18'));
      addAll(files);
      steps.push({ step: 'wikidata_p18', status: files.length ? 'ok' : 'empty', detail: `${files.length} file(s)` });
    }

    // 3. Commons categories that identify the ship
    const shipCategories: string[] = [];
    const catJobs: Array<Promise<void>> = [];
    if (imo) {
      catJobs.push(
        this.collectCategoryFiles(`IMO ${imo}`, 'commons_imo_category').then(({ files, categoriesVisited }) => {
          shipCategories.push(...categoriesVisited);
          addAll(files);
          steps.push({
            step: 'commons_imo_category',
            status: files.length ? 'ok' : 'empty',
            detail: `Category:IMO ${imo} -> ${categoriesVisited.length} categor(ies), ${files.length} file(s)`,
          });
        })
      );
    }
    if (wd?.commonsCategory) {
      catJobs.push(
        this.collectCategoryFiles(wd.commonsCategory, 'commons_ship_category').then(({ files, categoriesVisited }) => {
          shipCategories.push(...categoriesVisited);
          addAll(files);
          steps.push({
            step: 'commons_ship_category',
            status: files.length ? 'ok' : 'empty',
            detail: `Category:${wd.commonsCategory} -> ${files.length} file(s)`,
          });
        })
      );
    }
    await Promise.all(catJobs);

    // 4. Text search by identifier (files that mention the IMO/MMSI but are not categorised yet)
    const searches: Array<Promise<void>> = [];
    if (imo) {
      searches.push(this.searchCommonsFiles(`"${imo}"`).then((r) => {
        addAll(r);
        steps.push({ step: 'commons_search_imo', status: r.length ? 'ok' : 'empty', detail: `${r.length} hit(s)` });
      }));
    }
    if (mmsi) {
      searches.push(this.searchCommonsFiles(`"${mmsi}"`).then((r) => {
        addAll(r);
        steps.push({ step: 'commons_search_mmsi', status: r.length ? 'ok' : 'empty', detail: `${r.length} hit(s)` });
      }));
    }
    // A name search only ever helps when the hit is ALSO tied to the ship by category/IMO/MMSI.
    if (name && normalizeVesselName(name).length >= 3) {
      searches.push(this.searchCommonsFiles(`"${normalizeVesselName(name)}" ship`, 10).then((r) => {
        addAll(r);
        steps.push({ step: 'commons_search_name', status: r.length ? 'ok' : 'empty', detail: `${r.length} hit(s), identity evidence required` });
      }));
    }
    // Openverse (Flickr and other open collections): by IMO / MMSI, and by exact name.
    const ovQueries: Array<[string, string]> = [];
    if (imo) ovQueries.push(['openverse_search_imo', imo]);
    if (mmsi) ovQueries.push(['openverse_search_mmsi', mmsi]);
    if (name && normalizeVesselName(name).length >= 4) ovQueries.push(['openverse_search_name', `"${name.replace(/\s+/g, ' ').trim()}"`]);
    for (const [step, query] of ovQueries) {
      searches.push(this.searchOpenverse(query).then((r) => {
        addAll(r);
        const err = this.lastHttpError.get('api.openverse.org');
        const tokenNote = this.tokenError ? ` [token: ${this.tokenError}; searched anonymously]` : '';
        steps.push({
          step,
          status: r.length ? 'ok' : err ? 'error' : 'empty',
          detail:
            r.length || !err
              ? `${r.length} hit(s) with commercial+modification licence${tokenNote}`
              : `Openverse unavailable (${err})${
                  /429/.test(err) && !this.ovClientId ? ' (shared anonymous limit; optional: OPENVERSE_CLIENT_ID / OPENVERSE_CLIENT_SECRET)' : ''
                }${tokenNote}`,
        });
      }));
    }
    const uniqueNameJob = name ? this.isUniqueVesselName(name, wd?.entityUrl ?? null) : Promise.resolve(false);
    await Promise.all(searches);
    const uniqueName = await uniqueNameJob;
    steps.push({
      step: 'unique_name_check',
      status: uniqueName ? 'ok' : 'empty',
      detail: uniqueName
        ? `"${name}" belongs to exactly one IMO ship on Wikidata: exact-name photos allowed with vision confirmation`
        : 'Name not proven unique: name-only photos rejected',
    });

    // 5. Screening: identity evidence + exterior / resolution / aspect
    const accepted: Array<AgentPhotoCandidate & { _mime?: string }> = [];
    for (const c of pool) {
      const reason = this.screenCandidate(c, q, shipCategories, uniqueName);
      if (reason) {
        rejected.push({ title: c.title, directUrl: c.directUrl, sourceRegistry: c.sourceRegistry, reason });
      } else {
        accepted.push(c);
      }
    }
    accepted.sort((a, b) => VesselPhotoAgent.scoreCandidate(b, 0) - VesselPhotoAgent.scoreCandidate(a, 0));
    steps.push({
      step: 'identity_screening',
      status: accepted.length ? 'ok' : 'empty',
      detail: `${accepted.length} accepted, ${rejected.length} rejected of ${pool.length}`,
    });

    // 6. Vision gate (Workers AI ResNet-50): the picture must actually show a ship
    const visionByUrl = new Map<string, { score: number; labels: Array<{ label: string; score: number }> } | null>();
    let visionChecked = false;
    if (this.ai && accepted.length > 0) {
      // Strong-evidence photos first; name-only photos always get their own (small) vision budget.
      const nameOnly = (c: AgentPhotoCandidate) => !c.evidence.some((e) => STRONG_IDENTITY.includes(e));
      const toCheck = [
        ...accepted.filter((c) => !nameOnly(c)).slice(0, this.maxVisionChecks),
        ...accepted.filter(nameOnly).slice(0, 3),
      ];
      const results = await Promise.all(toCheck.map((c) => this.visionCheck(c.visionUrl, c.directUrl)));
      toCheck.forEach((c, i) => visionByUrl.set(c.directUrl, results[i]));
      visionChecked = results.some((r) => r !== null);
      steps.push({
        step: 'vision_resnet50',
        status: visionChecked ? 'ok' : 'error',
        detail: visionChecked
          ? `${results.filter((r) => r && r.score >= 0.08).length}/${toCheck.length} look like ships`
          : 'No vision result (image fetch or Workers AI failed)',
      });
    } else {
      steps.push({ step: 'vision_resnet50', status: 'skipped', detail: this.ai ? 'nothing to check' : 'no AI binding' });
    }

    const verified: VerifiedVesselPhoto[] = [];
    for (const c of accepted) {
      const v = visionByUrl.get(c.directUrl);
      if (visionChecked && visionByUrl.has(c.directUrl) && v && v.score < 0.08) {
        rejected.push({
          title: c.title,
          directUrl: c.directUrl,
          sourceRegistry: c.sourceRegistry,
          reason: `VISION_NO_SHIP_${(v.labels[0]?.label || 'unknown').replace(/\W+/g, '_').toUpperCase()}`,
        });
        continue;
      }
      // Beyond the vision budget we only keep photos when no check ran at all.
      if (visionChecked && !visionByUrl.has(c.directUrl)) continue;
      // A name-only match is never enough without a vision confirmation that it shows a ship.
      if (!c.evidence.some((e) => STRONG_IDENTITY.includes(e)) && !(v && v.score >= 0.08)) {
        rejected.push({ title: c.title, directUrl: c.directUrl, sourceRegistry: c.sourceRegistry, reason: 'UNIQUE_NAME_NEEDS_VISION_CONFIRMATION' });
        continue;
      }
      if (v && v.score >= 0.08 && !c.evidence.includes('vision_ship')) c.evidence.push('vision_ship');
      const { _mime, ...clean } = c;
      void _mime;
      verified.push({
        ...clean,
        angleTag: classifyAngleTag(`${c.title} ${c.description}`, verified.length),
        matchScore: VesselPhotoAgent.scoreCandidate(c, v?.score ?? 0),
        visionLabels: v?.labels ?? null,
      });
    }
    verified.sort((a, b) => b.matchScore - a.matchScore);

    return {
      query: q,
      wikidata: wd,
      verified: verified.slice(0, this.maxVerified),
      rejected,
      steps,
      visionChecked,
      notices: verified.slice(0, this.maxVerified).some((v) => v.sourceRegistry.startsWith('Openverse'))
        ? [OPENVERSE_NOTICE]
        : [],
      generatedAtUtc: new Date().toISOString(),
    };
  }
}

export function runVesselPhotoAgent(
  query: VesselPhotoQuery,
  opts: VesselPhotoAgentOptions = {}
): Promise<VesselPhotoAgentReport> {
  return new VesselPhotoAgent(opts).run(query);
}
