/**
 * "Which documents does a ship need to enter this port?" is answered straight from the port-entry
 * rules, without a language model. The list is the answer: sent through the model it was cut to the
 * first items (the tool result is longer than the model's input limit), took 13-32 s, and often came
 * back empty, so the user read "no verified data" although the rules had answered.
 */
import type { Subject } from '../agents/_types';
import { detectRequestedPredicates, resolveQuerySubjects, type PlannerLocale } from './_planner';

/** A question about the documents, certificates or clearance a ship needs to enter a port. */
export const ENTRY_DOCS_QUESTION =
  /(giriş|girmek|girecek|giriyor|yanaş|enter|entry|arrival|είσοδ|entrée|entrer|escale|entrar|entrada|escala|einfahrt|einlaufen|anlauf|ingresso|entrare|wejści|wejść|zawinię|innseiling|anløp|innklarer|ulaz|uplov|заход|войти|прибыт|вхід|зайти|прибутт|进港|入港|进入|靠泊|دخول|وصول).*(belge|evrak|sertifika|doküman|izin|document|certificate|paper|clearance|έγγραφ|πιστοποιητ|certificat|documento|certificado|dokument|zeugnis|zertifikat|certificato|dokumenty|certyfikat|dokumenter|sertifikat|svjedodžb|документ|сертификат|свидетельств|свідоцтв|单证|文件|证书|مستند|وثائق|شهاد)|(belge|evrak|sertifika|document|certificate|έγγραφ|certificat|documento|certificado|dokument|zeugnis|zertifikat|certificato|dokumenty|certyfikat|dokumenter|sertifikat|svjedodžb|документ|сертификат|свидетельств|свідоцтв|单证|文件|证书|مستند|وثائق|شهاد).*(giriş|girmek|enter|entry|arrival|είσοδ|entrée|entrer|entrar|entrada|einfahrt|einlaufen|ingresso|entrare|wejści|wejść|innseiling|anløp|ulaz|uplov|заход|войти|вхід|зайти|进港|入港|进入|دخول|وصول)/i;
export const IMO_NUMBER = /\b\d{7}\b/;

/** Asks for the list itself, not whether one document is needed. */
const ASKS_FOR_LIST =
  /(?<!\p{L})(hangi|neler|nelerdir|ne gerek\p{L}*|liste\p{L}*|which|what|list|ποια|τι|quels?|quelles?|qué|cuáles|lista|welche\p{L}*|was|liste|quali|cosa|elenco|jakie|co|lista|hvilke|hva|liste|koji|koje|što|popis|какие|что|список|які|що|перелік|ما|أية|قائمة)(?!\p{L})|(?:哪些|什么|清单|列表)/iu;
/** Asks for something the list does not answer (permission to enter, dates, price, agents, reasons). */
const ASKS_FOR_MORE =
  /(?<!\p{L})(girebilir\p{L}*|m[ıiuü]|ne zaman|kaç|neden|niye|nasıl|acente\p{L}*|varır|biti\p{L}*|süre\p{L}*|allowed|can|may|when|why|how|expir\p{L}*|agents?|πότε|γιατί|quand|pourquoi|comment|cuándo|por qué|cómo|caduc\p{L}*|venc\p{L}*|agentes?|wann|warum|wie|ablauf\p{L}*|agenten?|quando|perché|come|scad\p{L}*|agenti|kiedy|dlaczego|jak|wygas\p{L}*|agenci|når|hvorfor|hvordan|utløp\p{L}*|agenter|kada|zašto|kako|istek\p{L}*|agenti|когда|почему|как|истек\p{L}*|агент\p{L}*|коли|чому|як|закінч\p{L}*|متى|لماذا|كيف|تنتهي|وكلاء)(?!\p{L})|(?:何时|为什么|怎么|过期|代理|允许进入)/iu;

