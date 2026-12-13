import { IACS_MEMBERS, normalizeSearch } from './iacs';
import { isIsoDate } from '../../domain/portEntry/certificateTracker';
import { validateImoNumber } from '../../data/imoVesselsRegistry';

/**
 * Sertifika okuyucu (saf, deterministik).
 *
 * Kullanıcının yüklediği belgenin METNİNDEN (PDF metin katmanı ya da yapıştırılan metin) belge
 * türünü, numarasını, düzenleyeni, düzenleme ve bitiş tarihini ve IMO numarasını önerir.
 * Hiçbir alan uydurulmaz: metinde bulunamayan alan `null` kalır ve her bulgunun dayandığı satır
 * `evidence` içinde döner; kullanıcı kaydetmeden önce her alanı gözle doğrular.
 *
 * Tarih kuralı: 01/02/2027 gibi sayısal tarihler gün/ay/yıl okunur (Avrupa ve Türk denizcilik
 * belgelerindeki yaygın biçim); bu varsayım `notes` içinde açıkça yazılır.
 */

export type ReaderField = 'kind' | 'number' | 'issuedBy' | 'issuedOn' | 'expiresOn' | 'imo';

export interface ReaderEvidence {
  field: ReaderField;
  /** Bulgunun geçtiği satır (en çok 160 karakter). */
  line: string;
}

export interface CertificateReading {
  kind: string | null;
  number: string | null;
  issuedBy: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  imo: string | null;
  evidence: ReaderEvidence[];
  /** Okuyucunun yaptığı varsayımlar (ör. gün/ay sırası). */
  notes: Array<'numeric_dates_read_day_first' | 'dates_by_order' | 'no_text'>;
}

/** Türe özgü ifadeler; ilk eşleşen kazanır (mavi kartlar kulüp adını da içerdiği için önce gelir). */
const KIND_PATTERNS: ReadonlyArray<{ kind: string; re: RegExp }> = [
  { kind: 'bunkers', re: /bunker oil pollution|bunkers convention|bunker convention|yakit kirliligi/ },
  { kind: 'wreck', re: /wreck removal|nairobi/ },
  { kind: 'athens', re: /athens convention|carriage of passengers and their luggage|atina sozlesmesi|yolcu sorumluluk/ },
  { kind: 'clc', re: /civil liability for oil pollution|\bclc\b|petrol kirliligi/ },
  { kind: 'us-cofr', re: /financial responsibility|\bcofr\b/ },
  { kind: 'pi-coe', re: /certificate of entry|protection (and|&) indemnity|\bp ?& ?i\b|\bp and i\b|giris belgesi/ },
  { kind: 'class-machinery', re: /(classification|class) certificate.{0,40}machinery|machinery.{0,40}(classification|class) certificate|klas belgesi.{0,20}makine/ },
  { kind: 'class-hull', re: /certificate of classification|classification certificate|class certificate|klas belgesi/ },
  { kind: 'load-line', re: /load line/ },
  { kind: 'pssc', re: /passenger ship safety/ },
  { kind: 'iopp', re: /\biopp\b|international oil pollution prevention/ },
  { kind: 'ispp', re: /\bispp\b|sewage pollution/ },
  { kind: 'iapp', re: /\biapp\b|air pollution prevention/ },
  { kind: 'smc', re: /safety management certificate/ },
  { kind: 'doc', re: /document of compliance/ },
  { kind: 'issc', re: /ship security certificate|\bissc\b/ },
  { kind: 'mlc', re: /maritime labour certificate/ },
  { kind: 'bwm', re: /ballast water management/ },
  { kind: 'itc', re: /tonnage certificate/ },
  { kind: 'registry', re: /certificate of registry|tasdikname/ },
];

/**
 * Tanınan düzenleyen adları. Klas kuruluşları IACS kaydından gelir; P&I kulüpleri yalnızca metinde
 * adlarını tanımak için listelenir (üyelik ya da teminat iddiası değildir).
 */
const PI_CLUB_NAMES: readonly string[] = [
  'American Steamship Owners Mutual',
  'American Club',
  'Britannia',
  'Gard',
  'Japan P&I Club',
  'London P&I Club',
  'NorthStandard',
  'North of England',
  'Standard Club',
  "Shipowners' Club",
  'Skuld',
  'Steamship Mutual',
  'Swedish Club',
  'UK P&I Club',
  'West of England',
  'Türk P&I',
];

