/**
 * CAELUS OS · Dalga 2 · Modül 5 (Neon)
 * Sürükle-Bırak Rakip Ekran Görüntüsü / PDF Tarife Ayrıştırıcı (CompetitorScreenshotParser)
 *
 * Rakip web sitesi ekran görüntüsü (.png/.jpg/.webp + yerel metin/meta çıkarımı) veya
 * PDF/CSV/HTML tarife broşürünü sürükleyip bırakınca sefer saatlerini ve bilet fiyatlarını
 * otomatik ayrıştırır, Savaş Odası canlı rakip deposuna ve analitik SQL kasasına işler.
 */

import { localEntityRegistry, type VaultTariffDocumentRecord } from '../data/localEntityRegistry';
import { pickLocaleText } from '../i18n/activeLocale';

export interface ParsedCompetitorSailingRow {
  id: string;
  operatorName: string;
  corridorCode: string;
  routeLabelTr: string;
  departureTime: string;
  arrivalTime: string | null;
  /** Null, like every value below, when the document does not give it. */
  durationMinutes: number | null;
  oneWayAdultEur: number | null;
  sameDayReturnEur: number | null;
  openReturnEur: number | null;
  vesselTypeTr: string | null;
  sourceFilename: string;
  capturedAtIso: string;
}

/** A rival's lowest one-way price as one document gave it; the price alerts read this. */
interface CapturedTariffEntry {
  corridorKey: string;
  routeLabelTr: string;
  operatorName: string;
  oneWayAdultEur: number;
  notesTr: string;
}

export interface CompetitorTariffParseResult {
  jobId: string;
  sourceFilename: string;
  sourceFormat: 'screenshot_image' | 'pdf_brochure' | 'text_html_table';
  operatorName: string;
  corridorCode: string;
  routeLabelTr: string;
  sailings: ParsedCompetitorSailingRow[];
  lowestOneWayEur: number | null;
  averageOneWayEur: number | null;
  duckDbInsertStatements: string[];
  /** Null when the document gives no one-way price. */
  warRoomEntry: CapturedTariffEntry | null;
  summaryTr: string;
  markdownTable: string;
}

export type SampleCompetitorBrochure = VaultTariffDocumentRecord;

const liveTariffDocsMirror: SampleCompetitorBrochure[] = [];
function syncTariffDocsMirror(): void {
  const docs = localEntityRegistry.queryTariffDocuments().items;
  liveTariffDocsMirror.splice(0, liveTariffDocsMirror.length, ...docs);
}
syncTariffDocsMirror();
localEntityRegistry.subscribe(syncTariffDocsMirror);

export const SAMPLE_COMPETITOR_BROCHURES: readonly SampleCompetitorBrochure[] = liveTariffDocsMirror;

// Savaş Odası & Analitik Kasa Bellek Deposu (Çevrimdışı kalıcı, zero-crash)
const warRoomVaultRows: ParsedCompetitorSailingRow[] = [];
const warRoomVaultEntries: CapturedTariffEntry[] = [];
const vaultListeners = new Set<() => void>();

function notifyVaultListeners(): void {
  vaultListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // İzole bildirim
    }
  });
}

export function subscribeWarRoomCompetitorVault(listener: () => void): () => void {
  vaultListeners.add(listener);
  return () => vaultListeners.delete(listener);
}

export function getWarRoomIngestedSailings(): ParsedCompetitorSailingRow[] {
  return [...warRoomVaultRows];
}

export function getWarRoomIngestedCompetitors(): CapturedTariffEntry[] {
  return [...warRoomVaultEntries];
}

export function resetWarRoomIngestedVault(): void {
  warRoomVaultRows.length = 0;
  warRoomVaultEntries.length = 0;
  notifyVaultListeners();
}

function detectOperatorName(text: string, filename: string): string {
  const combined = `${text} ${filename}`;
  if (/turyol/i.test(combined)) return 'Turyol';
  if (/meander/i.test(combined)) return 'Meander Travel';
  if (/ido|i̇do/i.test(combined)) {
    return pickLocaleText({ tr: 'İDO (İstanbul Deniz Otobüsleri)', en: 'IDO (Istanbul Sea Buses)' });
  }
  if (/ertürk|erturk/i.test(combined)) {
    return pickLocaleText({ tr: 'Ertürk Lines', en: 'Erturk Lines' });
  }
  if (/sunrise/i.test(combined)) return 'Sunrise Lines';
  if (/dentur/i.test(combined)) return 'Dentur Avrasya';
  if (/dodekanisos|12ne/i.test(combined)) return 'Dodekanisos Seaways';
  if (/makri|yeşil marmaris|yesil marmaris/i.test(combined)) {
    return pickLocaleText({ tr: 'Yeşil Marmaris / Makri', en: 'Yesil Marmaris / Makri' });
  }
  if (/seajets/i.test(combined)) return 'Seajets';
  if (/blue star/i.test(combined)) return 'Blue Star Ferries';
  return (
    filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 36) ||
    pickLocaleText({ tr: 'Rakip Operatör', en: 'Competitor Operator' })
  );
}

