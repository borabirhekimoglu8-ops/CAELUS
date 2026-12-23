// @vitest-environment jsdom
/**
 * Görev 12 PR 3 — Çevrimdışı Çekirdek.
 *
 * Uçak kipi kabul testi: çevrimiçi bir liman girişi denetiminin durumu cihazda saklanır; ağ
 * kesilince "MV X Pire'ye girebilir mi?" sorusu cihazdaki son veriyle ve gerçek Z3 (WASM) ile
 * yanıtlanır, yanıt kipi "yalnız kurallar" olarak gösterilir ve son verinin tarihi söylenir.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  EnteredCertificateFact,
  PortEntrySituationInput,
} from '../src/domain/portEntry/portEntryPrecheck';
import {
  OFFLINE_CORE_STORAGE_KEY,
  answerModeLabel,
  answerPortEntryOffline,
  etaFromQuery,
  loadOfflineSnapshot,
  looksLikePortEntryQuestion,
  rememberPortEntrySituation,
  resolveOfflineSituation,
  type SnapshotStorage,
} from '../src/core/offlineCore';
import { solvePortEntryWithZ3 } from '../src/domain/portEntry/z3PortEntryBrowser';
import type { AssistantScreenContext } from '../src/voice/dualBrainAssistant';

const CERT_KINDS = [
  'load-line',
  'pssc',
  'csscc',
  'csse',
  'cssr',
  'smc',
  'issc',
  'iopp',
  'iapp',
  'bwm',
  'mlc',
  'bunkers',
  'wreck',
  'clc',
  'ibc-cof',
  'igc-cof',
  'us-cofr',
  'eu-ihm',
];

function certs(expiry = '2027-06-01'): EnteredCertificateFact[] {
  return CERT_KINDS.map((kind) => ({ kind, present: true, expires_on: expiry }));
}

/** The situation the live port-entry tool returns as `solver_request` (same shape as decide.ts). */
function recordedSituation(): PortEntrySituationInput {
  return {
    vessel: {
      imo: '9357597',
      name: 'MV TEST CARGO',
      loa_m: 180.0,
      beam_m: 28.0,
      draft_m: 8.5,
      ship_type: 'container',
      gross_tonnage: 18_000,
      flag_iso2: 'TR',
      block_coeff: 0.75,
      approach_speed_kn: 6.0,
      fuel_sulphur_pct: 0.08,
      certificates: certs(),
    },
    port: {
      unlocode: 'GRPIR',
      name: 'Piraeus',
      country_iso2: 'GR',
      in_eca: true,
      berth_max_loa_m: 220.0,
      berth_max_beam_m: 32.5,
      depth_m: 12.5,
      tide_m: 0.2,
      required_min_ukc_m: 1.0,
    },
    eta_date: '2026-12-20',
    days_in_port: 2,
    forecast_at_eta: { hs_m: 1.0, wind_kn: 18.0 },
  };
}

function memoryStorage(): SnapshotStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
}

const SAVED_AT = '2026-12-16T09:30:00.000Z';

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