const CLASS_NAMES: readonly string[] = [
  ...IACS_MEMBERS.map((m) => m.nameEn),
  ...IACS_MEMBERS.flatMap((m) => (m.nameTr ? [m.nameTr] : [])),
  // Belgelerde sık geçen kısa adlar (IACS kaydındaki uzun adların yanında).
  'DNV',
  'ClassNK',
  'Nippon Kaiji Kyokai',
  'RINA',
  'Türk Loydu',
  'Croatian Register of Shipping',
  'Polish Register of Shipping',
];

/** Kulüp belgelerinde önce kulüp adı, diğerlerinde önce klas kuruluşu aranır. */
const LIABILITY_KINDS = new Set(['pi-coe', 'bunkers', 'athens', 'clc', 'wreck', 'us-cofr']);

const MONTHS: Record<string, number> = {
  january: 1, jan: 1, ocak: 1,
  february: 2, feb: 2, subat: 2,
  march: 3, mar: 3, mart: 3,
  april: 4, apr: 4, nisan: 4,
  may: 5, mayis: 5,
  june: 6, jun: 6, haziran: 6,
  july: 7, jul: 7, temmuz: 7,
  august: 8, aug: 8, agustos: 8,
  september: 9, sep: 9, sept: 9, eylul: 9,
  october: 10, oct: 10, ekim: 10,
  november: 11, nov: 11, kasim: 11,
  december: 12, dec: 12, aralik: 12,
};

const pad = (n: number) => String(n).padStart(2, '0');

function toIso(y: number, m: number, d: number): string | null {
  const iso = `${y}-${pad(m)}-${pad(d)}`;
  return isIsoDate(iso) ? iso : null;
}

interface FoundDate {
  iso: string;
  index: number;
  numeric: boolean;
}

/** Normalize edilmiş bir satırdaki tüm tarihleri sırasıyla bulur. */
export function findDates(normLine: string): FoundDate[] {
  const out: FoundDate[] = [];
  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
  const numeric = /\b(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b/g;
  const named = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3,9})\.?,?\s+(\d{4})\b/g;
  const namedUs = /\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/g;
  let m: RegExpExecArray | null;
  while ((m = iso.exec(normLine))) {
    const v = toIso(Number(m[1]), Number(m[2]), Number(m[3]));
    if (v) out.push({ iso: v, index: m.index, numeric: false });
  }
  while ((m = numeric.exec(normLine))) {
    const v = toIso(Number(m[3]), Number(m[2]), Number(m[1]));
    if (v) out.push({ iso: v, index: m.index, numeric: true });
  }
  while ((m = named.exec(normLine))) {
    const month = MONTHS[m[2]];
    const v = month ? toIso(Number(m[3]), month, Number(m[1])) : null;
    if (v) out.push({ iso: v, index: m.index, numeric: false });
  }
  while ((m = namedUs.exec(normLine))) {
    const month = MONTHS[m[1]];
    const v = month ? toIso(Number(m[3]), month, Number(m[2])) : null;
    const at = m.index;
    if (v && !out.some((d) => Math.abs(d.index - at) < 4)) out.push({ iso: v, index: at, numeric: false });
  }
  return out.sort((a, b) => a.index - b.index);
}

const EXPIRY_RE = /expir|valid until|valid till|until|to noon|bitis|gecerlilik sonu|son gecerlilik|gecerli oldugu tarih/;
const ISSUE_RE = /issued|date of issue|issue date|duzenle|verilis/;
const PERIOD_RE = /\bfrom\b.{0,40}\b(to|until|till)\b|tarihinden.{0,40}(tarihine|kadar)/;

const clip = (s: string) => s.trim().replace(/\s+/g, ' ').slice(0, 160);

