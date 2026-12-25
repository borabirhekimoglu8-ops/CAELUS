import type React from 'react';
import {
  getActiveIntlLocale,
  getActiveLocale,
  pickLocaleText,
  type ActiveLocaleCode,
} from '../i18n/activeLocale';
import type { RoleId, ScreenDef } from '../platform/types';
import type { CertBucketId, CertDef } from '../engines/classFleet/certificates';
import type { IacsMember } from '../engines/classFleet/iacs';
import type {
  Adjustment,
  CostLine,
  DrydockResult,
  DrydockScenarioId,
} from '../engines/classFleet/drydock';
import type { FitRow, FitVerdict } from '../engines/classFleet/fit';
import type { ClassificationSocietyId } from '../data/imoVesselsRegistry';
import type { CampaignTypeId } from '../engines/commercial/campaign';
import type { SegmentId } from '../engines/commercial/segments';
import type { CompareRow, ScenarioPreset } from '../engines/commercial/whatif';
import type { FreightClassId } from '../engines/commercial/pricing';
import type { BandRow, CompetitorInput } from '../engines/commercial/goldenSlots';
import type { CrisisType, DiversionResult, EliminatedPort } from '../engines/operations/diversion';
import type { ChargeId, ChargeLine } from '../engines/operations/portCharges';
import type { TurnaroundComponent, TurnaroundResult } from '../engines/operations/turnaround';
import type { PassengerQueueResult } from '../engines/operations/queueing';
import type { OpsVessel } from '../engines/operations/vessel';
import type { SupplierCategoryId, SupplierScorecardRow } from '../engines/suppliersLegal/quotes';
import type { PortAuthorityEntry } from '../engines/suppliersLegal/authorities';
import type {
  CorrespondenceLang,
  Eu1177Assessment,
  LegalTemplateId,
} from '../engines/suppliersLegal/legalDesk';
import type { VesselSpoofReport } from '../domain/sync/ais-spoofing-detector';
import type { ContractDiffResult, RiskFinding } from '../domain/compliance/contract-clause-diff';
import type { VarianceDriverId } from '../engines/finance/variance';
import type { FareBasisMode } from '../commercial/unifiedFeasibilityEngine';

export type LocaleTextMap = {
  tr: string;
  en: string;
  el?: string;
  fr?: string;
};

/* -------------------------------------------------------------------------- */
/*  Locale-aware numeric, currency, percentage & date formatters              */
/* -------------------------------------------------------------------------- */

