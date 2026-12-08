import JSZip from 'jszip';
import { CaelusPdf, browserFontLoader, type FontLoader, type PdfFonts } from './pdfKit';
import { sha256Hex } from './sha256';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import { getActiveIntlLocale, getActiveLocale, pickLocaleText } from '../i18n/activeLocale';

/**
 * Port Call Dossier — IMO FAL Convention standard forms (FAL 1–7) + summary + agent letter + PDA estimate.
 *
 * - Pure asynchronous generation: `buildPortCallDossier(input, { fontLoader? })`.
 * - Unknown fields are NEVER fabricated: marked "To be completed by Master/Agent" or left blank.
 * - Vessel particulars are sourced from `input.vessel` (verified vessel record).
 * - Field headings follow IMO FAL Convention standard forms; the current official authority form governs.
 */

export const FILL_LATER_TR = 'To be completed by Master/Agent';

const fillLaterText = (): string =>
  pickLocaleText({
    tr: 'Kaptan/acente tarafından doldurulacak',
    en: FILL_LATER_TR,
    el: 'Προς συμπλήρωση από Πλοίαρχο/Πράκτορα',
    fr: 'À compléter par le Commandant/Agent',
  });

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
  /** true: no vessel selected, default class particulars used (noted in document). */
  vesselIsDefault?: boolean;
  direction: 'arrival' | 'departure';
  departurePort: DossierPort;
  arrivalPort: DossierPort;
  /** Local estimated arrival: 'YYYY-MM-DDTHH:mm'. */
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
  /** Expected load factor (%) — informational estimate only. */
  expectedLoadFactorPct: number;
  pda: { lines: readonly DossierPdaLine[]; totalEur: number };
  pdaTariffLabelTr: string;
}

/* -------------------------------------------------------------------------- */
/*  Document model (shared by PDF generation and on-screen preview)           */
/* -------------------------------------------------------------------------- */

export interface DossierField {
  labelTr: string;
  valueText: string;
  /** false: missing data → filled with `fillLaterText()`. */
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
      /** true: rows intentionally left blank for manual completion. */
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
  return v ? { labelTr, valueText: v, known: true } : { labelTr, valueText: fillLaterText(), known: false };
}

function known(labelTr: string, value: string): DossierField {
  return { labelTr, valueText: value, known: true };
}

export function fmtLocalDateTime(local: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local ?? '');
  if (!m) return '';
  const tz = pickLocaleText({ tr: 'TSİ', en: 'Local', el: 'Τοπική', fr: 'Locale' });
  return `${m[3]}.${m[2]}.${m[1]} ${m[4]}:${m[5]} (${tz})`;
}

