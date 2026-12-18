import { describe, expect, it } from 'vitest';
import { readCoreChatReply } from '../../src/voice/coreChatStream';

function sseResponse(chunks: string[]): Response {
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(c) {
        for (const ch of chunks) c.enqueue(enc.encode(ch));
        c.close();
      },
    }),
    { headers: { 'content-type': 'text/event-stream; charset=utf-8' } }
  );
}

describe('Prompt 19: reading the streamed Core reply', () => {
  it('shows status lines and the text word by word, then returns the done payload', async () => {
    const statuses: string[] = [];
    const texts: string[] = [];
    const reply = await readCoreChatReply(
      sseResponse([
        'event: status\ndata: {"tool":"find_port","text":"Liman aranıyor…"}\n\n',
        'event: token\ndata: {"text":"Pire "}\n\nevent: tok',
        'en\ndata: {"text":"GRPIR."}\n\n',
        'event: done\ndata: {"status":200,"ok":true,"answerText":"Pire GRPIR."}\n\n',
      ]),
      { onStatus: (t) => statuses.push(t), onText: (t) => texts.push(t) }
    );
    expect(statuses).toEqual(['Liman aranıyor…']);
    expect(texts).toEqual(['Pire ', 'Pire GRPIR.']);
    expect(reply).toEqual({ status: 200, data: { ok: true, answerText: 'Pire GRPIR.' } });
  });

  it('carries the real HTTP status of an error inside the stream', async () => {
    const reply = await readCoreChatReply(sseResponse(['event: done\ndata: {"status":429,"ok":false,"error":"DAILY_BUDGET_REACHED"}\n\n']));
    expect(reply.status).toBe(429);
    expect(reply.data?.error).toBe('DAILY_BUDGET_REACHED');
  });

  it('reads a plain JSON reply from older deployments', async () => {
    const reply = await readCoreChatReply(
      new Response(JSON.stringify({ ok: true, answerText: 'x' }), { headers: { 'content-type': 'application/json' } })
    );
    expect(reply).toEqual({ status: 200, data: { ok: true, answerText: 'x' } });
  });

  it('reports a stream cut before the end as incomplete, keeping the text', async () => {
    const reply = await readCoreChatReply(sseResponse(['event: token\ndata: {"text":"Yarım"}\n\n']));
    expect(reply.status).toBe(502);
    expect(reply.data).toMatchObject({ error: 'CORE_STREAM_INCOMPLETE', partialText: 'Yarım' });
  });
});
