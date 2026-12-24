import { addMonthsToDay, isoOfDay, parseIsoDay } from './dateUtil';
import { pickLocaleText } from '../../i18n/activeLocale';

/**
 * Mürettebat belge geçerliliği ve denizde hizmet (sea-time) — saf motor.
 *
 * Kaynaklar:
 *  - STCW 1978 (değişikliklerle) Kural II/2 ve III/2, STCW Kodu Tablo A-II/2 ve A-III/2:
 *      Birinci zabit (≥3000 GT): vardiya zabiti olarak ≥12 ay onaylı denizde hizmet.
 *      Kaptan (≥3000 GT): ≥36 ay onaylı denizde hizmet; birinci zabit olarak ≥12 ay varsa ≥24 aya indirilebilir.
 *      Başmühendis (≥3000 kW): ≥36 ay; ikinci mühendis olarak ≥12 ay varsa ≥24 ay.
 *  - MLC 2006 Standart A1.2: sağlık raporu azami 2 yıl; 18 yaş altı azami 1 yıl.
 * 1 ay = 30 gün varsayımı CAELUS'a aittir (idareler farklı sayabilir); <3000 GT için idare şartlarını doğrulayın.
 */

export const DAYS_PER_SERVICE_MONTH = 30;

export type CrewRoleId =
  | 'master'
  | 'chief_officer'
  | 'oow'
  | 'chief_engineer'
  | 'second_engineer'
  | 'deck_rating'
  | 'engine_rating';

export type CrewDocId = 'coc' | 'gmdss' | 'basic_safety' | 'crowd_mgmt' | 'hsc_type' | 'medical' | 'passport';

export interface CrewDocDef {
  id: CrewDocId;
  nameTr: string;
  regTr: string;
}

export const CREW_DOCS: readonly CrewDocDef[] = [
  {
    id: 'coc',
    get nameTr() {
      return pickLocaleText({ tr: 'Yeterlik belgesi', en: 'Certificate of Competency (CoC)' });
    },
    get regTr() {
      return 'STCW II/1–II/5, III/1–III/5';
    },
  },
  {
    id: 'gmdss',
    get nameTr() {
      return pickLocaleText({ tr: 'GMDSS telsiz belgesi', en: 'GMDSS Radio Operator Certificate' });
    },
    get regTr() {
      return 'STCW IV/2';
    },
  },
  {
    id: 'basic_safety',
    get nameTr() {
      return pickLocaleText({ tr: 'Temel güvenlik eğitimi', en: 'Basic Safety Training (BST)' });
    },
    get regTr() {
      return 'STCW VI/1';
    },
  },
  {
    id: 'crowd_mgmt',
    get nameTr() {
      return pickLocaleText({ tr: 'Kalabalık yönetimi', en: 'Crowd Management' });
    },
    get regTr() {
      return 'STCW V/2';
    },
  },
  {
    id: 'hsc_type',
    get nameTr() {
      return pickLocaleText({ tr: 'Hızlı gemi tip eğitimi', en: 'High-Speed Craft Type Rating' });
    },
    get regTr() {
      return pickLocaleText({ tr: 'HSC Kodu Bölüm 18', en: 'HSC Code Chapter 18' });
    },
  },
  {
    id: 'medical',
    get nameTr() {
      return pickLocaleText({ tr: 'Sağlık raporu', en: 'Seafarer Medical Certificate' });
    },
    get regTr() {
      return pickLocaleText({ tr: 'MLC 2006 Standart A1.2', en: 'MLC 2006 Standard A1.2' });
    },
  },
  {
    id: 'passport',
    get nameTr() {
      return pickLocaleText({
        tr: 'Pasaport / gemiadamı cüzdanı',
        en: "Passport / Seafarer's Identity Document",
      });
    },
    get regTr() {
      return pickLocaleText({ tr: 'Kimlik ve seyahat belgesi', en: 'Identity & travel document' });
    },
  },
];

export interface CrewRoleDef {
  id: CrewRoleId;
  nameTr: string;
  code: string;
  docs: readonly CrewDocId[];
}

const ALL_BUT_GMDSS_HSC: CrewDocId[] = ['coc', 'basic_safety', 'crowd_mgmt', 'medical', 'passport'];

