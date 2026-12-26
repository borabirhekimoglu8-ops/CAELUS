/**
 * CAELUS — Tek veri erişim modülü (web + Tauri yerel uygulama).
 *
 * Web'de hiçbir şey değişmez: `fetch('/api/...')` tarayıcının kendi `fetch`'i ile aynı kökene gider.
 * Tauri penceresinde (`apps/desktop`) bu modül bir kez kurulur ve karar burada verilir:
 *  - Yol, Rust tarafının bildirdiği yerel uçlardan biriyse (`local_api_routes`), istek cihazda
 *    yanıtlanır (`local_api` komutu); yanıtta `x-caelus-answered-by: cihazda` başlığı bulunur.
 *  - Değilse aynı istek canlı API'ye (`https://app.caelusmaritime.dev`) Tauri HTTP eklentisiyle gider.
 *  - Kurulum paketine konmayan büyük dosyalar (`desktop-on-demand.json`: fotoğraftan 3B maske modeli,
 *    ONNX Runtime WebAssembly, HiGHS eniyileyici WebAssembly, dünya kıyı çizgisi ve ölçülmüş limanlar) ilk kullanımda canlı siteden indirilir,
 *    SHA-256 ile doğrulanır ve uygulamanın önbelleğinde tutulur; sonraki açılışlarda çevrimdışı da
 *    çalışır. İş parçacıkları bu dosyaları `src/platform/workerWasmAsset.ts` ile ana pencereden ister.
 *  - `/api/` dışındaki her istek (statik dosyalar, 127.0.0.1:8787 yerel daemon, harici kaynaklar)
 *    olduğu gibi tarayıcı `fetch`'ine kalır.
 * Arayüz bileşenleri hiçbir koşulda çatallanmaz; hepsi aynı `fetch` çağrısını yapar.
 */

export const LIVE_API_ORIGIN = 'https://app.caelusmaritime.dev' as const;
export const ANSWERED_BY_HEADER = 'x-caelus-answered-by' as const;

export type AnswerMode = 'çevrimiçi' | 'cihazda';

export interface LocalRouteDescriptor {
  method: string;
  path: string;
}

export interface LocalApiResult {
  status: number;
  body: unknown;
}

/** `dist-desktop/desktop-on-demand.json` içindeki bir kayıt (scripts/prepare-desktop-dist.mjs yazar). */
export interface OnDemandAsset {
  path: string;
  sha256: string;
  bytes: number;
  contentType: string;
}

export interface OnDemandManifest {
  version: number;
  source: string;
  assets: OnDemandAsset[];
  /**
   * Path prefixes of data the installer leaves out because the site rebuilds it every month, so no
   * hash can be pinned: the app asks the live site and keeps the last answer for offline use.
   */
  live?: string[];
}

export const ON_DEMAND_MANIFEST_PATH = '/desktop-on-demand.json' as const;
export const ON_DEMAND_CACHE_NAME = 'caelus-desktop-on-demand-v1' as const;
export const LIVE_DATA_CACHE_NAME = 'caelus-desktop-live-data-v1' as const;

/** Rust `LocalApiRequest` ile aynı biçim. `body` yalnız JSON gövdeli isteklerde dolu. */
export interface LocalApiRequestPayload {
  method: string;
  path: string;
  body?: unknown;
}

/**
 * Yerel uca giden isteğin JSON gövdesini okur. Gövde yoksa `undefined`; JSON değilse `null`
 * (Rust tarafı 400 döner, istek sessizce canlı API'ye kaçmaz).
 */
