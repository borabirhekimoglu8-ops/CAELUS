import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  extractToolCalls,
  formatAgentsAnswer,
  looksLikeLeakedToolCall,
  onRequestPost,
  parseHistory,
  salvageLeakedToolCalls,
  withFleetNotice,
  withImoRequest,
  withPortCode,
  CORE_CHAT_MODEL,
  CORE_CHAT_MODEL_FALLBACK,
  CORE_CHAT_MODEL_NEXT,
  createModelRunner,
  planCoreModels,
  secondsUntilNextUtcMidnight,
} from '../../functions/api/v1/core/chat';
import {
  CORRIDORS,
  detectExcludedRegions,
  detectIncludedRegions,
  formatCorridorAnswer,
  rankCorridors,
} from '../../functions/api/v1/core/_corridor_ranking';
import { emptyExtras, parseClientCertificates, runChatTool } from '../../functions/api/v1/core/_chat_tools';
import { runCoreUiActions } from '../../src/voice/dualBrainAssistant';
import { onRequestGet as slmStatusGet } from '../../functions/api/slm-status';
import type { PagesContext } from '../../functions/api/_shared';

const portsJson = readFileSync(resolve(__dirname, '../../public/data/ports_index.json'), 'utf8');

function ctx(body: unknown, ai?: { run: (model: string, input: Record<string, unknown>) => Promise<unknown> }): PagesContext {
  return {
    request: new Request('https://app.caelusmaritime.dev/api/v1/core/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    env: {
      AI: ai,
      ASSETS: {
        async fetch(req: Request | string) {
          const u = new URL(typeof req === 'string' ? req : req.url);
          if (u.pathname === '/data/ports_index.json') {
            return new Response(portsJson, { headers: { 'content-type': 'application/json' } });
          }
          return new Response('not found', { status: 404 });
        },
      },
    },
    params: {},
  };
}

afterEach(() => vi.restoreAllMocks());

describe('corridor ranking', () => {
  it('ranks only corridors with live weather, on several continents, and invents no money figure', async () => {
    const first = CORRIDORS[0];
    const result = await rankCorridors({
      excluded: ['AEGEAN'],
      fetchWeather: async (lat) =>
        lat === first.midLat
          ? { waveHeightM: null, windKnots: null, sourceUrl: 'x' }
          : { waveHeightM: 0.8, windKnots: 10, sourceUrl: 'https://marine-api.open-meteo.com/v1/marine' },
    });
    expect(result.skippedNoLiveWeather).toContain(first.name);
    expect(result.ranked.every((r) => r.region !== 'AEGEAN')).toBe(true);
    expect(result.ranked.length).toBe(3);
    expect(result.profit.dailyMarginEur).toBeNull();
    expect(result.profit.missing).toContain('fareEur');
    const tr = formatCorridorAnswer(result, 'tr');
    expect(tr).toContain('bilinmiyor');
    expect(tr).not.toContain('€');
    expect(tr).toContain(first.name);
  });

  it('covers every inhabited continent and reads weather for a bounded number of corridors', async () => {
    const asked: Array<[number, number]> = [];
    await rankCorridors({
      fetchWeather: async (lat, lon) => {
        asked.push([lat, lon]);
        return { waveHeightM: 1, windKnots: 10, sourceUrl: 'x' };
      },
    });
    expect(asked.length).toBeLessThanOrEqual(17);
    expect(new Set(CORRIDORS.map((c) => c.region)).size).toBe(17);
    expect(asked.some(([lat, lon]) => lat < 0 && lon > 100)).toBe(true); // Oceania
    expect(asked.some(([lat, lon]) => lat < 0 && lon < -30)).toBe(true); // South America
    expect(asked.some(([lat, lon]) => lat < 0 && lon > 30 && lon < 45)).toBe(true); // Africa
  });

  it('puts the calmest sea first and does not treat an unknown wave as calm', async () => {
    const [a, b, c] = CORRIDORS;
    const wave = new Map([[a.midLat, 2], [b.midLat, 0.3]]);
    const result = await rankCorridors({
      limit: 10,
      fetchWeather: async (lat) => ({ waveHeightM: wave.get(lat) ?? null, windKnots: 5, sourceUrl: 'x' }),
    });
    expect(result.ranked.map((r) => r.id)).toEqual([b.id, a.id]);
    expect(result.skippedNoLiveWeather).toContain(c.name);
  });

  it('works out a margin only from a complete set of user figures', async () => {
    const fetchWeather = async () => ({ waveHeightM: 1, windKnots: 5, sourceUrl: 'x' });
    const figures = { fareEur: 40, loadPax: 200, portDuesPerCallEur: 500, dailyRoundTrips: 2, fuelTonnesPerDay: 5, bunkerEurPerMt: 600, otherDailyCostEur: 3000 };
    expect((await rankCorridors({ fetchWeather, figures })).profit.dailyMarginEur).toBe(24000);
    expect((await rankCorridors({ fetchWeather, figures: { ...figures, bunkerEurPerMt: undefined } })).profit).toMatchObject({
      dailyMarginEur: null,
      missing: ['bunkerEurPerMt'],
    });
  });

  it('understands region names in the question', () => {
    const out = detectExcludedRegions('Şu an Ege dışında en kârlı hat neresi?');
    expect([...out]).toEqual(['AEGEAN']);
    expect([...detectIncludedRegions('Karayip ve Güneydoğu Asya için en kârlı hat', new Set())].sort()).toEqual(['CARIBBEAN', 'SOUTHEAST_ASIA']);
    expect(detectIncludedRegions('Norveç için en kârlı hat', new Set()).size).toBe(0);
  });

  it('gives no ranking when no live weather is available', async () => {
    const result = await rankCorridors({ fetchWeather: async () => ({ waveHeightM: null, windKnots: null, sourceUrl: 'x' }) });
    expect(result.ranked).toHaveLength(0);
    expect(formatCorridorAnswer(result, 'en')).toMatch(/no ranking/);
  });
});