export function fmtLocaleNum(n: number, digits = 1, locale?: ActiveLocaleCode): string {
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString(getActiveIntlLocale(locale), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function fmtLocaleInt(n: number, locale?: ActiveLocaleCode): string {
  if (!Number.isFinite(n)) return '—';
  return Math.round(n).toLocaleString(getActiveIntlLocale(locale));
}

export function fmtLocaleEur(n: number, locale?: ActiveLocaleCode): string {
  return Number.isFinite(n) ? `${fmtLocaleInt(n, locale)} €` : '—';
}

export function fmtLocaleSignedEur(n: number, locale?: ActiveLocaleCode): string {
  if (!Number.isFinite(n)) return '—';
  return n < 0 ? `−${fmtLocaleInt(Math.abs(n), locale)} €` : `${fmtLocaleInt(n, locale)} €`;
}

export function fmtLocalePct(n: number, digits = 1, locale?: ActiveLocaleCode): string {
  if (!Number.isFinite(n)) return '—';
  const loc = locale ?? getActiveLocale();
  const num = fmtLocaleNum(n, digits, loc);
  return loc === 'tr' ? `%${num}` : `${num}%`;
}

export function fmtIsoDateLocale(iso: string, locale?: ActiveLocaleCode): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return '—';
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return `${m[3]}.${m[2]}.${m[1]}`;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return new Intl.DateTimeFormat(getActiveIntlLocale(loc), {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    timeZone: 'UTC',
  }).format(dt);
}

export function fmtMonthShortLocale(month1to12: number, locale?: ActiveLocaleCode): string {
  const loc = locale ?? getActiveLocale();
  const dt = new Date(Date.UTC(2026, Math.max(0, Math.min(11, month1to12 - 1)), 1));
  return new Intl.DateTimeFormat(getActiveIntlLocale(loc), {
    month: 'short',
    timeZone: 'UTC',
  }).format(dt);
}

export function fmtCalendarMonthLabel(
  year: number,
  month1to12: number,
  locale?: ActiveLocaleCode
): string {
  return `${fmtMonthShortLocale(month1to12, locale)} ${year}`;
}

export function makeLocalizedScreen(spec: {
  id: string;
  title: LocaleTextMap;
  tabLabel: LocaleTextMap;
  focusRoles?: readonly RoleId[];
  needsRoute?: boolean;
  needsShip?: boolean;
  component: React.ComponentType;
}): ScreenDef {
  return {
    id: spec.id,
    get titleTr() {
      return pickLocaleText(spec.title);
    },
    get tabLabelTr() {
      return pickLocaleText(spec.tabLabel);
    },
    focusRoles: spec.focusRoles,
    needsRoute: spec.needsRoute,
    needsShip: spec.needsShip,
    component: spec.component,
  };
}

/* -------------------------------------------------------------------------- */
/*  Class & Fleet engine localizers                                           */
/* -------------------------------------------------------------------------- */

const CERT_BUCKET_LABELS: Record<CertBucketId, LocaleTextMap> = {
  expired: { tr: 'Süresi doldu', en: 'Expired', el: 'Ληγμένο', fr: 'Expiré' },
  d30: { tr: '≤30 gün', en: '≤30 days', el: '≤30 ημ.', fr: '≤30 j' },
  d60: { tr: '≤60 gün', en: '≤60 days', el: '≤60 ημ.', fr: '≤60 j' },
  d90: { tr: '≤90 gün', en: '≤90 days', el: '≤90 ημ.', fr: '≤90 j' },
  later: { tr: '>90 gün', en: '>90 days', el: '>90 ημ.', fr: '>90 j' },
};

export function localizeCertBucket(id: CertBucketId, locale?: ActiveLocaleCode): string {
  return pickLocaleText(CERT_BUCKET_LABELS[id], locale);
}

export function localizeCertSampleLabel(locale?: ActiveLocaleCode): string {
  return pickLocaleText(
    {
      tr: 'Kasa Kaydı Bekleniyor — sertifika bitiş tarihlerinizi girin',
      en: 'Awaiting Vault Record — enter your certificate expiry dates',
      el: 'Αναμονή εγγραφής θυρίδας — καταχωρήστε τις ημερομηνίες λήξης πιστοποιητικών',
      fr: 'En attente d’enregistrement — saisissez vos dates d’expiration de certificats',
    },
    locale
  );
}

const CERT_DEF_MAP: Record<
  string,
  { title: LocaleTextMap; regime: LocaleTextMap; validity: LocaleTextMap; basis: LocaleTextMap }
> = {
  pssc: {
    title: { tr: 'SOLAS Yolcu Gemisi Güvenlik Sertifikası', en: 'SOLAS Passenger Ship Safety Certificate' },
    regime: { tr: 'SOLAS 74', en: 'SOLAS 74' },
    validity: { tr: 'En çok 12 ay', en: 'Up to 12 months' },
    basis: {
      tr: 'SOLAS 74 Böl. I, Kural 14: yolcu gemisi güvenlik sertifikası en çok 12 ay geçerlidir.',
      en: 'SOLAS 74 Ch. I, Reg. 14: Passenger Ship Safety Certificate is valid for up to 12 months.',
    },
  },
  hsc_safety: {
    title: { tr: 'HSC Güvenlik Sertifikası', en: 'High-Speed Craft (HSC) Safety Certificate' },
    regime: { tr: 'HSC Kodu', en: 'HSC Code' },
    validity: { tr: 'En çok 12 ay', en: 'Up to 12 months' },
    basis: {
      tr: 'HSC Kodu Böl. 1.8: sertifika en çok 12 ay geçerlidir; yıllık yenileme.',
      en: 'HSC Code Sec. 1.8: certificate is valid for up to 12 months with annual renewal.',
    },
  },
  hsc_permit: {
    title: { tr: 'HSC Çalıştırma İzni', en: 'HSC Permit to Operate' },
    regime: { tr: 'HSC Kodu', en: 'HSC Code' },
    validity: { tr: 'En çok 12 ay', en: 'Up to 12 months' },
    basis: {
      tr: 'HSC Kodu Böl. 1.9: çalıştırma izni bayrak/liman idaresince verilir; HSC sertifikasıyla birlikte yenilenir.',
      en: 'HSC Code Sec. 1.9: issued by flag/port administration; renewed alongside the HSC Safety Certificate.',
    },
  },
  class: {
    title: { tr: 'Klas Sertifikası', en: 'Certificate of Classification' },
    regime: { tr: 'Klas kuralları', en: 'Class Rules' },
    validity: { tr: '5 yıl + yıllık sörvey', en: '5 years + annual survey' },
    basis: {
      tr: 'Klas kuruluşu kuralları ve IACS/HSSC sistemi: 5 yıllık sertifika, yıllık sörvey yıldönümü ±3 ay.',
      en: 'Classification society rules and IACS/HSSC system: 5-year certificate, annual survey anniversary ±3 months.',
    },
  },
  load_line: {
    title: { tr: 'Uluslararası Yükleme Hattı Sertifikası', en: 'International Load Line Certificate' },
    regime: { tr: 'Yükleme Hattı 1966', en: 'Load Lines 1966' },
    validity: { tr: '5 yıl + yıllık muayene', en: '5 years + annual inspection' },
    basis: {
      tr: 'Yükleme Hattı Sözleşmesi 1966, Madde 19 ve Ek I Kural 14: yıllık muayene yıldönümü ±3 ay.',
      en: 'Load Lines Convention 1966 Art. 19 & Annex I Reg. 14: annual inspection anniversary ±3 months.',
    },
  },
  iopp: {
    title: { tr: 'IOPP (Petrol Kirliliğini Önleme)', en: 'IOPP (Oil Pollution Prevention Certificate)' },
    regime: { tr: 'MARPOL Ek I', en: 'MARPOL Annex I' },
    validity: { tr: '5 yıl + yıllık sörvey', en: '5 years + annual survey' },
    basis: {
      tr: 'MARPOL Ek I Kural 6 ve 10: yıllık sörvey yıldönümü ±3 ay; en çok 5 yıl.',
      en: 'MARPOL Annex I Reg. 6 & 10: annual survey anniversary ±3 months; maximum 5 years.',
    },
  },
  ism_doc: {
    title: { tr: 'ISM Uygunluk Belgesi (DOC)', en: 'ISM Document of Compliance (DOC)' },
    regime: { tr: 'ISM Kodu', en: 'ISM Code' },
    validity: { tr: '5 yıl + yıllık doğrulama', en: '5 years + annual verification' },
    basis: {
      tr: 'ISM Kodu Madde 13: işletmeci belgesi 5 yıl; yıllık doğrulama yıldönümü ±3 ay.',
      en: 'ISM Code Sec. 13: company document valid 5 years; annual verification anniversary ±3 months.',
    },
  },
  ism_smc: {
    title: { tr: 'ISM Emniyet Yönetim Sertifikası (SMC)', en: 'ISM Safety Management Certificate (SMC)' },
    regime: { tr: 'ISM Kodu', en: 'ISM Code' },
    validity: { tr: '5 yıl + ara doğrulama', en: '5 years + intermediate verification' },
    basis: {
      tr: 'ISM Kodu Madde 13: gemi sertifikası 5 yıl; ara doğrulama 2. ile 3. yıldönümü arası.',
      en: 'ISM Code Sec. 13: vessel certificate valid 5 years; intermediate verification between 2nd and 3rd anniversary.',
    },
  },
  issc: {
    title: { tr: 'ISPS Gemi Güvenlik Sertifikası (ISSC)', en: 'International Ship Security Certificate (ISSC)' },
    regime: { tr: 'ISPS Kodu', en: 'ISPS Code' },
    validity: { tr: '5 yıl + ara doğrulama', en: '5 years + intermediate verification' },
    basis: {
      tr: 'ISPS Kodu Kısım A 19.1.1: ara doğrulama 2. ile 3. yıldönümü arası; sertifika en çok 5 yıl.',
      en: 'ISPS Code Part A 19.1.1: intermediate verification between 2nd and 3rd anniversary; maximum 5 years.',
    },
  },
  mlc: {
    title: { tr: 'MLC Denizcilik Çalışma Sertifikası (DMLC)', en: 'Maritime Labour Certificate (MLC / DMLC)' },
    regime: { tr: 'MLC 2006', en: 'MLC 2006' },
    validity: { tr: '5 yıl + ara inceleme', en: '5 years + intermediate inspection' },
    basis: {
      tr: 'MLC 2006 Standart A5.1.3: sertifika en çok 5 yıl; ara inceleme 2. ile 3. yıldönümü arası.',
      en: 'MLC 2006 Standard A5.1.3: certificate valid up to 5 years; intermediate inspection between 2nd and 3rd anniversary.',
    },
  },
  ispp: {
    title: { tr: 'Atık Su Kirliliğini Önleme Sertifikası (ISPP)', en: 'International Sewage Pollution Prevention (ISPP)' },
    regime: { tr: 'MARPOL Ek IV', en: 'MARPOL Annex IV' },
    validity: { tr: 'En çok 5 yıl', en: 'Up to 5 years' },
    basis: {
      tr: 'MARPOL Ek IV Kural 4–5: ilk ve yenileme sörveyi; en çok 5 yıl geçerli.',
      en: 'MARPOL Annex IV Reg. 4–5: initial and renewal surveys; valid up to 5 years.',
    },
  },
  iapp: {
    title: { tr: 'Hava Kirliliğini Önleme Sertifikası (IAPP)', en: 'International Air Pollution Prevention (IAPP)' },
    regime: { tr: 'MARPOL Ek VI', en: 'MARPOL Annex VI' },
    validity: { tr: '5 yıl + yıllık sörvey', en: '5 years + annual survey' },
    basis: {
      tr: 'MARPOL Ek VI Kural 5: yıllık sörvey yıldönümü ±3 ay; en çok 5 yıl.',
      en: 'MARPOL Annex VI Reg. 5: annual survey anniversary ±3 months; maximum 5 years.',
    },
  },
  gmdss: {
    title: { tr: 'GMDSS / Gemi Telsiz Ruhsatı', en: 'GMDSS / Ship Radio Station Licence' },
    regime: { tr: 'SOLAS Böl. IV', en: 'SOLAS Ch. IV' },
    validity: { tr: 'İdare belirler (tipik 12 ay)', en: 'Flag-determined (typically 12 months)' },
    basis: {
      tr: 'SOLAS Böl. IV (GMDSS) ve ulusal telsiz ruhsatı; geçerlilik süresini ruhsat veren idare belirler.',
      en: 'SOLAS Ch. IV (GMDSS) and national radio licence; validity is determined by the issuing administration.',
    },
  },
  safe_manning: {
    title: { tr: 'Asgari Emniyet Mürettebatı Belgesi', en: 'Minimum Safe Manning Document' },
    regime: { tr: 'SOLAS V/14', en: 'SOLAS V/14' },
    validity: { tr: 'Bayrak idaresine göre', en: 'Per Flag Administration' },
    basis: {
      tr: 'SOLAS Kural V/14.2 ve IMO Kararı A.1047(27): belgeyi bayrak idaresi düzenler; süre idareye bağlıdır.',
      en: 'SOLAS Reg. V/14.2 and IMO Resolution A.1047(27): issued by Flag Administration.',
    },
  },
  tonnage: {
    title: { tr: 'Uluslararası Tonilato Sertifikası', en: 'International Tonnage Certificate (1969)' },
    regime: { tr: 'Tonaj Sözleşmesi 1969', en: 'Tonnage Convention 1969' },
    validity: { tr: 'Süresiz (tonaj değişmedikçe)', en: 'Indefinite (unless tonnage changes)' },
    basis: {
      tr: 'Uluslararası Tonaj Ölçüm Sözleşmesi 1969, Madde 7: gemide tonaj değiştiren yapısal değişiklik olmadıkça geçerlidir.',
      en: 'International Tonnage Convention 1969 Art. 7: remains valid unless structural alterations affect tonnage.',
    },
  },
  pi: {
    title: { tr: 'P&I Sigorta Girişi (Sivil Sorumluluk)', en: 'P&I Club Certificate of Entry' },
    regime: { tr: 'P&I kulübü', en: 'P&I Club' },
    validity: { tr: 'Poliçe yılı (12 ay)', en: 'Policy year (12 months)' },
    basis: {
      tr: 'P&I kulübü giriş belgesi; poliçe yılı kulübün şartlarına göre belirlenir.',
      en: 'P&I Club Certificate of Entry; policy year governed by club rules.',
    },
  },
  bunker: {
    title: { tr: 'Yakıt Kirliliği Sorumluluk Sertifikası', en: 'Bunker Civil Liability Certificate (BCC)' },
    regime: { tr: 'BUNKER 2001', en: 'BUNKER 2001' },
    validity: { tr: 'Sigorta poliçe süresince', en: 'Per insurance policy period' },
    basis: {
      tr: 'Yakıt Kirliliği Hasarı Sivil Sorumluluk Sözleşmesi 2001, Madde 7: sigorta/teminat belgesi.',
      en: 'Bunkers Convention 2001 Art. 7: certificate of insurance or financial security.',
    },
  },
  pax_liability: {
    title: { tr: 'Yolcu Sorumluluk Sigortası Sertifikası', en: 'Passenger Liability Insurance Certificate' },
    regime: { tr: 'Atina Söz. / AB 392/2009', en: 'Athens Conv. / EU 392/2009' },
    validity: { tr: 'Sigorta poliçe süresince', en: 'Per insurance policy period' },
    basis: {
      tr: 'Atina Sözleşmesi 2002 Madde 4bis ve AB 392/2009 sayılı Tüzük: yolcu sorumluluk sigortası belgesi.',
      en: 'Athens Convention 2002 Art. 4bis and Regulation (EC) 392/2009: passenger liability insurance certificate.',
    },
  },
};

export function localizeCertDef(def: CertDef, locale?: ActiveLocaleCode) {
  const entry = CERT_DEF_MAP[def.id];
  if (!entry) {
    return {
      title: def.titleTr,
      regime: def.regimeTr,
      validity: def.validityTr,
      basis: def.basisTr,
    };
  }
  return {
    title: pickLocaleText(entry.title, locale),
    regime: pickLocaleText(entry.regime, locale),
    validity: pickLocaleText(entry.validity, locale),
    basis: pickLocaleText(entry.basis, locale),
  };
}

const IACS_COUNTRY_MAP: Record<string, LocaleTextMap> = {
  US: { tr: 'ABD', en: 'United States', el: 'ΗΠΑ', fr: 'États-Unis' },
  FR: { tr: 'Fransa', en: 'France', el: 'Γαλλία', fr: 'France' },
  CN: { tr: 'Çin', en: 'China', el: 'Κίνα', fr: 'Chine' },
  HR: { tr: 'Hırvatistan', en: 'Croatia', el: 'Κροατία', fr: 'Croatie' },
  NO: { tr: 'Norveç', en: 'Norway', el: 'Νορβηγία', fr: 'Norvège' },
  IN: { tr: 'Hindistan', en: 'India', el: 'Ινδία', fr: 'Inde' },
  KR: { tr: 'Güney Kore', en: 'South Korea', el: 'Νότια Κορέα', fr: 'Corée du Sud' },
  GB: { tr: 'Birleşik Krallık', en: 'United Kingdom', el: 'Ηνωμένο Βασίλειο', fr: 'Royaume-Uni' },
  JP: { tr: 'Japonya', en: 'Japan', el: 'Ιαπωνία', fr: 'Japon' },
  PL: { tr: 'Polonya', en: 'Poland', el: 'Πολωνία', fr: 'Pologne' },
  IT: { tr: 'İtalya', en: 'Italy', el: 'Ιταλία', fr: 'Italie' },
  TR: { tr: 'Türkiye', en: 'Turkey', el: 'Τουρκία', fr: 'Turquie' },
  RU: { tr: 'Rusya', en: 'Russia', el: 'Ρωσία', fr: 'Russie' },
};

const IACS_CITY_MAP: Record<string, LocaleTextMap> = {
  CCS: { tr: 'Pekin', en: 'Beijing', el: 'Πεκίνο', fr: 'Pékin' },
  LR: { tr: 'Londra', en: 'London', el: 'Λονδίνο', fr: 'Londres' },
  RINA: { tr: 'Cenova', en: 'Genoa', el: 'Γένοβα', fr: 'Gênes' },
  TL: { tr: 'İstanbul', en: 'Istanbul', el: 'Κωνσταντινούπολη', fr: 'Istanbul' },
};

export function localizeIacsMember(m: IacsMember, locale?: ActiveLocaleCode) {
  const loc = locale ?? getActiveLocale();
  const country = IACS_COUNTRY_MAP[m.countryCode]
    ? pickLocaleText(IACS_COUNTRY_MAP[m.countryCode], loc)
    : m.countryTr;
  const city = IACS_CITY_MAP[m.id] ? pickLocaleText(IACS_CITY_MAP[m.id], loc) : m.headquartersCity;
  const name = m.id === 'TL' && loc !== 'tr' ? 'Turk Loydu' : m.nameEn;

  const status =
    m.id === 'TL'
      ? pickLocaleText(
          {
            tr: "IACS üyesi (1 Kasım 2023'ten beri)",
            en: 'IACS member (since 1 November 2023)',
            el: 'Μέλος IACS (από 1 Νοεμβρίου 2023)',
            fr: 'Membre IACS (depuis le 1er novembre 2023)',
          },
          loc
        )
      : m.status === 'former'
        ? pickLocaleText(
            {
              tr: 'Eski üye — üyelik sona erdi (11 Mart 2022)',
              en: 'Former member — membership ceased (11 March 2022)',
              el: 'Πρώην μέλος — η ιδιότητα μέλους έληξε (11 Μαρτίου 2022)',
              fr: 'Ancien membre — adhésion terminée (11 mars 2022)',
            },
            loc
          )
        : pickLocaleText(
            {
              tr: 'IACS üyesi',
              en: 'IACS member',
              el: 'Μέλος IACS',
              fr: 'Membre IACS',
            },
            loc
          );

  const statusNote =
    m.id === 'TL'
      ? pickLocaleText(
          {
            tr: m.statusNoteTr,
            en: 'IACS Council admitted Turk Loydu as its 12th member on 1 November 2023. Check iacs.org.uk for current fleet transition status.',
            el: 'Το Συμβούλιο IACS δέχθηκε τον Turk Loydu ως 12ο μέλος την 1η Νοεμβρίου 2023. Ελέγξτε το iacs.org.uk για την τρέχουσα κατάσταση.',
            fr: 'Le Conseil IACS a admis Turk Loydu comme 12e membre le 1er novembre 2023. Vérifiez iacs.org.uk pour le statut actuel.',
          },
          loc
        )
      : m.status === 'former'
        ? pickLocaleText(
            {
              tr: m.statusNoteTr,
              en: 'IACS Council terminated RS membership effective 11 March 2022. Not included in the active 12-member roster.',
              el: 'Το Συμβούλιο IACS τερμάτισε την ιδιότητα μέλους της RS στις 11 Μαρτίου 2022. Δεν περιλαμβάνεται στα 12 ενεργά μέλη.',
              fr: 'Le Conseil IACS a mis fin à l’adhésion de RS le 11 mars 2022. Exclu de la liste des 12 membres actifs.',
            },
            loc
          )
        : pickLocaleText(
            {
              tr: m.statusNoteTr,
              en: 'One of the 12 current active IACS members.',
              el: 'Ένα από τα 12 τρέχοντα ενεργά μέλη IACS.',
              fr: 'L’un des 12 membres actifs actuels de l’IACS.',
            },
            loc
          );

  const sources =
    loc === 'tr'
      ? [...m.sourcesTr]
      : m.id === 'TL'
        ? [
            'IACS Member List (iacs.org.uk)',
            'Turk Loydu announcement (turkloydu.org) — IACS membership',
            'Seatrade Maritime report — IACS Council decision',
            'Society corporate registry (founding year, headquarters)',
          ]
        : m.status === 'former'
          ? [
              'IACS Council decision (11 March 2022) — RS registry record',
              'Society corporate registry (founding year, headquarters)',
            ]
          : [
              'IACS Member List (iacs.org.uk)',
              'Society corporate registry (founding year, headquarters)',
            ];

  return { name, city, country, status, statusNote, sources };
}

const FIVE_SOCIETY_LOCALE: Record<
  ClassificationSocietyId,
  { name: LocaleTextMap; hscCycle: LocaleTextMap; dryDock: LocaleTextMap; waterjet: LocaleTextMap }
> = {
  TURK_LOYDU: {
    name: { tr: 'Türk Loydu', en: 'Turk Loydu' },
    hscCycle: {
      tr: 'Her 12 ayda bir karina / kızaklama muayenesi',
      en: 'Annual hull / slipping inspection every 12 months',
    },
    dryDock: {
      tr: 'Yüksek hızlı teknede yıllık kızak; 5 yıllık özel klas yenileme',
      en: 'Annual slipping for HSC; 5-year special class renewal',
    },
    waterjet: {
      tr: 'Yerli tersane erişimiyle hızlı sörvey ve su jeti şaft/kovan kontrolü.',
      en: 'Rapid domestic yard survey and waterjet shaft/impeller housing inspection.',
    },
  },
  DNV: {
    name: { tr: 'DNV Maritime', en: 'DNV Maritime' },
    hscCycle: {
      tr: 'SOLAS Bölüm X yıllık karina ve yapısal yorulma kontrolü',
      en: 'SOLAS Chapter X annual hull and structural fatigue survey',
    },
    dryDock: {
      tr: 'Her yıl kızaklama + 5 yılda bir kapsamlı su jeti söküm sörveyi',
      en: 'Annual slipping + 5-year full waterjet strip-down survey',
    },
    waterjet: {
      tr: 'Alüminyum gövde kaynak yorulma taraması ve yüksek devir titreşim izleme.',
      en: 'Aluminium hull weld fatigue NDT and high-RPM vibration monitoring.',
    },
  },
  BUREAU_VERITAS: {
    name: { tr: 'Bureau Veritas (BV)', en: 'Bureau Veritas (BV)' },
    hscCycle: {
      tr: 'Yıllık HSC Emniyet Belgesi ve su altı karina denetimi',
      en: 'Annual HSC Safety Certificate and underwater hull inspection',
    },
    dryDock: {
      tr: '2.5 yıl ara havuz / HSC için yıllık kızak sörveyi',
      en: '2.5-year intermediate docking / annual slipping survey for HSC',
    },
    waterjet: {
      tr: 'Su jeti impeller boşluk toleransı ve yangın yalıtım sörveyi.',
      en: 'Waterjet impeller clearance check and structural fire insulation survey.',
    },
  },
  LLOYDS_REGISTER: {
    name: { tr: "Lloyd's Register (LR)", en: "Lloyd's Register (LR)" },
    hscCycle: {
      tr: 'Yıllık HSC sörveyi ve şaft/su jeti sızdırmazlık testi',
      en: 'Annual HSC survey and shaft/waterjet seal integrity test',
    },
    dryDock: {
      tr: 'Yıllık kızaklama + 5 yıllık özel sörvey döngüsü',
      en: 'Annual slipping + 5-year special survey cycle',
    },
    waterjet: {
      tr: 'Yüksek güçlü ana makine TBO kayıt denetimi ve acil duruş testleri.',
      en: 'High-output main engine TBO audit and crash-stop sea trials.',
    },
  },
  RINA: {
    name: { tr: 'RINA Services', en: 'RINA Services' },
    hscCycle: {
      tr: 'Akdeniz yolcu/HSC standardında yıllık karina ve MES testi',
      en: 'Mediterranean passenger/HSC annual hull and MES deployment check',
    },
    dryDock: {
      tr: 'Yıllık karina muayenesi; 30 ayda bir kapsamlı havuzlama',
      en: 'Annual hull inspection; comprehensive drydocking every 30 months',
    },
    waterjet: {
      tr: 'Hızlı katamaran tahliye kızakları (MES) ve su jeti hidrolik aktüatör kontrolü.',
      en: 'Fast catamaran MES evacuation chutes and waterjet hydraulic actuator check.',
    },
  },
};

export function localizeClassSociety(id: ClassificationSocietyId, locale?: ActiveLocaleCode) {
  const s = FIVE_SOCIETY_LOCALE[id];
  return {
    name: pickLocaleText(s.name, locale),
    hscCycle: pickLocaleText(s.hscCycle, locale),
    dryDock: pickLocaleText(s.dryDock, locale),
    waterjet: pickLocaleText(s.waterjet, locale),
  };
}

const DRYDOCK_SCENARIO_LABELS: Record<DrydockScenarioId, LocaleTextMap> = {
  optimistic: { tr: 'İyimser', en: 'Optimistic', el: 'Αισιόδοξο', fr: 'Optimiste' },
  baseline: { tr: 'Baz', en: 'Baseline', el: 'Βασικό', fr: 'Base' },
  conservative_overhaul: { tr: 'Ağır Bakım', en: 'Heavy Overhaul', el: 'Βαριά Επισκευή', fr: 'Révision Lourde' },
  defer: { tr: 'Havuzlamayı Ertele', en: 'Defer Drydock', el: 'Αναβολή Δεξαμενισμού', fr: 'Reporter le Carénage' },
  early: { tr: 'Erken Havuzla', en: 'Early Drydock', el: 'Πρόωρος Δεξαμενισμός', fr: 'Carénage Anticipé' },
};

export function localizeDrydockScenario(id: DrydockScenarioId, locale?: ActiveLocaleCode): string {
  return pickLocaleText(DRYDOCK_SCENARIO_LABELS[id], locale);
}

const DRYDOCK_LINE_LABELS: Record<CostLine['id'], LocaleTextMap> = {
  class_survey: { tr: 'Klas sörvey ücreti', en: 'Class survey fee' },
  dry_dock: { tr: 'Havuz, karina ve boya', en: 'Drydock, hull & coatings' },
  engine_reserve: { tr: 'Ana makine revizyon karşılığı', en: 'Main engine overhaul reserve' },
  waterjet: { tr: 'Su jeti tahrik bakımı', en: 'Waterjet propulsion maintenance' },
  solas_cert: { tr: 'SOLAS güvenlik belgeleri', en: 'SOLAS safety certificates' },
};

export function localizeDrydockLine(
  line: CostLine,
  locale?: ActiveLocaleCode
): { label: string; formula: string } {
  const loc = locale ?? getActiveLocale();
  const label = pickLocaleText(DRYDOCK_LINE_LABELS[line.id], loc);
  if (loc === 'tr') return { label, formula: line.formulaTr };
  const formula = line.formulaTr
    .replace(/boyut ölçeği/g, 'size scale')
    .replace(/klas katsayısı/g, 'class factor')
    .replace(/senaryo/g, 'scenario')
    .replace(/güç ölçeği/g, 'power scale')
    .replace(/saat/g, 'hrs')
    .replace(/€\/saat/g, '€/hr');
  return { label, formula };
}

export function localizeDrydockAdjustment(
  adj: Adjustment,
  months: number,
  locale?: ActiveLocaleCode
): { label: string; formula: string; basis: string } {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') {
    return { label: adj.labelTr, formula: adj.formulaTr, basis: adj.basisTr };
  }
  if (adj.id === 'defer_risk') {
    return {
      label: `Deferral risk allowance (${months} mo)`,
      formula: `${months} mo × 2% × (hull + waterjet + engine overhaul reserve)`,
      basis: 'CAELUS assumption: 2%/month unplanned breakdown & emergency repair risk; replace with actual yard quotes.',
    };
  }
  return {
    label: `Early drydock cost (${months} mo)`,
    formula: `Hull & coatings × ${months} / 12 months`,
    basis: 'CAELUS assumption: linear cost of unused maintenance interval when drydocking early.',
  };
}

