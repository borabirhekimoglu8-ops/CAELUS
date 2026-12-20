/**
 * Prompt 23.5: reads a dropped SOF, ship certificate or charter party and pulls out the dates and
 * terms it states, each with the line it came from, so the user can check and confirm them before
 * anything is saved. Nothing is filled in that the document does not say; a field it does not
 * state stays empty. Deterministic rules only; no model is called here.
 */
import { CERTIFICATE_KINDS } from '../portEntry/certificateTracker';
import { extractMaritimeOperationsFromEmail, type ParsedMimeEmail } from '../inbox/maritimeEmailExtractor';
import type { SofEventCode } from '../../types/agencySof';

export type DroppedDocumentKind = 'sof' | 'certificate' | 'charter_party';

/** A value read from the document, with the line it was read from. */
export interface Found<T> {
  value: T;
  line: string;
}

export interface SofExtraction {
  kind: 'sof';
  imo: Found<string> | null;
  vesselName: Found<string> | null;
  unlocode: Found<string> | null;
  portName: string | null;
  events: Array<{ code: SofEventCode; utc: string; line: string; localTime: boolean }>;
}

export interface CertificateExtraction {
  kind: 'certificate';
  imo: Found<string> | null;
  vesselName: Found<string> | null;
  /** Matching entry of CERTIFICATE_KINDS, or null when the title matches none of them. */
  certificateKind: Found<string> | null;
  title: Found<string> | null;
  number: Found<string> | null;
  issuedBy: Found<string> | null;
  issuedOn: Found<string> | null;
  expiresOn: Found<string> | null;
}

export interface CharterPartyExtraction {
  kind: 'charter_party';
  imo: Found<string> | null;
  vesselName: Found<string> | null;
  form: Found<string> | null;
  cpDate: Found<string> | null;
  laycanFrom: Found<string> | null;
  laycanTo: Found<string> | null;
  demurrage: Found<{ amount: number; currency: string; per: 'day' | 'hour' }> | null;
  despatch: Found<{ amount: number; currency: string; per: 'day' | 'hour' }> | null;
  laytime: Found<string> | null;
  owners: Found<string> | null;
  charterers: Found<string> | null;
  clauses: Array<{ number: string; title: string }>;
}

export type DroppedDocumentExtraction = SofExtraction | CertificateExtraction | CharterPartyExtraction;

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, ocak: 1, feb: 2, february: 2, şubat: 2, subat: 2, mar: 3, march: 3, mart: 3,
  apr: 4, april: 4, nisan: 4, may: 5, mayıs: 5, mayis: 5, jun: 6, june: 6, haziran: 6,
  jul: 7, july: 7, temmuz: 7, aug: 8, august: 8, ağustos: 8, agustos: 8, sep: 9, sept: 9, september: 9, eylül: 9, eylul: 9,
  oct: 10, october: 10, ekim: 10, nov: 11, november: 11, kasım: 11, kasim: 11, dec: 12, december: 12, aralık: 12, aralik: 12,
};

function ymd(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2200) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Finds the first calendar date in a piece of text, as YYYY-MM-DD. Day-first for numeric dates. */
export function findDate(text: string): string | null {
  const iso = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(text);
  if (iso) return ymd(+iso[1], +iso[2], +iso[3]);
  const num = /\b(\d{1,2})[./](\d{1,2})[./](\d{4})\b/.exec(text);
  if (num) return ymd(+num[3], +num[2], +num[1]);
  const dmy = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([A-Za-zÇĞİÖŞÜçğıöşü]{3,9})\.?,?\s+(\d{4})\b/.exec(text);
  if (dmy) {
    const m = MONTHS[dmy[2].toLocaleLowerCase('tr')] ?? MONTHS[dmy[2].toLowerCase()];
    if (m) return ymd(+dmy[3], m, +dmy[1]);
  }
  const mdy = /\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/.exec(text);
  if (mdy) {
    const m = MONTHS[mdy[1].toLowerCase()];
    if (m) return ymd(+mdy[3], m, +mdy[2]);
  }
  return null;
}