export function isEntryDocsListQuestion(query: string): boolean {
  return ENTRY_DOCS_QUESTION.test(query) && ASKS_FOR_LIST.test(query) && !ASKS_FOR_MORE.test(query) && detectRequestedPredicates(query).length === 0;
}

export interface EntryDocsCall {
  name: 'port_entry_requirements' | 'country_maritime_rules';
  arguments: Record<string, string>;
}

/**
 * The one rules lookup that answers the question, or null when the language model has to work it out
 * (no single port, several ships, an IMO number that fails its check digit).
 */
export function planEntryDocsCall(query: string, history: Array<{ role: string; content: string }>): EntryDocsCall | null {
  if (!isEntryDocsListQuestion(query)) return null;
  const own = resolveQuerySubjects(query, []);
  const ports = own.filter((s) => s.kind === 'port');
  if (ports.length !== 1 || own.some((s) => s.kind === 'route' || s.kind === 'strait')) return null;

  const asked = [query, ...history.filter((t) => t.role === 'user').map((t) => t.content).reverse()].find((t) => IMO_NUMBER.test(t));
  if (!asked) return { name: 'country_maritime_rules', arguments: { unlocode: ports[0].id } };
  const ships: Subject[] = resolveQuerySubjects(asked, []).filter((s) => s.kind === 'vessel');
  if (ships.length !== 1 || (asked.match(/\b\d{7}\b/g) ?? []).length !== 1) return null;
  return { name: 'port_entry_requirements', arguments: { imo: ships[0].id, unlocode: ports[0].id } };
}

