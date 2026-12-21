/**
 * CAELUS — WebAssembly dosyasını iş parçacığından (Web Worker) güvenle yükleme.
 *
 * Masaüstü kurulum paketine konmayan dosyalar (`desktop-on-demand.json`) yalnız ana pencerede
 * kurulan `fetch` üzerinden ilk kullanımda indirilir (`src/platform/dataAccess.ts`). İş parçacığının
 * kendi `fetch`'i bu yolu görmez: paketlenmemiş dosya için ya hata ya da WebAssembly olmayan bir
 * cevap alır. Bu modül önce dosyayı doğrudan dener; gelen baytlar WebAssembly değilse iş parçacığı
 * dosyayı ana pencereden ister, ana pencere de kendi `fetch`'iyle (gerekirse indirip SHA-256 ile
 * doğrulayarak) baytları geri yollar.
 *
 * Web'de hiçbir şey değişmez: dosya ilk denemede gelir, ana pencereye hiç soru gitmez.
 */

export const WORKER_ASSET_REQUEST = 'caelus-worker-asset-request' as const;
export const WORKER_ASSET_RESPONSE = 'caelus-worker-asset-response' as const;

/** Ana pencereden gelecek cevabı en çok bu kadar bekler (ilk indirme birkaç MB olabilir). */
export const WORKER_ASSET_TIMEOUT_MS = 120_000;

export interface WorkerAssetRequest {
  type: typeof WORKER_ASSET_REQUEST;
  assetRequestId: string;
  url: string;
}

export type WorkerAssetResponse =
  | { type: typeof WORKER_ASSET_RESPONSE; assetRequestId: string; ok: true; bytes: ArrayBuffer }
  | { type: typeof WORKER_ASSET_RESPONSE; assetRequestId: string; ok: false; error: string };

/** WebAssembly dosyaları `\0asm` ile başlar. */
export function isWasmBytes(bytes: ArrayBuffer): boolean {
  if (bytes.byteLength < 4) return false;
  const head = new Uint8Array(bytes, 0, 4);
  return head[0] === 0x00 && head[1] === 0x61 && head[2] === 0x73 && head[3] === 0x6d;
}

/** İş parçacığı tarafında ana pencereyle konuşan kapsam (test için daraltılmış). */
export interface WorkerScopeLike {
  postMessage: (message: unknown) => void;
  addEventListener: (type: 'message', listener: (ev: MessageEvent) => void) => void;
  removeEventListener: (type: 'message', listener: (ev: MessageEvent) => void) => void;
}

function isWorkerAssetResponse(data: unknown): data is WorkerAssetResponse {
  return (
    typeof data === 'object' &&
    data !== null &&
    (data as { type?: unknown }).type === WORKER_ASSET_RESPONSE &&
    typeof (data as { assetRequestId?: unknown }).assetRequestId === 'string'
  );
}

function workerScopeOrNull(): WorkerScopeLike | null {
  const g = globalThis as {
    WorkerGlobalScope?: unknown;
    window?: unknown;
    postMessage?: unknown;
    addEventListener?: unknown;
  };
  if (typeof g.WorkerGlobalScope === 'undefined' || typeof g.window !== 'undefined') return null;
  if (typeof g.postMessage !== 'function' || typeof g.addEventListener !== 'function') return null;
  return globalThis as unknown as WorkerScopeLike;
}

let requestCounter = 0;

/** İş parçacığından ana pencereye dosya sorar. */
export function requestAssetFromMainThread(
  url: string,
  scope: WorkerScopeLike,
  timeoutMs = WORKER_ASSET_TIMEOUT_MS
): Promise<ArrayBuffer> {
  requestCounter += 1;
  const assetRequestId = `asset-${Date.now()}-${requestCounter}`;
  return new Promise<ArrayBuffer>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const listener = (ev: MessageEvent) => {
      const data: unknown = ev.data;
      if (!isWorkerAssetResponse(data) || data.assetRequestId !== assetRequestId) return;
      scope.removeEventListener('message', listener);
      if (timer !== undefined) clearTimeout(timer);
      if (data.ok) resolve(data.bytes);
      else reject(new Error(data.error));
    };
    scope.addEventListener('message', listener);
    timer = setTimeout(() => {
      scope.removeEventListener('message', listener);
      reject(new Error(`WORKER_ASSET_TIMEOUT: ${url}`));
    }, timeoutMs);
    const request: WorkerAssetRequest = { type: WORKER_ASSET_REQUEST, assetRequestId, url };
    scope.postMessage(request);
  });
}

