import { describe, expect, it, vi } from 'vitest';

import {
  WORKER_ASSET_REQUEST,
  WORKER_ASSET_RESPONSE,
  emscriptenWasmOptions,
  fetchWasmBytes,
  isServableWasmUrl,
  isWasmBytes,
  requestAssetFromMainThread,
  serveWorkerAssetRequests,
  type WorkerScopeLike,
} from '../../src/platform/workerWasmAsset';

/** The smallest valid WebAssembly module: magic + version 1, no sections. */
function emptyWasm(): ArrayBuffer {
  return new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]).buffer;
}

function htmlBytes(): ArrayBuffer {
  return new TextEncoder().encode('<!doctype html><html></html>').buffer as ArrayBuffer;
}

/** A worker scope and the main window wired to each other through in-memory message passing. */
function pairedChannel() {
  const workerListeners = new Set<(ev: MessageEvent) => void>();
  const mainListeners = new Set<(ev: MessageEvent) => void>();
  const sentToMain: unknown[] = [];
  const scope: WorkerScopeLike = {
    postMessage: (message) => {
      sentToMain.push(message);
      queueMicrotask(() => mainListeners.forEach((l) => l({ data: message } as MessageEvent)));
    },
    addEventListener: (_t, l) => workerListeners.add(l),
    removeEventListener: (_t, l) => workerListeners.delete(l),
  };
  const worker = {
    addEventListener: (_t: string, l: (ev: MessageEvent) => void) => mainListeners.add(l),
    postMessage: (message: unknown) =>
      queueMicrotask(() => workerListeners.forEach((l) => l({ data: message } as MessageEvent))),
  } as unknown as Pick<Worker, 'addEventListener' | 'postMessage'>;
  return { scope, worker, sentToMain, workerListeners };
}

describe('workerWasmAsset', () => {
  it('recognises WebAssembly by its magic bytes', () => {
    expect(isWasmBytes(emptyWasm())).toBe(true);
    expect(isWasmBytes(htmlBytes())).toBe(false);
    expect(isWasmBytes(new ArrayBuffer(2))).toBe(false);
  });

  it('returns the bytes directly when the file is served (web build), asking nobody', async () => {
    const { scope, sentToMain } = pairedChannel();
    const fetchImpl = vi.fn(async () => new Response(emptyWasm(), { status: 200 }));
    const bytes = await fetchWasmBytes('/assets/highs-abc.wasm', { fetchImpl: fetchImpl as typeof fetch, scope });
    expect(isWasmBytes(bytes)).toBe(true);
    expect(sentToMain).toHaveLength(0);
  });

  it('asks the main window when the direct answer is not WebAssembly (desktop installer without the file)', async () => {
    const { scope, worker, sentToMain } = pairedChannel();
    const mainFetch = vi.fn(async () => new Response(emptyWasm(), { status: 200 }));
    serveWorkerAssetRequests(worker, {
      fetchImpl: () => mainFetch as unknown as typeof fetch,
      appBaseUrl: () => 'tauri://localhost/',
    });
    const workerFetch = vi.fn(async () => new Response(htmlBytes(), { status: 200 }));
    const bytes = await fetchWasmBytes('tauri://localhost/assets/highs-abc.wasm', {
      fetchImpl: workerFetch as unknown as typeof fetch,
      scope,
    });
    expect(isWasmBytes(bytes)).toBe(true);
    expect(sentToMain).toHaveLength(1);
    expect(sentToMain[0]).toMatchObject({ type: WORKER_ASSET_REQUEST, url: 'tauri://localhost/assets/highs-abc.wasm' });
    expect(mainFetch).toHaveBeenCalledWith('tauri://localhost/assets/highs-abc.wasm');
  });

  it('also asks the main window when the direct fetch fails outright', async () => {
    const { scope, worker } = pairedChannel();
    serveWorkerAssetRequests(worker, {
      fetchImpl: () => (async () => new Response(emptyWasm(), { status: 200 })) as unknown as typeof fetch,
      appBaseUrl: () => 'tauri://localhost/',
    });
    const workerFetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const bytes = await fetchWasmBytes('tauri://localhost/assets/highs-abc.wasm', {
      fetchImpl: workerFetch as unknown as typeof fetch,
      scope,
    });
    expect(isWasmBytes(bytes)).toBe(true);
  });

  it('fails instead of inventing a result when the main window cannot get the file either', async () => {
    const { scope, worker } = pairedChannel();
    serveWorkerAssetRequests(worker, {
      fetchImpl: () => (async () => new Response('offline', { status: 503 })) as unknown as typeof fetch,
      appBaseUrl: () => 'tauri://localhost/',
    });
    await expect(
      fetchWasmBytes('tauri://localhost/assets/highs-abc.wasm', {
        fetchImpl: (async () => new Response('', { status: 404 })) as unknown as typeof fetch,
        scope,
      })
    ).rejects.toThrow(/WASM_HTTP_503/);
  });

  it('throws on the main thread when there is no one to ask', async () => {
    await expect(
      fetchWasmBytes('/assets/highs-abc.wasm', {
        fetchImpl: (async () => new Response('', { status: 404 })) as unknown as typeof fetch,
        scope: null,
      })
    ).rejects.toThrow(/WASM_HTTP_404/);
  });

  it('refuses requests for other sites or non-wasm paths', async () => {
    expect(isServableWasmUrl('tauri://localhost/assets/highs-abc.wasm', 'tauri://localhost/')).toBe(true);
    expect(isServableWasmUrl('/assets/highs-abc.wasm', 'tauri://localhost/index.html')).toBe(true);
    expect(isServableWasmUrl('https://example.com/x.wasm', 'tauri://localhost/')).toBe(false);
    expect(isServableWasmUrl('tauri://localhost/desktop-on-demand.json', 'tauri://localhost/')).toBe(false);

    const { scope, worker } = pairedChannel();
    const mainFetch = vi.fn();
    serveWorkerAssetRequests(worker, {
      fetchImpl: () => mainFetch as unknown as typeof fetch,
      appBaseUrl: () => 'tauri://localhost/',
    });
    await expect(requestAssetFromMainThread('https://example.com/x.wasm', scope, 1_000)).rejects.toThrow(
      /WORKER_ASSET_REFUSED/
    );
    expect(mainFetch).not.toHaveBeenCalled();
  });

  it('ignores answers meant for another request and times out', async () => {
    vi.useFakeTimers();
    try {
      const { scope, workerListeners } = pairedChannel();
      const pending = requestAssetFromMainThread('/assets/highs-abc.wasm', scope, 50);
      const assertion = expect(pending).rejects.toThrow(/WORKER_ASSET_TIMEOUT/);
      workerListeners.forEach((l) =>
        l({ data: { type: WORKER_ASSET_RESPONSE, assetRequestId: 'someone-else', ok: true, bytes: emptyWasm() } } as MessageEvent)
      );
      await vi.advanceTimersByTimeAsync(60);
      await assertion;
      expect(workerListeners.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('builds the Emscripten hook from the fetched bytes', async () => {
    const opts = emscriptenWasmOptions('/assets/highs-abc.wasm', emptyWasm());
    expect(opts.locateFile()).toBe('/assets/highs-abc.wasm');
    const instance = await new Promise<WebAssembly.Instance>((resolve) => opts.instantiateWasm({}, resolve));
    expect(instance).toBeInstanceOf(WebAssembly.Instance);
  });
});