export function localizeDrydockDockDaysFormula(
  res: DrydockResult,
  override: number | null,
  locale?: ActiveLocaleCode
): string {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return res.dockDaysFormulaTr;
  if (override !== null && Number.isFinite(override) && override > 0) {
    return `User override: ${res.dockDays} days`;
  }
  if (res.dockDays === 0) return 'No vessel selected: 0 days';
  return `10 days × scenario multiplier = ${res.dockDays} days`;
}

export function localizeDrydockRiskNotes(
  res: DrydockResult,
  deferMonths: number,
  earlyMonths: number,
  locale?: ActiveLocaleCode
): string[] {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return res.riskNotesTr;
  if (res.scenario === 'defer') {
    return [
      'Hull fouling and waterjet wear accelerate with deferral; unplanned failure drives both repair cost and off-hire loss.',
      res.windowExceeded
        ? `${deferMonths} months deferral exceeds the ±3 month annual survey window: written class extension or conditional certificate is required; otherwise class and HSC certification may be suspended.`
        : `${deferMonths} months deferral remains within the ±3 month survey window; notify the classification society in advance.`,
    ];
  }
  if (res.scenario === 'early') {
    return [
      res.windowExceeded
        ? `${earlyMonths} months early drydocking falls outside the ±3 month survey window: survey anniversary may shift or require an additional visit.`
        : `${earlyMonths} months early drydocking stays within the ±3 month window: annual survey date is preserved, and off-season docking can reduce revenue loss.`,
    ];
  }
  return ['Drydocking is assumed to be scheduled within the ±3 month survey window.'];
}

