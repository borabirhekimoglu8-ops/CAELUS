import JSZip from 'jszip';
import { CaelusPdf, browserFontLoader, type FontLoader, type PdfFonts } from './pdfKit';
import { sha256Hex } from './sha256';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';

/**
 * Liman Ziyareti Dosyası — IMO FAL Sözleşmesi standart formları (FAL 1–7) + özet + acente mektubu + PDA teklifi.
 *
 * - Saf, asenkron üretim: `buildPortCallDossier(input, { fontLoader? })`.
 * - Bilinmeyen alanlar UYDURULMAZ: "Kaptan/acente tarafından doldurulacak" ya da boş satır olarak kalır.
 * - Gemi alanları `input.vessel` (doğrulanmış gemi kaydı) verisinden gelir.
 * - Alan başlıkları IMO FAL Sözleşmesi Standart Formlarından uyarlanmıştır; yetkili makamın
 *   güncel resmî formu esastır.
 */

export const FILL_LATER_TR = 'Kaptan/acente tarafından doldurulacak';

export type DossierVessel = Pick<
  VerifiedImoVessel,
  | 'name'
  | 'imo'
  | 'mmsi'
  | 'flag'
  | 'operator'
  | 'vesselClassLabel'
  | 'grossTonnage'
  | 'loaMeters'
  | 'beamMeters'
  | 'draftMeters'
  | 'paxCapacity'
  | 'carCapacity'
>;

export interface DossierPort {
  name: string;
  unlocode: string;
  country?: string;
}

export interface DossierAgent {
  name: string;
  address?: string;
  phone?: string;
  licenseCode?: string;
}

export interface DossierPdaLine {
  labelTr: string;
  formulaTr: string;
  amountEur: number;
}

export interface PortCallDossierInput {
  now: Date;
  vessel: DossierVessel;
  /** true: gemi seçilmedi, varsayılan sınıf verisi kullanıldı (belgede belirtilir). */
  vesselIsDefault?: boolean;
  direction: 'arrival' | 'departure';
  departurePort: DossierPort;
  arrivalPort: DossierPort;
  /** Yerel (TSİ) tahmini varış: 'YYYY-MM-DDTHH:mm'. */
  etaLocal: string;
  voyageNo?: string;
  masterName?: string;
  callSign?: string;
  netTonnage?: string;
  crewCount?: string;
  passengerCount?: string;
  cargoDescription?: string;
  remarks?: string;
  agent?: DossierAgent | null;
  /** Beklenen doluluk (%) — yalnızca bilgilendirme tahmini. */
  expectedLoadFactorPct: number;
  pda: { lines: readonly DossierPdaLine[]; totalEur: number };
  pdaTariffLabelTr: string;
}

/* -------------------------------------------------------------------------- */
/*  Belge modeli (PDF ve ekran önizlemesi aynı modeli kullanır)               */
/* -------------------------------------------------------------------------- */

export interface DossierField {
  labelTr: string;
  valueText: string;
  /** false: veri yok → "Kaptan/acente tarafından doldurulacak". */
  known: boolean;
}

export type DossierBlock =
  | { kind: 'heading'; text: string }
  | { kind: 'paragraph'; text: string; muted?: boolean; bold?: boolean }
  | { kind: 'fields'; items: DossierField[] }
  | {
      kind: 'table';
      headers: string[];
      rows: string[][];
      widths?: number[];
      numericColumns?: number[];
      fontSize?: number;
      /** true: satırlar bilerek boş bırakılmıştır (elle doldurulacak). */
      blankRows?: boolean;
    };

export interface DossierDoc {
  id: string;
  fileName: string;
  titleTr: string;
  subtitle?: string;
  descriptionTr: string;
  blocks: DossierBlock[];
}

function clean(v: string | undefined | null): string {
  return (v ?? '').trim();
}

function field(labelTr: string, value: string | undefined | null): DossierField {
  const v = clean(value);
  return v ? { labelTr, valueText: v, known: true } : { labelTr, valueText: FILL_LATER_TR, known: false };
}

function known(labelTr: string, value: string): DossierField {
  return { labelTr, valueText: value, known: true };
}

export function fmtLocalDateTime(local: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local ?? '');
  if (!m) return '';
  return `${m[3]}.${m[2]}.${m[1]} ${m[4]}:${m[5]} (TSİ)`;
}

