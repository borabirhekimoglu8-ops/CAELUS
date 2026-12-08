/**
 * Gemi sertifika takvimi motoru (saf TypeScript, deterministik).
 *
 * Tarihler 'YYYY-MM-DD' metni olarak tutulur; "bugün" Europe/Istanbul (UTC+3) takvim günüdür
 * ve her zaman çağıran tarafından verilen `now` ile hesaplanır (Date.now() kullanılmaz).
 * Üretim kodunda uydurma sertifika tarihi yoktur; tarihler `localEntityRegistry` kasasından
 * veya kullanıcı girişinden okunur.
 */
import { localEntityRegistry } from '../../data/localEntityRegistry';
import { pickLocaleText } from '../../i18n/activeLocale';

const MS_DAY = 86_400_000;
const ISTANBUL_OFFSET_MS = 3 * 3_600_000;

export type CertBucketId = 'expired' | 'd30' | 'd60' | 'd90' | 'later';

export const CERT_BUCKETS: readonly {
  id: CertBucketId;
  labelTr: string;
  tone: 'risk' | 'warn' | 'info' | 'ok';
}[] = [
  {
    id: 'expired',
    get labelTr() {
      return pickLocaleText({ tr: 'Süresi doldu', en: 'Expired', el: 'Έληξε', fr: 'Expiré' });
    },
    tone: 'risk',
  },
  {
    id: 'd30',
    get labelTr() {
      return pickLocaleText({ tr: '≤30 gün', en: '≤30 days', el: '≤30 ημ.', fr: '≤30 j' });
    },
    tone: 'warn',
  },
  {
    id: 'd60',
    get labelTr() {
      return pickLocaleText({ tr: '≤60 gün', en: '≤60 days', el: '≤60 ημ.', fr: '≤60 j' });
    },
    tone: 'warn',
  },
  {
    id: 'd90',
    get labelTr() {
      return pickLocaleText({ tr: '≤90 gün', en: '≤90 days', el: '≤90 ημ.', fr: '≤90 j' });
    },
    tone: 'info',
  },
  {
    id: 'later',
    get labelTr() {
      return pickLocaleText({ tr: '>90 gün', en: '>90 days', el: '>90 ημ.', fr: '>90 j' });
    },
    tone: 'ok',
  },
];

export const BUCKET_LABEL_TR: Record<CertBucketId, string> = {
  get expired() {
    return CERT_BUCKETS[0].labelTr;
  },
  get d30() {
    return CERT_BUCKETS[1].labelTr;
  },
  get d60() {
    return CERT_BUCKETS[2].labelTr;
  },
  get d90() {
    return CERT_BUCKETS[3].labelTr;
  },
  get later() {
    return CERT_BUCKETS[4].labelTr;
  },
};

export const SAMPLE_LABEL_TR = 'Vault record pending — enter your certificate expiry dates';

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isoToDay(iso: string): number {
  const m = ISO_RE.exec(iso);
  if (!m) return Number.NaN;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) {
    return Number.NaN;
  }
  return Math.round(t / MS_DAY);
}

