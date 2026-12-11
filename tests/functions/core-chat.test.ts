import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractToolCalls, onRequestPost, parseHistory, CORE_CHAT_MODEL } from '../../functions/api/v1/core/chat';
import { CORRIDORS, formatCorridorAnswer, rankCorridors } from '../../functions/api/v1/core/_corridor_ranking';
import { runChatTool } from '../../functions/api/v1/core/_chat_tools';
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
  it('ranks only corridors with live weather and labels economics as assumptions', async () => {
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
    expect(result.assumptions.live).toBe(false);
    const tr = formatCorridorAnswer(result, 'tr');
    expect(tr).toContain('varsayım');
    expect(tr).toContain(first.name);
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
        expect(model).toBe(CORE_CHAT_MODEL);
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

  it('stops calling tools after the round limit and still answers', async () => {
    let n = 0;
    const ai = {
      run: vi.fn(async (_m: string, input: Record<string, unknown>) => {
        n++;
        if (input.tools) return { tool_calls: [{ name: 'find_port', arguments: { name: 'izmir' } }] };
        return { response: 'İzmir: TRIZM.' };
      }),
    };
    const res = await onRequestPost(ctx({ query: 'İzmir limanı' }, ai));
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.answerText).toBe('İzmir: TRIZM.');
    expect(n).toBe(5);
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
    expect(on.modelName).toBe(CORE_CHAT_MODEL);
  });
});

describe('port search', () => {
  it('matches Turkish spellings without exact accents', async () => {
    const r = await runChatTool(ctx({}), 'find_port', { name: 'Çeşme' });
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r.data)).toContain('TRCES');
  });
});
