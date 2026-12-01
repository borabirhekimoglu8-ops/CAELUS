import { fromDayNumber, isoOfDay, toDayNumber } from './dateUtil';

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

const SRC_TR_LAW = '2429 sayılı Ulusal Bayram ve Genel Tatiller Hakkında Kanun';
const SRC_DIYANET = 'Diyanet İşleri Başkanlığı Dinî Günler Takvimi (tahmini)';
const SRC_GR = 'Yunanistan resmî tatilleri (Ortodoks Paskalya: Meeus Jülyen algoritması)';
const SRC_EU = 'Avrupa Birliği ve kaynak pazar resmî tatil takvimleri';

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

const TR_FIXED: ReadonlyArray<[number, number, string, string]> = [
  [1, 1, 'tr-yilbasi', 'Yılbaşı'],
  [4, 23, 'tr-23nisan', '23 Nisan Ulusal Egemenlik ve Çocuk Bayramı'],
  [5, 1, 'tr-1mayis', 'Emek ve Dayanışma Günü'],
  [5, 19, 'tr-19mayis', "Atatürk'ü Anma, Gençlik ve Spor Bayramı"],
  [7, 15, 'tr-15temmuz', 'Demokrasi ve Millî Birlik Günü'],
  [8, 30, 'tr-30agustos', 'Zafer Bayramı'],
  [10, 29, 'tr-29ekim', 'Cumhuriyet Bayramı'],
];

const GR_FIXED: ReadonlyArray<[number, number, string, string]> = [
  [1, 1, 'gr-yilbasi', 'Yeni Yıl'],
  [1, 6, 'gr-epifani', 'Epifani (Theofania)'],
  [3, 25, 'gr-25mart', 'Bağımsızlık Günü (25 Mart)'],
  [5, 1, 'gr-1mayis', 'İşçi Bayramı'],
  [8, 15, 'gr-15agustos', 'Meryem Ana\u2019nın Göğe Kabulü'],
  [10, 28, 'gr-28ekim', 'Ohi Günü (28 Ekim)'],
  [12, 25, 'gr-noel', 'Noel'],
  [12, 26, 'gr-noel2', 'Noel ertesi (Synaxis)'],
];

const EU_FIXED: ReadonlyArray<[number, number, HolidayScope, string, string, number]> = [
  [5, 9, 'EU', 'eu-avrupa-gunu', 'Avrupa Günü', HOLIDAY_MULTIPLIERS.euDay],
  [10, 3, 'DE', 'de-birlik', 'Almanya Birlik Günü', HOLIDAY_MULTIPLIERS.sourceMarket],
  [7, 14, 'FR', 'fr-14temmuz', 'Fransa Ulusal Günü (14 Temmuz)', HOLIDAY_MULTIPLIERS.sourceMarket],
  [8, 15, 'FR', 'fr-15agustos', 'Fransa Assomption (15 Ağustos)', HOLIDAY_MULTIPLIERS.sourceMarket],
  [6, 2, 'IT', 'it-2haziran', 'İtalya Cumhuriyet Bayramı', HOLIDAY_MULTIPLIERS.sourceMarket],
];

function push(map: Map<number, HolidayEntry[]>, dn: number, e: HolidayEntry): void {
  const list = map.get(dn);
  if (list) list.push(e);
  else map.set(dn, [e]);
}

/** Bir takvim yılının tüm tatilleri (gün numarası → liste). */
export function holidaysOfYear(year: number): Map<number, HolidayEntry[]> {
  const map = new Map<number, HolidayEntry[]>();
  for (const [m, d, id, nameTr] of TR_FIXED) {
    push(map, toDayNumber(year, m, d), {
      ...fixed(`${id}`, nameTr, 'TR', HOLIDAY_MULTIPLIERS.trNational, SRC_TR_LAW),
      kind: 'fixed',
      estimated: false,
    });
  }
  const rel = TR_RELIGIOUS_TABLE[year];
  if (rel) {
    const r0 = toDayNumber(...rel.ramazan);
    push(map, r0 - 1, {
      ...fixed('tr-ramazan-arefe', 'Ramazan Bayramı arefesi (yarım gün)', 'TR', HOLIDAY_MULTIPLIERS.trArefe, SRC_DIYANET),
      kind: 'religious',
      estimated: true,
    });
    for (let i = 0; i < RAMAZAN_DAYS; i += 1) {
      push(map, r0 + i, {
        ...fixed(`tr-ramazan-${i + 1}`, `Ramazan Bayramı ${i + 1}. gün`, 'TR', HOLIDAY_MULTIPLIERS.trReligious, SRC_DIYANET),
        kind: 'religious',
        estimated: true,
      });
    }
    const k0 = toDayNumber(...rel.kurban);
    push(map, k0 - 1, {
      ...fixed('tr-kurban-arefe', 'Kurban Bayramı arefesi (yarım gün)', 'TR', HOLIDAY_MULTIPLIERS.trArefe, SRC_DIYANET),
      kind: 'religious',
      estimated: true,
    });
    for (let i = 0; i < KURBAN_DAYS; i += 1) {
      push(map, k0 + i, {
        ...fixed(`tr-kurban-${i + 1}`, `Kurban Bayramı ${i + 1}. gün`, 'TR', HOLIDAY_MULTIPLIERS.trReligious, SRC_DIYANET),
        kind: 'religious',
        estimated: true,
      });
    }
  }
  for (const [m, d, id, nameTr] of GR_FIXED) {
    push(map, toDayNumber(year, m, d), {
      ...fixed(id, `${nameTr} (Yunanistan)`, 'GR', HOLIDAY_MULTIPLIERS.grNational, SRC_GR),
      kind: 'fixed',
      estimated: false,
    });
  }
  const easter = orthodoxEaster(year);
  const movable: ReadonlyArray<[number, string, string]> = [
    [-48, 'gr-temiz-pazartesi', 'Temiz Pazartesi (Kathari Deftera)'],
    [-2, 'gr-buyuk-cuma', 'Büyük Cuma'],
    [0, 'gr-paskalya', 'Ortodoks Paskalya'],
    [1, 'gr-paskalya-pazartesi', 'Paskalya Pazartesi'],
    [50, 'gr-agios-pnevmatos', 'Agios Pnevmatos Pazartesi (Pentikost Pazartesi)'],
  ];
  for (const [off, id, nameTr] of movable) {
    push(map, easter.dayNumber + off, {
      ...fixed(id, `${nameTr} (Yunanistan)`, 'GR', HOLIDAY_MULTIPLIERS.grEasterWeek, SRC_GR),
      kind: 'movable',
      estimated: false,
    });
  }
  for (const [m, d, scope, id, nameTr, mult] of EU_FIXED) {
    push(map, toDayNumber(year, m, d), {
      ...fixed(id, nameTr, scope, mult, SRC_EU),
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
