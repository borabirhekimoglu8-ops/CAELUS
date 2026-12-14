/**
 * Ship certificate tracker (pure, deterministic).
 *
 * The user enters the certificates a ship actually holds (from the paper/PDF originals: number,
 * issuing body, issue and expiry dates). This module compares them with the requirements that the
 * port-entry engine lists for one port of call and flags what is missing, expired, or will expire
 * before or shortly after arrival.
 *
 * Rules:
 *  - Nothing is invented. A certificate the user did not enter is `missing` (when the port requires
 *    it) or `not_entered` (when it is only conditional / the requirement itself is unknown).
 *  - Some certificates have no expiry date (e.g. the International Tonnage Certificate, the IEE
 *    Certificate, the AFS Certificate). For those, an entry without an expiry date is `valid`; for
 *    every other kind it is `no_expiry_date`, so the user is asked to add the date.
 *  - Dates are compared as 'YYYY-MM-DD' strings in the caller's calendar; `today` and `arrival` are
 *    passed in, so results are reproducible.
 */
import type { Bilingual, RequirementItem, RequirementStatus } from './requirementsEngine';

/** One certificate kind a user can enter. `requirementId` links it to a port-entry requirement. */
export interface CertificateKind {
  id: string;
  requirementId: string | null;
  title: Bilingual;
  /** True when the instrument itself sets no expiry date (valid for the ship's life or until changes). */
  noExpiry?: boolean;
}

const K = (id: string, requirementId: string | null, tr: string, en: string, noExpiry?: boolean): CertificateKind => ({
  id,
  requirementId,
  title: { tr, en },
  ...(noExpiry ? { noExpiry } : {}),
});

/**
 * Certificate kinds, aligned with the `certificate` and `insurance` items of the requirements
 * engine plus the MLC certificate, the Ship Sanitation Certificate and the class certificates
 * (which no convention article lists but every PSC inspection asks for).
 */
export const CERTIFICATE_KINDS: readonly CertificateKind[] = [
  K('itc', 'itc-1969', 'Uluslararası Tonaj Belgesi (1969)', 'International Tonnage Certificate (1969)', true),
  K('load-line', 'load-line', 'Uluslararası Yükleme Sınırı Belgesi', 'International Load Line Certificate'),
  K('pssc', 'pssc', 'Yolcu Gemisi Emniyet Belgesi', 'Passenger Ship Safety Certificate'),
  K('csscc', 'csscc', 'Yük Gemisi Emniyet İnşa Belgesi', 'Cargo Ship Safety Construction Certificate'),
  K('csse', 'csse', 'Yük Gemisi Emniyet Teçhizatı Belgesi', 'Cargo Ship Safety Equipment Certificate'),
  K('cssr', 'cssr', 'Yük Gemisi Emniyet Telsiz Belgesi', 'Cargo Ship Safety Radio Certificate'),
  K('smc', 'smc-doc', 'Emniyet Yönetim Belgesi (SMC)', 'Safety Management Certificate (SMC)'),
  K('doc', 'smc-doc', 'Şirket Uygunluk Belgesi (DOC) sureti', 'Document of Compliance (DOC), copy'),
  K('issc', 'issc', 'Uluslararası Gemi Güvenlik Belgesi (ISSC)', 'International Ship Security Certificate (ISSC)'),
  K('dg-doc', 'dg-doc', 'Tehlikeli Yük Taşıma Uygunluk Belgesi', 'Document of Compliance for Dangerous Goods'),
  K('ibc-cof', 'ibc-cof', 'IBC Uygunluk Belgesi / NLS Belgesi', 'IBC Certificate of Fitness / NLS Certificate'),
  K('igc-cof', 'igc-cof', 'IGC Uygunluk Belgesi', 'IGC Certificate of Fitness'),
  K('iopp', 'iopp', 'IOPP Belgesi', 'IOPP Certificate'),
  K('ispp', 'ispp', 'ISPP Belgesi', 'ISPP Certificate'),
  K('iapp', 'iapp-iee', 'IAPP Belgesi', 'IAPP Certificate'),
  K('iee', 'iapp-iee', 'Enerji Verimliliği (IEE) Belgesi', 'International Energy Efficiency (IEE) Certificate', true),
  K('afs', 'afs', 'AFS Belgesi', 'International Anti-fouling System Certificate', true),
  K('bwm', 'bwm', 'Balast Suyu Yönetimi Belgesi', 'Ballast Water Management Certificate'),
  K('bunkers', 'bunkers-clc', 'Yakıt Kirliliği Sorumluluk Belgesi (Bunker)', 'Bunker Oil Pollution Liability Certificate'),
  K('wreck', 'wreck', 'Batık Kaldırma Sorumluluk Belgesi (Nairobi)', 'Wreck Removal Liability Certificate'),
  K('clc', 'clc', 'Petrol Kirliliği Sorumluluk Belgesi (CLC)', 'CLC Certificate'),
  K('athens', 'athens', 'Yolcu Sorumluluk Sigorta Belgesi (Atina)', 'Athens Passenger Liability Certificate'),
  K('pi-coe', null, 'P&I Kulübü Giriş Belgesi (Certificate of Entry)', 'P&I Club Certificate of Entry'),
  K('mlc', 'mlc', 'Denizcilik Çalışma Belgesi (MLC)', 'Maritime Labour Certificate (MLC)'),
  K('ssc', 'ihr', 'Gemi Sağlık Kontrol (Muafiyet) Belgesi', 'Ship Sanitation Control (Exemption) Certificate'),
  K('polar', 'polar', 'Kutup Gemisi Belgesi', 'Polar Ship Certificate'),
  K('eu-ihm', 'eu-ihm', 'IHM Belgesi / Uygunluk Beyanı', 'IHM Certificate / Statement of Compliance'),
  K('us-cofr', 'us-cofr', 'Mali Sorumluluk Belgesi (COFR)', 'Certificate of Financial Responsibility (COFR)'),
  K('class-hull', null, 'Klas Belgesi (tekne)', 'Class Certificate (hull)'),
  K('class-machinery', null, 'Klas Belgesi (makine)', 'Class Certificate (machinery)'),
  K('registry', null, 'Gemi Tasdiknamesi / Sicil Belgesi', 'Certificate of Registry'),
];