function fmtDate(local: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(local ?? '');
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

const portText = (p: DossierPort) => `${p.name} (${p.unlocode})`;
const fmtNum = (n: number) => n.toLocaleString(getActiveIntlLocale());
const eur = (n: number) =>
  `${n.toLocaleString(getActiveIntlLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

const blankRows = (cols: number, count: number, firstColNumbered = true): string[][] =>
  Array.from({ length: count }, (_row, i) =>
    Array.from({ length: cols }, (_col, c) => (c === 0 && firstColNumbered ? String(i + 1) : ''))
  );

function signBlock(...roles: string[]): DossierBlock[] {
  return [
    {
      kind: 'table',
      headers: pickLocaleText({
        tr: ['Tarih ve imza', 'Ad soyad / unvan', 'Kaşe / mühür'],
        en: ['Date & signature', 'Full name / rank', 'Stamp / seal'],
      }),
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
      known(pickLocaleText({ tr: 'Gemi adı', en: 'Name of ship' }), v.name),
      known(pickLocaleText({ tr: 'IMO numarası', en: 'IMO number' }), v.imo),
      known(pickLocaleText({ tr: 'Bayrak devleti', en: 'Flag State' }), v.flag),
      field(pickLocaleText({ tr: 'Sefer numarası', en: 'Voyage number' }), input.voyageNo),
      known(
        input.direction === 'arrival'
          ? pickLocaleText({ tr: 'Varış limanı', en: 'Port of arrival' })
          : pickLocaleText({ tr: 'Kalkış limanı', en: 'Port of departure' }),
        portText(port)
      ),
      ...extra,
    ],
  };
}

function noteBlank(): DossierBlock {
  return {
    kind: 'paragraph',
    muted: true,
    text: pickLocaleText({
      tr: `Boş bırakılan alanlar ve satırlar: ${fillLaterText()}. CAELUS bu alanları tahmin etmez.`,
      en: `Blank fields and rows: ${fillLaterText()}. CAELUS does not fabricate or estimate missing declaration entries.`,
    }),
  };
}

function buildFal1(i: PortCallDossierInput): DossierDoc {
  const v = i.vessel;
  const arrival = i.direction === 'arrival';
  const eta = fmtLocalDateTime(i.etaLocal);
  const agentText = i.agent
    ? [i.agent.name, i.agent.address, i.agent.phone].filter(Boolean).join(' · ')
    : '';
  const paxUnit = pickLocaleText({ tr: 'yolcu', en: 'passengers' });
  const blocks: DossierBlock[] = [
    {
      kind: 'fields',
      items: [
        known(
          pickLocaleText({ tr: 'Yön', en: 'Direction' }),
          arrival
            ? pickLocaleText({ tr: 'Varış (Arrival)', en: 'Arrival' })
            : pickLocaleText({ tr: 'Kalkış (Departure)', en: 'Departure' })
        ),
        known(
          pickLocaleText({ tr: '1.1 Geminin adı ve tipi', en: '1.1 Name and type of ship' }),
          `${v.name} — ${v.vesselClassLabel}`
        ),
        known(pickLocaleText({ tr: '1.2 IMO numarası', en: '1.2 IMO number' }), v.imo),
        field(pickLocaleText({ tr: '1.3 Çağrı işareti', en: '1.3 Call sign' }), i.callSign),
        field(pickLocaleText({ tr: '1.4 Sefer numarası', en: '1.4 Voyage number' }), i.voyageNo),
        known(
          pickLocaleText({ tr: '2 Varış / kalkış limanı', en: '2 Port of arrival / departure' }),
          portText(arrival ? i.arrivalPort : i.departurePort)
        ),
        eta
          ? known(
              pickLocaleText({ tr: '3 Varış / kalkış tarihi ve saati', en: '3 Date and time of arrival / departure' }),
              arrival
                ? pickLocaleText({ tr: `${eta} — tahmini (ETA)`, en: `${eta} — estimated (ETA)` })
                : eta
            )
          : field(
              pickLocaleText({ tr: '3 Varış / kalkış tarihi ve saati', en: '3 Date and time of arrival / departure' }),
              ''
            ),
        known(pickLocaleText({ tr: '4 Geminin bayrak devleti', en: '4 Flag State of ship' }), v.flag),
        field(pickLocaleText({ tr: '5 Kaptanın adı', en: '5 Name of Master' }), i.masterName),
        arrival
          ? known(pickLocaleText({ tr: '6 Son uğrak limanı', en: '6 Last port of call' }), portText(i.departurePort))
          : field(pickLocaleText({ tr: '6 Son uğrak limanı', en: '6 Last port of call' }), ''),
        arrival
          ? field(pickLocaleText({ tr: '6 Sonraki uğrak limanı', en: '6 Next port of call' }), '')
          : known(pickLocaleText({ tr: '6 Sonraki uğrak limanı', en: '6 Next port of call' }), portText(i.arrivalPort)),
        field(
          pickLocaleText({
            tr: '7 Tescil belgesi (liman; tarih; numara)',
            en: '7 Certificate of registry (port; date; number)',
          }),
          ''
        ),
        field(
          pickLocaleText({
            tr: '8 Gemi acentesinin adı ve iletişim bilgisi',
            en: "8 Name and contact details of ship's agent",
          }),
          agentText
        ),
        known(pickLocaleText({ tr: '9 Gros tonaj (GT)', en: '9 Gross tonnage (GT)' }), fmtNum(v.grossTonnage)),
        field(pickLocaleText({ tr: '10 Net tonaj (NT)', en: '10 Net tonnage (NT)' }), i.netTonnage),
        known(
          pickLocaleText({ tr: '11 Seferin kısa özeti', en: '11 Brief particulars of voyage' }),
          `${portText(i.departurePort)} → ${portText(i.arrivalPort)}`
        ),
        field(pickLocaleText({ tr: '12 Yükün kısa tanımı', en: '12 Brief description of cargo' }), i.cargoDescription),
        field(pickLocaleText({ tr: '13 Mürettebat sayısı', en: '13 Number of crew' }), i.crewCount),
        field(pickLocaleText({ tr: '14 Yolcu sayısı', en: '14 Number of passengers' }), i.passengerCount),
        known(
          pickLocaleText({
            tr: 'Bilgi: gemi yolcu kapasitesi (kayıtlı)',
            en: 'Reference: registered passenger capacity',
          }),
          `${fmtNum(v.paxCapacity)} ${paxUnit}`
        ),
        field(pickLocaleText({ tr: '15 Notlar', en: '15 Remarks' }), i.remarks),
      ],
    },
    {
      kind: 'heading',
      text: pickLocaleText({
        tr: 'Ekli belgeler (nüsha sayısını belirtin)',
        en: 'Attached documents (indicate number of copies)',
      }),
    },
    {
      kind: 'table',
      headers: pickLocaleText({ tr: ['Belge', 'Nüsha'], en: ['Document', 'Copies'] }),
      rows: pickLocaleText({
        tr: [
          ['Kargo Beyanı (FAL 2)', ''],
          ['Gemi Malzemeleri Beyanı (FAL 3)', ''],
          ['Mürettebat Listesi (FAL 5)', ''],
          ['Yolcu Listesi (FAL 6)', ''],
          ['Mürettebat Eşyası Beyanı (FAL 4) — yalnızca varışta', ''],
          ['Denizcilik Sağlık Beyanı — yalnızca varışta', ''],
          ['Atık ve artık kabul tesisi ihtiyaçları', ''],
        ],
        en: [
          ['Cargo Declaration (FAL 2)', ''],
          ["Ship's Stores Declaration (FAL 3)", ''],
          ['Crew List (FAL 5)', ''],
          ['Passenger List (FAL 6)', ''],
          ["Crew's Effects Declaration (FAL 4) — arrival only", ''],
          ['Maritime Declaration of Health — arrival only', ''],
          ['Ship waste & residue reception requirements', ''],
        ],
      }),
      widths: [5, 1],
      blankRows: true,
    },
    ...signBlock(
      pickLocaleText({
        tr: 'Kaptan / yetkili acente / görevli',
        en: 'Master / authorized agent / officer',
      })
    ),
    noteBlank(),
  ];
  return {
    id: 'fal1',
    fileName: '01_FAL1.pdf',
    titleTr: pickLocaleText({ tr: 'FAL 1 — Genel Beyan', en: 'FAL 1 — General Declaration' }),
    subtitle: 'IMO FAL Form 1 — General Declaration',
    descriptionTr: pickLocaleText({
      tr: 'Genel Beyan (IMO FAL Form 1)',
      en: 'General Declaration (IMO FAL Form 1)',
    }),
    blocks,
  };
}

function buildFal2(i: PortCallDossierInput): DossierDoc {
  const v = i.vessel;
  return {
    id: 'fal2',
    fileName: '02_FAL2.pdf',
    titleTr: pickLocaleText({ tr: 'FAL 2 — Kargo Beyanı', en: 'FAL 2 — Cargo Declaration' }),
    subtitle: 'IMO FAL Form 2 — Cargo Declaration',
    descriptionTr: pickLocaleText({
      tr: 'Kargo Beyanı (IMO FAL Form 2)',
      en: 'Cargo Declaration (IMO FAL Form 2)',
    }),
    blocks: [
      shipHeader(i, [
        field(pickLocaleText({ tr: 'Kaptanın adı', en: 'Name of Master' }), i.masterName),
        field(pickLocaleText({ tr: 'Yükleme limanı', en: 'Port of loading' }), ''),
        field(pickLocaleText({ tr: 'Boşaltma limanı', en: 'Port of discharge' }), ''),
      ]),
      {
        kind: 'paragraph',
        muted: true,
        text:
          v.carCapacity > 0
            ? pickLocaleText({
                tr: `Gemi ${fmtNum(v.carCapacity)} araç kapasitelidir: taşınan araçlar bu beyana yazılmalıdır.`,
                en: `Vessel capacity is ${fmtNum(v.carCapacity)} vehicles: carried vehicles must be declared below.`,
              })
            : pickLocaleText({
                tr: 'Yük yoksa "YÜK YOK" yazılarak imzalanır.',
                en: 'If carrying no cargo, enter "NIL CARGO" and sign.',
              }),
      },
      {
        kind: 'table',
        headers: pickLocaleText({
          tr: [
            'No',
            'Konşimento / rezervasyon no',
            'İşaret ve numaralar',
            'Paket sayısı ve cinsi; eşya tanımı',
            'Brüt ağırlık (kg)',
            'Ölçü (m³)',
          ],
          en: [
            'No',
            'B/L or booking ref.',
            'Marks & numbers',
            'Number & kind of packages; cargo description',
            'Gross weight (kg)',
            'Measurement (m³)',
          ],
        }),
        rows: blankRows(6, 6),
        widths: [0.6, 2, 1.6, 3, 1.4, 1.2],
        fontSize: 7.5,
        blankRows: true,
      },
      ...signBlock(pickLocaleText({ tr: 'Kaptan / yetkili acente', en: 'Master / authorized agent' })),
      noteBlank(),
    ],
  };
}

function buildFal3(i: PortCallDossierInput): DossierDoc {
  return {
    id: 'fal3',
    fileName: '03_FAL3.pdf',
    titleTr: pickLocaleText({
      tr: 'FAL 3 — Gemi Malzemeleri Beyanı',
      en: "FAL 3 — Ship's Stores Declaration",
    }),
    subtitle: "IMO FAL Form 3 — Ship's Stores Declaration",
    descriptionTr: pickLocaleText({
      tr: 'Gemi Malzemeleri Beyanı (IMO FAL Form 3)',
      en: "Ship's Stores Declaration (IMO FAL Form 3)",
    }),
    blocks: [
      shipHeader(i, [
        field(pickLocaleText({ tr: 'Gemideki kişi sayısı', en: 'Number of persons on board' }), ''),
        field(pickLocaleText({ tr: 'Kalış süresi', en: 'Period of stay' }), ''),
      ]),
      {
        kind: 'table',
        headers: pickLocaleText({
          tr: ['No', 'Malzemenin adı', 'Miktar', 'Gemideki yeri', 'Makam notu'],
          en: ['No', 'Name of article', 'Quantity', 'Location on board', 'Official use'],
        }),
        rows: blankRows(5, 8),
        widths: [0.6, 3.2, 1.3, 2, 1.6],
        blankRows: true,
      },
      ...signBlock(pickLocaleText({ tr: 'Kaptan', en: 'Master' })),
      noteBlank(),
    ],
  };
}

function buildFal4(i: PortCallDossierInput): DossierDoc {
  return {
    id: 'fal4',
    fileName: '04_FAL4.pdf',
    titleTr: pickLocaleText({
      tr: 'FAL 4 — Mürettebat Eşyası Beyanı',
      en: "FAL 4 — Crew's Effects Declaration",
    }),
    subtitle: "IMO FAL Form 4 — Crew's Effects Declaration",
    descriptionTr: pickLocaleText({
      tr: 'Mürettebat Eşyası Beyanı (IMO FAL Form 4)',
      en: "Crew's Effects Declaration (IMO FAL Form 4)",
    }),
    blocks: [
      shipHeader(i, [
        field(pickLocaleText({ tr: 'Varış tarihi', en: 'Date of arrival' }), fmtDate(i.etaLocal)),
      ]),
      {
        kind: 'table',
        headers: pickLocaleText({
          tr: ['No', 'Soyadı, adı', 'Rütbe / görev', 'Gümrüğe tabi, yasak veya kısıtlı eşyalar'],
          en: ['No', 'Family name, given names', 'Rank or rating', 'Effects ineligible for relief / subject to restriction'],
        }),
        rows: blankRows(4, 8),
        widths: [0.6, 2.6, 1.8, 3.4],
        blankRows: true,
      },
      ...signBlock(pickLocaleText({ tr: 'Kaptan', en: 'Master' })),
      noteBlank(),
    ],
  };
}

function buildFal5(i: PortCallDossierInput): DossierDoc {
  return {
    id: 'fal5',
    fileName: '05_FAL5.pdf',
    titleTr: pickLocaleText({ tr: 'FAL 5 — Mürettebat Listesi', en: 'FAL 5 — Crew List' }),
    subtitle: 'IMO FAL Form 5 — Crew List',
    descriptionTr: pickLocaleText({
      tr: 'Mürettebat Listesi (IMO FAL Form 5)',
      en: 'Crew List (IMO FAL Form 5)',
    }),
    blocks: [
      shipHeader(i, [
        field(
          pickLocaleText({ tr: 'Geldiği liman', en: 'Port arrived from' }),
          i.direction === 'arrival' ? portText(i.departurePort) : ''
        ),
        field(pickLocaleText({ tr: 'Mürettebat sayısı', en: 'Number of crew' }), i.crewCount),
      ]),
      {
        kind: 'table',
        headers: pickLocaleText({
          tr: [
            'No',
            'Soyadı',
            'Adı',
            'Rütbe / görev',
            'Uyruk',
            'Doğum tarihi ve yeri',
            'Kimlik belgesi türü ve no',
          ],
          en: [
            'No',
            'Family name',
            'Given names',
            'Rank / rating',
            'Nationality',
            'Date & place of birth',
            'ID document type & no.',
          ],
        }),
        rows: blankRows(7, 10),
        widths: [0.5, 1.6, 1.4, 1.5, 1, 1.8, 1.9],
        fontSize: 7.5,
        blankRows: true,
      },
      ...signBlock(pickLocaleText({ tr: 'Kaptan', en: 'Master' })),
      noteBlank(),
    ],
  };
}

function buildFal6(i: PortCallDossierInput): DossierDoc {
  const paxUnit = pickLocaleText({ tr: 'yolcu', en: 'passengers' });
  return {
    id: 'fal6',
    fileName: '06_FAL6.pdf',
    titleTr: pickLocaleText({ tr: 'FAL 6 — Yolcu Listesi', en: 'FAL 6 — Passenger List' }),
    subtitle: 'IMO FAL Form 6 — Passenger List',
    descriptionTr: pickLocaleText({
      tr: 'Yolcu Listesi (IMO FAL Form 6)',
      en: 'Passenger List (IMO FAL Form 6)',
    }),
    blocks: [
      shipHeader(i, [
        field(pickLocaleText({ tr: 'Yolcu sayısı', en: 'Number of passengers' }), i.passengerCount),
        known(
          pickLocaleText({
            tr: 'Bilgi: gemi yolcu kapasitesi (kayıtlı)',
            en: 'Reference: registered passenger capacity',
          }),
          `${fmtNum(i.vessel.paxCapacity)} ${paxUnit}`
        ),
      ]),
      {
        kind: 'table',
        headers: pickLocaleText({
          tr: [
            'No',
            'Soyadı, adı',
            'Uyruk',
            'Doğum tarihi ve yeri',
            'Biniş / iniş limanı',
            'Kimlik belgesi türü ve no',
            'Transit',
          ],
          en: [
            'No',
            'Family name, given names',
            'Nationality',
            'Date & place of birth',
            'Port of embarkation / disembarkation',
            'ID document type & no.',
            'Transit',
          ],
        }),
        rows: blankRows(7, 10),
        widths: [0.5, 2.2, 1, 1.8, 1.7, 2, 0.8],
        fontSize: 7.5,
        blankRows: true,
      },
      ...signBlock(pickLocaleText({ tr: 'Kaptan / yetkili acente', en: 'Master / authorized agent' })),
      noteBlank(),
    ],
  };
}

function buildFal7(i: PortCallDossierInput): DossierDoc {
  return {
    id: 'fal7',
    fileName: '07_FAL7.pdf',
    titleTr: pickLocaleText({
      tr: 'FAL 7 — Tehlikeli Madde Manifestosu',
      en: 'FAL 7 — Dangerous Goods Manifest',
    }),
    subtitle: 'IMO FAL Form 7 — Dangerous Goods Manifest',
    descriptionTr: pickLocaleText({
      tr: 'Tehlikeli Madde Manifestosu (IMO FAL Form 7)',
      en: 'Dangerous Goods Manifest (IMO FAL Form 7)',
    }),
    blocks: [
      shipHeader(i, [
        field(pickLocaleText({ tr: 'Çağrı işareti', en: 'Call sign' }), i.callSign),
        field(pickLocaleText({ tr: 'Yükleme limanı', en: 'Port of loading' }), ''),
        field(pickLocaleText({ tr: 'Boşaltma limanı', en: 'Port of discharge' }), ''),
      ]),
      {
        kind: 'paragraph',
        muted: true,
        text: pickLocaleText({
          tr: 'Tehlikeli madde yoksa "TEHLİKELİ MADDE YOK" yazılarak imzalanır. Sınıflandırma IMDG Kodu esaslıdır.',
          en: 'If no dangerous goods are carried, mark "NIL DANGEROUS GOODS" and sign. Classification follows the IMDG Code.',
        }),
      },
      {
        kind: 'table',
        headers: pickLocaleText({
          tr: [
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
          en: [
            'No',
            'Booking / container / vehicle no.',
            'Packages & kind',
            'Proper shipping name',
            'Class',
            'UN no.',
            'PG',
            'Sub. risk',
            'Flashpt °C',
            'Mar. poll.',
            'Mass kg',
            'Stowage / EmS',
          ],
        }),
        rows: blankRows(12, 6),
        widths: [0.5, 1.5, 1.3, 1.8, 0.7, 0.8, 0.5, 0.8, 0.9, 0.8, 0.9, 1.5],
        fontSize: 6.5,
        blankRows: true,
      },
      ...signBlock(
        pickLocaleText({ tr: 'Kaptan', en: 'Master' }),
        pickLocaleText({ tr: 'Gemi acentesi', en: "Ship's agent" })
      ),
      noteBlank(),
    ],
  };
}

function buildSummary(i: PortCallDossierInput): DossierDoc {
  const v = i.vessel;
  const expectedPax = Math.round((v.paxCapacity * i.expectedLoadFactorPct) / 100);
  const paxUnit = pickLocaleText({ tr: 'yolcu', en: 'passengers' });
  const carUnit = pickLocaleText({ tr: 'araç', en: 'vehicles' });
  const fill = fillLaterText();
  return {
    id: 'summary',
    fileName: pickLocaleText({
      tr: '08_Mürettebat_Yolcu_Özeti.pdf',
      en: '08_Crew_Passenger_Summary.pdf',
    }),
    titleTr: pickLocaleText({ tr: 'Mürettebat ve Yolcu Özeti', en: 'Crew & Passenger Summary' }),
    subtitle: 'Crew and Passenger Summary',
    descriptionTr: pickLocaleText({ tr: 'Mürettebat ve yolcu özeti', en: 'Crew and passenger summary' }),
    blocks: [
      shipHeader(i),
      { kind: 'heading', text: pickLocaleText({ tr: 'Sayılar', en: 'Counts & Capacity' }) },
      {
        kind: 'fields',
        items: [
          known(
            pickLocaleText({ tr: 'Gemi yolcu kapasitesi (kayıtlı)', en: 'Registered passenger capacity' }),
            `${fmtNum(v.paxCapacity)} ${paxUnit}`
          ),
          known(
            pickLocaleText({
              tr: `Beklenen yolcu (doluluk %${fmtNum(i.expectedLoadFactorPct)} varsayımıyla tahmin)`,
              en: `Expected passengers (estimate at ${fmtNum(i.expectedLoadFactorPct)}% assumed load)`,
            }),
            pickLocaleText({
              tr: `${fmtNum(expectedPax)} yolcu — tahmindir, beyan değildir`,
              en: `${fmtNum(expectedPax)} passengers — estimate only, not a declaration`,
            })
          ),
          field(
            pickLocaleText({ tr: 'Beyan edilen yolcu sayısı', en: 'Declared passenger count' }),
            i.passengerCount
          ),
          field(pickLocaleText({ tr: 'Mürettebat sayısı', en: 'Crew count' }), i.crewCount),
          known(
            pickLocaleText({ tr: 'Araç kapasitesi (kayıtlı)', en: 'Registered vehicle capacity' }),
            `${fmtNum(v.carCapacity)} ${carUnit}`
          ),
        ],
      },
      { kind: 'heading', text: pickLocaleText({ tr: 'Liste durumu', en: 'Manifest Status' }) },
      {
        kind: 'table',
        headers: pickLocaleText({ tr: ['Liste', 'Durum'], en: ['Manifest', 'Status'] }),
        rows: [
          [pickLocaleText({ tr: 'FAL 5 — Mürettebat Listesi', en: 'FAL 5 — Crew List' }), fill],
          [pickLocaleText({ tr: 'FAL 6 — Yolcu Listesi', en: 'FAL 6 — Passenger List' }), fill],
        ],
        widths: [3, 4],
      },
      noteBlank(),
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
  const isTr = getActiveLocale() === 'tr';
  const enServices =
    'berth allocation, pilotage and towage arrangements, mooring services, coordination of passport / visa and customs formalities, waste delivery and any necessary supplies';

  const enBlocks: DossierBlock[] = [
    ...(isTr ? [{ kind: 'heading' as const, text: 'English' }] : []),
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
  ];

  const trBlocks: DossierBlock[] = isTr
    ? [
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
          text:
            'Atamanın kapsamı: yanaşma ve rıhtım tahsisi, pilotaj ve römorkör ayarlanması, palamar hizmeti, ' +
            'pasaport / vize ve gümrük işlemlerinin koordinasyonu, atık teslimi ve gerekli ikmaller. ' +
            'Ayrıca liman masraflarına ilişkin proforma (PDA) hesabınızı talep ederiz; ekteki tahmini PDA teklifimiz bilgi amaçlıdır.',
        },
        {
          kind: 'paragraph',
          text: `Gemi bilgileri: Gros tonaj ${fmtNum(v.grossTonnage)}, boy ${fmtNum(v.loaMeters)} m, genişlik ${fmtNum(v.beamMeters)} m, draft ${fmtNum(v.draftMeters)} m, bayrak ${v.flag}.`,
        },
        { kind: 'paragraph', text: 'Saygılarımızla,' },
        ...signBlock('Gemi sahibi / işletmeci yetkilisi'),
      ]
    : [];

  return {
    id: 'letter',
    fileName: pickLocaleText({
      tr: '09_Acente_Atama_Mektubu.pdf',
      en: '09_Agent_Appointment_Letter.pdf',
    }),
    titleTr: pickLocaleText({ tr: 'Acente Atama Mektubu', en: 'Agent Appointment Letter' }),
    subtitle: isTr ? 'Agent Appointment Letter (Türkçe / English)' : 'Agent Appointment Letter',
    descriptionTr: pickLocaleText({
      tr: 'Acente atama mektubu (TR + EN)',
      en: 'Agent appointment letter',
    }),
    blocks: [...trBlocks, ...enBlocks],
  };
}

function buildPda(i: PortCallDossierInput): DossierDoc {
  return {
    id: 'pda',
    fileName: pickLocaleText({ tr: '10_PDA_Teklifi.pdf', en: '10_PDA_Estimate.pdf' }),
    titleTr: pickLocaleText({
      tr: 'PDA Teklifi — Tahmini Liman Masrafı',
      en: 'PDA Estimate — Proforma Disbursement Account',
    }),
    subtitle: 'Proforma Disbursement Account (estimate)',
    descriptionTr: pickLocaleText({
      tr: 'Proforma liman masrafı (PDA) teklifi',
      en: 'Proforma disbursement account (PDA) estimate',
    }),
    blocks: [
      shipHeader(i, [
        known(
          pickLocaleText({ tr: 'Gros tonaj (GT)', en: 'Gross tonnage (GT)' }),
          fmtNum(i.vessel.grossTonnage)
        ),
      ]),
      {
        kind: 'table',
        headers: pickLocaleText({
          tr: ['Kalem', 'Formül (girdilerle)', 'Tutar (€)'],
          en: ['Charge Item', 'Formula (with inputs)', 'Amount (€)'],
        }),
        rows: [
          ...i.pda.lines.map((l) => [l.labelTr, l.formulaTr, eur(l.amountEur)]),
          [
            pickLocaleText({ tr: 'TOPLAM', en: 'TOTAL' }),
            pickLocaleText({ tr: 'Kalemlerin toplamı', en: 'Sum of line items' }),
            eur(i.pda.totalEur),
          ],
        ],
        widths: [2.2, 4.4, 1.4],
        numericColumns: [2],
        fontSize: 8,
      },
      { kind: 'paragraph', text: i.pdaTariffLabelTr, bold: true },
      {
        kind: 'paragraph',
        muted: true,
        text: pickLocaleText({
          tr: 'Bu belge tahmini (proforma) hesaptır; resmî tarife ve gerçekleşen masraf (FDA) farklı olabilir. Katsayılar liman tarifesine göre güncellenmelidir.',
          en: 'This document is a proforma estimate; official port tariffs and Final Disbursement Accounts (FDA) may differ. Update coefficients to match published tariffs.',
        }),
      },
    ],
  };
}

/** Document model: FAL 1–7, summary, agent appointment letter, PDA. */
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
/*  PDF rendering                                                             */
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
  /** Root folder name inside the ZIP archive. */
  zipFolder: string;
  documents: DossierDoc[];
}

export interface BuildDossierOptions {
  fontLoader?: FontLoader;
}

export const COMBINED_FILE_NAME = '00_Complete_Dossier.pdf';
export const MANIFEST_FILE_NAME = 'MANIFEST.json';

function safeSegment(s: string): string {
  return s.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '');
}

export function dossierZipFolderName(input: PortCallDossierInput): string {
  const d = input.now.toISOString().slice(0, 10).replace(/-/g, '');
  const prefix = pickLocaleText({ tr: 'CAELUS_Liman_Dosyasi', en: 'CAELUS_Port_Dossier' });
  return `${prefix}_${safeSegment(input.vessel.name)}_${d}`;
}

export async function buildPortCallDossier(
  input: PortCallDossierInput,
  opts: BuildDossierOptions = {}
): Promise<BuiltPortCallDossier> {
  const fonts: PdfFonts = await (opts.fontLoader ?? browserFontLoader)();
  const documents = buildDossierDocuments(input);
  const fill = fillLaterText();
  const footerTr = pickLocaleText({
    tr: 'CAELUS OS · Liman Ziyareti Dosyası — taslak, imzasız',
    en: 'CAELUS OS · Port Call Dossier — draft, unsigned',
  });
  const dossierTitle = pickLocaleText({
    tr: 'Liman Ziyareti Dosyası',
    en: 'Port Call Dossier',
  });

  // Combined PDF: cover + table of contents, then each document on a new page.
  const combined = await CaelusPdf.create({
    titleTr: `${dossierTitle} — ${input.vessel.name}`,
    fonts,
    now: input.now,
    footerTr,
  });
  combined.title(
    dossierTitle,
    `${input.vessel.name} · IMO ${input.vessel.imo} · ${portText(input.departurePort)} → ${portText(input.arrivalPort)}`
  );
  combined.keyValues([
    {
      labelTr: pickLocaleText({ tr: 'Gemi', en: 'Vessel' }),
      valueText: pickLocaleText({
        tr: `${input.vessel.name} (IMO ${input.vessel.imo}, bayrak ${input.vessel.flag})`,
        en: `${input.vessel.name} (IMO ${input.vessel.imo}, flag ${input.vessel.flag})`,
      }),
    },
    {
      labelTr: pickLocaleText({ tr: 'Tahmini varış (ETA)', en: 'Estimated arrival (ETA)' }),
      valueText: fmtLocalDateTime(input.etaLocal) || fill,
    },
    ...(input.vesselIsDefault
      ? [
          {
            labelTr: pickLocaleText({ tr: 'Gemi verisi', en: 'Vessel data' }),
            valueText: pickLocaleText({
              tr: 'Gemi seçilmedi — varsayılan sınıf verisi kullanıldı',
              en: 'No vessel selected — default class particulars used',
            }),
          },
        ]
      : []),
  ]);
  combined.heading(pickLocaleText({ tr: 'İçindekiler', en: 'Contents' }));
  combined.table({
    headers: pickLocaleText({
      tr: ['No', 'Belge', 'Dosya adı (ZIP)'],
      en: ['No', 'Document', 'File name (ZIP)'],
    }),
    rows: documents.map((d, idx) => [String(idx + 1), d.titleTr, d.fileName]),
    widths: [0.6, 4, 3.4],
  });
  combined.paragraph(
    pickLocaleText({
      tr: `Alan başlıkları IMO FAL Sözleşmesi Standart Formlarından uyarlanmıştır; yetkili makamın güncel resmî formu esastır. ${fill} alanlar CAELUS tarafından tahmin edilmez.`,
      en: `Field headings follow IMO FAL Convention standard forms; the official current form of the local port authority governs. Fields marked "${fill}" are never fabricated by CAELUS.`,
    }),
    { muted: true }
  );
  for (const d of documents) {
    combined.newPage();
    renderDoc(combined, d);
  }
  const combinedPdf = await combined.save();

  // Individual PDFs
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
    blankFieldPolicy: pickLocaleText({
      tr: `${fill}. Gemi, yolcu ve mürettebat verisi uydurulmaz.`,
      en: `${fill}. Vessel, passenger, and crew declaration data are never fabricated.`,
    }),
    files: [
      {
        name: COMBINED_FILE_NAME,
        descriptionTr: pickLocaleText({ tr: 'Tüm belgeler tek PDF', en: 'All documents combined PDF' }),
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
