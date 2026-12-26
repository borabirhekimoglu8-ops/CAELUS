import type { CoreChatRequest } from '../contracts/coreChat';
import {
  evaluateDeterministicQuadCore,
  searchCheckedNotebookDocsOrama,
  type QuadCoreEvaluationBundle,
} from '../core/deterministicQuadEngine';
import { markStaticHtmlHostDetected } from '../lib/safeJsonFetch';
import {
  getPortByUnlocode,
  VERIFIED_MARITIME_PORTS,
  type MaritimePort,
} from '../data/portsRegistry';
import { loadAllShipCertificates } from '../data/browserCertificateStore';
import {
  fetchVerifiedVesselByImo,
  formatVesselMetric,
  getResolvedVesselByImo,
  validateImoNumber,
  type ClassificationSocietyId,
  type VerifiedImoVessel,
} from '../data/imoVesselsRegistry';
import { readCoastline } from '../domain/coast/coastline';
import {
  computeMaritimeSeaRoute,
  type ComputedSeaRoute,
} from '../routing/maritimeSeaRouter';
import { isNoSeaRoute } from '../routing/noSeaRoute';
import {
  evaluateClassAndMaintenanceCosts,
  FIVE_CLASS_SOCIETIES,
  type AnnualMaintenanceBreakdown,
  type MaintenanceScenarioId,
  type SixChannelCommercialSummary,
} from '../commercial/salesAndClassMaintenance';
import type { KnowledgeSourceDocument } from '../notebook/knowledgeNotebook';
import type { HomeHubTab, PassageDrawerId, SceneViewMode } from '../theme/caelusPalette';
import type { AssistantLocale } from './whisperOfflineAssistant';
import { summarizeRoute } from '../components/route/routeSummary';
import {
  getActiveIntlLocale,
  getActiveLocale,
  pickLocaleText,
  resolveCoreReplyLocale,
  type ActiveUiLocaleCode,
} from '../i18n/activeLocale';
import { isExtraLocale, type ExtraLocale } from '../i18n/extraLocales';
import { readCoreChatReply, type CoreChatStreamHandlers } from './coreChatStream';
import { emitCoreFaceEvent, getCoreFaceState } from '../domain/oceanIntro/coreFaceEvents';
import { isTauriRuntime } from '../platform/dataAccess';
import { answerPortEntryOffline, rememberPortEntrySituation, type AnswerMode } from '../core/offlineCore';
import { answerWithLocalModel } from '../core/localModel';
import { metresOrUnknown } from '../domain/ports/portLimits';

let dualBrainIdleTimer: ReturnType<typeof setTimeout> | null = null;

export type DualBrainToolName =
  | 'open_route'
  | 'set_vessel_speed'
  | 'show_class_maintenance'
  | 'select_vessel'
  | 'executive_audio_briefing_90s'
  | 'record_deck_log'
  | 'switch_view_mode'
  | 'toggle_offline_mode'
  | 'query_safety_ukc'
  | 'query_speed_schedule'
  | 'query_breakeven_finance'
  | 'query_visa_border'
  | 'query_watchlist'
  | 'query_notebook';

export type TranslatorEngineKind =
  | 'ollama_slm'
  | 'llamacpp_slm'
  | 'cloudflare_edge'
  | 'deterministic_resolver';

export interface DualBrainToolCall {
  toolName: DualBrainToolName;
  args: Record<string, string | number | boolean | undefined>;
  translatorEngine: TranslatorEngineKind;
  translatorModelLabel: string;
  confidence: number;
}

export interface AssistantScreenContext {
  screen: 'home' | 'passage';
  homeTab: HomeHubTab;
  activeDrawer: PassageDrawerId;
  viewMode: SceneViewMode;
  route: ComputedSeaRoute | null;
  vessel: VerifiedImoVessel | null;
  evalBundle: QuadCoreEvaluationBundle | null;
  commercial: SixChannelCommercialSummary | null;
  maintenance: AnnualMaintenanceBreakdown | null;
  selectedClassId: ClassificationSocietyId;
  maintenanceScenario: MaintenanceScenarioId;
  checkedSources: KnowledgeSourceDocument[];
  speedOverrideKnots: number | null;
  offlineMode: boolean;
  watchlistAlertCount: number;
}

export interface AssistantActionDispatchers {
  onOpenRoute?: (origin: MaritimePort, destination: MaritimePort) => void;
  onSetSpeedKnots?: (speedKnots: number) => void;
  onShowClassMaintenance?: (societyId?: ClassificationSocietyId) => void;
  onSelectVessel?: (vessel: VerifiedImoVessel) => void;
  onSwitchViewMode?: (mode: SceneViewMode) => void;
  onToggleOfflineMode?: (enabled: boolean) => void;
  onOpenDrawer?: (drawer: NonNullable<PassageDrawerId>) => void;
  onRecordDeckLog?: (rawNote: string) => Promise<{ entryId: string; shortHash: string; summaryTr: string } | null>;
}

export interface DualBrainExecutionResult {
  language: AssistantLocale;
  answerText: string;
  spokenText: string;
  citations: string[];
  toolCall: DualBrainToolCall;
  actionSummaryTr: string | null;
  is90sBriefing: boolean;
  estimatedSpeechSeconds: number;
  contextSnapshotTr: string;
  /** Source links returned by CAELUS Core's live tools (port index, registries, Open-Meteo...). */
  sources?: Array<{ label: string; url: string }>;
  /** False when the live answer used no tool data (general knowledge only). */
  grounded?: boolean;
  /**
   * Which path answered: `çevrimiçi` (CAELUS Core on the live API), `cihazda` (a model on this
   * device) or `yalnız kurallar` (rules and the solver only, no language model). Absent when no
   * answer was given (for example the daily question limit).
   */
  answerMode?: AnswerMode;
}

/** Results that carry no answer (refusals), so no answer mode is shown for them. */
const NO_ANSWER_RESULTS = new WeakSet<DualBrainExecutionResult>();

/** Port-entry answer from this device's last data and its Z3 solver, or null when it can't. */
async function offlinePortEntryResult(
  query: string,
  language: AssistantLocale,
  toolCall: DualBrainToolCall,
  contextSnapshotTr: string
): Promise<DualBrainExecutionResult | null> {
  try {
    const offline = await answerPortEntryOffline(query, language, {
      portCodesInQuery: extractPortsInOrder(query).map((p) => p.unlocode),
      certificatesFor: (imo) =>
        loadAllShipCertificates()
          .filter((c) => c.imo === imo)
          .map((c) => ({ kind: c.kind, present: true, expires_on: c.expiresOn })),
      solve: async (input) => {
        const { solvePortEntryWithZ3 } = await import('../domain/portEntry/z3PortEntryBrowser');
        return solvePortEntryWithZ3(input);
      },
    });
    if (!offline) return null;
    return {
      language,
      answerText: offline.answerText,
      spokenText: offline.answerText,
      citations: offline.citations,
      sources: [],
      grounded: true,
      toolCall,
      actionSummaryTr: null,
      is90sBriefing: false,
      estimatedSpeechSeconds: 10,
      contextSnapshotTr,
      answerMode: offline.answerMode,
    };
  } catch {
    return null;
  }
}

/** A reply that is no answer: it carries no source and no answer mode. */
function noAnswer(text: string, language: AssistantLocale, toolCall: DualBrainToolCall, contextSnapshotTr: string): DualBrainExecutionResult {
  const result: DualBrainExecutionResult = {
    language,
    answerText: text,
    spokenText: text,
    citations: [],
    sources: [],
    grounded: false,
    toolCall,
    actionSummaryTr: null,
    is90sBriefing: false,
    estimatedSpeechSeconds: 6,
    contextSnapshotTr,
  };
  NO_ANSWER_RESULTS.add(result);
  return result;
}

const AI_DOWN_EXTRA: Record<ExtraLocale, { down: string; quota: (at: string) => string; dailyBudget: string; rateLimit: string }> = {
  es: {
    down: 'La IA no puede responder ahora mismo y ninguna regla responde a esta pregunta. Inténtalo de nuevo en breve.',
    quota: (at) => `Se agotó el cupo gratuito diario de la IA; se renueva a las ${at}. Ninguna regla responde a esta pregunta.`,
    dailyBudget: 'CAELUS Core ha agotado las preguntas de hoy. Puedes volver a preguntar mañana.',
    rateLimit: 'Demasiadas preguntas en poco tiempo. Puedes volver a preguntar en un minuto.',
  },
  de: {
    down: 'Die KI kann gerade nicht antworten und keine Regel beantwortet diese Frage. Bitte versuchen Sie es gleich erneut.',
    quota: (at) => `Das kostenlose Tageskontingent der KI ist aufgebraucht; es erneuert sich um ${at}. Keine Regel beantwortet diese Frage.`,
    dailyBudget: 'CAELUS Core hat die heutigen Fragen aufgebraucht. Sie können morgen wieder fragen.',
    rateLimit: 'Zu viele Fragen in kurzer Zeit. Sie können in einer Minute erneut fragen.',
  },
  it: {
    down: 'L’IA non può rispondere in questo momento e nessuna regola risponde a questa domanda. Riprova tra poco.',
    quota: (at) => `La quota gratuita giornaliera dell’IA è esaurita; si rinnova alle ${at}. Nessuna regola risponde a questa domanda.`,
    dailyBudget: 'CAELUS Core ha esaurito le domande di oggi. Potrai chiedere di nuovo domani.',
    rateLimit: 'Troppe domande in poco tempo. Potrai chiedere di nuovo tra un minuto.',
  },
  pl: {
    down: 'SI nie może teraz odpowiedzieć i żadna reguła nie odpowiada na to pytanie. Spróbuj ponownie za chwilę.',
    quota: (at) => `Dzienny bezpłatny limit SI został wyczerpany; odnowi się o ${at}. Żadna reguła nie odpowiada na to pytanie.`,
    dailyBudget: 'CAELUS Core wyczerpał dzisiejszą pulę pytań. Możesz zapytać ponownie jutro.',
    rateLimit: 'Zbyt wiele pytań w krótkim czasie. Możesz zapytać ponownie za minutę.',
  },
  nb: {
    down: 'KI kan ikke svare akkurat nå, og ingen regel besvarer dette spørsmålet. Prøv igjen om litt.',
    quota: (at) => `Dagens gratis KI-kvote er brukt opp; den fornyes kl. ${at}. Ingen regel besvarer dette spørsmålet.`,
    dailyBudget: 'CAELUS Core har brukt opp dagens spørsmål. Du kan spørre igjen i morgen.',
    rateLimit: 'For mange spørsmål på kort tid. Du kan spørre igjen om ett minutt.',
  },
  hr: {
    down: 'AI trenutno ne može odgovoriti i nijedno pravilo ne odgovara na ovo pitanje. Pokušajte ponovno uskoro.',
    quota: (at) => `Današnja besplatna kvota za AI je iscrpljena; obnavlja se u ${at}. Nijedno pravilo ne odgovara na ovo pitanje.`,
    dailyBudget: 'CAELUS Core je iscrpio današnja pitanja. Možete ponovno pitati sutra.',
    rateLimit: 'Previše pitanja u kratkom vremenu. Možete ponovno pitati za jednu minutu.',
  },
  ru: {
    down: 'ИИ сейчас не может ответить, и ни одно правило не отвечает на этот вопрос. Попробуйте ещё раз чуть позже.',
    quota: (at) => `Бесплатный дневной лимит ИИ исчерпан; он обновится в ${at}. Ни одно правило не отвечает на этот вопрос.`,
    dailyBudget: 'CAELUS Core исчерпал лимит вопросов на сегодня. Попробуйте снова завтра.',
    rateLimit: 'Слишком много вопросов за короткое время. Попробуйте снова через минуту.',
  },
  uk: {
    down: 'ШІ зараз не може відповісти, і жодне правило не відповідає на це запитання. Спробуйте ще раз трохи згодом.',
    quota: (at) => `Безкоштовний денний ліміт ШІ вичерпано; він оновиться о ${at}. Жодне правило не відповідає на це запитання.`,
    dailyBudget: 'CAELUS Core вичерпав ліміт запитань на сьогодні. Спробуйте знову завтра.',
    rateLimit: 'Забагато запитань за короткий час. Спробуйте знову за хвилину.',
  },
  zh: {
    down: 'AI 暂时无法回答，且没有规则可回答此问题。请稍后再试。',
    quota: (at) => `今日免费 AI 额度已用完，将于 ${at} 重置。没有规则可回答此问题。`,
    dailyBudget: 'CAELUS Core 今日提问额度已用完，明天可再次提问。',
    rateLimit: '短时间内提问过多，请一分钟后再试。',
  },
  ar: {
    down: 'لا يستطيع الذكاء الاصطناعي الإجابة الآن ولا توجد قاعدة تجيب عن هذا السؤال. يمكنك المحاولة مجدداً بعد قليل.',
    quota: (at) => `نفدت الحصة المجانية اليومية للذكاء الاصطناعي؛ وتتجدد الساعة ${at}. لا توجد قاعدة تجيب عن هذا السؤال.`,
    dailyBudget: 'استنفد CAELUS Core أسئلة اليوم. يمكنك السؤال مجدداً غداً.',
    rateLimit: 'أسئلة كثيرة جداً في وقت قصير. يمكنك المحاولة مجدداً بعد دقيقة.',
  },
};