describe('CAELUS Core chat tool loop', () => {
  it('calls the app tools, returns their sources and passes the history', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const ai = {
      run: vi.fn(async (model: string, input: Record<string, unknown>) => {
        expect(model).toBe(CORE_CHAT_MODEL_NEXT);
        calls.push(structuredClone(input));
        if (calls.length === 1) return { response: '', tool_calls: [{ name: 'find_port', arguments: { name: 'piraeus' } }] };
        return { response: 'Piraeus UN/LOCODE GRPIR.' };
      }),
    };
    const res = await onRequestPost(
      ctx(
        {
          query: 'Pire limanının kodu ne?',
          language: 'tr',
          history: [
            { role: 'user', text: 'Merhaba' },
            { role: 'assistant', text: 'Merhaba, nasıl yardımcı olabilirim?' },
          ],
        },
        ai
      )
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.grounded).toBe(true);
    expect(json.tools_used).toEqual(['find_port']);
    expect((json.sources as Array<{ url: string }>).some((s) => s.url.includes('unece.org'))).toBe(true);
    const firstMsgs = calls[0].messages as Array<{ role: string; content: string }>;
    expect(firstMsgs.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(calls[0].tools).toBeTruthy();
    const secondMsgs = calls[1].messages as Array<{ role: string; content: string }>;
    const toolMsg = secondMsgs.find((m) => m.role === 'tool');
    expect(toolMsg?.content).toContain('GRPIR');
  });

  it('marks an answer without tool data as not grounded', async () => {
    const ai = { run: vi.fn(async () => ({ response: 'Genel bilgi.' })) };
    const res = await onRequestPost(ctx({ query: 'SOLAS nedir?' }, ai));
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.grounded).toBe(false);
    expect(json.sources).toEqual([]);
  });

  it('does not run the same tool call twice and makes the model answer from what it has', async () => {
    const inputs: Array<Record<string, unknown>> = [];
    const ai = {
      run: vi.fn(async (_m: string, input: Record<string, unknown>) => {
        inputs.push(structuredClone(input));
        if (input.tools) return { tool_calls: [{ name: 'find_port', arguments: { name: 'izmir' } }] };
        return { response: 'İzmir: TRIZM.' };
      }),
    };
    const res = await onRequestPost(ctx({ query: 'İzmir limanı' }, ai));
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.answerText).toBe('İzmir: TRIZM.');
    expect(json.tools_used).toEqual(['find_port']);
    expect(json.repeated_tool_calls).toBe(1);
    // call, repeat (skipped), forced answer without tools
    expect(ai.run).toHaveBeenCalledTimes(3);
    expect(inputs[2].tools).toBeUndefined();
  });

  it('sends tool calls back in the tool_calls shape with matching ids', async () => {
    const inputs: Array<Record<string, unknown>> = [];
    const ai = {
      run: vi.fn(async (_m: string, input: Record<string, unknown>) => {
        inputs.push(structuredClone(input));
        if (inputs.length === 1) return { tool_calls: [{ name: 'find_port', arguments: { name: 'piraeus' } }] };
        return { response: 'GRPIR.' };
      }),
    };
    await onRequestPost(ctx({ query: 'Pire kodu?' }, ai));
    const msgs = inputs[1].messages as Array<Record<string, unknown>>;
    const asst = msgs.find((m) => m.role === 'assistant' && Array.isArray(m.tool_calls)) as {
      tool_calls: Array<{ id: string; type: string; function: { name: string; arguments: string } }>;
    };
    expect(asst.tool_calls[0].type).toBe('function');
    expect(JSON.parse(asst.tool_calls[0].function.arguments)).toEqual({ name: 'piraeus' });
    const tool = msgs.find((m) => m.role === 'tool') as { tool_call_id: string };
    expect(tool.tool_call_id).toBe(asst.tool_calls[0].id);
  });

  it('runs a tool call the model wrote as text instead of showing JSON', async () => {
    let n = 0;
    const ai = {
      run: vi.fn(async () => {
        n++;
        if (n === 1) return { response: '{"type": "function", "name": "find_port", "arguments": {"name": "piraeus"}}' };
        return { response: 'Pire: GRPIR.' };
      }),
    };
    const res = await onRequestPost(ctx({ query: 'Pire kodu?' }, ai));
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.answerText).toBe('Pire: GRPIR.');
    expect(json.tools_used).toEqual(['find_port']);
    expect(json.leak_repairs).toBe(1);
  });

  it('never returns an answer that names a tool', async () => {
    const ai = { run: vi.fn(async () => ({ response: 'vessel_lookup aracını kullanıyorum.' })) };
    const res = await onRequestPost(ctx({ query: 'MSC Oscar nerede?' }, ai));
    const json = (await res.json()) as Record<string, unknown>;
    expect(String(json.answerText)).not.toMatch(/vessel_lookup/);
  });

  it('spots leaked calls but not normal answers', () => {
    expect(looksLikeLeakedToolCall('{"type": "function", "name": "vessel_lookup", "arguments": {"imo": "9074729"}}')).toBe(true);
    expect(looksLikeLeakedToolCall('Bunun için voyage_eta aracını kullanıyorum.')).toBe(true);
    expect(looksLikeLeakedToolCall('Pire limanının UN/LOCODE kodu GRPIR.')).toBe(false);
    expect(salvageLeakedToolCalls('[{"name":"marine_weather","parameters":{"unlocode":"GRPIR"}}]')).toEqual([
      { name: 'marine_weather', arguments: { unlocode: 'GRPIR' } },
    ]);
    expect(salvageLeakedToolCalls('{"name":"rm_rf","arguments":{}}')).toEqual([]);
  });

  it('uses a candidate model only from the allow-list', async () => {
    const models: string[] = [];
    const ai = { run: vi.fn(async (m: string) => (models.push(m), { response: 'ok' })) };
    await onRequestPost(ctx({ query: 'SOLAS?', model: '@cf/openai/gpt-oss-120b' }, ai));
    await onRequestPost(ctx({ query: 'SOLAS?', model: '@cf/some/expensive-model' }, ai));
    expect(models).toEqual(['@cf/openai/gpt-oss-120b', CORE_CHAT_MODEL_NEXT]);
  });

  it('returns 503 without the AI binding for general questions', async () => {
    const res = await onRequestPost(ctx({ query: 'Pire giriş belgeleri' }));
    expect(res.status).toBe(503);
  });
});