function fmtDate(local: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(local ?? '');
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

const portText = (p: DossierPort) => `${p.name} (${p.unlocode})`;
const eur = (n: number) =>
  `${n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

const blankRows = (cols: number, count: number, firstColNumbered = true): string[][] =>
  Array.from({ length: count }, (_row, i) =>
    Array.from({ length: cols }, (_col, c) => (c === 0 && firstColNumbered ? String(i + 1) : ''))
  );

function signBlock(...roles: string[]): DossierBlock[] {
  return [
    {
      kind: 'table',
      headers: ['Tarih ve imza', 'Ad soyad / unvan', 'Kaşe / mühür'],
      rows: roles.map((r) => [`${r}: `, '', '']),
      widths: [3, 3, 2],
      blankRows: true,
    },
  ];
}

function shipHeader(input: PortCallDossierInput, extra: DossierField[] = []): DossierBlock {
  const v = input.vessel;
  const port = input.direction === 'arrival' ? input.arrivalPort : input.departurePort;
  return {
    kind: 'fields',
    items: [
      known('Gemi adı', v.name),
      known('IMO numarası', v.imo),
      known('Bayrak devleti', v.flag),
      field('Sefer numarası', input.voyageNo),
      known(
        input.direction === 'arrival' ? 'Varış limanı' : 'Kalkış limanı',
        portText(port)
      ),
      ...extra,
    ],
  };
}

const NOTE_BLANK: DossierBlock = {
  kind: 'paragraph',
  muted: true,
  text: `Boş bırakılan alanlar ve satırlar: ${FILL_LATER_TR}. CAELUS bu alanları tahmin etmez.`,
};

function buildFal1(i: PortCallDossierInput): DossierDoc {
  const v = i.vessel;
  const arrival = i.direction === 'arrival';
  const eta = fmtLocalDateTime(i.etaLocal);
  const agentText = i.agent
    ? [i.agent.name, i.agent.address, i.agent.phone].filter(Boolean).join(' · ')
    : '';
  const blocks: DossierBlock[] = [
    {
      kind: 'fields',
      items: [
        known('Yön', arrival ? 'Varış (Arrival)' : 'Kalkış (Departure)'),
        known('1.1 Geminin adı ve tipi', `${v.name} — ${v.vesselClassLabel}`),
        known('1.2 IMO numarası', v.imo),
        field('1.3 Çağrı işareti', i.callSign),
        field('1.4 Sefer numarası', i.voyageNo),
        known('2 Varış / kalkış limanı', portText(arrival ? i.arrivalPort : i.departurePort)),
        eta
          ? known(`3 Varış / kalkış tarihi ve saati`, arrival ? `${eta} — tahmini (ETA)` : eta)
          : field('3 Varış / kalkış tarihi ve saati', ''),
        known('4 Geminin bayrak devleti', v.flag),
        field('5 Kaptanın adı', i.masterName),
        arrival
          ? known('6 Son uğrak limanı', portText(i.departurePort))
          : field('6 Son uğrak limanı', ''),
        arrival
          ? field('6 Sonraki uğrak limanı', '')
          : known('6 Sonraki uğrak limanı', portText(i.arrivalPort)),
        field('7 Tescil belgesi (liman; tarih; numara)', ''),
        field('8 Gemi acentesinin adı ve iletişim bilgisi', agentText),
        known('9 Gros tonaj (GT)', v.grossTonnage.toLocaleString('tr-TR')),
        field('10 Net tonaj (NT)', i.netTonnage),
        known('11 Seferin kısa özeti', `${portText(i.departurePort)} → ${portText(i.arrivalPort)}`),
        field('12 Yükün kısa tanımı', i.cargoDescription),
        field('13 Mürettebat sayısı', i.crewCount),
        field('14 Yolcu sayısı', i.passengerCount),
        known('Bilgi: gemi yolcu kapasitesi (kayıtlı)', `${v.paxCapacity.toLocaleString('tr-TR')} yolcu`),
        field('15 Notlar', i.remarks),
      ],
    },
    { kind: 'heading', text: 'Ekli belgeler (nüsha sayısını belirtin)' },
    {
      kind: 'table',
      headers: ['Belge', 'Nüsha'],
      rows: [
        ['Kargo Beyanı (FAL 2)', ''],
        ['Gemi Malzemeleri Beyanı (FAL 3)', ''],
        ['Mürettebat Listesi (FAL 5)', ''],
        ['Yolcu Listesi (FAL 6)', ''],
        ['Mürettebat Eşyası Beyanı (FAL 4) — yalnızca varışta', ''],
        ['Denizcilik Sağlık Beyanı — yalnızca varışta', ''],
        ['Atık ve artık kabul tesisi ihtiyaçları', ''],
      ],
      widths: [5, 1],
      blankRows: true,
    },
    ...signBlock('Kaptan / yetkili acente / görevli'),
    NOTE_BLANK,
  ];
  return {
    id: 'fal1',
    fileName: '01_FAL1.pdf',
    titleTr: 'FAL 1 — Genel Beyan',
    subtitle: 'IMO FAL Form 1 — General Declaration',
    descriptionTr: 'Genel Beyan (IMO FAL Form 1)',
    blocks,
  };
}

function buildFal2(i: PortCallDossierInput): DossierDoc {
  const v = i.vessel;
  return {
    id: 'fal2',
    fileName: '02_FAL2.pdf',
    titleTr: 'FAL 2 — Kargo Beyanı',
    subtitle: 'IMO FAL Form 2 — Cargo Declaration',
    descriptionTr: 'Kargo Beyanı (IMO FAL Form 2)',
    blocks: [
      shipHeader(i, [
        field('Kaptanın adı', i.masterName),
        field('Yükleme limanı', ''),
        field('Boşaltma limanı', ''),
      ]),
      {
        kind: 'paragraph',
        muted: true,
        text:
          v.carCapacity > 0
            ? `Gemi ${v.carCapacity.toLocaleString('tr-TR')} araç kapasitelidir: taşınan araçlar bu beyana yazılmalıdır.`
            : 'Yük yoksa "YÜK YOK" yazılarak imzalanır.',
      },
      {
        kind: 'table',
        headers: [
          'No',
          'Konşimento / rezervasyon no',
          'İşaret ve numaralar',
          'Paket sayısı ve cinsi; eşya tanımı',
          'Brüt ağırlık (kg)',
          'Ölçü (m³)',
        ],
        rows: blankRows(6, 6),
        widths: [0.6, 2, 1.6, 3, 1.4, 1.2],
        fontSize: 7.5,
        blankRows: true,
      },
      ...signBlock('Kaptan / yetkili acente'),
      NOTE_BLANK,
    ],
  };
}

function buildFal3(i: PortCallDossierInput): DossierDoc {
  return {
    id: 'fal3',
    fileName: '03_FAL3.pdf',
    titleTr: 'FAL 3 — Gemi Malzemeleri Beyanı',
    subtitle: "IMO FAL Form 3 — Ship's Stores Declaration",
    descriptionTr: 'Gemi Malzemeleri Beyanı (IMO FAL Form 3)',
    blocks: [
      shipHeader(i, [
        field('Gemideki kişi sayısı', ''),
        field('Kalış süresi', ''),
      ]),
      {
        kind: 'table',
        headers: ['No', 'Malzemenin adı', 'Miktar', 'Gemideki yeri', 'Makam notu'],
        rows: blankRows(5, 8),
        widths: [0.6, 3.2, 1.3, 2, 1.6],
        blankRows: true,
      },
      ...signBlock('Kaptan'),
      NOTE_BLANK,
    ],
  };
}

function buildFal4(i: PortCallDossierInput): DossierDoc {
  return {
    id: 'fal4',
    fileName: '04_FAL4.pdf',
    titleTr: 'FAL 4 — Mürettebat Eşyası Beyanı',
    subtitle: "IMO FAL Form 4 — Crew's Effects Declaration",
    descriptionTr: 'Mürettebat Eşyası Beyanı (IMO FAL Form 4)',
    blocks: [
      shipHeader(i, [field('Varış tarihi', fmtDate(i.etaLocal))]),
      {
        kind: 'table',
        headers: ['No', 'Soyadı, adı', 'Rütbe / görev', 'Gümrüğe tabi, yasak veya kısıtlı eşyalar'],
        rows: blankRows(4, 8),
        widths: [0.6, 2.6, 1.8, 3.4],
        blankRows: true,
      },
      ...signBlock('Kaptan'),
      NOTE_BLANK,
    ],
  };
}

function buildFal5(i: PortCallDossierInput): DossierDoc {
  return {
    id: 'fal5',
    fileName: '05_FAL5.pdf',
    titleTr: 'FAL 5 — Mürettebat Listesi',
    subtitle: 'IMO FAL Form 5 — Crew List',
    descriptionTr: 'Mürettebat Listesi (IMO FAL Form 5)',
    blocks: [
      shipHeader(i, [
        field('Geldiği liman', i.direction === 'arrival' ? portText(i.departurePort) : ''),
        field('Mürettebat sayısı', i.crewCount),
      ]),
      {
        kind: 'table',
        headers: [
          'No',
          'Soyadı',
          'Adı',
          'Rütbe / görev',
          'Uyruk',
          'Doğum tarihi ve yeri',
          'Kimlik belgesi türü ve no',
        ],
        rows: blankRows(7, 10),
        widths: [0.5, 1.6, 1.4, 1.5, 1, 1.8, 1.9],
        fontSize: 7.5,
        blankRows: true,
      },
      ...signBlock('Kaptan'),
      NOTE_BLANK,
    ],
  };
}

function buildFal6(i: PortCallDossierInput): DossierDoc {
  return {
    id: 'fal6',
    fileName: '06_FAL6.pdf',
    titleTr: 'FAL 6 — Yolcu Listesi',
    subtitle: 'IMO FAL Form 6 — Passenger List',
    descriptionTr: 'Yolcu Listesi (IMO FAL Form 6)',
    blocks: [
      shipHeader(i, [
        field('Yolcu sayısı', i.passengerCount),
        known('Bilgi: gemi yolcu kapasitesi (kayıtlı)', `${i.vessel.paxCapacity.toLocaleString('tr-TR')} yolcu`),
      ]),
      {
        kind: 'table',
        headers: [
          'No',
          'Soyadı, adı',
          'Uyruk',
          'Doğum tarihi ve yeri',
          'Biniş / iniş limanı',
          'Kimlik belgesi türü ve no',
          'Transit',
        ],
        rows: blankRows(7, 10),
        widths: [0.5, 2.2, 1, 1.8, 1.7, 2, 0.8],
        fontSize: 7.5,
        blankRows: true,
      },
      ...signBlock('Kaptan / yetkili acente'),
      NOTE_BLANK,
    ],
  };
}

function buildFal7(i: PortCallDossierInput): DossierDoc {
  return {
    id: 'fal7',
    fileName: '07_FAL7.pdf',
    titleTr: 'FAL 7 — Tehlikeli Madde Manifestosu',
    subtitle: 'IMO FAL Form 7 — Dangerous Goods Manifest',
    descriptionTr: 'Tehlikeli Madde Manifestosu (IMO FAL Form 7)',
    blocks: [
      shipHeader(i, [
        field('Çağrı işareti', i.callSign),
        field('Yükleme limanı', ''),
        field('Boşaltma limanı', ''),
      ]),
      {
        kind: 'paragraph',
        muted: true,
        text: 'Tehlikeli madde yoksa "TEHLİKELİ MADDE YOK" yazılarak imzalanır. Sınıflandırma IMDG Kodu esaslıdır.',
      },
      {
        kind: 'table',
        headers: [
          'No',
          'Rez. / konteyner / araç no',
          'Paket sayısı, cinsi',
          'Doğru nakliye adı',
          'Sınıf',
          'UN no',
          'PG',
          'Ek risk',
          'Parlama °C',
          'Deniz kirl.',
          'Kütle kg',
          'Stiv yeri / EmS',
        ],
        rows: blankRows(12, 6),
        widths: [0.5, 1.5, 1.3, 1.8, 0.7, 0.8, 0.5, 0.8, 0.9, 0.8, 0.9, 1.5],
        fontSize: 6.5,
        blankRows: true,
      },
      ...signBlock('Kaptan', 'Gemi acentesi'),
      NOTE_BLANK,
    ],
  };
}

function buildSummary(i: PortCallDossierInput): DossierDoc {
  const v = i.vessel;
  const expectedPax = Math.round((v.paxCapacity * i.expectedLoadFactorPct) / 100);
  return {
    id: 'summary',
    fileName: '08_Mürettebat_Yolcu_Özeti.pdf',
    titleTr: 'Mürettebat ve Yolcu Özeti',
    subtitle: 'Crew and Passenger Summary',
    descriptionTr: 'Mürettebat ve yolcu özeti',
    blocks: [
      shipHeader(i),
      { kind: 'heading', text: 'Sayılar' },
      {
        kind: 'fields',
        items: [
          known('Gemi yolcu kapasitesi (kayıtlı)', `${v.paxCapacity.toLocaleString('tr-TR')} yolcu`),
          known(
            `Beklenen yolcu (doluluk %${i.expectedLoadFactorPct.toLocaleString('tr-TR')} varsayımıyla tahmin)`,
            `${expectedPax.toLocaleString('tr-TR')} yolcu — tahmindir, beyan değildir`
          ),
          field('Beyan edilen yolcu sayısı', i.passengerCount),
          field('Mürettebat sayısı', i.crewCount),
          known('Araç kapasitesi (kayıtlı)', `${v.carCapacity.toLocaleString('tr-TR')} araç`),
        ],
      },
      { kind: 'heading', text: 'Liste durumu' },
      {
        kind: 'table',
        headers: ['Liste', 'Durum'],
        rows: [
          ['FAL 5 — Mürettebat Listesi', FILL_LATER_TR],
          ['FAL 6 — Yolcu Listesi', FILL_LATER_TR],
        ],
        widths: [3, 4],
      },
      NOTE_BLANK,
    ],
  };
}

function buildLetter(i: PortCallDossierInput): DossierDoc {
  const v = i.vessel;
  const eta = fmtLocalDateTime(i.etaLocal);
  const agentName = clean(i.agent?.name) || '____________________';
  const agentAddr = [i.agent?.address, i.agent?.phone].filter(Boolean).join(' · ');
  const date = fmtDate(i.now.toISOString().replace('Z', '')) || '';
  const port = i.direction === 'arrival' ? i.arrivalPort : i.departurePort;
  const trServices =
    'yanaşma ve rıhtım tahsisi, pilotaj ve römorkör ayarlanması, palamar hizmeti, pasaport / vize ve gümrük işlemlerinin koordinasyonu, atık teslimi ve gerekli ikmaller';
  const enServices =
    'berth allocation, pilotage and towage arrangements, mooring services, coordination of passport / visa and customs formalities, waste delivery and any necessary supplies';
  return {
    id: 'letter',
    fileName: '09_Acente_Atama_Mektubu.pdf',
    titleTr: 'Acente Atama Mektubu',
    subtitle: 'Agent Appointment Letter (Türkçe / English)',
    descriptionTr: 'Acente atama mektubu (TR + EN)',
    blocks: [
      { kind: 'heading', text: 'Türkçe' },
      { kind: 'paragraph', text: `Tarih: ${date}`, muted: true },
      { kind: 'paragraph', text: `Sayın ${agentName}${agentAddr ? ` (${agentAddr})` : ''},`, bold: true },
      {
        kind: 'paragraph',
        text:
          `${v.operator} olarak, IMO ${v.imo} numaralı ${v.name} adlı geminin ${portText(port)} limanındaki ` +
          `${eta ? `${eta} tarihli tahmini ` : ''}uğrağı için sizi gemi acentesi olarak atıyoruz.`,
      },
      {
        kind: 'paragraph',
        text: `Atamanın kapsamı: ${trServices}. Ayrıca liman masraflarına ilişkin proforma (PDA) hesabınızı talep ederiz; ekteki tahmini PDA teklifimiz bilgi amaçlıdır.`,
      },
      {
        kind: 'paragraph',
        text: `Gemi bilgileri: Gros tonaj ${v.grossTonnage.toLocaleString('tr-TR')}, boy ${v.loaMeters.toLocaleString('tr-TR')} m, genişlik ${v.beamMeters.toLocaleString('tr-TR')} m, draft ${v.draftMeters.toLocaleString('tr-TR')} m, bayrak ${v.flag}.`,
      },
      { kind: 'paragraph', text: 'Saygılarımızla,' },
      ...signBlock('Gemi sahibi / işletmeci yetkilisi'),
      { kind: 'heading', text: 'English' },
      { kind: 'paragraph', text: `Date: ${date}`, muted: true },
      { kind: 'paragraph', text: `Dear ${agentName}${agentAddr ? ` (${agentAddr})` : ''},`, bold: true },
      {
        kind: 'paragraph',
        text:
          `On behalf of ${v.operator}, we hereby appoint you as ship's agent for the call of M/V ${v.name} (IMO ${v.imo}) ` +
          `at ${portText(port)}${eta ? `, estimated arrival ${eta}` : ''}.`,
      },
      {
        kind: 'paragraph',
        text: `Scope of appointment: ${enServices}. Please also provide your proforma disbursement account (PDA); the attached estimated PDA is for information only.`,
      },
      {
        kind: 'paragraph',
        text: `Vessel particulars: gross tonnage ${v.grossTonnage.toLocaleString('en-US')}, LOA ${v.loaMeters} m, beam ${v.beamMeters} m, draft ${v.draftMeters} m, flag ${v.flag}.`,
      },
      { kind: 'paragraph', text: 'Yours faithfully,' },
      ...signBlock('Authorised signatory of owner / operator'),
    ],
  };
}

