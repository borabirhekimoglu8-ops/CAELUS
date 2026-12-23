import { CoreChatRequestSchema } from '../../../../src/contracts/coreChat';
import { jsonResponse, type PagesContext } from '../../_shared';
import { DAILY_CAPS, guardPaidEndpoint, readDailyCalls } from '../../_paid_guard';
import { loadRuntimeFeatureFlags } from '../flags';
import {
  detectExcludedRegions,
  detectIncludedRegions,
  formatCorridorAnswer,
  isCorridorProfitabilityQuery,
  rankCorridors,
} from './_corridor_ranking';
import {
  CHAT_TOOLS,
  CHAT_TOOL_NAMES,
  compactToolResult,
  emptyExtras,
  isKnownTool,
  parseClientCertificates,
  parseClientZ3Decisions,
  runChatTool,
  type ToolSource,
} from './_chat_tools';
import { ENTRY_DOCS_QUESTION, IMO_NUMBER, formatCountryEntryDocsAnswer, formatEntryDocsAnswer, isEntryDocsListQuestion, planEntryDocsCall } from './_entry_docs';
import { readModelStream, streamCoreReply, wordChunks, type CoreStreamEmitter } from './_stream';
import {
  planFromSeaMemory,
  writeToolResultToSeaMemory,
  type MemoryHitSummary,
} from './_planner';

// ---------------------------------------------------------------------------
// CAELUS Core chat (`POST /api/v1/core/chat`)
//
//   body: { query, language?, contextSummary?, history?: [{ role: 'user'|'assistant', text }],
//           clientData?: { certificates?: ShipCertificate[] } }   (certificates live in the browser)
//   reply: { answerText, sources, grounded, tools_used, ui_actions }
//
// 1. Corridor-profitability questions go straight to the corridor ranking (live Open-Meteo sea
//    state, planning assumptions labelled as such); no language model is involved.
// 2. Everything else goes to Cloudflare Workers AI (`env.AI`, no API key) with function calling.
//    The model can call the app's own APIs (ports, ships, port-entry requirements, weather, agents,
//    national rules, corridor ranking) and must answer only from what they return, or say it does
//    not know. The reply lists the sources the tools used.
// ---------------------------------------------------------------------------

/** Legacy main model, used again only if `core_model_next` is switched off (it failed every live check on 19 Dec 2026). */
export const CORE_CHAT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
/** Main model behind the `core_model_next` flag. */
export const CORE_CHAT_MODEL_NEXT = '@cf/openai/gpt-oss-120b';
/** Fallback when the main model fails or times out, and the cheaper model once most of today's budget is used. */
export const CORE_CHAT_MODEL_FALLBACK = '@cf/google/gemma-4-26b-a4b-it';
/**
 * Workers AI models with function calling that the answer check may ask for (`body.model`),
 * so a candidate can be measured on live data before it becomes the default. Anything else is ignored.
 * Western-origin models only (AGENTS.md): no Qwen, DeepSeek, GLM, Kimi or other Chinese-origin models.
 * tests/functions/core-western-models.test.ts fails if one is added.
 */
export const CORE_CHAT_MODEL_CANDIDATES = [CORE_CHAT_MODEL, CORE_CHAT_MODEL_NEXT, CORE_CHAT_MODEL_FALLBACK] as const;
/** A model call slower than this counts as failed and the fallback answers instead. */
export const MODEL_CALL_TIMEOUT_MS = 12_000;
/** Share of the daily chat budget after which the cheaper fallback model becomes the main one. */
const CHEAP_MODE_SHARE = 0.8;

export interface CoreModelPlan {
  primary: string;
  fallback: string | null;
  reason: 'requested' | 'core_model_next' | 'cheap_mode' | 'default';
}

/**
 * Which model answers and which one takes over on failure. A model named by the answer check is
 * used alone, so its score is its own; otherwise the flag and today's usage decide.
 */
export function planCoreModels(opts: { requested?: string; coreModelNext: boolean; cheapMode: boolean }): CoreModelPlan {
  const requested = opts.requested ?? '';
  if ((CORE_CHAT_MODEL_CANDIDATES as readonly string[]).includes(requested)) {
    return { primary: requested, fallback: null, reason: 'requested' };
  }
  if (opts.cheapMode) return { primary: CORE_CHAT_MODEL_FALLBACK, fallback: opts.coreModelNext ? CORE_CHAT_MODEL_NEXT : CORE_CHAT_MODEL, reason: 'cheap_mode' };
  if (opts.coreModelNext) return { primary: CORE_CHAT_MODEL_NEXT, fallback: CORE_CHAT_MODEL_FALLBACK, reason: 'core_model_next' };
  return { primary: CORE_CHAT_MODEL, fallback: CORE_CHAT_MODEL_FALLBACK, reason: 'default' };
}

interface AiRunner {
  run: (model: string, input: Record<string, unknown>) => Promise<unknown>;
}

/**
 * Runs one model call; when it throws or takes longer than `timeoutMs`, runs the same input on the
 * fallback. Once the fallback has answered it stays in use for the rest of the conversation turn.
 */
