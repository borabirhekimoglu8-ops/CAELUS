/**
 * CAELUS K7 Phase 9.3 — Canonical Final Agreement Text & Dual Human SHA-256 Lock.
 *
 * Binding Rule:
 *  - Canonical final agreement text is deterministically formatted (NFC UTF-8, LF `\n`, fixed
 *    2-decimal currency amounts, ordered DA line items, UTC timestamps).
 *  - An agreement becomes binding (`binding === true`, `status === 'locked'`) IF AND ONLY IF
 *    BOTH Party A AND Party B explicitly confirm the IDENTICAL 64-character lowercase SHA-256
 *    digest of the exact canonical agreement text.
 *  - Any 1-byte modification to the agreement text or 1-nibble mismatch in either confirmed hash
 *    immediately fails verification and keeps `binding === false`.
 */
import { sha256HexSync } from '../../core/provenance';
import type { RfqServiceCode } from '../marketplace/daBenchmarkAndVariance';
import type { NegotiationCurrency, NegotiationOfferSnapshot } from './schema';

export interface CanonicalAgreementInput {
  readonly room_id: string;
  readonly rfq_id: string | null;
  readonly party_a_name: string;
  readonly party_b_name: string | null;
  readonly vessel_name: string;
  readonly vessel_imo: string;
  readonly unlocode: string;
  readonly services: readonly RfqServiceCode[];
  readonly currency: NegotiationCurrency;
  readonly offer: NegotiationOfferSnapshot;
}

function cleanSingleLine(value: string | null | undefined, fallback = 'NONE'): string {
  if (!value) return fallback;
  const s = value.normalize('NFC').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length > 0 ? s : fallback;
}

export function buildCanonicalAgreementText(input: CanonicalAgreementInput): string {
  const sortedServices = [...input.services].sort();
  const linesBlock = input.offer.lines.map((line, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    const desc = cleanSingleLine(line.description, line.line_code);
    return `${num}. ${line.line_code} | ${desc} | ${line.amount.toFixed(2)} ${line.currency}`;
  });

  const rows = [
    'CAELUS MARITIME BILATERAL PORT-CALL AGREEMENT (V1)',
    `ROOM_ID: ${cleanSingleLine(input.room_id)}`,
    `RFQ_REF: ${cleanSingleLine(input.rfq_id, 'NONE')}`,
    `OFFER_ID: ${cleanSingleLine(input.offer.offer_id)}`,
    `OFFER_SEQ: ${input.offer.seq}`,
    `PARTY_A_PRINCIPAL: ${cleanSingleLine(input.party_a_name)}`,
    `PARTY_B_COUNTERPARTY: ${cleanSingleLine(input.party_b_name, 'PENDING_COUNTERPARTY')}`,
    `VESSEL_NAME: ${cleanSingleLine(input.vessel_name)}`,
    `VESSEL_IMO: ${cleanSingleLine(input.vessel_imo)}`,
    `PORT_UNLOCODE: ${cleanSingleLine(input.unlocode)}`,
    `AGREED_ETA_UTC: ${cleanSingleLine(input.offer.proposed_eta_utc)}`,
    `DAYS_ALONGSIDE: ${input.offer.days_alongside.toFixed(2)}`,
    `SERVICES: ${sortedServices.length > 0 ? sortedServices.join(', ') : 'NONE'}`,
    `CURRENCY: ${input.currency}`,
    'LINE_ITEMS:',
    ...linesBlock,
    `TOTAL_AMOUNT: ${input.offer.total_amount.toFixed(2)} ${input.offer.currency}`,
    `NOTES: ${cleanSingleLine(input.offer.notes, 'NONE')}`,
  ];

  return rows.join('\n');
}

export function computeCanonicalAgreementSha256(canonicalText: string): string {
  return sha256HexSync(canonicalText);
}

export function constantTimeSha256Equal(a: string | null | undefined, b: string | null | undefined): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = a.trim().toLowerCase();
  const y = b.trim().toLowerCase();
  if (x.length !== 64 || y.length !== 64) return false;
  if (!/^[a-f0-9]{64}$/.test(x) || !/^[a-f0-9]{64}$/.test(y)) return false;
  let diff = 0;
  for (let i = 0; i < 64; i++) {
    diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  }
  return diff === 0;
}

export interface DualConfirmationVerification {
  readonly binding: boolean;
  readonly computedSha256: string;
  readonly candidateMatchesText: boolean;
  readonly partyAMatches: boolean;
  readonly partyBMatches: boolean;
}

export function verifyDualConfirmationLock(params: {
  readonly candidateText: string | null;
  readonly candidateSha256: string | null;
  readonly partyAConfirmedSha256: string | null;
  readonly partyBConfirmedSha256: string | null;
  readonly counterpartyJoined: boolean;
}): DualConfirmationVerification {
  if (!params.candidateText || !params.candidateSha256) {
    return {
      binding: false,
      computedSha256: '',
      candidateMatchesText: false,
      partyAMatches: false,
      partyBMatches: false,
    };
  }

  const computedSha256 = computeCanonicalAgreementSha256(params.candidateText);
  const candidateMatchesText = constantTimeSha256Equal(computedSha256, params.candidateSha256);
  const partyAMatches =
    candidateMatchesText && constantTimeSha256Equal(params.partyAConfirmedSha256, computedSha256);
  const partyBMatches =
    params.counterpartyJoined &&
    candidateMatchesText &&
    constantTimeSha256Equal(params.partyBConfirmedSha256, computedSha256);

  return {
    binding: candidateMatchesText && partyAMatches && partyBMatches,
    computedSha256,
    candidateMatchesText,
    partyAMatches,
    partyBMatches,
  };
}
