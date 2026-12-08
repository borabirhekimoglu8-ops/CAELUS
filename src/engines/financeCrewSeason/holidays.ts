import { fromDayNumber, isoOfDay, toDayNumber } from './dateUtil';
import { pickLocaleText } from '../../i18n/activeLocale';

/**
 * Resmî tatil ve talep takvimi — deterministik.
 *
 * Kaynaklar:
 *  - Türkiye sabit tatiller: 2429 sayılı Ulusal Bayram ve Genel Tatiller Hakkında Kanun.
 *  - Dinî bayramlar (2026–2027): Diyanet İşleri Başkanlığı Dinî Günler Takvimi (tahmini: resmî ilan/köprü günü ile değişebilir).
 *  - Yunanistan: sabit resmî tatiller + Ortodoks Paskalya (Meeus Jülyen algoritması + Jülyen→Miladi farkı).
 *  - AB/kaynak pazarlar: Avrupa Günü (9 Mayıs), Almanya Birlik Günü (3 Ekim), Fransa (14 Temmuz, 15 Ağustos), İtalya Cumhuriyet Bayramı (2 Haziran).
 */

export type HolidayScope = 'TR' | 'GR' | 'EU' | 'DE' | 'FR' | 'IT';
export type HolidayKind = 'fixed' | 'religious' | 'movable' | 'observance';

export interface HolidayEntry {
  id: string;
  nameTr: string;
  scope: HolidayScope;
  kind: HolidayKind;
  multiplier: number;
  sourceTr: string;
  /** Tarihi kesin olmayan (hilal/ilan/köprü) günler. */
  estimated: boolean;
}

/** Talep çarpanları — CAELUS model varsayımı (ekranda görünür, değiştirilebilir kod sabiti). */
export const HOLIDAY_MULTIPLIERS = {
  trReligious: 1.35,
  trArefe: 1.1,
  trNational: 1.15,
  grNational: 1.15,
  grEasterWeek: 1.2,
  sourceMarket: 1.08,
  euDay: 1.03,
  /** Aynı gün birden çok tatil: en yüksek + (adet−1) × bu değer. */
  stackBonus: 0.03,
  cap: 1.5,
} as const;

export const WEEKEND_MULTIPLIERS = { saturday: 1.12, sunday: 1.1 } as const;

const SRC_TR_LAW = {
  tr: '2429 sayılı Ulusal Bayram ve Genel Tatiller Hakkında Kanun',
  en: 'Turkish Law No. 2429 on National and Public Holidays',
};
const SRC_DIYANET = {
  tr: 'Diyanet İşleri Başkanlığı Dinî Günler Takvimi (tahmini)',
  en: 'Turkish Religious Holidays Calendar (estimated)',
};
const SRC_GR = {
  tr: 'Yunanistan resmî tatilleri (Ortodoks Paskalya: Meeus Jülyen algoritması)',
  en: 'Greece public holidays (Orthodox Easter: Meeus Julian algorithm)',
};
const SRC_EU = {
  tr: 'Avrupa Birliği ve kaynak pazar resmî tatil takvimleri',
  en: 'European Union and source-market public holiday calendars',
};

/** Jülyen → Miladi gün farkı (1900–2099: 13). Genel formül: ⌊y/100⌋ − ⌊y/400⌋ − 2. */
export function julianToGregorianOffsetDays(year: number): number {
  return Math.floor(year / 100) - Math.floor(year / 400) - 2;
}

export interface EasterDate {
  year: number;
  month: number;
  day: number;
  iso: string;
  dayNumber: number;
}

/** Ortodoks Paskalya (Miladi takvimde) — Meeus Jülyen algoritması. */
export function orthodoxEaster(year: number): EasterDate {
  const a = year % 4;
  const b = year % 7;
  const c = year % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31); // Jülyen: 3 = Mart, 4 = Nisan
  const day = ((d + e + 114) % 31) + 1;
  const julianAsGregorianDn = toDayNumber(year, month, day); // aynı rakamlar, Miladi gibi okunmuş
  const dayNumber = julianAsGregorianDn + julianToGregorianOffsetDays(year);
  const g = fromDayNumber(dayNumber);
  return { year, month: g.m, day: g.d, iso: isoOfDay(dayNumber), dayNumber };
}

/** Diyanet takvimi: bayram 1. günü + gün sayısı (arefe bir önceki gün). */
export const TR_RELIGIOUS_TABLE: Readonly<
  Record<number, { ramazan: [number, number, number]; kurban: [number, number, number] }>
> = {
  2026: { ramazan: [2026, 3, 20], kurban: [2026, 5, 27] },
  2027: { ramazan: [2027, 3, 9], kurban: [2027, 5, 16] },
};
const RAMAZAN_DAYS = 3;
const KURBAN_DAYS = 4;

const fixed = (
  id: string,
  nameTr: string,
  scope: HolidayScope,
  multiplier: number,
  sourceTr: string
): Omit<HolidayEntry, 'kind' | 'estimated'> => ({ id, nameTr, scope, multiplier, sourceTr });

