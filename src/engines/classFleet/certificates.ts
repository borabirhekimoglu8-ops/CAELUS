/**
 * Gemi sertifika takvimi motoru (saf TypeScript, deterministik).
 *
 * Tarihler 'YYYY-MM-DD' metni olarak tutulur; "bugün" Europe/Istanbul (UTC+3) takvim günüdür
 * ve her zaman çağıran tarafından verilen `now` ile hesaplanır (Date.now() kullanılmaz).
 * Üretim kodunda uydurma sertifika tarihi yoktur; tarihler `localEntityRegistry` kasasından
 * veya kullanıcı girişinden okunur.
 */
import { localEntityRegistry } from '../../data/localEntityRegistry';

const MS_DAY = 86_400_000;
const ISTANBUL_OFFSET_MS = 3 * 3_600_000;

export type CertBucketId = 'expired' | 'd30' | 'd60' | 'd90' | 'later';

export const CERT_BUCKETS: readonly {
  id: CertBucketId;
  labelTr: string;
  tone: 'risk' | 'warn' | 'info' | 'ok';
}[] = [
  { id: 'expired', labelTr: 'Süresi doldu', tone: 'risk' },
  { id: 'd30', labelTr: '≤30 gün', tone: 'warn' },
  { id: 'd60', labelTr: '≤60 gün', tone: 'warn' },
  { id: 'd90', labelTr: '≤90 gün', tone: 'info' },
  { id: 'later', labelTr: '>90 gün', tone: 'ok' },
];

export const BUCKET_LABEL_TR: Record<CertBucketId, string> = Object.fromEntries(
  CERT_BUCKETS.map((b) => [b.id, b.labelTr])
) as Record<CertBucketId, string>;

export const SAMPLE_LABEL_TR = 'Kasa Kaydı Bekleniyor — sertifika bitiş tarihlerinizi girin';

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

export const MONTH_SHORT_TR: readonly string[] = [
  'Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara',
];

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

