/**
 * Çevrimdışı Çekirdek: ağ yokken (ya da günlük soru hakkı dolduğunda) liman girişi sorularını
 * cihazdaki son veriyle ve cihazdaki Z3 ile yanıtlar.
 *
 * Çevrimiçi her liman girişi denetiminde Worker'ın derlediği durum (`solver_request`: gemi, liman,
 * varış tarihi, varıştaki hava) burada saklanır. Ağ yokken aynı gemi ve liman sorulursa:
 *  - sertifikalar her zaman cihazdaki güncel kayıttan okunur (`browserCertificateStore`);
 *  - gemi, liman ve hava bilgisi son çevrimiçi denetimden gelir ve yaşıyla birlikte söylenir;
 *  - karar `solvePortEntryWithZ3` ile cihazda verilir (yerel daemon ya da Z3 WebAssembly).
 * Eksik bilgi uydurulmaz: eksikse hangisinin eksik olduğu söylenir.
 *
 * Bu modül dil modeli çalıştırmaz; yanıt kipi her zaman "yalnız kurallar"dır.
 */
import type { EnteredCertificateFact, PortEntrySituationInput } from '../domain/portEntry/portEntryPrecheck';
import {
  resolveCoreReplyLocale,
  type ActiveLocaleCode,
  type ActiveUiLocaleCode,
} from '../i18n/activeLocale';
import { isExtraLocale } from '../i18n/extraLocales';

export type AnswerMode = 'çevrimiçi' | 'cihazda' | 'yalnız kurallar';
export type OfflineLocale = ActiveUiLocaleCode;

function resolveOfflineLocale(locale: OfflineLocale): ActiveUiLocaleCode {
  return isExtraLocale(locale) ? locale : resolveCoreReplyLocale(locale as ActiveLocaleCode);
}

export const OFFLINE_CORE_STORAGE_KEY = 'caelus.offline-core.v1';
const MAX_SITUATIONS = 200;

export interface StoredSituation {
  imo: string | null;
  vesselName: string | null;
  unlocode: string | null;
  portName: string | null;
  input: PortEntrySituationInput;
  savedAtIso: string;
}

export interface OfflineCoreSnapshot {
  version: 1;
  situations: StoredSituation[];
}