describe('offline core snapshot', () => {
  it('stores the situation without certificates and keeps one entry per ship and port', () => {
    const store = memoryStorage();
    rememberPortEntrySituation(recordedSituation(), SAVED_AT, store);
    rememberPortEntrySituation({ ...recordedSituation(), days_in_port: 3 }, '2026-12-16T10:00:00.000Z', store);
    const snap = loadOfflineSnapshot(store);
    expect(snap.situations).toHaveLength(1);
    expect(snap.situations[0].imo).toBe('9357597');
    expect(snap.situations[0].unlocode).toBe('GRPIR');
    expect(snap.situations[0].savedAtIso).toBe('2026-12-16T10:00:00.000Z');
    expect(snap.situations[0].input.days_in_port).toBe(3);
    // Certificates are read fresh from this device's certificate store when answering.
    expect(snap.situations[0].input.vessel.certificates).toBeNull();
    expect(store.data.has(OFFLINE_CORE_STORAGE_KEY)).toBe(true);
  });

  it('ignores a corrupted snapshot and situations without ship or port codes', () => {
    const store = memoryStorage();
    store.setItem(OFFLINE_CORE_STORAGE_KEY, '{not json');
    expect(loadOfflineSnapshot(store).situations).toEqual([]);
    const blank = recordedSituation();
    blank.vessel.imo = null;
    blank.port.unlocode = null;
    rememberPortEntrySituation(blank, SAVED_AT, store);
    expect(loadOfflineSnapshot(store).situations).toEqual([]);
  });

  it('finds ship and port by IMO, name, UN/LOCODE or an app-resolved port code', () => {
    const store = memoryStorage();
    rememberPortEntrySituation(recordedSituation(), SAVED_AT, store);
    const snap = loadOfflineSnapshot(store);
    expect(resolveOfflineSituation('9357597 GRPIR', snap)?.situation.unlocode).toBe('GRPIR');
    expect(resolveOfflineSituation('MV Test Cargo Piraeus limanına girebilir mi?', snap)).not.toBeNull();
    expect(resolveOfflineSituation("MV TEST CARGO Pire'ye girebilir mi?", snap)).toBeNull();
    expect(resolveOfflineSituation("MV TEST CARGO Pire'ye girebilir mi?", snap, ['GRPIR'])).not.toBeNull();
    expect(resolveOfflineSituation('MV OTHER Piraeus', snap)).toBeNull();
  });

  it('composes ship facts and port facts from two different checks and dates it by the older one', () => {
    const store = memoryStorage();
    const shipOnly = recordedSituation();
    shipOnly.port = { unlocode: 'TRKUS', name: 'Kusadasi' };
    rememberPortEntrySituation(shipOnly, '2026-12-15T08:00:00.000Z', store);
    const portOnly = recordedSituation();
    portOnly.vessel = { imo: '9111111', name: 'MV ANOTHER' };
    rememberPortEntrySituation(portOnly, SAVED_AT, store);
    const r = resolveOfflineSituation('9357597 GRPIR', loadOfflineSnapshot(store));
    expect(r?.composed).toBe(true);
    expect(r?.situation.input.vessel.loa_m).toBe(180);
    expect(r?.situation.input.port.depth_m).toBe(12.5);
    expect(r?.situation.savedAtIso).toBe('2026-12-15T08:00:00.000Z');
  });

  it('recognizes port-entry questions and dates in them', () => {
    expect(looksLikePortEntryQuestion("MV X Pire'ye girebilir mi?")).toBe(true);
    expect(looksLikePortEntryQuestion('Is MV X allowed into Piraeus?')).toBe(true);
    expect(looksLikePortEntryQuestion('Hava nasıl?')).toBe(false);
    expect(etaFromQuery('2026-12-28 tarihinde girebilir mi')).toBe('2026-12-28');
    expect(etaFromQuery('yarın')).toBeNull();
  });

  it('labels each answer mode in all four languages', () => {
    expect(answerModeLabel('çevrimiçi', 'tr')).toBe('Yanıt: çevrimiçi');
    expect(answerModeLabel('cihazda', 'tr')).toBe('Yanıt: cihazda');
    expect(answerModeLabel('yalnız kurallar', 'tr')).toBe('Yanıt: yalnız kurallar');
    expect(answerModeLabel('yalnız kurallar', 'en')).toBe('Answered: rules only');
    expect(answerModeLabel('cihazda', 'el')).toBe('Απάντηση: στη συσκευή');
    expect(answerModeLabel('çevrimiçi', 'fr')).toBe('Réponse : en ligne');
  });
});