const FIT_VERDICT_MAP: Record<FitVerdict, LocaleTextMap> = {
  ok: { tr: 'Uyumlu', en: 'Compatible', el: 'Συμβατό', fr: 'Compatible' },
  marginal: { tr: 'Sınırda', en: 'Marginal', el: 'Οριακό', fr: 'Limite' },
  incompatible: { tr: 'Uyumsuz', en: 'Incompatible', el: 'Ασύμβατο', fr: 'Incompatible' },
  unverified: {
    tr: 'Gemi Özellikleri Eksik / Değerlendirilemez',
    en: 'Vessel Particulars Missing / Unverifiable',
    el: 'Ελλιπή στοιχεία πλοίου / Μη επαληθεύσιμο',
    fr: 'Caractéristiques du navire manquantes / Non vérifiable',
  },
};

export function localizeFitVerdict(v: FitVerdict, locale?: ActiveLocaleCode): string {
  return pickLocaleText(FIT_VERDICT_MAP[v], locale);
}

export function localizeFitReason(row: FitRow, locale?: ActiveLocaleCode): string {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return row.reasonTr;
  if (row.verdict === 'unverified' && (row.port.maxLoaMeters === null || row.port.maxDepthMeters === null)) {
    return 'Port depth or length limit is unknown; compatibility cannot be evaluated.';
  }
  if (row.verdict === 'unverified') {
    return 'Port compatibility cannot be evaluated because vessel LOA or draft is missing.';
  }
  if (row.verdict === 'ok') {
    return 'LOA and depth margins exceed minimum thresholds.';
  }
  const parts: string[] = [];
  if (row.loaMarginMeters < 0) {
    parts.push(`Vessel exceeds maximum port LOA by ${fmtLocaleNum(-row.loaMarginMeters, 2, loc)} m`);
  } else if (row.loaMarginMeters < 5) {
    parts.push(`LOA margin is only ${fmtLocaleNum(row.loaMarginMeters, 2, loc)} m (threshold 5 m)`);
  }
  if (row.depthMarginMeters < 0) {
    parts.push(`depth is ${fmtLocaleNum(-row.depthMarginMeters, 2, loc)} m short of required UKC`);
  } else if (row.depthMarginMeters < 0.5) {
    parts.push(`depth margin is only ${fmtLocaleNum(row.depthMarginMeters, 2, loc)} m (threshold 0.5 m)`);
  }
  const joined = parts.join('; ');
  return joined ? joined.charAt(0).toUpperCase() + joined.slice(1) + '.' : '';
}

/* -------------------------------------------------------------------------- */
/*  Commercial engine localizers                                              */
/* -------------------------------------------------------------------------- */

const SALES_CHANNEL_MAP: Record<string, LocaleTextMap> = {
  direct_web: {
    tr: 'Doğrudan Web ve Mobil Satış',
    en: 'Direct Web & Mobile Sales',
    el: 'Άμεσες Πωλήσεις Web & Mobile',
    fr: 'Ventes Directes Web & Mobile',
  },
  b2b_tursab: {
    tr: 'B2B TÜRSAB Seyahat Acenteleri',
    en: 'B2B Travel Agencies',
    el: 'Ταξιδιωτικά Πρακτορεία B2B',
    fr: 'Agences de Voyages B2B',
  },
  global_ota: {
    tr: 'Küresel Çevrimiçi Bilet Platformları',
    en: 'Global Online Ticketing Platforms (OTA)',
    el: 'Παγκόσμιες Πλατφόρμες Εισιτηρίων (OTA)',
    fr: 'Plateformes Mondiales de Billetterie (OTA)',
  },
  tour_cruise: {
    tr: 'Tur Operatörü ve Kruvaziyer Grupları',
    en: 'Tour Operator & Cruise Groups',
    el: 'Τουριστικοί Οργανισμοί & Ομάδες Κρουαζιέρας',
    fr: 'Tour-Opérateurs & Groupes Croisière',
  },
  corporate_fleet: {
    tr: 'Kurumsal ve Filo Anlaşmaları',
    en: 'Corporate & Fleet Agreements',
    el: 'Εταιρικές Συμφωνίες & Στόλος',
    fr: 'Contrats Entreprises & Flotte',
  },
  port_box_office: {
    tr: 'Liman Gişe ve Son Dakika Satışı',
    en: 'Port Box Office & Last-Minute Sales',
    el: 'Εκδοτήριο Λιμένα & Τελευταίας Στιγμής',
    fr: 'Guichet Portuaire & Dernière Minute',
  },
};

export function localizeSalesChannel(
  id: string,
  fallbackTr: string,
  locale?: ActiveLocaleCode
): string {
  const entry = SALES_CHANNEL_MAP[id];
  return entry ? pickLocaleText(entry, locale) : fallbackTr;
}

const TIER_NAME_LIST: readonly LocaleTextMap[] = [
  { tr: 'Çok erken', en: 'Super Early Bird', el: 'Πολύ Έγκαιρη Κράτηση', fr: 'Très Anticipé' },
  { tr: 'Erken rezervasyon', en: 'Early Bird', el: 'Έγκαιρη Κράτηση', fr: 'Réservation Anticipée' },
  { tr: 'Önceden alınan', en: 'Advance Saver', el: 'Προαγορά', fr: 'Tarif Avancé' },
  { tr: 'Standart', en: 'Standard', el: 'Κανονικό', fr: 'Standard' },
  { tr: 'Geç alınan', en: 'Late Booking', el: 'Όψιμη Κράτηση', fr: 'Réservation Tardive' },
  { tr: 'Son dakika', en: 'Last Minute', el: 'Τελευταία Στιγμή', fr: 'Dernière Minute' },
];

const TIER_NAME_LOOKUP = new Map<string, LocaleTextMap>(
  TIER_NAME_LIST.flatMap((entry) => [
    [entry.tr, entry],
    [entry.en, entry],
  ])
);

export function localizeTierName(nameTr: string, locale?: ActiveLocaleCode): string {
  const entry = TIER_NAME_LOOKUP.get(nameTr);
  return entry ? pickLocaleText(entry, locale) : nameTr;
}

export function localizePricingReferenceNote(locale?: ActiveLocaleCode): string {
  return pickLocaleText(
    {
      tr: 'Kademe çarpanları, talep payları ve duyarlılık katsayıları CAELUS referans varsayımıdır; ölçülmüş talep ya da yürürlükteki tarife değildir.',
      en: 'Tier multipliers, demand shares, and sensitivity factors are CAELUS reference assumptions, not measured demand or active tariffs.',
    },
    locale
  );
}

const FREIGHT_CLASS_MAP: Record<FreightClassId, LocaleTextMap> = {
  car: { tr: 'Otomobil', en: 'Passenger Car', el: 'Επιβατικό ΙΧ', fr: 'Voiture' },
  minibus: { tr: 'Minibüs', en: 'Minibus / Van', el: 'Μίνιμπας', fr: 'Minibus' },
  truck: { tr: 'TIR', en: 'HGV / Truck', el: 'Φορτηγό', fr: 'Poids Lourd' },
};

export function localizeFreightClass(id: FreightClassId, locale?: ActiveLocaleCode): string {
  return pickLocaleText(FREIGHT_CLASS_MAP[id], locale);
}

const CAMPAIGN_TYPE_MAP: Record<
  CampaignTypeId,
  { name: LocaleTextMap; desc: LocaleTextMap }
> = {
  percent: {
    name: { tr: 'Yüzde indirim', en: 'Percentage discount' },
    desc: {
      tr: 'Seçilen segmentteki herkese aynı yüzde indirim.',
      en: 'Flat percentage discount for all eligible passengers in the selected segment.',
    },
  },
  early: {
    name: { tr: 'Erken rezervasyon', en: 'Early booking' },
    desc: {
      tr: 'Seferden önce erken alan yolcuya indirim.',
      en: 'Discount for passengers booking ahead of departure.',
    },
  },
  group: {
    name: { tr: 'Grup', en: 'Group discount' },
    desc: {
      tr: 'Belirli kişi sayısını aşan gruplara indirim.',
      en: 'Discount for groups exceeding the minimum headcount threshold.',
    },
  },
  student_senior: {
    name: { tr: 'Öğrenci / yaşlı', en: 'Student / Senior' },
    desc: {
      tr: 'Belgeli öğrenci ve yaşlı yolcuya indirim.',
      en: 'Discount for verified student and senior passengers.',
    },
  },
  roundtrip: {
    name: { tr: 'Gidiş-dönüş', en: 'Round-trip bundle' },
    desc: {
      tr: 'Gidiş-dönüş birlikte alana indirim.',
      en: 'Discount for passengers purchasing outbound and return tickets together.',
    },
  },
};

export function localizeCampaignType(id: CampaignTypeId, locale?: ActiveLocaleCode) {
  const entry = CAMPAIGN_TYPE_MAP[id];
  return {
    name: pickLocaleText(entry.name, locale),
    description: pickLocaleText(entry.desc, locale),
  };
}

const SEGMENT_MAP: Record<SegmentId, LocaleTextMap> = {
  local_daily: { tr: 'Yerel gündelik', en: 'Local commuters' },
  foreign_tourist: { tr: 'Yabancı turist', en: 'International tourists' },
  visa_daytripper: { tr: 'Kapıda vize günübirlikçi', en: 'Visa-on-arrival day-trippers' },
  diaspora: { tr: 'Gurbetçi / diaspora', en: 'Diaspora / VFR' },
  tour_group: { tr: 'Tur grubu', en: 'Tour groups' },
  corporate_official: { tr: 'Kurumsal / resmi', en: 'Corporate / official' },
  student_senior: { tr: 'Öğrenci / yaşlı', en: 'Students & seniors' },
};

export function localizeSegmentName(id: SegmentId, locale?: ActiveLocaleCode): string {
  return pickLocaleText(SEGMENT_MAP[id], locale);
}

