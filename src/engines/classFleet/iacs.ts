import {
  FIVE_CLASS_SOCIETIES,
  type ClassSocietyRuleProfile,
} from '../../commercial/salesAndClassMaintenance';
import type { ClassificationSocietyId } from '../../data/imoVesselsRegistry';
import { pickLocaleText } from '../../i18n/activeLocale';

/**
 * IACS (Uluslararası Klas Kuruluşları Birliği) üye kaydı.
 *
 * Doğrulama (web araması, 1 Aralık 2026):
 *  - Güncel üye sayısı 12'dir: ABS, BV, CCS, CRS, DNV, IRS, KR, LR, NK (ClassNK), PRS, RINA, TL.
 *  - Türk Loydu, 1 Kasım 2023'te IACS'ın 12. üyesi olarak kabul edilmiştir
 *    (IACS Konseyi duyurusu; Türk Loydu ve Seatrade Maritime haberleri).
 *  - RS (Russian Maritime Register of Shipping) üyeliği IACS Konseyi kararıyla 11 Mart 2022'de sona ermiştir;
 *    bu nedenle güncel 12 üye listesinde YER ALMAZ, yalnızca "eski üye" olarak ayrıca gösterilir.
 *  - Kuruluş yılları ve merkez şehirleri: kuruluşların kendi tanıtım sayfaları ve Vikipedi (çapraz kontrol).
 * Yalnızca doğrulanabilir alanlar tutulur; teknik/mali iddia yoktur.
 */

export type IacsStatus = 'member' | 'former';

export interface IacsMember {
  /** Benzersiz kısa kod (arama ve anahtar). */
  id: string;
  abbr: string;
  nameEn: string;
  /** Kuruluşun yaygın Türkçe adı (varsa). */
  nameTr?: string;
  headquartersCity: string;
  countryCode: string;
  countryTr: string;
  foundedYear: number;
  status: IacsStatus;
  statusTr: string;
  /** Duruma ilişkin dürüst not. */
  statusNoteTr: string;
  /** CAELUS ücret katsayısı tablosundaki karşılığı (yoksa tanımsız). */
  caelusSocietyId?: ClassificationSocietyId;
  sourcesTr: readonly string[];
}

const SRC_IACS = {
  tr: 'IACS üye listesi (iacs.org.uk)',
  en: 'IACS member list (iacs.org.uk)',
};
const SRC_FOUND = {
  tr: 'Kuruluşun kurumsal sayfası / Vikipedi (kuruluş yılı, merkez)',
  en: 'Society corporate registry / Wikipedia (founding year, headquarters)',
};
const STATUS_MEMBER = { tr: 'IACS üyesi', en: 'IACS member' };
const NOTE_MEMBER = { tr: 'Güncel 12 üyeden biri.', en: 'One of the 12 current members.' };

interface LocalizedIacsInput {
  id: string;
  abbr: string;
  nameEn: string;
  nameTr?: string;
  hq: { tr: string; en: string };
  countryCode: string;
  country: { tr: string; en: string };
  foundedYear: number;
  status: IacsStatus;
  statusLabel: { tr: string; en: string };
  statusNote: { tr: string; en: string };
  caelusSocietyId?: ClassificationSocietyId;
  sources: { tr: readonly string[]; en: readonly string[] };
}

const IACS_SEARCH_ALIASES = new Map<string, string>();

function makeIacsMember(spec: LocalizedIacsInput): IacsMember {
  IACS_SEARCH_ALIASES.set(
    spec.id,
    [
      spec.abbr,
      spec.nameEn,
      spec.nameTr ?? '',
      spec.hq.tr,
      spec.hq.en,
      spec.country.tr,
      spec.country.en,
      spec.countryCode,
    ].join(' ')
  );
  return {
    id: spec.id,
    abbr: spec.abbr,
    nameEn: spec.nameEn,
    ...(spec.nameTr ? { nameTr: spec.nameTr } : {}),
    get headquartersCity() {
      return pickLocaleText(spec.hq);
    },
    countryCode: spec.countryCode,
    get countryTr() {
      return pickLocaleText(spec.country);
    },
    foundedYear: spec.foundedYear,
    status: spec.status,
    get statusTr() {
      return pickLocaleText(spec.statusLabel);
    },
    get statusNoteTr() {
      return pickLocaleText(spec.statusNote);
    },
    ...(spec.caelusSocietyId ? { caelusSocietyId: spec.caelusSocietyId } : {}),
    get sourcesTr() {
      return pickLocaleText(spec.sources);
    },
  };
}

const DEFAULT_SOURCES = {
  tr: [SRC_IACS.tr, SRC_FOUND.tr],
  en: [SRC_IACS.en, SRC_FOUND.en],
};