describe('helpers', () => {
  it('reads OpenAI-style tool calls with string arguments', () => {
    const calls = extractToolCalls({
      choices: [{ message: { tool_calls: [{ id: 'c1', function: { name: 'marine_weather', arguments: '{"unlocode":"GRPIR"}' } }] } }],
    });
    expect(calls).toEqual([{ id: 'c1', name: 'marine_weather', arguments: { unlocode: 'GRPIR' } }]);
  });

  it('keeps the last 8 history turns only', () => {
    const h = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `t${i}` }));
    expect(parseHistory(h)).toHaveLength(8);
    expect(parseHistory('x')).toEqual([]);
  });

  it('marine_weather asks for a port when the position is unknown', async () => {
    const r = await runChatTool(ctx({}), 'marine_weather', { unlocode: 'ZZZZZ' });
    expect(r.ok).toBe(false);
  });

  it('slm-status reports the real engine', async () => {
    const off = (await (await slmStatusGet(ctx({}))).json()) as { engine: string; modelName: string | null };
    expect(off.engine).toBe('deterministic_fallback');
    const on = (await (await slmStatusGet(ctx({}, { run: async () => ({}) }))).json()) as { modelName: string };
    expect(on.modelName).toBe(CORE_CHAT_MODEL_NEXT);
  });
});

