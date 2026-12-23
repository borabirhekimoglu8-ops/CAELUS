// ---------------------------------------------------------------------------
// Streaming for CAELUS Core chat (Prompt 19, task 3).
//
// With `{ stream: true }` in the body, `POST /api/v1/core/chat` answers with Server-Sent Events:
//   event: status  data: {"tool":"find_port","text":"Liman aranıyor…"}   one per tool call
//   event: token   data: {"text":"…"}                                    answer text as it arrives
//   event: done    data: {"status":200, ...same JSON as the non-stream reply}
// The `done` payload is the authoritative answer; tokens are for showing it while it is written.
// ---------------------------------------------------------------------------

import type { CoreLocale } from './_locales';

export type StreamLocale = CoreLocale;

export interface CoreStreamEmitter {
  status(tool: string): void;
  token(text: string): void;
}

const STATUS_LINES: Record<string, Record<StreamLocale, string>> = {
  find_port: {
    tr: 'Liman aranıyor…',
    en: 'Looking up the port…',
    el: 'Αναζήτηση λιμένα…',
    fr: 'Recherche du port…',
    es: 'Buscando el puerto…',
    de: 'Hafen wird gesucht…',
    it: 'Ricerca del porto…',
    pl: 'Wyszukiwanie portu…',
    nb: 'Søker etter havnen…',
    hr: 'Traženje luke…',
    ru: 'Поиск порта…',
    uk: 'Пошук порту…',
    zh: '正在查询港口…',
    ar: 'جارٍ البحث عن الميناء…',
  },
  vessel_lookup: {
    tr: 'Gemi kaydı okunuyor…',
    en: 'Reading the ship record…',
    el: 'Ανάγνωση στοιχείων πλοίου…',
    fr: 'Lecture de la fiche du navire…',
    es: 'Leyendo el registro del buque…',
    de: 'Schiffsregister wird gelesen…',
    it: 'Lettura della scheda nave…',
    pl: 'Odczyt rejestru statku…',
    nb: 'Leser skipsregisteret…',
    hr: 'Čitanje zapisa broda…',
    ru: 'Чтение записи о судне…',
    uk: 'Читання даних про судно…',
    zh: '正在读取船舶档案…',
    ar: 'جارٍ قراءة سجل السفينة…',
  },
  port_entry_requirements: {
    tr: 'Giriş belgeleri çıkarılıyor…',
    en: 'Working out the entry documents…',
    el: 'Έγγραφα εισόδου…',
    fr: 'Documents d’entrée…',
    es: 'Calculando los documentos de entrada…',
    de: 'Einreisedokumente werden ermittelt…',
    it: 'Calcolo dei documenti d’ingresso…',
    pl: 'Ustalanie dokumentów wejścia…',
    nb: 'Finner innklareringsdokumenter…',
    hr: 'Utvrđivanje ulaznih dokumenata…',
    ru: 'Определение документов для захода…',
    uk: 'Визначення документів для заходу…',
    zh: '正在整理进港单证…',
    ar: 'جارٍ تحديد مستندات الدخول…',
  },
  check_port_entry: {
    tr: 'Giriş kuralları denetleniyor…',
    en: 'Checking the entry rules…',
    el: 'Έλεγχος κανόνων εισόδου…',
    fr: 'Vérification des règles d’entrée…',
    es: 'Comprobando las reglas de entrada…',
    de: 'Einreiseregeln werden geprüft…',
    it: 'Verifica delle regole d’ingresso…',
    pl: 'Sprawdzanie zasad wejścia…',
    nb: 'Kontrollerer innseilingsreglene…',
    hr: 'Provjera pravila ulaska…',
    ru: 'Проверка правил захода…',
    uk: 'Перевірка правил заходу…',
    zh: '正在核查进港规则…',
    ar: 'جارٍ التحقق من قواعد الدخول…',
  },
  marine_weather: {
    tr: 'Deniz durumu okunuyor…',
    en: 'Reading the sea state…',
    el: 'Ανάγνωση καιρού θάλασσας…',
    fr: 'Lecture de l’état de la mer…',
    es: 'Leyendo el estado de la mar…',
    de: 'Seegang und Wetter werden gelesen…',
    it: 'Lettura dello stato del mare…',
    pl: 'Odczyt stanu morza…',
    nb: 'Leser sjøtilstanden…',
    hr: 'Čitanje stanja mora…',
    ru: 'Чтение состояния моря…',
    uk: 'Зчитування стану моря…',
    zh: '正在读取海况…',
    ar: 'جارٍ قراءة حالة البحر…',
  },
  port_agents: {
    tr: 'Acenteler aranıyor…',
    en: 'Looking up agents…',
    el: 'Αναζήτηση πρακτόρων…',
    fr: 'Recherche des agents…',
    es: 'Buscando consignatarios…',
    de: 'Schiffsagenten werden gesucht…',
    it: 'Ricerca degli agenti marittimi…',
    pl: 'Wyszukiwanie agentów morskich…',
    nb: 'Søker etter skipsagenter…',
    hr: 'Traženje pomorskih agenata…',
    ru: 'Поиск судовых агентов…',
    uk: 'Пошук суднових агентів…',
    zh: '正在查询船务代理…',
    ar: 'جارٍ البحث عن الوكلاء الملاحيين…',
  },
  country_maritime_rules: {
    tr: 'Ülke kuralları okunuyor…',
    en: 'Reading the country rules…',
    el: 'Κανόνες χώρας…',
    fr: 'Lecture des règles du pays…',
    es: 'Leyendo las normas del país…',
    de: 'Ländervorschriften werden gelesen…',
    it: 'Lettura delle norme del paese…',
    pl: 'Odczyt przepisów krajowych…',
    nb: 'Leser nasjonale regler…',
    hr: 'Čitanje nacionalnih pravila…',
    ru: 'Чтение национальных правил…',
    uk: 'Читання національних правил…',
    zh: '正在读取国家海事规则…',
    ar: 'جارٍ قراءة قواعد الدولة…',
  },
  my_fleet: {
    tr: 'Filon okunuyor…',
    en: 'Reading your fleet…',
    el: 'Ανάγνωση στόλου…',
    fr: 'Lecture de votre flotte…',
    es: 'Leyendo tu flota…',
    de: 'Ihre Flotte wird gelesen…',
    it: 'Lettura della tua flotta…',
    pl: 'Odczyt Twojej floty…',
    nb: 'Leser flåten din…',
    hr: 'Čitanje vaše flote…',
    ru: 'Чтение вашего флота…',
    uk: 'Читання вашого флоту…',
    zh: '正在读取您的船队…',
    ar: 'جارٍ قراءة أسطولك…',
  },
  certificate_status: {
    tr: 'Sertifikalar denetleniyor…',
    en: 'Checking certificates…',
    el: 'Έλεγχος πιστοποιητικών…',
    fr: 'Vérification des certificats…',
    es: 'Comprobando certificados…',
    de: 'Zertifikate werden geprüft…',
    it: 'Verifica dei certificati…',
    pl: 'Sprawdzanie certyfikatów…',
    nb: 'Kontrollerer sertifikater…',
    hr: 'Provjera svjedodžbi…',
    ru: 'Проверка сертификатов…',
    uk: 'Перевірка сертифікатів…',
    zh: '正在检查证书…',
    ar: 'جارٍ التحقق من الشهادات…',
  },
  voyage_eta: {
    tr: 'Varış zamanı hesaplanıyor…',
    en: 'Working out the arrival time…',
    el: 'Υπολογισμός άφιξης…',
    fr: 'Calcul de l’heure d’arrivée…',
    es: 'Calculando la hora de llegada…',
    de: 'Ankunftszeit wird berechnet…',
    it: 'Calcolo dell’orario di arrivo…',
    pl: 'Obliczanie czasu przybycia…',
    nb: 'Beregner ankomsttid…',
    hr: 'Izračun vremena dolaska…',
    ru: 'Расчёт времени прибытия…',
    uk: 'Розрахунок часу прибуття…',
    zh: '正在计算预计抵港时间…',
    ar: 'جارٍ حساب وقت الوصول…',
  },
  app_action: {
    tr: 'Ekran açılıyor…',
    en: 'Opening the screen…',
    el: 'Άνοιγμα οθόνης…',
    fr: 'Ouverture de l’écran…',
    es: 'Abriendo la pantalla…',
    de: 'Ansicht wird geöffnet…',
    it: 'Apertura della schermata…',
    pl: 'Otwieranie ekranu…',
    nb: 'Åpner visningen…',
    hr: 'Otvaranje prikaza…',
    ru: 'Открытие экрана…',
    uk: 'Відкриття екрана…',
    zh: '正在打开页面…',
    ar: 'جارٍ فتح الشاشة…',
  },
  rank_ferry_corridors: {
    tr: 'Hatlar sıralanıyor…',
    en: 'Ranking the routes…',
    el: 'Κατάταξη γραμμών…',
    fr: 'Classement des lignes…',
    es: 'Ordenando las rutas…',
    de: 'Routen werden sortiert…',
    it: 'Ordinamento delle rotte…',
    pl: 'Szeregowanie tras…',
    nb: 'Rangerer rutene…',
    hr: 'Poredak ruta…',
    ru: 'Сортировка маршрутов…',
    uk: 'Сортування маршрутів…',
    zh: '正在排序航线…',
    ar: 'جارٍ ترتيب المسارات…',
  },
};

const GENERIC_STATUS: Record<StreamLocale, string> = {
  tr: 'Kaynaklara bakılıyor…',
  en: 'Checking the sources…',
  el: 'Έλεγχος πηγών…',
  fr: 'Consultation des sources…',
  es: 'Consultando las fuentes…',
  de: 'Quellen werden geprüft…',
  it: 'Controllo delle fonti…',
  pl: 'Sprawdzanie źródeł…',
  nb: 'Sjekker kildene…',
  hr: 'Provjera izvora…',
  ru: 'Проверка источников…',
  uk: 'Перевірка джерел…',
  zh: '正在核查来源…',
  ar: 'جارٍ مراجعة المصادر…',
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