export const IACS_MEMBERS: readonly IacsMember[] = [
  makeIacsMember({
    id: 'ABS',
    abbr: 'ABS',
    nameEn: 'American Bureau of Shipping',
    hq: { tr: 'Houston', en: 'Houston' },
    countryCode: 'US',
    country: { tr: 'ABD', en: 'United States' },
    foundedYear: 1862,
    status: 'member',
    statusLabel: STATUS_MEMBER,
    statusNote: NOTE_MEMBER,
    sources: DEFAULT_SOURCES,
  }),
  makeIacsMember({
    id: 'BV',
    abbr: 'BV',
    nameEn: 'Bureau Veritas',
    hq: { tr: 'Paris', en: 'Paris' },
    countryCode: 'FR',
    country: { tr: 'Fransa', en: 'France' },
    foundedYear: 1828,
    status: 'member',
    statusLabel: STATUS_MEMBER,
    statusNote: NOTE_MEMBER,
    caelusSocietyId: 'BUREAU_VERITAS',
    sources: DEFAULT_SOURCES,
  }),
  makeIacsMember({
    id: 'CCS',
    abbr: 'CCS',
    nameEn: 'China Classification Society',
    hq: { tr: 'Pekin', en: 'Beijing' },
    countryCode: 'CN',
    country: { tr: 'Çin', en: 'China' },
    foundedYear: 1956,
    status: 'member',
    statusLabel: STATUS_MEMBER,
    statusNote: NOTE_MEMBER,
    sources: DEFAULT_SOURCES,
  }),
  makeIacsMember({
    id: 'CRS',
    abbr: 'CRS',
    nameEn: 'Croatian Register of Shipping (Hrvatski registar brodova)',
    hq: { tr: 'Split', en: 'Split' },
    countryCode: 'HR',
    country: { tr: 'Hırvatistan', en: 'Croatia' },
    foundedYear: 1949,
    status: 'member',
    statusLabel: STATUS_MEMBER,
    statusNote: NOTE_MEMBER,
    sources: DEFAULT_SOURCES,
  }),
  makeIacsMember({
    id: 'DNV',
    abbr: 'DNV',
    nameEn: 'DNV (Det Norske Veritas)',
    hq: { tr: 'Høvik (Oslo)', en: 'Høvik (Oslo)' },
    countryCode: 'NO',
    country: { tr: 'Norveç', en: 'Norway' },
    foundedYear: 1864,
    status: 'member',
    statusLabel: STATUS_MEMBER,
    statusNote: NOTE_MEMBER,
    caelusSocietyId: 'DNV',
    sources: DEFAULT_SOURCES,
  }),
  makeIacsMember({
    id: 'IRS',
    abbr: 'IRS',
    nameEn: 'Indian Register of Shipping',
    hq: { tr: 'Mumbai', en: 'Mumbai' },
    countryCode: 'IN',
    country: { tr: 'Hindistan', en: 'India' },
    foundedYear: 1975,
    status: 'member',
    statusLabel: STATUS_MEMBER,
    statusNote: NOTE_MEMBER,
    sources: DEFAULT_SOURCES,
  }),
  makeIacsMember({
    id: 'KR',
    abbr: 'KR',
    nameEn: 'Korean Register',
    hq: { tr: 'Busan', en: 'Busan' },
    countryCode: 'KR',
    country: { tr: 'Güney Kore', en: 'South Korea' },
    foundedYear: 1960,
    status: 'member',
    statusLabel: STATUS_MEMBER,
    statusNote: NOTE_MEMBER,
    sources: DEFAULT_SOURCES,
  }),
  makeIacsMember({
    id: 'LR',
    abbr: 'LR',
    nameEn: "Lloyd's Register",
    hq: { tr: 'Londra', en: 'London' },
    countryCode: 'GB',
    country: { tr: 'Birleşik Krallık', en: 'United Kingdom' },
    foundedYear: 1760,
    status: 'member',
    statusLabel: STATUS_MEMBER,
    statusNote: NOTE_MEMBER,
    caelusSocietyId: 'LLOYDS_REGISTER',
    sources: DEFAULT_SOURCES,
  }),
  makeIacsMember({
    id: 'NK',
    abbr: 'NK (ClassNK)',
    nameEn: 'Nippon Kaiji Kyokai (ClassNK)',
    hq: { tr: 'Tokyo', en: 'Tokyo' },
    countryCode: 'JP',
    country: { tr: 'Japonya', en: 'Japan' },
    foundedYear: 1899,
    status: 'member',
    statusLabel: STATUS_MEMBER,
    statusNote: NOTE_MEMBER,
    sources: DEFAULT_SOURCES,
  }),
  makeIacsMember({
    id: 'PRS',
    abbr: 'PRS',
    nameEn: 'Polish Register of Shipping (Polski Rejestr Statków)',
    hq: { tr: 'Gdańsk', en: 'Gdańsk' },
    countryCode: 'PL',
    country: { tr: 'Polonya', en: 'Poland' },
    foundedYear: 1936,
    status: 'member',
    statusLabel: STATUS_MEMBER,
    statusNote: NOTE_MEMBER,
    sources: DEFAULT_SOURCES,
  }),
  makeIacsMember({
    id: 'RINA',
    abbr: 'RINA',
    nameEn: 'RINA Services (Registro Italiano Navale)',
    hq: { tr: 'Cenova', en: 'Genoa' },
    countryCode: 'IT',
    country: { tr: 'İtalya', en: 'Italy' },
    foundedYear: 1861,
    status: 'member',
    statusLabel: STATUS_MEMBER,
    statusNote: NOTE_MEMBER,
    caelusSocietyId: 'RINA',
    sources: DEFAULT_SOURCES,
  }),
  makeIacsMember({
    id: 'TL',
    abbr: 'TL',
    nameEn: 'Turk Loydu',
    nameTr: 'Türk Loydu',
    hq: { tr: 'İstanbul', en: 'Istanbul' },
    countryCode: 'TR',
    country: { tr: 'Türkiye', en: 'Turkey' },
    foundedYear: 1962,
    status: 'member',
    statusLabel: {
      tr: "IACS üyesi (1 Kasım 2023'ten beri)",
      en: 'IACS member (since 1 November 2023)',
    },
    statusNote: {
      tr: "IACS Konseyi, Türk Loydu'nu 1 Kasım 2023'te 12. üye olarak kabul etti. Basın haberlerine göre filo uyumu için geçiş süresi tanınmıştır; geçerli durum için iacs.org.uk üye sayfasını kontrol edin.",
      en: 'The IACS Council admitted Turk Loydu as its 12th member on 1 November 2023. Press reports note a transition period for fleet alignment; verify current status on iacs.org.uk.',
    },
    caelusSocietyId: 'TURK_LOYDU',
    sources: {
      tr: [
        SRC_IACS.tr,
        'Türk Loydu duyurusu (turkloydu.org) — IACS üyeliği',
        'Seatrade Maritime haberi — IACS Konseyi kararı',
        SRC_FOUND.tr,
      ],
      en: [
        SRC_IACS.en,
        'Turk Loydu announcement (turkloydu.org) — IACS membership',
        'Seatrade Maritime report — IACS Council decision',
        SRC_FOUND.en,
      ],
    },
  }),
  makeIacsMember({
    id: 'RS',
    abbr: 'RS',
    nameEn: 'Russian Maritime Register of Shipping',
    hq: { tr: 'Saint Petersburg', en: 'Saint Petersburg' },
    countryCode: 'RU',
    country: { tr: 'Rusya', en: 'Russia' },
    foundedYear: 1913,
    status: 'former',
    statusLabel: {
      tr: 'Eski üye — üyelik sona erdi (11 Mart 2022)',
      en: 'Former member — membership withdrawn (11 March 2022)',
    },
    statusNote: {
      tr: "IACS Konseyi, RS üyeliğini 11 Mart 2022'de derhal geçerli olacak şekilde sonlandırdı. Güncel 12 üye listesinde yer almaz.",
      en: 'The IACS Council terminated RS membership with immediate effect on 11 March 2022. Not included in the current 12-member roster.',
    },
    sources: {
      tr: ['IACS Konseyi kararı (11 Mart 2022) — RS ve Vikipedi kaydı', SRC_FOUND.tr],
      en: ['IACS Council decision (11 March 2022) — RS and Wikipedia record', SRC_FOUND.en],
    },
  }),
];