export async function readJsonBody(input: RequestInfo | URL, init?: RequestInit): Promise<unknown> {
  let text: string | undefined;
  if (typeof init?.body === 'string') text = init.body;
  else if (init?.body == null && typeof Request !== 'undefined' && input instanceof Request && input.body) {
    text = await input.clone().text();
  } else if (init?.body != null) return null;
  if (text === undefined || text === '') return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export interface DataAccessDeps {
  /** Tauri `invoke('local_api', { request })`. `null` = yerel karşılık yok. */
  invokeLocal: (request: LocalApiRequestPayload) => Promise<LocalApiResult | null>;
  /** Canlı API'ye giden istek (Tauri HTTP eklentisi). */
  liveFetch: typeof fetch;
  /** Tarayıcının kendi `fetch`'i. */
  nativeFetch: typeof fetch;
  /** Sayfanın adresi (`tauri://localhost/...`, `http://tauri.localhost/...`). */
  appBaseUrl: string;
  /** İlk kullanımda indirilen dosyayı verir (yalnız Tauri). */
  onDemand?: (asset: OnDemandAsset) => Promise<Response>;
  /** Path prefixes answered by the live site. */
  liveDataPrefixes?: readonly string[];
  liveData?: (url: string, init?: RequestInit) => Promise<Response>;
  /** Yol → kayıt. */
  onDemandAssets?: ReadonlyMap<string, OnDemandAsset>;
}

/** Tauri penceresinde mi çalışıyoruz? `@tauri-apps/api` yüklemeden bakar (web paketine girmez). */
export function isTauriRuntime(): boolean {
  if (typeof globalThis === 'undefined') return false;
  const g = globalThis as { isTauri?: unknown; __TAURI_INTERNALS__?: unknown };
  return Boolean(g.isTauri) || typeof g.__TAURI_INTERNALS__ === 'object';
}

export function routeKey(method: string, path: string): string {
  const clean = path.split(/[?#]/)[0] || '/';
  const trimmed = clean.length > 1 ? clean.replace(/\/+$/, '') : clean;
  return `${method.toUpperCase()} ${trimmed}`;
}

function requestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) return init.method.toUpperCase();
  if (typeof Request !== 'undefined' && input instanceof Request) return input.method.toUpperCase();
  return 'GET';
}

function requestUrl(input: RequestInfo | URL, appBaseUrl: string): URL | null {
  try {
    if (typeof input === 'string') return new URL(input, appBaseUrl);
    if (input instanceof URL) return input;
    if (typeof Request !== 'undefined' && input instanceof Request) return new URL(input.url, appBaseUrl);
  } catch {
    return null;
  }
  return null;
}

/** `tauri://` gibi özel şemalarda `URL.origin` "null" döner; şema + sunucu karşılaştırılır. */
function isSameApp(url: URL, appBaseUrl: string): boolean {
  try {
    const base = new URL(appBaseUrl);
    return url.protocol === base.protocol && url.host === base.host;
  } catch {
    return false;
  }
}

/** Bir isteğin nereye gideceğini söyler; test ve teşhis için ayrı tutulur. */
export function planRequest(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  appBaseUrl: string,
  localRoutes: ReadonlySet<string>,
  onDemandPaths: ReadonlySet<string> = new Set(),
  liveDataPrefixes: readonly string[] = []
): { target: 'local' | 'live' | 'on-demand' | 'live-data' | 'native'; method: string; path: string; liveUrl?: string } {
  const method = requestMethod(input, init);
  const url = requestUrl(input, appBaseUrl);
  if (url && isSameApp(url, appBaseUrl) && method === 'GET' && onDemandPaths.has(url.pathname)) {
    return { target: 'on-demand', method, path: url.pathname, liveUrl: `${LIVE_API_ORIGIN}${url.pathname}` };
  }
  if (url && isSameApp(url, appBaseUrl) && method === 'GET' && liveDataPrefixes.some((p) => url.pathname.startsWith(p))) {
    return { target: 'live-data', method, path: url.pathname, liveUrl: `${LIVE_API_ORIGIN}${url.pathname}` };
  }
  if (!url || !isSameApp(url, appBaseUrl) || !url.pathname.startsWith('/api/')) {
    return { target: 'native', method, path: url?.pathname ?? '' };
  }
  const path = url.pathname;
  if (localRoutes.has(routeKey(method, path))) {
    return { target: 'local', method, path, liveUrl: `${LIVE_API_ORIGIN}${path}${url.search}` };
  }
  return { target: 'live', method, path, liveUrl: `${LIVE_API_ORIGIN}${path}${url.search}` };
}

function withAnswerMode(res: Response, mode: AnswerMode): Response {
  try {
    if (!res.headers.has(ANSWERED_BY_HEADER)) res.headers.set(ANSWERED_BY_HEADER, mode);
    return res;
  } catch {
    // Değişmez başlıklı yanıtlar: gövdeyi koruyarak kopyala.
    const headers = new Headers(res.headers);
    headers.set(ANSWERED_BY_HEADER, mode);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  }
}

/** Tauri penceresi için `fetch` yerine geçen işlev. */
export function createDataAccessFetch(deps: DataAccessDeps, localRoutes: ReadonlySet<string>): typeof fetch {
  const onDemandPaths = new Set(deps.onDemandAssets?.keys() ?? []);
  const routed = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const plan = planRequest(input, init, deps.appBaseUrl, localRoutes, onDemandPaths, deps.liveDataPrefixes);
    if (plan.target === 'native') return deps.nativeFetch(input, init);
    if (plan.target === 'live-data') {
      return deps.liveData && plan.liveUrl ? deps.liveData(plan.liveUrl, init) : deps.nativeFetch(input, init);
    }
    if (plan.target === 'on-demand') {
      const asset = deps.onDemandAssets?.get(plan.path);
      if (asset && deps.onDemand) return deps.onDemand(asset);
      return deps.nativeFetch(input, init);
    }
    if (plan.target === 'local') {
      const body = plan.method === 'GET' || plan.method === 'HEAD' ? undefined : await readJsonBody(input, init);
      const local = await deps.invokeLocal(
        body === undefined ? { method: plan.method, path: plan.path } : { method: plan.method, path: plan.path, body }
      );
      if (local) {
        return new Response(JSON.stringify(local.body), {
          status: local.status,
          headers: { 'content-type': 'application/json', [ANSWERED_BY_HEADER]: 'cihazda' },
        });
      }
    }
    const liveUrl = plan.liveUrl ?? `${LIVE_API_ORIGIN}${plan.path}`;
    const liveInput =
      typeof Request !== 'undefined' && input instanceof Request ? new Request(liveUrl, input) : liveUrl;
    const res = await deps.liveFetch(liveInput, init);
    return withAnswerMode(res, 'çevrimiçi');
  };
  return routed as typeof fetch;
}

