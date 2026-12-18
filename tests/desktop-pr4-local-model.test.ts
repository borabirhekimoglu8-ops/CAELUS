// @vitest-environment jsdom
/**
 * Görev 12 PR 4 — isteğe bağlı cihaz modeli.
 *
 * Model kurulu değilse hiçbir şey değişmez. Kuruluysa ve ağ yoksa (ya da günlük soru hakkı
 * dolmuşsa) liman girişi dışındaki sorular cihazdaki modele gider; yanıt "cihazda" kipindedir,
 * hangi modelin yanıtladığını ve canlı veri olmadığını söyler. Yerel uçlar Rust tarafındadır
 * (`apps/desktop/src-tauri/src/local_model.rs`); burada o uçların sözleşmesi denenir.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LOCAL_MODEL_ASK_PATH,
  LOCAL_MODEL_STATUS_PATH,
  answerWithLocalModel,
  askLocalModel,
  formatBytes,
  getLocalModelStatus,
  localModelCardText,
  localModelSystemPrompt,
  startLocalModelDownload,
  type LocalModelStatus,
} from '../src/core/localModel';
import type { AssistantScreenContext } from '../src/voice/dualBrainAssistant';

function status(ready: boolean): LocalModelStatus {
  return {
    ok: true,
    ready,
    model: {
      id: 'gemma-4-e2b-it-q4_0',
      name: 'Gemma 4 E2B (talimat, Q4_0)',
      publisher: 'Google DeepMind',
      license: 'Apache-2.0',
      license_url: 'https://www.apache.org/licenses/LICENSE-2.0',
      source_page: 'https://huggingface.co/ggml-org/gemma-4-E2B-it-GGUF',
      sha256: '8e30dff3ac4c8434c49a7036fa15564bdbb6044e42bf04550bf1a096ad7e6a52',
      approx_bytes: 2_840_000_000,
      ram_estimate_bytes: 3_500_000_000,
      installed: ready,
    },
    runtime: {
      name: 'caelus-local-model',
      engine: 'llama.cpp (MIT)',
      version: '0.1.0',
      published_for_platform: true,
      bytes: 5_300_000,
      installed: ready,
    },
    device: {
      target: 'x86_64-pc-windows-msvc',
      cpu_supported: true,
      cpu_requirement: 'AVX2, FMA, F16C',
      ram_total_bytes: null,
      ram_available_bytes: null,
    },
    download: { state: 'idle', part: null, received_bytes: 0, total_bytes: null, error: null },
  };
}

function json(body: unknown, statusCode = 200): Response {
  return new Response(JSON.stringify(body), { status: statusCode, headers: { 'content-type': 'application/json' } });
}

interface Call {
  url: string;
  body: Record<string, unknown> | null;
}

function localModelFetcher(ready: boolean, answer: string | null, calls: Call[] = []) {
  return async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url === LOCAL_MODEL_STATUS_PATH) return json(status(ready));
    if (url === LOCAL_MODEL_ASK_PATH) {
      return answer === null
        ? json({ ok: false, error: 'RUNTIME_ERROR' }, 502)
        : json({ ok: true, text: answer, model: 'Gemma 4 E2B (talimat, Q4_0)', model_license: 'Apache-2.0' });
    }
    throw new TypeError('Failed to fetch');
  };
}

describe('on-device model client', () => {
  it('reads the status the desktop app reports and ignores anything else', async () => {
    expect((await getLocalModelStatus(async () => json(status(false))))?.ready).toBe(false);
    expect(await getLocalModelStatus(async () => json({ hello: 1 }))).toBeNull();
    expect(await getLocalModelStatus(async () => json({}, 404))).toBeNull();
    expect(
      await getLocalModelStatus(async () => {
        throw new TypeError('Failed to fetch');
      })
    ).toBeNull();
  });

  it('asks for the download only with an explicit confirmation', async () => {
    const calls: Call[] = [];
    await startLocalModelDownload(async (url, init) => {
      calls.push({ url, body: JSON.parse(String(init?.body)) });
      return json({ ok: true }, 202);
    });
    expect(calls).toEqual([{ url: '/api/v1/desktop/local-model/download', body: { confirm: true } }]);
  });

  it('tells the model it has no live data and must not invent facts', () => {
    const prompt = localModelSystemPrompt('tr', 'Ekran: ana sayfa, Pire–Mikonos rotası');
    expect(prompt).toContain('canlı');
    expect(prompt).toContain('uydurma');
    expect(prompt).toContain('Pire–Mikonos');
    expect(localModelSystemPrompt('en', '')).toContain('Never invent');
  });

  it('answers in "cihazda" mode and says which model answered', async () => {
    const calls: Call[] = [];
    const reply = await answerWithLocalModel(
      'Pilotaj nedir?',
      'tr',
      'Ekran: ana sayfa',
      localModelFetcher(true, 'Pilotaj, gemiyi limana kılavuz kaptanın almasıdır.', calls)
    );
    expect(reply?.answerMode).toBe('cihazda');
    expect(reply?.answerText).toContain('kılavuz kaptan');
    expect(reply?.answerText).toContain('cihazdaki Gemma 4 E2B');
    expect(reply?.answerText).toContain('Canlı veri ve kaynak denetimi yok');
    expect(reply?.citations[0]).toBe('Gemma 4 E2B (talimat, Q4_0) (Apache-2.0, cihazda)');
    const ask = calls.find((c) => c.url === LOCAL_MODEL_ASK_PATH);
    expect(ask?.body?.question).toBe('Pilotaj nedir?');
    expect(String(ask?.body?.system)).toContain('Ekran: ana sayfa');
  });

  it('does not ask when the model is not installed, and gives up on a runtime error or empty text', async () => {
    const calls: Call[] = [];
    expect(await answerWithLocalModel('x', 'tr', '', localModelFetcher(false, 'yanıt', calls))).toBeNull();
    expect(calls.map((c) => c.url)).toEqual([LOCAL_MODEL_STATUS_PATH]);
    expect(await answerWithLocalModel('x', 'tr', '', localModelFetcher(true, null))).toBeNull();
    expect(await askLocalModel('x', '', localModelFetcher(true, '   '))).toBeNull();
  });

  it('formats download size and memory for the card in each language', () => {
    expect(formatBytes(2_840_000_000, 'tr')).toBe('2,84 GB');
    expect(formatBytes(2_840_000_000, 'en')).toBe('2.84 GB');
    expect(formatBytes(5_300_000, 'tr')).toBe('5,3 MB');
    expect(formatBytes(null)).toBe('—');
    for (const loc of ['tr', 'en', 'el', 'fr'] as const) {
      const t = localModelCardText(loc);
      expect(t.downloadButton.length).toBeGreaterThan(0);
      expect(t.cpuUnsupported('AVX2')).toContain('AVX2');
    }
  });
});

function homeContext(): AssistantScreenContext {
  return {
    screen: 'home',
    homeTab: 'passage',
    activeDrawer: null,
    viewMode: 'map3d',
    route: null,
    vessel: null,
    evalBundle: null,
    commercial: null,
    maintenance: null,
    selectedClassId: 'TURK_LOYDU',
    maintenanceScenario: 'baseline',
    checkedSources: [],
    speedOverrideKnots: null,
    offlineMode: false,
    watchlistAlertCount: 0,
  };
}

describe('CAELUS Core falls back to the on-device model', () => {
  const realFetch = globalThis.fetch;
  const QUERY = 'Pire limanında olmayan bir hizmet için ne yapmalıyım?';

  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    (globalThis as { isTauri?: unknown }).isTauri = true;
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    vi.restoreAllMocks();
    delete (globalThis as { isTauri?: unknown }).isTauri;
  });

  it('answers on the device when the network is down and the model is installed', async () => {
    const calls: Call[] = [];
    const local = localModelFetcher(true, 'Acenteye danışmanı öneririm.', calls);
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      if (String(url) === '/api/v1/core/chat') throw new TypeError('Failed to fetch');
      return local(String(url), init);
    }) as unknown as typeof fetch;
    const { executeDualBrainCommand } = await import('../src/voice/dualBrainAssistant');
    const result = await executeDualBrainCommand({ query: QUERY, language: 'tr', context: homeContext() });
    expect(result.answerMode).toBe('cihazda');
    expect(result.grounded).toBe(false);
    expect(result.answerText).toContain('Acenteye');
    expect(calls.some((c) => c.url === LOCAL_MODEL_ASK_PATH)).toBe(true);
  });

  it('answers on the device when today’s questions are used up', async () => {
    const local = localModelFetcher(true, 'Cihazdaki yanıt.');
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      if (String(url) === '/api/v1/core/chat') return json({ error: 'DAILY_BUDGET_REACHED' }, 429);
      return local(String(url), init);
    }) as unknown as typeof fetch;
    const { executeDualBrainCommand } = await import('../src/voice/dualBrainAssistant');
    const result = await executeDualBrainCommand({ query: QUERY, language: 'tr', context: homeContext() });
    expect(result.answerMode).toBe('cihazda');
    expect(result.answerText).toContain('Cihazdaki yanıt.');
  });

  it('keeps the daily-limit message when no model is installed', async () => {
    const local = localModelFetcher(false, 'kullanılmamalı');
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      if (String(url) === '/api/v1/core/chat') return json({ error: 'DAILY_BUDGET_REACHED' }, 429);
      return local(String(url), init);
    }) as unknown as typeof fetch;
    const { executeDualBrainCommand } = await import('../src/voice/dualBrainAssistant');
    const result = await executeDualBrainCommand({ query: QUERY, language: 'tr', context: homeContext() });
    expect(result.answerText).toContain('bugünkü soru hakkını doldurdu');
    expect(result.answerMode).toBeUndefined();
  });

  it('never calls the on-device model in the web version', async () => {
    delete (globalThis as { isTauri?: unknown }).isTauri;
    const calls: Call[] = [];
    const local = localModelFetcher(true, 'kullanılmamalı', calls);
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      if (String(url) === '/api/v1/core/chat') return json({ error: 'DAILY_BUDGET_REACHED' }, 429);
      return local(String(url), init);
    }) as unknown as typeof fetch;
    const { executeDualBrainCommand } = await import('../src/voice/dualBrainAssistant');
    await executeDualBrainCommand({ query: QUERY, language: 'tr', context: homeContext() });
    expect(calls).toEqual([]);
  });
});