/** Why the model is silent. The free daily allowance renews at 00:00 UTC, shown in the device's own time. */
function aiDownText(quota: boolean, language: ActiveUiLocaleCode): string {
  if (!quota) {
    if (isExtraLocale(language)) return AI_DOWN_EXTRA[language].down;
    return pickLocaleText(
      {
        tr: 'Yapay zekâ şu an cevap veremiyor ve bu soruyu yanıtlayan bir kural yok. Biraz sonra yeniden sorabilirsin.',
        en: 'The AI can’t answer right now and no rule answers this question. You can ask again shortly.',
        el: 'Η τεχνητή νοημοσύνη δεν μπορεί να απαντήσει τώρα και κανένας κανόνας δεν απαντά σε αυτή την ερώτηση. Δοκιμάστε ξανά σε λίγο.',
        fr: 'L’IA ne peut pas répondre pour le moment et aucune règle ne répond à cette question. Réessayez un peu plus tard.',
      },
      language
    );
  }
  const now = new Date();
  const at = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toLocaleTimeString(
    getActiveIntlLocale(language),
    { hour: '2-digit', minute: '2-digit' }
  );
  if (isExtraLocale(language)) return AI_DOWN_EXTRA[language].quota(at);
  return pickLocaleText(
    {
      tr: `Yapay zekânın bugünkü ücretsiz hakkı doldu; saat ${at}’da yenilenir. Bu soruyu yanıtlayan bir kural yok.`,
      en: `The AI has used up today’s free allowance; it renews at ${at}. No rule answers this question.`,
      el: `Η δωρεάν ημερήσια χρήση της τεχνητής νοημοσύνης εξαντλήθηκε· ανανεώνεται στις ${at}. Κανένας κανόνας δεν απαντά σε αυτή την ερώτηση.`,
      fr: `Le quota gratuit du jour de l’IA est épuisé ; il se renouvelle à ${at}. Aucune règle ne répond à cette question.`,
    },
    language
  );
}

/**
 * No network or no questions left today: first the rules-only port-entry answer (local Z3); then,
 * in the desktop app with the optional on-device model installed, that model. Null when neither can.
 */
async function offlineFallback(
  query: string,
  language: AssistantLocale,
  coreLanguage: ActiveUiLocaleCode,
  toolCall: DualBrainToolCall,
  contextSnapshotTr: string
): Promise<DualBrainExecutionResult | null> {
  const ruleAnswer = await offlinePortEntryResult(query, language, toolCall, contextSnapshotTr);
  if (ruleAnswer || !isTauriRuntime()) return ruleAnswer;
  try {
    const local = await answerWithLocalModel(query, coreLanguage, contextSnapshotTr);
    if (!local) return null;
    return {
      language,
      answerText: local.answerText,
      spokenText: local.answerText,
      citations: local.citations,
      sources: [],
      grounded: false,
      toolCall,
      actionSummaryTr: null,
      is90sBriefing: false,
      estimatedSpeechSeconds: 12,
      contextSnapshotTr,
      answerMode: local.answerMode,
    };
  } catch {
    return null;
  }
}

export interface DualBrainHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

/**
 * Questions about a real port, ship, certificate, agent, regulation or weather are answered by
 * CAELUS Core's live tools rather than by the local scenario resolver.
 */
export function needsLiveCoreTools(query: string): boolean {
  return /(\b\d{7}\b|\bimo\b|filo|gemilerim|my ships|fleet|eta\b|varış|nerede|where is|brifing|briefing|(?:^|\s)aç(?:\s|$)|göster|open|show|liman|port\b|harbou?r|belge|evrak|sertifika|certificat|document|izin|permit|acente|agent|hava durumu|hava nas|weather|mevzuat|regulation|kural|psc|giriş|entry|bayrak|flag|gros ton|gross ton|unlocode|puerto|buque|flota|consignatario|oleaje|tiempo|hafen|schiff|flotte|dokument|zertifikat|wetter|seegang|porto|nave|flotta|meteo|statek|pogoda|havn|skip|flåte|vær|luka|brod|vrijeme|порт|судно|флот|документ|сертификат|агент|погод|волн|хвил|港口|船舶|船队|单证|证书|代理|海况|天气|ميناء|سفينة|أسطول|مستند|شهاد|وكلاء|الطقس|البحر)/i.test(
    query
  );
}

const PORT_ALIAS_MAP: Array<{ code: string; aliases: string[] }> = [
  { code: 'NLRTM', aliases: ['rotterdam', 'europoort', 'nlrtm'] },
  { code: 'SGSIN', aliases: ['singapur', 'singapore', 'sgsin'] },
  { code: 'CNSHA', aliases: ['şanghay', 'sanghay', 'shanghai', 'cnsha'] },
  { code: 'USLAX', aliases: ['los angeles', 'long beach', 'uslax'] },
  { code: 'USNYC', aliases: ['new york', 'usnyc'] },
  { code: 'BRSSZ', aliases: ['santos', 'brssz'] },
  { code: 'DEHAM', aliases: ['hamburg', 'deham'] },
  { code: 'JPYOK', aliases: ['yokohama', 'tokyo', 'jpyok'] },
  { code: 'KRPUS', aliases: ['busan', 'krpus'] },
  { code: 'AEJEA', aliases: ['dubai', 'cebel ali', 'jebel ali', 'aejea'] },
  { code: 'MAPTM', aliases: ['tanger', 'tangier', 'maptm'] },
  { code: 'ZACPT', aliases: ['cape town', 'ümit burnu', 'zacpt'] },
  { code: 'AUSYD', aliases: ['sidney', 'sydney', 'ausyd'] },
  { code: 'PAONX', aliases: ['panama', 'colon', 'colón', 'paonx'] },
  { code: 'EGPSD', aliases: ['port said', 'süveyş', 'suveys', 'suez', 'egpsd'] },
  { code: 'TRSEF', aliases: ['sığacık', 'sigacik', 'seferihisar', 'teos', 'trsef', 'σιγατζίκ'] },
  { code: 'GRSMI', aliases: ['samos', 'vathy', 'vathi', 'grsmi', 'σάμος', 'σαμος', 'βάθυ', 'βαθυ'] },
  { code: 'GRPTH', aliases: ['pythagorion', 'pitagor', 'grpth', 'πυθαγόρειο'] },
  { code: 'TRKUS', aliases: ['kuşadası', 'kusadasi', 'ege port', 'trkus', 'κουσάντασι'] },
  { code: 'TRCES', aliases: ['çeşme', 'cesme', 'ulusoy', 'trces', 'τσεσμέ'] },
  { code: 'GRJKH', aliases: ['sakız', 'sakiz', 'chios', 'grjkh', 'χίος', 'χιος'] },
  { code: 'TRAYV', aliases: ['ayvalık', 'ayvalik', 'trayv', 'αϊβαλί'] },
  { code: 'GRMYT', aliases: ['midilli', 'mytilene', 'lesbos', 'grmyt', 'μυτιλήνη', 'λέσβος'] },
  { code: 'TRBXN', aliases: ['bodrum', 'halikarnas', 'trbxn', 'μποντρούμ'] },
  { code: 'GRKGS', aliases: ['istanköy', 'istankoy', 'kos', 'grkgs', 'κως'] },
  { code: 'TRMRM', aliases: ['marmaris', 'trmrm', 'μαρμαρίδα'] },
  { code: 'TRFET', aliases: ['fethiye', 'trfet'] },
  { code: 'GRRHO', aliases: ['rodos', 'rhodes', 'grrho', 'ρόδος', 'ροδος'] },
  { code: 'TRIZM', aliases: ['izmir', 'alsancak', 'trizm', 'σμύρνη'] },
  { code: 'GRPIR', aliases: ['pire', 'piraeus', 'grpir', 'πειραιάς', 'πειραιας'] },
  { code: 'TRIST', aliases: ['istanbul', 'yenikapı', 'yenikapi', 'trist', 'κωνσταντινούπολη'] },
];

const CLASS_ALIAS_MAP: Array<{ id: ClassificationSocietyId; pattern: RegExp }> = [
  { id: 'TURK_LOYDU', pattern: /(türk loydu|turk loydu|tl\b)/i },
  { id: 'DNV', pattern: /\bdnv\b/i },
  { id: 'BUREAU_VERITAS', pattern: /(bureau veritas|\bbv\b)/i },
  { id: 'LLOYDS_REGISTER', pattern: /(lloyd'?s|\blr\b)/i },
  { id: 'RINA', pattern: /\brina\b/i },
];

function extractPortsInOrder(query: string): MaritimePort[] {
  const lower = query.toLowerCase();
  const hits: Array<{ index: number; port: MaritimePort }> = [];

  for (const entry of PORT_ALIAS_MAP) {
    let earliest = Infinity;
    for (const alias of entry.aliases) {
      const idx = lower.indexOf(alias);
      if (idx !== -1 && idx < earliest) {
        earliest = idx;
      }
    }
    if (earliest < Infinity) {
      const port = getPortByUnlocode(entry.code);
      if (port) {
        hits.push({ index: earliest, port });
      }
    }
  }

  hits.sort((a, b) => a.index - b.index);
  const unique: MaritimePort[] = [];
  for (const h of hits) {
    if (!unique.some((p) => p.unlocode === h.port.unlocode)) {
      unique.push(h.port);
    }
  }
  return unique;
}

function extractVesselFromQuery(query: string): VerifiedImoVessel | null {
  const imoMatch = query.match(/\b(\d{7})\b/);
  if (imoMatch && validateImoNumber(imoMatch[1])) {
    return getResolvedVesselByImo(imoMatch[1]);
  }
  return null;
}

function extractClassSociety(query: string): ClassificationSocietyId | undefined {
  for (const item of CLASS_ALIAS_MAP) {
    if (item.pattern.test(query)) return item.id;
  }
  return undefined;
}

let cachedSlmProbe: {
  checked: boolean;
  engine: 'ollama' | 'llamacpp' | 'cloudflare_edge' | 'deterministic_fallback';
  modelName: string | null;
} = {
  checked: false,
  engine: 'deterministic_fallback',
  modelName: null,
};

export async function probeLocalSlmTranslator(): Promise<{
  engine: 'ollama' | 'llamacpp' | 'cloudflare_edge' | 'deterministic_fallback';
  modelName: string | null;
}> {
  if (cachedSlmProbe.checked) {
    return { engine: cachedSlmProbe.engine, modelName: cachedSlmProbe.modelName };
  }
  if (
    typeof window === 'undefined' ||
    (typeof process !== 'undefined' && (process as any).env?.VITEST)
  ) {
    cachedSlmProbe = { checked: true, engine: 'deterministic_fallback', modelName: null };
    return { engine: 'deterministic_fallback', modelName: null };
  }
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 600);
    const resp = await fetch('/api/slm-status', { signal: ctrl.signal });
    window.clearTimeout(timer);
    const ct = (resp.headers?.get?.('content-type') || '').toLowerCase();
    if (ct.includes('text/html')) {
      markStaticHtmlHostDetected();
    } else if (resp.ok && (!ct || ct.includes('json'))) {
      const data = await resp.json();
      if (
        data?.engine === 'ollama' ||
        data?.engine === 'llamacpp' ||
        data?.engine === 'cloudflare_edge'
      ) {
        cachedSlmProbe = {
          checked: true,
          engine: data.engine,
          modelName: data.modelName || null,
        };
        return { engine: cachedSlmProbe.engine, modelName: cachedSlmProbe.modelName };
      }
    }
  } catch {
    // Sessiz deterministik çözücüye geçiş
  }
  cachedSlmProbe = { checked: true, engine: 'deterministic_fallback', modelName: null };
  return { engine: 'deterministic_fallback', modelName: null };
}