export const CREW_ROLES: readonly CrewRoleDef[] = [
  {
    id: 'master',
    get nameTr() {
      return pickLocaleText({ tr: 'Kaptan', en: 'Master' });
    },
    code: 'KPT-01',
    docs: ['coc', 'gmdss', 'basic_safety', 'crowd_mgmt', 'hsc_type', 'medical', 'passport'],
  },
  {
    id: 'chief_officer',
    get nameTr() {
      return pickLocaleText({ tr: 'Birinci Zabit', en: 'Chief Officer' });
    },
    code: 'BZ-01',
    docs: ['coc', 'gmdss', 'basic_safety', 'crowd_mgmt', 'hsc_type', 'medical', 'passport'],
  },
  {
    id: 'oow',
    get nameTr() {
      return pickLocaleText({ tr: 'Vardiya Zabiti', en: 'Officer of the Watch (OOW)' });
    },
    code: 'VZ-01',
    docs: ['coc', 'gmdss', 'basic_safety', 'crowd_mgmt', 'hsc_type', 'medical', 'passport'],
  },
  {
    id: 'chief_engineer',
    get nameTr() {
      return pickLocaleText({ tr: 'Başmühendis', en: 'Chief Engineer' });
    },
    code: 'BMH-01',
    docs: ['coc', 'basic_safety', 'crowd_mgmt', 'hsc_type', 'medical', 'passport'],
  },
  {
    id: 'second_engineer',
    get nameTr() {
      return pickLocaleText({ tr: 'İkinci Mühendis', en: 'Second Engineer' });
    },
    code: 'IMH-01',
    docs: ['coc', 'basic_safety', 'crowd_mgmt', 'hsc_type', 'medical', 'passport'],
  },
  {
    id: 'deck_rating',
    get nameTr() {
      return pickLocaleText({ tr: 'Güverte Tayfası', en: 'Deck Rating (AB/OS)' });
    },
    code: 'GT-01',
    docs: ALL_BUT_GMDSS_HSC,
  },
  {
    id: 'engine_rating',
    get nameTr() {
      return pickLocaleText({ tr: 'Makine Tayfası', en: 'Engine Rating (Motorman/Oiler)' });
    },
    code: 'MT-01',
    docs: ALL_BUT_GMDSS_HSC,
  },
];

/* -------------------------------------------------------------------------- */
/*  Belge durumu: 90 / 60 / 30                                                */
/* -------------------------------------------------------------------------- */

/** `missing`: the role needs the document and nobody has written its expiry yet. */
export type DocBand = 'expired' | 'd30' | 'd60' | 'd90' | 'missing' | 'valid';

export interface DocStatus {
  band: DocBand;
  labelTr: string;
  tone: 'risk' | 'warn' | 'info' | 'ok';
}

export function docBand(daysLeft: number): DocBand {
  if (daysLeft < 0) return 'expired';
  if (daysLeft <= 30) return 'd30';
  if (daysLeft <= 60) return 'd60';
  if (daysLeft <= 90) return 'd90';
  return 'valid';
}

const BAND_ORDER: Record<DocBand, number> = { expired: 0, d30: 1, d60: 2, d90: 3, missing: 4, valid: 5 };

export function docStatus(daysLeft: number): DocStatus {
  const band = docBand(daysLeft);
  switch (band) {
    case 'expired':
      return { band, labelTr: pickLocaleText({ tr: 'Süresi doldu', en: 'Expired' }), tone: 'risk' };
    case 'd30':
      return { band, labelTr: pickLocaleText({ tr: '30 gün içinde', en: 'Within 30 days' }), tone: 'risk' };
    case 'd60':
      return { band, labelTr: pickLocaleText({ tr: '60 gün içinde', en: 'Within 60 days' }), tone: 'warn' };
    case 'd90':
      return { band, labelTr: pickLocaleText({ tr: '90 gün içinde', en: 'Within 90 days' }), tone: 'info' };
    default:
      return { band, labelTr: pickLocaleText({ tr: 'Geçerli', en: 'Valid' }), tone: 'ok' };
  }
}

export function worseBand(a: DocBand, b: DocBand): DocBand {
  return BAND_ORDER[a] <= BAND_ORDER[b] ? a : b;
}

/** MLC 2006 A1.2: azami sağlık raporu süresi (ay). */
export function medicalMaxMonths(under18: boolean): number {
  return under18 ? 12 : 24;
}