export function localizeSegmentReferenceNote(locale?: ActiveLocaleCode): string {
  return pickLocaleText(
    {
      tr: 'Segment payları, ödeme istekliliği ve mevsim eğrileri CAELUS referans varsayımıdır; gerçek yolcu anketi değildir.',
      en: 'Segment shares, willingness-to-pay, and seasonal curves are CAELUS reference assumptions, not live passenger surveys.',
    },
    locale
  );
}

const TR_MONTH_TO_INDEX: Record<string, number> = {
  Oca: 1,
  Şub: 2,
  Mar: 3,
  Nis: 4,
  May: 5,
  Haz: 6,
  Tem: 7,
  Ağu: 8,
  Eyl: 9,
  Eki: 10,
  Kas: 11,
  Ara: 12,
};

export function localizeMonthAbbrevString(textTr: string, locale?: ActiveLocaleCode): string {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return textTr;
  return textTr.replace(/\b(Oca|Şub|Mar|Nis|May|Haz|Tem|Ağu|Eyl|Eki|Kas|Ara)\b/g, (m) => {
    const idx = TR_MONTH_TO_INDEX[m];
    return idx ? fmtMonthShortLocale(idx, loc) : m;
  });
}

const WHATIF_PRESET_MAP: Record<
  ScenarioPreset['id'],
  { name: LocaleTextMap; desc: LocaleTextMap }
> = {
  base: {
    name: { tr: 'Baz', en: 'Baseline', el: 'Βασικό', fr: 'Base' },
    desc: { tr: 'Mevcut kaydırıcı değerleri.', en: 'Current slider settings.' },
  },
  harsh_meltem: {
    name: { tr: 'Sert Meltem', en: 'Strong Meltemi', el: 'Ισχυρό Μελτέμι', fr: 'Meltem Fort' },
    desc: { tr: 'Rüzgâr 22 kn, hız %10 düşük.', en: 'Wind 22 kn, speed reduced by 10%.' },
  },
  fuel_up: {
    name: { tr: 'Yakıt +%20', en: 'Fuel +20%', el: 'Καύσιμα +20%', fr: 'Carburant +20%' },
    desc: { tr: 'Yakıt fiyatı %20 yüksek.', en: 'Fuel price increased by 20%.' },
  },
  high_season: {
    name: { tr: 'Yüksek Sezon', en: 'Peak Season', el: 'Υψηλή Περίοδος', fr: 'Haute Saison' },
    desc: { tr: 'Doluluk %92, rüzgâr zayıf.', en: 'Load factor 92%, light wind.' },
  },
};

export function localizeWhatIfPreset(id: ScenarioPreset['id'], locale?: ActiveLocaleCode) {
  const entry = WHATIF_PRESET_MAP[id];
  return {
    name: pickLocaleText(entry.name, locale),
    description: pickLocaleText(entry.desc, locale),
  };
}

const COMPARE_ROW_MAP: Record<
  CompareRow['key'],
  { label: LocaleTextMap; unit: LocaleTextMap }
> = {
  oneWayMinutes: {
    label: { tr: 'Sefer süresi', en: 'Sailing time' },
    unit: { tr: 'dk', en: 'min', el: 'λεπτά', fr: 'min' },
  },
  fuelPerTripKg: {
    label: { tr: 'Yakıt (sefer başı)', en: 'Fuel (per sailing)' },
    unit: { tr: 'kg', en: 'kg' },
  },
  dailyNetMarginEur: {
    label: { tr: 'Günlük net marj', en: 'Daily net margin' },
    unit: { tr: '€', en: '€' },
  },
  breakevenLoadFactorPct: {
    label: { tr: 'Başa-baş doluluk', en: 'Break-even load' },
    unit: { tr: '%', en: '%' },
  },
};

export function localizeCompareRow(row: CompareRow, locale?: ActiveLocaleCode) {
  const entry = COMPARE_ROW_MAP[row.key];
  return {
    label: pickLocaleText(entry.label, locale),
    unit: pickLocaleText(entry.unit, locale),
  };
}

const DEMAND_BAND_MAP: Record<string, LocaleTextMap> = {
  b0630: { tr: 'Erken sabah', en: 'Early morning' },
  b0830: { tr: 'Sabah çıkış', en: 'Morning outbound' },
  b1030: { tr: 'Öğle öncesi', en: 'Late morning' },
  b1230: { tr: 'Öğle', en: 'Midday' },
  b1430: { tr: 'Öğleden sonra', en: 'Afternoon' },
  b1630: { tr: 'Akşam dönüş', en: 'Evening return' },
  b1830: { tr: 'Akşam', en: 'Evening' },
  b2030: { tr: 'Gece', en: 'Night' },
};

export function localizeDemandBand(id: string, fallbackTr: string, locale?: ActiveLocaleCode): string {
  const entry = DEMAND_BAND_MAP[id];
  return entry ? pickLocaleText(entry, locale) : fallbackTr;
}

export function localizeGoldenSource(locale?: ActiveLocaleCode): string {
  return pickLocaleText(
    {
      tr: 'CAELUS referans modeli: talep penceresi varsayımı + rakip tarife tablosu (2026). Gözlenmiş kalkış saati değildir.',
      en: 'CAELUS reference model: demand-band assumption + competitor tariff table (2026). Not observed departure times.',
    },
    locale
  );
}

export function localizeGoldenReasons(
  row: BandRow,
  competitors: readonly CompetitorInput[],
  fallbackTr: readonly string[],
  locale?: ActiveLocaleCode
): string[] {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return [...fallbackTr];
  const names = competitors.filter((_, idx) => row.cells[idx]?.present).map((c) => c.operatorName);
  const pct = Math.round(row.band.demandShare * 100);
  const reasons: string[] = [
    `Demand share ${pct}% (one of the peak windows of the day).`,
    row.free
      ? 'No modelled competitor departure in this window.'
      : `Modelled competitor presence: ${names.join(', ')}.`,
  ];
  if (row.presentCount > 0) {
    const avg =
      row.cells.filter((c) => c.present).reduce((a, c) => a + c.priceDeltaEur, 0) / row.presentCount;
    reasons.push(
      avg > 0
        ? `Average ${Math.round(avg)} € pricier than competitor; no price edge.`
        : avg < 0
          ? `Average ${Math.round(-avg)} € cheaper than competitor; price advantage.`
          : 'Priced at parity with competitor.'
    );
  }
  return reasons;
}

export function localizeFareAnchorLabel(
  mode: FareBasisMode,
  fallbackTr: string,
  locale?: ActiveLocaleCode
): string {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return fallbackTr;
  return mode === 'BASE_FLOOR' ? 'Base Floor Fare' : 'Reference Anchor Fare';
}

/* -------------------------------------------------------------------------- */
/*  Operations engine localizers                                              */
/* -------------------------------------------------------------------------- */

export function localizeOpsVesselLabel(v: OpsVessel, locale?: ActiveLocaleCode): string {
  if (!v.isDefault) return `${v.vessel.name} · IMO ${v.vessel.imo}`;
  return pickLocaleText(
    {
      tr: 'Gemi seçilmedi — küresel IMO sicilinden gemi seçin',
      en: 'No vessel selected — choose a vessel from the global IMO registry',
      el: 'Δεν επιλέχθηκε πλοίο — επιλέξτε από το παγκόσμιο μητρώο IMO',
      fr: 'Aucun navire sélectionné — choisissez un navire dans le registre IMO',
    },
    locale
  );
}

const CRISIS_LABEL_MAP: Record<CrisisType, LocaleTextMap> = {
  storm: { tr: 'Fırtına', en: 'Storm', el: 'Καταιγίδα', fr: 'Tempête' },
  strike: { tr: 'Grev', en: 'Strike', el: 'Απεργία', fr: 'Grève' },
  closure: { tr: 'Liman kapanışı', en: 'Port closure', el: 'Κλείσιμο λιμένα', fr: 'Fermeture portuaire' },
  bunkering: { tr: 'Yakıt ikmali', en: 'Bunkering', el: 'Ανεφοδιασμός', fr: 'Soutage' },
};

export function localizeCrisisLabel(c: CrisisType, locale?: ActiveLocaleCode): string {
  return pickLocaleText(CRISIS_LABEL_MAP[c], locale);
}

export function localizeEliminatedReasons(
  e: EliminatedPort,
  res: DiversionResult,
  locale?: ActiveLocaleCode
): string[] {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return e.reasonsTr;
  const input = res.input;
  const port = e.port;
  const dist = e.distanceFromPositionNm;
  const reasons: string[] = [];
  if (input.affectedUnlocode && port.unlocode === input.affectedUnlocode) {
    reasons.push(`Affected port (${localizeCrisisLabel(input.crisis, loc)})`);
  }
  if (port.maxDepthMeters === null) {
    reasons.push('Port depth unknown');
  } else if (port.maxDepthMeters < res.requiredDepthM) {
    reasons.push(
      `Insufficient depth: ${fmtLocaleNum(port.maxDepthMeters, 1, loc)} m < required ${fmtLocaleNum(
        res.requiredDepthM,
        2,
        loc
      )} m (draft ${fmtLocaleNum(input.vessel.draftMeters, 2, loc)} + UKC ${fmtLocaleNum(
        input.ukcMeters,
        2,
        loc
      )})`
    );
  }
  if (port.maxLoaMeters === null) {
    reasons.push('Port length limit unknown');
  } else if (port.maxLoaMeters < input.vessel.loaMeters) {
    reasons.push(
      `Insufficient max LOA: ${fmtLocaleNum(port.maxLoaMeters, 1, loc)} m < ${fmtLocaleNum(
        input.vessel.loaMeters,
        1,
        loc
      )} m`
    );
  }
  if (input.requireCustoms24h && !port.customs24h) {
    reasons.push(port.customs24h === null ? 'Customs hours unknown' : 'No 24-hour customs service');
  }
  if (input.requireSchengenGate && !port.schengenGate) {
    reasons.push('Not a Schengen border gate');
  }
  if (dist > input.maxRangeNm) {
    reasons.push(
      `Out of range: ${fmtLocaleNum(dist, 1, loc)} NM > ${fmtLocaleNum(input.maxRangeNm, 1, loc)} NM`
    );
  }
  if (input.crisis === 'bunkering') {
    const speed = Math.max(1, input.speedKnots);
    const needTon = ((dist / speed) * input.vessel.fuelBurnKgPerHourAtService) / 1000;
    const usable =
      (input.remainingFuelTon * (100 - Math.max(0, Math.min(100, input.fuelReservePct)))) / 100;
    if (needTon > usable) {
      reasons.push(
        `Insufficient fuel: ${fmtLocaleNum(needTon, 2, loc)} t needed > usable ${fmtLocaleNum(
          usable,
          2,
          loc
        )} t`
      );
    }
  }
  return reasons.length > 0 ? reasons : ['Port criteria not met'];
}