export function createModelRunner(ai: AiRunner, plan: CoreModelPlan, timeoutMs = MODEL_CALL_TIMEOUT_MS) {
  const state = { active: plan.primary, fallbackUsed: false, primaryError: null as string | null };
  const withTimeout = (model: string, input: Record<string, unknown>) =>
    new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`MODEL_TIMEOUT ${model} after ${timeoutMs} ms`)), timeoutMs);
      ai.run(model, input).then(
        (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        (e) => {
          clearTimeout(timer);
          reject(e);
        }
      );
    });
  return {
    state,
    async run(input: Record<string, unknown>): Promise<unknown> {
      if (state.fallbackUsed || !plan.fallback) return withTimeout(state.active, input);
      try {
        return await withTimeout(state.active, input);
      } catch (err) {
        state.primaryError = err instanceof Error ? err.message : String(err);
        state.active = plan.fallback;
        state.fallbackUsed = true;
        console.warn(JSON.stringify({ level: 'warn', event: 'caelus_core_model_fallback', primary: plan.primary, fallback: plan.fallback, message: state.primaryError }));
        return withTimeout(plan.fallback, input);
      }
    },
  };
}

/** Workers AI's answer when the free daily allowance is used up. It renews at 00:00 UTC. */
export const isAiQuotaError = (err: unknown): boolean =>
  /\b4006\b|daily free allocation/i.test(err instanceof Error ? err.message : String(err ?? ''));

/** Whole seconds from `now` until the next 00:00:00 UTC (when Workers AI's free daily allowance resets). */
export function secondsUntilNextUtcMidnight(now: Date = new Date()): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}

const MAX_TOOL_ROUNDS = 4;
const MAX_HISTORY_TURNS = 8;
/** The app gives up after 30 s; past this budget the model must answer with what it already has. */
const TOOL_TIME_BUDGET_MS = 18_000;

type ChatLocale = 'tr' | 'en' | 'el' | 'fr';

interface HistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

interface ToolCallRequest {
  id?: string;
  name: string;
  arguments: Record<string, unknown>;
}

interface WireToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; tool_calls?: WireToolCall[] }
  | { role: 'tool'; name: string; content: string; tool_call_id: string };

/** Same tool + same arguments = same call (argument order and case of string values do not matter). */
export function toolCallKey(name: string, args: Record<string, unknown>): string {
  const norm = Object.keys(args)
    .sort()
    .map((k) => [k, typeof args[k] === 'string' ? String(args[k]).trim().toLowerCase() : args[k]]);
  return `${name}:${JSON.stringify(norm)}`;
}

const TOOL_NAME_LEAK = new RegExp(`\\b(${CHAT_TOOL_NAMES.join('|')})\\b|"(type|name)"\\s*:\\s*"(function|${CHAT_TOOL_NAMES.join('|')})"`, 'i');