interface EntryItem {
  title?: unknown;
  title_tr?: unknown;
  status?: unknown;
  missing?: unknown;
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Names of the ship particulars that leave an item open. */
const MISSING_LABEL: Record<string, Record<PlannerLocale, string>> = {
  category: {
    tr: 'gemi tipi',
    en: 'ship type',
    el: 'τύπος πλοίου',
    fr: 'type de navire',
    es: 'tipo de buque',
    de: 'Schiffstyp',
    it: 'tipo di nave',
    pl: 'typ statku',
    nb: 'skipstype',
    hr: 'vrsta broda',
    ru: 'тип судна',
    uk: 'тип судна',
    zh: '船型',
    ar: 'نوع السفينة',
  },
  buildYear: {
    tr: 'yapım yılı',
    en: 'build year',
    el: 'έτος κατασκευής',
    fr: 'année de construction',
    es: 'año de construcción',
    de: 'Baujahr',
    it: 'anno di costruzione',
    pl: 'rok budowy',
    nb: 'byggeår',
    hr: 'godina gradnje',
    ru: 'год постройки',
    uk: 'рік побудови',
    zh: '建造年份',
    ar: 'سنة البناء',
  },
  grossTonnage: {
    tr: 'gros tonaj',
    en: 'gross tonnage',
    el: 'ολική χωρητικότητα',
    fr: 'jauge brute',
    es: 'arqueo bruto',
    de: 'Bruttoraumzahl',
    it: 'stazza lorda',
    pl: 'tonaż brutto',
    nb: 'bruttotonnasje',
    hr: 'bruto tonaža',
    ru: 'валовая вместимость',
    uk: 'валова місткість',
    zh: '总吨位',
    ar: 'الحمولة الإجمالية',
  },
  lengthMeters: {
    tr: 'boy',
    en: 'length',
    el: 'μήκος',
    fr: 'longueur',
    es: 'eslora',
    de: 'Länge',
    it: 'lunghezza',
    pl: 'długość',
    nb: 'lengde',
    hr: 'duljina',
    ru: 'длина',
    uk: 'довжина',
    zh: '船长',
    ar: 'الطول',
  },
  flagIso2: {
    tr: 'bayrak',
    en: 'flag',
    el: 'σημαία',
    fr: 'pavillon',
    es: 'bandera',
    de: 'Flagge',
    it: 'bandiera',
    pl: 'bandera',
    nb: 'flagg',
    hr: 'zastava',
    ru: 'флаг',
    uk: 'прапор',
    zh: '船旗',
    ar: 'العلم',
  },
};

const ENTRY_COPY: Record<PlannerLocale, { head: (ship: string, port: string, n: number) => string; conditional: string; upcoming: string; unknown: (n: number, missing: string) => string }> = {
  tr: {
    head: (ship, port, n) => `${ship} gemisinin ${port} limanına girişi için zorunlu ${n} belge ve bildirim:`,
    conditional: 'Duruma göre gerekenler:',
    upcoming: 'Yakında zorunlu olacaklar:',
    unknown: (n, missing) => `${n} belgenin gerekip gerekmediği bilinmiyor${missing ? `. Eksik bilgi: ${missing}` : ''}.`,
  },
  en: {
    head: (ship, port, n) => `${n} documents and notifications required for ${ship} to enter ${port}:`,
    conditional: 'Required depending on circumstances:',
    upcoming: 'Required soon:',
    unknown: (n, missing) => `For ${n} more it is not known whether they apply${missing ? `. Missing: ${missing}` : ''}.`,
  },
  el: {
    head: (ship, port, n) => `${n} υποχρεωτικά έγγραφα και γνωστοποιήσεις για την είσοδο του ${ship} στο ${port}:`,
    conditional: 'Απαιτούνται κατά περίπτωση:',
    upcoming: 'Θα απαιτούνται σύντομα:',
    unknown: (n, missing) => `Για ${n} ακόμη δεν είναι γνωστό αν ισχύουν${missing ? `. Λείπει: ${missing}` : ''}.`,
  },
  fr: {
    head: (ship, port, n) => `${n} documents et notifications requis pour l'entrée de ${ship} à ${port} :`,
    conditional: 'Requis selon le cas :',
    upcoming: 'Bientôt requis :',
    unknown: (n, missing) => `Pour ${n} autres, on ne sait pas s'ils s'appliquent${missing ? `. Information manquante : ${missing}` : ''}.`,
  },
  es: {
    head: (ship, port, n) => `${n} documentos y notificaciones obligatorios para la entrada de ${ship} en ${port}:`,
    conditional: 'Requeridos según las circunstancias:',
    upcoming: 'Obligatorios próximamente:',
    unknown: (n, missing) => `Para otros ${n} no se sabe si aplican${missing ? `. Falta: ${missing}` : ''}.`,
  },
  de: {
    head: (ship, port, n) => `${n} erforderliche Dokumente und Meldungen für das Einlaufen von ${ship} in ${port}:`,
    conditional: 'Je nach Umständen erforderlich:',
    upcoming: 'Demnächst erforderlich:',
    unknown: (n, missing) => `Für ${n} weitere ist unbekannt, ob sie gelten${missing ? `. Fehlend: ${missing}` : ''}.`,
  },
  it: {
    head: (ship, port, n) => `${n} documenti e notifiche obbligatori per l'ingresso di ${ship} a ${port}:`,
    conditional: 'Richiesti in base alle circostanze:',
    upcoming: 'Obbligatori a breve:',
    unknown: (n, missing) => `Per altri ${n} non è noto se si applichino${missing ? `. Dati mancanti: ${missing}` : ''}.`,
  },
  pl: {
    head: (ship, port, n) => `${n} wymaganych dokumentów i zgłoszeń przy wejściu ${ship} do portu ${port}:`,
    conditional: 'Wymagane zależnie od okoliczności:',
    upcoming: 'Wymagane wkrótce:',
    unknown: (n, missing) => `Dla kolejnych ${n} nie wiadomo, czy mają zastosowanie${missing ? `. Brakujące dane: ${missing}` : ''}.`,
  },
  nb: {
    head: (ship, port, n) => `${n} påkrevde dokumenter og meldinger for at ${ship} kan anløpe ${port}:`,
    conditional: 'Påkrevd avhengig av forholdene:',
    upcoming: 'Påkrevd snart:',
    unknown: (n, missing) => `For ${n} til er det ukjent om de gjelder${missing ? `. Mangler: ${missing}` : ''}.`,
  },
  hr: {
    head: (ship, port, n) => `${n} obveznih dokumenata i prijava za uplovljavanje broda ${ship} u ${port}:`,
    conditional: 'Potrebno ovisno o okolnostima:',
    upcoming: 'Uskoro obvezno:',
    unknown: (n, missing) => `Za još ${n} nije poznato primjenjuju li se${missing ? `. Nedostaje: ${missing}` : ''}.`,
  },
  ru: {
    head: (ship, port, n) => `${n} обязательных документов и уведомлений для захода ${ship} в порт ${port}:`,
    conditional: 'Требуются в зависимости от обстоятельств:',
    upcoming: 'Станут обязательными вскоре:',
    unknown: (n, missing) => `Для ещё ${n} неизвестно, применяются ли они${missing ? `. Не хватает данных: ${missing}` : ''}.`,
  },
  uk: {
    head: (ship, port, n) => `${n} обов'язкових документів та повідомлень для заходу ${ship} у порт ${port}:`,
    conditional: 'Потрібні залежно від обставин:',
    upcoming: 'Невдовзі стануть обов\'язковими:',
    unknown: (n, missing) => `Для ще ${n} невідомо, чи вони застосовуються${missing ? `. Бракує даних: ${missing}` : ''}.`,
  },
  zh: {
    head: (ship, port, n) => `${ship} 进入 ${port} 港所需的 ${n} 项强制单证和申报：`,
    conditional: '视情况需要：',
    upcoming: '即将强制要求：',
    unknown: (n, missing) => `另有 ${n} 项尚不确定是否适用${missing ? `。缺少信息：${missing}` : ''}。`,
  },
  ar: {
    head: (ship, port, n) => `${n} من المستندات والإخطارات الإلزامية لدخول ${ship} إلى ميناء ${port}:`,
    conditional: 'مطلوبة حسب الظروف:',
    upcoming: 'ستصبح إلزامية قريباً:',
    unknown: (n, missing) => `بالنسبة لـ ${n} أخرى غير معروف ما إذا كانت تنطبق${missing ? `. بيانات ناقصة: ${missing}` : ''}.`,
  },
};

/** The list from a `port_entry_requirements` result; null when it carries no required item. */
export function formatEntryDocsAnswer(data: Record<string, unknown>, imo: string, language: PlannerLocale): string | null {
  const items = Array.isArray(data.requirements) ? (data.requirements as EntryItem[]) : [];
  const title = (it: EntryItem) => (language === 'tr' ? text(it.title_tr) || text(it.title) : text(it.title));
  const withStatus = (status: string) => items.filter((it) => it.status === status && title(it));
  const required = withStatus('required');
  if (required.length === 0) return null;

  const copy = ENTRY_COPY[language];
  const vessel = (data.vessel ?? {}) as Record<string, unknown>;
  const port = (data.port ?? {}) as Record<string, unknown>;
  const ship = text(vessel.name) ? `${text(vessel.name)} (IMO ${imo})` : `IMO ${imo}`;
  const place = text(port.name) ? `${text(port.name)} (${text(port.unlocode)})` : text(port.unlocode);

  const lines = [copy.head(ship, place, required.length), ...required.map((it) => `- ${title(it)}`)];
  for (const [status, heading] of [['conditional', copy.conditional], ['upcoming', copy.upcoming]] as const) {
    const rows = withStatus(status);
    if (rows.length > 0) lines.push('', heading, ...rows.map((it) => `- ${title(it)}`));
  }
  const open = items.filter((it) => it.status === 'unknown');
  if (open.length > 0) {
    const missing = [...new Set(open.flatMap((it) => (Array.isArray(it.missing) ? it.missing.map(String) : [])))].map((m) => MISSING_LABEL[m]?.[language] ?? m);
    lines.push('', copy.unknown(open.length, missing.join(', ')));
  }
  return lines.join('\n');
}

const COUNTRY_COPY: Record<PlannerLocale, { head: (port: string, country: string) => string; authority: string }> = {
  tr: {
    head: (port, country) => `${port} limanına girişte geçerli kurallar ve istedikleri belgeler (${country}):`,
    authority: 'Yetkili kurum',
  },
  en: {
    head: (port, country) => `Rules that apply on entry to ${port} and the documents they ask for (${country}):`,
    authority: 'Authority',
  },
  el: {
    head: (port, country) => `Κανόνες για την είσοδο στο ${port} και τα έγγραφα που ζητούν (${country}):`,
    authority: 'Αρμόδια αρχή',
  },
  fr: {
    head: (port, country) => `Règles applicables à l'entrée à ${port} et documents demandés (${country}) :`,
    authority: 'Autorité',
  },
  es: {
    head: (port, country) => `Normas aplicables al entrar en ${port} y documentos requeridos (${country}):`,
    authority: 'Autoridad competente',
  },
  de: {
    head: (port, country) => `Geltende Vorschriften beim Einlaufen in ${port} und verlangte Dokumente (${country}):`,
    authority: 'Zuständige Behörde',
  },
  it: {
    head: (port, country) => `Norme applicabili all'ingresso a ${port} e documenti richiesti (${country}):`,
    authority: 'Autorità competente',
  },
  pl: {
    head: (port, country) => `Przepisy obowiązujące przy wejściu do ${port} oraz wymagane dokumenty (${country}):`,
    authority: 'Właściwy organ',
  },
  nb: {
    head: (port, country) => `Regler som gjelder ved anløp til ${port} og dokumentene som kreves (${country}):`,
    authority: 'Myndighet',
  },
  hr: {
    head: (port, country) => `Pravila koja vrijede pri uplovljavanju u ${port} i traženi dokumenti (${country}):`,
    authority: 'Nadležno tijelo',
  },
  ru: {
    head: (port, country) => `Правила захода в ${port} и требуемые документы (${country}):`,
    authority: 'Компетентный орган',
  },
  uk: {
    head: (port, country) => `Правила заходу в ${port} та необхідні документи (${country}):`,
    authority: 'Компетентний орган',
  },
  zh: {
    head: (port, country) => `进入 ${port} 港适用的规则及所需单证（${country}）：`,
    authority: '主管机关',
  },
  ar: {
    head: (port, country) => `القواعد المطبقة عند دخول ${port} والمستندات المطلوبة (${country}):`,
    authority: 'الجهة المختصة',
  },
};

/** The list from a `country_maritime_rules` result, used while the ship is not known. */
export function formatCountryEntryDocsAnswer(data: Record<string, unknown>, unlocode: string, language: PlannerLocale): string | null {
  const rules = (Array.isArray(data.regulations) ? (data.regulations as Array<Record<string, unknown>>) : []).filter((r) => text(r.title));
  if (rules.length === 0) return null;
  const copy = COUNTRY_COPY[language];
  const port = resolveQuerySubjects(unlocode, []).find((s) => s.kind === 'port')?.label;
  const lines = [copy.head(port ? `${port} (${unlocode})` : unlocode, text(data.country) || unlocode.slice(0, 2))];
  for (const r of rules) {
    const filings = Array.isArray(r.filings) ? r.filings.map(text).filter(Boolean) : [];
    lines.push(`- ${text(r.title)}${filings.length > 0 ? `: ${filings.join('; ')}` : ''}`);
  }
  if (text(data.authority)) lines.push('', `${copy.authority}: ${text(data.authority)}`);
  return lines.join('\n');
}