export function localizeReferenceTariffLabel(locale?: ActiveLocaleCode): string {
  return pickLocaleText(
    {
      tr: 'Referans tarife — resmi liman tarifesiyle değiştirin',
      en: 'Reference tariff — replace with official port tariff',
      el: 'Τιμολόγιο αναφοράς — αντικαταστήστε με το επίσημο λιμενικό τιμολόγιο',
      fr: 'Tarif de référence — remplacer par le tarif portuaire officiel',
    },
    locale
  );
}

const CHARGE_META: Record<
  ChargeId,
  { label: LocaleTextMap; unitLabel: LocaleTextMap; note: LocaleTextMap }
> = {
  port_tonnage: {
    label: { tr: 'Liman / tonaj resmi', en: 'Port & tonnage dues' },
    unitLabel: { tr: '—', en: '—' },
    note: { tr: 'Gros tonaj üzerinden uğrak başına.', en: 'Per port call based on gross tonnage.' },
  },
  pilotage: {
    label: { tr: 'Pilotaj', en: 'Pilotage' },
    unitLabel: { tr: 'işlem (giriş + çıkış)', en: 'moves (in + out)' },
    note: { tr: 'Giriş ve çıkış için iki pilotaj işlemi.', en: 'Two pilotage movements (arrival and departure).' },
  },
  towage: {
    label: { tr: 'Römorkör', en: 'Towage (tugs)' },
    unitLabel: { tr: 'römorkör', en: 'tugs' },
    note: {
      tr: 'Varsayılan römorkör sayısı GT sınırına göre (<500: 0, <5.000: 1, diğer: 2) — düzenleyin.',
      en: 'Default tug count by GT band (<500: 0, <5,000: 1, other: 2) — adjust per port.',
    },
  },
  mooring: {
    label: { tr: 'Palamar / halat', en: 'Mooring / linesmen' },
    unitLabel: { tr: 'işlem (alma + çözme)', en: 'ops (mooring + unmooring)' },
    note: { tr: 'Palamar alma ve çözme.', en: 'Mooring and unmooring services.' },
  },
  berth: {
    label: { tr: 'Rıhtım', en: 'Berth occupancy' },
    unitLabel: { tr: '—', en: '—' },
    note: {
      tr: 'GT × faturalanan saat × €/GT-saat. Kalış yukarı yuvarlanır (en az 1 saat).',
      en: 'GT × billed hours × €/GT-hour. Stay rounded up (minimum 1 hour).',
    },
  },
  agency: {
    label: { tr: 'Acente', en: 'Port agency fee' },
    unitLabel: { tr: '—', en: '—' },
    note: { tr: 'Sabit hizmet bedeli + GT bazlı pay.', en: 'Fixed attendance fee plus GT-based component.' },
  },
  passport_visa: {
    label: { tr: 'Pasaport / vize hizmeti', en: 'Border & visa handling' },
    unitLabel: { tr: 'yolcu', en: 'passengers' },
    note: { tr: 'Yolcu başına sınır kontrol hizmeti.', en: 'Per-passenger border control service.' },
  },
  waste: {
    label: { tr: 'Atık', en: 'Waste reception' },
    unitLabel: { tr: '—', en: '—' },
    note: { tr: 'Uğrak başına sabit atık teslim bedeli.', en: 'Fixed MARPOL waste reception fee per call.' },
  },
  passenger_fee: {
    label: { tr: 'Yolcu ücreti', en: 'Passenger terminal fee' },
    unitLabel: { tr: 'yolcu', en: 'passengers' },
    note: { tr: 'Yolcu başına liman yolcu ücreti.', en: 'Per-passenger port terminal fee.' },
  },
};

export function localizeChargeLine(line: ChargeLine, locale?: ActiveLocaleCode) {
  const loc = locale ?? getActiveLocale();
  const meta = CHARGE_META[line.id];
  const label = meta ? pickLocaleText(meta.label, loc) : line.labelTr;
  const unitLabel = meta ? pickLocaleText(meta.unitLabel, loc) : line.coefficients.unitLabelTr;
  const note = meta ? pickLocaleText(meta.note, loc) : line.coefficients.noteTr;
  if (loc === 'tr') return { label, unitLabel, note, formula: line.formulaTr };
  const c = line.coefficients;
  const fmt = (x: number) => x.toLocaleString(getActiveIntlLocale(loc), { maximumFractionDigits: 4 });
  const parts: string[] = [];
  if (c.fixedEur) parts.push(`${fmt(c.fixedEur)} fixed`);
  if (c.perGtEur) {
    parts.push(`${fmt(line.grossTonnage)} GT${c.gtFactor !== 1 ? ` × ${fmt(c.gtFactor)}` : ''} × ${fmt(c.perGtEur)} €/GT`);
  }
  if (c.perUnitEur && c.units) parts.push(`${fmt(c.units)} ${unitLabel} × ${fmt(c.perUnitEur)} €`);
  return { label, unitLabel, note, formula: parts.join(' + ') || '0 €' };
}

const TURNAROUND_COMP_MAP: Record<TurnaroundComponent['id'], LocaleTextMap> = {
  berthing: { tr: 'Yanaşma', en: 'Berthing' },
  disembark: { tr: 'Yolcu indirme', en: 'Passenger disembarkation' },
  boarding: { tr: 'Yolcu bindirme', en: 'Passenger boarding' },
  queue: { tr: 'Pasaport / vize kuyruğu', en: 'Passport / visa queue' },
  vehicle: { tr: 'Araç boşaltma-yükleme', en: 'Vehicle discharge & loading' },
  supply: { tr: 'İkmal ve atık', en: 'Bunkering, stores & waste' },
  security: { tr: 'Güvenlik kontrolü', en: 'Security screening' },
  departure: { tr: 'Kalkış hazırlığı', en: 'Departure preparation' },
};

export function localizeTurnaroundComponent(
  id: TurnaroundComponent['id'],
  locale?: ActiveLocaleCode
): string {
  return pickLocaleText(TURNAROUND_COMP_MAP[id], locale);
}

export function localizeParallelWinner(r: TurnaroundResult, locale?: ActiveLocaleCode): string {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return r.parallelWinnerTr;
  if (r.parallelBlockMin === r.passengerPathMin) return 'passenger path';
  if (r.parallelBlockMin === r.vehiclePathMin) return 'vehicle path';
  return 'supply / waste path';
}

export function localizeQueueStation(
  idKey: 'passport' | 'visa',
  locale?: ActiveLocaleCode
): string {
  return idKey === 'passport'
    ? pickLocaleText({ tr: 'Pasaport kontrolü', en: 'Passport control' }, locale)
    : pickLocaleText({ tr: 'Kapıda vize', en: 'Visa on arrival' }, locale);
}

export function localizeQueueDelayBasis(
  q: PassengerQueueResult,
  locale?: ActiveLocaleCode
): string {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return q.delayBasisTr;
  return q.anyUnstable
    ? 'Fluid backlog estimate (ρ ≥ 1: arrivals exceed service capacity).'
    : 'Steady-state M/M/c Erlang-C average waiting time.';
}

const DOSSIER_DOC_TITLES: Record<string, LocaleTextMap> = {
  fal1: { tr: 'FAL 1 — Genel Beyan', en: 'FAL 1 — General Declaration' },
  fal2: { tr: 'FAL 2 — Kargo Beyanı', en: 'FAL 2 — Cargo Declaration' },
  fal3: { tr: 'FAL 3 — Gemi Malzemeleri Beyanı', en: 'FAL 3 — Ship’s Stores Declaration' },
  fal4: { tr: 'FAL 4 — Mürettebat Eşyası Beyanı', en: 'FAL 4 — Crew’s Effects Declaration' },
  fal5: { tr: 'FAL 5 — Mürettebat Listesi', en: 'FAL 5 — Crew List' },
  fal6: { tr: 'FAL 6 — Yolcu Listesi', en: 'FAL 6 — Passenger List' },
  fal7: { tr: 'FAL 7 — Tehlikeli Madde Manifestosu', en: 'FAL 7 — Dangerous Goods Manifest' },
  summary: { tr: 'Mürettebat ve Yolcu Özeti', en: 'Crew & Passenger Summary' },
  letter: { tr: 'Acente Atama Mektubu', en: 'Port Agency Appointment Letter' },
  pda: { tr: 'PDA Teklifi — Tahmini Liman Masrafı', en: 'PDA Proforma — Estimated Port Charges' },
};

export function localizeDossierDocTitle(
  id: string,
  fallbackTr: string,
  locale?: ActiveLocaleCode
): string {
  const entry = DOSSIER_DOC_TITLES[id];
  return entry ? pickLocaleText(entry, locale) : fallbackTr;
}

export function localizeFillLater(locale?: ActiveLocaleCode): string {
  return pickLocaleText(
    {
      tr: 'Kaptan/acente tarafından doldurulacak',
      en: 'To be completed by Master / Agent',
      el: 'Να συμπληρωθεί από Πλοίαρχο / Πράκτορα',
      fr: 'À compléter par le Commandant / Agent',
    },
    locale
  );
}

const SPOOF_VERDICT_LIST: readonly LocaleTextMap[] = [
  { tr: 'Temiz', en: 'Clean', el: 'Καθαρό', fr: 'Normal' },
  { tr: 'Şüpheli', en: 'Suspicious', el: 'Ύποπτο', fr: 'Suspect' },
  { tr: 'Sahte İz (Spoofing)', en: 'Spoofed Track', el: 'Παραποιημένο Ίχνος', fr: 'Trace Usurpée' },
];

const SPOOF_VERDICT_LOOKUP = new Map<string, LocaleTextMap>(
  SPOOF_VERDICT_LIST.flatMap((entry) => [
    [entry.tr, entry],
    [entry.en, entry],
  ])
);

export function localizeSpoofVerdict(
  verdictTr: VesselSpoofReport['verdictTr'],
  locale?: ActiveLocaleCode
): string {
  const entry = SPOOF_VERDICT_LOOKUP.get(verdictTr);
  return entry
    ? pickLocaleText(entry, locale)
    : pickLocaleText(SPOOF_VERDICT_LIST[2], locale);
}

/* -------------------------------------------------------------------------- */
/*  Suppliers & Legal engine localizers                                       */
/* -------------------------------------------------------------------------- */

const SUPPLIER_CATEGORY_MAP: Record<SupplierCategoryId, LocaleTextMap> = {
  bunkering: { tr: 'Yakıt / Bunkering', en: 'Fuel / Bunkering' },
  towage: { tr: 'Römorkör', en: 'Towage' },
  mooring: { tr: 'Palamar', en: 'Mooring' },
  provisions: { tr: 'İkmal / Provizyon', en: 'Provisions / Stores' },
  agency: { tr: 'Liman Acentesi', en: 'Port Agency' },
  class_survey: { tr: 'Klas Sörveyi', en: 'Class Survey' },
  shipyard: { tr: 'Tersane / Havuz', en: 'Shipyard / Drydock' },
  spares: { tr: 'Yedek Parça', en: 'Spare Parts' },
};

export function localizeSupplierCategory(
  id: SupplierCategoryId,
  locale?: ActiveLocaleCode
): string {
  return pickLocaleText(SUPPLIER_CATEGORY_MAP[id], locale);
}