/** Bir yanıtın hangi kipte geldiğini okur (arayüz "cihazda / çevrimiçi" gösterir). */
export function answerModeOf(res: Pick<Response, 'headers'>): AnswerMode | null {
  const v = res.headers.get(ANSWERED_BY_HEADER);
  return v === 'cihazda' || v === 'çevrimiçi' ? v : null;
}

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface OnDemandLoaderDeps {
  liveFetch: typeof fetch;
  /** `caches.open(...)`; önbellek yoksa `null`. */
  openCache: () => Promise<Pick<Cache, 'match' | 'put'> | null>;
  sha256Hex: (bytes: ArrayBuffer) => Promise<string>;
}

/**
 * İlk kullanımda indirilen dosyaları verir. Önbellekte varsa oradan, yoksa canlı siteden indirir;
 * SHA-256 kayıtla uyuşmazsa dosyayı kullanmaz ve önbelleğe koymaz.
 */
export function createOnDemandLoader(deps: OnDemandLoaderDeps): (asset: OnDemandAsset) => Promise<Response> {
  const inflight = new Map<string, Promise<ArrayBuffer>>();
  const load = async (asset: OnDemandAsset): Promise<ArrayBuffer> => {
    const key = `${LIVE_API_ORIGIN}${asset.path}`;
    const cache = await deps.openCache().catch(() => null);
    const cached = cache ? await cache.match(key).catch(() => undefined) : undefined;
    if (cached?.ok) {
      const bytes = await cached.arrayBuffer();
      if ((await deps.sha256Hex(bytes)) === asset.sha256) return bytes;
    }
    const res = await deps.liveFetch(key);
    if (!res.ok) throw new Error(`ON_DEMAND_HTTP_${res.status}: ${asset.path}`);
    const bytes = await res.arrayBuffer();
    const got = await deps.sha256Hex(bytes);
    if (got !== asset.sha256) throw new Error(`ON_DEMAND_SHA256_MISMATCH: ${asset.path}`);
    if (cache) {
      await cache
        .put(key, new Response(bytes.slice(0), { headers: { 'content-type': asset.contentType } }))
        .catch(() => undefined);
    }
    return bytes;
  };
  return async (asset) => {
    let p = inflight.get(asset.path);
    if (!p) {
      p = load(asset).finally(() => inflight.delete(asset.path));
      inflight.set(asset.path, p);
    }
    const bytes = await p;
    return new Response(bytes.slice(0), {
      status: 200,
      headers: { 'content-type': asset.contentType, 'content-length': String(bytes.byteLength) },
    });
  };
}