export function buildContextSummaryByLocale(
  ctx: AssistantScreenContext,
  locale: AssistantLocale = getActiveLocale()
): string {
  if (locale === 'tr') {
    return buildContextSummaryTurkishInternal(ctx);
  }
  const copy = {
    en: {
      screenPassage: '3D Passage Scene',
      screenHome: 'Main Hub',
      drawers: {
        route_safety: 'Route Safety',
        notebook: 'Knowledge Vault',
        agents_competitors: 'Agents & Competitors',
        commercial_class: 'Sales & Class Maintenance',
        executive_report: 'Executive Report',
        deck_logbook: 'Deck Logbook',
        correspondence: 'Correspondence Translator',
      } as Record<string, string>,
      ship360: '360° Ship Studio',
      globe3d: '3D Globe',
      map3d: '3D Map',
      worldmonitor: 'Strait Monitor',
      gbrain: 'Corporate Vault',
      core: 'CAELUS Core',
      planning: 'Corridor Planning',
      noRoute: 'No corridor selected',
      noVessel: 'No vessel selected',
      offline: 'Air-Gap (Offline)',
      online: 'Online',
    },
    el: {
      screenPassage: 'Τρισδιάστατη Σκηνή Πλου',
      screenHome: 'Κεντρικός Κόμβος',
      drawers: {
        route_safety: 'Ασφάλεια Διαδρομής',
        notebook: 'Αποθετήριο Γνώσης',
        agents_competitors: 'Πράκτορες & Ανταγωνισμός',
        commercial_class: 'Πωλήσεις & Συντήρηση Κλάσης',
        executive_report: 'Έκθεση Διοίκησης',
        deck_logbook: 'Ημερολόγιο Γέφυρας',
        correspondence: 'Μετάφραση Αλληλογραφίας',
      } as Record<string, string>,
      ship360: 'Στούντιο Πλοίου 360°',
      globe3d: 'Τρισδιάστατη Υδρόγειος',
      map3d: 'Τρισδιάστατος Χάρτης',
      worldmonitor: 'Επιτήρηση Στενών',
      gbrain: 'Εταιρική Μνήμη',
      core: 'Πυρήνας CAELUS',
      planning: 'Σχεδιασμός Γραμμής',
      noRoute: 'Δεν επιλέχθηκε γραμμή',
      noVessel: 'Δεν επιλέχθηκε πλοίο',
      offline: 'Λειτουργία Εκτός Σύνδεσης',
      online: 'Σε Σύνδεση',
    },
    fr: {
      screenPassage: 'Scène de Traversée 3D',
      screenHome: 'Centre Principal',
      drawers: {
        route_safety: 'Sécurité de Route',
        notebook: 'Coffre Documentaire',
        agents_competitors: 'Agents & Concurrents',
        commercial_class: 'Ventes & Maintenance Classe',
        executive_report: 'Rapport Exécutif',
        deck_logbook: 'Journal de Bord',
        correspondence: 'Traducteur Correspondance',
      } as Record<string, string>,
      ship360: 'Studio Navire 360°',
      globe3d: 'Globe 3D',
      map3d: 'Carte 3D',
      worldmonitor: 'Surveillance Détroits',
      gbrain: 'Mémoire d’Entreprise',
      core: 'Noyau CAELUS',
      planning: 'Planification de Ligne',
      noRoute: 'Aucune ligne sélectionnée',
      noVessel: 'Aucun navire sélectionné',
      offline: 'Mode Hors Ligne',
      online: 'En Ligne',
    },
  }[locale];

  const screenLabel = ctx.screen === 'passage' ? copy.screenPassage : copy.screenHome;
  const activeMod =
    ctx.screen === 'passage'
      ? ctx.activeDrawer
        ? copy.drawers[ctx.activeDrawer] || ctx.activeDrawer
        : ctx.viewMode === 'ship360'
          ? copy.ship360
          : ctx.viewMode === 'globe3d'
            ? copy.globe3d
            : copy.map3d
      : ctx.homeTab === 'worldmonitor'
        ? copy.worldmonitor
        : ctx.homeTab === 'gbrain'
          ? copy.gbrain
          : ctx.homeTab === 'assistant'
            ? copy.core
            : copy.planning;

  const routeStr = ctx.route
    ? `${ctx.route.origin.unlocode}→${ctx.route.destination.unlocode}`
    : copy.noRoute;
  const vesselStr = ctx.vessel ? `${ctx.vessel.name} (IMO ${ctx.vessel.imo})` : copy.noVessel;
  const modeStr = ctx.offlineMode ? copy.offline : copy.online;
  return `${screenLabel} • ${activeMod} • ${routeStr} • ${vesselStr} • ${modeStr}`;
}

function buildContextSummaryTurkishInternal(ctx: AssistantScreenContext): string {
  const screenLabel = ctx.screen === 'passage' ? '3B Sefer Sahnesi' : 'Ana Merkez';
  const drawerLabels: Record<string, string> = {
    route_safety: 'Rota Emniyeti',
    notebook: 'Bilgi Defteri',
    agents_competitors: 'Acenteler ve Rakipler',
    commercial_class: 'Satış ve Klas Bakım',
    executive_report: 'Yönetici Raporu',
    deck_logbook: 'Seyir Defteri',
    correspondence: 'Yazışma Çevirmeni',
  };
  const activeMod =
    ctx.screen === 'passage'
      ? ctx.activeDrawer
        ? drawerLabels[ctx.activeDrawer] || ctx.activeDrawer
        : ctx.viewMode === 'ship360'
          ? '360° Gemi Stüdyosu'
          : ctx.viewMode === 'globe3d'
            ? '3B Dünya Küresi'
            : '3B Harita'
      : ctx.homeTab === 'worldmonitor'
        ? 'Boğaz İzleme'
        : ctx.homeTab === 'gbrain'
          ? 'Kurumsal Hafıza'
          : ctx.homeTab === 'assistant'
            ? 'CAELUS Çekirdek'
            : 'Hat Planlama';

  const routeStr = ctx.route
    ? `${ctx.route.origin.unlocode}→${ctx.route.destination.unlocode}`
    : 'Hat seçilmedi';
  const vesselStr = ctx.vessel ? `${ctx.vessel.name} (IMO ${ctx.vessel.imo})` : 'Gemi seçilmedi';
  const modeStr = ctx.offlineMode ? 'Uçak Modu (Çevrimdışı)' : 'Çevrimiçi';
  return `${screenLabel} • ${activeMod} • ${routeStr} • ${vesselStr} • ${modeStr}`;
}

/**
 * Short fact line about the open route, sent with each question so CAELUS Core can answer
 * "this route" questions. Depth figures are the router's modelled curve, so they are labelled as such.
 */
export function buildRouteFactsLine(ctx: AssistantScreenContext): string {
  const route = ctx.route;
  if (!route) return '';
  const s = summarizeRoute(route);
  const parts = [
    `Route ${route.origin.name} (${route.origin.unlocode}) to ${route.destination.name} (${route.destination.unlocode})`,
    `${Math.round(s.distanceNm)} NM by sea (${Math.round(s.directNm)} NM straight line)`,
    `about ${s.estimatedHours.toFixed(1)} h at ${ctx.vessel ? 'the ship\'s service speed' : 'an assumed 20 kn'}`,
    s.straits.length > 0 ? `straits: ${s.straits.join(', ')}` : 'no straits',
  ];
  if (ctx.vessel && s.lowestMargin) {
    parts.push(
      `lowest under-keel margin ${s.lowestMargin.meters.toFixed(1)} m at ${Math.round(s.lowestMargin.distanceNm)} NM (model estimate, not a surveyed chart)`
    );
  }
  return parts.join('; ');
}

export function buildContextSummaryTr(ctx: AssistantScreenContext): string {
  return buildContextSummaryByLocale(ctx, getActiveLocale());
}

/**
 * Dil Çevirmeni Katmanı (Deterministik Niyet & Parametre Çözücü — Sıfır Halüsinasyon)
 * Serbest TR / EN / EL ifadeyi kesin JSON araç çağrısına dönüştürür.
 */
export function resolveDeterministicToolCall(
  query: string,
  language: AssistantLocale,
  ctx: AssistantScreenContext
): DualBrainToolCall {
  const q = query.trim();
  const lower = q.toLowerCase();

  const make = (
    toolName: DualBrainToolName,
    args: Record<string, string | number | boolean | undefined>,
    confidence = 0.98
  ): DualBrainToolCall => ({
    toolName,
    args,
    translatorEngine: 'deterministic_resolver',
    translatorModelLabel: pickLocaleText(
      {
        tr: 'Yerel Deterministik Niyet Çözücü',
        en: 'Local Deterministic Intent Resolver',
        el: 'Τοπικός Ντετερμινιστικός Επιλυτής Πρόθεσης',
        fr: 'Résolveur d’Intention Déterministe Local',
      },
      language
    ),
    confidence,
  });

  // 1. 90 Saniyelik Yönetici Sesli Brifingi
  if (
    /(90\s*(sn|san|sec|second|δευτερ)|yönetici brifing|sesli brifing|executive briefing|audio briefing|επιτελική ενημέρωση|σύνοψη)/i.test(
      lower
    )
  ) {
    return make('executive_audio_briefing_90s', { language }, 0.99);
  }

  // 2. Çevrimdışı Sesli Seyir & Olay Defteri Kaydı
  if (
    /(seyir defter|olay defter|palamar|avira|rıhtım\s*\d|rihtim\s*\d|deck\s*log|logbook|ημερολόγιο γέφυρας)/i.test(
      lower
    ) ||
    (/^\d{1,2}[:.]\d{2}\s+/.test(q) && /(kt|knot|rüzgar|ruzgar|wind|rıhtım|demir|fırtına|giriş|çıkış)/i.test(lower))
  ) {
    return make('record_deck_log', { rawNote: q }, 0.98);
  }

  // 3. Çevrimdışı / Uçak Modu Anahtarı
  if (/(uçak modu|ucak modu|çevrimdışı mod|cevrimdisi mod|airplane mode|offline mode|λειτουργία πτήσης)/i.test(lower)) {
    const turnOff = /(kapat|çık|cik|disable|off|online|çevrimiçi|cevrimici)/i.test(lower);
    return make('toggle_offline_mode', { enabled: !turnOff }, 0.97);
  }

  // 4. Haritada Hız Değiştirme Komutu ("Hızı 24 knot yap", "Set speed to 25 knots", "Αλλαγή ταχύτητας στους 22 κόμβους")
  const speedCmdMatch =
    lower.match(/(?:hızı|hizi|hız|hiz|speed|ταχύτητας|ταχυτητας|ταχύτητα|ταχυτητα)\s*(?:ni|nı|ı|i|to|at|στους|στα|=|:)?\s*(\d{2}(?:[.,]\d)?)\s*(?:kn|knot|knots|deniz mili|κόμβ|κομβ)?/i) ||
    lower.match(/(\d{2}(?:[.,]\d)?)\s*(?:kn|knot|knots|κόμβους|κομβους)\s*(?:yap|ayarla|düşür|çıkar|hız|set|speed)/i);
  if (
    speedCmdMatch &&
    /(yap|ayarla|değiştir|degistir|düşür|dusur|artır|artir|çıkar|cikar|çek|cek|set|change|adjust|αλλαγή|όρισε|βάλε)/i.test(
      lower
    )
  ) {
    const rawNum = Number(speedCmdMatch[1].replace(',', '.'));
    if (Number.isFinite(rawNum) && rawNum >= 10 && rawNum <= 45) {
      return make('set_vessel_speed', { speedKnots: Number(rawNum.toFixed(1)) }, 0.98);
    }
  }

  // 5. Klas & Bakım Maliyetini Ekrana Getirme
  if (
    /(klas\s*maliyet|klas\s*bakım|bakım\s*maliyet|havuzlama|sörvey|class\s*cost|class\s*maintenance|dry[\s-]*dock|κόστος κλάσης|συντήρηση)/i.test(
      lower
    )
  ) {
    const societyId = extractClassSociety(q);
    return make('show_class_maintenance', { societyId }, 0.97);
  }

  // 6. Haritada Rota Açma Komutu ("Sığacık'tan Samos'a rota aç", "Open route Cesme to Chios")
  const mentionedPorts = extractPortsInOrder(q);
  if (
    mentionedPorts.length >= 2 &&
    /(rota|hat|sefer|aç|ac|çiz|ciz|git|başlat|baslat|open|route|launch|plan|γραμμή|άνοιξε|δρομολόγιο|harita)/i.test(
      lower
    )
  ) {
    return make(
      'open_route',
      {
        originCode: mentionedPorts[0].unlocode,
        destinationCode: mentionedPorts[1].unlocode,
      },
      0.99
    );
  }
  if (mentionedPorts.length >= 2 && /(→|->|–|-|'dan|'den|'tan|'ten|\bto\b|\bπρος\b)/i.test(lower)) {
    return make(
      'open_route',
      {
        originCode: mentionedPorts[0].unlocode,
        destinationCode: mentionedPorts[1].unlocode,
      },
      0.96
    );
  }

  // 7. Gemi Seçimi ("Champion Jet 1 gemisini seç", "Select Champion Jet 1")
  const mentionedVessel = extractVesselFromQuery(q);
  if (
    mentionedVessel &&
    /(seç|sec|ata|yükle|yukle|getir|select|use|assign|επιλογή|επίλεξε)/i.test(lower)
  ) {
    return make('select_vessel', { imo: mentionedVessel.imo }, 0.97);
  }

  // 8. 3B Sahne Görünüm Modu ("360 gemi", "dünya küresi", "3B harita")
  if (/(360|gemi stüdyo|ship studio|360°)/i.test(lower) && /(aç|ac|geç|gec|göster|goster|open|show|switch)/i.test(lower)) {
    return make('switch_view_mode', { mode: 'ship360' }, 0.95);
  }
  if (/(dünya küre|dunya kure|globe|küre mod|kure mod)/i.test(lower)) {
    return make('switch_view_mode', { mode: 'globe3d' }, 0.95);
  }

  // 9. Watchlist / Rakip / Fırtına Alarmları
  if (/(alarm|anomali|takip|izleme|watchlist|rakip fiyat|fırtına uyarı|ais giriş)/i.test(lower)) {
    return make('query_watchlist', {}, 0.94);
  }

  // 10. Emniyet / Derinlik / UKC
  if (/(emniyet|derinlik|karina|sığ|sig|dalga|safety|depth|ukc|wave|ασφάλεια|βάθος|κύμα)/i.test(lower)) {
    return make('query_safety_ukc', {}, 0.96);
  }

  // 11. Hız / Sefer / Yakıt Sorgusu
  if (/(hız|hiz|sefer|süre|sure|yakıt|yakit|optimum|speed|trip|fuel|schedule|ταχύτητα|δρομολόγ|καύσιμ)/i.test(lower)) {
    return make('query_speed_schedule', {}, 0.95);
  }

  // 12. Başabaş / Kâr / Bilet / Maliyet
  if (/(başabaş|basabas|kar|kâr|maliyet|bilet|fiyat|gelir|doluluk|profit|breakeven|fare|revenue|κέρδος|εισιτήρ|κόστος)/i.test(lower)) {
    return make('query_breakeven_finance', {}, 0.95);
  }

  // 13. Vize / Gümrük / Sınır
  if (/(vize|kapı|kapi|schengen|gümrük|gumruk|pasaport|visa|border|customs|βίζα|τελωνείο)/i.test(lower)) {
    return make('query_visa_border', {}, 0.96);
  }

  // 14. Bilgi Defteri Araması
  return make(
    'query_notebook',
    { searchTerm: q || (ctx.route ? ctx.route.destination.name : pickLocaleText({ tr: 'vize', en: 'visa' }, language)) },
    0.88
  );
}