/** Düzenlenme tarihinden azami geçerlilik sonu (gün numarası). */
export function medicalMaxExpiryDay(issueDay: number, under18: boolean): number {
  return addMonthsToDay(issueDay, medicalMaxMonths(under18));
}

/* -------------------------------------------------------------------------- */
/*  Kadro kaydı                                                               */
/* -------------------------------------------------------------------------- */

export interface CrewDocRecord {
  expiryIso: string;
  /** Yalnızca sağlık raporu için: düzenlenme tarihi (azami süre denetimi). */
  issueIso?: string;
}

export interface CrewMemberRecord {
  roleId: CrewRoleId;
  /** Kişi adı tutulmaz; yalnızca pozisyon kodu. */
  code: string;
  under18: boolean;
  /** null: not written yet. */
  totalSeaDays: number | null;
  /** Mevcut görevde (rütbede) denizde hizmet günü. null: yazılmadı. */
  rankSeaDays: number | null;
  docs: Partial<Record<CrewDocId, CrewDocRecord>>;
}

export interface DocEvaluation {
  docId: CrewDocId;
  nameTr: string;
  regTr: string;
  enteredExpiryIso: string;
  /** Sağlık raporunda azami süre uygulanmış etkin bitiş. */
  effectiveExpiryIso: string;
  /** null: no readable expiry, so nothing to count. */
  daysLeft: number | null;
  status: DocStatus;
  /** Girilen bitiş, MLC azami süresini aşıyor mu? */
  medicalOverMax: boolean;
  invalidDate: boolean;
}

export interface SeaTimeEvaluation {
  roleId: CrewRoleId;
  /** Bir üst yeterlik tanımlıysa adı. */
  nextCertTr: string | null;
  requiredTotalDays: number | null;
  requiredRankDays: number | null;
  /** Kural açıklaması. */
  ruleTr: string;
  basisTr: string;
  totalSeaDays: number | null;
  rankSeaDays: number | null;
  meets: boolean | null;
  shortfallDays: number | null;
  /** 36 ay yerine 24 ay kuralı uygulandı mı? */
  reducedRuleApplied: boolean;
}

export interface MemberEvaluation {
  member: CrewMemberRecord;
  roleNameTr: string;
  docs: DocEvaluation[];
  nearest: DocEvaluation | null;
  worstBand: DocBand;
  seaTime: SeaTimeEvaluation;
}

const m2d = (months: number): number => months * DAYS_PER_SERVICE_MONTH;