/** Belge metnini okur. Boş ya da metinsiz girdi için bütün alanlar `null` döner. */
export function readCertificateText(text: string): CertificateReading {
  const reading: CertificateReading = {
    kind: null,
    number: null,
    issuedBy: null,
    issuedOn: null,
    expiresOn: null,
    imo: null,
    evidence: [],
    notes: [],
  };
  const rawLines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
  if (rawLines.length === 0) {
    reading.notes.push('no_text');
    return reading;
  }
  const lines = rawLines.map((raw) => ({ raw, norm: normalizeSearch(raw) }));
  const whole = lines.map((l) => l.norm).join(' \n ');

  // Tür
  for (const p of KIND_PATTERNS) {
    if (p.re.test(whole)) {
      reading.kind = p.kind;
      const hit = lines.find((l) => p.re.test(l.norm));
      if (hit) reading.evidence.push({ field: 'kind', line: clip(hit.raw) });
      break;
    }
  }

  // IMO (denetim haneli)
  for (const l of lines) {
    const m = /\bimo\b\D{0,20}(\d{7})\b/.exec(l.norm);
    if (m && validateImoNumber(m[1])) {
      reading.imo = m[1];
      reading.evidence.push({ field: 'imo', line: clip(l.raw) });
      break;
    }
  }

  // Belge numarası
  for (const l of lines) {
    const m = /\b(?:certificate|cert|belge|entry)\s*(?:no|number|nr|numarasi)\b\.?\s*[:#.]?\s*([a-z0-9][a-z0-9\-/.]{2,30})/.exec(l.norm);
    if (m) {
      const start = l.norm.indexOf(m[1]);
      const fromRaw = l.raw.slice(start, start + m[1].length);
      const value = fromRaw.toLowerCase() === m[1] ? fromRaw : m[1].toUpperCase();
      reading.number = value.trim().replace(/[.,;]+$/, '');
      reading.evidence.push({ field: 'number', line: clip(l.raw) });
      break;
    }
  }

  // Düzenleyen
  const issuerNames = LIABILITY_KINDS.has(reading.kind ?? '') ? [...PI_CLUB_NAMES, ...CLASS_NAMES] : [...CLASS_NAMES, ...PI_CLUB_NAMES];
  for (const name of issuerNames) {
    const n = normalizeSearch(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|[^a-z0-9])${n}($|[^a-z0-9])`);
    const hit = lines.find((l) => re.test(l.norm));
    if (hit) {
      reading.issuedBy = name;
      reading.evidence.push({ field: 'issuedBy', line: clip(hit.raw) });
      break;
    }
  }

  // Tarihler: önce etiketli satırlar, sonra "from … to …" dönemi, en son sıra
  const all: Array<FoundDate & { raw: string }> = [];
  for (const l of lines) {
    const ds = findDates(l.norm);
    for (const d of ds) all.push({ ...d, raw: l.raw });
    if (ds.length === 0) continue;
    if (!reading.expiresOn && PERIOD_RE.test(l.norm) && ds.length >= 2) {
      reading.expiresOn = ds[ds.length - 1].iso;
      reading.evidence.push({ field: 'expiresOn', line: clip(l.raw) });
      if (!reading.issuedOn) {
        reading.issuedOn = ds[0].iso;
        reading.evidence.push({ field: 'issuedOn', line: clip(l.raw) });
      }
      continue;
    }
    if (!reading.expiresOn && EXPIRY_RE.test(l.norm)) {
      reading.expiresOn = ds[ds.length - 1].iso;
      reading.evidence.push({ field: 'expiresOn', line: clip(l.raw) });
    } else if (!reading.issuedOn && ISSUE_RE.test(l.norm)) {
      reading.issuedOn = ds[0].iso;
      reading.evidence.push({ field: 'issuedOn', line: clip(l.raw) });
    }
  }
  if (!reading.issuedOn && !reading.expiresOn && all.length >= 2) {
    const sorted = [...all].sort((a, b) => a.iso.localeCompare(b.iso));
    reading.issuedOn = sorted[0].iso;
    reading.expiresOn = sorted[sorted.length - 1].iso;
    reading.evidence.push({ field: 'issuedOn', line: clip(sorted[0].raw) });
    reading.evidence.push({ field: 'expiresOn', line: clip(sorted[sorted.length - 1].raw) });
    reading.notes.push('dates_by_order');
  }
  if (reading.issuedOn && reading.expiresOn && reading.expiresOn < reading.issuedOn) {
    const t = reading.issuedOn;
    reading.issuedOn = reading.expiresOn;
    reading.expiresOn = t;
  }
  if (all.some((d) => d.numeric)) reading.notes.push('numeric_dates_read_day_first');
  return reading;
}
