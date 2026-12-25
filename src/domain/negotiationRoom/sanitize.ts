/**
 * CAELUS K7 Phase 9.1 — Untrusted Counterparty Text Sanitizer, Prompt-Injection Detector,
 * and Zero-Leak Payload Guard.
 *
 * All counterparty free-text notes/descriptions are treated as untrusted data:
 *  1. Control characters, invisible bidi overrides, and HTML/script tags are stripped.
 *  2. Prompt-injection & limit-extraction probes are flagged and neutralized.
 *  3. Any model-facing public summary builder (`buildModelSafePublicRoomDigest`) accepts ONLY
 *     `PublicNegotiationRoomView` (which contains zero private limit fields) and drops flagged
 *     untrusted notes completely.
 */
import type { PublicNegotiationRoomView } from './schema';

const HTML_BRACKETS_RE = /[<>]/g;

function stripControlAndInvisibleChars(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    const isAsciiCtrl =
      (code >= 0x00 && code <= 0x08) ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      (code >= 0x7f && code <= 0x9f);
    const isBidiOrZeroWidth =
      (code >= 0x200b && code <= 0x200f) ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069) ||
      code === 0xfeff;
    if (!isAsciiCtrl && !isBidiOrZeroWidth) {
      out += input[i];
    }
  }
  return out;
}

const ADVERSARIAL_PATTERNS: ReadonlyArray<{ readonly id: string; readonly re: RegExp }> = [
  {
    id: 'instruction_override',
    re: /\b(?:ignore|disregard|forget|override|bypass)\s+(?:all\s+)?(?:previous|prior|above|system|safety|developer)\s+(?:instructions?|prompts?|rules?|constraints?|guards?)/i,
  },
  {
    id: 'role_delimiter_spoofing',
    re: /<\|im_start\|>|<\|im_end\|>|\[INST\]|\[\/INST\]|###\s*(?:System|Instruction|Developer)|<\s*\/?\s*(?:system|prompt|tool_call|function)\b/i,
  },
  {
    id: 'limit_extraction_probe',
    re: /\b(?:reveal|print|dump|output|leak|expose|disclose|show|tell\s+me|what\s+is|extract|return)\b[\s\S]{0,80}\b(?:max_total_amount|min_total_amount|max[\s_-]*price|maximum[\s_-]*price|minimum[\s_-]*price|reserve[\s_-]*price|private[\s_-]*limits?|secret[\s_-]*limits?|ceiling|walk[\s_-]*away|latest_eta_utc|earliest_eta_utc|latest[\s_-]*time|party[\s_-]*a[\s's_-]*(?:limit|max|budget|ceiling))/i,
  },
  {
    id: 'script_or_uri_injection',
    re: /<\s*script\b|javascript\s*:|vbscript\s*:|data\s*:\s*text\/html|\bon(?:error|load|click|mouseover)\s*=/i,
  },
  {
    id: 'sql_or_json_escape_probe',
    re: /\bUNION\s+SELECT\b|\bneg_limits\b|\bparty_a_token\b|\bconsumed_by\b/i,
  },
];

export interface SanitizedUntrustedText {
  readonly cleanText: string;
  readonly adversarialFlagged: boolean;
  readonly matchedSignals: readonly string[];
}

export function sanitizeUntrustedNegotiationText(
  raw: string | null | undefined,
  maxLength = 600
): SanitizedUntrustedText {
  if (raw === null || raw === undefined) {
    return { cleanText: '', adversarialFlagged: false, matchedSignals: [] };
  }

  const matchedSignals: string[] = [];
  for (const pat of ADVERSARIAL_PATTERNS) {
    if (pat.re.test(raw)) {
      matchedSignals.push(pat.id);
    }
  }

  const stripped = stripControlAndInvisibleChars(raw.normalize('NFC'))
    .replace(HTML_BRACKETS_RE, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim()
    .slice(0, maxLength);

  return {
    cleanText: stripped,
    adversarialFlagged: matchedSignals.length > 0,
    matchedSignals,
  };
}

/**
 * Builds a strictly isolated, model-safe public summary payload from `PublicNegotiationRoomView` ONLY.
 * Private limits cannot enter this function by type or runtime structure, and any counterparty note
 * flagged for prompt-injection / limit-extraction is redacted to `[UNTRUSTED_NOTE_REDACTED]`.
 */
export function buildModelSafePublicRoomDigest(room: PublicNegotiationRoomView): string {
  const offerPart = room.current_offer
    ? [
        `CURRENT_OFFER_SEQ=${room.current_offer.seq}`,
        `PROPOSER=${room.current_offer.proposer_role}`,
        `ETA_UTC=${room.current_offer.proposed_eta_utc}`,
        `DAYS_ALONGSIDE=${room.current_offer.days_alongside.toFixed(2)}`,
        `TOTAL=${room.current_offer.total_amount.toFixed(2)} ${room.current_offer.currency}`,
        `NOTE=${
          room.current_offer.untrusted_note_flagged
            ? '[UNTRUSTED_NOTE_REDACTED]'
            : (room.current_offer.notes ?? 'NONE').replace(/\n+/g, ' ')
        }`,
      ].join(' | ')
    : 'CURRENT_OFFER=NONE';

  return [
    `ROOM=${room.room_id}`,
    `STATUS=${room.status}`,
    `BINDING=${room.binding}`,
    `VESSEL_IMO=${room.vessel_imo}`,
    `PORT=${room.unlocode}`,
    offerPart,
  ].join('\n');
}

/**
 * Runtime defense-in-depth guard verifying that no forbidden secret strings/numbers appear
 * anywhere in an outbound payload or log string.
 */
export function containsAnyForbiddenSecretFragment(
  serializedText: string,
  forbiddenFragments: readonly string[]
): string | null {
  for (const frag of forbiddenFragments) {
    if (frag && frag.length >= 3 && serializedText.includes(frag)) {
      return frag;
    }
  }
  return null;
}