/**
 * Fetches monthly data from the live site. The last good answer is kept and served when the site
 * cannot be reached; the data carries its own date.
 */
export function createLiveDataLoader(
  deps: Pick<OnDemandLoaderDeps, 'liveFetch' | 'openCache'>
): (url: string, init?: RequestInit) => Promise<Response> {
  return async (url, init) => {
    const cache = await deps.openCache().catch(() => null);
    let res: Response | null = null;
    let failure: unknown;
    try {
      res = await deps.liveFetch(url, init);
    } catch (err) {
      failure = err;
    }
    if (res?.ok) {
      if (cache) await cache.put(url, res.clone()).catch(() => undefined);
      return res;
    }
    const kept = cache ? await cache.match(url).catch(() => undefined) : undefined;
    if (kept) return kept;
    if (res) return res;
    throw failure;
  };
}

async function readOnDemandManifest(nativeFetch: typeof fetch): Promise<OnDemandManifest | null> {
  try {
    const res = await nativeFetch(ON_DEMAND_MANIFEST_PATH);
    return res.ok ? ((await res.json()) as OnDemandManifest) : null;
  } catch {
    return null;
  }
}

let installed = false;

/**
 * Tauri penceresinde veri erişimini kurar. Web'de hiçbir şey yapmaz.
 * Tauri modülleri yalnız burada, dinamik olarak yüklenir; web giriş paketi büyümez.
 */
export async function installTauriDataAccess(): Promise<boolean> {
  if (installed || !isTauriRuntime() || typeof window === 'undefined') return installed;
  const [{ invoke }, http] = await Promise.all([import('@tauri-apps/api/core'), import('@tauri-apps/plugin-http')]);
  const routes = await invoke<LocalRouteDescriptor[]>('local_api_routes');
  const localRoutes = new Set(routes.map((r) => routeKey(r.method, r.path)));
  const nativeFetch = window.fetch.bind(window);
  const liveFetch = http.fetch as typeof fetch;
  const manifest = await readOnDemandManifest(nativeFetch);
  const onDemandAssets = new Map((manifest?.assets ?? []).map((a) => [a.path, a]));
  window.fetch = createDataAccessFetch(
    {
      invokeLocal: (request) => invoke<LocalApiResult | null>('local_api', { request }),
      liveFetch,
      nativeFetch,
      appBaseUrl: window.location.href,
      onDemandAssets,
      liveDataPrefixes: manifest?.live ?? [],
      liveData: createLiveDataLoader({
        liveFetch,
        openCache: async () => (typeof caches === 'undefined' ? null : caches.open(LIVE_DATA_CACHE_NAME)),
      }),
      onDemand: createOnDemandLoader({
        liveFetch,
        openCache: async () => (typeof caches === 'undefined' ? null : caches.open(ON_DEMAND_CACHE_NAME)),
        sha256Hex: async (bytes) => toHex(await crypto.subtle.digest('SHA-256', bytes)),
      }),
    },
    localRoutes
  );
  installed = true;
  return true;
}