const KIND_BY_ID = new Map(CERTIFICATE_KINDS.map((k) => [k.id, k]));

export function certificateKind(id: string): CertificateKind | null {
  return KIND_BY_ID.get(id) ?? null;
}

/** A certificate as the user entered it. */
export interface ShipCertificate {
  id: string;
  imo: string;
  kind: string;
  /** Free-text title for kind 'other'. */
  customTitle: string | null;
  number: string | null;
  issuedBy: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  createdAtUtc: string;
}

export type CertificateState =
  | 'expired'
  | 'expires_before_arrival'
  | 'expires_soon'
  | 'no_expiry_date'
  | 'valid'
  | 'missing'
  | 'not_entered';

export interface CertificateCheck {
  requirementId: string;
  requirementStatus: RequirementStatus;
  /** Worst state across the certificate kinds behind this requirement. */
  state: CertificateState;
  kinds: Array<{
    kind: CertificateKind;
    certificate: ShipCertificate | null;
    state: CertificateState;
    /** Whole days from the reference date (arrival, else today) to expiry; negative = past. */
    daysLeft: number | null;
  }>;
}

export interface CertificateAssessment {
  checks: CertificateCheck[];
  /** Entered certificates that no listed requirement covers (class, registry, others). */
  other: Array<{ certificate: ShipCertificate; kind: CertificateKind | null; state: CertificateState; daysLeft: number | null }>;
  counts: Record<CertificateState, number>;
  /** Date used for "before arrival": the arrival date if given, else today. */
  referenceDate: string;
}