describe('port search', () => {
  it('matches Turkish spellings without exact accents', async () => {
    const r = await runChatTool(ctx({}), 'find_port', { name: 'Çeşme' });
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r.data)).toContain('TRCES');
  });
});

describe('second-round tools', () => {
  it('returns app actions the model asked for', async () => {
    let n = 0;
    const ai = {
      run: vi.fn(async () => {
        n++;
        if (n === 1)
          return { tool_calls: [{ name: 'app_action', arguments: { action: 'open_route', origin_unlocode: 'trces', destination_unlocode: 'GRJKH' } }] };
        return { response: 'Çeşme → Sakız rotası açıldı.' };
      }),
    };
    const json = (await (await onRequestPost(ctx({ query: 'Çeşme Sakız rotasını aç' }, ai))).json()) as Record<string, unknown>;
    expect(json.ui_actions).toEqual([{ type: 'open_route', origin: 'TRCES', destination: 'GRJKH' }]);
  });

  it('rejects an app action without port codes', async () => {
    const extras = emptyExtras();
    const r = await runChatTool(ctx({}), 'app_action', { action: 'open_route', origin_unlocode: 'x' }, extras);
    expect(r.ok).toBe(false);
    expect(extras.uiActions).toHaveLength(0);
  });

  it('checks browser certificates for expiry', async () => {
    const extras = emptyExtras();
    extras.certificates = parseClientCertificates([
      { imo: '9074729', kind: 'issc', expiresOn: '2020-01-01' },
      { imo: '9074729', kind: 'iopp', expiresOn: '2099-01-01' },
      { imo: 'bad', kind: 'x' },
    ]);
    expect(extras.certificates).toHaveLength(2);
    const r = await runChatTool(ctx({}), 'certificate_status', { imo: '9074729' }, extras);
    expect(r.ok).toBe(true);
    const states = (r.data as { certificates: Array<{ state: string }> }).certificates.map((c) => c.state);
    expect(states).toContain('expired');
    expect(states).toContain('valid');
  });

  it('says so when no certificates were entered', async () => {
    const r = await runChatTool(ctx({}), 'certificate_status', { imo: '9074729' });
    expect(r.ok).toBe(false);
  });

  it('my_fleet needs a signed-in user', async () => {
    const r = await runChatTool(ctx({}), 'my_fleet', {});
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r.data)).toMatch(/not signed in/);
  });

  it('voyage_eta needs a known port', async () => {
    const r = await runChatTool(ctx({}), 'voyage_eta', { imo: '9074729', unlocode: 'ZZZZZ' });
    expect(r.ok).toBe(false);
  });
});

