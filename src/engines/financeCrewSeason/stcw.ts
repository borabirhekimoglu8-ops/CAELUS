import { addMonthsToDay, localDayNumber, isoOfDay, parseIsoDay } from './dateUtil';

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
  { id: 'coc', nameTr: 'Yeterlik belgesi', regTr: 'STCW II/1–II/5, III/1–III/5' },
  { id: 'gmdss', nameTr: 'GMDSS telsiz belgesi', regTr: 'STCW IV/2' },
  { id: 'basic_safety', nameTr: 'Temel güvenlik eğitimi', regTr: 'STCW VI/1' },
  { id: 'crowd_mgmt', nameTr: 'Kalabalık yönetimi', regTr: 'STCW V/2' },
  { id: 'hsc_type', nameTr: 'Hızlı gemi tip eğitimi', regTr: 'HSC Kodu Bölüm 18' },
  { id: 'medical', nameTr: 'Sağlık raporu', regTr: 'MLC 2006 Standart A1.2' },
  { id: 'passport', nameTr: 'Pasaport / gemiadamı cüzdanı', regTr: 'Kimlik ve seyahat belgesi' },
];

export interface CrewRoleDef {
  id: CrewRoleId;
  nameTr: string;
  code: string;
  docs: readonly CrewDocId[];
}

const ALL_BUT_GMDSS_HSC: CrewDocId[] = ['coc', 'basic_safety', 'crowd_mgmt', 'medical', 'passport'];

export const CREW_ROLES: readonly CrewRoleDef[] = [
  { id: 'master', nameTr: 'Kaptan', code: 'KPT-01', docs: ['coc', 'gmdss', 'basic_safety', 'crowd_mgmt', 'hsc_type', 'medical', 'passport'] },
  { id: 'chief_officer', nameTr: 'Birinci Zabit', code: 'BZ-01', docs: ['coc', 'gmdss', 'basic_safety', 'crowd_mgmt', 'hsc_type', 'medical', 'passport'] },
  { id: 'oow', nameTr: 'Vardiya Zabiti', code: 'VZ-01', docs: ['coc', 'gmdss', 'basic_safety', 'crowd_mgmt', 'hsc_type', 'medical', 'passport'] },
  { id: 'chief_engineer', nameTr: 'Başmühendis', code: 'BMH-01', docs: ['coc', 'basic_safety', 'crowd_mgmt', 'hsc_type', 'medical', 'passport'] },
  { id: 'second_engineer', nameTr: 'İkinci Mühendis', code: 'IMH-01', docs: ['coc', 'basic_safety', 'crowd_mgmt', 'hsc_type', 'medical', 'passport'] },
  { id: 'deck_rating', nameTr: 'Güverte Tayfası', code: 'GT-01', docs: ALL_BUT_GMDSS_HSC },
  { id: 'engine_rating', nameTr: 'Makine Tayfası', code: 'MT-01', docs: ALL_BUT_GMDSS_HSC },
];

/* -------------------------------------------------------------------------- */
/*  Belge durumu: 90 / 60 / 30                                                */
/* -------------------------------------------------------------------------- */

export type DocBand = 'expired' | 'd30' | 'd60' | 'd90' | 'valid';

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

const BAND_ORDER: Record<DocBand, number> = { expired: 0, d30: 1, d60: 2, d90: 3, valid: 4 };