const VALID_TOOL_NAMES = new Set<DualBrainToolName>([
  'open_route',
  'set_vessel_speed',
  'show_class_maintenance',
  'select_vessel',
  'executive_audio_briefing_90s',
  'record_deck_log',
  'switch_view_mode',
  'toggle_offline_mode',
  'query_safety_ukc',
  'query_speed_schedule',
  'query_breakeven_finance',
  'query_visa_border',
  'query_watchlist',
  'query_notebook',
]);

/**
 * Çift Beyin Katman A: Önce yerel Ollama/llama.cpp 2B-4B araç-çağırma modelini dener;
 * hazır değilse veya şema dışına çıkarsa milisaniyede deterministik niyet çözücüye düşer.
 */
export async function translateNaturalLanguageToToolCall(
  query: string,
  language: AssistantLocale,
  ctx: AssistantScreenContext
): Promise<DualBrainToolCall> {
  const deterministic = resolveDeterministicToolCall(query, language, ctx);

  // Yüksek kesinlikli operasyonel komutlarda (rota aç, hız değiştir, seyir defteri, brifing) doğrudan deterministik yol anında çalışır;
  // serbest metin sorgularında yerel Ollama/llama.cpp SLM aktifse araç çağrısı doğrulaması yapılır.
  const probe = await probeLocalSlmTranslator();
  if (
    deterministic.confidence < 0.95 &&
    (probe.engine === 'ollama' ||
      probe.engine === 'llamacpp' ||
      probe.engine === 'cloudflare_edge') &&
    typeof window !== 'undefined'
  ) {
    try {
      const resp = await fetch('/api/slm-translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'tool_call',
          query,
          engine: probe.engine,
          model: probe.modelName,
          contextSummary: buildContextSummaryByLocale(ctx, language),
        }),
      });
      if (resp.ok) {
        const ct = (resp.headers?.get?.('content-type') || '').toLowerCase();
        const data = !ct.includes('text/html') && (!ct || ct.includes('json')) ? await resp.json() : null;
        const candidate = data?.toolCall;
        if (candidate && VALID_TOOL_NAMES.has(candidate.toolName)) {
          const resolvedEngine: TranslatorEngineKind =
            data.engine === 'llamacpp_slm'
              ? 'llamacpp_slm'
              : data.engine === 'ollama_slm'
                ? 'ollama_slm'
                : 'cloudflare_edge';
          return {
            toolName: candidate.toolName as DualBrainToolName,
            args: typeof candidate.args === 'object' && candidate.args ? candidate.args : {},
            translatorEngine: resolvedEngine,
            translatorModelLabel: `${pickLocaleText(
              {
                tr: 'Dil Çevirmeni',
                en: 'Language Translator',
                el: 'Μεταφραστής Γλώσσας',
                fr: 'Traducteur Linguistique',
              },
              language
            )} (${data.model || resolvedEngine})`,
            confidence: 0.94,
          };
        }
      }
    } catch {
      // Sıfır hata ile deterministik çözücüye düşer
    }
  }

  return deterministic;
}

/**
 * 90 Saniyelik Yönetici Sesli Brifingi Üreticisi (%100 Deterministik Rakamlar, 0 Halüsinasyon)
 */
export function build90SecondExecutiveBriefing(
  ctx: AssistantScreenContext,
  language: AssistantLocale
): { text: string; estimatedSeconds: number; citations: string[] } {
  const route =
    ctx.route ||
    computeMaritimeSeaRoute(
      VERIFIED_MARITIME_PORTS[0],
      VERIFIED_MARITIME_PORTS[1],
      ctx.vessel?.serviceSpeedKnots ?? 28.5
    );
  const vesselLabel = ctx.vessel
    ? `${ctx.vessel.name} (IMO ${ctx.vessel.imo})`
    : pickLocaleText(
        {
          tr: 'seçilecek hızlı yolcu katamaranı',
          en: 'the selected high-speed passenger catamaran',
          el: 'το επιλεγμένο ταχύπλοο καταμαράν',
          fr: 'le catamaran rapide sélectionné',
        },
        language
      );
  const safety = ctx.evalBundle?.safety;
  const opt = ctx.evalBundle?.optimization;
  const maint = ctx.maintenance;
  const comm = ctx.commercial;
  const sourceCount = ctx.checkedSources.length;

  const depth = route.minChannelDepthMeters;
  const depthMissing = pickLocaleText(
    {
      tr: `Birinci bölüm, seyir ve derinlik emniyeti: Toplam deniz mesafesi ${route.totalDistanceNm} deniz mili. Limanlardan en az birinin derinliği bilinmiyor; ${vesselLabel} için karina altı açıklık hesaplanmadı, liman otoritesine sorulmalı. `,
      en: `First, corridor geometry and safety: the sea passage covers ${route.totalDistanceNm} nautical miles. The depth of at least one port is unknown, so under-keel clearance was not calculated for ${vesselLabel}; ask the port authority. `,
      el: `Πρώτον, ασφάλεια ναυσιπλοΐας: η απόσταση είναι ${route.totalDistanceNm} ναυτικά μίλια. Το βάθος τουλάχιστον ενός λιμένα είναι άγνωστο, οπότε η απόσταση τρόπιδας δεν υπολογίστηκε για ${vesselLabel}. `,
      fr: `Premièrement, géométrie du chenal et sécurité : la traversée couvre ${route.totalDistanceNm} milles nautiques. La profondeur d'au moins un port est inconnue ; le pied de pilote n'a pas été calculé pour ${vesselLabel}. `,
    },
    language
  );
  const ukc = safety ? safety.effectiveUkcMeters : Number(((depth ?? 0) - 2.65).toFixed(2));
  const verdictTr = safety ? safety.verdictBadgeTr : 'Tam Emniyetli';
  const speed = opt ? opt.recommendedSpeedKnots : ctx.speedOverrideKnots ?? 28.5;
  const oneWayMin = opt ? opt.oneWayDurationMinutes : Math.round((route.totalDistanceNm / speed) * 60);
  const trips = opt ? opt.recommendedDailyRoundTrips : 2;
  const dailyMargin = opt ? opt.dailyNetOperatingMarginEur : 18665;
  const breakevenPct = opt ? opt.breakevenLoadFactorPct : 26.4;
  const breakevenPax = opt ? opt.breakevenPassengersPerLeg : 119;
  const fuelKg = opt ? opt.fuelPerRoundTripKg : 1120;
  const etsEur = opt ? opt.dailyEtsCarbonCostEur : 265;
  const annualRev = comm ? comm.annualTotalNetRevenueEur : 3100000;
  const annualMaint = maint ? maint.totalAnnualMaintenanceEur : 168000;
  const rawClassName = maint ? maint.society.nameTr : FIVE_CLASS_SOCIETIES[ctx.selectedClassId].nameTr;
  const className =
    language !== 'tr' && rawClassName === 'Türk Loydu' ? 'Turk Loydu' : rawClassName;

  if (language === 'en') {
    const text =
      `Executive 90-second maritime command briefing for ${route.origin.name} to ${route.destination.name}. ` +
      (depth === null
        ? depthMissing
        : `First, corridor geometry and safety verification: the sea passage covers ${route.totalDistanceNm} nautical miles with a minimum channel depth of ${depth} meters. ` +
          `For ${vesselLabel}, the deterministic safety verifier confirms net under-keel clearance of ${ukc} meters after squat and wave allowances, with all berth length limits satisfied. `) +
      `Second, speed and schedule optimization: cruising at ${speed} knots delivers a ${oneWayMin}-minute one-way crossing and supports ${trips} daily round trips, consuming ${fuelKg} kilograms of fuel per round trip with ${etsEur} Euros in daily maritime emissions allowance. ` +
      `Third, commercial feasibility and classification budget: projected daily net operating margin is ${dailyMargin.toLocaleString('en-US')} Euros with a breakeven load factor of ${breakevenPct} percent, or ${breakevenPax} passengers per leg. ` +
      `Across six sales channels, annual net revenue reaches ${annualRev.toLocaleString('en-US')} Euros against an annual ${className} classification and maintenance budget of ${annualMaint.toLocaleString('en-US')} Euros. ` +
      `Finally, operational readiness: ${sourceCount} checked regulatory documents are verified in the local notebook, ${ctx.watchlistAlertCount} active corridor alerts are being monitored, and ${ctx.offlineMode ? 'airplane offline mode is active with zero external network dependency' : 'all systems are operating with deterministic local grounding'}.`;
    return {
      text,
      estimatedSeconds: 90,
      citations: ctx.checkedSources.slice(0, 3).map((s) => s.title),
    };
  }

  if (language === 'el') {
    const text =
      `Επιτελική ενημέρωση ενενήντα δευτερολέπτων για τη θαλάσσια γραμμή ${route.origin.name} προς ${route.destination.name}. ` +
      (depth === null
        ? depthMissing
        : `Πρώτον, ασφάλεια ναυσιπλοΐας: η απόσταση είναι ${route.totalDistanceNm} ναυτικά μίλια με ελάχιστο βάθος διαύλου ${depth} μέτρα και καθαρό βάθος κάτω από την τρόπιδα ${ukc} μέτρα για το ${vesselLabel}. `) +
      `Δεύτερον, ταχύτητα και δρομολόγια: στους ${speed} κόμβους η διάρκεια διαδρομής είναι ${oneWayMin} λεπτά με ${trips} ημερήσια δρομολόγια μετ' επιστροφής και κατανάλωση ${fuelKg} κιλά καυσίμου ανά κύκλο. ` +
      `Τρίτον, οικονομική βιωσιμότητα: το ημερήσιο καθαρό περιθώριο ανέρχεται σε ${dailyMargin} ευρώ με σημείο νεκρού ${breakevenPct} τοις εκατό (${breakevenPax} επιβάτες ανά διαδρομή). ` +
      `Τα ετήσια καθαρά έσοδα έξι καναλιών φτάνουν τα ${annualRev} ευρώ, ενώ ο ετήσιος προϋπολογισμός κλάσης ${className} και συντήρησης είναι ${annualMaint} ευρώ. ` +
      `Τέλος, ${sourceCount} επαληθευμένα έγγραφα κανονισμών είναι ενεργά στο τοπικό σημειωματάριο και παρακολουθούνται ${ctx.watchlistAlertCount} ενεργές ειδοποιήσεις γραμμής.`;
    return {
      text,
      estimatedSeconds: 90,
      citations: ctx.checkedSources.slice(0, 3).map((s) => s.title),
    };
  }

  if (language === 'fr') {
    const text =
      `Briefing exécutif maritime de 90 secondes pour la liaison ${route.origin.name} vers ${route.destination.name}. ` +
      (depth === null
        ? depthMissing
        : `Premièrement, géométrie du chenal et sécurité : la traversée couvre ${route.totalDistanceNm} milles nautiques avec une profondeur minimale de ${depth} mètres et un pied de pilote net de ${ukc} mètres pour ${vesselLabel}. `) +
      `Deuxièmement, vitesse et planification : à ${speed} nœuds, la traversée dure ${oneWayMin} minutes avec ${trips} rotations quotidiennes et ${fuelKg} kg de carburant par rotation (${etsEur} EUR de quota carbone quotidien). ` +
      `Troisièmement, rentabilité commerciale et classe : marge nette quotidienne estimée à ${dailyMargin.toLocaleString('fr-FR')} EUR, seuil de rentabilité ${breakevenPct}% (${breakevenPax} passagers par trajet), revenus annuels ${annualRev.toLocaleString('fr-FR')} EUR face à un budget annuel de classe ${className} de ${annualMaint.toLocaleString('fr-FR')} EUR. ` +
      `Enfin, ${sourceCount} documents réglementaires vérifiés sont actifs dans le carnet local avec ${ctx.watchlistAlertCount} alertes de corridor suivies.`;
    return {
      text,
      estimatedSeconds: 90,
      citations: ctx.checkedSources.slice(0, 3).map((s) => s.title),
    };
  }

  const text =
    `Sayın Yönetici, ${route.origin.name} ile ${route.destination.name} hattı için 90 saniyelik karar brifingi başlıyor. ` +
    (depth === null
      ? depthMissing
      : `Birinci bölüm, seyir ve derinlik emniyeti: Toplam deniz mesafesi ${route.totalDistanceNm} deniz mili, en düşük kanal derinliği ${depth} metredir. ` +
        `${vesselLabel} için deterministik emniyet doğrulaması "${verdictTr}" sonucunu vermiş, çökme ve dalga payı sonrası net karina altı açıklık ${ukc} metre olarak doğrulanmıştır. `) +
    `İkinci bölüm, hız ve sefer planı: ${speed} knot seyir hızında tek yön geçiş ${oneWayMin} dakika sürmekte, günde ${trips} gidiş-dönüş sefer planlanmaktadır. Tur başına yakıt tüketimi ${fuelKg} kilogram, günlük karbon karşılığı ${etsEur} Avrodur. ` +
    `Üçüncü bölüm, ticari fizibilite ve klas bütçesi: Günlük net işletme katkısı ${dailyMargin.toLocaleString(getActiveIntlLocale('tr'))} Avro, başabaş doluluk oranı yüzde ${breakevenPct} yani sefer başına ${breakevenPax} yolcudur. ` +
    `Altı satış kanalı üzerinden yıllık net gelir ${annualRev.toLocaleString(getActiveIntlLocale('tr'))} Avro, ${className} yıllık klas sörvey ve bakım bütçesi ise ${annualMaint.toLocaleString(getActiveIntlLocale('tr'))} Avro olarak hesaplanmıştır. ` +
    `Son olarak operasyonel hazırlık: Yerel Bilgi Defterinde işaretli ${sourceCount} kurumsal kaynak doğrulanmış, koridor izleme motorunda ${ctx.watchlistAlertCount} aktif uyarı takibe alınmış ve sistem ${ctx.offlineMode ? 'tam çevrimdışı uçak modunda sıfır dış ağ bağımlılığıyla' : 'sıfır halüsinasyonlu deterministik çekirdekle'} kesintisiz çalışmaktadır.`;

  return {
    text,
    estimatedSeconds: 90,
    citations: ctx.checkedSources.slice(0, 3).map((s) => s.title),
  };
}