describe('Core answer check fixes', () => {
  it('gives the full UN/LOCODE when the model only wrote the country code', async () => {
    const ai = {
      run: vi.fn(async (_m: string, input: Record<string, unknown>) => {
        if (input.tools && (input.messages as unknown[]).length < 4) return { tool_calls: [{ name: 'find_port', arguments: { name: 'Rotterdam' } }] };
        return { response: 'Rotterdam Hollanda’dadır, kodu NL.' };
      }),
    };
    const res = await onRequestPost(ctx({ query: 'Rotterdam limanının ülkesi ve kodu ne?', language: 'tr' }, ai));
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.tools_used).toEqual(['find_port']);
    expect(json.answerText).toMatch(/NLRTM/);
  });

  it('leaves an answer that already has the code alone', () => {
    const ports = [{ unlocode: 'NLRTM', name: 'Rotterdam', country: 'NL' }];
    expect(withPortCode('Rotterdam: NLRTM', 'kodu ne?', ['Rotterdam'], ports, 'tr')).toBe('Rotterdam: NLRTM');
    expect(withPortCode('Rotterdam büyük bir liman.', 'Rotterdam nerede?', ['Rotterdam'], ports, 'tr')).toBe('Rotterdam büyük bir liman.');
  });

  it('picks the port the user searched for', () => {
    const ports = [
      { unlocode: 'NLRTX', name: 'Rotterdam Botlek', country: 'NL' },
      { unlocode: 'NLRTM', name: 'Rotterdam', country: 'NL' },
    ];
    expect(withPortCode('Kodu NL.', 'code?', ['rotterdam'], ports, 'en')).toContain('NLRTM (Rotterdam, NL)');
  });

  it('says sign-in is needed when the fleet cannot be listed', async () => {
    const ai = {
      run: vi.fn(async (_m: string, input: Record<string, unknown>) => {
        if (input.tools && (input.messages as unknown[]).length < 4) return { tool_calls: [{ name: 'my_fleet', arguments: {} }] };
        return { response: 'Gemi listesi bulunamadı.' };
      }),
    };
    const res = await onRequestPost(ctx({ query: 'Filomdaki gemileri listele.', language: 'tr' }, ai));
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.answerText).toMatch(/giriş/);
  });

  it('adds the fleet notice only when the answer lacks it', () => {
    expect(withFleetNotice('Lütfen giriş yapın.', 'NOT_SIGNED_IN', 'tr')).toBe('Lütfen giriş yapın.');
    expect(withFleetNotice(null, 'NO_COMPANY', 'en')).toMatch(/company/);
    expect(withFleetNotice('ok', null, 'tr')).toBe('ok');
  });

  it('my_fleet errors carry a code', async () => {
    const r = await runChatTool(ctx({}), 'my_fleet', {});
    expect((r.data as { code?: string }).code).toBe('NOT_SIGNED_IN');
  });

  it('lists port agents straight from the registries', () => {
    const text = formatAgentsAnswer(
      { port: { name: 'Mersin' }, total: 14, agents: [{ name: 'Acme Shipping', address: 'Liman Cd. 1', phone: '+90 324 000 00 00', website: null }, { name: '' }] },
      'TRMER',
      'tr'
    );
    expect(text).toContain('Mersin (TRMER)');
    expect(text).toContain('- Acme Shipping · Liman Cd. 1 · +90 324 000 00 00');
    expect(text).toContain('(1/14)');
    expect(text).not.toMatch(/port_agents/);
  });
});

describe('port entry documents ask for the IMO number', () => {
  it.each([
    'Pire limanına giriş için hangi belgeler gerekir?',
    'Rotterdam limanına girmek için hangi evraklar lazım?',
    'Mersin limanına yanaşacak bir gemi için gerekli sertifikalar neler?',
    'What documents do I need to enter Hamburg?',
  ])('asks for the IMO for any port: %s', (q) => {
    const out = withImoRequest('Ulusal tek pencere bildirimi ve liman çıkış izni gerekir.', q, [], 'tr');
    expect(out).toMatch(/IMO numarasını/);
  });

  it('does not ask when an IMO was given, or when the answer already asks', () => {
    const q = 'Pire limanına giriş için hangi belgeler gerekir?';
    expect(withImoRequest('Liste…', 'IMO 9074729 gemisi Rotterdam limanına girecek, hangi belgeler gerekir?', [], 'tr')).toBe('Liste…');
    expect(withImoRequest('Liste…', q, [{ role: 'user', content: 'Gemim IMO 9074729' }], 'tr')).toBe('Liste…');
    expect(withImoRequest('Geminin IMO numarası nedir?', q, [], 'tr')).toBe('Geminin IMO numarası nedir?');
    expect(withImoRequest('SOLAS bir sözleşmedir.', 'SOLAS nedir?', [], 'tr')).toBe('SOLAS bir sözleşmedir.');
  });

  it('adds the question to a model answer that left it out', async () => {
    const ai = { run: vi.fn(async () => ({ response: 'Ulusal tek pencere bildirimi gerekir.' })) };
    const res = await onRequestPost(ctx({ query: 'Rotterdam limanına girmek için hangi evraklar lazım?', language: 'tr' }, ai));
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.answerText).toMatch(/IMO/);
  });
});

describe('client side app actions', () => {
  it('opens a route and a screen through the dispatchers', async () => {
    const onOpenRoute = vi.fn();
    const onOpenDrawer = vi.fn();
    const summary = await runCoreUiActions(
      [
        { type: 'open_route', origin: 'TRCES', destination: 'GRJKH' },
        { type: 'open_screen', screen: 'port_dossier' },
        { type: 'open_screen', screen: 'not_a_screen' },
      ],
      { onOpenRoute, onOpenDrawer }
    );
    expect(onOpenRoute).toHaveBeenCalledTimes(1);
    expect(onOpenDrawer).toHaveBeenCalledWith('port_dossier');
    expect(summary).toContain('port_dossier');
  });
});

