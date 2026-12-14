/**
 * Yolcu listesi kontrolü (belge alımı, yalnız tarayıcıda).
 *
 * Bir CSV yolcu listesini okur, sefer gününe göre eksik ya da süresi dolan belgeleri,
 * hatalı tarihleri ve aynı belge numarasıyla iki kez yazılan yolcuları bulur.
 * Veri hiçbir yere gönderilmez ve saklanmaz. Ekranda belge numarasının yalnız son
 * üç hanesi görünür. Uygulamadaki örnek liste tamamen uydurma kişilerden oluşur.
 */

export interface ManifestRow {
  line: number;
  fullName: string;
  nationality: string;
  docNo: string;
  birthDate: string;
  docExpiry: string;
}

export type ManifestIssueKind =
  | 'missing_name'
  | 'missing_doc'
  | 'bad_date'
  | 'expired'
  | 'expires_soon'
  | 'duplicate_doc';

export interface ManifestIssue {
  line: number;
  kind: ManifestIssueKind;
}

export interface ManifestParseResult {
  rows: ManifestRow[];
  /** Tanınan sütunlar; ad ya da belge sütunu yoksa liste okunamaz. */
  missingColumns: Array<'fullName' | 'docNo'>;
}

export interface ManifestSummary {
  total: number;
  withIssues: number;
  issues: ManifestIssue[];
  byNationality: Array<{ code: string; count: number }>;
}

/** Sefer gününden sonra bu kadar gün içinde dolan belge uyarı alır. */
export const EXPIRY_WARNING_DAYS = 90;

/** En fazla bu kadar satır okunur; daha uzun liste kesilir. */
export const MAX_MANIFEST_ROWS = 2000;

type Field = 'fullName' | 'nationality' | 'docNo' | 'birthDate' | 'docExpiry';

const HEADER_ALIASES: Record<Field, string[]> = {
  fullName: ['ad soyad', 'adı soyadı', 'isim', 'yolcu', 'name', 'full name', 'fullname', 'passenger'],
  nationality: ['uyruk', 'uyruğu', 'nationality', 'nat', 'country'],
  docNo: ['belge no', 'pasaport no', 'kimlik no', 'belge', 'document', 'document no', 'passport', 'passport no', 'doc no'],
  birthDate: ['doğum tarihi', 'dogum tarihi', 'birth date', 'date of birth', 'dob'],
  docExpiry: ['geçerlilik', 'son geçerlilik', 'geçerlilik tarihi', 'expiry', 'expiry date', 'valid until', 'expires'],
};

function normHeader(h: string): string {
  return h.trim().toLocaleLowerCase('tr-TR').replace(/[_.]+/g, ' ').replace(/\s+/g, ' ');
}

function detectDelimiter(headerLine: string): string {
  const counts = [',', ';', '\t'].map((d) => [d, headerLine.split(d).length - 1] as const);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ',';
}

/** Tırnaklı alanları destekleyen basit CSV satırı ayırıcı. */
function splitLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === delim) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

export function parseManifestCsv(text: string): ManifestParseResult {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  const headerIdx = lines.findIndex((l) => l.trim().length > 0);
  if (headerIdx < 0) return { rows: [], missingColumns: ['fullName', 'docNo'] };
  const delim = detectDelimiter(lines[headerIdx]);
  const headers = splitLine(lines[headerIdx], delim).map(normHeader);
  const col: Partial<Record<Field, number>> = {};
  (Object.keys(HEADER_ALIASES) as Field[]).forEach((f) => {
    const idx = headers.findIndex((h) => HEADER_ALIASES[f].includes(h));
    if (idx >= 0) col[f] = idx;
  });
  const missingColumns: Array<'fullName' | 'docNo'> = [];
  if (col.fullName === undefined) missingColumns.push('fullName');
  if (col.docNo === undefined) missingColumns.push('docNo');
  if (missingColumns.length > 0) return { rows: [], missingColumns };

  const rows: ManifestRow[] = [];
  for (let i = headerIdx + 1; i < lines.length && rows.length < MAX_MANIFEST_ROWS; i += 1) {
    if (!lines[i].trim()) continue;
    const cells = splitLine(lines[i], delim);
    const get = (f: Field) => (col[f] !== undefined ? cells[col[f] as number] ?? '' : '');
    rows.push({
      line: i + 1,
      fullName: get('fullName'),
      nationality: get('nationality').toUpperCase(),
      docNo: get('docNo').replace(/\s+/g, ''),
      birthDate: get('birthDate'),
      docExpiry: get('docExpiry'),
    });
  }
  return { rows, missingColumns };
}