const TR_FIXED: ReadonlyArray<[number, number, string, { tr: string; en: string }]> = [
  [1, 1, 'tr-yilbasi', { tr: 'Yılbaşı', en: "New Year's Day (TR)" }],
  [
    4,
    23,
    'tr-23nisan',
    { tr: '23 Nisan Ulusal Egemenlik ve Çocuk Bayramı', en: "National Sovereignty & Children's Day (TR)" },
  ],
  [5, 1, 'tr-1mayis', { tr: 'Emek ve Dayanışma Günü', en: 'Labour & Solidarity Day (TR)' }],
  [
    5,
    19,
    'tr-19mayis',
    { tr: "Atatürk'ü Anma, Gençlik ve Spor Bayramı", en: 'Commemoration of Ataturk, Youth & Sports Day (TR)' },
  ],
  [7, 15, 'tr-15temmuz', { tr: 'Demokrasi ve Millî Birlik Günü', en: 'Democracy & National Unity Day (TR)' }],
  [8, 30, 'tr-30agustos', { tr: 'Zafer Bayramı', en: 'Victory Day (TR)' }],
  [10, 29, 'tr-29ekim', { tr: 'Cumhuriyet Bayramı', en: 'Republic Day (TR)' }],
];

const GR_FIXED: ReadonlyArray<[number, number, string, { tr: string; en: string }]> = [
  [1, 1, 'gr-yilbasi', { tr: 'Yeni Yıl', en: "New Year's Day" }],
  [1, 6, 'gr-epifani', { tr: 'Epifani (Theofania)', en: 'Epiphany (Theophania)' }],
  [3, 25, 'gr-25mart', { tr: 'Bağımsızlık Günü (25 Mart)', en: 'Independence Day (25 March)' }],
  [5, 1, 'gr-1mayis', { tr: 'İşçi Bayramı', en: 'Labour Day' }],
  [8, 15, 'gr-15agustos', { tr: 'Meryem Ana\u2019nın Göğe Kabulü', en: 'Assumption of Mary (Dormition)' }],
  [10, 28, 'gr-28ekim', { tr: 'Ohi Günü (28 Ekim)', en: 'Ohi Day (28 October)' }],
  [12, 25, 'gr-noel', { tr: 'Noel', en: 'Christmas Day' }],
  [12, 26, 'gr-noel2', { tr: 'Noel ertesi (Synaxis)', en: 'Synaxis of the Mother of God' }],
];

const EU_FIXED: ReadonlyArray<[number, number, HolidayScope, string, { tr: string; en: string }, number]> = [
  [5, 9, 'EU', 'eu-avrupa-gunu', { tr: 'Avrupa Günü', en: 'Europe Day' }, HOLIDAY_MULTIPLIERS.euDay],
  [10, 3, 'DE', 'de-birlik', { tr: 'Almanya Birlik Günü', en: 'German Unity Day' }, HOLIDAY_MULTIPLIERS.sourceMarket],
  [
    7,
    14,
    'FR',
    'fr-14temmuz',
    { tr: 'Fransa Ulusal Günü (14 Temmuz)', en: 'Bastille Day (France, 14 July)' },
    HOLIDAY_MULTIPLIERS.sourceMarket,
  ],
  [
    8,
    15,
    'FR',
    'fr-15agustos',
    { tr: 'Fransa Assomption (15 Ağustos)', en: 'Assumption Day (France, 15 August)' },
    HOLIDAY_MULTIPLIERS.sourceMarket,
  ],
  [
    6,
    2,
    'IT',
    'it-2haziran',
    { tr: 'İtalya Cumhuriyet Bayramı', en: 'Republic Day (Italy, 2 June)' },
    HOLIDAY_MULTIPLIERS.sourceMarket,
  ],
];

function push(map: Map<number, HolidayEntry[]>, dn: number, e: HolidayEntry): void {
  const list = map.get(dn);
  if (list) list.push(e);
  else map.set(dn, [e]);
}