export const IACS_CURRENT_MEMBERS: readonly IacsMember[] = IACS_MEMBERS.filter(
  (m) => m.status === 'member'
);
export const IACS_FORMER_MEMBERS: readonly IacsMember[] = IACS_MEMBERS.filter(
  (m) => m.status === 'former'
);

/** Verification timestamp of reference roster (`asOf`). */
export const IACS_VERIFIED_AS_OF_ISO = '2026-12-01T00:00:00Z';

export type IacsScope = 'current' | 'former' | 'all';

/** Case- and diacritic-insensitive search normalization (including Turkish dotted/dotless I). */
export function normalizeSearch(s: string): string {
  return s
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .toLowerCase()
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/** Filters by name, abbreviation, city, or country (deterministic, preserves input order). */
export function filterIacsMembers(
  members: readonly IacsMember[],
  query: string,
  scope: IacsScope = 'current'
): IacsMember[] {
  const q = normalizeSearch(query);
  return members.filter((m) => {
    if (scope === 'current' && m.status !== 'member') return false;
    if (scope === 'former' && m.status !== 'former') return false;
    if (!q) return true;
    const hay = normalizeSearch(
      [
        m.abbr,
        m.nameEn,
        m.nameTr ?? '',
        m.headquartersCity,
        m.countryTr,
        m.countryCode,
        IACS_SEARCH_ALIASES.get(m.id) ?? '',
      ].join(' ')
    );
    return hay.includes(q);
  });
}

/** CAELUS ücret katsayısı tablosundaki karşılığı (5 klastan biri değilse null). */
export function iacsFeeProfile(member: IacsMember): ClassSocietyRuleProfile | null {
  return member.caelusSocietyId ? FIVE_CLASS_SOCIETIES[member.caelusSocietyId] : null;
}