/** Resmi yasal/klas belge şeması — üretimde uydurma düzenlenme/bitiş tarihi yoktur (`null`). */
export const CERT_DEFS: readonly CertDef[] = [
  {
    id: 'pssc',
    titleTr: 'SOLAS Yolcu Gemisi Güvenlik Sertifikası',
    regimeTr: 'SOLAS 74',
    validityTr: 'En çok 12 ay',
    validityYears: 1,
    surveyRule: 'none',
    basisTr: 'SOLAS 74 Böl. I, Kural 14: yolcu gemisi güvenlik sertifikası en çok 12 ay geçerlidir.',
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  },
  {
    id: 'hsc_safety',
    titleTr: 'HSC Güvenlik Sertifikası',
    regimeTr: 'HSC Kodu',
    validityTr: 'En çok 12 ay',
    validityYears: 1,
    surveyRule: 'none',
    basisTr: 'HSC Kodu Böl. 1.8: sertifika en çok 12 ay geçerlidir; yıllık yenileme.',
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  },
  {
    id: 'hsc_permit',
    titleTr: 'HSC Çalıştırma İzni',
    regimeTr: 'HSC Kodu',
    validityTr: 'En çok 12 ay',
    validityYears: 1,
    surveyRule: 'none',
    basisTr: 'HSC Kodu Böl. 1.9: çalıştırma izni bayrak/liman idaresince verilir; HSC sertifikasıyla birlikte yenilenir.',
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  },
  {
    id: 'class',
    titleTr: 'Klas Sertifikası',
    regimeTr: 'Klas kuralları',
    validityTr: '5 yıl + yıllık sörvey',
    validityYears: 5,
    surveyRule: 'annual',
    basisTr: 'Klas kuruluşu kuralları ve IACS/HSSC sistemi: 5 yıllık sertifika, yıllık sörvey yıldönümü ±3 ay.',
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  },
  {
    id: 'load_line',
    titleTr: 'Uluslararası Yükleme Hattı Sertifikası',
    regimeTr: 'Yükleme Hattı 1966',
    validityTr: '5 yıl + yıllık muayene',
    validityYears: 5,
    surveyRule: 'annual',
    basisTr: 'Yükleme Hattı Sözleşmesi 1966, Madde 19 ve Ek I Kural 14: yıllık muayene yıldönümü ±3 ay.',
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  },
  {
    id: 'iopp',
    titleTr: 'IOPP (Petrol Kirliliğini Önleme)',
    regimeTr: 'MARPOL Ek I',
    validityTr: '5 yıl + yıllık sörvey',
    validityYears: 5,
    surveyRule: 'annual',
    basisTr: 'MARPOL Ek I Kural 6 ve 10: yıllık sörvey yıldönümü ±3 ay; en çok 5 yıl.',
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  },
  {
    id: 'ism_doc',
    titleTr: 'ISM Uygunluk Belgesi (DOC)',
    regimeTr: 'ISM Kodu',
    validityTr: '5 yıl + yıllık doğrulama',
    validityYears: 5,
    surveyRule: 'annual',
    basisTr: 'ISM Kodu Madde 13: işletmeci belgesi 5 yıl; yıllık doğrulama yıldönümü ±3 ay.',
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  },
  {
    id: 'ism_smc',
    titleTr: 'ISM Emniyet Yönetim Sertifikası (SMC)',
    regimeTr: 'ISM Kodu',
    validityTr: '5 yıl + ara doğrulama',
    validityYears: 5,
    surveyRule: 'intermediate',
    basisTr: 'ISM Kodu Madde 13: gemi sertifikası 5 yıl; ara doğrulama 2. ile 3. yıldönümü arası.',
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  },
  {
    id: 'issc',
    titleTr: 'ISPS Gemi Güvenlik Sertifikası (ISSC)',
    regimeTr: 'ISPS Kodu',
    validityTr: '5 yıl + ara doğrulama',
    validityYears: 5,
    surveyRule: 'intermediate',
    basisTr: 'ISPS Kodu Kısım A 19.1.1: ara doğrulama 2. ile 3. yıldönümü arası; sertifika en çok 5 yıl.',
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  },
  {
    id: 'mlc',
    titleTr: 'MLC Denizcilik Çalışma Sertifikası (DMLC)',
    regimeTr: 'MLC 2006',
    validityTr: '5 yıl + ara inceleme',
    validityYears: 5,
    surveyRule: 'intermediate',
    basisTr: 'MLC 2006 Standart A5.1.3: sertifika en çok 5 yıl; ara inceleme 2. ile 3. yıldönümü arası.',
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  },
  {
    id: 'ispp',
    titleTr: 'Atık Su Kirliliğini Önleme Sertifikası (ISPP)',
    regimeTr: 'MARPOL Ek IV',
    validityTr: 'En çok 5 yıl',
    validityYears: 5,
    surveyRule: 'none',
    basisTr: 'MARPOL Ek IV Kural 4–5: ilk ve yenileme sörveyi; en çok 5 yıl geçerli.',
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  },
  {
    id: 'iapp',
    titleTr: 'Hava Kirliliğini Önleme Sertifikası (IAPP)',
    regimeTr: 'MARPOL Ek VI',
    validityTr: '5 yıl + yıllık sörvey',
    validityYears: 5,
    surveyRule: 'annual',
    basisTr: 'MARPOL Ek VI Kural 5: yıllık sörvey yıldönümü ±3 ay; en çok 5 yıl.',
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 90,
  },
  {
    id: 'gmdss',
    titleTr: 'GMDSS / Gemi Telsiz Ruhsatı',
    regimeTr: 'SOLAS Böl. IV',
    validityTr: 'İdare belirler (tipik 12 ay)',
    validityYears: 1,
    surveyRule: 'none',
    basisTr: 'SOLAS Böl. IV (GMDSS) ve ulusal telsiz ruhsatı; geçerlilik süresini ruhsat veren idare belirler.',
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 85,
  },
  {
    id: 'safe_manning',
    titleTr: 'Asgari Emniyet Mürettebatı Belgesi',
    regimeTr: 'SOLAS V/14',
    validityTr: 'Bayrak idaresine göre',
    validityYears: 5,
    surveyRule: 'none',
    basisTr: 'SOLAS Kural V/14.2 ve IMO Kararı A.1047(27): belgeyi bayrak idaresi düzenler; süre idareye bağlıdır.',
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 85,
  },
  {
    id: 'tonnage',
    titleTr: 'Uluslararası Tonilato Sertifikası',
    regimeTr: 'Tonaj Sözleşmesi 1969',
    validityTr: 'Süresiz (tonaj değişmedikçe)',
    validityYears: null,
    surveyRule: 'none',
    basisTr: 'Uluslararası Tonaj Ölçüm Sözleşmesi 1969, Madde 7: gemide tonaj değiştiren yapısal değişiklik olmadıkça geçerlidir.',
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 95,
  },
  {
    id: 'pi',
    titleTr: 'P&I Sigorta Girişi (Sivil Sorumluluk)',
    regimeTr: 'P&I kulübü',
    validityTr: 'Poliçe yılı (12 ay)',
    validityYears: 1,
    surveyRule: 'none',
    basisTr: 'P&I kulübü giriş belgesi; poliçe yılı kulübün şartlarına göre belirlenir.',
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 85,
  },
  {
    id: 'bunker',
    titleTr: 'Yakıt Kirliliği Sorumluluk Sertifikası',
    regimeTr: 'BUNKER 2001',
    validityTr: 'Sigorta poliçe süresince',
    validityYears: 1,
    surveyRule: 'none',
    basisTr: 'Yakıt Kirliliği Hasarı Sivil Sorumluluk Sözleşmesi 2001, Madde 7: sigorta/teminat belgesi.',
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 85,
  },
  {
    id: 'pax_liability',
    titleTr: 'Yolcu Sorumluluk Sigortası Sertifikası',
    regimeTr: 'Atina Söz. / AB 392/2009',
    validityTr: 'Sigorta poliçe süresince',
    validityYears: 1,
    surveyRule: 'none',
    basisTr: 'Atina Sözleşmesi 2002 Madde 4bis ve AB 392/2009 sayılı Tüzük: yolcu sorumluluk sigortası belgesi.',
    sampleIssuedIso: null,
    sampleExpiryIso: null,
    reliability: 85,
  },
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