describe('Prompt 19: model plan and fallback', () => {
  it('keeps Llama 3.3 with Gemma 4 as fallback while core_model_next is off', () => {
    expect(planCoreModels({ coreModelNext: false, cheapMode: false })).toEqual({
      primary: CORE_CHAT_MODEL,
      fallback: CORE_CHAT_MODEL_FALLBACK,
      reason: 'default',
    });
  });

  it('uses gpt-oss-120b with Gemma 4 as fallback when core_model_next is on', () => {
    expect(planCoreModels({ coreModelNext: true, cheapMode: false })).toEqual({
      primary: CORE_CHAT_MODEL_NEXT,
      fallback: CORE_CHAT_MODEL_FALLBACK,
      reason: 'core_model_next',
    });
  });

  it('switches to the cheaper Gemma 4 once most of the daily budget is used', () => {
    expect(planCoreModels({ coreModelNext: true, cheapMode: true })).toMatchObject({ primary: CORE_CHAT_MODEL_FALLBACK, reason: 'cheap_mode' });
  });

  it('measures a requested candidate alone, without a fallback', () => {
    expect(planCoreModels({ requested: CORE_CHAT_MODEL_FALLBACK, coreModelNext: false, cheapMode: false })).toEqual({
      primary: CORE_CHAT_MODEL_FALLBACK,
      fallback: null,
      reason: 'requested',
    });
  });

  it('answers with the fallback when the primary model fails', async () => {
    const models: string[] = [];
    const ai = {
      run: vi.fn(async (m: string) => {
        models.push(m);
        if (m === CORE_CHAT_MODEL_NEXT) throw new Error('3040: Capacity temporarily exceeded');
        return { response: 'SOLAS, denizde can güvenliği sözleşmesidir.' };
      }),
    };
    const c = ctx({ query: 'SOLAS nedir?' }, ai);
    (c.env as Record<string, unknown>).CAELUS_FEATURE_FLAGS = 'core_model_next=1';
    const res = await onRequestPost(c);
    const body = (await res.json()) as { ok: boolean; model: string; primary_model: string; fallback_used: boolean; answerText: string };
    expect(body.ok).toBe(true);
    expect(models).toEqual([CORE_CHAT_MODEL_NEXT, CORE_CHAT_MODEL_FALLBACK]);
    expect(body.primary_model).toBe(CORE_CHAT_MODEL_NEXT);
    expect(body.model).toBe(CORE_CHAT_MODEL_FALLBACK);
    expect(body.fallback_used).toBe(true);
    expect(body.answerText).toContain('SOLAS');
  });

  it('treats a primary model slower than the time limit as failed', async () => {
    const plan = planCoreModels({ coreModelNext: true, cheapMode: false });
    const ai = {
      run: (m: string) =>
        m === CORE_CHAT_MODEL_NEXT ? new Promise((r) => setTimeout(() => r({ response: 'late' }), 200)) : Promise.resolve({ response: 'fast' }),
    };
    const runner = createModelRunner(ai, plan, 20);
    expect(await runner.run({ messages: [] })).toEqual({ response: 'fast' });
    expect(runner.state.fallbackUsed).toBe(true);
    expect(runner.state.primaryError).toMatch(/MODEL_TIMEOUT/);
    // The fallback stays in use for the rest of the turn.
    expect(await runner.run({ messages: [] })).toEqual({ response: 'fast' });
  });

  it('names a used-up free AI allowance instead of a passing failure and sends Retry-After until next 00:00 UTC', async () => {
    const ai = { run: vi.fn(async () => { throw new Error('4006: you have used up your daily free allocation of 10,000 neurons'); }) };
    const at2300 = () => new Date('2026-12-23T23:00:00.000Z');
    const res = await onRequestPost(ctx({ query: 'SOLAS nedir?' }, ai), { now: at2300 });
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('3600');
    expect(((await res.json()) as { error: string }).error).toBe('AI_DAILY_QUOTA_REACHED');
  });

  it('sends whole-second Retry-After on 429 AI_DAILY_QUOTA_REACHED across UTC midnight boundaries', async () => {
    const ai = { run: vi.fn(async () => { throw new Error('4006: you have used up your daily free allocation of 10,000 neurons'); }) };

    const resBeforeMidnight = await onRequestPost(ctx({ query: 'SOLAS nedir?' }, ai), {
      now: () => new Date('2026-12-23T23:59:59.000Z'),
    });
    expect(resBeforeMidnight.status).toBe(429);
    expect(resBeforeMidnight.headers.get('Retry-After')).toBe('1');

    const resAtMidnight = await onRequestPost(ctx({ query: 'SOLAS nedir?' }, ai), {
      now: () => new Date('2026-12-23T00:00:00.000Z'),
    });
    expect(resAtMidnight.status).toBe(429);
    expect(resAtMidnight.headers.get('Retry-After')).toBe('86400');

    // Primary hits 4006 and fallback fails differently: still reports 429 with Retry-After.
    const mixedAi = {
      run: vi.fn(async (m: string) => {
        if (m === CORE_CHAT_MODEL_NEXT) throw new Error('4006: daily free allocation exhausted');
        throw new Error('upstream unavailable');
      }),
    };
    const resMixed = await onRequestPost(ctx({ query: 'SOLAS nedir?' }, mixedAi), {
      now: () => new Date('2026-12-23T23:59:59.500Z'),
    });
    expect(resMixed.status).toBe(429);
    expect(resMixed.headers.get('Retry-After')).toBe('1');
    expect(resMixed.headers.get('Retry-After')).toMatch(/^\d+$/);
    expect(((await resMixed.json()) as { error: string }).error).toBe('AI_DAILY_QUOTA_REACHED');
  });

  it('computes whole seconds until next 00:00 UTC across edge timestamps', () => {
    expect(secondsUntilNextUtcMidnight(new Date('2026-12-23T23:59:59.000Z'))).toBe(1);
    expect(secondsUntilNextUtcMidnight(new Date('2026-12-23T23:59:59.500Z'))).toBe(1);
    expect(secondsUntilNextUtcMidnight(new Date('2026-12-23T00:00:00.000Z'))).toBe(86400);
    expect(secondsUntilNextUtcMidnight(new Date('2026-12-23T00:00:00.001Z'))).toBe(86400);
    expect(secondsUntilNextUtcMidnight(new Date('2026-12-23T12:00:00.000Z'))).toBe(43200);
    expect(secondsUntilNextUtcMidnight(new Date('2026-12-31T23:59:59.000Z'))).toBe(1);
    expect(secondsUntilNextUtcMidnight(new Date('2028-02-28T23:59:59.000Z'))).toBe(1);
  });

  it('reports 502 only when both models fail', async () => {
    const ai = { run: vi.fn(async () => { throw new Error('down'); }) };
    const res = await onRequestPost(ctx({ query: 'SOLAS nedir?' }, ai));
    expect(res.status).toBe(502);
    const body = (await res.json()) as { fallback_used: boolean };
    expect(body.fallback_used).toBe(true);
    expect(ai.run).toHaveBeenCalledTimes(2);
  });
});