export interface SnapshotStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): SnapshotStorage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadOfflineSnapshot(storage: SnapshotStorage | null = defaultStorage()): OfflineCoreSnapshot {
  const empty: OfflineCoreSnapshot = { version: 1, situations: [] };
  if (!storage) return empty;
  try {
    const raw = storage.getItem(OFFLINE_CORE_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<OfflineCoreSnapshot>;
    if (parsed?.version !== 1 || !Array.isArray(parsed.situations)) return empty;
    return { version: 1, situations: parsed.situations.filter((s) => s && typeof s === 'object' && s.input) };
  } catch {
    return empty;
  }
}

function cleanImo(v: unknown): string | null {
  const d = typeof v === 'string' ? v.replace(/\D/g, '') : '';
  return d.length === 7 ? d : null;
}

function cleanUnlocode(v: unknown): string | null {
  const c = typeof v === 'string' ? v.trim().toUpperCase() : '';
  return /^[A-Z]{2}[A-Z0-9]{3}$/.test(c) ? c : null;
}

/** Çevrimiçi bir liman girişi denetiminin girdisini saklar (aynı gemi ve liman için en yenisi kalır). */
export function rememberPortEntrySituation(
  input: PortEntrySituationInput,
  nowIso: string = new Date().toISOString(),
  storage: SnapshotStorage | null = defaultStorage()
): void {
  if (!storage || !input || typeof input !== 'object' || !input.vessel || !input.port) return;
  const imo = cleanImo(input.vessel.imo);
  const unlocode = cleanUnlocode(input.port.unlocode);
  if (!imo && !unlocode) return;
  const snap = loadOfflineSnapshot(storage);
  const entry: StoredSituation = {
    imo,
    vesselName: typeof input.vessel.name === 'string' ? input.vessel.name : null,
    unlocode,
    portName: typeof input.port.name === 'string' ? input.port.name : null,
    // Sertifikalar saklanmaz: çevrimdışı yanıtta her zaman cihazdaki güncel kayıttan okunur.
    input: { ...input, vessel: { ...input.vessel, certificates: null } },
    savedAtIso: nowIso,
  };
  const rest = snap.situations.filter((s) => !(s.imo === imo && s.unlocode === unlocode));
  const situations = [entry, ...rest].slice(0, MAX_SITUATIONS);
  try {
    storage.setItem(OFFLINE_CORE_STORAGE_KEY, JSON.stringify({ version: 1, situations }));
  } catch {
    // Depolama dolu ya da kapalı: çevrimdışı yanıt bu durum için olmaz, başka bir şey bozulmaz.
  }
}

function fold(s: string): string {
  return s
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i');
}

function mentions(foldedQuery: string, name: string | null): boolean {
  if (!name) return false;
  const n = fold(name).replace(/^(mv|m\/v|mt|m\/t)\s+/, '').trim();
  return n.length >= 3 && foldedQuery.includes(n);
}

const PORT_ENTRY_RE =
  /(gir(ebilir|er|iş|is)|liman(a|ına|ina)\s+gir|kabul|allowed|enter|entry|permit|μπει|είσοδο|entrer|entrée|autoris|entrar|entrada|einlaufen|einfahrt|entrare|ingresso|wejść|wejści|anløp|innseiling|uplov|ulaz|войти|заход|зайти|вхід|进港|入港|دخول)/i;

/** Soru bir liman girişi sorusu mu? (gemi ve liman ayrıca çözülür) */
export function looksLikePortEntryQuestion(query: string): boolean {
  return PORT_ENTRY_RE.test(fold(query)) || PORT_ENTRY_RE.test(query);
}

export interface ResolvedOfflineSituation {
  situation: StoredSituation;
  /** Gemi ve liman aynı denetimden mi, yoksa iki ayrı denetimden mi geldi. */
  composed: boolean;
}

/**
 * Sorudaki gemiyi (IMO ya da ad) ve limanı (UN/LOCODE, ad ya da `knownPortCodes` ile verilen,
 * uygulamanın liman adları sözlüğünden çözülmüş kodlar) cihazdaki son veriden bulur.
 */
export function resolveOfflineSituation(
  query: string,
  snap: OfflineCoreSnapshot,
  knownPortCodes: readonly string[] = []
): ResolvedOfflineSituation | null {
  const q = fold(query);
  const imoInQuery = new Set<string>(query.match(/\b\d{7}\b/g) ?? []);
  const codesInQuery = new Set<string>([
    ...(query.toUpperCase().match(/\b[A-Z]{2}[A-Z0-9]{3}\b/g) ?? []),
    ...knownPortCodes.map((c) => c.toUpperCase()),
  ]);

  const shipMatch = (s: StoredSituation) =>
    (s.imo !== null && imoInQuery.has(s.imo)) || mentions(q, s.vesselName);
  const portMatch = (s: StoredSituation) =>
    (s.unlocode !== null && codesInQuery.has(s.unlocode)) || mentions(q, s.portName);

  const both = snap.situations.find((s) => shipMatch(s) && portMatch(s));
  if (both) return { situation: both, composed: false };

  const ship = snap.situations.find(shipMatch);
  const port = snap.situations.find(portMatch);
  if (!ship || !port) return null;
  // Gemi bir denetimden, liman ve varıştaki hava başka bir denetimden: ikisinin eskisi esas alınır.
  const older = ship.savedAtIso < port.savedAtIso ? ship.savedAtIso : port.savedAtIso;
  return {
    composed: true,
    situation: {
      imo: ship.imo,
      vesselName: ship.vesselName,
      unlocode: port.unlocode,
      portName: port.portName,
      savedAtIso: older,
      input: {
        vessel: ship.input.vessel,
        port: port.input.port,
        eta_date: port.input.eta_date ?? null,
        eta_epoch_ms: port.input.eta_epoch_ms ?? null,
        days_in_port: port.input.days_in_port ?? ship.input.days_in_port ?? null,
        forecast_at_eta: port.input.forecast_at_eta,
      },
    },
  };
}

/** Sorudaki YYYY-AA-GG tarihini (varsa) varış tarihi olarak alır. */
export function etaFromQuery(query: string): string | null {
  const m = query.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

export interface OfflineAnswer {
  answerText: string;
  citations: string[];
  answerMode: AnswerMode;
  lastDataIso: string;
  verdict: string;
}

export interface OfflineDeps {
  certificatesFor: (imo: string) => EnteredCertificateFact[];
  solve: (input: PortEntrySituationInput) => Promise<{
    verdict: string;
    summary_tr: string;
    summary_en: string;
    solver_version: string;
    missing_facts: string[];
    reasons: Array<{ legal_source?: string | null }>;
  }>;
  snapshot?: OfflineCoreSnapshot;
  /** Port codes the app resolved from port names in the question (e.g. "Pire" → GRPIR). */
  portCodesInQuery?: readonly string[];
}

const LAST_DATA_PREFIX: Record<ActiveUiLocaleCode, string> = {
  tr: 'son veri',
  en: 'last data',
  el: 'τελευταία δεδομένα',
  fr: 'dernières données',
  es: 'últimos datos',
  de: 'letzte Daten',
  it: 'ultimi dati',
  pl: 'ostatnie dane',
  nb: 'siste data',
  hr: 'zadnji podaci',
  ru: 'последние данные',
  uk: 'останні дані',
  zh: '最新数据',
  ar: 'آخر بيانات',
};

const OFFLINE_Z3_NOTE: Record<ActiveUiLocaleCode, (lastData: string) => string> = {
  tr: (d) => `Ağ yok; karar cihazda Z3 ile verildi. Gemi, liman ve hava bilgisi ${d} tarihli, sertifikalar cihazdaki güncel kayıttan.`,
  en: (d) => `No network; decided on this device with Z3. Ship, port and weather facts are from ${d}; certificates are from this device's current records.`,
  el: (d) => `Χωρίς δίκτυο· η απόφαση πάρθηκε στη συσκευή με Z3. Στοιχεία πλοίου, λιμένα και καιρού: ${d}· πιστοποιητικά από τις τρέχουσες εγγραφές της συσκευής.`,
  fr: (d) => `Pas de réseau ; décision prise sur l'appareil avec Z3. Navire, port et météo : ${d} ; certificats issus des données actuelles de l'appareil.`,
  es: (d) => `Sin red; decidido en este dispositivo con Z3. Datos de buque, puerto y tiempo: ${d}; certificados de los registros actuales del dispositivo.`,
  de: (d) => `Kein Netz; Entscheidung auf diesem Gerät mit Z3. Schiffs-, Hafen- und Wetterdaten: ${d}; Zertifikate aus den aktuellen Gerätedaten.`,
  it: (d) => `Nessuna rete; decisione su questo dispositivo con Z3. Dati nave, porto e meteo: ${d}; certificati dai registri attuali del dispositivo.`,
  pl: (d) => `Brak sieci; decyzja na tym urządzeniu z Z3. Dane statku, portu i pogody: ${d}; certyfikaty z bieżących zapisów urządzenia.`,
  nb: (d) => `Intet nettverk; avgjort på denne enheten med Z3. Skip, havn og vær: ${d}; sertifikater fra enhetens gjeldende poster.`,
  hr: (d) => `Nema mreže; odluka na ovom uređaju pomoću Z3. Podaci o brodu, luci i vremenu: ${d}; svjedodžbe iz trenutnih zapisa uređaja.`,
  ru: (d) => `Нет сети; решение принято на устройстве с Z3. Данные о судне, порте и погоде: ${d}; сертификаты из текущих записей устройства.`,
  uk: (d) => `Немає мережі; рішення ухвалено на пристрої з Z3. Дані про судно, порт і погоду: ${d}; сертифікати з поточних записів пристрою.`,
  zh: (d) => `无网络；已在本机由 Z3 判定。船舶、港口与气象信息来自 ${d}；证书来自本机当前记录。`,
  ar: (d) => `لا يوجد اتصال؛ تم البتّ على هذا الجهاز عبر Z3. بيانات السفينة والميناء والطقس من ${d}، والشهادات من سجلات الجهاز الحالية.`,
};

export function formatLastData(iso: string, locale: OfflineLocale): string {
  const d = new Date(iso);
  const stamp = Number.isNaN(d.getTime()) ? iso : d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  const loc = resolveOfflineLocale(locale);
  return `${LAST_DATA_PREFIX[loc] ?? LAST_DATA_PREFIX.en} ${stamp}`;
}

/**
 * Liman girişi sorusunu cihazda yanıtlar. Gemi ya da liman cihazda yoksa `null` döner (çağıran
 * başka bir yola geçer). Eksik bilgi varsa karar verilmez, eksikler sayılır.
 */
export async function answerPortEntryOffline(
  query: string,
  locale: OfflineLocale,
  deps: OfflineDeps
): Promise<OfflineAnswer | null> {
  if (!looksLikePortEntryQuestion(query)) return null;
  const resolved = resolveOfflineSituation(query, deps.snapshot ?? loadOfflineSnapshot(), deps.portCodesInQuery);
  if (!resolved) return null;
  const { situation } = resolved;
  const certs = situation.imo ? deps.certificatesFor(situation.imo) : [];
  const eta = etaFromQuery(query);
  const input: PortEntrySituationInput = {
    ...situation.input,
    ...(eta ? { eta_date: eta, eta_epoch_ms: null } : {}),
    vessel: { ...situation.input.vessel, certificates: certs.length > 0 ? certs : null },
  };
  const decision = await deps.solve(input);
  const loc = resolveOfflineLocale(locale);
  const lastData = formatLastData(situation.savedAtIso, loc);
  const summary = loc === 'tr' ? decision.summary_tr : decision.summary_en;
  const note = (OFFLINE_Z3_NOTE[loc] ?? OFFLINE_Z3_NOTE.en)(lastData);
  const sources = decision.reasons.map((r) => r.legal_source).filter((s): s is string => typeof s === 'string' && s !== '');
  return {
    answerText: `${summary}\n\n${note}`,
    citations: [
      decision.verdict === 'UNKNOWN_INPUT' ? 'CAELUS port-entry precheck' : `Z3 ${decision.solver_version}`,
      ...sources,
    ],
    answerMode: 'yalnız kurallar',
    lastDataIso: situation.savedAtIso,
    verdict: decision.verdict,
  };
}

/** Arayüzde yanıtın hangi kipte verildiğini gösteren kısa etiket. */
export function answerModeLabel(mode: AnswerMode, locale: OfflineLocale): string {
  const loc = resolveOfflineLocale(locale);
  const labels: Record<AnswerMode, Record<ActiveUiLocaleCode, string>> = {
    çevrimiçi: {
      tr: 'Yanıt: çevrimiçi',
      en: 'Answered: online',
      el: 'Απάντηση: online',
      fr: 'Réponse : en ligne',
      es: 'Respuesta: en línea',
      de: 'Antwort: online',
      it: 'Risposta: online',
      pl: 'Odpowiedź: online',
      nb: 'Svar: på nett',
      hr: 'Odgovor: na mreži',
      ru: 'Ответ: онлайн',
      uk: 'Відповідь: онлайн',
      zh: '回答：在线',
      ar: 'الإجابة: متصل',
    },
    cihazda: {
      tr: 'Yanıt: cihazda',
      en: 'Answered: on this device',
      el: 'Απάντηση: στη συσκευή',
      fr: "Réponse : sur l'appareil",
      es: 'Respuesta: en el dispositivo',
      de: 'Antwort: auf diesem Gerät',
      it: 'Risposta: sul dispositivo',
      pl: 'Odpowiedź: na urządzeniu',
      nb: 'Svar: på enheten',
      hr: 'Odgovor: na uređaju',
      ru: 'Ответ: на устройстве',
      uk: 'Відповідь: на пристрої',
      zh: '回答：本机',
      ar: 'الإجابة: على الجهاز',
    },
    'yalnız kurallar': {
      tr: 'Yanıt: yalnız kurallar',
      en: 'Answered: rules only',
      el: 'Απάντηση: μόνο κανόνες',
      fr: 'Réponse : règles seules',
      es: 'Respuesta: solo reglas',
      de: 'Antwort: nur Regeln',
      it: 'Risposta: solo regole',
      pl: 'Odpowiedź: tylko reguły',
      nb: 'Svar: kun regler',
      hr: 'Odgovor: samo pravila',
      ru: 'Ответ: только правила',
      uk: 'Відповідь: лише правила',
      zh: '回答：仅规则',
      ar: 'الإجابة: القواعد فقط',
    },
  };
  return labels[mode][loc] ?? labels[mode].tr;
}