/** True when the "answer" is really a tool call written as text, or talks about the app's tools. */
export function looksLikeLeakedToolCall(text: string | null): boolean {
  if (!text) return false;
  const t = text.trim();
  if (/^[[{]/.test(t) && /"(name|function|arguments|parameters)"/.test(t)) return true;
  return TOOL_NAME_LEAK.test(t);
}

/** Recovers tool calls that the model wrote into its text instead of the tool_calls field. */
export function salvageLeakedToolCalls(text: string | null): ToolCallRequest[] {
  if (!text) return [];
  const t = text.trim();
  const start = t.search(/[[{]/);
  if (start < 0) return [];
  try {
    const parsed = JSON.parse(t.slice(start));
    const list = Array.isArray(parsed) ? parsed : [parsed];
    const out: ToolCallRequest[] = [];
    for (const item of list as Array<Record<string, unknown>>) {
      const fn = (item?.function as Record<string, unknown> | undefined) ?? item;
      const name = typeof fn?.name === 'string' ? fn.name : '';
      if (!isKnownTool(name)) continue;
      out.push({ name, arguments: parseArgs(fn.arguments ?? fn.parameters ?? {}) });
    }
    return out;
  } catch {
    return [];
  }
}

function parseArgs(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object') return raw as Record<string, unknown>;
  if (typeof raw === 'string') {
    try {
      const v = JSON.parse(raw);
      return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return {};
}

/** Reads tool calls from either Workers AI shape (`tool_calls`) or the OpenAI-style `choices` shape. */
export function extractToolCalls(raw: unknown): ToolCallRequest[] {
  if (!raw || typeof raw !== 'object') return [];
  const obj = raw as Record<string, unknown>;
  const list =
    (Array.isArray(obj.tool_calls) ? obj.tool_calls : null) ??
    (Array.isArray((obj.choices as Array<{ message?: { tool_calls?: unknown[] } }> | undefined)?.[0]?.message?.tool_calls)
      ? (obj.choices as Array<{ message: { tool_calls: unknown[] } }>)[0].message.tool_calls
      : []);
  const out: ToolCallRequest[] = [];
  for (const c of list as Array<Record<string, unknown>>) {
    const fn = (c.function as Record<string, unknown> | undefined) ?? c;
    const name = typeof fn.name === 'string' ? fn.name : '';
    if (!name) continue;
    out.push({ id: typeof c.id === 'string' ? c.id : undefined, name, arguments: parseArgs(fn.arguments) });
  }
  return out;
}

export function extractAiText(raw: unknown): string | null {
  if (!raw) return null;
  if (typeof raw === 'string') return raw.trim() || null;
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.response === 'string' && obj.response.trim()) return obj.response.trim();
    const choices = obj.choices as Array<{ message?: { content?: string } }> | undefined;
    if (Array.isArray(choices) && typeof choices[0]?.message?.content === 'string') {
      return choices[0].message.content.trim() || null;
    }
  }
  return null;
}

function parseLanguage(raw: unknown): ChatLocale {
  const l = String(raw || 'tr').toLowerCase();
  return l.startsWith('en') ? 'en' : l.startsWith('el') ? 'el' : l.startsWith('fr') ? 'fr' : 'tr';
}

export function parseHistory(raw: unknown): HistoryTurn[] {
  if (!Array.isArray(raw)) return [];
  const turns: HistoryTurn[] = [];
  for (const t of raw as Array<Record<string, unknown>>) {
    const role = t?.role === 'assistant' ? 'assistant' : t?.role === 'user' ? 'user' : null;
    const text = typeof t?.text === 'string' ? t.text : typeof t?.content === 'string' ? t.content : '';
    if (role && text.trim()) turns.push({ role, content: text.trim().slice(0, 800) });
  }
  return turns.slice(-MAX_HISTORY_TURNS);
}

function systemPrompt(language: ChatLocale, contextSummary: string, today: string): string {
  const langName = language === 'en' ? 'English' : language === 'el' ? 'Greek' : language === 'fr' ? 'French' : 'Turkish';
  return [
    `You are CAELUS Core, the operations desk of the CAELUS maritime app. Today is ${today}. Answer in ${langName}.`,
    'Use the tools for any fact about a specific port, ship, weather, agent, regulation, certificate or corridor. Call find_port first when the user names a port, then use its UN/LOCODE.',
    'Answer only from tool results and from what the user said. If the tools return nothing useful, say plainly that you do not have verified data and suggest what the user can give (for example the ship IMO). Never invent certificates, prices, positions, names or numbers.',
    'For port-entry documents you need the ship IMO; if it is missing, ask for it, and meanwhile you may give the country rules from country_maritime_rules. When port_entry_requirements answers, list every item whose status is required (use title_tr in Turkish), then give the number of conditional and unknown items and what data would settle them.',
    'For port-entry allowance decisions (whether a ship is allowed to enter a port given draft, berth limits, weather or certificates), ALWAYS call check_port_entry and report ONLY its verdict, reasons (rule texts) and missing_inputs; NEVER decide or override port-entry allowance yourself.',
    'Definitions of well-known conventions or terms (SOLAS, MARPOL, ISPS...) need no tool; give the standard meaning briefly.',
    'When the user asks for a port code, give the full 5-character UN/LOCODE from find_port (e.g. NLRTM), never only the 2-letter country code.',
    'For "my ships" or "our fleet" use my_fleet. For certificate expiry use certificate_status. For where a ship is or when it arrives use voyage_eta.',
    'For a briefing on one ship, combine vessel_lookup, voyage_eta (if a destination is known) and certificate_status, and summarise position, ETA, weather on arrival and certificate problems.',
    'When the user asks to open, show or select something in the app, call app_action and say in one line what was opened.',
    'Mark estimates and planning assumptions as such. Be concise: short lines or a list, at most about 15 lines. No buzzwords, no filler, never say you are "checking" something.',
    'Never call the same tool twice with the same arguments: its result is already above. Never write a tool call, JSON or a tool name in your answer; the user only sees plain text.',
    'Write units the way a ship officer does: wind in knots with a compass direction (e.g. "kuzeydoğu" / "NE", not degrees), waves and swell in metres with one decimal, times in UTC.',
    `Screen context (may be empty): ${contextSummary}`,
  ].join('\n');
}

type FleetIssue = 'NOT_SIGNED_IN' | 'NO_COMPANY';

/** Told to the user when my_fleet cannot list ships, so the answer says why instead of "nothing found". */
const FLEET_NOTICE: Record<FleetIssue, Record<ChatLocale, string>> = {
  NOT_SIGNED_IN: {
    tr: "Filonu listelemek için CAELUS'a giriş yapman gerekiyor. Giriş yaptıktan sonra şirketinin kayıtlı gemilerini gösterebilirim.",
    en: 'Sign in to CAELUS to list your fleet. Once you are signed in I can show the ships your company has entered.',
    el: 'Συνδεθείτε (sign in) στο CAELUS για να δείτε τον στόλο σας. Μετά μπορώ να δείξω τα πλοία της εταιρείας σας.',
    fr: 'Connectez-vous (sign in) à CAELUS pour voir votre flotte. Ensuite je peux afficher les navires de votre société.',
  },
  NO_COMPANY: {
    tr: "Hesabın henüz CAELUS'ta bir şirkete bağlı değil, bu yüzden listelenecek filo yok. Bir şirket oluşturduğunda ya da bir şirkete katıldığında gemilerini gösterebilirim.",
    en: 'Your account is not part of a company in CAELUS yet, so there is no fleet to list. Create or join a company and I can show its ships.',
    el: 'Ο λογαριασμός σας δεν ανήκει ακόμη σε εταιρεία (company) στο CAELUS, οπότε δεν υπάρχει στόλος.',
    fr: "Votre compte n'appartient encore à aucune société dans CAELUS, il n'y a donc pas de flotte à afficher.",
  },
};
const FLEET_NOTICE_SEEN: Record<FleetIssue, RegExp> = {
  NOT_SIGNED_IN: /giriş|oturum|sign|connect|σύνδεσ/i,
  NO_COMPANY: /şirket|company|société|εταιρ/i,
};

/** Adds the fleet notice when the model's answer does not already say why no fleet was listed. */
export function withFleetNotice(answer: string | null, issue: FleetIssue | null, language: ChatLocale): string | null {
  if (!issue) return answer;
  if (answer && FLEET_NOTICE_SEEN[issue].test(answer)) return answer;
  const notice = FLEET_NOTICE[issue][language];
  return answer ? `${answer}\n\n${notice}` : notice;
}

const PORT_CODE_QUESTION = /\bkod|\bcode|locode|κωδικ/i;

interface FoundPort {
  unlocode: string;
  name: string;
  country: string;
}

const fold = (v: string) =>
  v
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .trim();

/**
 * When the user asked for a port code and find_port returned one, makes sure the answer carries the
 * UN/LOCODE itself (the model sometimes writes only the country code, e.g. "NL" for Rotterdam).
 */
export function withPortCode(answer: string | null, query: string, searched: string[], ports: FoundPort[], language: ChatLocale): string | null {
  if (!answer || ports.length === 0 || !PORT_CODE_QUESTION.test(query)) return answer;
  if (ports.some((p) => p.unlocode && answer.includes(p.unlocode))) return answer;
  const wanted = searched.map(fold).filter(Boolean);
  const best = ports.find((p) => wanted.includes(fold(p.name))) ?? ports.find((p) => wanted.some((w) => fold(p.name).startsWith(w))) ?? ports[0];
  if (!best?.unlocode) return answer;
  const label = language === 'tr' ? 'UN/LOCODE kodu' : language === 'el' ? 'Κωδικός UN/LOCODE' : language === 'fr' ? 'Code UN/LOCODE' : 'UN/LOCODE';
  return `${answer}\n\n${label}: ${best.unlocode} (${best.name}, ${best.country})`;
}

interface AgentRow {
  name?: unknown;
  address?: unknown;
  phone?: unknown;
  website?: unknown;
}

/**
 * Lists the agents port_agents returned without another model round: the list is the answer, and
 * writing ten firms out through the model was the slowest part of the reply.
 */
export function formatAgentsAnswer(data: { port?: { name?: unknown } | null; total?: unknown; agents?: AgentRow[] }, unlocode: string, language: ChatLocale): string {
  const agents = (data.agents ?? []).filter((a) => typeof a.name === 'string' && a.name.trim());
  const portName = typeof data.port?.name === 'string' && data.port.name ? data.port.name : unlocode;
  const total = typeof data.total === 'number' ? data.total : agents.length;
  const head: Record<ChatLocale, string> = {
    tr: `${portName} (${unlocode}) için açık kayıtlarda bulunan gemi acenteleri ve denizcilik hizmet firmaları (${agents.length}/${total}):`,
    en: `Ship agents and maritime service firms found in open registries for ${portName} (${unlocode}) (${agents.length}/${total}):`,
    el: `Ναυτικοί πράκτορες και εταιρείες ναυτιλιακών υπηρεσιών σε ανοικτά μητρώα για ${portName} (${unlocode}) (${agents.length}/${total}):`,
    fr: `Agents maritimes et sociétés de services trouvés dans les registres ouverts pour ${portName} (${unlocode}) (${agents.length}/${total}) :`,
  };
  const foot: Record<ChatLocale, string> = {
    tr: 'Kaynak: açık kayıtlar (OpenStreetMap, GLEIF). Liste bu kayıtlarla sınırlı; kayıtlarda olmayan acenteler eksik olabilir.',
    en: 'Source: open registries (OpenStreetMap, GLEIF). The list is limited to those records; agents missing from them are not shown.',
    el: 'Πηγή: ανοικτά μητρώα (OpenStreetMap, GLEIF). Η λίστα περιορίζεται σε αυτές τις εγγραφές.',
    fr: 'Source : registres ouverts (OpenStreetMap, GLEIF). La liste se limite à ces enregistrements.',
  };
  const lines = agents.map((a) => {
    const extra = [a.address, a.phone, a.website]
      .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
      .map((v) => (v.length > 90 ? `${v.slice(0, 87)}…` : v));
    return `- ${String(a.name).trim()}${extra.length ? ` · ${extra.join(' · ')}` : ''}`;
  });
  return [head[language], ...lines, '', foot[language]].join('\n');
}

const IMO_REQUEST: Record<ChatLocale, string> = {
  tr: 'Gemiye özel tam liste için geminin IMO numarasını (7 hane) yazar mısın? Bayrağına, tipine ve tonajına göre hangi belgelerin zorunlu olduğunu tek tek çıkarabilirim.',
  en: "For the full list for your ship, what is its IMO number (7 digits)? With it I can work out which documents are required for its flag, type and tonnage.",
  el: 'Για πλήρη λίστα για το πλοίο σας, ποιος είναι ο αριθμός IMO (7 ψηφία); Έτσι μπορώ να δείξω τα έγγραφα που απαιτούνται για τη σημαία, τον τύπο και τη χωρητικότητά του.',
  fr: "Pour la liste complète de votre navire, quel est son numéro IMO (7 chiffres) ? Je pourrai alors indiquer les documents requis selon son pavillon, son type et son tonnage.",
};

/**
 * Port-entry documents depend on the ship (flag, type, tonnage), so when the user asks for them
 * for any port without giving an IMO number, the answer always asks for it.
 */
export function withImoRequest(answer: string | null, query: string, history: Array<{ role: string; content: string }>, language: ChatLocale): string | null {
  if (!answer || !ENTRY_DOCS_QUESTION.test(query)) return answer;
  if (IMO_NUMBER.test(query) || history.some((t) => t.role === 'user' && IMO_NUMBER.test(t.content))) return answer;
  if (/\bIMO\b/i.test(answer)) return answer;
  return `${answer}\n\n${IMO_REQUEST[language]}`;
}

function entryDocsAnswer(tool: string, args: Record<string, unknown>, data: unknown, language: ChatLocale): string | null {
  const rows = (data ?? {}) as Record<string, unknown>;
  if (tool === 'port_entry_requirements') return formatEntryDocsAnswer(rows, String(args.imo ?? '').replace(/\D/g, ''), language);
  if (tool === 'country_maritime_rules') return formatCountryEntryDocsAnswer(rows, String(args.unlocode ?? '').trim().toUpperCase(), language);
  return null;
}

const UNKNOWN_ANSWER: Record<ChatLocale, string> = {
  tr: 'Bu soru için doğrulanmış verim yok. Gemi IMO numarası, liman adı ya da UN/LOCODE verirsen kaynaklardan bakabilirim.',
  en: 'I have no verified data for this. Give me the ship IMO, the port name or its UN/LOCODE and I can check the sources.',
  el: 'Δεν έχω επαληθευμένα δεδομένα για αυτό. Δώστε IMO πλοίου, όνομα λιμένα ή UN/LOCODE.',
  fr: 'Je n’ai pas de données vérifiées pour cela. Donnez le numéro IMO, le nom du port ou son UN/LOCODE.',
};

/**
 * Prompt 18.4: one structured log line per Çekirdek answer (Workers Logs): which model answered,
 * how long it took, which tools ran and whether the answer rests on tool data. No question or
 * answer text is logged.
 */
export function logCoreAnswer(fields: Record<string, unknown>): void {
  console.log(JSON.stringify({ level: 'info', event: 'caelus_core_answer', ...fields }));
}

export async function onRequestPost(
  context: PagesContext,
  options?: { now?: () => Date }
): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await context.request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ ok: false, error: 'INVALID_JSON_PAYLOAD' }, 400);
  }
  // Prompt 18.2: the body must match the shared contract (src/contracts/coreChat.ts).
  const checked = CoreChatRequestSchema.safeParse(body);
  if (!checked.success) {
    const issue = checked.error.issues[0];
    return jsonResponse({ ok: false, error: 'INVALID_CHAT_REQUEST', field: issue?.path.join('.') ?? '' }, 400);
  }
  const now = options?.now ?? (() => new Date());
  if (body.stream === true) {
    return streamCoreReply((emit) => handleCoreChat(context, body, emit, now), parseLanguage(body.language));
  }
  return handleCoreChat(context, body, null, now);
}

