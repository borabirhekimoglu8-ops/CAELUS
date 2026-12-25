/**
 * Port-call Notary PDF & canonical JSON exports (Phase 6.6).
 *
 * - JSON export preserves exact RFC 8785 canonical JSON bytes so a sealed file exported from the
 *   UI verifies byte-for-byte in `checkSealedFile` on any device without an account.
 * - PDF export uses `CaelusPdf` (original flat `caelus-logo.svg` emblem + embedded DejaVuSans Unicode
 *   fonts) and prints the mandatory integrity & legal limit statements on page 1.
 * - Confidential charter-party clause prose is omitted from PDF exports by default (only clause
 *   numbers are cited) unless `includeClauseText: true` is explicitly passed by the company.
 */
import { canonicalizeRfc8785Jcs, computeJcsSha256 } from '../../core/rfc8785Jcs';
import { CaelusPdf, type FontLoader } from '../../exports/pdfKit';
import { recheckCalculation } from './record';
import { NOTARY_SEAL_SCHEMA_ID, type LaytimeCalculation, type NotaryRecord, type SealedNotaryFile } from './schema';
import { formatPortWallTime, formatUtcOffsetLabel } from './splitTimeline';

export type NotaryExportLocale = 'tr' | 'en' | 'el' | 'fr';

interface ExportLabels {
  readonly title: string;
  readonly subtitleSealed: string;
  readonly subtitleDraft: string;
  readonly footer: string;
  readonly limitHeading: string;
  readonly integrityLimit: string;
  readonly legalLimit: string;
  readonly privacyNote: string;
  readonly sealHeading: string;
  readonly laytimeHeading: string;
  readonly differencesHeading: string;
  readonly eventsHeading: string;
  readonly clausesHeading: string;
  readonly unsealedDraft: string;
  readonly unknown: string;
  readonly none: string;
  readonly reproduced: string;
  readonly differs: string;
  readonly noEvents: string;
  readonly clocksAgree: string;
  readonly fields: {
    readonly vessel: string;
    readonly imoMmsi: string;
    readonly port: string;
    readonly timeZone: string;
    readonly sealState: string;
    readonly recordSha256: string;
    readonly keyId: string;
    readonly sealedAt: string;
    readonly corrects: string;
    readonly mathCheck: string;
    readonly ownerNet: string;
    readonly chartererNet: string;
    readonly difference: string;
    readonly partsAt: string;
    readonly ownerDemurrage: string;
    readonly chartererDemurrage: string;
  };
  readonly diffCols: readonly [string, string, string, string, string];
  readonly eventCols: readonly [string, string, string, string, string];
}