function buildPda(i: PortCallDossierInput): DossierDoc {
  return {
    id: 'pda',
    fileName: '10_PDA_Teklifi.pdf',
    titleTr: 'PDA Teklifi — Tahmini Liman Masrafı',
    subtitle: 'Proforma Disbursement Account (estimate)',
    descriptionTr: 'Proforma liman masrafı (PDA) teklifi',
    blocks: [
      shipHeader(i, [
        known('Gros tonaj (GT)', i.vessel.grossTonnage.toLocaleString('tr-TR')),
      ]),
      {
        kind: 'table',
        headers: ['Kalem', 'Formül (girdilerle)', 'Tutar (€)'],
        rows: [
          ...i.pda.lines.map((l) => [l.labelTr, l.formulaTr, eur(l.amountEur)]),
          ['TOPLAM', 'Kalemlerin toplamı', eur(i.pda.totalEur)],
        ],
        widths: [2.2, 4.4, 1.4],
        numericColumns: [2],
        fontSize: 8,
      },
      { kind: 'paragraph', text: i.pdaTariffLabelTr, bold: true },
      {
        kind: 'paragraph',
        muted: true,
        text: 'Bu belge tahmini (proforma) hesaptır; resmî tarife ve gerçekleşen masraf (FDA) farklı olabilir. Katsayılar liman tarifesine göre güncellenmelidir.',
      },
    ],
  };
}