export function evaluateSeaTime(
  roleId: CrewRoleId,
  totalSeaDays: number | null,
  rankSeaDays: number | null
): SeaTimeEvaluation {
  const base = {
    roleId,
    totalSeaDays,
    rankSeaDays,
    reducedRuleApplied: false,
  };
  switch (roleId) {
    case 'oow': {
      const req = m2d(12);
      return {
        ...base,
        nextCertTr: pickLocaleText({
          tr: 'Birinci zabit yeterliği (STCW II/2)',
          en: 'Chief Mate CoC (STCW II/2)',
        }),
        requiredTotalDays: req,
        requiredRankDays: req,
        ruleTr: pickLocaleText({
          tr: 'Vardiya zabiti olarak en az 12 ay onaylı denizde hizmet.',
          en: 'At least 12 months approved seagoing service as Officer of the Watch.',
        }),
        basisTr: pickLocaleText({
          tr: 'STCW Kodu Tablo A-II/2 (≥3000 GT birinci zabit)',
          en: 'STCW Code Table A-II/2 (Chief Mate ≥3000 GT)',
        }),
        meets: rankSeaDays === null ? null : rankSeaDays >= req,
        shortfallDays: rankSeaDays === null ? null : Math.max(0, req - rankSeaDays),
      };
    }
    case 'chief_officer': {
      const reduced = rankSeaDays !== null && rankSeaDays >= m2d(12);
      const req = reduced ? m2d(24) : m2d(36);
      return {
        ...base,
        nextCertTr: pickLocaleText({
          tr: 'Kaptan yeterliği (STCW II/2)',
          en: 'Master CoC (STCW II/2)',
        }),
        requiredTotalDays: req,
        requiredRankDays: m2d(12),
        ruleTr: pickLocaleText({
          tr: 'Toplam en az 36 ay onaylı denizde hizmet; en az 12 ayı birinci zabit olarak yapılmışsa 24 aya iner.',
          en: 'At least 36 months approved seagoing service; reduced to 24 months if at least 12 months served as Chief Mate.',
        }),
        basisTr: pickLocaleText({
          tr: 'STCW Kodu Tablo A-II/2 (≥3000 GT kaptan)',
          en: 'STCW Code Table A-II/2 (Master ≥3000 GT)',
        }),
        meets: totalSeaDays === null ? null : totalSeaDays >= req,
        shortfallDays: totalSeaDays === null ? null : Math.max(0, req - totalSeaDays),
        reducedRuleApplied: reduced,
      };
    }
    case 'second_engineer': {
      const reduced = rankSeaDays !== null && rankSeaDays >= m2d(12);
      const req = reduced ? m2d(24) : m2d(36);
      return {
        ...base,
        nextCertTr: pickLocaleText({
          tr: 'Başmühendis yeterliği (STCW III/2)',
          en: 'Chief Engineer CoC (STCW III/2)',
        }),
        requiredTotalDays: req,
        requiredRankDays: m2d(12),
        ruleTr: pickLocaleText({
          tr: 'Toplam en az 36 ay onaylı denizde hizmet; en az 12 ayı ikinci mühendis olarak yapılmışsa 24 aya iner.',
          en: 'At least 36 months approved seagoing service; reduced to 24 months if at least 12 months served as Second Engineer.',
        }),
        basisTr: pickLocaleText({
          tr: 'STCW Kodu Tablo A-III/2 (≥3000 kW başmühendis)',
          en: 'STCW Code Table A-III/2 (Chief Engineer ≥3000 kW)',
        }),
        meets: totalSeaDays === null ? null : totalSeaDays >= req,
        shortfallDays: totalSeaDays === null ? null : Math.max(0, req - totalSeaDays),
        reducedRuleApplied: reduced,
      };
    }
    case 'master':
    case 'chief_engineer':
      return {
        ...base,
        nextCertTr: null,
        requiredTotalDays: null,
        requiredRankDays: null,
        ruleTr: pickLocaleText({
          tr: 'Yönetim düzeyinde en üst yeterlik: bir üst yeterlik tanımlı değil.',
          en: 'Highest management-level certificate: no higher CoC tier defined.',
        }),
        basisTr: 'STCW II/2, III/2',
        meets: null,
        shortfallDays: null,
      };
    default:
      return {
        ...base,
        nextCertTr: null,
        requiredTotalDays: null,
        requiredRankDays: null,
        ruleTr: pickLocaleText({
          tr: 'Tayfa için üst yeterlik süresi bu ekranda tanımlı değil; idare şartlarını kontrol edin.',
          en: 'Higher CoC service time for ratings is not modeled here; verify flag administration requirements.',
        }),
        basisTr: pickLocaleText({
          tr: 'STCW II/4–II/5, III/4–III/5 (bu ekranda hesaplanmaz)',
          en: 'STCW II/4–II/5, III/4–III/5 (not computed in this view)',
        }),
        meets: null,
        shortfallDays: null,
      };
  }
}