function lines(text: string): string[] {
  return text.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

function clip(line: string): string {
  return line.length > 200 ? `${line.slice(0, 197)}...` : line;
}

function imoValid(imo: string): boolean {
  if (!/^\d{7}$/.test(imo)) return false;
  let sum = 0;
  for (let i = 0; i < 6; i += 1) sum += Number(imo[i]) * (7 - i);
  return sum % 10 === Number(imo[6]);
}

function findImo(ls: string[]): Found<string> | null {
  for (const line of ls) {
    for (const m of line.matchAll(/\bIMO\s*(?:No\.?|Number|#|numarası)?\s*[:.-]?\s*(\d{7})\b/gi)) {
      if (imoValid(m[1])) return { value: m[1], line: clip(line) };
    }
  }
  return null;
}

/** Value after a label on the same line ("Label: value") or, when the line is only the label, the next line. */
function labelled(ls: string[], label: RegExp, read: (rest: string) => string | null): Found<string> | null {
  for (let i = 0; i < ls.length; i += 1) {
    const m = label.exec(ls[i]);
    if (!m) continue;
    const rest = ls[i].slice(m.index + m[0].length).replace(/^\s*[:.\-–]\s*/, '').trim();
    const v = rest ? read(rest) : null;
    if (v) return { value: v, line: clip(ls[i]) };
    if (!rest && i + 1 < ls.length) {
      const next = read(ls[i + 1]);
      if (next) return { value: next, line: clip(`${ls[i]} ${ls[i + 1]}`) };
    }
  }
  return null;
}

const textValue = (rest: string): string | null => {
  const v = rest.replace(/\s{2,}.*$/, '').trim();
  return v && v.length <= 120 ? v : null;
};

function findVesselName(ls: string[]): Found<string> | null {
  return labelled(ls, /\b(?:name of (?:the )?(?:ship|vessel)|vessel(?:'s)? name|ship(?:'s)? name|vessel|m\/v|mv|gemi adı)\b/i, (rest) => {
    const v = rest.replace(/\bIMO\b.*$/i, '').replace(/[,;].*$/, '').trim();
    return v && v.length <= 60 && /[A-Za-z]/.test(v) ? v : null;
  });
}

// ---------------------------------------------------------------------------------------------
// Kind detection

const SOF_RE = /\b(statement of facts|s\.?o\.?f\.?\b|olaylar tutanağı)/i;
const CP_RE = /\b(charter ?party|charterparty|gencon|nype|asbatankvoy|shellvoy|baltime|barecon|supplytime|laycan|laydays)\b/i;
const CERT_RE = /\b(certificate|sertifika|belgesi|document of compliance|certificate of entry)\b/i;

export function detectDroppedDocumentKind(filename: string, text: string): DroppedDocumentKind | null {
  const head = `${filename}\n${text.slice(0, 3000)}`;
  if (SOF_RE.test(head)) return 'sof';
  if (CP_RE.test(head)) return 'charter_party';
  if (CERT_RE.test(head) && /\b(valid until|expir|date of issue|issued|geçerlilik|düzenlen)/i.test(text)) return 'certificate';
  return null;
}

// ---------------------------------------------------------------------------------------------
// SOF

const SOF_EVENT_RULES: Array<{ code: SofEventCode; re: RegExp }> = [
  { code: 'EOSP', re: /\b(EOSP|end of sea passage)\b/i },
  { code: 'ARRIVED_ANCHORAGE', re: /\b(anchored|arrived (?:at )?anchorage|dropped anchor)\b/i },
  { code: 'NOR_TENDERED', re: /\b(NOR tendered|notice of readiness tendered|tendered NOR)\b/i },
  { code: 'NOR_ACCEPTED', re: /\b(NOR accepted|notice of readiness accepted)\b/i },
  { code: 'PILOT_ON_BOARD', re: /\b(pilot on board|POB)\b/i },
  { code: 'FIRST_LINE_ASHORE', re: /\b(first line ashore)\b/i },
  { code: 'ALL_FAST', re: /\b(all fast|all made fast)\b/i },
  { code: 'FREE_PRATIQUE_GRANTED', re: /\b(free pratique)\b/i },
  { code: 'CUSTOMS_IMMIGRATION_CLEARED', re: /\b(customs (?:and|&) immigration|customs clearance|cleared inward)\b/i },
  { code: 'OPS_COMMENCED', re: /\b(commenced (?:loading|discharging|cargo)|cargo (?:ops|operations) commenced)\b/i },
  { code: 'OPS_SUSPENDED_WEATHER', re: /\b(stopped|suspended)\b.*\b(rain|weather|wind|swell)\b/i },
  { code: 'OPS_RESUMED', re: /\b(resumed (?:loading|discharging|cargo|operations))\b/i },
  { code: 'OPS_COMPLETED', re: /\b(completed (?:loading|discharging|cargo)|cargo (?:ops|operations) completed)\b/i },
  { code: 'DOCUMENTS_ON_BOARD', re: /\b(documents on board)\b/i },
  { code: 'UNBERTHED', re: /\b(unberthed|let go all lines|last line)\b/i },
  { code: 'PILOT_AWAY', re: /\b(pilot (?:away|off|disembarked))\b/i },
  { code: 'COSP', re: /\b(COSP|commenced sea passage|sailed)\b/i },
];

function sofTimestamp(line: string): string | null {
  const iso = /\b(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):?(\d{2})\b/.exec(line);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}T${iso[4]}:${iso[5]}:00.000Z`;
  const day = findDate(line);
  const time = /\b([01]\d|2[0-3])[:.]?([0-5]\d)\s*(?:hrs?|h|LT|UTC|GMT|Z)?\b(?![./]\d)/i.exec(line.replace(/\b\d{1,2}[./]\d{1,2}[./]\d{4}\b/g, ' '));
  if (!day || !time) return null;
  return `${day}T${time[1]}:${time[2]}:00.000Z`;
}

function extractSof(ls: string[], text: string): SofExtraction {
  const parsed: ParsedMimeEmail = {
    headers: {}, headerList: [], from: '', to: '', subject: 'Statement of Facts', date: null, messageId: null,
    authResults: '', receivedSpf: '', textBody: text, attachments: [],
  };
  const ops = extractMaritimeOperationsFromEmail(parsed);
  const events: SofExtraction['events'] = [];
  const seen = new Set<SofEventCode>();
  for (const line of ls) {
    const rule = SOF_EVENT_RULES.find((r) => r.re.test(line));
    if (!rule) continue;
    const utc = sofTimestamp(line);
    if (!utc) continue;
    // Suspensions and resumptions can repeat; milestone events are kept once.
    if (seen.has(rule.code) && !/SUSPENDED|RESUMED/.test(rule.code)) continue;
    seen.add(rule.code);
    events.push({ code: rule.code, utc, line: clip(line), localTime: !/\b(UTC|GMT|Z)\b/.test(line) });
  }
  events.sort((a, b) => a.utc.localeCompare(b.utc));
  const portLine = ops.unlocode ? ls.find((l) => new RegExp(`\\b(${ops.unlocode}|${ops.port_name ?? '\u0000'})\\b`, 'i').test(l)) : undefined;
  return {
    kind: 'sof',
    imo: findImo(ls),
    vesselName: findVesselName(ls),
    unlocode: ops.unlocode ? { value: ops.unlocode, line: clip(portLine ?? ops.unlocode) } : null,
    portName: ops.port_name,
    events,
  };
}

// ---------------------------------------------------------------------------------------------
// Certificate

const CERT_ALIASES: Array<{ id: string; re: RegExp }> = [
  { id: 'itc', re: /tonnage certificate/i },
  { id: 'load-line', re: /load ?line/i },
  { id: 'pssc', re: /passenger ship safety/i },
  { id: 'csscc', re: /safety construction/i },
  { id: 'csse', re: /safety equipment/i },
  { id: 'cssr', re: /safety radio/i },
  { id: 'smc', re: /safety management certificate/i },
  { id: 'doc', re: /document of compliance(?! for dangerous)/i },
  { id: 'issc', re: /ship security certificate|\bISSC\b/i },
  { id: 'dg-doc', re: /dangerous goods/i },
  { id: 'iopp', re: /\bIOPP\b|oil pollution prevention/i },
  { id: 'ispp', re: /\bISPP\b|sewage pollution/i },
  { id: 'iapp', re: /\bIAPP\b|air pollution prevention/i },
  { id: 'iee', re: /energy efficiency certificate/i },
  { id: 'afs', re: /anti-?fouling/i },
  { id: 'bwm', re: /ballast water/i },
  { id: 'bunkers', re: /bunker oil pollution/i },
  { id: 'wreck', re: /wreck removal/i },
  { id: 'clc', re: /civil liability for oil pollution|\bCLC\b/i },
  { id: 'athens', re: /athens|carriage of passengers/i },
  { id: 'pi-coe', re: /certificate of entry/i },
  { id: 'mlc', re: /maritime labour certificate/i },
  { id: 'ssc', re: /sanitation/i },
  { id: 'polar', re: /polar ship/i },
  { id: 'eu-ihm', re: /inventory of hazardous materials|\bIHM\b/i },
  { id: 'us-cofr', re: /financial responsibility/i },
  { id: 'registry', re: /certificate of registry|tasdikname/i },
  { id: 'class-machinery', re: /classification certificate.*machinery|machinery.*class/i },
  { id: 'class-hull', re: /classification certificate|class certificate/i },
];

function extractCertificate(ls: string[]): CertificateExtraction {
  let certificateKind: Found<string> | null = null;
  let title: Found<string> | null = null;
  for (const line of ls.slice(0, 40)) {
    const alias = CERT_ALIASES.find((a) => a.re.test(line));
    if (alias && CERTIFICATE_KINDS.some((k) => k.id === alias.id)) {
      certificateKind = { value: alias.id, line: clip(line) };
      title = { value: clip(line), line: clip(line) };
      break;
    }
  }
  if (!title) {
    const t = ls.slice(0, 20).find((l) => CERT_RE.test(l) && l.length <= 120);
    if (t) title = { value: t, line: t };
  }
  const dateOf = (re: RegExp) => labelled(ls, re, (rest) => findDate(rest));
  return {
    kind: 'certificate',
    imo: findImo(ls),
    vesselName: findVesselName(ls),
    certificateKind,
    title,
    number: labelled(ls, /\b(?:certificate (?:no|number)|cert\.? no|belge (?:no|numarası)|no\.)\b/i, (rest) => {
      const m = /^[A-Z0-9][A-Z0-9/\-.]{2,30}/i.exec(rest);
      return m ? m[0].replace(/[.]$/, '') : null;
    }),
    issuedBy: labelled(ls, /\b(?:issued by|issuing authority|düzenleyen)\b/i, textValue),
    issuedOn: dateOf(/\b(?:date of issue|issued on|issue date|düzenlenme tarihi|issued at [^,]+,? on)\b/i),
    expiresOn: dateOf(/\b(?:valid until|valid till|expiry date|expires on|date of expiry|geçerlilik (?:tarihi|süresi)|son geçerlilik)\b/i),
  };
}

// ---------------------------------------------------------------------------------------------
// Charter party

function readRate(rest: string): { amount: number; currency: string; per: 'day' | 'hour' } | null {
  const m = /\b(USD|EUR|GBP|US\$|\$|€)\s*(\d[\d.,]*)|(\d[\d.,]*)\s*(USD|EUR|GBP)\b/i.exec(rest);
  if (!m) return null;
  const cur = (m[1] ?? m[4] ?? '').toUpperCase().replace('US$', 'USD').replace('$', 'USD').replace('€', 'EUR');
  const rawAmount = (m[2] ?? m[3] ?? '').replace(/,(?=\d{3}\b)/g, '').replace(/\.(?=\d{3}\b)/g, '');
  const amount = Number(rawAmount.replace(',', '.'));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const per = /\b(per hour|\/ ?h(?:ou)?r|hourly)\b/i.test(rest) ? 'hour' : 'day';
  return { amount, currency: cur, per };
}

function extractCharterParty(ls: string[]): CharterPartyExtraction {
  const form = (() => {
    for (const line of ls.slice(0, 40)) {
      const m = /\b(GENCON(?:\s*\d{4})?|NYPE(?:\s*\d{2,4})?|ASBATANKVOY|SHELLVOY\s*\d?|BALTIME(?:\s*\d{4})?|BARECON(?:\s*\d{4})?|SUPPLYTIME(?:\s*\d{4})?)\b/i.exec(line);
      if (m) return { value: m[1].toUpperCase().replace(/\s+/g, ' '), line: clip(line) };
    }
    return null;
  })();
  let laycanFrom: Found<string> | null = null;
  let laycanTo: Found<string> | null = null;
  const lay = labelled(ls, /\b(?:laycan|laydays\s*\/?\s*cancelling|laydays)\b/i, (rest) => rest);
  if (lay) {
    const text = lay.value;
    // "10-15 January 2027" or "10 January 2027 - 15 January 2027"
    const span = /\b(\d{1,2})\s*[-–/]\s*(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]{3,9})\.?\s+(\d{4})\b/.exec(text);
    if (span) {
      const m = MONTHS[span[3].toLocaleLowerCase('tr')] ?? MONTHS[span[3].toLowerCase()];
      const from = m ? ymd(+span[4], m, +span[1]) : null;
      const to = m ? ymd(+span[4], m, +span[2]) : null;
      if (from) laycanFrom = { value: from, line: lay.line };
      if (to) laycanTo = { value: to, line: lay.line };
    } else {
      const parts = text.split(/\s+(?:-|–|to|until)\s+/i);
      const from = findDate(parts[0] ?? '');
      const to = parts[1] ? findDate(parts[1]) : null;
      if (from) laycanFrom = { value: from, line: lay.line };
      if (to) laycanTo = { value: to, line: lay.line };
    }
  }
  const clauses: CharterPartyExtraction['clauses'] = [];
  for (const line of ls) {
    const m = /^(?:clause\s+)?(\d{1,2}(?:\.\d)?)\.?\s+([A-Z][A-Za-z/&' -]{2,60})(?:[.:]|$)/.exec(line);
    if (m && !/^\d+\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(line) && !clauses.some((c) => c.number === m[1])) {
      clauses.push({ number: m[1], title: m[2].trim() });
      if (clauses.length >= 60) break;
    }
  }
  const rate = (re: RegExp) => {
    const f = labelled(ls, re, (rest) => (readRate(rest) ? rest : null));
    const r = f ? readRate(f.value) : null;
    return f && r ? { value: r, line: f.line } : null;
  };
  return {
    kind: 'charter_party',
    imo: findImo(ls),
    vesselName: findVesselName(ls),
    form,
    cpDate: labelled(ls, /\b(?:c\/?p dated|charter ?party dated|dated|place and date)\b/i, (rest) => findDate(rest)),
    laycanFrom,
    laycanTo,
    demurrage: rate(/\bdemurrage(?: rate)?\b/i),
    despatch: rate(/\b(?:despatch|dispatch)(?: money| rate)?\b/i),
    laytime: labelled(ls, /\blaytime(?: allowed)?\b/i, (rest) => (/\d/.test(rest) ? textValue(rest) : null)),
    owners: labelled(ls, /\b(?:owners?|disponent owners?)\b/i, textValue),
    charterers: labelled(ls, /\bcharterers?\b/i, textValue),
    clauses,
  };
}

/** Reads a dropped document's text. Returns null when it is not a SOF, certificate or charter party. */
export function extractDroppedDocument(filename: string, text: string): DroppedDocumentExtraction | null {
  const kind = detectDroppedDocumentKind(filename, text);
  if (!kind) return null;
  const ls = lines(text);
  if (kind === 'sof') return extractSof(ls, text);
  if (kind === 'certificate') return extractCertificate(ls);
  return extractCharterParty(ls);
}