describe('offline port-entry answer with real Z3', () => {
  it('decides "is MV X allowed into Piraeus?" on the device with Z3 and says how old the data is', async () => {
    const store = memoryStorage();
    rememberPortEntrySituation(recordedSituation(), SAVED_AT, store);
    const answer = await answerPortEntryOffline('Is MV TEST CARGO allowed into Piraeus?', 'en', {
      snapshot: loadOfflineSnapshot(store),
      certificatesFor: (imo) => (imo === '9357597' ? certs() : []),
      solve: (input) => solvePortEntryWithZ3(input, { preferDaemon: false }),
    });
    expect(answer).not.toBeNull();
    expect(answer!.verdict).toBe('ALLOWED');
    expect(answer!.answerMode).toBe('yalnız kurallar');
    expect(answer!.lastDataIso).toBe(SAVED_AT);
    expect(answer!.answerText).toContain('last data 2026-12-16 09:30 UTC');
    expect(answer!.citations[0]).toMatch(/^Z3 /);
  }, 60_000);

  it('turns into NOT_ALLOWED when a certificate on the device expires before arrival', async () => {
    const store = memoryStorage();
    rememberPortEntrySituation(recordedSituation(), SAVED_AT, store);
    const answer = await answerPortEntryOffline("MV TEST CARGO Pire'ye girebilir mi?", 'tr', {
      snapshot: loadOfflineSnapshot(store),
      portCodesInQuery: ['GRPIR'],
      certificatesFor: () => certs('2026-12-01'),
      solve: (input) => solvePortEntryWithZ3(input, { preferDaemon: false }),
    });
    expect(answer!.verdict).toBe('NOT_ALLOWED');
    expect(answer!.answerText).toContain('son veri 2026-12-16 09:30 UTC');
  }, 60_000);

  it('names the missing facts instead of deciding when no certificates are on the device', async () => {
    const store = memoryStorage();
    rememberPortEntrySituation(recordedSituation(), SAVED_AT, store);
    const answer = await answerPortEntryOffline('9357597 GRPIR girebilir mi', 'tr', {
      snapshot: loadOfflineSnapshot(store),
      certificatesFor: () => [],
      solve: (input) => solvePortEntryWithZ3(input, { preferDaemon: false }),
    });
    expect(answer!.verdict).toBe('UNKNOWN_INPUT');
    expect(answer!.citations[0]).toBe('CAELUS port-entry precheck');
  });

  it('returns null for a ship or port the device has never seen', async () => {
    const answer = await answerPortEntryOffline('Is MV NOWHERE allowed into Piraeus?', 'en', {
      snapshot: { version: 1, situations: [] },
      certificatesFor: () => [],
      solve: () => {
        throw new Error('must not run');
      },
    });
    expect(answer).toBeNull();
  });
});