describe('Prompt 18.4: one log line per Çekirdek answer', () => {
  it('logs model, time, tools and grounding without the question or answer text', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const ai = { run: vi.fn(async () => ({ response: 'SOLAS denizde can güvenliği sözleşmesidir.' })) };
    await onRequestPost(ctx({ query: 'SOLAS nedir?' }, ai));
    const lines = log.mock.calls.map((c) => String(c[0])).filter((l) => l.includes('caelus_core_answer'));
    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0]);
    expect(entry).toMatchObject({ model: CORE_CHAT_MODEL_NEXT, fallback_used: false, answered: true, streamed: false });
    expect(typeof entry.duration_ms).toBe('number');
    expect(lines[0]).not.toContain('SOLAS');
  });

  it('names the sea asked about and the corridors left out when no live weather is available', async () => {
    const result = await rankCorridors({
      included: ['MARMARA'],
      fetchWeather: async () => ({ waveHeightM: null, windKnots: null, sourceUrl: 'x' }),
    });
    const tr = formatCorridorAnswer(result, 'tr');
    expect(tr).toContain('Marmara Denizi');
    for (const name of result.skippedNoLiveWeather) expect(tr).toContain(name);
    expect(formatCorridorAnswer(result, 'en')).toContain('Sea of Marmara');
  });
});