export interface FetchWasmDeps {
  fetchImpl?: typeof fetch;
  /** İş parçacığı kapsamı; `null` = ana pencere ya da node (sorulacak kimse yok). */
  scope?: WorkerScopeLike | null;
}

/**
 * WebAssembly baytlarını getirir. Doğrudan gelen cevap WebAssembly değilse ve bir iş parçacığındaysak
 * dosyayı ana pencereden ister. Hiçbir yoldan gelmezse hata verir; çağıran sahte sonuç üretmez.
 */
export async function fetchWasmBytes(url: string, deps: FetchWasmDeps = {}): Promise<ArrayBuffer> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const scope = deps.scope === undefined ? workerScopeOrNull() : deps.scope;
  let directError = 'WASM_NOT_FOUND';
  try {
    const res = await fetchImpl(url, { credentials: 'same-origin' });
    if (res.ok) {
      const bytes = await res.arrayBuffer();
      if (isWasmBytes(bytes)) return bytes;
      directError = 'WASM_BAD_MAGIC';
    } else {
      directError = `WASM_HTTP_${res.status}`;
    }
  } catch (err) {
    directError = String((err as Error)?.message || err);
  }
  if (!scope) throw new Error(`${directError}: ${url}`);
  const bytes = await requestAssetFromMainThread(url, scope);
  if (!isWasmBytes(bytes)) throw new Error(`WASM_BAD_MAGIC: ${url}`);
  return bytes;
}

/** Emscripten'in `instantiateWasm` kancası: baytlar elimizdeyken modülü kendimiz kurarız. */
export function emscriptenWasmOptions(url: string, bytes: ArrayBuffer) {
  return {
    locateFile: () => url,
    instantiateWasm(
      imports: WebAssembly.Imports,
      done: (instance: WebAssembly.Instance) => void
    ): Record<string, never> {
      void WebAssembly.instantiate(bytes, imports).then((result) => done(result.instance));
      return {};
    },
  };
}

/** Ana pencereden çalışan aynı uygulama içi `.wasm` yolu mu? Başka adrese hiçbir şey sorulmaz. */
export function isServableWasmUrl(url: string, appBaseUrl: string): boolean {
  try {
    const base = new URL(appBaseUrl);
    const target = new URL(url, appBaseUrl);
    return target.protocol === base.protocol && target.host === base.host && target.pathname.endsWith('.wasm');
  } catch {
    return false;
  }
}

/** Ana pencere: bir iş parçacığının dosya sorularını kendi `fetch`'iyle cevaplar. */
export function serveWorkerAssetRequests(
  worker: Pick<Worker, 'addEventListener' | 'postMessage'>,
  deps: { fetchImpl?: () => typeof fetch; appBaseUrl?: () => string } = {}
): void {
  const currentFetch = deps.fetchImpl ?? (() => globalThis.fetch.bind(globalThis));
  const baseUrl = deps.appBaseUrl ?? (() => globalThis.location?.href ?? '');
  worker.addEventListener('message', (ev: MessageEvent) => {
    const data: unknown = ev.data;
    if (
      typeof data !== 'object' ||
      data === null ||
      (data as { type?: unknown }).type !== WORKER_ASSET_REQUEST
    ) {
      return;
    }
    const { assetRequestId, url } = data as Partial<WorkerAssetRequest>;
    if (typeof assetRequestId !== 'string' || typeof url !== 'string') return;
    const reply = (msg: WorkerAssetResponse, transfer: Transferable[] = []) => worker.postMessage(msg, transfer);
    if (!isServableWasmUrl(url, baseUrl())) {
      reply({ type: WORKER_ASSET_RESPONSE, assetRequestId, ok: false, error: `WORKER_ASSET_REFUSED: ${url}` });
      return;
    }
    void (async () => {
      try {
        const res = await currentFetch()(url);
        if (!res.ok) throw new Error(`WASM_HTTP_${res.status}: ${url}`);
        const bytes = await res.arrayBuffer();
        if (!isWasmBytes(bytes)) throw new Error(`WASM_BAD_MAGIC: ${url}`);
        reply({ type: WORKER_ASSET_RESPONSE, assetRequestId, ok: true, bytes }, [bytes]);
      } catch (err) {
        reply({
          type: WORKER_ASSET_RESPONSE,
          assetRequestId,
          ok: false,
          error: String((err as Error)?.message || err),
        });
      }
    })();
  });
}