/** Belge modeli: sırayla FAL 1–7, özet, mektup, PDA. */
export function buildDossierDocuments(input: PortCallDossierInput): DossierDoc[] {
  return [
    buildFal1(input),
    buildFal2(input),
    buildFal3(input),
    buildFal4(input),
    buildFal5(input),
    buildFal6(input),
    buildFal7(input),
    buildSummary(input),
    buildLetter(input),
    buildPda(input),
  ];
}

/* -------------------------------------------------------------------------- */
/*  PDF üretimi                                                               */
/* -------------------------------------------------------------------------- */

function renderDoc(pdf: CaelusPdf, doc: DossierDoc): void {
  pdf.title(doc.titleTr, doc.subtitle);
  for (const b of doc.blocks) {
    switch (b.kind) {
      case 'heading':
        pdf.heading(b.text);
        break;
      case 'paragraph':
        pdf.paragraph(b.text, { muted: b.muted, bold: b.bold });
        break;
      case 'fields':
        pdf.keyValues(b.items.map((f) => ({ labelTr: f.labelTr, valueText: f.valueText })));
        break;
      case 'table':
        pdf.table({
          headers: b.headers,
          rows: b.rows,
          widths: b.widths,
          numericColumns: b.numericColumns,
          fontSize: b.fontSize,
        });
        break;
    }
  }
}

