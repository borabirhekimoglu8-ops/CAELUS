/**
 * CAELUS Task 11 PR 3 — Shared Trust Dot, Stale-Data Disclosure, Certificate Ring & Flag Strip Model.
 *
 * Pure deterministic logic (zero DOM/network side effects):
 *  - Trust levels:
 *      green = live & verified (>= 2 agreeing sources OR 1 official/formal source, within TTL)
 *      amber = aged/stale OR single non-official source
 *      grey  = estimate, planning assumption, or unknown
 *  - Stale-data disclosure: explicit last-real-timestamp string ("son veri 14:02, 37 dk önce" /
 *    "last data 14:02, 37 min ago") whenever a feed is stale or offline.
 *  - Certificate ring: one status ring per ship (green / amber / red / grey when 0 entered).
 */
import type { CaelusLocale } from '../../i18n';
import type { ShipCertificate } from '../portEntry/certificateTracker';

export type TrustLevel = 'green' | 'amber' | 'grey';

export interface TrustEvidenceChain {
  readonly sourceLabel: string;
  readonly sourceUrl?: string | null;
  readonly observedUtc?: string | null;
  readonly method: string;
  readonly confidencePct?: number | null;
  readonly sourceCount: number;
  readonly officialSource: boolean;
  /** Default freshness TTL: 30 minutes (1800s). */
  readonly ttlSeconds?: number;
  readonly isEstimate?: boolean;
  readonly isUnknown?: boolean;
  /** Explicitly marks offline-cached data as stale regardless of clock skew. */
  readonly offlineCached?: boolean;
}

export interface EvaluatedTrustState {
  readonly level: TrustLevel;
  readonly fresh: boolean;
  readonly ageMinutes: number | null;
  readonly observedTimeHhMm: string | null;
}

const DEFAULT_TTL_SECONDS = 1800;