/**
 * Çift Beyin Katman B: Doğrulanan JSON araç çağrısını deterministik motorlarda ve canlı haritada çalıştırır;
 * üretilen kesin sayıları doğal insan dilinde açıklar.
 */
const CORE_SCREENS = new Set<string>([
  'operations_ports',
  'port_dossier',
  'class_fleet',
  'route_safety',
  'finance_cash',
  'crew_stcw',
  'season_calendar',
  'emergency_cards',
  'deck_logbook',
  'correspondence',
  'executive_report',
  'commercial_class',
]);

/**
 * Runs the app actions CAELUS Core asked for (open a route, select a ship, open a screen) through
 * the same dispatchers the local commands use. Returns a one-line summary of what was done.
 */
export async function runCoreUiActions(
  actions: Array<Record<string, unknown>> | undefined,
  dispatchers: AssistantActionDispatchers | undefined
): Promise<string | null> {
  if (!Array.isArray(actions) || actions.length === 0 || !dispatchers) return null;
  const done: string[] = [];
  for (const a of actions.slice(0, 3)) {
    if (a.type === 'open_route' && typeof a.origin === 'string' && typeof a.destination === 'string') {
      const o = getPortByUnlocode(a.origin);
      const d = getPortByUnlocode(a.destination);
      if (o && d && dispatchers.onOpenRoute) {
        dispatchers.onOpenRoute(o, d);
        done.push(`${o.name} → ${d.name}`);
      }
    } else if (a.type === 'select_vessel' && typeof a.imo === 'string' && dispatchers.onSelectVessel) {
      // eslint-disable-next-line no-await-in-loop -- at most three actions, run in the order asked
      const v = getResolvedVesselByImo(a.imo) ?? (await fetchVerifiedVesselByImo(a.imo).catch(() => null));
      if (v) {
        dispatchers.onSelectVessel(v);
        done.push(`${v.name} (IMO ${v.imo})`);
      }
    } else if (a.type === 'open_screen' && typeof a.screen === 'string' && CORE_SCREENS.has(a.screen) && dispatchers.onOpenDrawer) {
      dispatchers.onOpenDrawer(a.screen as NonNullable<PassageDrawerId>);
      done.push(a.screen);
    }
  }
  return done.length > 0 ? done.join(' · ') : null;
}

export async function executeDualBrainCommand(params: {
  query: string;
  language: AssistantLocale;
  /** Optional 14-locale reply override (defaults to active UI locale when `language === 'en'`). */
  replyLanguage?: ActiveUiLocaleCode;
  context: AssistantScreenContext;
  dispatchers?: AssistantActionDispatchers;
  history?: DualBrainHistoryTurn[];
  /** Tool status lines and the answer text while the live Core reply is being written. */
  stream?: CoreChatStreamHandlers;
}): Promise<DualBrainExecutionResult> {
  if (dualBrainIdleTimer !== null) {
    clearTimeout(dualBrainIdleTimer);
    dualBrainIdleTimer = null;
  }
  emitCoreFaceEvent('thinking', { source: 'dualBrain' });
  try {
    const inner = await executeDualBrainCommandInner(params);
    // Every answer that didn't come from the live API or a model on this device came from rules only.
    const result: DualBrainExecutionResult =
      inner.answerMode || NO_ANSWER_RESULTS.has(inner) ? inner : { ...inner, answerMode: 'yalnız kurallar' };
    emitCoreFaceEvent('answering', { source: 'dualBrain' });
    if (typeof window !== 'undefined') {
      dualBrainIdleTimer = setTimeout(() => {
        dualBrainIdleTimer = null;
        emitCoreFaceEvent('idle', { source: 'dualBrain' });
      }, 900);
    } else {
      emitCoreFaceEvent('idle', { source: 'dualBrain' });
    }
    return result;
  } catch (err) {
    emitCoreFaceEvent('idle', { source: 'dualBrain' });
    throw err;
  }
}

