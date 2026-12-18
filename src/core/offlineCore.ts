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
import { pickLocaleText } from '../i18n/activeLocale';

export type AnswerMode = 'çevrimiçi' | 'cihazda' | 'yalnız kurallar';
export type OfflineLocale = 'tr' | 'en' | 'el' | 'fr';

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
  /(gir(ebilir|er|iş|is)|liman(a|ına|ina)\s+gir|kabul|allowed|enter|entry|permit|μπει|είσοδο|entrer|entrée|autoris)/i;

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

export function formatLastData(iso: string, locale: OfflineLocale): string {
  const d = new Date(iso);
  const stamp = Number.isNaN(d.getTime()) ? iso : d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  return pickLocaleText(
    {
      tr: `son veri ${stamp}`,
      en: `last data ${stamp}`,
      el: `τελευταία δεδομένα ${stamp}`,
      fr: `dernières données ${stamp}`,
    },
    locale
  );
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
  const lastData = formatLastData(situation.savedAtIso, locale);
  const summary = locale === 'tr' ? decision.summary_tr : decision.summary_en;
  const note = pickLocaleText(
    {
      tr: `Ağ yok; karar cihazda Z3 ile verildi. Gemi, liman ve hava bilgisi ${lastData} tarihli, sertifikalar cihazdaki güncel kayıttan.`,
      en: `No network; decided on this device with Z3. Ship, port and weather facts are from ${lastData}; certificates are from this device's current records.`,
      el: `Χωρίς δίκτυο· η απόφαση πάρθηκε στη συσκευή με Z3. Στοιχεία πλοίου, λιμένα και καιρού: ${lastData}· πιστοποιητικά από τις τρέχουσες εγγραφές της συσκευής.`,
      fr: `Pas de réseau ; décision prise sur l'appareil avec Z3. Navire, port et météo : ${lastData} ; certificats issus des données actuelles de l'appareil.`,
    },
    locale
  );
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
  const labels: Record<AnswerMode, Record<OfflineLocale, string>> = {
    çevrimiçi: { tr: 'Yanıt: çevrimiçi', en: 'Answered: online', el: 'Απάντηση: online', fr: 'Réponse : en ligne' },
    cihazda: {
      tr: 'Yanıt: cihazda',
      en: 'Answered: on this device',
      el: 'Απάντηση: στη συσκευή',
      fr: "Réponse : sur l'appareil",
    },
    'yalnız kurallar': {
      tr: 'Yanıt: yalnız kurallar',
      en: 'Answered: rules only',
      el: 'Απάντηση: μόνο κανόνες',
      fr: 'Réponse : règles seules',
    },
  };
  return labels[mode][locale] ?? labels[mode].tr;
}