export interface DossierFile {
  name: string;
  bytes: Uint8Array;
}

export interface BuiltPortCallDossier {
  combinedPdf: Uint8Array;
  files: DossierFile[];
  zip: Uint8Array;
  /** ZIP içindeki kök klasör adı. */
  zipFolder: string;
  documents: DossierDoc[];
}

export interface BuildDossierOptions {
  fontLoader?: FontLoader;
}

export const COMBINED_FILE_NAME = '00_Tam_Dosya.pdf';
export const MANIFEST_FILE_NAME = 'MANIFEST.json';

function safeSegment(s: string): string {
  return s.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '');
}

export function dossierZipFolderName(input: PortCallDossierInput): string {
  const d = input.now.toISOString().slice(0, 10).replace(/-/g, '');
  return `CAELUS_Liman_Dosyasi_${safeSegment(input.vessel.name)}_${d}`;
}

export async function buildPortCallDossier(
  input: PortCallDossierInput,
  opts: BuildDossierOptions = {}
): Promise<BuiltPortCallDossier> {
  const fonts: PdfFonts = await (opts.fontLoader ?? browserFontLoader)();
  const documents = buildDossierDocuments(input);
  const footerTr = 'CAELUS OS · Liman Ziyareti Dosyası — taslak, imzasız';

  // Tek PDF: kapak + içindekiler, sonra her belge yeni sayfada.
  const combined = await CaelusPdf.create({
    titleTr: `Liman Ziyareti Dosyası — ${input.vessel.name}`,
    fonts,
    now: input.now,
    footerTr,
  });
  combined.title(
    'Liman Ziyareti Dosyası',
    `${input.vessel.name} · IMO ${input.vessel.imo} · ${portText(input.departurePort)} → ${portText(input.arrivalPort)}`
  );
  combined.keyValues([
    { labelTr: 'Gemi', valueText: `${input.vessel.name} (IMO ${input.vessel.imo}, bayrak ${input.vessel.flag})` },
    {
      labelTr: 'Tahmini varış (ETA)',
      valueText: fmtLocalDateTime(input.etaLocal) || FILL_LATER_TR,
    },
    ...(input.vesselIsDefault
      ? [{ labelTr: 'Gemi verisi', valueText: 'Gemi seçilmedi — varsayılan İDO EGE sınıfı kayıtlı verisi kullanıldı' }]
      : []),
  ]);
  combined.heading('İçindekiler');
  combined.table({
    headers: ['No', 'Belge', 'Dosya adı (ZIP)'],
    rows: documents.map((d, idx) => [String(idx + 1), d.titleTr, d.fileName]),
    widths: [0.6, 4, 3.4],
  });
  combined.paragraph(
    `Alan başlıkları IMO FAL Sözleşmesi Standart Formlarından uyarlanmıştır; yetkili makamın güncel resmî formu esastır. ${FILL_LATER_TR} alanlar CAELUS tarafından tahmin edilmez.`,
    { muted: true }
  );
  for (const d of documents) {
    combined.newPage();
    renderDoc(combined, d);
  }
  const combinedPdf = await combined.save();

  // Tekil PDF'ler
  const files: DossierFile[] = [{ name: COMBINED_FILE_NAME, bytes: combinedPdf }];
  for (const d of documents) {
    const pdf = await CaelusPdf.create({ titleTr: d.titleTr, fonts, now: input.now, footerTr });
    renderDoc(pdf, d);
    files.push({ name: d.fileName, bytes: await pdf.save() });
  }

  const encoder = new TextEncoder();
  const manifest = {
    generator: 'CAELUS OS',
    generatedAtIso: input.now.toISOString(),
    vessel: { name: input.vessel.name, imo: input.vessel.imo, flag: input.vessel.flag },
    vesselIsDefault: Boolean(input.vesselIsDefault),
    voyage: {
      direction: input.direction,
      departurePort: portText(input.departurePort),
      arrivalPort: portText(input.arrivalPort),
      etaLocal: input.etaLocal,
    },
    blankFieldPolicy: `${FILL_LATER_TR}. Gemi, yolcu ve mürettebat verisi uydurulmaz.`,
    files: [
      {
        name: COMBINED_FILE_NAME,
        descriptionTr: 'Tüm belgeler tek PDF',
        bytes: combinedPdf.byteLength,
        sha256: sha256Hex(combinedPdf),
      },
      ...documents.map((d, idx) => ({
        name: d.fileName,
        descriptionTr: d.descriptionTr,
        bytes: files[idx + 1].bytes.byteLength,
        sha256: sha256Hex(files[idx + 1].bytes),
      })),
    ],
  };
  files.push({
    name: MANIFEST_FILE_NAME,
    bytes: encoder.encode(JSON.stringify(manifest, null, 2)),
  });

  const zipFolder = dossierZipFolderName(input);
  const zip = new JSZip();
  const folder = zip.folder(zipFolder) as JSZip;
  for (const f of files) {
    folder.file(f.name, f.bytes, { date: input.now, createFolders: false });
  }
  const zipBytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });

  return { combinedPdf, files, zip: zipBytes, zipFolder, documents };
}