export function dayToIso(day: number): string {
  const d = new Date(day * MS_DAY);
  const y = String(d.getUTCFullYear()).padStart(4, '0');
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

export function todayIstanbulDay(now: Date): number {
  return Math.floor((now.getTime() + ISTANBUL_OFFSET_MS) / MS_DAY);
}

export function todayIstanbulIso(now: Date): string {
  return dayToIso(todayIstanbulDay(now));
}

export function addMonthsIso(iso: string, months: number): string {
  const m = ISO_RE.exec(iso);
  if (!m) return iso;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const total = y * 12 + mo + months;
  const ny = Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return dayToIso(Math.round(Date.UTC(ny, nm, Math.min(d, last)) / MS_DAY));
}

export function formatDateTr(iso: string): string {
  const m = ISO_RE.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '—';
}

export function excelSerial(iso: string): number {
  return isoToDay(iso) + 25569;
}

const MONTH_SHORT_BY_LOCALE: Record<'tr' | 'en' | 'el' | 'fr', readonly string[]> = {
  tr: ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  el: ['Ιαν', 'Φεβ', 'Μαρ', 'Απρ', 'Μαΐ', 'Ιουν', 'Ιουλ', 'Αυγ', 'Σεπ', 'Οκτ', 'Νοε', 'Δεκ'],
  fr: ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'],
};

export const MONTH_SHORT_TR: readonly string[] = new Proxy(
  MONTH_SHORT_BY_LOCALE.en as unknown as string[],
  {
    get(_target, prop) {
      const arr = pickLocaleText(MONTH_SHORT_BY_LOCALE);
      const val = Reflect.get(arr, prop, arr);
      return typeof val === 'function' ? val.bind(arr) : val;
    },
    ownKeys() {
      return Reflect.ownKeys(pickLocaleText(MONTH_SHORT_BY_LOCALE));
    },
    getOwnPropertyDescriptor(_target, prop) {
      return Reflect.getOwnPropertyDescriptor(pickLocaleText(MONTH_SHORT_BY_LOCALE), prop);
    },
  }
);

export function bucketOf(daysRemaining: number | null): CertBucketId {
  if (daysRemaining === null || !Number.isFinite(daysRemaining)) return 'later';
  if (daysRemaining < 0) return 'expired';
  if (daysRemaining <= 30) return 'd30';
  if (daysRemaining <= 60) return 'd60';
  if (daysRemaining <= 90) return 'd90';
  return 'later';
}

export type SurveyRule = 'annual' | 'intermediate' | 'none';

export interface CertDef {
  id: string;
  titleTr: string;
  regimeTr: string;
  validityTr: string;
  validityYears: number | null;
  surveyRule: SurveyRule;
  basisTr: string;
  sampleIssuedIso: string | null;
  sampleExpiryIso: string | null;
  reliability: number;
}

interface LocalizedCertDefInput {
  id: string;
  title: { tr: string; en: string };
  regime: { tr: string; en: string };
  validity: { tr: string; en: string };
  validityYears: number | null;
  surveyRule: SurveyRule;
  basis: { tr: string; en: string };
  sampleIssuedIso: string | null;
  sampleExpiryIso: string | null;
  reliability: number;
}

function makeCertDef(spec: LocalizedCertDefInput): CertDef {
  return {
    id: spec.id,
    get titleTr() {
      return pickLocaleText(spec.title);
    },
    get regimeTr() {
      return pickLocaleText(spec.regime);
    },
    get validityTr() {
      return pickLocaleText(spec.validity);
    },
    validityYears: spec.validityYears,
    surveyRule: spec.surveyRule,
    get basisTr() {
      return pickLocaleText(spec.basis);
    },
    sampleIssuedIso: spec.sampleIssuedIso,
    sampleExpiryIso: spec.sampleExpiryIso,
    reliability: spec.reliability,
  };
}

/** Statutory/class certificate schema — no fabricated issue/expiry dates in production (`null`). */
export const CERT_DEFS: readonly CertDef[] = [
  makeCertDef({
    id: 'pssc',
    title: {
      tr: 'SOLAS Yolcu Gemisi Güvenlik Sertifikası',
      en: 'SOLAS Passenger Ship Safety Certificate',
    },
    regime: { tr: 'SOLAS 74', en: 'SOLAS 74' },
    validity: { tr: 'En çok 12 ay', en: 'Maximum 12 months' },
    validityYears: 1,
    surveyRule: 'none',
    basis: {
      tr: 'SOLAS 74 Böl. I, Kural 14: yolcu gemisi güvenlik sertifikası en çok 12 ay geçerlidir.',
      en: 'SOLAS 74 Ch. I, Reg. 14: Passenger Ship Safety Certificate is valid for at most 12 months.',
    },
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  }),
  makeCertDef({
    id: 'hsc_safety',
    title: { tr: 'HSC Güvenlik Sertifikası', en: 'HSC Safety Certificate' },
    regime: { tr: 'HSC Kodu', en: 'HSC Code' },
    validity: { tr: 'En çok 12 ay', en: 'Maximum 12 months' },
    validityYears: 1,
    surveyRule: 'none',
    basis: {
      tr: 'HSC Kodu Böl. 1.8: sertifika en çok 12 ay geçerlidir; yıllık yenileme.',
      en: 'HSC Code Sec. 1.8: certificate is valid for at most 12 months; annual renewal.',
    },
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  }),
  makeCertDef({
    id: 'hsc_permit',
    title: { tr: 'HSC Çalıştırma İzni', en: 'HSC Permit to Operate' },
    regime: { tr: 'HSC Kodu', en: 'HSC Code' },
    validity: { tr: 'En çok 12 ay', en: 'Maximum 12 months' },
    validityYears: 1,
    surveyRule: 'none',
    basis: {
      tr: 'HSC Kodu Böl. 1.9: çalıştırma izni bayrak/liman idaresince verilir; HSC sertifikasıyla birlikte yenilenir.',
      en: 'HSC Code Sec. 1.9: Permit to Operate is issued by flag/port administration and renewed alongside the HSC certificate.',
    },
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  }),
  makeCertDef({
    id: 'class',
    title: { tr: 'Klas Sertifikası', en: 'Certificate of Class' },
    regime: { tr: 'Klas kuralları', en: 'Class rules' },
    validity: { tr: '5 yıl + yıllık sörvey', en: '5 years + annual survey' },
    validityYears: 5,
    surveyRule: 'annual',
    basis: {
      tr: 'Klas kuruluşu kuralları ve IACS/HSSC sistemi: 5 yıllık sertifika, yıllık sörvey yıldönümü ±3 ay.',
      en: 'Classification society rules and IACS/HSSC system: 5-year certificate with annual survey window ±3 months around anniversary.',
    },
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  }),
  makeCertDef({
    id: 'load_line',
    title: {
      tr: 'Uluslararası Yükleme Hattı Sertifikası',
      en: 'International Load Line Certificate',
    },
    regime: { tr: 'Yükleme Hattı 1966', en: 'Load Lines 1966' },
    validity: { tr: '5 yıl + yıllık muayene', en: '5 years + annual inspection' },
    validityYears: 5,
    surveyRule: 'annual',
    basis: {
      tr: 'Yükleme Hattı Sözleşmesi 1966, Madde 19 ve Ek I Kural 14: yıllık muayene yıldönümü ±3 ay.',
      en: 'Load Lines Convention 1966, Art. 19 and Annex I Reg. 14: annual inspection window ±3 months around anniversary.',
    },
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  }),
  makeCertDef({
    id: 'iopp',
    title: {
      tr: 'IOPP (Petrol Kirliliğini Önleme)',
      en: 'IOPP (Oil Pollution Prevention)',
    },
    regime: { tr: 'MARPOL Ek I', en: 'MARPOL Annex I' },
    validity: { tr: '5 yıl + yıllık sörvey', en: '5 years + annual survey' },
    validityYears: 5,
    surveyRule: 'annual',
    basis: {
      tr: 'MARPOL Ek I Kural 6 ve 10: yıllık sörvey yıldönümü ±3 ay; en çok 5 yıl.',
      en: 'MARPOL Annex I Reg. 6 & 10: annual survey ±3 months around anniversary; maximum 5 years.',
    },
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  }),
  makeCertDef({
    id: 'ism_doc',
    title: { tr: 'ISM Uygunluk Belgesi (DOC)', en: 'ISM Document of Compliance (DOC)' },
    regime: { tr: 'ISM Kodu', en: 'ISM Code' },
    validity: { tr: '5 yıl + yıllık doğrulama', en: '5 years + annual verification' },
    validityYears: 5,
    surveyRule: 'annual',
    basis: {
      tr: 'ISM Kodu Madde 13: işletmeci belgesi 5 yıl; yıllık doğrulama yıldönümü ±3 ay.',
      en: 'ISM Code Clause 13: company DOC valid for 5 years; annual verification ±3 months around anniversary.',
    },
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  }),
  makeCertDef({
    id: 'ism_smc',
    title: {
      tr: 'ISM Emniyet Yönetim Sertifikası (SMC)',
      en: 'ISM Safety Management Certificate (SMC)',
    },
    regime: { tr: 'ISM Kodu', en: 'ISM Code' },
    validity: { tr: '5 yıl + ara doğrulama', en: '5 years + intermediate verification' },
    validityYears: 5,
    surveyRule: 'intermediate',
    basis: {
      tr: 'ISM Kodu Madde 13: gemi sertifikası 5 yıl; ara doğrulama 2. ile 3. yıldönümü arası.',
      en: 'ISM Code Clause 13: ship SMC valid for 5 years; intermediate verification between 2nd and 3rd anniversary.',
    },
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  }),
  makeCertDef({
    id: 'issc',
    title: {
      tr: 'ISPS Gemi Güvenlik Sertifikası (ISSC)',
      en: 'ISPS International Ship Security Certificate (ISSC)',
    },
    regime: { tr: 'ISPS Kodu', en: 'ISPS Code' },
    validity: { tr: '5 yıl + ara doğrulama', en: '5 years + intermediate verification' },
    validityYears: 5,
    surveyRule: 'intermediate',
    basis: {
      tr: 'ISPS Kodu Kısım A 19.1.1: ara doğrulama 2. ile 3. yıldönümü arası; sertifika en çok 5 yıl.',
      en: 'ISPS Code Part A 19.1.1: intermediate verification between 2nd and 3rd anniversary; maximum 5 years.',
    },
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  }),
  makeCertDef({
    id: 'mlc',
    title: {
      tr: 'MLC Denizcilik Çalışma Sertifikası (DMLC)',
      en: 'MLC Maritime Labour Certificate (DMLC)',
    },
    regime: { tr: 'MLC 2006', en: 'MLC 2006' },
    validity: { tr: '5 yıl + ara inceleme', en: '5 years + intermediate inspection' },
    validityYears: 5,
    surveyRule: 'intermediate',
    basis: {
      tr: 'MLC 2006 Standart A5.1.3: sertifika en çok 5 yıl; ara inceleme 2. ile 3. yıldönümü arası.',
      en: 'MLC 2006 Standard A5.1.3: maximum 5 years; intermediate inspection between 2nd and 3rd anniversary.',
    },
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  }),
  makeCertDef({
    id: 'ispp',
    title: {
      tr: 'Atık Su Kirliliğini Önleme Sertifikası (ISPP)',
      en: 'International Sewage Pollution Prevention Certificate (ISPP)',
    },
    regime: { tr: 'MARPOL Ek IV', en: 'MARPOL Annex IV' },
    validity: { tr: 'En çok 5 yıl', en: 'Maximum 5 years' },
    validityYears: 5,
    surveyRule: 'none',
    basis: {
      tr: 'MARPOL Ek IV Kural 4–5: ilk ve yenileme sörveyi; en çok 5 yıl geçerli.',
      en: 'MARPOL Annex IV Reg. 4–5: initial and renewal survey; valid for at most 5 years.',
    },
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  }),
  makeCertDef({
    id: 'iapp',
    title: {
      tr: 'Hava Kirliliğini Önleme Sertifikası (IAPP)',
      en: 'International Air Pollution Prevention Certificate (IAPP)',
    },
    regime: { tr: 'MARPOL Ek VI', en: 'MARPOL Annex VI' },
    validity: { tr: '5 yıl + yıllık sörvey', en: '5 years + annual survey' },
    validityYears: 5,
    surveyRule: 'annual',
    basis: {
      tr: 'MARPOL Ek VI Kural 5: yıllık sörvey yıldönümü ±3 ay; en çok 5 yıl.',
      en: 'MARPOL Annex VI Reg. 5: annual survey ±3 months around anniversary; maximum 5 years.',
    },
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  }),
  makeCertDef({
    id: 'gmdss',
    title: { tr: 'GMDSS / Gemi Telsiz Ruhsatı', en: 'GMDSS / Ship Radio Station Licence' },
    regime: { tr: 'SOLAS Böl. IV', en: 'SOLAS Ch. IV' },
    validity: { tr: 'İdare belirler (tipik 12 ay)', en: 'Per administration (typically 12 months)' },
    validityYears: 1,
    surveyRule: 'none',
    basis: {
      tr: 'SOLAS Böl. IV (GMDSS) ve ulusal telsiz ruhsatı; geçerlilik süresini ruhsat veren idare belirler.',
      en: 'SOLAS Ch. IV (GMDSS) and national radio licence; validity is set by the issuing administration.',
    },
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 85,
  }),
  makeCertDef({
    id: 'safe_manning',
    title: {
      tr: 'Asgari Emniyet Mürettebatı Belgesi',
      en: 'Minimum Safe Manning Document',
    },
    regime: { tr: 'SOLAS V/14', en: 'SOLAS V/14' },
    validity: { tr: 'Bayrak idaresine göre', en: 'Per flag administration' },
    validityYears: 5,
    surveyRule: 'none',
    basis: {
      tr: 'SOLAS Kural V/14.2 ve IMO Kararı A.1047(27): belgeyi bayrak idaresi düzenler; süre idareye bağlıdır.',
      en: 'SOLAS Reg. V/14.2 and IMO Res. A.1047(27): issued by the flag administration; validity depends on the administration.',
    },
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 85,
  }),
  makeCertDef({
    id: 'tonnage',
    title: {
      tr: 'Uluslararası Tonilato Sertifikası',
      en: 'International Tonnage Certificate (1969)',
    },
    regime: { tr: 'Tonaj Sözleşmesi 1969', en: 'Tonnage Convention 1969' },
    validity: {
      tr: 'Süresiz (tonaj değişmedikçe)',
      en: 'Permanent (unless tonnage changes)',
    },
    validityYears: null,
    surveyRule: 'none',
    basis: {
      tr: 'Uluslararası Tonaj Ölçüm Sözleşmesi 1969, Madde 7: gemide tonaj değiştiren yapısal değişiklik olmadıkça geçerlidir.',
      en: 'International Convention on Tonnage Measurement 1969, Art. 7: remains valid unless structural alterations change tonnage.',
    },
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 95,
  }),
  makeCertDef({
    id: 'pi',
    title: {
      tr: 'P&I Sigorta Girişi (Sivil Sorumluluk)',
      en: 'P&I Club Certificate of Entry (Civil Liability)',
    },
    regime: { tr: 'P&I kulübü', en: 'P&I Club' },
    validity: { tr: 'Poliçe yılı (12 ay)', en: 'Policy year (12 months)' },
    validityYears: 1,
    surveyRule: 'none',
    basis: {
      tr: 'P&I kulübü giriş belgesi; poliçe yılı kulübün şartlarına göre belirlenir.',
      en: 'P&I club certificate of entry; policy year is determined by club terms.',
    },
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 85,
  }),
  makeCertDef({
    id: 'bunker',
    title: {
      tr: 'Yakıt Kirliliği Sorumluluk Sertifikası',
      en: 'Bunker Oil Pollution Civil Liability Certificate',
    },
    regime: { tr: 'BUNKER 2001', en: 'BUNKER 2001' },
    validity: { tr: 'Sigorta poliçe süresince', en: 'Duration of insurance policy' },
    validityYears: 1,
    surveyRule: 'none',
    basis: {
      tr: 'Yakıt Kirliliği Hasarı Sivil Sorumluluk Sözleşmesi 2001, Madde 7: sigorta/teminat belgesi.',
      en: 'International Convention on Civil Liability for Bunker Oil Pollution Damage 2001, Art. 7: insurance/financial security certificate.',
    },
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 85,
  }),
  makeCertDef({
    id: 'pax_liability',
    title: {
      tr: 'Yolcu Sorumluluk Sigortası Sertifikası',
      en: 'Passenger Liability Insurance Certificate (Athens)',
    },
    regime: { tr: 'Atina Söz. / AB 392/2009', en: 'Athens Conv. / EU 392/2009' },
    validity: { tr: 'Sigorta poliçe süresince', en: 'Duration of insurance policy' },
    validityYears: 1,
    surveyRule: 'none',
    basis: {
      tr: 'Atina Sözleşmesi 2002 Madde 4bis ve AB 392/2009 sayılı Tüzük: yolcu sorumluluk sigortası belgesi.',
      en: 'Athens Convention 2002 Art. 4bis and Regulation (EC) No 392/2009: passenger liability insurance certificate.',
    },
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 85,
  }),
];

export interface SurveyWindow {
  kind: 'annual' | 'intermediate';
  anniversaryIso: string;
  openIso: string;
  closeIso: string;
  status: 'open' | 'upcoming';
  daysToOpen: number;
  daysToClose: number;
}

function windowStatus(openIso: string, closeIso: string, today: number) {
  const open = isoToDay(openIso);
  const close = isoToDay(closeIso);
  return {
    status: today >= open ? ('open' as const) : ('upcoming' as const),
    daysToOpen: Math.max(0, open - today),
    daysToClose: close - today,
    closeDay: close,
  };
}

export function nextSurveyWindow(
  rule: SurveyRule,
  validityYears: number | null,
  expiryIso: string,
  today: number
): SurveyWindow | null {
  if (!Number.isFinite(isoToDay(expiryIso)) || !validityYears) return null;
  if (rule === 'annual') {
    for (let j = validityYears - 1; j >= 1; j -= 1) {
      const anniv = addMonthsIso(expiryIso, -12 * j);
      const openIso = addMonthsIso(anniv, -3);
      const closeIso = addMonthsIso(anniv, 3);
      const st = windowStatus(openIso, closeIso, today);
      if (st.closeDay >= today) {
        return {
          kind: 'annual',
          anniversaryIso: anniv,
          openIso,
          closeIso,
          status: st.status,
          daysToOpen: st.daysToOpen,
          daysToClose: st.daysToClose,
        };
      }
    }
    return null;
  }
  if (rule === 'intermediate' && validityYears >= 5) {
    const second = addMonthsIso(expiryIso, -12 * (validityYears - 2));
    const openIso = second;
    const closeIso = addMonthsIso(expiryIso, -12 * (validityYears - 3));
    const st = windowStatus(openIso, closeIso, today);
    if (st.closeDay < today) return null;
    return {
      kind: 'intermediate',
      anniversaryIso: second,
      openIso,
      closeIso,
      status: st.status,
      daysToOpen: st.daysToOpen,
      daysToClose: st.daysToClose,
    };
  }
  return null;
}

export interface CertEvaluation {
  def: CertDef;
  issuedIso: string | null;
  expiryIso: string | null;
  todayIso: string;
  daysRemaining: number | null;
  bucket: CertBucketId;
  window: SurveyWindow | null;
  renewalOpenIso: string | null;
  edited: boolean;
}

export function evaluateCertificate(
  def: CertDef,
  expiryIso: string | null,
  today: number,
  edited = false,
  issuedIsoOverride: string | null = null
): CertEvaluation {
  const expiryDay = expiryIso ? isoToDay(expiryIso) : Number.NaN;
  const valid = expiryIso !== null && Number.isFinite(expiryDay);
  const daysRemaining = valid ? expiryDay - today : null;
  return {
    def,
    issuedIso: issuedIsoOverride ?? def.sampleIssuedIso,
    expiryIso: valid ? expiryIso : null,
    todayIso: dayToIso(today),
    daysRemaining,
    bucket: bucketOf(daysRemaining),
    window: valid ? nextSurveyWindow(def.surveyRule, def.validityYears, expiryIso, today) : null,
    renewalOpenIso: valid ? addMonthsIso(expiryIso, -3) : null,
    edited,
  };
}

export function evaluateAllCertificates(
  now: Date,
  overrides: Readonly<Record<string, string>> = {},
  defs: readonly CertDef[] = CERT_DEFS
): CertEvaluation[] {
  const today = todayIstanbulDay(now);
  return defs.map((d) => {
    const vaultEnv = localEntityRegistry.getCertificateRecord(d.id);
    const vaultExpiry = vaultEnv?.value.expiryIso ?? d.sampleExpiryIso;
    const vaultIssued = vaultEnv?.value.issuedIso ?? d.sampleIssuedIso;
    const o = overrides[d.id];
    const hasOverride = o !== undefined && Number.isFinite(isoToDay(o));
    const edited = hasOverride ? o !== vaultExpiry : Boolean(vaultEnv && vaultEnv.status === 'FRESH');
    const expiry = hasOverride ? o : vaultExpiry;
    return evaluateCertificate(d, expiry, today, edited, vaultIssued);
  });
}

export function bucketCounts(evals: readonly CertEvaluation[]): Record<CertBucketId, number> {
  const out: Record<CertBucketId, number> = { expired: 0, d30: 0, d60: 0, d90: 0, later: 0 };
  for (const e of evals) out[e.bucket] += 1;
  return out;
}

export interface CalendarMonth {
  key: string;
  year: number;
  month: number;
  labelTr: string;
  shortTr: string;
  expiryIds: string[];
  windowIds: string[];
}

export function monthKeyOf(iso: string): string {
  return iso.slice(0, 7);
}

export function buildCalendar(
  evals: readonly CertEvaluation[],
  now: Date,
  months = 12
): CalendarMonth[] {
  const startIso = todayIstanbulIso(now);
  const y0 = Number(startIso.slice(0, 4));
  const m0 = Number(startIso.slice(5, 7)) - 1;
  const out: CalendarMonth[] = [];
  for (let i = 0; i < months; i += 1) {
    const total = y0 * 12 + m0 + i;
    const year = Math.floor(total / 12);
    const month = (total % 12) + 1;
    const key = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
    const shortTr = MONTH_SHORT_TR[month - 1];
    const expiryIds = evals
      .filter((e) => e.expiryIso && monthKeyOf(e.expiryIso) === key)
      .map((e) => e.def.id);
    const windowIds = evals
      .filter(
        (e) => e.window && monthKeyOf(e.window.openIso) <= key && key <= monthKeyOf(e.window.closeIso)
      )
      .map((e) => e.def.id);
    out.push({ key, year, month, labelTr: `${shortTr} ${year}`, shortTr, expiryIds, windowIds });
  }
  return out;
}