const EXPORT_LABELS: Record<NotaryExportLocale, ExportLabels> = {
  tr: {
    title: 'CAELUS Deniz Noteri — Liman Uğrak Kaydı',
    subtitleSealed: 'RFC 8785 + SHA-256 + Ed25519 Mühürlü Kayıt Özeti',
    subtitleDraft: 'Mühürsüz Taslak Kayıt (İmzalanmamış)',
    footer: 'CAELUS Deniz Noteri · Şirkete özel gizli kayıt · Hukuki tavsiye veya hakem kararı değildir',
    limitHeading: 'Bütünlük ve Hukuki Sınır Beyanı',
    integrityLimit:
      'Mühür yalnızca bu kaydın mühürlendiği andan sonra tek bir bayt bile değişmediğini kanıtlar; AIS yayınlarının, hava modelinin, olay tutanağının (SOF) veya girilen bilginin kaynağında doğru olduğunu kanıtlamaz.',
    legalLimit:
      'İki taraflı starya, sürastarya ve dispeç hesabı tarafların beyan ettiği okumalardan türetilen deterministik aritmetiktir; hukuki mütalaa, resmi devlet noterliği işlemi veya hakem kararı değildir.',
    privacyNote: 'Gizlilik: Olay tutanağı ve çarter parti metinleri şirkete özeldir; madde metinleri varsayılan özette basılmaz.',
    sealHeading: 'Gemi, Liman ve Mühür Künyesi',
    laytimeHeading: 'İki Taraflı Starya / Sürastarya Özeti',
    differencesHeading: 'Saatlerin Ayrıldığı Dakikalar ve Dayanak Maddeler',
    eventsHeading: 'Zaman Çizelgesi ve Kayıt Boşlukları',
    clausesHeading: ' Kayıtlı Sözleşme Maddeleri (Şirkete Özel)',
    unsealedDraft: 'Mühürlenmemiş taslak',
    unknown: 'bilinmiyor',
    none: 'yok',
    reproduced: 'Girdilerden birebir doğrulandı',
    differs: 'Kayıtlı tutar girdilerle uyuşmuyor',
    noEvents: 'Kayıtlı zaman çizelgesi olayı yok.',
    clocksAgree: 'Armatör ve kiracı saatleri tüm liman uğrağı boyunca aynı dakikaları saydı.',
    fields: {
      vessel: 'Gemi',
      imoMmsi: 'IMO / MMSI',
      port: 'Liman',
      timeZone: 'Saat dilimi',
      sealState: 'Mühür durumu',
      recordSha256: 'Kayıt SHA-256',
      keyId: 'Anahtar kimliği',
      sealedAt: 'Mühür zamanı (UTC)',
      corrects: 'Düzeltilen kayıt SHA-256',
      mathCheck: 'Hesap tekrar kontrolü',
      ownerNet: 'Armatör net alacak/borç',
      chartererNet: 'Kiracı net alacak/borç',
      difference: 'Taraflar arası fark',
      partsAt: 'Saatlerin ayrıldığı ilk dakika',
      ownerDemurrage: 'Armatör sürastarya süresi',
      chartererDemurrage: 'Kiracı sürastarya süresi',
    },
    diffCols: ['Başlangıç (UTC)', 'Bitiş (UTC)', 'Dakika', 'Armatör Saati', 'Kiracı Saati'],
    eventCols: ['UTC Zamanı', 'Liman Saati', 'Olay Kodu', 'Kaynak', 'Güven'],
  },
  en: {
    title: 'CAELUS Port-call Notary — Port-call Record',
    subtitleSealed: 'RFC 8785 + SHA-256 + Ed25519 Sealed Record Summary',
    subtitleDraft: 'Unsealed Draft Record (Unsigned)',
    footer: 'CAELUS Port-call Notary · Company-confidential · Not legal advice or an arbitral award',
    limitHeading: 'Integrity and Legal Limit Statement',
    integrityLimit:
      'The cryptographic seal proves only that this record has not changed by a single byte since it was sealed. It does not prove that any AIS feed, weather model, Statement of Facts or manual entry was truthful or accurate at the source.',
    legalLimit:
      'Two-sided laytime, demurrage and despatch calculations are deterministic arithmetic from each side’s stated reading. They are not legal advice, an official public-notary act or an arbitral award.',
    privacyNote: 'Confidentiality: Statements of Facts and charter parties are confidential to the company; full clause prose is omitted by default.',
    sealHeading: 'Vessel, Port and Seal Identity',
    laytimeHeading: 'Two-Sided Laytime Summary',
    differencesHeading: 'Disagreement Windows and Cited Clauses',
    eventsHeading: 'Port-call Timeline and Unrecorded Gaps',
    clausesHeading: 'Recorded Charter Clauses (Company-Confidential)',
    unsealedDraft: 'Unsealed draft',
    unknown: 'unknown',
    none: 'none',
    reproduced: 'Reproduced identically from inputs',
    differs: 'Stored calculation differs from inputs',
    noEvents: 'No timeline events recorded.',
    clocksAgree: 'Owner and charterer clocks counted the exact same minutes across the port call.',
    fields: {
      vessel: 'Vessel',
      imoMmsi: 'IMO / MMSI',
      port: 'Port',
      timeZone: 'Time zone',
      sealState: 'Seal status',
      recordSha256: 'Record SHA-256',
      keyId: 'Signing key ID',
      sealedAt: 'Sealed at (UTC)',
      corrects: 'Corrects record SHA-256',
      mathCheck: 'Calculation check',
      ownerNet: 'Owner reading net',
      chartererNet: 'Charterer reading net',
      difference: 'Net difference',
      partsAt: 'Clocks part at (UTC)',
      ownerDemurrage: 'Owner demurrage',
      chartererDemurrage: 'Charterer demurrage',
    },
    diffCols: ['From (UTC)', 'To (UTC)', 'Minutes', 'Owner Clock', 'Charterer Clock'],
    eventCols: ['UTC Time', 'Port Time', 'Event Code', 'Source', 'Confidence'],
  },
  el: {
    title: 'Ναυτικός Συμβολαιογράφος CAELUS — Αρχείο Προσέγγισης Λιμένα',
    subtitleSealed: 'Σφραγισμένο Αρχείο RFC 8785 + SHA-256 + Ed25519',
    subtitleDraft: 'Ασφράγιστο Προσχέδιο (Χωρίς Υπογραφή)',
    footer: 'CAELUS Port-call Notary · Εμπιστευτικό εταιρείας · Δεν αποτελεί νομική συμβουλή ή διαιτητική απόφαση',
    limitHeading: 'Δήλωση Ακεραιότητας και Νομικών Ορίων',
    integrityLimit:
      'Η κρυπτογραφική σφραγίδα αποδεικνύει μόνο ότι το αρχείο δεν αλλοιώθηκε μετά τη σφράγιση. Δεν αποδεικνύει την ακρίβεια της αρχικής πηγής AIS, καιρού ή SOF.',
    legalLimit:
      'Ο υπολογισμός σταλιών και υπερημεριών είναι ντετερμινιστική αριθμητική από τις δηλωμένες αναγνώσεις των μερών· δεν αποτελεί νομική συμβουλή ή διαιτητική απόφαση.',
    privacyNote: 'Εμπιστευτικότητα: Τα έγγραφα SOF και ναυλοσύμφωνα είναι αυστηρά εμπιστευτικά· το πλήρες κείμενο ρητρών παραλείπεται από προεπιλογή.',
    sealHeading: 'Στοιχεία Πλοίου, Λιμένα και Σφραγίδας',
    laytimeHeading: 'Σύνοψη Διμερούς Υπολογισμού Σταλιών',
    differencesHeading: 'Διαστήματα Διαφωνίας Ρολογιών και Ρήτρες',
    eventsHeading: 'Χρονολόγιο και Κενά Καταγραφής',
    clausesHeading: 'Καταγεγραμμένες Ρήτρες (Εμπιστευτικό)',
    unsealedDraft: 'Ασφράγιστο προσχέδιο',
    unknown: 'άγνωστο',
    none: 'κανένα',
    reproduced: 'Επαληθεύτηκε από τα δεδομένα εισόδου',
    differs: 'Διαφέρει από τα δεδομένα εισόδου',
    noEvents: 'Δεν καταγράφηκαν συμβάντα χρονολογίου.',
    clocksAgree: 'Τα ρολόγια πλοιοκτήτη και ναυλωτή συμφωνούν σε κάθε λεπτό.',
    fields: {
      vessel: 'Πλοίο',
      imoMmsi: 'IMO / MMSI',
      port: 'Λιμένας',
      timeZone: 'Ζώνη ώρας',
      sealState: 'Κατάσταση σφραγίδας',
      recordSha256: 'SHA-256 αρχείου',
      keyId: 'Αναγνωριστικό κλειδιού',
      sealedAt: 'Ώρα σφράγισης (UTC)',
      corrects: 'Διορθώνει SHA-256',
      mathCheck: 'Έλεγχος υπολογισμού',
      ownerNet: 'Καθαρό ποσό πλοιοκτήτη',
      chartererNet: 'Καθαρό ποσό ναυλωτή',
      difference: 'Διαφορά μερών',
      partsAt: 'Πρώτο λεπτό διαφωνίας',
      ownerDemurrage: 'Υπερημερία πλοιοκτήτη',
      chartererDemurrage: 'Υπερημερία ναυλωτή',
    },
    diffCols: ['Από (UTC)', 'Έως (UTC)', 'Λεπτά', 'Ρολόι Πλοιοκτήτη', 'Ρολόι Ναυλωτή'],
    eventCols: ['Ώρα UTC', 'Ώρα Λιμένα', 'Κωδικός', 'Πηγή', 'Βεβαιότητα'],
  },
  fr: {
    title: 'Notaire d’escale CAELUS — Dossier d’escale',
    subtitleSealed: 'Dossier scellé RFC 8785 + SHA-256 + Ed25519',
    subtitleDraft: 'Brouillon non scellé (non signé)',
    footer: 'CAELUS Port-call Notary · Confidentiel entreprise · Ni avis juridique ni sentence arbitrale',
    limitHeading: 'Déclaration d’intégrité et de limites juridiques',
    integrityLimit:
      'Le sceau cryptographique prouve uniquement que ce dossier n’a pas changé d’un seul octet depuis son scellement. Il ne prouve pas l’exactitude initiale d’un flux AIS, modèle météo ou SOF.',
    legalLimit:
      'Le calcul bilatéral des staries et surestaries est une arithmétique déterministe issue des lectures déclarées ; ce n’est ni un avis juridique, ni un acte notarié d’État, ni une sentence arbitrale.',
    privacyNote: 'Confidentialité : les SOF et chartes-parties sont confidentiels ; le texte intégral des clauses est omis par défaut.',
    sealHeading: 'Identité du navire, du port et du sceau',
    laytimeHeading: 'Synthèse bilatérale des staries',
    differencesHeading: 'Périodes de divergence et clauses invoquées',
    eventsHeading: 'Chronologie d’escale et lacunes de données',
    clausesHeading: 'Clauses enregistrées (Confidentiel)',
    unsealedDraft: 'Brouillon non scellé',
    unknown: 'inconnu',
    none: 'aucun',
    reproduced: 'Reproduit à l’identique depuis les entrées',
    differs: 'Diffère du recalcul des entrées',
    noEvents: 'Aucun événement chronologique enregistré.',
    clocksAgree: 'Les horloges armateur et affréteur concordent à chaque minute.',
    fields: {
      vessel: 'Navire',
      imoMmsi: 'IMO / MMSI',
      port: 'Port',
      timeZone: 'Fuseau horaire',
      sealState: 'État du sceau',
      recordSha256: 'SHA-256 du dossier',
      keyId: 'Identifiant de clé',
      sealedAt: 'Scellé le (UTC)',
      corrects: 'Corrige le SHA-256',
      mathCheck: 'Vérification du calcul',
      ownerNet: 'Montant net armateur',
      chartererNet: 'Montant net affréteur',
      difference: 'Écart net',
      partsAt: 'Divergence dès (UTC)',
      ownerDemurrage: 'Surestaries armateur',
      chartererDemurrage: 'Surestaries affréteur',
    },
    diffCols: ['De (UTC)', 'À (UTC)', 'Minutes', 'Horloge Armateur', 'Horloge Affréteur'],
    eventCols: ['Heure UTC', 'Heure Port', 'Code', 'Source', 'Confiance'],
  },
};