describe('CAELUS Core with no network (airplane mode)', () => {
  const realFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    vi.restoreAllMocks();
    delete (globalThis as { isTauri?: unknown }).isTauri;
  });

  function saveCertificatesOnDevice(expiry = '2027-06-01'): void {
    localStorage.setItem(
      'caelus.ship-certificates.v1',
      JSON.stringify(
        CERT_KINDS.map((kind, i) => ({
          id: `c${i}`,
          imo: '9357597',
          kind,
          customTitle: null,
          number: null,
          issuedOn: '2025-06-01',
          expiresOn: expiry,
        }))
      )
    );
  }

  it('answers a port-entry question from the device with Z3 when the network fails', async () => {
    (globalThis as { isTauri?: unknown }).isTauri = true;
    rememberPortEntrySituation(recordedSituation(), SAVED_AT);
    saveCertificatesOnDevice();
    const fetchSpy = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const { executeDualBrainCommand } = await import('../src/voice/dualBrainAssistant');
    const result = await executeDualBrainCommand({
      query: "MV TEST CARGO Pire'ye girebilir mi?",
      language: 'tr',
      context: homeContext(),
    });
    // The desktop app tried the live API first (tauri://localhost counts as a live origin).
    expect(fetchSpy).toHaveBeenCalled();
    expect(result.answerMode).toBe('yalnız kurallar');
    expect(result.answerText).toContain('son veri 2026-12-16 09:30 UTC');
    expect(result.answerText).toContain('Ağ yok');
    expect(result.citations[0]).toMatch(/^Z3 /);
  }, 60_000);

  it('marks a live answer as online and keeps its port-entry situation for later', async () => {
    (globalThis as { isTauri?: unknown }).isTauri = true;
    saveCertificatesOnDevice();
    const calls: string[] = [];
    globalThis.fetch = (async (url: string) => {
      calls.push(String(url));
      if (calls.length === 1) {
        return new Response(JSON.stringify({ ok: true, needs_solver: true, solver_request: recordedSituation() }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({ ok: true, answerText: 'MV TEST CARGO Pire’ye girebilir.', citations: ['Z3'], grounded: true }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const { executeDualBrainCommand } = await import('../src/voice/dualBrainAssistant');
    const result = await executeDualBrainCommand({
      query: "MV TEST CARGO Pire'ye girebilir mi?",
      language: 'tr',
      context: homeContext(),
    });
    expect(result.answerMode).toBe('çevrimiçi');
    expect(calls.every((u) => u === '/api/v1/core/chat')).toBe(true);
    const snap = loadOfflineSnapshot();
    expect(snap.situations[0]?.imo).toBe('9357597');
    expect(snap.situations[0]?.unlocode).toBe('GRPIR');
  }, 60_000);

  it('answers from the device when the daily question limit is used up', async () => {
    (globalThis as { isTauri?: unknown }).isTauri = true;
    rememberPortEntrySituation(recordedSituation(), SAVED_AT);
    saveCertificatesOnDevice();
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: 'DAILY_BUDGET_REACHED' }), {
        status: 429,
        headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch;
    const { executeDualBrainCommand } = await import('../src/voice/dualBrainAssistant');
    const result = await executeDualBrainCommand({
      query: "MV TEST CARGO Pire'ye girebilir mi?",
      language: 'tr',
      context: homeContext(),
    });
    expect(result.answerMode).toBe('yalnız kurallar');
    expect(result.citations[0]).toMatch(/^Z3 /);
  }, 60_000);

  it('shows no answer mode on the daily-limit message when the device has no data for the question', async () => {
    (globalThis as { isTauri?: unknown }).isTauri = true;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: 'DAILY_BUDGET_REACHED' }), {
        status: 429,
        headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch;
    const { executeDualBrainCommand } = await import('../src/voice/dualBrainAssistant');
    const result = await executeDualBrainCommand({
      query: "MV UNKNOWN Pire'ye girebilir mi?",
      language: 'tr',
      context: homeContext(),
    });
    expect(result.answerText).toContain('bugünkü soru hakkını doldurdu');
    expect(result.answerMode).toBeUndefined();
  });

  it.each([
    ['the free AI allowance is used up', 429, 'AI_DAILY_QUOTA_REACHED', /ücretsiz hakkı doldu; saat \d{1,2}[:.]\d{2}/],
    ['the model fails', 502, 'WORKERS_AI_INFERENCE_FAILED', /şu an cevap veremiyor/],
  ])('says so instead of quoting an unrelated note when %s', async (_why, status, error, said) => {
    (globalThis as { isTauri?: unknown }).isTauri = true;
    const fetchSpy = vi.fn(async () =>
      new Response(JSON.stringify({ ok: false, error }), { status, headers: { 'content-type': 'application/json' } }));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    const { executeDualBrainCommand } = await import('../src/voice/dualBrainAssistant');
    const result = await executeDualBrainCommand({
      query: 'İstanbul Boğazı geçişinde nelere dikkat etmeliyim?',
      language: 'tr',
      context: {
        ...homeContext(),
        checkedSources: [{ id: 'ets', title: 'AB ETS karbon notu', category: 'regulation', sourceOrigin: 'test', markdownContent: 'İstanbul Boğazı geçişinde AB ETS karbon ücreti.' } as never],
      },
    });
    expect(fetchSpy).toHaveBeenCalled();
    expect(result.answerText).toMatch(said);
    expect(result.answerText).not.toContain('ETS');
    expect(result.citations).toEqual([]);
    expect(result.answerMode).toBeUndefined();
  });
});
