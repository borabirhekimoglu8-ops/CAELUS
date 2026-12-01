import {
  FIVE_CLASS_SOCIETIES,
  type ClassSocietyRuleProfile,
} from '../../commercial/salesAndClassMaintenance';
import type { ClassificationSocietyId } from '../../data/imoVesselsRegistry';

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

const SRC_IACS = 'IACS üye listesi (iacs.org.uk)';
const SRC_FOUND = 'Kuruluşun kurumsal sayfası / Vikipedi (kuruluş yılı, merkez)';

export const IACS_MEMBERS: readonly IacsMember[] = [
  {
    id: 'ABS',
    abbr: 'ABS',
    nameEn: 'American Bureau of Shipping',
    headquartersCity: 'Houston',
    countryCode: 'US',
    countryTr: 'ABD',
    foundedYear: 1862,
    status: 'member',
    statusTr: 'IACS üyesi',
    statusNoteTr: 'Güncel 12 üyeden biri.',
    sourcesTr: [SRC_IACS, SRC_FOUND],
  },
  {
    id: 'BV',
    abbr: 'BV',
    nameEn: 'Bureau Veritas',
    headquartersCity: 'Paris',
    countryCode: 'FR',
    countryTr: 'Fransa',
    foundedYear: 1828,
    status: 'member',
    statusTr: 'IACS üyesi',
    statusNoteTr: 'Güncel 12 üyeden biri.',
    caelusSocietyId: 'BUREAU_VERITAS',
    sourcesTr: [SRC_IACS, SRC_FOUND],
  },
  {
    id: 'CCS',
    abbr: 'CCS',
    nameEn: 'China Classification Society',
    headquartersCity: 'Pekin',
    countryCode: 'CN',
    countryTr: 'Çin',
    foundedYear: 1956,
    status: 'member',
    statusTr: 'IACS üyesi',
    statusNoteTr: 'Güncel 12 üyeden biri.',
    sourcesTr: [SRC_IACS, SRC_FOUND],
  },
  {
    id: 'CRS',
    abbr: 'CRS',
    nameEn: 'Croatian Register of Shipping (Hrvatski registar brodova)',
    headquartersCity: 'Split',
    countryCode: 'HR',
    countryTr: 'Hırvatistan',
    foundedYear: 1949,
    status: 'member',
    statusTr: 'IACS üyesi',
    statusNoteTr: 'Güncel 12 üyeden biri.',
    sourcesTr: [SRC_IACS, SRC_FOUND],
  },
  {
    id: 'DNV',
    abbr: 'DNV',
    nameEn: 'DNV (Det Norske Veritas)',
    headquartersCity: 'Høvik (Oslo)',
    countryCode: 'NO',
    countryTr: 'Norveç',
    foundedYear: 1864,
    status: 'member',
    statusTr: 'IACS üyesi',
    statusNoteTr: 'Güncel 12 üyeden biri.',
    caelusSocietyId: 'DNV',
    sourcesTr: [SRC_IACS, SRC_FOUND],
  },
  {
    id: 'IRS',
    abbr: 'IRS',
    nameEn: 'Indian Register of Shipping',
    headquartersCity: 'Mumbai',
    countryCode: 'IN',
    countryTr: 'Hindistan',
    foundedYear: 1975,
    status: 'member',
    statusTr: 'IACS üyesi',
    statusNoteTr: 'Güncel 12 üyeden biri.',
    sourcesTr: [SRC_IACS, SRC_FOUND],
  },
  {
    id: 'KR',
    abbr: 'KR',
    nameEn: 'Korean Register',
    headquartersCity: 'Busan',
    countryCode: 'KR',
    countryTr: 'Güney Kore',
    foundedYear: 1960,
    status: 'member',
    statusTr: 'IACS üyesi',
    statusNoteTr: 'Güncel 12 üyeden biri.',
    sourcesTr: [SRC_IACS, SRC_FOUND],
  },
  {
    id: 'LR',
    abbr: 'LR',
    nameEn: "Lloyd's Register",
    headquartersCity: 'Londra',
    countryCode: 'GB',
    countryTr: 'Birleşik Krallık',
    foundedYear: 1760,
    status: 'member',
    statusTr: 'IACS üyesi',
    statusNoteTr: 'Güncel 12 üyeden biri.',
    caelusSocietyId: 'LLOYDS_REGISTER',
    sourcesTr: [SRC_IACS, SRC_FOUND],
  },
  {
    id: 'NK',
    abbr: 'NK (ClassNK)',
    nameEn: 'Nippon Kaiji Kyokai (ClassNK)',
    headquartersCity: 'Tokyo',
    countryCode: 'JP',
    countryTr: 'Japonya',
    foundedYear: 1899,
    status: 'member',
    statusTr: 'IACS üyesi',
    statusNoteTr: 'Güncel 12 üyeden biri.',
    sourcesTr: [SRC_IACS, SRC_FOUND],
  },
  {
    id: 'PRS',
    abbr: 'PRS',
    nameEn: 'Polish Register of Shipping (Polski Rejestr Statków)',
    headquartersCity: 'Gdańsk',
    countryCode: 'PL',
    countryTr: 'Polonya',
    foundedYear: 1936,
    status: 'member',
    statusTr: 'IACS üyesi',
    statusNoteTr: 'Güncel 12 üyeden biri.',
    sourcesTr: [SRC_IACS, SRC_FOUND],
  },
  {
    id: 'RINA',
    abbr: 'RINA',
    nameEn: 'RINA Services (Registro Italiano Navale)',
    headquartersCity: 'Cenova',
    countryCode: 'IT',
    countryTr: 'İtalya',
    foundedYear: 1861,
    status: 'member',
    statusTr: 'IACS üyesi',
    statusNoteTr: 'Güncel 12 üyeden biri.',
    caelusSocietyId: 'RINA',
    sourcesTr: [SRC_IACS, SRC_FOUND],
  },
  {
    id: 'TL',
    abbr: 'TL',
    nameEn: 'Türk Loydu',
    nameTr: 'Türk Loydu',
    headquartersCity: 'İstanbul',
    countryCode: 'TR',
    countryTr: 'Türkiye',
    foundedYear: 1962,
    status: 'member',
    statusTr: 'IACS üyesi (1 Kasım 2023\'ten beri)',
    statusNoteTr:
      "IACS Konseyi, Türk Loydu'nu 1 Kasım 2023'te 12. üye olarak kabul etti. Basın haberlerine göre filo uyumu için geçiş süresi tanınmıştır; geçerli durum için iacs.org.uk üye sayfasını kontrol edin.",
    caelusSocietyId: 'TURK_LOYDU',
    sourcesTr: [
      SRC_IACS,
      'Türk Loydu duyurusu (turkloydu.org) — IACS üyeliği',
      'Seatrade Maritime haberi — IACS Konseyi kararı',
      SRC_FOUND,
    ],
  },
  {
    id: 'RS',
    abbr: 'RS',
    nameEn: 'Russian Maritime Register of Shipping',
    headquartersCity: 'Saint Petersburg',
    countryCode: 'RU',
    countryTr: 'Rusya',
    foundedYear: 1913,
    status: 'former',
    statusTr: 'Eski üye — üyelik sona erdi (11 Mart 2022)',
    statusNoteTr:
      'IACS Konseyi, RS üyeliğini 11 Mart 2022\'de derhal geçerli olacak şekilde sonlandırdı. Güncel 12 üye listesinde yer almaz.',
    sourcesTr: [
      'IACS Konseyi kararı (11 Mart 2022) — RS ve Vikipedi kaydı',
      SRC_FOUND,
    ],
  },
];