/** YYYY-AA-GG ya da GG.AA.YYYY (ya da GG/AA/YYYY) okur; geçersizse null. */
export function parseDate(value: string): Date | null {
  const v = value.trim();
  let y: number;
  let m: number;
  let d: number;
  let match = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    y = Number(match[1]);
    m = Number(match[2]);
    d = Number(match[3]);
  } else {
    match = v.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
    if (!match) return null;
    d = Number(match[1]);
    m = Number(match[2]);
    y = Number(match[3]);
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function checkManifest(rows: ManifestRow[], sailingDate: Date): ManifestSummary {
  const issues: ManifestIssue[] = [];
  const seen = new Map<string, number>();
  for (const r of rows) {
    if (!r.fullName.trim()) issues.push({ line: r.line, kind: 'missing_name' });
    if (!r.docNo) {
      issues.push({ line: r.line, kind: 'missing_doc' });
    } else {
      const key = r.docNo.toUpperCase();
      if (seen.has(key)) issues.push({ line: r.line, kind: 'duplicate_doc' });
      else seen.set(key, r.line);
    }
    const birthBad = r.birthDate.trim() !== '' && parseDate(r.birthDate) === null;
    const expiry = r.docExpiry.trim() !== '' ? parseDate(r.docExpiry) : null;
    const expiryBad = r.docExpiry.trim() !== '' && expiry === null;
    if (birthBad || expiryBad) issues.push({ line: r.line, kind: 'bad_date' });
    if (expiry) {
      const days = Math.round((expiry.getTime() - sailingDate.getTime()) / DAY_MS);
      if (days < 0) issues.push({ line: r.line, kind: 'expired' });
      else if (days < EXPIRY_WARNING_DAYS) issues.push({ line: r.line, kind: 'expires_soon' });
    }
  }
  const counts = new Map<string, number>();
  for (const r of rows) {
    const code = r.nationality.trim() || '?';
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  const byNationality = [...counts.entries()]
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
  return {
    total: rows.length,
    withIssues: new Set(issues.map((i) => i.line)).size,
    issues,
    byNationality,
  };
}

/** Ekranda belge numarasının yalnız son üç hanesi görünür. */
export function maskDocNo(docNo: string): string {
  if (!docNo) return '';
  const tail = docNo.slice(-3);
  return `${'•'.repeat(Math.max(3, docNo.length - 3))}${tail}`;
}

/** Tamamen uydurma kişilerden oluşan örnek liste: gerçek yolcu verisi değildir. */
export const SAMPLE_MANIFEST_CSV = [
  'Ad Soyad;Uyruk;Belge No;Doğum Tarihi;Geçerlilik',
  'Örnek Yolcu Bir;TR;U00000011;1985-04-12;2031-06-30',
  'Sample Passenger Two;GB;X00000022;1990-09-03;2027-01-15',
  'Sample Passenger Three;DE;C00000033;1978-12-24;2026-11-30',
  'Örnek Yolcu Dört;TR;U00000044;2001-02-30;2030-05-01',
  'Sample Passenger Five;NL;N00000055;1969-07-07;2029-03-12',
  ';FR;F00000066;1995-05-05;2032-08-08',
  'Sample Passenger Seven;GB;X00000022;1988-01-01;2028-10-10',
  'Exemple Passager Huit;FR;;1999-03-03;',
].join('\n');