const SCORECARD_STATUS_MAP: Record<SupplierScorecardRow['status'], LocaleTextMap> = {
  strong: { tr: 'Güçlü', en: 'Strong', el: 'Ισχυρό', fr: 'Solide' },
  watch: { tr: 'İzlemede', en: 'Watchlist', el: 'Υπό παρακολούθηση', fr: 'Sous surveillance' },
  risky: { tr: 'Riskli', en: 'At Risk', el: 'Σε κίνδυνο', fr: 'À risque' },
};

export function localizeScorecardStatus(
  status: SupplierScorecardRow['status'],
  locale?: ActiveLocaleCode
): string {
  return pickLocaleText(SCORECARD_STATUS_MAP[status], locale);
}

export function localizeSupplierSampleNote(locale?: ActiveLocaleCode): string {
  return pickLocaleText(
    {
      tr: 'Yerel kasa (USER_VAULT) tedarikçi teklif ve performans karnesi motoru.',
      en: 'Local Vault (USER_VAULT) supplier quote comparison and performance scorecard engine.',
    },
    locale
  );
}

const AUTHORITY_LOCALE_MAP: Record<
  string,
  { name: LocaleTextMap; role: LocaleTextMap; trigger: LocaleTextMap; contact: LocaleTextMap }
> = {
  'tr-liman-baskanligi': {
    name: { tr: 'Bölge Liman Başkanlığı (UAB Denizcilik GM)', en: 'Regional Harbour Master (DG Maritime Affairs)' },
    role: {
      tr: 'Liman giriş/çıkış izni (ordino), gemi sörvey/PSC ve rıhtım denetimi',
      en: 'Port clearance, vessel survey/PSC, and berth inspection',
    },
    trigger: {
      tr: 'Varıştan en az 24 saat önce ön bildirim + FAL 1–7 beyanları',
      en: 'Pre-arrival notice ≥24h prior + IMO FAL 1–7 declarations',
    },
    contact: {
      tr: 'Doğrulanacak — ilgili ilçe Liman Başkanlığı rehberinden ekleyin',
      en: 'To verify — add local Harbour Master office contact from directory',
    },
  },
  'tr-kiyi-emniyeti': {
    name: { tr: 'Kıyı Emniyeti Genel Müdürlüğü (KEGM)', en: 'Directorate General of Coastal Safety (KEGM)' },
    role: {
      tr: 'Kılavuzluk, römorkaj, seyir yardımcıları, arama-kurtarma ve GTH (VTS)',
      en: 'Pilotage, towage, aids to navigation, SAR, and VTS',
    },
    trigger: {
      tr: 'Boğaz/liman yaklaşımında VHF GTH çağrısı ve kılavuzluk talebi',
      en: 'VHF VTS check-in and pilotage request on strait/port approach',
    },
    contact: {
      tr: 'Doğrulanacak — bölge kılavuzluk istasyonu numarasını SMS planından ekleyin',
      en: 'To verify — add regional pilot station contact from SMS plan',
    },
  },
  'tr-sahil-guvenlik': {
    name: { tr: 'Sahil Güvenlik Komutanlığı', en: 'Turkish Coast Guard Command' },
    role: {
      tr: 'Deniz emniyeti, arama-kurtarma (SAR) ve deniz kirliliği müdahalesi',
      en: 'Maritime safety, Search & Rescue (SAR), and marine pollution response',
    },
    trigger: {
      tr: 'Acil durum (SAR / çatma / kirlilik) ve güvenlik olayları — anında',
      en: 'Emergencies (SAR / collision / pollution) and security incidents — immediate',
    },
    contact: {
      tr: 'Doğrulanacak — yerel komutanlık hattını acil planınızdan ekleyin',
      en: 'To verify — add local command emergency line from contingency plan',
    },
  },
  'tr-gumruk': {
    name: { tr: 'Gümrük Müdürlüğü ve Gümrük Muhafaza', en: 'Customs Directorate & Enforcement' },
    role: {
      tr: 'Yolcu/araç/yük gümrük işlemleri, kumanya ve duty-free denetimi',
      en: 'Passenger/vehicle/cargo clearance, ship stores, and duty-free oversight',
    },
    trigger: {
      tr: 'Varış öncesi elektronik özet beyan ve yolcu/araç manifestosu',
      en: 'Pre-arrival electronic summary declaration and passenger/vehicle manifest',
    },
    contact: {
      tr: 'Doğrulanacak — liman gümrük müdürlüğü iletişimini ekleyin',
      en: 'To verify — add port customs directorate contact',
    },
  },
  'tr-pasaport-goc': {
    name: { tr: 'Deniz Hudut Kapısı Pasaport Bürosu', en: 'Maritime Border Gate Passport Office' },
    role: {
      tr: 'Uluslararası yolcu/mürettebat pasaport giriş-çıkış kontrolü',
      en: 'International passenger and crew passport entry/exit control',
    },
    trigger: {
      tr: 'Sefer öncesi FAL 5 (Mürettebat) ve FAL 6 (Yolcu) listesi',
      en: 'Pre-departure FAL 5 (Crew) and FAL 6 (Passenger) lists',
    },
    contact: {
      tr: 'Doğrulanacak — hudut kapısı şube numarasını ekleyin',
      en: 'To verify — add border gate branch contact',
    },
  },
  'tr-liman-saglik': {
    name: { tr: 'Türkiye Hudut ve Sahiller Sağlık GM', en: 'General Directorate of Border & Coastal Health' },
    role: {
      tr: 'Deniz Sağlık Bildirimi (MDH), gemi sağlık sertifikası (SSCEC/SSCC)',
      en: 'Maritime Declaration of Health (MDH) and Ship Sanitation Certificates (SSCEC/SSCC)',
    },
    trigger: {
      tr: 'Uluslararası varış öncesi Deniz Sağlık Bildirimi (MDH)',
      en: 'Maritime Declaration of Health (MDH) prior to international arrival',
    },
    contact: {
      tr: 'Doğrulanacak — liman sağlık denetleme merkezi numarasını ekleyin',
      en: 'To verify — add port health inspection office contact',
    },
  },
  'gr-limeniko': {
    name: { tr: 'Yunanistan Sahil Güvenliği / Liman Başkanlığı', en: 'Hellenic Coast Guard / Port Authority (Limenarcheio)' },
    role: {
      tr: 'Yunan limanlarında giriş/çıkış izni, rıhtım tahsisi, PSC ve SAR',
      en: 'Greek port clearance, berth allocation, PSC, and SAR',
    },
    trigger: {
      tr: 'Varıştan 24 saat önce EMSWe / FAL 1–7 bildirimi',
      en: 'EMSWe / FAL 1–7 notification 24 hours prior to arrival',
    },
    contact: {
      tr: 'Doğrulanacak — ada Limenarcheio iletişimini yerel acenteden teyit edin',
      en: 'To verify — confirm island Limenarcheio contact via local agent',
    },
  },
  'gr-ynanp': {
    name: { tr: 'Yunanistan Denizcilik ve Ada Politikası Bakanlığı', en: 'Hellenic Ministry of Maritime Affairs & Insular Policy' },
    role: {
      tr: 'Hat izinleri, kabotaj ve yolcu gemisi mevzuat düzenlemeleri',
      en: 'Route licensing, cabotage, and passenger vessel regulations',
    },
    trigger: {
      tr: 'Sezonluk hat başvurusu ve tarife değişiklik bildirimleri',
      en: 'Seasonal route applications and timetable amendment filings',
    },
    contact: {
      tr: 'Doğrulanacak — resmi bakanlık iletişim kanallarından teyit edin',
      en: 'To verify — confirm via official ministry channels',
    },
  },
  'gr-customs-aade': {
    name: { tr: 'Yunanistan Gümrük İdaresi (AADE)', en: 'Hellenic Customs Authority (AADE)' },
    role: {
      tr: 'AB dışı gelişlerde gümrük, araç ve gemi kumanya kontrolü',
      en: 'Non-EU arrival customs, vehicle, and ship stores control',
    },
    trigger: {
      tr: 'Varış öncesi FAL 2/3/4 ve gümrük beyanı',
      en: 'Pre-arrival FAL 2/3/4 and customs declaration',
    },
    contact: {
      tr: 'Doğrulanacak — ilgili ada gümrük ofisini acenteden teyit edin',
      en: 'To verify — confirm local island customs office via agent',
    },
  },
  'gr-border-police': {
    name: { tr: 'Yunanistan Sınır Polisi (Schengen / Kapıda Vize)', en: 'Hellenic Border Police (Schengen / Visa on Arrival)' },
    role: {
      tr: 'Schengen sınır geçiş kontrolü ve Doğu Ege kapıda vize işlemleri',
      en: 'Schengen border control and Eastern Aegean visa-on-arrival processing',
    },
    trigger: {
      tr: 'Yolcu manifestosu (FAL 6) ve kapıda vize ön başvuru dosyaları (≥24–48 saat önce)',
      en: 'Passenger manifest (FAL 6) and visa-on-arrival pre-files (≥24–48h prior)',
    },
    contact: {
      tr: 'Doğrulanacak — ada pasaport kontrol bürosunu yerel acenteden teyit edin',
      en: 'To verify — confirm island passport control desk via local agent',
    },
  },
};

export function localizeAuthority(a: PortAuthorityEntry, locale?: ActiveLocaleCode) {
  const entry = AUTHORITY_LOCALE_MAP[a.id];
  if (!entry) {
    return {
      name: a.nameTr,
      role: a.roleTr,
      trigger: a.notificationTriggerTr,
      contactNote: a.contactNoteTr,
    };
  }
  return {
    name: pickLocaleText(entry.name, locale),
    role: pickLocaleText(entry.role, locale),
    trigger: pickLocaleText(entry.trigger, locale),
    contactNote: pickLocaleText(entry.contact, locale),
  };
}

const CORR_LANG_MAP: Record<CorrespondenceLang, LocaleTextMap> = {
  tr: { tr: 'Türkçe (TR)', en: 'Turkish (TR)', el: 'Τουρκικά (TR)', fr: 'Turc (TR)' },
  en: { tr: 'İngilizce (EN)', en: 'English (EN)', el: 'Αγγλικά (EN)', fr: 'Anglais (EN)' },
  el: { tr: 'Yunanca (EL)', en: 'Greek (EL)', el: 'Ελληνικά (EL)', fr: 'Grec (EL)' },
  fr: { tr: 'Fransızca (FR)', en: 'French (FR)', el: 'Γαλλικά (FR)', fr: 'Français (FR)' },
};

export function localizeCorrespondenceLang(
  code: CorrespondenceLang,
  locale?: ActiveLocaleCode
): string {
  return pickLocaleText(CORR_LANG_MAP[code], locale);
}

const LEGAL_TEMPLATE_MAP: Record<
  LegalTemplateId,
  { label: LocaleTextMap; basis: LocaleTextMap }
