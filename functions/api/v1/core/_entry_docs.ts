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
  /(giriş|girmek|girecek|giriyor|yanaş|enter|entry|arrival|είσοδ|entrée|entrer|escale).*(belge|evrak|sertifika|doküman|izin|document|certificate|paper|clearance|έγγραφ|πιστοποιητ|document|certificat)|(belge|evrak|sertifika|document|certificate|έγγραφ|certificat).*(giriş|girmek|enter|entry|arrival|είσοδ|entrée|entrer)/i;
export const IMO_NUMBER = /\b\d{7}\b/;

/** Asks for the list itself, not whether one document is needed. */
const ASKS_FOR_LIST = /(?<!\p{L})(hangi|neler|nelerdir|ne gerek\p{L}*|liste\p{L}*|which|what|list|ποια|τι|quels?|quelles?)(?!\p{L})/iu;
/** Asks for something the list does not answer (permission to enter, dates, price, agents, reasons). */
const ASKS_FOR_MORE =
  /(?<!\p{L})(girebilir\p{L}*|m[ıiuü]|ne zaman|kaç|neden|niye|nasıl|acente\p{L}*|varır|biti\p{L}*|süre\p{L}*|allowed|can|may|when|why|how|expir\p{L}*|agents?|πότε|γιατί|quand|pourquoi|comment|expir\p{L}*)(?!\p{L})/iu;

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
  category: { tr: 'gemi tipi', en: 'ship type', el: 'τύπος πλοίου', fr: 'type de navire' },
  buildYear: { tr: 'yapım yılı', en: 'build year', el: 'έτος κατασκευής', fr: 'année de construction' },
  grossTonnage: { tr: 'gros tonaj', en: 'gross tonnage', el: 'ολική χωρητικότητα', fr: 'jauge brute' },
  lengthMeters: { tr: 'boy', en: 'length', el: 'μήκος', fr: 'longueur' },
  flagIso2: { tr: 'bayrak', en: 'flag', el: 'σημαία', fr: 'pavillon' },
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