export const IACS_CURRENT_MEMBERS: readonly IacsMember[] = IACS_MEMBERS.filter(
  (m) => m.status === 'member'
);
export const IACS_FORMER_MEMBERS: readonly IacsMember[] = IACS_MEMBERS.filter(
  (m) => m.status === 'former'
);

/** Kayıtların doğrulandığı tarih (referans tablo `asOf`). */
export const IACS_VERIFIED_AS_OF_ISO = '2026-12-01T00:00:00Z';

export type IacsScope = 'current' | 'former' | 'all';

/** Türkçe/aksan duyarsız arama normalleştirmesi. */
export function normalizeSearch(s: string): string {
  return s
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/** Ad, kısaltma, şehir ya da ülkeye göre filtreler (deterministik, giriş sırası korunur). */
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
      [m.abbr, m.nameEn, m.nameTr ?? '', m.headquartersCity, m.countryTr, m.countryCode].join(' ')
    );
    return hay.includes(q);
  });
}

/** CAELUS ücret katsayısı tablosundaki karşılığı (5 klastan biri değilse null). */
export function iacsFeeProfile(member: IacsMember): ClassSocietyRuleProfile | null {
  return member.caelusSocietyId ? FIVE_CLASS_SOCIETIES[member.caelusSocietyId] : null;
}