> = {
  agent_nomination: {
    label: { tr: 'Acente Atama Mektubu', en: 'Port Agency Appointment Letter' },
    basis: { tr: 'BIMCO acentelik atama teamülü', en: 'BIMCO agency appointment practice' },
  },
  port_prenotice: {
    label: { tr: 'Liman Otoritesine Ön Bildirim', en: 'Port Authority Pre-Arrival Notice' },
    basis: { tr: 'IMO FAL Sözleşmesi (24 saat ön bildirim)', en: 'IMO FAL Convention (24h pre-arrival notice)' },
  },
  class_survey: {
    label: { tr: 'Klas Kuruluşuna Sörvey Talebi', en: 'Classification Society Survey Request' },
    basis: { tr: 'IACS / SOLAS yıllık ve ara sörvey prosedürü', en: 'IACS / SOLAS annual & intermediate survey procedure' },
  },
  supplier_delay: {
    label: { tr: 'Tedarikçiye Gecikme İhtarı', en: 'Supplier Delay Notice' },
    basis: { tr: 'Ticari tedarik sözleşmesi temerrüt bildirimi', en: 'Commercial supply contract default notice' },
  },
  passenger_refund_1177: {
    label: { tr: 'Yolcu İade ve Tazminat Yanıtı (AB 1177/2010)', en: 'Passenger Refund & Compensation Response (EU 1177/2010)' },
    basis: { tr: 'AB (EU) 1177/2010 Yönetmeliği Md. 18, 19 ve 20', en: 'Regulation (EU) No 1177/2010 Art. 18, 19 & 20' },
  },
  supplier_dispute: {
    label: { tr: 'Tedarikçi Fatura / Hizmet Uyuşmazlığı Yanıtı', en: 'Supplier Invoice / Service Dispute Response' },
    basis: { tr: 'Fatura itiraz ve sözleşme uyuşmazlık yanıtı', en: 'Invoice protest & contractual dispute response' },
  },
  liability_disclaimer: {
    label: { tr: 'Sorumluluk Reddi / Mücbir Sebep İhtilaf Bildirimi', en: 'Liability Disclaimer / Force Majeure Notice' },
    basis: { tr: 'Deniz ticareti mücbir sebep ve ihtirazi kayıt bildirimi', en: 'Maritime force majeure and reservation-of-rights notice' },
  },
};

export function localizeLegalTemplate(id: LegalTemplateId, locale?: ActiveLocaleCode) {
  const entry = LEGAL_TEMPLATE_MAP[id];
  return {
    label: pickLocaleText(entry.label, locale),
    basis: pickLocaleText(entry.basis, locale),
  };
}

export function localizeEu1177Basis(eu: Eu1177Assessment, locale?: ActiveLocaleCode): string {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return eu.basisTr;
  return `Regulation (EU) No 1177/2010 Art. 18 (>90 min delay refund/re-routing) & Art. 19 (25% at ≥${eu.thresholdHours25}h, 50% at ≥${eu.thresholdHours50}h; ≤6 € exemption applies).`;
}

const CONTRACT_RULE_EN: Record<string, string> = {
  DEM_PART_THEREOF: '"Per day or part thereof": partial days count as full days — hidden demurrage escalation over pro rata.',
  DEM_ONCE_ALWAYS: 'Once on demurrage, always on demurrage — laytime exceptions cease once demurrage begins.',
  DEM_ESCALATION: 'Stepped/escalating demurrage rate — daily exposure multiplies as delay extends.',
  LAY_SHINC: 'SHINC: Sundays and holidays count as laytime — shifts calendar risk to charterer.',
  LAY_SHEX_EIU: 'SHEX "even if used": excepted periods do not count even when worked — adverse to owner.',
  LAY_WIBON: 'WIBON: berth congestion waiting time shifts to charterer.',
  LAY_WIPON: 'WIPON: off-port waiting time may count as laytime — adverse to charterer.',
  LAY_WIFPON: 'WIFPON: free pratique delay shifts to charterer.',
  LAY_WCCON: 'WCCON: customs clearance delay shifts to charterer.',
  NOR_ANY_TIME: 'Notice of Readiness tenderable at any time (day/night) — laytime starts earlier.',
  LAY_NO_TURN_TIME: 'Free / turn time waived — laytime commences immediately upon NOR.',
  LAY_SHIFTING_COUNTS: 'Shifting time between berths counts as laytime.',
  OFFHIRE_WHATSOEVER: '"Any other cause whatsoever": removes ejusdem generis limits — broad off-hire exposure for owner.',
  OFFHIRE_NO_NET_LOSS: 'Off-hire clause lacks "net loss of time" wording — risk of period off-hire interpretation.',
  OFFHIRE_UNDERPERFORMANCE: 'Speed/consumption underperformance triggers off-hire.',
  OFFHIRE_DETENTION: 'Port state / authority detention triggers off-hire — shifts PSC/sanctions delay to owner.',
  FM_NO_NOTICE: 'Force majeure clause lacks notice requirement or timeframe — dispute risk.',
  FM_EXCLUSIONS: 'Epidemic, strike, war, or closure events carved out from force majeure.',
  FM_LAYTIME_RUNS: 'Force majeure or strikes do not suspend laytime/demurrage — full exposure on charterer.',
  LIAB_UNLIMITED: 'Unlimited liability — overrides LLMC / contractual liability caps.',
  INDEMNITY_HOWSOEVER: '"Howsoever arising" indemnity — broad strict-liability indemnification.',
  TIME_BAR_SHORT: 'Short demurrage/claim time bar — claim lapses if supporting documents are delayed.',
  DESPATCH_ALL_TIME: 'Despatch on "all time saved" (ATS): includes excepted periods — increases owner despatch outlay.',
  UNILATERAL_TERMINATION: 'Unilateral / termination-for-convenience right.',
  AGENCY_FUNDS_ADVANCE: 'Advance disbursement funding required — standard FONASBA practice; plan working capital.',
  AGENCY_EXCLUSIVE: 'Exclusive agency appointment — prevents nominating competing agents in the region.',
  PAYMENT_LATE_INTEREST: 'Monthly late-payment interest — high annualized financing cost.',
  FM_MISSING: 'No force majeure or general exceptions clause detected.',
  WAR_CLAUSE_MISSING: 'No war risks clause (e.g. BIMCO CONWARTIME/VOYWAR) detected.',
  SANCTIONS_CLAUSE_MISSING: 'No sanctions clause (e.g. BIMCO Sanctions Clause) detected.',
  LAW_ARBITRATION_MISSING: 'No governing law or arbitration clause detected.',
  DEM_RATE_MISSING: 'Laytime specified without a stated demurrage rate.',
  AGENT_LIABILITY_CAP_MISSING: 'Agency agreement lacks an agent liability cap (standard under FONASBA terms).',
};

export function localizeContractFinding(f: RiskFinding, locale?: ActiveLocaleCode): string {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return f.explanationTr;
  return CONTRACT_RULE_EN[f.ruleId] ?? f.ruleId.replace(/_/g, ' ');
}

export function localizeContractDiffSummary(diff: ContractDiffResult, locale?: ActiveLocaleCode): string {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return diff.summaryTr;
  return `Revision diff: +${diff.introducedRisks.length} introduced risk(s), −${diff.removedRisks.length} removed risk(s) (net risk delta ${diff.riskDelta >= 0 ? '+' : ''}${diff.riskDelta}).`;
}

export function localizeSanctionsReasons(
  screening: {
    verdict: 'LOCKED' | 'REVIEW' | 'CLEAR';
    imoValid: boolean | null;
    hits: readonly { entity: { caption: string }; matchType?: string }[];
    programsMatched: readonly string[];
    shadowFleetListed: boolean;
    darkFleetScore: number;
    reasonsTr: readonly string[];
  },
  hasIdentifier: boolean,
  locale?: ActiveLocaleCode,
  listLoaded = true
): string[] {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return [...screening.reasonsTr];
  if (!hasIdentifier) {
    return [
      pickLocaleText(
        {
          tr: 'Tarama için gemi adı veya 7 haneli IMO numarası girin.',
          en: 'Enter a vessel name or 7-digit IMO number to run offline sanctions screening.',
          el: 'Εισαγάγετε όνομα πλοίου ή 7ψήφιο IMO για έλεγχο κυρώσεων εκτός σύνδεσης.',
          fr: 'Saisissez le nom du navire ou le numéro IMO à 7 chiffres pour lancer le contrôle hors ligne.',
        },
        loc
      ),
    ];
  }
  const out: string[] = [];
  if (screening.imoValid === false) {
    out.push('IMO check digit failed SOLAS XI-1/3 validation.');
  }
  if (screening.hits.length > 0) {
    out.push(
      `Matched ${screening.hits.length} sanctions record(s)${
        screening.programsMatched.length > 0 ? ` (${screening.programsMatched.join(', ')})` : ''
      }.`
    );
  }
  if (screening.shadowFleetListed) {
    out.push('Vessel flagged on shadow-fleet intelligence dataset.');
  }
  if (screening.darkFleetScore >= 50) {
    out.push(`Elevated shadow-fleet behaviour score (${screening.darkFleetScore}/100) — compliance officer review required.`);
  }
  if (out.length === 0 && listLoaded) {
    out.push('No sanctions match found in the loaded offline dataset.');
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/*  Wave 2 Finance Risk & Studio localizers                                   */
/* -------------------------------------------------------------------------- */

const VARIANCE_DRIVER_MAP: Record<VarianceDriverId, LocaleTextMap> = {
  load_volume: { tr: 'Doluluk / yolcu hacmi', en: 'Load / passenger volume' },
  fare_mix: { tr: 'Bilet fiyatı / kanal karışımı', en: 'Fare / channel mix' },
  fuel_price: { tr: 'Yakıt birim fiyatı', en: 'Fuel unit price' },
  fuel_volume: { tr: 'Yakıt tüketim miktarı', en: 'Fuel consumption volume' },
  delay: { tr: 'Gecikme / sürastarya', en: 'Delay / demurrage' },
  weather: { tr: 'Hava / rota sapması', en: 'Weather / diversion' },
  fx: { tr: 'Kur farkı', en: 'FX variance' },
  other: { tr: 'Diğer sefer masrafları', en: 'Other voyage costs' },
};

export function localizeVarianceDriver(
  id: VarianceDriverId,
  fallbackTr: string,
  locale?: ActiveLocaleCode
): string {
  const entry = VARIANCE_DRIVER_MAP[id];
  return entry ? pickLocaleText(entry, locale) : fallbackTr;
}

const NPV_OPTION_MAP: Record<'buy' | 'charter' | 'newbuild', LocaleTextMap> = {
  buy: { tr: 'İkinci El Alım', en: 'Secondhand Purchase' },
  charter: { tr: 'Kiralama (TC)', en: 'Time Charter (TC)' },
  newbuild: { tr: 'Yeni İnşa', en: 'Newbuild' },
};

export function localizeNpvOption(
  key: 'buy' | 'charter' | 'newbuild',
  locale?: ActiveLocaleCode
): string {
  return pickLocaleText(NPV_OPTION_MAP[key], locale);
}