/** Days after arrival within which an expiry is still flagged as `expires_soon`. */
export const SOON_DAYS = 30;

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(s: string | null | undefined): s is string {
  if (!s || !ISO.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

const SEVERITY: CertificateState[] = ['expired', 'missing', 'expires_before_arrival', 'no_expiry_date', 'expires_soon', 'not_entered', 'valid'];
const worse = (a: CertificateState, b: CertificateState) => (SEVERITY.indexOf(a) <= SEVERITY.indexOf(b) ? a : b);

/** State of one entered certificate against today and the arrival date. */
export function certificateState(
  cert: Pick<ShipCertificate, 'expiresOn'>,
  kind: CertificateKind | null,
  today: string,
  arrival: string | null
): { state: CertificateState; daysLeft: number | null } {
  const ref = arrival && arrival > today ? arrival : today;
  if (!isIsoDate(cert.expiresOn)) return { state: kind?.noExpiry ? 'valid' : 'no_expiry_date', daysLeft: null };
  const daysLeft = daysBetween(ref, cert.expiresOn);
  if (cert.expiresOn < today) return { state: 'expired', daysLeft };
  if (cert.expiresOn < ref) return { state: 'expires_before_arrival', daysLeft };
  if (daysLeft <= SOON_DAYS) return { state: 'expires_soon', daysLeft };
  return { state: 'valid', daysLeft };
}

/** Picks the entered certificate of one kind with the latest expiry (a renewed one replaces the old). */
export function latestOfKind(certs: ShipCertificate[], kind: string): ShipCertificate | null {
  const list = certs.filter((c) => c.kind === kind);
  if (list.length === 0) return null;
  return list.reduce((best, c) => {
    const a = best.expiresOn ?? '';
    const b = c.expiresOn ?? '';
    if (!best.expiresOn && c.expiresOn) return best; // an entry without expiry is kept as the open one
    if (best.expiresOn && !c.expiresOn) return c;
    return b > a ? c : best;
  });
}

export function assessCertificates(input: {
  requirements: RequirementItem[];
  certificates: ShipCertificate[];
  today: string;
  arrival: string | null;
}): CertificateAssessment {
  const { requirements, certificates, today } = input;
  const arrival = isIsoDate(input.arrival) ? input.arrival : null;
  const referenceDate = arrival && arrival > today ? arrival : today;
  const counts = Object.fromEntries(SEVERITY.map((s) => [s, 0])) as Record<CertificateState, number>;
  const checks: CertificateCheck[] = [];
  const covered = new Set<string>();

  for (const req of requirements) {
    if (req.status === 'not_required') continue;
    const kinds = CERTIFICATE_KINDS.filter((k) => k.requirementId === req.id);
    if (kinds.length === 0) continue;
    // A rule that only comes into force after arrival is not yet due on this call.
    const due =
      req.status === 'required' || (req.status === 'upcoming' && req.effectiveFrom != null && req.effectiveFrom <= referenceDate);
    const rows = kinds.map((kind) => {
      const certificate = latestOfKind(certificates, kind.id);
      if (certificate) covered.add(kind.id);
      if (!certificate) return { kind, certificate, state: (due ? 'missing' : 'not_entered') as CertificateState, daysLeft: null };
      const s = certificateState(certificate, kind, today, arrival);
      return { kind, certificate, state: s.state, daysLeft: s.daysLeft };
    });
    const state = rows.map((r) => r.state).reduce(worse);
    counts[state] += 1;
    checks.push({ requirementId: req.id, requirementStatus: req.status, state, kinds: rows });
  }

  const other = Array.from(new Set(certificates.map((c) => c.kind)))
    .filter((k) => !covered.has(k))
    .map((k) => {
      const certificate = latestOfKind(certificates, k) as ShipCertificate;
      const kind = certificateKind(k);
      return { certificate, kind, ...certificateState(certificate, kind, today, arrival) };
    });
  for (const o of other) counts[o.state] += 1;

  return { checks, other, counts, referenceDate };
}

export interface CertificateDraft {
  kind: string;
  customTitle?: string | null;
  number?: string | null;
  issuedBy?: string | null;
  issuedOn?: string | null;
  expiresOn?: string | null;
}

const clean = (s: string | null | undefined): string | null => {
  const t = (s ?? '').trim();
  return t ? t.slice(0, 200) : null;
};

/** Validates a user entry; throws an Error with a bilingual message on bad input. */
export function buildCertificate(imo: string, draft: CertificateDraft, id: string, nowUtc: string): ShipCertificate {
  if (!/^\d{7}$/.test(imo)) throw new Error('IMO 7 haneli olmalı / IMO must have 7 digits');
  const kind = draft.kind === 'other' ? 'other' : certificateKind(draft.kind)?.id;
  if (!kind) throw new Error('Sertifika türü seçin / Pick a certificate type');
  const customTitle = clean(draft.customTitle);
  if (kind === 'other' && !customTitle) throw new Error('Sertifika adını yazın / Enter the certificate name');
  const issuedOn = clean(draft.issuedOn);
  const expiresOn = clean(draft.expiresOn);
  if (issuedOn && !isIsoDate(issuedOn)) throw new Error('Düzenleme tarihi geçersiz / Invalid issue date');
  if (expiresOn && !isIsoDate(expiresOn)) throw new Error('Bitiş tarihi geçersiz / Invalid expiry date');
  if (issuedOn && expiresOn && expiresOn < issuedOn) throw new Error('Bitiş tarihi düzenleme tarihinden önce / Expiry is before issue');
  return {
    id,
    imo,
    kind,
    customTitle: kind === 'other' ? customTitle : null,
    number: clean(draft.number),
    issuedBy: clean(draft.issuedBy),
    issuedOn,
    expiresOn,
    createdAtUtc: nowUtc,
  };
}