function detectCorridor(text: string, filename: string): {
  corridorCode: string;
  originCode: string;
  destCode: string;
  routeLabelTr: string;
} {
  const combined = `${text} ${filename}`.toLowerCase();
  if (/(trsef|sığacık|sigacik|seferihisar)/i.test(combined) && /(grsmi|samos|vathy)/i.test(combined)) {
    return {
      corridorCode: 'TRSEF-GRSMI',
      originCode: 'TRSEF',
      destCode: 'GRSMI',
      routeLabelTr: pickLocaleText({
        tr: 'Sığacık (Seferihisar) – Samos',
        en: 'Sigacik (Seferihisar) – Samos',
      }),
    };
  }
  if (/(trkus|kuşadası|kusadasi)/i.test(combined) && /(grsmi|samos|vathy)/i.test(combined)) {
    return {
      corridorCode: 'TRKUS-GRSMI',
      originCode: 'TRKUS',
      destCode: 'GRSMI',
      routeLabelTr: pickLocaleText({ tr: 'Kuşadası – Samos', en: 'Kusadasi – Samos' }),
    };
  }
  if (/(trces|çeşme|cesme)/i.test(combined) && /(grjkh|sakız|sakiz|chios)/i.test(combined)) {
    return {
      corridorCode: 'TRCES-GRJKH',
      originCode: 'TRCES',
      destCode: 'GRJKH',
      routeLabelTr: pickLocaleText({ tr: 'Çeşme – Sakız (Chios)', en: 'Cesme – Chios' }),
    };
  }
  if (/(trbxn|bodrum)/i.test(combined) && /(grkgs|kos|istanköy)/i.test(combined)) {
    return {
      corridorCode: 'TRBXN-GRKGS',
      originCode: 'TRBXN',
      destCode: 'GRKGS',
      routeLabelTr: pickLocaleText({ tr: 'Bodrum – İstanköy (Kos)', en: 'Bodrum – Kos' }),
    };
  }
  if (/(trmrm|marmaris|fethiye)/i.test(combined) && /(grrho|rodos|rhodes)/i.test(combined)) {
    return {
      corridorCode: 'TRMRM-GRRHO',
      originCode: 'TRMRM',
      destCode: 'GRRHO',
      routeLabelTr: pickLocaleText({ tr: 'Marmaris – Rodos', en: 'Marmaris – Rhodes' }),
    };
  }
  return {
    corridorCode: 'UNSPECIFIED-CORRIDOR',
    originCode: 'UNSPECIFIED',
    destCode: 'UNSPECIFIED',
    routeLabelTr: pickLocaleText({
      tr: 'Tanımlanmamış Deniz Koridoru',
      en: 'Unspecified Maritime Corridor',
    }),
  };
}