function isSealedFile(target: SealedNotaryFile | NotaryRecord): target is SealedNotaryFile {
  return target.schema === NOTARY_SEAL_SCHEMA_ID;
}

function formatMoney(cents: number | null | undefined, currency: string, unknownLabel: string): string {
  if (cents === null || cents === undefined) return unknownLabel;
  const sign = cents < 0 ? '-' : '';
  const abs = (Math.abs(cents) / 100).toFixed(2);
  return `${sign}${currency} ${abs}`;
}

function formatDurationMin(minutes: number | null | undefined, unknownLabel: string): string {
  if (minutes === null || minutes === undefined) return unknownLabel;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${String(m).padStart(2, '0')}m (${minutes} min)`;
}

function formatClockCell(
  side: NonNullable<LaytimeCalculation['comparison']>['differences'][number]['owner'],
  clauseMap: ReadonlyMap<string, string>,
): string {
  if (!side.cause) return side.clock;
  const clauseLabel = side.cause.clause_id ? ` [ Cl. ${clauseMap.get(side.cause.clause_id) ?? side.cause.clause_id} ]` : '';
  const detail = side.cause.interruption_id ? `${side.cause.kind}:${side.cause.interruption_id}` : side.cause.kind;
  return `${side.clock} (${detail}${clauseLabel})`;
}

export interface NotaryJsonExport {
  readonly filename: string;
  readonly jsonText: string;
  readonly bytes: Uint8Array;
  readonly recordSha256: string;
  readonly isSealed: boolean;
}

/**
 * Produces exact RFC 8785 canonical JSON. For a `SealedNotaryFile`, `bytes` is byte-identical
 * to what `sealRecord` signed, so `checkSealedFile(bytes, keys)` returns `status: 'valid'`.
 */
export function exportNotaryJson(target: SealedNotaryFile | NotaryRecord): NotaryJsonExport {
  const sealed = isSealedFile(target);
  const record = sealed ? target.record : target;
  const recordSha256 = sealed ? target.seal.record_sha256 : computeJcsSha256(record).sha256Hex;
  const jsonText = canonicalizeRfc8785Jcs(target);
  const bytes = new TextEncoder().encode(jsonText);
  const prefix = sealed ? 'caelus-seal' : 'caelus-notary-draft';
  return {
    filename: `${prefix}-${recordSha256.slice(0, 12)}.json`,
    jsonText,
    bytes,
    recordSha256,
    isSealed: sealed,
  };
}

export interface NotaryPdfExportOptions {
  readonly locale?: NotaryExportLocale;
  readonly fontLoader?: FontLoader;
  readonly now?: Date;
  /** Default false: omits confidential raw charter-party clause text, citing clause numbers only. */
  readonly includeClauseText?: boolean;
}

export async function exportNotaryPdf(
  target: SealedNotaryFile | NotaryRecord,
  opts: NotaryPdfExportOptions = {},
): Promise<{ filename: string; bytes: Uint8Array; pageCount: number }> {
  const locale = opts.locale ?? 'en';
  const L = EXPORT_LABELS[locale] ?? EXPORT_LABELS.en;
  const sealed = isSealedFile(target);
  const record = sealed ? target.record : target;
  const recordSha256 = sealed ? target.seal.record_sha256 : computeJcsSha256(record).sha256Hex;
  const calcStatus = recheckCalculation(record);
  const stampDate = opts.now ?? (sealed ? new Date(target.seal.sealed_at_utc) : new Date());

  const pdf = await CaelusPdf.create({
    titleTr: L.title,
    subtitleTr: sealed ? L.subtitleSealed : L.subtitleDraft,
    footerTr: L.footer,
    fontLoader: opts.fontLoader,
    now: stampDate,
  });

  pdf.title(L.title, sealed ? L.subtitleSealed : L.subtitleDraft);

  pdf.heading(L.limitHeading);
  pdf.paragraph(L.integrityLimit, { bold: true, size: 9.5 });
  pdf.paragraph(L.legalLimit, { size: 9.5 });
  pdf.paragraph(L.privacyNote, { muted: true, size: 8.5 });

  pdf.heading(L.sealHeading);
  const imoPart = record.vessel.imo ? `IMO ${record.vessel.imo}` : L.unknown;
  const mmsiPart = record.vessel.mmsi ? `MMSI ${record.vessel.mmsi}` : L.unknown;
  const portCode = record.port.unlocode ? ` (${record.port.unlocode})` : '';
  pdf.keyValues([
    { labelTr: L.fields.vessel, valueText: record.vessel.name },
    { labelTr: L.fields.imoMmsi, valueText: `${imoPart} / ${mmsiPart}` },
    { labelTr: L.fields.port, valueText: `${record.port.name}${portCode}` },
    { labelTr: L.fields.timeZone, valueText: record.port.time_zone },
    {
      labelTr: L.fields.sealState,
      valueText: sealed ? `${target.seal.algorithm} · ${target.seal.canonicalization}` : L.unsealedDraft,
    },
    { labelTr: L.fields.recordSha256, valueText: recordSha256 },
    { labelTr: L.fields.keyId, valueText: sealed ? target.seal.key_id : L.none },
    { labelTr: L.fields.sealedAt, valueText: sealed ? target.seal.sealed_at_utc : L.none },
    { labelTr: L.fields.corrects, valueText: record.corrects_sha256 ?? L.none },
    {
      labelTr: L.fields.mathCheck,
      valueText: calcStatus === 'reproduced' ? L.reproduced : calcStatus === 'differs' ? L.differs : L.none,
    },
  ]);

  if (record.laytime) {
    const { case: c, calculation } = record.laytime;
    const clauseMap = new Map(c.clauses.map((cl) => [cl.id, cl.number]));
    pdf.heading(`${L.laytimeHeading} (${c.operation.toUpperCase()} · ${formatUtcOffsetLabel(c.utc_offset_minutes)})`);
    pdf.kpis([
      {
        labelTr: L.fields.ownerNet,
        valueText: formatMoney(calculation.owner?.net_to_owner_cents, c.currency, L.unknown),
      },
      {
        labelTr: L.fields.chartererNet,
        valueText: formatMoney(calculation.charterer?.net_to_owner_cents, c.currency, L.unknown),
      },
      {
        labelTr: L.fields.difference,
        valueText: formatMoney(calculation.comparison?.difference_cents, c.currency, L.unknown),
      },
    ]);
    pdf.keyValues([
      { labelTr: L.fields.partsAt, valueText: calculation.comparison?.parts_at_utc ?? L.none },
      { labelTr: L.fields.ownerDemurrage, valueText: formatDurationMin(calculation.owner?.demurrage_minutes, L.unknown) },
      {
        labelTr: L.fields.chartererDemurrage,
        valueText: formatDurationMin(calculation.charterer?.demurrage_minutes, L.unknown),
      },
    ]);

    pdf.heading(L.differencesHeading);
    const diffs = calculation.comparison?.differences ?? [];
    if (diffs.length === 0) {
      pdf.paragraph(L.clocksAgree, { size: 9.5 });
    } else {
      pdf.table({
        headers: L.diffCols,
        widths: [0.22, 0.22, 0.1, 0.23, 0.23],
        numericColumns: [2],
        rows: diffs.map((d) => [
          d.from_utc.slice(0, 16).replace('T', ' '),
          d.to_utc.slice(0, 16).replace('T', ' '),
          String(d.minutes),
          formatClockCell(d.owner, clauseMap),
          formatClockCell(d.charterer, clauseMap),
        ]),
      });
    }

    if (opts.includeClauseText && c.clauses.length > 0) {
      pdf.heading(L.clausesHeading);
      for (const cl of c.clauses) {
        pdf.paragraph(`Clause ${cl.number}: ${cl.text}`, { size: 8.5 });
      }
    }
  }

  pdf.heading(L.eventsHeading);
  if (record.events.length === 0) {
    pdf.paragraph(L.noEvents, { size: 9.5 });
  } else {
    pdf.table({
      headers: L.eventCols,
      widths: [0.24, 0.22, 0.22, 0.18, 0.14],
      rows: record.events.slice(0, 200).map((ev) => {
        const utcRange = ev.end_utc
          ? `${ev.at_utc.slice(0, 16).replace('T', ' ')} -> ${ev.end_utc.slice(11, 16)}`
          : ev.at_utc.slice(0, 16).replace('T', ' ');
        const portWall = `${formatPortWallTime(ev.at_utc, ev.utc_offset_minutes)} (${formatUtcOffsetLabel(ev.utc_offset_minutes)})`;
        const src =
          ev.source.kind === 'document'
            ? `doc:${ev.source.title}`
            : ev.source.kind === 'manual'
              ? `manual:${ev.source.entered_by}`
              : `${ev.source.kind}:${ev.source.provider}`;
        return [utcRange, portWall, ev.code, src, ev.confidence];
      }),
    });
  }

  const bytes = await pdf.save();
  const prefix = sealed ? 'caelus-seal' : 'caelus-notary-draft';
  return {
    filename: `${prefix}-${recordSha256.slice(0, 12)}.pdf`,
    bytes,
    pageCount: pdf.pageCount,
  };
}