export function formatUtcHhMm(isoUtc: string): string | null {
  const ms = Date.parse(isoUtc);
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Formats the mandatory stale-data disclosure string ("son veri HH:MM, N dk önce")
 * so offline or aged feeds never look like fresh live readings.
 */
export function formatStaleDisclosure(
  locale: CaelusLocale,
  observedUtc: string | null | undefined,
  nowMs: number = Date.now()
): string | null {
  if (!observedUtc) return null;
  const obsMs = Date.parse(observedUtc);
  if (!Number.isFinite(obsMs)) return null;
  const hhmm = formatUtcHhMm(observedUtc);
  if (!hhmm) return null;
  const ageMin = Math.max(1, Math.round(Math.max(0, nowMs - obsMs) / 60_000));

  if (locale === 'tr') return `son veri ${hhmm}, ${ageMin} dk önce`;
  if (locale === 'el') return `τελευταία δεδομένα ${hhmm}, πριν ${ageMin} λεπτά`;
  if (locale === 'fr') return `dernière donnée ${hhmm}, il y a ${ageMin} min`;
  return `last data ${hhmm}, ${ageMin} min ago`;
}

export function evaluateTrustEvidence(
  evidence: TrustEvidenceChain,
  nowMs: number = Date.now()
): EvaluatedTrustState {
  const obsMs = evidence.observedUtc ? Date.parse(evidence.observedUtc) : NaN;
  const hasValidTime = Number.isFinite(obsMs);
  const ageSec = hasValidTime ? Math.max(0, Math.floor((nowMs - obsMs) / 1000)) : null;
  const ageMinutes = ageSec !== null ? Math.round(ageSec / 60) : null;
  const ttl = evidence.ttlSeconds ?? DEFAULT_TTL_SECONDS;
  const fresh = !evidence.offlineCached && ageSec !== null && ageSec <= ttl;
  const observedTimeHhMm = evidence.observedUtc ? formatUtcHhMm(evidence.observedUtc) : null;

  if (evidence.isUnknown || evidence.isEstimate || evidence.sourceCount <= 0) {
    return { level: 'grey', fresh: false, ageMinutes, observedTimeHhMm };
  }
  if (fresh && (evidence.officialSource || evidence.sourceCount >= 2)) {
    return { level: 'green', fresh: true, ageMinutes, observedTimeHhMm };
  }
  return { level: 'amber', fresh, ageMinutes, observedTimeHhMm };
}

export type CertificateRingColor = 'green' | 'amber' | 'red' | 'grey';

export interface CertificateRingSummary {
  readonly color: CertificateRingColor;
  readonly validCount: number;
  readonly expiringCount: number;
  readonly expiredCount: number;
  readonly totalCount: number;
  readonly progressRatio: number;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Computes the single Ship Page certificate ring state from real entered ship certificates.
 * Never displays green when 0 certificates have been entered (`grey` = unknown/none entered).
 */
export function evaluateCertificateRingState(
  certs: readonly ShipCertificate[],
  todayIso: string
): CertificateRingSummary {
  const totalCount = certs.length;
  if (totalCount === 0) {
    return {
      color: 'grey',
      validCount: 0,
      expiringCount: 0,
      expiredCount: 0,
      totalCount: 0,
      progressRatio: 0,
    };
  }

  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
  let validCount = 0;
  let expiringCount = 0;
  let expiredCount = 0;

  for (const cert of certs) {
    if (!cert.expiresOn || !ISO_DATE_RE.test(cert.expiresOn)) {
      // Certificates without an entered expiry date count as valid if permanent (itc/iee/afs), else attention
      if (cert.kind === 'itc' || cert.kind === 'iee' || cert.kind === 'afs') {
        validCount += 1;
      } else {
        expiringCount += 1;
      }
      continue;
    }
    const expMs = Date.parse(`${cert.expiresOn}T00:00:00Z`);
    const daysLeft = Number.isFinite(expMs) && Number.isFinite(todayMs)
      ? Math.round((expMs - todayMs) / 86_400_000)
      : 0;
    if (daysLeft < 0) expiredCount += 1;
    else if (daysLeft <= 30) expiringCount += 1;
    else validCount += 1;
  }

  const color: CertificateRingColor =
    expiredCount > 0 ? 'red' : expiringCount > 0 ? 'amber' : 'green';
  const progressRatio = Math.max(0, Math.min(1, validCount / totalCount));

  return {
    color,
    validCount,
    expiringCount,
    expiredCount,
    totalCount,
    progressRatio,
  };
}

const FLAG_STRIPS: Record<string, readonly [string, string, string]> = {
  TR: ['#E30A17', '#FFFFFF', '#E30A17'],
  GR: ['#0D5EAF', '#FFFFFF', '#0D5EAF'],
  MT: ['#FFFFFF', '#CF142B', '#CF142B'],
  PA: ['#FFFFFF', '#005293', '#D21034'],
  LR: ['#BF0A30', '#FFFFFF', '#002868'],
  MH: ['#003893', '#DD7500', '#FFFFFF'],
  NL: ['#AE1C28', '#FFFFFF', '#21468B'],
  SG: ['#EF3340', '#FFFFFF', '#EF3340'],
  NO: ['#BA0C2F', '#FFFFFF', '#00205B'],
  GB: ['#012169', '#FFFFFF', '#C8102E'],
  US: ['#B22234', '#FFFFFF', '#3C3B6E'],
  FR: ['#0055A4', '#FFFFFF', '#EF4135'],
  DE: ['#111827', '#DD0000', '#FFCE00'],
  IT: ['#009246', '#FFFFFF', '#CE2B37'],
  ES: ['#AA151B', '#F1BF00', '#AA151B'],
  CY: ['#FFFFFF', '#D57800', '#4E5B31'],
  JP: ['#FFFFFF', '#BC002D', '#FFFFFF'],
  KR: ['#FFFFFF', '#CD2E3A', '#0047A0'],
  CN: ['#DE2910', '#FFDE00', '#DE2910'],
  HK: ['#DE2910', '#FFFFFF', '#DE2910'],
  AE: ['#00732F', '#FFFFFF', '#FF0000'],
  EG: ['#CE1126', '#FFFFFF', '#111827'],
  BR: ['#009C3B', '#FFDF00', '#002776'],
  AU: ['#00008B', '#FFFFFF', '#FF0000'],
  ZA: ['#007A4D', '#FFB612', '#002395'],
};

const DEFAULT_FLAG_STRIP: readonly [string, string, string] = ['#071729', '#C4A66F', '#071729'];

export function resolveFlagPaletteStrip(
  flagIso2: string | null | undefined
): readonly [string, string, string] {
  if (!flagIso2) return DEFAULT_FLAG_STRIP;
  const code = flagIso2.trim().toUpperCase().slice(0, 2);
  return FLAG_STRIPS[code] ?? DEFAULT_FLAG_STRIP;
}