export function docStatus(daysLeft: number): DocStatus {
  const band = docBand(daysLeft);
  switch (band) {
    case 'expired':
      return { band, labelTr: 'Süresi doldu', tone: 'risk' };
    case 'd30':
      return { band, labelTr: '30 gün içinde', tone: 'risk' };
    case 'd60':
      return { band, labelTr: '60 gün içinde', tone: 'warn' };
    case 'd90':
      return { band, labelTr: '90 gün içinde', tone: 'info' };
    default:
      return { band, labelTr: 'Geçerli', tone: 'ok' };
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
  totalSeaDays: number;
  /** Mevcut görevde (rütbede) denizde hizmet günü. */
  rankSeaDays: number;
  docs: Partial<Record<CrewDocId, CrewDocRecord>>;
}

export interface DocEvaluation {
  docId: CrewDocId;
  nameTr: string;
  regTr: string;
  enteredExpiryIso: string;
  /** Sağlık raporunda azami süre uygulanmış etkin bitiş. */
  effectiveExpiryIso: string;
  daysLeft: number;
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
  totalSeaDays: number;
  rankSeaDays: number;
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
  totalSeaDays: number,
  rankSeaDays: number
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
        nextCertTr: 'Birinci zabit yeterliği (STCW II/2)',
        requiredTotalDays: req,
        requiredRankDays: req,
        ruleTr: 'Vardiya zabiti olarak en az 12 ay onaylı denizde hizmet.',
        basisTr: 'STCW Kodu Tablo A-II/2 (≥3000 GT birinci zabit)',
        meets: rankSeaDays >= req,
        shortfallDays: Math.max(0, req - rankSeaDays),
      };
    }
    case 'chief_officer': {
      const reduced = rankSeaDays >= m2d(12);
      const req = reduced ? m2d(24) : m2d(36);
      return {
        ...base,
        nextCertTr: 'Kaptan yeterliği (STCW II/2)',
        requiredTotalDays: req,
        requiredRankDays: m2d(12),
        ruleTr:
          'Toplam en az 36 ay onaylı denizde hizmet; en az 12 ayı birinci zabit olarak yapılmışsa 24 aya iner.',
        basisTr: 'STCW Kodu Tablo A-II/2 (≥3000 GT kaptan)',
        meets: totalSeaDays >= req,
        shortfallDays: Math.max(0, req - totalSeaDays),
        reducedRuleApplied: reduced,
      };
    }
    case 'second_engineer': {
      const reduced = rankSeaDays >= m2d(12);
      const req = reduced ? m2d(24) : m2d(36);
      return {
        ...base,
        nextCertTr: 'Başmühendis yeterliği (STCW III/2)',
        requiredTotalDays: req,
        requiredRankDays: m2d(12),
        ruleTr:
          'Toplam en az 36 ay onaylı denizde hizmet; en az 12 ayı ikinci mühendis olarak yapılmışsa 24 aya iner.',
        basisTr: 'STCW Kodu Tablo A-III/2 (≥3000 kW başmühendis)',
        meets: totalSeaDays >= req,
        shortfallDays: Math.max(0, req - totalSeaDays),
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
        ruleTr: 'Yönetim düzeyinde en üst yeterlik: bir üst yeterlik tanımlı değil.',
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
        ruleTr: 'Tayfa için üst yeterlik süresi bu ekranda tanımlı değil; idare şartlarını kontrol edin.',
        basisTr: 'STCW II/4–II/5, III/4–III/5 (bu ekranda hesaplanmaz)',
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
    if (!def || !rec) continue;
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
    const daysLeft = invalid ? -9999 : (effective as number) - todayDay;
    docs.push({
      docId,
      nameTr: def.nameTr,
      regTr: def.regTr,
      enteredExpiryIso: rec.expiryIso,
      effectiveExpiryIso: invalid ? rec.expiryIso : isoOfDay(effective as number),
      daysLeft,
      status: invalid ? { band: 'expired', labelTr: 'Tarih geçersiz', tone: 'risk' } : docStatus(daysLeft),
      medicalOverMax: over,
      invalidDate: invalid,
    });
  }
  let nearest: DocEvaluation | null = null;
  let worst: DocBand = 'valid';
  for (const d of docs) {
    if (!nearest || d.daysLeft < nearest.daysLeft) nearest = d;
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

/** Bugünden farklı sabit göreli sapmalar (gün) — ÖRNEK kadro, gerçek kayıt değildir. */
const SAMPLE_OFFSETS: Record<CrewRoleId, Partial<Record<CrewDocId, number>>> = {
  master: { coc: 640, gmdss: 410, basic_safety: 520, crowd_mgmt: 700, hsc_type: 380, medical: 300, passport: 1200 },
  chief_officer: { coc: 520, gmdss: 25, basic_safety: 480, crowd_mgmt: 610, hsc_type: 330, medical: 200, passport: 900 },
  oow: { coc: 430, gmdss: 380, basic_safety: 75, crowd_mgmt: 560, hsc_type: 300, medical: 150, passport: 800 },
  chief_engineer: { coc: 590, basic_safety: 540, crowd_mgmt: 650, hsc_type: 350, medical: 260, passport: 1000 },
  second_engineer: { coc: 450, basic_safety: 410, crowd_mgmt: 470, hsc_type: 55, medical: 120, passport: 760 },
  deck_rating: { coc: 380, basic_safety: 360, crowd_mgmt: 400, medical: 45, passport: 600 },
  engine_rating: { coc: 340, basic_safety: 330, crowd_mgmt: 370, medical: 200, passport: 640 },
};

const SAMPLE_SEA_DAYS: Record<CrewRoleId, [number, number]> = {
  master: [3650, 1500],
  chief_officer: [1020, 400],
  oow: [330, 330],
  chief_engineer: [3300, 1400],
  second_engineer: [900, 380],
  deck_rating: [900, 900],
  engine_rating: [700, 700],
};

/** Örnek kadro (kişi adı YOK): pozisyon kodları ve ÖRNEK tarihler. */
export function buildSampleRoster(now: Date): CrewMemberRecord[] {
  const today = localDayNumber(now);
  return CREW_ROLES.map((role) => {
    const docs: Partial<Record<CrewDocId, CrewDocRecord>> = {};
    for (const id of role.docs) {
      const off = SAMPLE_OFFSETS[role.id][id] ?? 365;
      const rec: CrewDocRecord = { expiryIso: isoOfDay(today + off) };
      if (id === 'medical') rec.issueIso = isoOfDay(addMonthsToDay(today + off, -24));
      docs[id] = rec;
    }
    return {
      roleId: role.id,
      code: role.code,
      under18: false,
      totalSeaDays: SAMPLE_SEA_DAYS[role.id][0],
      rankSeaDays: SAMPLE_SEA_DAYS[role.id][1],
      docs,
    };
  });
}

export interface RosterSummary {
  roles: number;
  docs: number;
  expired: number;
  d30: number;
  d60: number;
  d90: number;
  valid: number;
}

export function summarizeRoster(evals: readonly MemberEvaluation[]): RosterSummary {
  const s: RosterSummary = { roles: evals.length, docs: 0, expired: 0, d30: 0, d60: 0, d90: 0, valid: 0 };
  for (const e of evals) {
    for (const d of e.docs) {
      s.docs += 1;
      s[d.status.band] += 1;
    }
  }
  return s;
}