function escapeSql(s: string): string {
  return s.replace(/'/g, "''");
}

const euros = (v: number | null) => (v === null ? '—' : `${v} €`);
const sql = (v: number | null) => (v === null ? 'NULL' : String(v));

/**
 * Analitik SQL kasası (DuckDB uyumlu) için CREATE/INSERT deyimleri üretir.
 */
export function buildDuckDbInsertSqlForTariffs(rows: ParsedCompetitorSailingRow[]): string[] {
  const ddl =
    'CREATE TABLE IF NOT EXISTS competitor_tariffs (' +
    'id VARCHAR, operator_name VARCHAR, corridor_code VARCHAR, departure_time VARCHAR, ' +
    'duration_min INTEGER, one_way_eur DOUBLE, same_day_return_eur DOUBLE, open_return_eur DOUBLE, ' +
    'source_file VARCHAR, captured_at VARCHAR);';

  const inserts = rows.map(
    (r) =>
      `INSERT INTO competitor_tariffs VALUES ('${escapeSql(r.id)}', '${escapeSql(r.operatorName)}', ` +
      `'${escapeSql(r.corridorCode)}', '${escapeSql(r.departureTime)}', ${sql(r.durationMinutes)}, ` +
      `${sql(r.oneWayAdultEur)}, ${sql(r.sameDayReturnEur)}, ${sql(r.openReturnEur)}, ` +
      `'${escapeSql(r.sourceFilename)}', '${escapeSql(r.capturedAtIso)}');`
  );

  return [ddl, ...inserts];
}

/**
 * Rakip ekran görüntüsü OCR metni, PDF broşür metni veya tarife tablosundan
 * sefer saatlerini ve EUR fiyatlarını ayrıştırır; Savaş Odası ve analitik kasaya yazar.
 */
export function parseCompetitorTariffSource(params: {
  rawText: string;
  filename: string;
  sourceFormat?: CompetitorTariffParseResult['sourceFormat'];
  persistToWarRoom?: boolean;
}): CompetitorTariffParseResult {
  const nowIso = new Date().toISOString();
  const jobId = `COMP-${Date.now().toString(36).toUpperCase()}`;
  const ext = params.filename.split('.').pop()?.toLowerCase() || '';
  const sourceFormat: CompetitorTariffParseResult['sourceFormat'] =
    params.sourceFormat ??
    (['png', 'jpg', 'jpeg', 'webp'].includes(ext)
      ? 'screenshot_image'
      : ext === 'pdf'
        ? 'pdf_brochure'
        : 'text_html_table');

  const text = params.rawText.trim();
  const operatorName = detectOperatorName(text, params.filename);
  const corridor = detectCorridor(text, params.filename);

  const durationMatch = text.match(/(\d{2,3})\s*(?:dk|dakika|min|minutes)/i);
  const duration = durationMatch ? Number(durationMatch[1]) : null;

  const vesselMatch = text.match(/(hızlı katamaran|fast catamaran|katamaran|ro-?pax|feribot|high-speed)/i);
  const rawVessel = vesselMatch ? vesselMatch[1].toLowerCase() : '';
  const vesselTypeTr =
    rawVessel === 'hızlı katamaran' || rawVessel === 'fast catamaran'
      ? pickLocaleText({ tr: 'Hızlı Katamaran', en: 'Fast Catamaran' })
      : rawVessel === 'katamaran'
        ? pickLocaleText({ tr: 'Katamaran', en: 'Catamaran' })
        : rawVessel === 'feribot'
          ? pickLocaleText({ tr: 'Feribot', en: 'Ferry' })
          : (vesselMatch?.[1] ?? null);

  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const sailings: ParsedCompetitorSailingRow[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const times = line.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g);
    if (!times || times.length === 0) continue;

    const prices = Array.from(
      line.matchAll(/(?:eur|€)?\s*(\d{2,3}(?:[.,]\d{1,2})?)\s*(?:eur|€|avro)/gi)
    ).map((m) => Math.round(Number(m[1].replace(',', '.'))));

    // Satırda fiyat yoksa belgenin başka yerindeki fiyat listesi geçerlidir; belgede de yoksa fiyat bilinmiyordur.
    const [oneWay = null, sameDay = null, openRet = null] =
      prices.length > 0
        ? prices
        : Array.from(text.matchAll(/(\d{2,3})\s*(?:eur|€)/gi)).map((m) => Number(m[1]));

    sailings.push({
      id: `${jobId}-S${sailings.length + 1}`,
      operatorName,
      corridorCode: corridor.corridorCode,
      routeLabelTr: corridor.routeLabelTr,
      departureTime: times[0],
      arrivalTime: times[1] ?? null,
      durationMinutes: duration,
      oneWayAdultEur: oneWay,
      sameDayReturnEur: sameDay,
      openReturnEur: openRet,
      vesselTypeTr,
      sourceFilename: params.filename,
      capturedAtIso: nowIso,
    });
  }

  const oneWays = sailings.map((s) => s.oneWayAdultEur).filter((v) => v !== null);
  const lowestOneWayEur = oneWays.length > 0 ? Math.min(...oneWays) : null;
  const averageOneWayEur =
    oneWays.length > 0 ? Number((oneWays.reduce((sum, v) => sum + v, 0) / oneWays.length).toFixed(1)) : null;
  const departures = sailings.map((s) => s.departureTime).join(', ');

  const warRoomEntry: CapturedTariffEntry | null =
    lowestOneWayEur === null
      ? null
      : {
          corridorKey: corridor.corridorCode,
          routeLabelTr: corridor.routeLabelTr,
          operatorName: `${operatorName} (${pickLocaleText({ tr: 'Tarife Yakalandı', en: 'Tariff Captured' })})`,
          oneWayAdultEur: lowestOneWayEur,
          notesTr: pickLocaleText({
            tr: `${params.filename} belgesinden otomatik ayrıştırıldı (${departures}).`,
            en: `Automatically parsed from ${params.filename} (${departures}).`,
          }),
        };

  const duckDbInsertStatements = buildDuckDbInsertSqlForTariffs(sailings);

  if (params.persistToWarRoom !== false && sailings.length > 0) {
    warRoomVaultRows.unshift(...sailings);
    if (warRoomEntry) {
      const existingIdx = warRoomVaultEntries.findIndex(
        (e) => e.corridorKey === warRoomEntry.corridorKey && e.operatorName === warRoomEntry.operatorName
      );
      if (existingIdx >= 0) warRoomVaultEntries[existingIdx] = warRoomEntry;
      else warRoomVaultEntries.unshift(warRoomEntry);
    }
    notifyVaultListeners();
  }

  const mdHeader = pickLocaleText({
    tr: `| Operatör | Koridor | Kalkış | Varış | Tek Yön | Günübirlik | Açık Dönüş |\n|---|---|---|---|---|---|---|`,
    en: `| Operator | Corridor | Departure | Arrival | One-Way | Same-Day Return | Open Return |\n|---|---|---|---|---|---|---|`,
  });
  const mdRows = sailings.map(
    (s) =>
      `| ${s.operatorName} | ${s.corridorCode} | ${s.departureTime} | ${s.arrivalTime ?? '—'} | ${euros(s.oneWayAdultEur)} | ${euros(s.sameDayReturnEur)} | ${euros(s.openReturnEur)} |`
  );
  const markdownTable = pickLocaleText({
    tr: `# Rakip Tarife Ayrıştırma: ${operatorName} (${corridor.corridorCode})\n\n${mdHeader}\n${mdRows.join('\n')}`,
    en: `# Competitor Tariff Extraction: ${operatorName} (${corridor.corridorCode})\n\n${mdHeader}\n${mdRows.join('\n')}`,
  });

  const summaryTr =
    sailings.length === 0
      ? pickLocaleText({
          tr: `${params.filename} içinde okunabilir bir sefer saati bulunamadı. Hiçbir şey kaydedilmedi. Görüntülerin yazısı burada okunamaz; tarifenin metnini yapıştırın.`,
          en: `No readable sailing time was found in ${params.filename}. Nothing was saved. Text inside pictures cannot be read here; paste the tariff's text instead.`,
        })
      : pickLocaleText({
          tr:
            `${operatorName} (${corridor.routeLabelTr}) için ${sailings.length} sefer saati ayrıştırıldı ` +
            (lowestOneWayEur === null ? '(belgede fiyat yok)' : `(en düşük tek yön ${lowestOneWayEur} €)`) +
            ' ve Savaş Odası kasasına işlendi.',
          en:
            `Parsed ${sailings.length} sailings for ${operatorName} (${corridor.routeLabelTr}) ` +
            (lowestOneWayEur === null ? '(no price in the document)' : `(lowest one-way €${lowestOneWayEur})`) +
            ' and saved to the War Room vault.',
        });

  return {
    jobId,
    sourceFilename: params.filename,
    sourceFormat,
    operatorName,
    corridorCode: corridor.corridorCode,
    routeLabelTr: corridor.routeLabelTr,
    sailings,
    lowestOneWayEur,
    averageOneWayEur,
    duckDbInsertStatements,
    warRoomEntry,
    summaryTr,
    markdownTable,
  };
}

/**
 * Sürükle-bırak File nesnesinden (ekran görüntüsü, PDF veya metin) rakip tarifesini okur.
 */
export async function parseCompetitorTariffFile(
  file: File,
  ocrFallbackText?: string
): Promise<CompetitorTariffParseResult> {
  let rawText = ocrFallbackText || '';
  if (!rawText) {
    try {
      if (typeof file.text === 'function') {
        const txt = await file.text();
        // PDF / PNG içinde gömülü okunabilir ASCII/UTF-8 bloklarını çıkar
        const printable = txt.replace(/[^\x20-\x7E\n\r\tÇĞİÖŞÜçğıöşü€→]/g, ' ');
        rawText = printable.slice(0, 8000);
      }
    } catch {
      rawText = '';
    }
  }
  return parseCompetitorTariffSource({
    rawText,
    filename: file.name,
    persistToWarRoom: true,
  });
}