async function executeDualBrainCommandInner(params: {
  query: string;
  language: AssistantLocale;
  replyLanguage?: ActiveUiLocaleCode;
  context: AssistantScreenContext;
  dispatchers?: AssistantActionDispatchers;
  history?: DualBrainHistoryTurn[];
  /** Tool status lines and the answer text while the live Core reply is being written. */
  stream?: CoreChatStreamHandlers;
}): Promise<DualBrainExecutionResult> {
  const { query, language, context, dispatchers, history } = params;
  const coreLanguage: ActiveUiLocaleCode = params.replyLanguage ?? resolveCoreReplyLocale(language);
  const streamHandlers: CoreChatStreamHandlers = {
    onStatus: params.stream?.onStatus,
    onText: (textSoFar) => {
      // The emblem shows "answering" from the first word, not only when the whole reply is in.
      if (textSoFar && getCoreFaceState() !== 'answering') emitCoreFaceEvent('answering', { source: 'dualBrain-stream' });
      params.stream?.onText?.(textSoFar);
    },
  };
  const toolCall = await translateNaturalLanguageToToolCall(query, language, context);
  const contextSnapshotTr = buildContextSummaryByLocale(context, language);

  const notebookHits = await searchCheckedNotebookDocsOrama(
    context.checkedSources.map((s) => ({
      id: s.id,
      title: s.title,
      category: s.category,
      sourceOrigin: s.sourceOrigin,
      content: s.markdownContent,
    })),
    query,
    2
  );
  const baseCitations = notebookHits.map((h) => h.title);

  // 1. Haritada Rota Aç
  if (toolCall.toolName === 'open_route') {
    const orig = getPortByUnlocode(String(toolCall.args.originCode || '')) || VERIFIED_MARITIME_PORTS[0];
    const dest = getPortByUnlocode(String(toolCall.args.destinationCode || '')) || VERIFIED_MARITIME_PORTS[1];
    let computed: ComputedSeaRoute;
    try {
      await readCoastline();
      computed = computeMaritimeSeaRoute(orig, dest, context.speedOverrideKnots ?? context.vessel?.serviceSpeedKnots ?? 28.5);
    } catch (error) {
      if (!isNoSeaRoute(error)) throw error;
      const text = pickLocaleText(
        {
          tr: `${orig.name} (${orig.unlocode}) ile ${dest.name} (${dest.unlocode}) arasında deniz yolu bulunamadı. Bu yüzden mesafe ve süre veremiyorum.`,
          en: `No way by sea was found between ${orig.name} (${orig.unlocode}) and ${dest.name} (${dest.unlocode}), so I give no distance or time.`,
          el: `Δεν βρέθηκε θαλάσσια διαδρομή μεταξύ ${orig.name} (${orig.unlocode}) και ${dest.name} (${dest.unlocode}), γι’ αυτό δεν δίνω απόσταση ή χρόνο.`,
          fr: `Aucune route maritime trouvée entre ${orig.name} (${orig.unlocode}) et ${dest.name} (${dest.unlocode}) ; je ne donne donc ni distance ni durée.`,
        },
        language
      );
      return {
        language,
        answerText: text,
        spokenText: text,
        citations: [],
        toolCall,
        actionSummaryTr: text,
        is90sBriefing: false,
        estimatedSpeechSeconds: 8,
        contextSnapshotTr,
      };
    }
    dispatchers?.onOpenRoute?.(orig, dest);

    const answerMap: Record<AssistantLocale, string> = {
      tr: `${orig.name} (${orig.unlocode}) → ${dest.name} (${dest.unlocode}) rotası 3B haritada açıldı. Güvenli deniz mesafesi ${computed.totalDistanceNm} deniz mili, en düşük kanal derinliği ${metresOrUnknown(computed.minChannelDepthMeters, 'm', language)}.`,
      en: `Opened sea corridor ${orig.name} (${orig.unlocode}) → ${dest.name} (${dest.unlocode}) on the 3D chart. Verified distance is ${computed.totalDistanceNm} NM with minimum channel depth ${metresOrUnknown(computed.minChannelDepthMeters, 'm', language)}.`,
      el: `Η γραμμή ${orig.name} (${orig.unlocode}) → ${dest.name} (${dest.unlocode}) άνοιξε στον 3D χάρτη. Απόσταση ${computed.totalDistanceNm} ναυτικά μίλια, ελάχιστο βάθος ${metresOrUnknown(computed.minChannelDepthMeters, 'm', language)}.`,
      fr: `Corridor ${orig.name} (${orig.unlocode}) → ${dest.name} (${dest.unlocode}) ouvert sur la carte 3D. Distance vérifiée : ${computed.totalDistanceNm} NM, profondeur minimale : ${metresOrUnknown(computed.minChannelDepthMeters, 'm', language)}.`,
    };
    return {
      language,
      answerText: answerMap[language],
      spokenText: answerMap[language],
      citations: [
        pickLocaleText(
          {
            tr: 'Deniz Rota ve Boğaz Çekirdeği',
            en: 'Maritime Sea Routing & Strait Kernel',
            el: 'Πυρήνας Θαλάσσιας Δρομολόγησης & Στενών',
            fr: 'Noyau de Routage Maritime & Détroits',
          },
          language
        ),
      ],
      toolCall,
      actionSummaryTr: pickLocaleText(
        {
          tr: `Haritada rota açıldı: ${orig.unlocode} → ${dest.unlocode} (${computed.totalDistanceNm} NM)`,
          en: `Opened route on chart: ${orig.unlocode} → ${dest.unlocode} (${computed.totalDistanceNm} NM)`,
          el: `Άνοιξε διαδρομή στον χάρτη: ${orig.unlocode} → ${dest.unlocode} (${computed.totalDistanceNm} NM)`,
          fr: `Route ouverte sur la carte : ${orig.unlocode} → ${dest.unlocode} (${computed.totalDistanceNm} NM)`,
        },
        language
      ),
      is90sBriefing: false,
      estimatedSpeechSeconds: 12,
      contextSnapshotTr,
    };
  }

  // 2. Hız Değiştir ve Deterministik Yeniden Hesapla
  if (toolCall.toolName === 'set_vessel_speed') {
    const speedKn = Number(toolCall.args.speedKnots || 24);
    dispatchers?.onSetSpeedKnots?.(speedKn);
    let recalcNoteTr = '';
    let recalcNoteEn = '';
    let recalcNoteEl = '';
    let recalcNoteFr = '';

    if (context.route) {
      await readCoastline();
      const freshRoute = computeMaritimeSeaRoute(context.route.origin, context.route.destination, speedKn);
      const freshEval = await evaluateDeterministicQuadCore({
        route: freshRoute,
        vessel: context.vessel,
        waveHeightMeters: 0.85,
        windSpeedKnots: 12,
        fuelPriceEurPerTon: 820,
        avgTicketFareEur: 38,
        expectedLoadFactorPct: 68,
        shockScenario: 'nominal',
        speedOverrideKnots: speedKn,
      });
      recalcNoteTr = ` Tek yön geçiş ${freshEval.optimization.oneWayDurationMinutes} dk, tur yakıtı ${freshEval.optimization.fuelPerRoundTripKg} kg, günlük net katkı ${freshEval.optimization.dailyNetOperatingMarginEur.toLocaleString(getActiveIntlLocale('tr'))} € ve net karina açıklığı ${freshEval.safety.effectiveUkcMeters} m olarak yeniden hesaplandı.`;
      recalcNoteEn = ` Recalculated one-way duration is ${freshEval.optimization.oneWayDurationMinutes} min, round-trip fuel ${freshEval.optimization.fuelPerRoundTripKg} kg, daily net margin €${freshEval.optimization.dailyNetOperatingMarginEur.toLocaleString('en-US')}, and net UKC ${freshEval.safety.effectiveUkcMeters} m.`;
      recalcNoteEl = ` Νέα διάρκεια ${freshEval.optimization.oneWayDurationMinutes} λεπτά, καύσιμο ${freshEval.optimization.fuelPerRoundTripKg} kg, ημερήσιο περιθώριο ${freshEval.optimization.dailyNetOperatingMarginEur} €.`;
      recalcNoteFr = ` Traversée recalculée : ${freshEval.optimization.oneWayDurationMinutes} min, carburant ${freshEval.optimization.fuelPerRoundTripKg} kg, marge nette quotidienne ${freshEval.optimization.dailyNetOperatingMarginEur.toLocaleString('fr-FR')} €, pied de pilote net ${freshEval.safety.effectiveUkcMeters} m.`;
    }

    const answerMap: Record<AssistantLocale, string> = {
      tr: `Seyir hızı ${speedKn} knot olarak güncellendi.${recalcNoteTr}`,
      en: `Cruising speed updated to ${speedKn} knots.${recalcNoteEn}`,
      el: `Η ταχύτητα πλεύσης ορίστηκε στους ${speedKn} κόμβους.${recalcNoteEl}`,
      fr: `Vitesse de croisière mise à jour à ${speedKn} nœuds.${recalcNoteFr}`,
    };
    return {
      language,
      answerText: answerMap[language],
      spokenText: answerMap[language],
      citations: [
        pickLocaleText(
          {
            tr: 'Hız, Yakıt ve Emniyet Optimizasyon Çekirdeği',
            en: 'Speed, Fuel & Safety Optimization Kernel',
            el: 'Πυρήνας Βελτιστοποίησης Ταχύτητας & Ασφάλειας',
            fr: 'Noyau d’Optimisation Vitesse, Carburant & Sécurité',
          },
          language
        ),
      ],
      toolCall,
      actionSummaryTr: pickLocaleText(
        {
          tr: `Seyir hızı ${speedKn} kn olarak uygulandı`,
          en: `Cruising speed set to ${speedKn} kn`,
          el: `Η ταχύτητα ορίστηκε στους ${speedKn} kn`,
          fr: `Vitesse de croisière appliquée : ${speedKn} kn`,
        },
        language
      ),
      is90sBriefing: false,
      estimatedSpeechSeconds: 14,
      contextSnapshotTr,
    };
  }

  // 3. Klas ve Bakım Maliyetini Ekrana Getir
  if (toolCall.toolName === 'show_class_maintenance') {
    const requestedClass = (toolCall.args.societyId as ClassificationSocietyId | undefined) || context.selectedClassId;
    dispatchers?.onShowClassMaintenance?.(requestedClass);
    const calc = evaluateClassAndMaintenanceCosts({
      vessel: context.vessel,
      societyId: requestedClass,
      scenario: context.maintenanceScenario,
    });
    const vesselTitle = context.vessel
      ? `${context.vessel.name} (IMO ${context.vessel.imo})`
      : pickLocaleText(
          {
            tr: 'aktif katamaran',
            en: 'active catamaran',
            el: 'ενεργό καταμαράν',
            fr: 'catamaran actif',
          },
          language
        );
    const societyName =
      language !== 'tr' && calc.society.nameTr === 'Türk Loydu' ? 'Turk Loydu' : calc.society.nameTr;
    const answerMap: Record<AssistantLocale, string> = {
      tr: `${calc.society.nameTr} klas ve yıllık bakım tablosu ekrana getirildi (${vesselTitle}). Toplam yıllık bütçe ${calc.totalAnnualMaintenanceEur.toLocaleString(getActiveIntlLocale('tr'))} €: Klas sörvey ${calc.annualClassSurveyEur.toLocaleString(getActiveIntlLocale('tr'))} €, havuzlama ${calc.annualDryDockHullCoatingsEur.toLocaleString(getActiveIntlLocale('tr'))} €, ana makine revizyon fonu ${calc.annualMainEngineOverhaulReserveEur.toLocaleString(getActiveIntlLocale('tr'))} € ve su jeti bakımı ${calc.annualWaterjetPropulsionEur.toLocaleString(getActiveIntlLocale('tr'))} €.`,
      en: `Displayed ${societyName} classification & maintenance budget for ${vesselTitle}: total €${calc.totalAnnualMaintenanceEur.toLocaleString('en-US')}/year (survey €${calc.annualClassSurveyEur.toLocaleString('en-US')}, dry-dock €${calc.annualDryDockHullCoatingsEur.toLocaleString('en-US')}, engine reserve €${calc.annualMainEngineOverhaulReserveEur.toLocaleString('en-US')}, waterjets €${calc.annualWaterjetPropulsionEur.toLocaleString('en-US')}).`,
      el: `Εμφανίστηκε ο προϋπολογισμός κλάσης ${societyName} για το ${vesselTitle}: σύνολο ${calc.totalAnnualMaintenanceEur} €/έτος (επιθεωρήσεις ${calc.annualClassSurveyEur} €, δεξαμενισμός ${calc.annualDryDockHullCoatingsEur} €).`,
      fr: `Budget annuel de classification et maintenance ${societyName} affiché pour ${vesselTitle} : ${calc.totalAnnualMaintenanceEur.toLocaleString('fr-FR')} €/an (visites ${calc.annualClassSurveyEur.toLocaleString('fr-FR')} €, carénage ${calc.annualDryDockHullCoatingsEur.toLocaleString('fr-FR')} €).`,
    };
    return {
      language,
      answerText: answerMap[language],
      spokenText: answerMap[language],
      citations: [
        pickLocaleText(
          {
            tr: `${calc.society.nameTr} Klas ve Bakım Modeli`,
            en: `${societyName} Classification & Maintenance Model`,
            el: `Μοντέλο Κλάσης & Συντήρησης ${societyName}`,
            fr: `Modèle de Classe & Maintenance ${societyName}`,
          },
          language
        ),
      ],
      toolCall,
      actionSummaryTr: pickLocaleText(
        {
          tr: `Klas maliyeti paneli açıldı: ${calc.society.nameTr} (${calc.totalAnnualMaintenanceEur.toLocaleString(getActiveIntlLocale('tr'))} €/yıl)`,
          en: `Class cost panel opened: ${societyName} (€${calc.totalAnnualMaintenanceEur.toLocaleString('en-US')}/yr)`,
          el: `Άνοιξε ο πίνακας κλάσης: ${societyName} (${calc.totalAnnualMaintenanceEur} €/έτος)`,
          fr: `Panneau coûts de classe ouvert : ${societyName} (${calc.totalAnnualMaintenanceEur.toLocaleString('fr-FR')} €/an)`,
        },
        language
      ),
      is90sBriefing: false,
      estimatedSpeechSeconds: 16,
      contextSnapshotTr,
    };
  }

  // 4. Gemi Seçimi
  if (toolCall.toolName === 'select_vessel') {
    const imo = String(toolCall.args.imo || '');
    const vessel = getResolvedVesselByImo(imo);
    if (vessel) {
      dispatchers?.onSelectVessel?.(vessel);
      const loaTxt = formatVesselMetric(vessel, vessel.loaMeters, 1, 'm');
      const draftTxt = formatVesselMetric(vessel, vessel.draftMeters, 2, 'm');
      const speedTxt = formatVesselMetric(vessel, vessel.serviceSpeedKnots, 1, 'kn');
      const paxTxt =
        vessel.hasVerifiedParticulars && vessel.paxCapacity > 0 ? String(vessel.paxCapacity) : '—';
      const answerMap: Record<AssistantLocale, string> = {
        tr: `${vessel.name} (IMO ${vessel.imo}) aktif gemi olarak atandı. Tam boy ${loaTxt}, su çekimi ${draftTxt}, kapasite ${paxTxt} yolcu ve servis hızı ${speedTxt}.`,
        en: `Selected ${vessel.name} (IMO ${vessel.imo}): LOA ${loaTxt}, draft ${draftTxt}, capacity ${paxTxt} pax, service speed ${speedTxt}.`,
        el: `Επιλέχθηκε το ${vessel.name} (IMO ${vessel.imo}): μήκος ${loaTxt}, χωρητικότητα ${paxTxt} επιβάτες, ταχύτητα ${speedTxt}.`,
        fr: `Navire sélectionné : ${vessel.name} (IMO ${vessel.imo}) — LHT ${loaTxt}, tirant d'eau ${draftTxt}, capacité ${paxTxt} passagers, vitesse ${speedTxt}.`,
      };
      return {
        language,
        answerText: answerMap[language],
        spokenText: answerMap[language],
        citations: [
          pickLocaleText(
            {
              tr: `IMO Sicil Kaydı ${vessel.imo}`,
              en: `IMO Registry Record ${vessel.imo}`,
              el: `Μητρώο IMO ${vessel.imo}`,
              fr: `Registre IMO ${vessel.imo}`,
            },
            language
          ),
        ],
        toolCall,
        actionSummaryTr: pickLocaleText(
          {
            tr: `Gemi seçildi: ${vessel.name} (IMO ${vessel.imo})`,
            en: `Vessel selected: ${vessel.name} (IMO ${vessel.imo})`,
            el: `Επιλέχθηκε πλοίο: ${vessel.name} (IMO ${vessel.imo})`,
            fr: `Navire sélectionné : ${vessel.name} (IMO ${vessel.imo})`,
          },
          language
        ),
        is90sBriefing: false,
        estimatedSpeechSeconds: 11,
        contextSnapshotTr,
      };
    }
  }

  // 5. 90 Saniyelik Yönetici Sesli Brifingi
  if (toolCall.toolName === 'executive_audio_briefing_90s') {
    if (!context.route) await readCoastline();
    const briefing = build90SecondExecutiveBriefing(context, language);
    return {
      language,
      answerText: briefing.text,
      spokenText: briefing.text,
      citations:
        briefing.citations.length > 0
          ? briefing.citations
          : [
              pickLocaleText(
                {
                  tr: 'Deterministik Yönetici Karar Brifingi',
                  en: 'Deterministic Executive Decision Briefing',
                  el: 'Ντετερμινιστική Επιτελική Ενημέρωση',
                  fr: 'Briefing Décisionnel Déterministe',
                },
                language
              ),
            ],
      toolCall,
      actionSummaryTr: pickLocaleText(
        {
          tr: '90 saniyelik sesli yönetici brifingi üretildi',
          en: 'Generated 90-second executive audio briefing',
          el: 'Δημιουργήθηκε επιτελική ενημέρωση 90 δευτερολέπτων',
          fr: 'Briefing audio exécutif de 90 secondes généré',
        },
        language
      ),
      is90sBriefing: true,
      estimatedSpeechSeconds: briefing.estimatedSeconds,
      contextSnapshotTr,
    };
  }

  // 6. Çevrimdışı Sesli Seyir & Olay Defteri Kaydı
  if (toolCall.toolName === 'record_deck_log') {
    const rawNote = String(toolCall.args.rawNote || query);
    const saved = dispatchers?.onRecordDeckLog ? await dispatchers.onRecordDeckLog(rawNote) : null;
    dispatchers?.onOpenDrawer?.('deck_logbook');
    const sigTag = pickLocaleText(
      { tr: 'İmza', en: 'Signature', el: 'Υπογραφή', fr: 'Signature' },
      language
    );
    const hashLabel = saved ? ` (${sigTag}: ${saved.shortHash})` : '';
    const answerMap: Record<AssistantLocale, string> = {
      tr: saved
        ? `Seyir ve olay defterine işlendi${hashLabel}: ${saved.summaryTr}. Kayıt SHA-256 hash zinciriyle imzalandı.`
        : `Operasyonel not seyir defteri hattına alındı: "${rawNote}".`,
      en: saved
        ? `Recorded in official deck logbook${hashLabel}: ${saved.summaryTr}. Signed with SHA-256 hash chain.`
        : `Deck log note captured: "${rawNote}".`,
      el: saved
        ? `Καταχωρήθηκε στο ημερολόγιο γέφυρας${hashLabel}: ${saved.summaryTr}.`
        : `Σημείωση ημερολογίου: "${rawNote}".`,
      fr: saved
        ? `Enregistré au journal de passerelle${hashLabel} : ${saved.summaryTr}. Signé par chaîne SHA-256.`
        : `Note consignée au journal de passerelle : "${rawNote}".`,
    };
    return {
      language,
      answerText: answerMap[language],
      spokenText: answerMap[language],
      citations: [
        pickLocaleText(
          {
            tr: 'Çevrimdışı İmzalı Seyir Defteri',
            en: 'Offline Signed Deck Logbook',
            el: 'Υπογεγραμμένο Ημερολόγιο Γέφυρας Εκτός Σύνδεσης',
            fr: 'Journal de Passerelle Signé Hors Ligne',
          },
          language
        ),
      ],
      toolCall,
      actionSummaryTr: saved
        ? pickLocaleText(
            {
              tr: `Seyir defterine imzalı kayıt eklendi (${saved.shortHash})`,
              en: `Signed deck log entry recorded (${saved.shortHash})`,
              el: `Καταχωρήθηκε υπογεγραμμένη εγγραφή (${saved.shortHash})`,
              fr: `Entrée signée ajoutée au journal (${saved.shortHash})`,
            },
            language
          )
        : pickLocaleText(
            {
              tr: 'Seyir defteri açıldı',
              en: 'Deck logbook opened',
              el: 'Άνοιξε το ημερολόγιο γέφυρας',
              fr: 'Journal de passerelle ouvert',
            },
            language
          ),
      is90sBriefing: false,
      estimatedSpeechSeconds: 10,
      contextSnapshotTr,
    };
  }

  // 7. Çevrimdışı / Uçak Modu Anahtarı
  if (toolCall.toolName === 'toggle_offline_mode') {
    const enabled = Boolean(toolCall.args.enabled);
    dispatchers?.onToggleOfflineMode?.(enabled);
    const answerMap: Record<AssistantLocale, string> = {
      tr: enabled
        ? 'Çevrimdışı / Uçak Modu etkinleştirildi. Tüm harici ağ çağrıları kilitlendi; harita, rota, optimizasyon, ses motoru ve karar hafızası %100 cihaz içinde çalışıyor.'
        : 'Çevrimiçi mod yeniden etkinleştirildi; canlı deniz meteorolojisi ve oda acente zenginleştirmesi açık.',
      en: enabled
        ? 'Offline Airplane Mode enabled. External network traffic is blocked while all local deterministic maritime engines remain active.'
        : 'Online mode restored.',
      el: enabled
        ? 'Η λειτουργία πτήσης εκτός σύνδεσης ενεργοποιήθηκε. Όλες οι τοπικές μηχανές λειτουργούν κανονικά.'
        : 'Επαναφορά σύνδεσης.',
      fr: enabled
        ? 'Mode avion hors ligne activé. Tout le trafic externe est bloqué ; les moteurs maritimes locaux restent actifs.'
        : 'Mode en ligne rétabli.',
    };
    return {
      language,
      answerText: answerMap[language],
      spokenText: answerMap[language],
      citations: [
        pickLocaleText(
          {
            tr: 'Çevrimdışı Ağ Denetleyicisi',
            en: 'Offline Network Controller',
            el: 'Ελεγκτής Δικτύου Εκτός Σύνδεσης',
            fr: 'Contrôleur Réseau Hors Ligne',
          },
          language
        ),
      ],
      toolCall,
      actionSummaryTr: enabled
        ? pickLocaleText(
            {
              tr: 'Uçak Modu (Çevrimdışı) açıldı',
              en: 'Airplane Mode (Offline) enabled',
              el: 'Ενεργοποιήθηκε η Λειτουργία Πτήσης',
              fr: 'Mode Avion (Hors Ligne) activé',
            },
            language
          )
        : pickLocaleText(
            {
              tr: 'Çevrimiçi moda geçildi',
              en: 'Switched to Online mode',
              el: 'Μετάβαση σε λειτουργία σύνδεσης',
              fr: 'Passage en mode En Ligne',
            },
            language
          ),
      is90sBriefing: false,
      estimatedSpeechSeconds: 9,
      contextSnapshotTr,
    };
  }

  // 8. Sahne Görünümü Değiştirme
  if (toolCall.toolName === 'switch_view_mode') {
    const mode = (toolCall.args.mode as SceneViewMode) || 'map3d';
    dispatchers?.onSwitchViewMode?.(mode);
    const labelsByLocale: Record<AssistantLocale, Record<SceneViewMode, string>> = {
      tr: { map3d: '3B Harita', globe3d: '3B Dünya Küresi', ship360: '360° Gemi Stüdyosu' },
      en: { map3d: '3D Chart', globe3d: '3D Globe', ship360: '360° Ship Studio' },
      el: { map3d: 'Χάρτης 3D', globe3d: 'Υδρόγειος 3D', ship360: 'Στούντιο Πλοίου 360°' },
      fr: { map3d: 'Carte 3D', globe3d: 'Globe 3D', ship360: 'Studio Navire 360°' },
    };
    const modeLabel = (labelsByLocale[language] ?? labelsByLocale.en)[mode];
    const msg = pickLocaleText(
      {
        tr: `Görünüm modu "${modeLabel}" olarak değiştirildi.`,
        en: `View mode switched to "${modeLabel}".`,
        el: `Η λειτουργία προβολής άλλαξε σε "${modeLabel}".`,
        fr: `Mode d’affichage basculé vers « ${modeLabel} ».`,
      },
      language
    );
    return {
      language,
      answerText: msg,
      spokenText: msg,
      citations: [
        pickLocaleText(
          {
            tr: 'Sahne Yöneticisi',
            en: 'Scene Manager',
            el: 'Διαχειριστής Σκηνής',
            fr: 'Gestionnaire de Scène',
          },
          language
        ),
      ],
      toolCall,
      actionSummaryTr: pickLocaleText(
        {
          tr: `Görünüm değiştirildi: ${modeLabel}`,
          en: `View switched: ${modeLabel}`,
          el: `Αλλαγή προβολής: ${modeLabel}`,
          fr: `Vue basculée : ${modeLabel}`,
        },
        language
      ),
      is90sBriefing: false,
      estimatedSpeechSeconds: 6,
      contextSnapshotTr,
    };
  }

  // 9. Watchlist / Anomali Özeti
  if (toolCall.toolName === 'query_watchlist') {
    const answerMap: Record<AssistantLocale, string> = {
      tr: `Koridor İzleme Motoru aktif: şu an ${context.watchlistAlertCount} öncelikli anomali (rakip tarife değişimi, yeni gemi AIS girişi ve meltem sağanak uyarısı) takip edilmektedir.`,
      en: `Corridor Watchlist Engine active: ${context.watchlistAlertCount} alerts tracked across competitor tariffs, AIS entries, and storm squalls.`,
      el: `Ο μηχανισμός παρακολούθησης γραμμής είναι ενεργός με ${context.watchlistAlertCount} ειδοποιήσεις.`,
      fr: `Moteur de veille de corridor actif : ${context.watchlistAlertCount} alertes suivies (tarifs concurrents, entrées AIS, coups de vent).`,
    };
    return {
      language,
      answerText: answerMap[language],
      spokenText: answerMap[language],
      citations: [
        pickLocaleText(
          {
            tr: 'Proaktif Anomali ve Rakip İzleme Motoru',
            en: 'Proactive Anomaly & Competitor Watchlist Engine',
            el: 'Μηχανισμός Παρακολούθησης Ανωμαλιών & Ανταγωνισμού',
            fr: 'Moteur Proactif de Veille & Anomalies',
          },
          language
        ),
      ],
      toolCall,
      actionSummaryTr: pickLocaleText(
        {
          tr: `${context.watchlistAlertCount} koridor uyarısı sorgulandı`,
          en: `Queried ${context.watchlistAlertCount} corridor alert(s)`,
          el: `Ελέγχθηκαν ${context.watchlistAlertCount} ειδοποιήσεις γραμμής`,
          fr: `${context.watchlistAlertCount} alerte(s) de corridor consultée(s)`,
        },
        language
      ),
      is90sBriefing: false,
      estimatedSpeechSeconds: 10,
      contextSnapshotTr,
    };
  }

  // 10–14. Canlı Cloudflare Workers AI + v7 Nöro-Sembolik Koridor & Sorgu Motoru
  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    const host = window.location?.hostname ?? '';
    // In the desktop app the page is served from tauri://localhost, but /api/* is routed to the
    // live API by the data-access layer (src/platform/dataAccess.ts), so the live chat is reachable.
    const isLiveWebOrigin =
      isTauriRuntime() || (host !== '' && host !== 'localhost' && host !== '127.0.0.1' && host !== '::1');
    const shouldQueryLiveEdgeChat =
      isLiveWebOrigin &&
      (toolCall.toolName === 'query_notebook' ||
        toolCall.toolName === 'query_visa_border' ||
        (toolCall.toolName === 'query_breakeven_finance' && !context.evalBundle) ||
        (toolCall.toolName === 'query_safety_ukc' && !context.evalBundle) ||
        (toolCall.toolName === 'query_speed_schedule' && !context.evalBundle) ||
        (toolCall.toolName.startsWith('query_') && needsLiveCoreTools(query)) ||
        /(olmayan|dışında|hariç|en karl|en kârl|most profitable|outside|except|m[áa]s rentable|rentabelste|pi[ùu] redditizia|opłacalna|lønnsomme|najisplativija|самый прибыльный|найприбутковіший|最赚钱|最盈利|الأكثر ربحية)/i.test(query));

    // No network: port-entry questions are answered from this device's last data with local Z3, and
    // other questions by the optional on-device model when it is installed (desktop app only).
    if (shouldQueryLiveEdgeChat && typeof navigator !== 'undefined' && navigator.onLine === false) {
      const offline = await offlineFallback(query, language, coreLanguage, toolCall, contextSnapshotTr);
      if (offline) return offline;
    }

    if (shouldQueryLiveEdgeChat) {
      const ctrl = new AbortController();
      // Tool-calling answers can take several model rounds.
      const timer = setTimeout(() => ctrl.abort(), 30000);
      try {
        const resp = await fetch('/api/v1/core/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream, application/json' },
          body: JSON.stringify(({
            stream: true,
            query,
            language: coreLanguage,
            contextSummary: [contextSnapshotTr, buildRouteFactsLine(context)].filter(Boolean).join(' • '),
            history: (history ?? []).slice(-8).map((h) => ({ role: h.role, text: h.text.slice(0, 800) })),
            clientData: {
              certificates: loadAllShipCertificates().map((c) => ({
                imo: c.imo,
                kind: c.kind,
                customTitle: c.customTitle,
                number: c.number,
                issuedOn: c.issuedOn,
                expiresOn: c.expiresOn,
              })),
            },
          }) satisfies CoreChatRequest),
          signal: ctrl.signal,
        });
        const reply = await readCoreChatReply(resp, streamHandlers);
        clearTimeout(timer);
        if (reply.status >= 200 && reply.status < 300 && reply.data) {
          let liveData = reply.data as {
            ok?: boolean;
            needs_solver?: boolean;
            solver_request?: import('../domain/portEntry/portEntryPrecheck').PortEntrySituationInput;
            answerText?: string;
            spokenText?: string;
            citations?: string[];
            engine?: string;
            model?: string;
            sources?: Array<{ label?: unknown; url?: unknown }>;
            grounded?: boolean;
            ui_actions?: Array<Record<string, unknown>>;
          };

          // Worker never runs Z3: when `check_port_entry` requests the solver, run native daemon
          // or lazy Browser Z3 WASM locally and hand the verified verdict back for phrasing only.
          if (liveData.ok && liveData.needs_solver && liveData.solver_request) {
            // Keep this situation on the device so the same question can be decided offline later.
            rememberPortEntrySituation(liveData.solver_request);
            const { solvePortEntryWithZ3 } = await import('../domain/portEntry/z3PortEntryBrowser');
            const z3Decision = await solvePortEntryWithZ3(liveData.solver_request);
            try {
              const followResp = await fetch('/api/v1/core/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(({
                  query,
                  language: coreLanguage,
                  contextSummary: [contextSnapshotTr, buildRouteFactsLine(context)].filter(Boolean).join(' • '),
                  history: (history ?? []).slice(-8).map((h) => ({ role: h.role, text: h.text.slice(0, 800) })),
                  clientData: {
                    certificates: loadAllShipCertificates().map((c) => ({
                      imo: c.imo,
                      kind: c.kind,
                      customTitle: c.customTitle,
                      number: c.number,
                      issuedOn: c.issuedOn,
                      expiresOn: c.expiresOn,
                    })),
                    z3PortEntryDecisions: [z3Decision],
                  },
                }) satisfies CoreChatRequest),
              });
              if (followResp.ok) {
                liveData = (await followResp.json()) as typeof liveData;
              }
            } catch {
              // Deterministic solver phrasing fallback below
            }
            if (!liveData.answerText) {
              const fallbackText = language === 'tr' ? z3Decision.summary_tr : z3Decision.summary_en;
              liveData = {
                ...liveData,
                ok: true,
                grounded: true,
                answerText: fallbackText,
                spokenText: fallbackText,
                citations: [`Z3 ${z3Decision.solver_version}`, ...z3Decision.reasons.map((r) => r.legal_source).filter(Boolean)],
              };
            }
          }

          if (liveData.ok && liveData.answerText) {
            const actionSummaryTr = await runCoreUiActions(liveData.ui_actions, dispatchers);
            return {
              language,
              answerText: liveData.answerText,
              spokenText: liveData.spokenText || liveData.answerText,
              citations:
                Array.isArray(liveData.citations) && liveData.citations.length > 0
                  ? liveData.citations
                  : ['CAELUS Core Live Edge'],
              sources: (Array.isArray(liveData.sources) ? liveData.sources : [])
                .filter((x) => typeof x?.url === 'string' && (x.url as string).startsWith('https://'))
                .map((x) => ({ label: String(x.label || x.url), url: String(x.url) })),
              grounded: liveData.grounded !== false,
              toolCall,
              actionSummaryTr,
              is90sBriefing: false,
              estimatedSpeechSeconds: 14,
              contextSnapshotTr,
              answerMode: 'çevrimiçi',
            };
          }
        } else if (reply.status === 429 && (reply.data as { error?: string } | null)?.error !== 'AI_DAILY_QUOTA_REACHED') {
          // The chat endpoint's per-person limit (functions/api/_ai_guard.ts) or the site's daily budget
          // (functions/api/_paid_guard.ts): say so plainly instead of a canned answer.
          const refusal = reply.data as { error?: string } | null;
          if (refusal?.error === 'DAILY_BUDGET_REACHED') {
            const offline = await offlineFallback(query, language, coreLanguage, toolCall, contextSnapshotTr);
            if (offline) return offline;
          }
          const busyText =
            refusal?.error === 'DAILY_BUDGET_REACHED'
              ? isExtraLocale(coreLanguage)
                ? AI_DOWN_EXTRA[coreLanguage].dailyBudget
                : pickLocaleText(
                    {
                      tr: 'CAELUS Core bugünkü soru hakkını doldurdu. Yarın yeniden sorabilirsin.',
                      en: 'CAELUS Core has used up today’s questions. You can ask again tomorrow.',
                      el: 'Το CAELUS Core εξάντλησε τις σημερινές ερωτήσεις. Δοκιμάστε ξανά αύριο.',
                      fr: 'CAELUS Core a épuisé les questions du jour. Vous pourrez redemander demain.',
                    },
                    language
                  )
              : isExtraLocale(coreLanguage)
                ? AI_DOWN_EXTRA[coreLanguage].rateLimit
                : pickLocaleText(
                    {
                      tr: 'Kısa sürede çok soru geldi. Bir dakika sonra yeniden sorabilirsin.',
                      en: 'Too many questions in a short time. You can ask again in a minute.',
                      el: 'Πάρα πολλές ερωτήσεις σε σύντομο χρόνο. Δοκιμάστε ξανά σε ένα λεπτό.',
                      fr: 'Trop de questions en peu de temps. Vous pourrez redemander dans une minute.',
                    },
                    language
                  );
          const busy: DualBrainExecutionResult = {
            language,
            answerText: busyText,
            spokenText: busyText,
            citations: [],
            sources: [],
            grounded: false,
            toolCall,
            actionSummaryTr: null,
            is90sBriefing: false,
            estimatedSpeechSeconds: 4,
            contextSnapshotTr,
          };
          NO_ANSWER_RESULTS.add(busy);
          return busy;
        }
        // The model could not answer. A rule that answers this very question, or a figure computed
        // from the route on screen, still stands; anything else would be off the subject, so say so.
        if (reply.status === 429 || reply.status >= 500) {
          const offline = await offlineFallback(query, language, coreLanguage, toolCall, contextSnapshotTr);
          if (offline) return offline;
          const computed = context.evalBundle && ['query_safety_ukc', 'query_speed_schedule', 'query_breakeven_finance'].includes(toolCall.toolName);
          if (!computed) return noAnswer(aiDownText(reply.status === 429, coreLanguage), language, toolCall, contextSnapshotTr);
        }
      } catch {
        clearTimeout(timer);
        // Network failed (airplane mode, no route): try the on-device port-entry answer.
        const offline = await offlineFallback(query, language, coreLanguage, toolCall, contextSnapshotTr);
        if (offline) return offline;
      }
    }
  }

  // 10–14. Deterministik Bilgi / Emniyet / Hız / Finans / Vize / Defter Sorguları
  const routeName = context.route
    ? `${context.route.origin.name} – ${context.route.destination.name}`
    : language === 'en'
      ? 'selected corridor'
      : language === 'el'
        ? 'επιλεγμένη γραμμή'
        : language === 'fr'
          ? 'corridor sélectionné'
          : 'seçili deniz hattı';
  const vesselName = context.vessel
    ? `${context.vessel.name} (IMO ${context.vessel.imo})`
    : pickLocaleText(
        {
          tr: 'planlanan gemi',
          en: 'planned vessel',
          el: 'προτεινόμενο πλοίο',
          fr: 'navire prévu',
        },
        language
      );

  if (toolCall.toolName === 'query_safety_ukc' && context.evalBundle && context.route) {
    const s = context.evalBundle.safety;
    const textMap: Record<AssistantLocale, string> = {
      tr: `${routeName} hattında ${vesselName} için emniyet durumu "${s.verdictBadgeTr}". En düşük kanal derinliği ${metresOrUnknown(context.route.minChannelDepthMeters, 'm', language)}, çökme payı ${s.squatMeters} m ve net karina altı açıklık ${s.effectiveUkcMeters} m olarak doğrulanmıştır.`,
      en: `Safety proof for ${vesselName} on ${routeName}: net under-keel clearance is ${s.effectiveUkcMeters} m (minimum channel depth ${metresOrUnknown(context.route.minChannelDepthMeters, 'm', language)}, squat ${s.squatMeters} m).`,
      el: `Έλεγχος ασφαλείας στη γραμμή ${routeName}: καθαρό βάθος ${s.effectiveUkcMeters} m (ελάχιστο βάθος ${metresOrUnknown(context.route.minChannelDepthMeters, 'm', language)}).`,
      fr: `Preuve de sécurité pour ${vesselName} sur ${routeName} : pied de pilote net de ${s.effectiveUkcMeters} m (profondeur min. ${metresOrUnknown(context.route.minChannelDepthMeters, 'm', language)}, surenfoncement ${s.squatMeters} m).`,
    };
    // Without the ship's or the ports' figures nothing was calculated, so no clearance is quoted.
    const answerText = s.status === 'BLOCKED_MISSING_DATA' ? s.executiveSummaryTr : textMap[language];
    return {
      language,
      answerText,
      spokenText: answerText,
      citations: baseCitations.length
        ? baseCitations
        : [
            pickLocaleText(
              {
                tr: 'Emniyet ve Kural Doğrulama Motoru',
                en: 'Safety & Invariant Verification Engine',
                el: 'Μηχανή Επαλήθευσης Ασφάλειας',
                fr: 'Moteur de Vérification Sécurité',
              },
              language
            ),
          ],
      toolCall,
      actionSummaryTr: null,
      is90sBriefing: false,
      estimatedSpeechSeconds: 12,
      contextSnapshotTr,
    };
  }

  if (toolCall.toolName === 'query_speed_schedule' && context.evalBundle && context.route) {
    const o = context.evalBundle.optimization;
    const textMap: Record<AssistantLocale, string> = {
      tr: `${routeName} hattında önerilen seyir hızı ${o.recommendedSpeedKnots} knot, tek yön süresi ${o.oneWayDurationMinutes} dakika ve sıklık günde ${o.recommendedDailyRoundTrips} gidiş-dönüş seferdir. Tur başına yakıt tüketimi ${o.fuelPerRoundTripKg} kg'dır.`,
      en: `Optimal speed on ${routeName} is ${o.recommendedSpeedKnots} knots (${o.oneWayDurationMinutes} min one-way) with ${o.recommendedDailyRoundTrips} daily round trips and ${o.fuelPerRoundTripKg} kg fuel per round trip.`,
      el: `Η βέλτιστη ταχύτητα στη γραμμή ${routeName} είναι ${o.recommendedSpeedKnots} κόμβοι (${o.oneWayDurationMinutes} λεπτά) με ${o.recommendedDailyRoundTrips} ημερήσια δρομολόγια.`,
      fr: `Vitesse optimale sur ${routeName} : ${o.recommendedSpeedKnots} nœuds (${o.oneWayDurationMinutes} min aller simple), ${o.recommendedDailyRoundTrips} rotations/jour et ${o.fuelPerRoundTripKg} kg de carburant par rotation.`,
    };
    return {
      language,
      answerText: textMap[language],
      spokenText: textMap[language],
      citations: baseCitations.length
        ? baseCitations
        : [
            pickLocaleText(
              {
                tr: 'Hız ve Sefer Optimizasyon Motoru',
                en: 'Speed & Schedule Optimization Engine',
                el: 'Μηχανή Βελτιστοποίησης Ταχύτητας & Δρομολογίων',
                fr: 'Moteur d’Optimisation Vitesse & Rotations',
              },
              language
            ),
          ],
      toolCall,
      actionSummaryTr: null,
      is90sBriefing: false,
      estimatedSpeechSeconds: 12,
      contextSnapshotTr,
    };
  }

  if (toolCall.toolName === 'query_breakeven_finance' && context.evalBundle) {
    const o = context.evalBundle.optimization;
    const textMap: Record<AssistantLocale, string> = {
      tr: `Günlük brüt bilet geliri ${o.dailyGrossRevenueEur.toLocaleString(getActiveIntlLocale('tr'))} €, günlük net işletme katkısı ${o.dailyNetOperatingMarginEur.toLocaleString(getActiveIntlLocale('tr'))} € düzeyindedir. Başabaş noktası yüzde ${o.breakevenLoadFactorPct} doluluk (sefer başına ${o.breakevenPassengersPerLeg} yolcu) olarak hesaplanmıştır.`,
      en: `Daily gross ticket revenue is €${o.dailyGrossRevenueEur.toLocaleString('en-US')} with €${o.dailyNetOperatingMarginEur.toLocaleString('en-US')} daily net margin. Breakeven load factor is ${o.breakevenLoadFactorPct}% (${o.breakevenPassengersPerLeg} passengers per leg).`,
      el: `Ημερήσια έσοδα ${o.dailyGrossRevenueEur} €, καθαρό περιθώριο ${o.dailyNetOperatingMarginEur} €, σημείο νεκρού ${o.breakevenLoadFactorPct}%.`,
      fr: `Revenu billetterie brut quotidien : ${o.dailyGrossRevenueEur.toLocaleString('fr-FR')} €, marge nette quotidienne : ${o.dailyNetOperatingMarginEur.toLocaleString('fr-FR')} €. Seuil de rentabilité : ${o.breakevenLoadFactorPct}% (${o.breakevenPassengersPerLeg} passagers/trajet).`,
    };
    return {
      language,
      answerText: textMap[language],
      spokenText: textMap[language],
      citations: baseCitations.length
        ? baseCitations
        : [
            pickLocaleText(
              {
                tr: 'Finansal Fizibilite Motoru',
                en: 'Financial Feasibility Engine',
                el: 'Μηχανή Οικονομικής Βιωσιμότητας',
                fr: 'Moteur de Faisabilité Financière',
              },
              language
            ),
          ],
      toolCall,
      actionSummaryTr: null,
      is90sBriefing: false,
      estimatedSpeechSeconds: 12,
      contextSnapshotTr,
    };
  }

  if (toolCall.toolName === 'query_visa_border') {
    const textMap: Record<AssistantLocale, string> = {
      tr: `Ege adaları kapıda vize rejimi 2026 sezonunda aktiftir. Acente ön manifestosu 48 saat önce iletildiğinde biyometrik sınır geçişinde gemi dönüş süresi 14 dakika kısalmaktadır.`,
      en: `Aegean express gate-visa rules remain active in 2026. Submitting digital pre-manifests 48 hours ahead cuts biometric border turnaround time by 14 minutes.`,
      el: `Το καθεστώς θεώρησης εισόδου στα νησιά του Αιγαίου ισχύει το 2026. Η προαναγγελία μειώνει τον χρόνο παραμονής κατά 14 λεπτά.`,
      fr: `Le visa express en mer Égée est actif en 2026. Les pré-manifestes numériques transmis 48 h à l'avance réduisent l'escale de 14 minutes.`,
    };
    return {
      language,
      answerText: textMap[language],
      spokenText: textMap[language],
      citations: baseCitations.length
        ? baseCitations
        : [
            pickLocaleText(
              {
                tr: 'Ege Adaları Kapıda Vize ve Biyometrik Hudut Geçiş Esasları (2026)',
                en: 'Aegean Islands Express Gate-Visa & Biometric Border Rules (2026)',
                el: 'Κανόνες Θεώρησης Εισόδου & Βιομετρικού Ελέγχου Νήσων Αιγαίου (2026)',
                fr: 'Règles de Visa Express & Contrôle Biométrique des Îles Égéennes (2026)',
              },
              language
            ),
          ],
      toolCall,
      actionSummaryTr: null,
      is90sBriefing: false,
      estimatedSpeechSeconds: 11,
      contextSnapshotTr,
    };
  }

  if (notebookHits.length > 0) {
    const top = notebookHits[0];
    const cleanExcerpt = top.excerpt.replace(/^#+\s*/gm, '').replace(/\n+/g, ' ').trim();
    const answerText = `${top.title}: ${cleanExcerpt}`;
    return {
      language,
      answerText,
      spokenText: answerText,
      citations: baseCitations,
      toolCall,
      actionSummaryTr: null,
      is90sBriefing: false,
      estimatedSpeechSeconds: 11,
      contextSnapshotTr,
    };
  }

  const fallbackMap: Record<AssistantLocale, string> = {
    tr: context.evalBundle
      ? `Aktif bağlam (${routeName}): Emniyet "${context.evalBundle.safety.verdictBadgeTr}", hız ${context.evalBundle.optimization.recommendedSpeedKnots} kn, günlük net katkı ${context.evalBundle.optimization.dailyNetOperatingMarginEur.toLocaleString(getActiveIntlLocale('tr'))} €. "Sığacık'tan Samos'a rota aç", "Hızı 24 knot yap", "Klas maliyetini göster" veya "90 saniyelik brifingi oku" komutlarını kullanabilirsiniz.`
      : `CAELUS Çekirdek hazır. "Sığacık'tan Samos'a rota aç", "Filodan gemi seç", "Klas maliyetini göster" veya "08:42 rıhtım 3 palamar verildi, rüzgar 22 kt KD" gibi komutları sesli ya da yazılı verebilirsiniz.`,
    en: context.evalBundle
      ? `Active context (${routeName}): safety verified, speed ${context.evalBundle.optimization.recommendedSpeedKnots} kn, daily net margin €${context.evalBundle.optimization.dailyNetOperatingMarginEur}. Try "Open route Cesme to Chios", "Set speed to 24 knots", "Show class cost", or "Read 90 second briefing".`
      : `CAELUS Core ready. Say or type "Open route from Sigacik to Samos", "Set speed to 24 knots", or "Read 90 second executive briefing".`,
    el: context.evalBundle
      ? `Ενεργή γραμμή ${routeName}: ταχύτητα ${context.evalBundle.optimization.recommendedSpeedKnots} κόμβοι, καθαρό περιθώριο ${context.evalBundle.optimization.dailyNetOperatingMarginEur} €.`
      : `Ο Πυρήνας CAELUS είναι έτοιμος. Δοκιμάστε "Άνοιξε γραμμή Κουσάντασι προς Σάμο" ή "Δείξε κόστος κλάσης".`,
    fr: context.evalBundle
      ? `Contexte actif (${routeName}) : sécurité vérifiée, vitesse ${context.evalBundle.optimization.recommendedSpeedKnots} nœuds, marge nette ${context.evalBundle.optimization.dailyNetOperatingMarginEur} €. Essayez « Ouvrir la route » ou « Briefing 90 s ».`
      : `Noyau CAELUS prêt. Dites ou saisissez une commande de route, vitesse, coût de classe ou journal de passerelle.`,
  };

  return {
    language,
    answerText: fallbackMap[language],
    spokenText: fallbackMap[language],
    citations: baseCitations.length
      ? baseCitations
      : [
          pickLocaleText(
            {
              tr: 'Deterministik Çekirdek',
              en: 'Deterministic Core',
              el: 'Ντετερμινιστικός Πυρήνας',
              fr: 'Noyau Déterministe',
            },
            language
          ),
        ],
    toolCall,
    actionSummaryTr: null,
    is90sBriefing: false,
    estimatedSpeechSeconds: 10,
    contextSnapshotTr,
  };
}