/** All holidays for a calendar year (day number → entries). */
export function holidaysOfYear(year: number): Map<number, HolidayEntry[]> {
  const map = new Map<number, HolidayEntry[]>();
  const srcTrLaw = pickLocaleText(SRC_TR_LAW);
  const srcDiyanet = pickLocaleText(SRC_DIYANET);
  const srcGr = pickLocaleText(SRC_GR);
  const srcEu = pickLocaleText(SRC_EU);
  const grSuffix = pickLocaleText({ tr: ' (Yunanistan)', en: ' (Greece)' });

  for (const [m, d, id, name] of TR_FIXED) {
    push(map, toDayNumber(year, m, d), {
      ...fixed(`${id}`, pickLocaleText(name), 'TR', HOLIDAY_MULTIPLIERS.trNational, srcTrLaw),
      kind: 'fixed',
      estimated: false,
    });
  }
  const rel = TR_RELIGIOUS_TABLE[year];
  if (rel) {
    const r0 = toDayNumber(...rel.ramazan);
    push(map, r0 - 1, {
      ...fixed(
        'tr-ramazan-arefe',
        pickLocaleText({ tr: 'Ramazan Bayramı arefesi (yarım gün)', en: 'Eid al-Fitr Eve (half day, TR)' }),
        'TR',
        HOLIDAY_MULTIPLIERS.trArefe,
        srcDiyanet
      ),
      kind: 'religious',
      estimated: true,
    });
    for (let i = 0; i < RAMAZAN_DAYS; i += 1) {
      push(map, r0 + i, {
        ...fixed(
          `tr-ramazan-${i + 1}`,
          pickLocaleText({
            tr: `Ramazan Bayramı ${i + 1}. gün`,
            en: `Eid al-Fitr Day ${i + 1} (TR)`,
          }),
          'TR',
          HOLIDAY_MULTIPLIERS.trReligious,
          srcDiyanet
        ),
        kind: 'religious',
        estimated: true,
      });
    }
    const k0 = toDayNumber(...rel.kurban);
    push(map, k0 - 1, {
      ...fixed(
        'tr-kurban-arefe',
        pickLocaleText({ tr: 'Kurban Bayramı arefesi (yarım gün)', en: 'Eid al-Adha Eve (half day, TR)' }),
        'TR',
        HOLIDAY_MULTIPLIERS.trArefe,
        srcDiyanet
      ),
      kind: 'religious',
      estimated: true,
    });
    for (let i = 0; i < KURBAN_DAYS; i += 1) {
      push(map, k0 + i, {
        ...fixed(
          `tr-kurban-${i + 1}`,
          pickLocaleText({
            tr: `Kurban Bayramı ${i + 1}. gün`,
            en: `Eid al-Adha Day ${i + 1} (TR)`,
          }),
          'TR',
          HOLIDAY_MULTIPLIERS.trReligious,
          srcDiyanet
        ),
        kind: 'religious',
        estimated: true,
      });
    }
  }
  for (const [m, d, id, name] of GR_FIXED) {
    push(map, toDayNumber(year, m, d), {
      ...fixed(id, `${pickLocaleText(name)}${grSuffix}`, 'GR', HOLIDAY_MULTIPLIERS.grNational, srcGr),
      kind: 'fixed',
      estimated: false,
    });
  }
  const easter = orthodoxEaster(year);
  const movable: ReadonlyArray<[number, string, { tr: string; en: string }]> = [
    [-48, 'gr-temiz-pazartesi', { tr: 'Temiz Pazartesi (Kathari Deftera)', en: 'Clean Monday (Kathara Deftera)' }],
    [-2, 'gr-buyuk-cuma', { tr: 'Büyük Cuma', en: 'Orthodox Good Friday' }],
    [0, 'gr-paskalya', { tr: 'Ortodoks Paskalya', en: 'Orthodox Easter Sunday' }],
    [1, 'gr-paskalya-pazartesi', { tr: 'Paskalya Pazartesi', en: 'Orthodox Easter Monday' }],
    [
      50,
      'gr-agios-pnevmatos',
      { tr: 'Agios Pnevmatos Pazartesi (Pentikost Pazartesi)', en: 'Whit Monday (Holy Spirit Day)' },
    ],
  ];
  for (const [off, id, name] of movable) {
    push(map, easter.dayNumber + off, {
      ...fixed(id, `${pickLocaleText(name)}${grSuffix}`, 'GR', HOLIDAY_MULTIPLIERS.grEasterWeek, srcGr),
      kind: 'movable',
      estimated: false,
    });
  }
  for (const [m, d, scope, id, name, mult] of EU_FIXED) {
    push(map, toDayNumber(year, m, d), {
      ...fixed(id, pickLocaleText(name), scope, mult, srcEu),
      kind: scope === 'EU' ? 'observance' : 'fixed',
      estimated: false,
    });
  }
  return map;
}

/** [startDayNumber, startDayNumber+days) aralığı için tatil haritası. */
export function buildHolidayMap(startDayNumber: number, days: number): Map<number, HolidayEntry[]> {
  const y0 = fromDayNumber(startDayNumber).y;
  const y1 = fromDayNumber(startDayNumber + days - 1).y;
  const out = new Map<number, HolidayEntry[]>();
  for (let y = y0 - 0; y <= y1; y += 1) {
    for (const [dn, list] of holidaysOfYear(y)) {
      if (dn < startDayNumber || dn >= startDayNumber + days) continue;
      for (const e of list) push(out, dn, e);
    }
  }
  return out;
}

export function combinedHolidayMultiplier(list: readonly HolidayEntry[]): number {
  if (list.length === 0) return 1;
  const max = Math.max(...list.map((h) => h.multiplier));
  return Math.min(HOLIDAY_MULTIPLIERS.cap, max + HOLIDAY_MULTIPLIERS.stackBonus * (list.length - 1));
}

/** Dinî bayram tablosunun kapsadığı yıllar (ekranda "kapsam" notu için). */
export const RELIGIOUS_TABLE_YEARS: readonly number[] = Object.keys(TR_RELIGIOUS_TABLE).map(Number);