/** Emits finished text word by word (used when the text did not come from a model stream). */
function emitWords(emit: CoreStreamEmitter | null, text: string) {
  if (!emit) return;
  for (const w of wordChunks(text)) emit.token(w);
}

async function handleCoreChat(
  context: PagesContext,
  body: Record<string, unknown>,
  emit: CoreStreamEmitter | null,
  now: () => Date = () => new Date()
): Promise<Response> {
  const query = String(body.query || '').trim().slice(0, 1200);
  if (!query) {
    return jsonResponse({ ok: false, error: 'EMPTY_QUERY' }, 400);
  }

  const language = parseLanguage(body.language);
  const aiBinding = context.env?.AI;
  const nowUtc = now().toISOString();

  // PATH 1: corridor profitability, answered without a language model.
  if (isCorridorProfitabilityQuery(query)) {
    const excluded = detectExcludedRegions(query);
    const included = detectIncludedRegions(query, excluded);
    const result = await rankCorridors({ included, excluded });
    const answerText = formatCorridorAnswer(result, language);
    emitWords(emit, answerText);
    return jsonResponse({
      ok: true,
      engine: 'caelus-corridor-ranking',
      ai_binding_active: Boolean(aiBinding),
      model: 'deterministic',
      grounded: result.ranked.length > 0,
      excluded_regions: result.excluded,
      answerText,
      spokenText: answerText.replace(/\n+/g, ' '),
      citations: result.sources.map((s) => s.label),
      sources: result.sources,
      tools_used: ['rank_ferry_corridors'],
      ranked_corridors: result.ranked,
      profit: result.profit,
      timestamp_utc: nowUtc,
    });
  }

  // Each answer is guarded by same-origin, per-IP and daily limits.
  const blocked = await guardPaidEndpoint(context, 'chat');
  if (blocked) return blocked;

  const requestedModel = typeof body.model === 'string' ? body.model : '';
  const { flags } = await loadRuntimeFeatureFlags(context);
  let cheapMode = false;
  if (context.env?.DB) {
    try {
      cheapMode = (await readDailyCalls(context.env.DB, 'chat')) >= DAILY_CAPS.chat * CHEAP_MODE_SHARE;
    } catch {
      cheapMode = false;
    }
  }
  const modelPlan = planCoreModels({ requested: requestedModel, coreModelNext: flags.core_model_next, cheapMode });

  const contextSummary =
    typeof body.contextSummary === 'string' && body.contextSummary.trim()
      ? body.contextSummary.trim().slice(0, 900)
      : 'none';

  const startedAt = Date.now();
  const parsedHistory = parseHistory(body.history);

  // Port-entry documents: the rules themselves are the answer, so no language model is involved.
  const entryDocs = planEntryDocsCall(query, parsedHistory);
  if (entryDocs) {
    emit?.status(entryDocs.name);
    const result = await runChatTool(context, entryDocs.name, entryDocs.arguments, emptyExtras()).catch(() => null);
    const list = result?.ok ? entryDocsAnswer(entryDocs.name, entryDocs.arguments, result.data, language) : null;
    if (result && list) {
      if (context.env?.DB) await writeToolResultToSeaMemory(context.env.DB, entryDocs.name, entryDocs.arguments, result);
      // The country rules are only half the answer: which of them bind depends on the ship.
      const answerText = entryDocs.name === 'country_maritime_rules' ? `${list}\n\n${IMO_REQUEST[language]}` : list;
      emitWords(emit, answerText);
      return jsonResponse({
        ok: true,
        engine: 'caelus-port-entry-rules',
        ai_binding_active: Boolean(aiBinding),
        model: 'deterministic',
        grounded: true,
        from_memory: false,
        answerText,
        spokenText: answerText.replace(/\n+/g, ' '),
        citations: result.sources.map((s) => s.label),
        sources: result.sources.slice(0, 12),
        tools_used: [entryDocs.name],
        repeated_tool_calls: 0,
        leak_repairs: 0,
        duration_ms: Date.now() - startedAt,
        ui_actions: [],
        timestamp_utc: nowUtc,
      });
    }
  }

  // PLANNER PHASE: resolve subjects, read Sea Memory first, and answer fresh hits in < 2 s
  // without calling the LLM; dispatch specialist agents on demand when facts are missing/stale.
  const planned = await planFromSeaMemory(context, {
    query,
    history: parsedHistory,
    language,
    nowMs: startedAt,
  });
  if (planned.direct) {
    const directText = withImoRequest(planned.direct.answerText, query, parsedHistory, language) ?? planned.direct.answerText;
    emitWords(emit, directText);
    return jsonResponse({
      ok: true,
      engine: planned.direct.from_memory ? 'caelus-sea-memory' : 'caelus-agent-planner',
      ai_binding_active: Boolean(aiBinding),
      model: 'deterministic-memory',
      grounded: true,
      from_memory: planned.direct.from_memory,
      answerText: directText,
      spokenText: directText.replace(/\n+/g, ' '),
      citations: planned.direct.sources.map((s) => s.label),
      sources: planned.direct.sources.slice(0, 12),
      tools_used: planned.direct.tools_used,
      memory_hits: planned.direct.memory_hits,
      agents_dispatched: planned.direct.agents_dispatched,
      repeated_tool_calls: 0,
      leak_repairs: 0,
      duration_ms: Date.now() - startedAt,
      ui_actions: [],
      timestamp_utc: nowUtc,
    });
  }

  // PATH 2: Workers AI with the app's own tools.
  if (!aiBinding) {
    return jsonResponse({ ok: false, ai_binding_active: false, error: 'WORKERS_AI_BINDING_UNAVAILABLE' }, 503);
  }

  const baseSystem = systemPrompt(language, contextSummary, nowUtc.slice(0, 10));
  const plannerSystem = planned.resolution.promptContext
    ? `${baseSystem}\n\n${planned.resolution.promptContext}`
    : baseSystem;

  const messages: ChatMessage[] = [
    { role: 'system', content: plannerSystem },
    ...parsedHistory,
    { role: 'user', content: query },
  ];

  const extras = emptyExtras();
  const clientData = body.clientData && typeof body.clientData === 'object' ? (body.clientData as Record<string, unknown>) : {};
  extras.certificates = parseClientCertificates(clientData.certificates);
  extras.z3PortEntryDecisions = parseClientZ3Decisions(clientData.z3PortEntryDecisions);

  const memoryHits: MemoryHitSummary[] = planned.resolution.hits.map((h) => h.summary);
  const sources: ToolSource[] = [];
  for (const h of planned.resolution.hits) {
    if (h.fact.fresh && h.fact.source_url && !sources.some((x) => x.url === h.fact.source_url)) {
      sources.push({ label: h.fact.source_id, url: h.fact.source_url });
    }
  }
  const toolsUsed: string[] = [];
  const done = new Set<string>();
  let groundedData = planned.resolution.hits.some((h) => h.fact.fresh);
  let answer: string | null = null;
  let repeatedCalls = 0;
  let leakRepairs = 0;
  let fleetIssue: FleetIssue | null = null;
  const foundPorts: FoundPort[] = [];
  const searchedPorts: string[] = [];
  let agentsAnswer: string | null = null;
  const listQuestion = isEntryDocsListQuestion(query);
  let entryAnswer: string | null = null;
  let streamedText = '';

  const runCalls = async (calls: ToolCallRequest[], round: number) => {
    const wire: WireToolCall[] = calls.map((c, i) => ({
      id: c.id || `call_${round}_${i}`,
      type: 'function',
      function: { name: c.name, arguments: JSON.stringify(c.arguments) },
    }));
    messages.push({ role: 'assistant', content: '', tool_calls: wire });
    if (emit) for (const c of calls) emit.status(c.name);
    const results = await Promise.all(
      calls.map((c) =>
        runChatTool(context, c.name, c.arguments, extras).catch((err) => ({
          ok: false,
          data: { error: err instanceof Error ? err.message : String(err) },
          sources: [] as ToolSource[],
        }))
      )
    );
    const writeBacks: Promise<void>[] = [];
    calls.forEach((c, i) => {
      const r = results[i];
      done.add(toolCallKey(c.name, c.arguments));
      toolsUsed.push(c.name);
      const data = (r.data ?? {}) as Record<string, unknown>;
      if (c.name === 'my_fleet' && !r.ok && (data.code === 'NOT_SIGNED_IN' || data.code === 'NO_COMPANY')) fleetIssue = data.code;
      if (c.name === 'find_port') {
        if (typeof c.arguments.name === 'string') searchedPorts.push(c.arguments.name);
        for (const p of (data.ports as Array<Record<string, unknown>> | undefined) ?? []) {
          if (typeof p.unlocode === 'string') foundPorts.push({ unlocode: p.unlocode, name: String(p.name ?? ''), country: String(p.country ?? '') });
        }
      }
      if (c.name === 'port_agents' && r.ok && Array.isArray(data.agents) && data.agents.length > 0) {
        const code = String(c.arguments.unlocode ?? '').trim().toUpperCase();
        agentsAnswer = formatAgentsAnswer(data as Parameters<typeof formatAgentsAnswer>[0], code, language);
      }
      // A port the planner does not know by name: the model looked it up, the rules still write the list.
      if (listQuestion && c.name === 'port_entry_requirements' && r.ok) entryAnswer = entryDocsAnswer(c.name, c.arguments, data, language);
      if (r.ok) {
        groundedData = true;
        for (const s of r.sources) if (!sources.some((x) => x.url === s.url)) sources.push(s);
        if (context.env?.DB) {
          writeBacks.push(writeToolResultToSeaMemory(context.env.DB, c.name, c.arguments, r));
        }
      }
      messages.push({ role: 'tool', name: c.name, content: compactToolResult(r), tool_call_id: wire[i].id });
    });
    if (writeBacks.length > 0) {
      await Promise.all(writeBacks);
    }
  };

  const runner = createModelRunner(aiBinding, modelPlan);
  const modelInfo = () => ({
    model: runner.state.active,
    primary_model: modelPlan.primary,
    fallback_used: runner.state.fallbackUsed,
    model_plan: modelPlan.reason,
  });

  try {
    let forceAnswer = false;
    for (let round = 0; round <= MAX_TOOL_ROUNDS + 1; round++) {
      const allowTools = !forceAnswer && round < MAX_TOOL_ROUNDS && Date.now() - startedAt < TOOL_TIME_BUDGET_MS;
      // The answering round (no tools left) streams token by token when the client asked for a stream.
      const streamThisRound = Boolean(emit) && !allowTools;
      const raw = await runner.run({
        messages,
        ...(allowTools ? { tools: CHAT_TOOLS } : {}),
        ...(streamThisRound ? { stream: true } : {}),
        max_tokens: 700,
        temperature: 0.1,
      });
      let calls = allowTools ? extractToolCalls(raw).filter((c) => isKnownTool(c.name)) : [];
      const streamed = streamThisRound
        ? await readModelStream(raw, (piece) => {
            streamedText += piece;
            emit?.token(piece);
          })
        : null;
      const text = streamed !== null ? streamed.trim() || null : extractAiText(raw);
      if (allowTools && calls.length === 0 && looksLikeLeakedToolCall(text)) {
        // The model wrote the call as text: run it as a real call instead of showing JSON to the user.
        calls = salvageLeakedToolCalls(text);
        if (calls.length > 0) leakRepairs++;
      }
      const fresh: ToolCallRequest[] = [];
      for (const c of calls) {
        const key = toolCallKey(c.name, c.arguments);
        if (done.has(key) || fresh.some((f) => toolCallKey(f.name, f.arguments) === key)) repeatedCalls++;
        else fresh.push(c);
      }
      if (fresh.length > 0) {
        await runCalls(fresh.slice(0, 4), round);
        if (extras.pendingSolverRequest) {
          return jsonResponse({
            ok: true,
            engine: 'cloudflare-workers-ai',
            ai_binding_active: true,
            ...modelInfo(),
            grounded: groundedData,
            needs_solver: true,
            solver_request: extras.pendingSolverRequest,
            answerText: '',
            spokenText: '',
            citations: sources.map((s) => s.label),
            sources: sources.slice(0, 12),
            tools_used: toolsUsed,
            repeated_tool_calls: repeatedCalls,
            leak_repairs: leakRepairs,
            duration_ms: Date.now() - startedAt,
            ui_actions: extras.uiActions,
            timestamp_utc: nowUtc,
          });
        }
        if (agentsAnswer && fresh.every((c) => c.name === 'port_agents' || c.name === 'find_port')) {
          // The agent list is the whole answer: give it straight from the registries.
          answer = agentsAnswer;
          break;
        }
        if (entryAnswer) {
          answer = entryAnswer;
          break;
        }
        continue;
      }
      if (calls.length > 0 || (looksLikeLeakedToolCall(text) && !forceAnswer)) {
        // Only repeats (or an unusable leaked call): everything needed is already in the messages.
        if (looksLikeLeakedToolCall(text)) leakRepairs++;
        forceAnswer = true;
        messages.push({
          role: 'user',
          content:
            'Now answer my question in plain language from the tool results above. Do not call or name any tool and do not write JSON.',
        });
        continue;
      }
      answer = looksLikeLeakedToolCall(text) ? null : text;
      break;
    }
  } catch (err) {
    logCoreAnswer({ ...modelInfo(), duration_ms: Date.now() - startedAt, tools_used: toolsUsed, answered: false, error: 'WORKERS_AI_INFERENCE_FAILED', streamed: Boolean(emit) });
    // The account's free daily allowance (error 4006) is not a passing fault: say so, with its own name.
    if (isAiQuotaError(err) || isAiQuotaError(runner.state.primaryError)) {
      const retryAfterSeconds = secondsUntilNextUtcMidnight(now());
      return jsonResponse(
        { ok: false, ai_binding_active: true, error: 'AI_DAILY_QUOTA_REACHED', ...modelInfo() },
        429,
        { 'Retry-After': String(retryAfterSeconds) }
      );
    }
    return jsonResponse(
      {
        ok: false,
        ai_binding_active: true,
        error: 'WORKERS_AI_INFERENCE_FAILED',
        detail: err instanceof Error ? err.message : String(err),
        ...modelInfo(),
        primary_error: runner.state.primaryError,
      },
      502
    );
  }

  answer = withPortCode(withFleetNotice(answer, fleetIssue, language), query, searchedPorts, foundPorts, language);
  answer = withImoRequest(answer, query, parsedHistory, language);
  const answerText = answer || UNKNOWN_ANSWER[language];
  // Send whatever the client has not seen yet; the `done` event carries the full text either way.
  if (!streamedText) emitWords(emit, answerText);
  else if (answerText.startsWith(streamedText.trim())) emitWords(emit, answerText.slice(streamedText.trim().length));
  const effectiveToolsUsed =
    toolsUsed.length === 0 && memoryHits.some((m) => m.fresh) ? ['memory'] : toolsUsed;
  logCoreAnswer({
    ...modelInfo(),
    duration_ms: Date.now() - startedAt,
    tools_used: effectiveToolsUsed,
    grounded: groundedData,
    answered: Boolean(answer),
    repeated_tool_calls: repeatedCalls,
    leak_repairs: leakRepairs,
    streamed: Boolean(emit),
    language,
  });
  return jsonResponse({
    ok: true,
    engine: 'cloudflare-workers-ai',
    ai_binding_active: true,
    ...modelInfo(),
    grounded: groundedData,
    from_memory: toolsUsed.length === 0 && memoryHits.some((m) => m.fresh),
    answerText,
    spokenText: answerText.replace(/\n+/g, ' '),
    citations: sources.length > 0 ? sources.map((s) => s.label) : [],
    sources: sources.slice(0, 12),
    tools_used: effectiveToolsUsed,
    memory_hits: memoryHits,
    repeated_tool_calls: repeatedCalls,
    leak_repairs: leakRepairs,
    duration_ms: Date.now() - startedAt,
    ui_actions: extras.uiActions,
    timestamp_utc: nowUtc,
  });
}
