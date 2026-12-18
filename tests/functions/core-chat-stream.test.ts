import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { onRequestPost } from '../../functions/api/v1/core/chat';
import { readModelStream, statusLine, wordChunks } from '../../functions/api/v1/core/_stream';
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
          if (u.pathname === '/data/ports_index.json') return new Response(portsJson, { headers: { 'content-type': 'application/json' } });
          return new Response('not found', { status: 404 });
        },
      },
    },
    params: {},
  };
}

async function readEvents(res: Response): Promise<Array<{ event: string; data: Record<string, unknown> }>> {
  const text = await res.text();
  return text
    .split('\n\n')
    .filter((b) => b.trim())
    .map((block) => {
      const event = /event: (\w+)/.exec(block)?.[1] ?? '';
      const data = JSON.parse(/data: (.*)/.exec(block)?.[1] ?? '{}') as Record<string, unknown>;
      return { event, data };
    });
}

function sseStream(lines: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(c) {
      for (const l of lines) c.enqueue(enc.encode(l));
      c.close();
    },
  });
}

describe('Prompt 19: Core chat streaming', () => {
  it('streams the answer word by word and ends with the full JSON reply', async () => {
    const ai = { run: vi.fn(async () => ({ response: 'SOLAS denizde can güvenliği sözleşmesidir.' })) };
    const res = await onRequestPost(ctx({ query: 'SOLAS nedir?', stream: true }, ai));
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const events = await readEvents(res);
    const tokens = events.filter((e) => e.event === 'token').map((e) => e.data.text).join('');
    const done = events.at(-1)!;
    expect(done.event).toBe('done');
    expect(done.data.status).toBe(200);
    expect(done.data.answerText).toBe('SOLAS denizde can güvenliği sözleşmesidir.');
    expect(tokens).toBe(done.data.answerText);
    expect(events.filter((e) => e.event === 'token').length).toBeGreaterThan(1);
  });

  it('sends a short status line for each tool call before the answer', async () => {
    let round = 0;
    const ai = {
      run: vi.fn(async () => {
        round++;
        if (round === 1) return { tool_calls: [{ id: 'c1', name: 'find_port', arguments: { name: 'Pire' } }] };
        return { response: 'Pire limanının UN/LOCODE kodu GRPIR.' };
      }),
    };
    const res = await onRequestPost(ctx({ query: 'Pire limanının UN/LOCODE kodu ne?', stream: true }, ai));
    const events = await readEvents(res);
    const firstStatus = events.findIndex((e) => e.event === 'status');
    const firstToken = events.findIndex((e) => e.event === 'token');
    expect(firstStatus).toBeGreaterThanOrEqual(0);
    expect(events[firstStatus].data).toEqual({ tool: 'find_port', text: 'Liman aranıyor…' });
    expect(firstStatus).toBeLessThan(firstToken);
    expect(String(events.at(-1)!.data.answerText)).toContain('GRPIR');
  });

  it('passes errors through the done event with their HTTP status', async () => {
    const ai = { run: vi.fn(async () => { throw new Error('down'); }) };
    const events = await readEvents(await onRequestPost(ctx({ query: 'SOLAS nedir?', stream: true }, ai)));
    expect(events.at(-1)).toMatchObject({ event: 'done', data: { status: 502, ok: false } });
  });

  it('keeps the plain JSON reply when no stream is asked for', async () => {
    const ai = { run: vi.fn(async () => ({ response: 'ok' })) };
    const res = await onRequestPost(ctx({ query: 'SOLAS nedir?' }, ai));
    expect(res.headers.get('content-type')).toContain('application/json');
  });

  it('reads both Workers AI stream shapes', async () => {
    const pieces: string[] = [];
    const classic = await readModelStream(sseStream(['data: {"response":"Mer"}\n', 'data: {"response":"haba"}\n\ndata: [DONE]\n']), (p) => pieces.push(p));
    expect(classic).toBe('Merhaba');
    expect(pieces).toEqual(['Mer', 'haba']);
    const openai = await readModelStream(
      sseStream(['data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n', 'data: {"choices":[{"delta":{"content":"lo"}}]}\n\n']),
      () => undefined
    );
    expect(openai).toBe('Hello');
    expect(await readModelStream({ response: 'x' }, () => undefined)).toBeNull();
  });

  it('has status lines in every language and splits words keeping spaces', () => {
    expect(statusLine('marine_weather', 'en')).toBe('Reading the sea state…');
    expect(statusLine('unknown_tool', 'tr')).toBe('Kaynaklara bakılıyor…');
    expect(wordChunks('a b  c').join('')).toBe('a b  c');
  });
});
