// ---------------------------------------------------------------------------
// Streaming for CAELUS Core chat (Prompt 19, task 3).
//
// With `{ stream: true }` in the body, `POST /api/v1/core/chat` answers with Server-Sent Events:
//   event: status  data: {"tool":"find_port","text":"Liman aranıyor…"}   one per tool call
//   event: token   data: {"text":"…"}                                    answer text as it arrives
//   event: done    data: {"status":200, ...same JSON as the non-stream reply}
// The `done` payload is the authoritative answer; tokens are for showing it while it is written.
// ---------------------------------------------------------------------------

export type StreamLocale = 'tr' | 'en' | 'el' | 'fr';

export interface CoreStreamEmitter {
  status(tool: string): void;
  token(text: string): void;
}

const STATUS_LINES: Record<string, Record<StreamLocale, string>> = {
  find_port: { tr: 'Liman aranıyor…', en: 'Looking up the port…', el: 'Αναζήτηση λιμένα…', fr: 'Recherche du port…' },
  vessel_lookup: { tr: 'Gemi kaydı okunuyor…', en: 'Reading the ship record…', el: 'Ανάγνωση στοιχείων πλοίου…', fr: 'Lecture de la fiche du navire…' },
  port_entry_requirements: { tr: 'Giriş belgeleri çıkarılıyor…', en: 'Working out the entry documents…', el: 'Έγγραφα εισόδου…', fr: 'Documents d’entrée…' },
  check_port_entry: { tr: 'Giriş kuralları denetleniyor…', en: 'Checking the entry rules…', el: 'Έλεγχος κανόνων εισόδου…', fr: 'Vérification des règles d’entrée…' },
  marine_weather: { tr: 'Deniz durumu okunuyor…', en: 'Reading the sea state…', el: 'Ανάγνωση καιρού θάλασσας…', fr: 'Lecture de l’état de la mer…' },
  port_agents: { tr: 'Acenteler aranıyor…', en: 'Looking up agents…', el: 'Αναζήτηση πρακτόρων…', fr: 'Recherche des agents…' },
  country_maritime_rules: { tr: 'Ülke kuralları okunuyor…', en: 'Reading the country rules…', el: 'Κανόνες χώρας…', fr: 'Lecture des règles du pays…' },
  my_fleet: { tr: 'Filon okunuyor…', en: 'Reading your fleet…', el: 'Ανάγνωση στόλου…', fr: 'Lecture de votre flotte…' },
  certificate_status: { tr: 'Sertifikalar denetleniyor…', en: 'Checking certificates…', el: 'Έλεγχος πιστοποιητικών…', fr: 'Vérification des certificats…' },
  voyage_eta: { tr: 'Varış zamanı hesaplanıyor…', en: 'Working out the arrival time…', el: 'Υπολογισμός άφιξης…', fr: 'Calcul de l’heure d’arrivée…' },
  app_action: { tr: 'Ekran açılıyor…', en: 'Opening the screen…', el: 'Άνοιγμα οθόνης…', fr: 'Ouverture de l’écran…' },
  rank_ferry_corridors: { tr: 'Hatlar sıralanıyor…', en: 'Ranking the routes…', el: 'Κατάταξη γραμμών…', fr: 'Classement des lignes…' },
};

const GENERIC_STATUS: Record<StreamLocale, string> = {
  tr: 'Kaynaklara bakılıyor…',
  en: 'Checking the sources…',
  el: 'Έλεγχος πηγών…',
  fr: 'Consultation des sources…',
};

export function statusLine(tool: string, language: StreamLocale): string {
  return STATUS_LINES[tool]?.[language] ?? GENERIC_STATUS[language];
}

/** Splits finished text into word-sized pieces (keeping the spaces) so the client can show it word by word. */
export function wordChunks(text: string): string[] {
  return text.match(/\S+\s*|\s+/g) ?? [];
}

function deltaFromEvent(json: unknown): string {
  if (!json || typeof json !== 'object') return '';
  const o = json as Record<string, unknown>;
  if (typeof o.response === 'string') return o.response;
  const choice = (o.choices as Array<{ delta?: { content?: unknown }; text?: unknown }> | undefined)?.[0];
  if (choice && typeof choice.delta?.content === 'string') return choice.delta.content;
  if (choice && typeof choice.text === 'string') return choice.text;
  return '';
}

/**
 * Reads a Workers AI streaming reply (SSE bytes; `{"response":"…"}` for classic models,
 * OpenAI-style `choices[0].delta.content` for gpt-oss and Gemma) and returns the whole text,
 * calling `onDelta` for every piece. Anything that is not a stream yields null.
 */
export async function readModelStream(raw: unknown, onDelta: (piece: string) => void): Promise<string | null> {
  if (!raw || typeof (raw as ReadableStream).getReader !== 'function') return null;
  const reader = (raw as ReadableStream<Uint8Array | string>).getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  const handleLine = (line: string) => {
    const t = line.trim();
    if (!t.startsWith('data:')) return;
    const data = t.slice(5).trim();
    if (!data || data === '[DONE]') return;
    try {
      const piece = deltaFromEvent(JSON.parse(data));
      if (piece) {
        text += piece;
        onDelta(piece);
      }
    } catch {
      // partial or non-JSON line: ignore
    }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += typeof value === 'string' ? value : decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    lines.forEach(handleLine);
  }
  if (buffer) handleLine(buffer);
  return text;
}

function sse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/**
 * Runs `handler` with an emitter that writes SSE events, and finishes the stream with a `done`
 * event that carries the handler's JSON reply and its HTTP status.
 */
export function streamCoreReply(handler: (emit: CoreStreamEmitter) => Promise<Response>, language: StreamLocale): Response {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  let chain: Promise<void> = Promise.resolve();
  const write = (s: string) => {
    chain = chain.then(() => writer.write(encoder.encode(s))).catch(() => undefined);
  };
  const emitter: CoreStreamEmitter = {
    status: (tool) => write(sse('status', { tool, text: statusLine(tool, language) })),
    token: (text) => {
      if (text) write(sse('token', { text }));
    },
  };
  void (async () => {
    let status = 500;
    let payload: unknown = { ok: false, error: 'CORE_STREAM_FAILED' };
    try {
      const res = await handler(emitter);
      status = res.status;
      payload = await res.json().catch(() => ({ ok: false, error: 'CORE_STREAM_BAD_REPLY' }));
    } catch (err) {
      payload = { ok: false, error: 'CORE_STREAM_FAILED', detail: err instanceof Error ? err.message : String(err) };
    }
    write(sse('done', { status, ...(payload as Record<string, unknown>) }));
    await chain;
    await writer.close().catch(() => undefined);
  })();
  return new Response(readable, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}