export function evaluateMember(member: CrewMemberRecord, todayDay: number): MemberEvaluation {
  const role = CREW_ROLES.find((r) => r.id === member.roleId) ?? CREW_ROLES[0];
  const docs: DocEvaluation[] = [];
  for (const docId of role.docs) {
    const def = CREW_DOCS.find((d) => d.id === docId);
    const rec = member.docs[docId];
    if (!def) continue;
    if (!rec?.expiryIso) {
      docs.push({
        docId,
        nameTr: def.nameTr,
        regTr: def.regTr,
        enteredExpiryIso: '',
        effectiveExpiryIso: '',
        daysLeft: null,
        status: { band: 'missing', labelTr: pickLocaleText({ tr: 'Tarih girilmedi', en: 'No date entered', el: 'Χωρίς ημερομηνία', fr: 'Date non saisie' }), tone: 'warn' },
        medicalOverMax: false,
        invalidDate: false,
      });
      continue;
    }
    const entered = parseIsoDay(rec.expiryIso);
    let effective = entered;
    let over = false;
    if (docId === 'medical' && entered !== null && rec.issueIso) {
      const issue = parseIsoDay(rec.issueIso);
      if (issue !== null) {
        const maxDay = medicalMaxExpiryDay(issue, member.under18);
        if (entered > maxDay) {
          over = true;
          effective = maxDay;
        }
      }
    }
    const invalid = entered === null || effective === null;
    const daysLeft = invalid ? null : (effective as number) - todayDay;
    docs.push({
      docId,
      nameTr: def.nameTr,
      regTr: def.regTr,
      enteredExpiryIso: rec.expiryIso,
      effectiveExpiryIso: invalid ? rec.expiryIso : isoOfDay(effective as number),
      daysLeft,
      status: daysLeft === null
        ? { band: 'expired', labelTr: pickLocaleText({ tr: 'Tarih geçersiz', en: 'Invalid date' }), tone: 'risk' }
        : docStatus(daysLeft),
      medicalOverMax: over,
      invalidDate: invalid,
    });
  }
  let nearest: DocEvaluation | null = null;
  let worst: DocBand = 'valid';
  for (const d of docs) {
    if (d.daysLeft !== null && (nearest?.daysLeft === undefined || nearest.daysLeft === null || d.daysLeft < nearest.daysLeft)) nearest = d;
    worst = worseBand(worst, d.status.band);
  }
  return {
    member,
    roleNameTr: role.nameTr,
    docs,
    nearest,
    worstBand: worst,
    seaTime: evaluateSeaTime(member.roleId, member.totalSeaDays, member.rankSeaDays),
  };
}

/**
 * Yerel Mürettebat Kasası (`USER_VAULT`) — Sıfır Sahtelik (Zero-Fake):
 * Başlangıçta boş (`[]`) başlar; uydurma 7 kişilik kadro veya sahte bitiş tarihi eklenmez.
 */
const ROSTER_KEY = 'caelus_crew_roster_v1';
let vaultCrewRoster: CrewMemberRecord[] | null = null;

/** Kept on this device only; a record names a post, never a person. */
function readRoster(): CrewMemberRecord[] {
  try {
    const parsed: unknown = JSON.parse(globalThis.localStorage?.getItem(ROSTER_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((m) => CREW_ROLES.some((r) => r.id === m?.roleId) && m.docs && typeof m.docs === 'object') : [];
  } catch {
    return [];
  }
}

const copyOf = (roster: readonly CrewMemberRecord[]) => roster.map((m) => ({ ...m, docs: { ...m.docs } }));

export function getVaultCrewRoster(): CrewMemberRecord[] {
  vaultCrewRoster ??= readRoster();
  return copyOf(vaultCrewRoster);
}

export function setVaultCrewRoster(next: readonly CrewMemberRecord[]): void {
  vaultCrewRoster = copyOf(next);
  try {
    globalThis.localStorage?.setItem(ROSTER_KEY, JSON.stringify(vaultCrewRoster));
  } catch {
    // Storage full or closed: the list lives until the page closes.
  }
}

/** Forgets what this page holds, so the next read comes from the device again. */
export function resetVaultCrewRoster(): void {
  vaultCrewRoster = null;
}

/** A post without a single date: what has not been written is not filled in. */
export function createBlankCrewRoleRecord(roleId: CrewRoleId): CrewMemberRecord {
  const role = CREW_ROLES.find((r) => r.id === roleId) ?? CREW_ROLES[0];
  return { roleId: role.id, code: role.code, under18: false, totalSeaDays: null, rankSeaDays: null, docs: {} };
}

/**
 * Geriye dönük uyumluluk: boş başlangıçta kasadaki gerçek mürettebat kayıtlarını döndürür (varsayılan `[]`).
 */
export function buildSampleRoster(_now?: Date): CrewMemberRecord[] {
  return getVaultCrewRoster();
}

export interface RosterSummary {
  roles: number;
  /** Documents with a written date. */
  docs: number;
  expired: number;
  d30: number;
  d60: number;
  d90: number;
  valid: number;
  /** Documents a role needs that have no date yet. */
  missing: number;
}

export function summarizeRoster(evals: readonly MemberEvaluation[]): RosterSummary {
  const s: RosterSummary = { roles: evals.length, docs: 0, expired: 0, d30: 0, d60: 0, d90: 0, valid: 0, missing: 0 };
  for (const e of evals) {
    for (const d of e.docs) {
      if (d.status.band !== 'missing') s.docs += 1;
      s[d.status.band] += 1;
    }
  }
  return s;
}
