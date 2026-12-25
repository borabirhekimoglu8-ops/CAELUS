/**
 * CAELUS K7 Phase 9 (9.1–9.3) — Bilateral Port-Call Negotiation Room UI ("Two sides, one room").
 *
 * Built on merged Marketplace PRs #202 & #214 (`DA_LINE_CODES`, `MARKETPLACE_COPY`, `DaLineCode`).
 * Visual & Security Constitution:
 *  - Sharp `0px` corners across all containers, forms, inputs, tables, and buttons.
 *  - `>= 14px` typography everywhere, `>= 44px` touch targets, `>= 4.5:1` WCAG AA/AAA contrast.
 *  - Gold (`#E6C98F` / `#050C17`) is reserved STRICTLY for the single human SHA-256 confirmation button.
 *  - Human Copy-to-Clipboard invite link only (CAELUS never sends external emails or messages).
 *  - Independent client-side `computeCanonicalAgreementSha256` verification before human confirmation.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { DA_LINE_CODES, round2, type DaLineCode } from '../../domain/marketplace/daBenchmarkAndVariance';
import {
  NEGOTIATION_CURRENCIES,
  computeCanonicalAgreementSha256,
  consumeNavigationInviteToken,
  readInviteTokenFromWindowLocation,
  type NegotiationCurrency,
  type NegotiationPartyRole,
  type PrivateLimitEvaluation,
  type PrivatePartyLimits,
  type PublicNegotiationRoomView,
} from '../../domain/negotiationRoom';
import { useI18n, type CaelusLocale } from '../../i18n';
import { useK7DomainCopy } from '../../i18n/extra/k7/loader';
import { MARKETPLACE_COPY } from './marketplaceCopy';
import { NEGOTIATION_ROOM_COPY } from './NegotiationRoomCopy';

const NEGOTIATION_CORE_LINE_LABELS: Readonly<Record<CaelusLocale, Readonly<Record<DaLineCode, string>>>> = {
  tr: MARKETPLACE_COPY.tr.lineLabels,
  en: MARKETPLACE_COPY.en.lineLabels,
  el: MARKETPLACE_COPY.el.lineLabels,
  fr: MARKETPLACE_COPY.fr.lineLabels,
};

export interface NegotiationRoomPanelProps {
  readonly initialUnlocode?: string;
  readonly initialInviteToken?: string | null;
  readonly activeCompanyId?: string;
  readonly activeCompanyName?: string;
}

interface EditableDaLine {
  readonly line_code: DaLineCode;
  readonly description: string;
  readonly amountText: string;
}

interface ActiveInviteInfo {
  readonly invite_token: string;
  readonly invite_url: string;
  readonly expires_at_utc: string;
}

const SESSION_ROOM_STORAGE_KEY = 'caelus.negotiation.active_session.v1';

const CARD_STYLE: React.CSSProperties = {
  background: '#071729',
  color: '#F8FAFC',
  border: '1px solid #2A4365',
  borderRadius: '0px',
  padding: '14px',
  display: 'flex',
  flexDirection: 'column',
  gap: '12px',
  boxSizing: 'border-box',
  minWidth: 0,
};

const INPUT_STYLE: React.CSSProperties = {
  background: '#02070E',
  color: '#F8FAFC',
  border: '1px solid #4E6E91',
  borderRadius: '0px',
  minHeight: '44px',
  padding: '9px 12px',
  fontSize: '15px',
  boxSizing: 'border-box',
  width: '100%',
  minWidth: 0,
};

const BTN_NEUTRAL: React.CSSProperties = {
  background: '#0B2038',
  color: '#F8FAFC',
  border: '1px solid #4E6E91',
  borderRadius: '0px',
  minHeight: '44px',
  padding: '10px 14px',
  fontSize: '14px',
  fontWeight: 600,
  cursor: 'pointer',
};

const BTN_PRIMARY_WHITE: React.CSSProperties = {
  background: '#F8FAFC',
  color: '#040B14',
  border: '1px solid #F8FAFC',
  borderRadius: '0px',
  minHeight: '44px',
  padding: '10px 16px',
  fontSize: '14px',
  fontWeight: 700,
  cursor: 'pointer',
};

// GOLD STRICTLY RESERVED FOR THE FINAL AGREEMENT HASH CONFIRMATION DECISION
const BTN_CONFIRM_GOLD: React.CSSProperties = {
  background: '#E6C98F',
  color: '#050C17',
  border: '1px solid #F5E7C6',
  borderRadius: '0px',
  minHeight: '46px',
  padding: '11px 18px',
  fontSize: '15px',
  fontWeight: 700,
  cursor: 'pointer',
};

function parseOptionalAmount(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? round2(n) : null;
}

export const NegotiationRoomPanel: React.FC<NegotiationRoomPanelProps> = ({
  initialUnlocode = '',
  initialInviteToken = null,
  activeCompanyId = '',
  activeCompanyName = '',
}) => {
  const { uiLocale } = useI18n();
  const copy = useK7DomainCopy('negotiationRoom', NEGOTIATION_ROOM_COPY, uiLocale);
  const lineLabels = useK7DomainCopy('negotiationLineLabels', NEGOTIATION_CORE_LINE_LABELS, uiLocale);

  const detectedInvite = useMemo(
    () => initialInviteToken ?? readInviteTokenFromWindowLocation(),
    [initialInviteToken]
  );

  const [entryMode, setEntryMode] = useState<'create' | 'join'>(detectedInvite ? 'join' : 'create');
  const [busy, setBusy] = useState<boolean>(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  // Active authenticated room capability state
  const [roomId, setRoomId] = useState<string | null>(null);
  const [roomToken, setRoomToken] = useState<string | null>(null);
  const [ownRole, setOwnRole] = useState<NegotiationPartyRole | null>(null);
  const [room, setRoom] = useState<PublicNegotiationRoomView | null>(null);
  const [ownLimits, setOwnLimits] = useState<PrivatePartyLimits | null>(null);
  const [ownEval, setOwnEval] = useState<PrivateLimitEvaluation | null>(null);
  const [inviteInfo, setInviteInfo] = useState<ActiveInviteInfo | null>(null);
  const [copiedInvite, setCopiedInvite] = useState<boolean>(false);

  // Create-room form (zero fake defaults)
  const [partyAName, setPartyAName] = useState<string>(activeCompanyName);
  const [vesselImo, setVesselImo] = useState<string>('');
  const [vesselName, setVesselName] = useState<string>('');
  const [unlocode, setUnlocode] = useState<string>(initialUnlocode);
  const [currency, setCurrency] = useState<NegotiationCurrency>('USD');
  const [ttlMinutes, setTtlMinutes] = useState<number>(1440);
  const [limitMaxTotal, setLimitMaxTotal] = useState<string>('');
  const [limitMinTotal, setLimitMinTotal] = useState<string>('');
  const [limitEarliestEta, setLimitEarliestEta] = useState<string>('');
  const [limitLatestEta, setLimitLatestEta] = useState<string>('');
  const [limitMaxDays, setLimitMaxDays] = useState<string>('');

  // Claim-invite form
  const [claimTokenInput, setClaimTokenInput] = useState<string>(detectedInvite ?? '');
  const [partyBName, setPartyBName] = useState<string>('');
  const [claimMinTotal, setClaimMinTotal] = useState<string>('');
  const [claimLatestEta, setClaimLatestEta] = useState<string>('');

  // Offer composer state
  const [offerEtaUtc, setOfferEtaUtc] = useState<string>('');
  const [offerDays, setOfferDays] = useState<string>('');
  const [offerLines, setOfferLines] = useState<EditableDaLine[]>([
    { line_code: 'port_dues', description: lineLabels.port_dues, amountText: '' },
    { line_code: 'agency_fee', description: lineLabels.agency_fee, amountText: '' },
  ]);
  const [offerNotes, setOfferNotes] = useState<string>('');

  useEffect(() => {
    if (activeCompanyName && !partyAName) {
      setPartyAName(activeCompanyName);
    }
  }, [activeCompanyName, partyAName]);

  useEffect(() => {
    if (initialUnlocode && !unlocode) {
      setUnlocode(initialUnlocode);
    }
  }, [initialUnlocode, unlocode]);

  const syncOwnLimitInputs = useCallback((lim: PrivatePartyLimits) => {
    setLimitMaxTotal(lim.max_total_amount !== null ? String(lim.max_total_amount) : '');
    setLimitMinTotal(lim.min_total_amount !== null ? String(lim.min_total_amount) : '');
    setLimitEarliestEta(lim.earliest_eta_utc ?? '');
    setLimitLatestEta(lim.latest_eta_utc ?? '');
    setLimitMaxDays(lim.max_days_alongside !== null ? String(lim.max_days_alongside) : '');
  }, []);

  const persistSession = (id: string, tok: string) => {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.setItem(SESSION_ROOM_STORAGE_KEY, JSON.stringify({ roomId: id, token: tok }));
      }
    } catch {
      // ignore restricted storage
    }
  };

  const loadRoomByToken = useCallback(
    async (id: string, tok: string) => {
      setBusy(true);
      setErrorCode(null);
      try {
        const res = await fetch(`/api/v1/negotiation/rooms/${encodeURIComponent(id)}`, {
          headers: {
            Accept: 'application/json',
            'X-Negotiation-Token': tok,
          },
        });
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          room?: PublicNegotiationRoomView;
          own_role?: NegotiationPartyRole;
          own_limits?: PrivatePartyLimits;
          own_limit_evaluation?: PrivateLimitEvaluation | null;
        };
        if (!res.ok || !data.ok || !data.room || !data.own_role || !data.own_limits) {
          setErrorCode(data.error || `HTTP_${res.status}`);
          return;
        }
        setRoomId(data.room.room_id);
        setRoomToken(tok);
        setOwnRole(data.own_role);
        setRoom(data.room);
        setOwnLimits(data.own_limits);
        setOwnEval(data.own_limit_evaluation ?? null);
        syncOwnLimitInputs(data.own_limits);
      } catch {
        setErrorCode('NETWORK_ERROR');
      } finally {
        setBusy(false);
      }
    },
    [syncOwnLimitInputs]
  );

  // Restore active sessionStorage room if no new invite token is in the URL
  useEffect(() => {
    if (detectedInvite) return;
    try {
      const raw = typeof window !== 'undefined' ? window.sessionStorage?.getItem(SESSION_ROOM_STORAGE_KEY) : null;
      if (!raw) return;
      const parsed = JSON.parse(raw) as { roomId?: string; token?: string };
      if (parsed?.roomId && parsed?.token) {
        void loadRoomByToken(parsed.roomId, parsed.token);
      }
    } catch {
      // ignore
    }
  }, [detectedInvite, loadRoomByToken]);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrorCode(null);
    setCopiedInvite(false);
    try {
      const body: Record<string, unknown> = {
        ...(activeCompanyId ? { company_id: activeCompanyId } : {}),
        party_a_name: partyAName.trim(),
        vessel_imo: vesselImo.trim(),
        vessel_name: vesselName.trim(),
        unlocode: unlocode.trim().toUpperCase(),
        currency,
        ttl_minutes: ttlMinutes,
        private_limits: {
          max_total_amount: parseOptionalAmount(limitMaxTotal),
          min_total_amount: parseOptionalAmount(limitMinTotal),
          earliest_eta_utc: limitEarliestEta.trim() || null,
          latest_eta_utc: limitLatestEta.trim() || null,
          max_days_alongside: parseOptionalAmount(limitMaxDays),
        },
      };

      const res = await fetch('/api/v1/negotiation/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        room?: PublicNegotiationRoomView;
        own_limits?: PrivatePartyLimits;
        own_limit_evaluation?: PrivateLimitEvaluation | null;
        party_a_token?: string;
        invite?: ActiveInviteInfo;
      };
      if (!res.ok || !data.ok || !data.room || !data.party_a_token || !data.own_limits) {
        setErrorCode(data.error || `HTTP_${res.status}`);
        return;
      }
      setRoomId(data.room.room_id);
      setRoomToken(data.party_a_token);
      setOwnRole('party_a');
      setRoom(data.room);
      setOwnLimits(data.own_limits);
      setOwnEval(data.own_limit_evaluation ?? null);
      setInviteInfo(data.invite ?? null);
      syncOwnLimitInputs(data.own_limits);
      persistSession(data.room.room_id, data.party_a_token);
    } catch {
      setErrorCode('NETWORK_ERROR');
    } finally {
      setBusy(false);
    }
  };

  const handleClaimInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrorCode(null);
    try {
      const res = await fetch('/api/v1/negotiation/invites/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invite_token: claimTokenInput.trim(),
          party_b_name: partyBName.trim(),
          private_limits: {
            min_total_amount: parseOptionalAmount(claimMinTotal),
            latest_eta_utc: claimLatestEta.trim() || null,
          },
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        room?: PublicNegotiationRoomView;
        own_limits?: PrivatePartyLimits;
        own_limit_evaluation?: PrivateLimitEvaluation | null;
        party_b_token?: string;
      };
      if (!res.ok || !data.ok || !data.room || !data.party_b_token || !data.own_limits) {
        setErrorCode(data.error || `HTTP_${res.status}`);
        return;
      }
      setRoomId(data.room.room_id);
      setRoomToken(data.party_b_token);
      setOwnRole('party_b');
      setRoom(data.room);
      setOwnLimits(data.own_limits);
      setOwnEval(data.own_limit_evaluation ?? null);
      setInviteInfo(null);
      consumeNavigationInviteToken(claimTokenInput.trim());
      syncOwnLimitInputs(data.own_limits);
      persistSession(data.room.room_id, data.party_b_token);
    } catch {
      setErrorCode('NETWORK_ERROR');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateLimits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomId || !roomToken || busy) return;
    setBusy(true);
    setErrorCode(null);
    try {
      const res = await fetch(`/api/v1/negotiation/rooms/${encodeURIComponent(roomId)}/limits`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Negotiation-Token': roomToken,
        },
        body: JSON.stringify({
          max_total_amount: parseOptionalAmount(limitMaxTotal),
          min_total_amount: parseOptionalAmount(limitMinTotal),
          earliest_eta_utc: limitEarliestEta.trim() || null,
          latest_eta_utc: limitLatestEta.trim() || null,
          max_days_alongside: parseOptionalAmount(limitMaxDays),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        own_limits?: PrivatePartyLimits;
        own_limit_evaluation?: PrivateLimitEvaluation | null;
      };
      if (!res.ok || !data.ok || !data.own_limits) {
        setErrorCode(data.error || `HTTP_${res.status}`);
        return;
      }
      setOwnLimits(data.own_limits);
      setOwnEval(data.own_limit_evaluation ?? null);
    } catch {
      setErrorCode('NETWORK_ERROR');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomId || !roomToken || !room || busy) return;
    setBusy(true);
    setErrorCode(null);
    try {
      const parsedLines = offerLines
        .map((l) => ({
          line_code: l.line_code,
          description: l.description.trim() || l.line_code,
          amount: Number(l.amountText),
          currency: room.currency,
        }))
        .filter((l) => Number.isFinite(l.amount) && l.amount >= 0);

      const res = await fetch(`/api/v1/negotiation/rooms/${encodeURIComponent(roomId)}/offers`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Negotiation-Token': roomToken,
        },
        body: JSON.stringify({
          proposed_eta_utc: offerEtaUtc.trim(),
          days_alongside: Number(offerDays),
          currency: room.currency,
          lines: parsedLines,
          notes: offerNotes.trim() || null,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        room?: PublicNegotiationRoomView;
        own_limits?: PrivatePartyLimits;
        own_limit_evaluation?: PrivateLimitEvaluation | null;
      };
      if (!res.ok || !data.ok || !data.room) {
        setErrorCode(data.error || `HTTP_${res.status}`);
        return;
      }
      setRoom(data.room);
      if (data.own_limits) setOwnLimits(data.own_limits);
      setOwnEval(data.own_limit_evaluation ?? null);
      setOfferNotes('');
    } catch {
      setErrorCode('NETWORK_ERROR');
    } finally {
      setBusy(false);
    }
  };

  const browserVerifiedSha256 = useMemo(() => {
    if (!room?.candidate_agreement_text) return null;
    return computeCanonicalAgreementSha256(room.candidate_agreement_text);
  }, [room?.candidate_agreement_text]);

  const handleConfirmHash = async () => {
    if (!roomId || !roomToken || !room?.candidate_agreement_text || !browserVerifiedSha256 || busy) {
      return;
    }
    setBusy(true);
    setErrorCode(null);
    try {
      const res = await fetch(`/api/v1/negotiation/rooms/${encodeURIComponent(roomId)}/confirm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Negotiation-Token': roomToken,
        },
        body: JSON.stringify({
          confirmed_sha256: browserVerifiedSha256,
          confirmed_text: room.candidate_agreement_text,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        room?: PublicNegotiationRoomView;
        own_limit_evaluation?: PrivateLimitEvaluation | null;
      };
      if (!res.ok || !data.ok || !data.room) {
        setErrorCode(data.error || `HTTP_${res.status}`);
        return;
      }
      setRoom(data.room);
      if (data.own_limit_evaluation !== undefined) setOwnEval(data.own_limit_evaluation);
    } catch {
      setErrorCode('NETWORK_ERROR');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!inviteInfo) return;
    try {
      await navigator.clipboard?.writeText(inviteInfo.invite_url);
      setCopiedInvite(true);
    } catch {
      setCopiedInvite(true);
    }
  };

  const alreadyConfirmedCurrentSha = Boolean(
    room &&
      browserVerifiedSha256 &&
      ((ownRole === 'party_a' && room.confirmations.party_a_confirmed_sha256 === browserVerifiedSha256) ||
        (ownRole === 'party_b' && room.confirmations.party_b_confirmed_sha256 === browserVerifiedSha256))
  );

  const canPressGoldConfirm = Boolean(
    room &&
      room.status === 'open' &&
      room.counterparty_joined &&
      room.current_offer &&
      browserVerifiedSha256 &&
      browserVerifiedSha256 === room.candidate_agreement_sha256 &&
      !alreadyConfirmedCurrentSha &&
      (ownEval ? ownEval.can_confirm : true)
  );

  return (
    <div
      data-testid="negotiation-room-panel"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
        width: '100%',
        boxSizing: 'border-box',
        background: '#040B14',
        color: '#F8FAFC',
        border: '1px solid #2A4365',
        borderRadius: '0px',
        padding: '16px',
        ['--sea-text' as string]: '#F8FAFC',
        ['--sea-quiet' as string]: '#94A3B8',
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#F8FAFC' }}>{copy.title}</h3>
        <p style={{ margin: 0, fontSize: '14px', color: '#CBD5E1', lineHeight: 1.5 }}>{copy.subtitle}</p>
      </div>

      {errorCode && (
        <div
          role="alert"
          data-testid="negotiation-error-banner"
          style={{
            ...CARD_STYLE,
            background: '#220B0E',
            borderColor: '#DC2626',
            color: '#FECACA',
            fontSize: '14px',
            fontWeight: 700,
          }}
        >
          {errorCode}
        </div>
      )}

      {/* Entry View (Create Room as Party A OR Claim Accountless Invite as Party B) */}
      {!room ? (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <button
              type="button"
              data-testid="neg-mode-create-btn"
              aria-pressed={entryMode === 'create'}
              onClick={() => {
                setEntryMode('create');
                setErrorCode(null);
              }}
              style={entryMode === 'create' ? BTN_PRIMARY_WHITE : BTN_NEUTRAL}
            >
              {copy.modeCreateBtn}
            </button>
            <button
              type="button"
              data-testid="neg-mode-join-btn"
              aria-pressed={entryMode === 'join'}
              onClick={() => {
                setEntryMode('join');
                setErrorCode(null);
              }}
              style={entryMode === 'join' ? BTN_PRIMARY_WHITE : BTN_NEUTRAL}
            >
              {copy.modeJoinBtn}
            </button>
          </div>

          {entryMode === 'create' ? (
            <form data-testid="neg-create-room-form" onSubmit={(e) => void handleCreateRoom(e)} style={CARD_STYLE}>
              <h4 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>{copy.createSectionTitle}</h4>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))',
                  gap: '10px',
                }}
              >
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px' }}>
                  <span>{copy.partyANameLabel}</span>
                  <input
                    type="text"
                    required
                    data-testid="neg-party-a-name"
                    placeholder={copy.partyANamePlaceholder}
                    value={partyAName}
                    onChange={(e) => setPartyAName(e.target.value)}
                    style={INPUT_STYLE}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px' }}>
                  <span>{copy.vesselImoLabel}</span>
                  <input
                    type="text"
                    required
                    inputMode="numeric"
                    pattern="\d{7}"
                    data-testid="neg-vessel-imo"
                    placeholder={copy.vesselImoPlaceholder}
                    value={vesselImo}
                    onChange={(e) => setVesselImo(e.target.value.replace(/\D/g, '').slice(0, 7))}
                    style={INPUT_STYLE}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px' }}>
                  <span>{copy.vesselNameLabel}</span>
                  <input
                    type="text"
                    required
                    data-testid="neg-vessel-name"
                    placeholder={copy.vesselNamePlaceholder}
                    value={vesselName}
                    onChange={(e) => setVesselName(e.target.value)}
                    style={INPUT_STYLE}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px' }}>
                  <span>{copy.portLabel}</span>
                  <input
                    type="text"
                    required
                    data-testid="neg-unlocode"
                    placeholder={copy.portPlaceholder}
                    value={unlocode}
                    onChange={(e) => setUnlocode(e.target.value.toUpperCase().slice(0, 5))}
                    style={INPUT_STYLE}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px' }}>
                  <span>{copy.currencyLabel}</span>
                  <select
                    data-testid="neg-currency"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as NegotiationCurrency)}
                    style={INPUT_STYLE}
                  >
                    {NEGOTIATION_CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px' }}>
                  <span>{copy.ttlLabel}</span>
                  <select
                    data-testid="neg-ttl-minutes"
                    value={ttlMinutes}
                    onChange={(e) => setTtlMinutes(Number(e.target.value))}
                    style={INPUT_STYLE}
                  >
                    <option value={60}>{copy.ttlOneHour}</option>
                    <option value={1440}>{copy.ttlOneDay}</option>
                    <option value={4320}>{copy.ttlThreeDays}</option>
                  </select>
                </label>
              </div>

              {/* Isolated Private Limits Box */}
              <div
                style={{
                  background: '#040E1A',
                  border: '1px solid #334155',
                  borderRadius: '0px',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <strong style={{ fontSize: '15px', color: '#F8FAFC' }}>{copy.privateLimitsTitle}</strong>
                <p style={{ margin: 0, fontSize: '14px', color: '#CBD5E1' }}>{copy.privateLimitsNote}</p>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))',
                    gap: '10px',
                  }}
                >
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px' }}>
                    <span>{copy.maxTotalLabel}</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      data-testid="neg-own-max-total"
                      value={limitMaxTotal}
                      onChange={(e) => setLimitMaxTotal(e.target.value)}
                      style={INPUT_STYLE}
                    />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px' }}>
                    <span>{copy.latestEtaLabel}</span>
                    <input
                      type="text"
                      placeholder={copy.isoUtcPlaceholder}
                      data-testid="neg-own-latest-eta"
                      value={limitLatestEta}
                      onChange={(e) => setLimitLatestEta(e.target.value)}
                      style={INPUT_STYLE}
                    />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px' }}>
                    <span>{copy.maxDaysLabel}</span>
                    <input
                      type="number"
                      min="0.5"
                      step="0.5"
                      data-testid="neg-own-max-days"
                      value={limitMaxDays}
                      onChange={(e) => setLimitMaxDays(e.target.value)}
                      style={INPUT_STYLE}
                    />
                  </label>
                </div>
              </div>

              <div>
                <button
                  type="submit"
                  data-testid="neg-create-room-btn"
                  disabled={busy}
                  style={BTN_PRIMARY_WHITE}
                >
                  {copy.createRoomBtn}
                </button>
              </div>
            </form>
          ) : (
            <form data-testid="neg-claim-invite-form" onSubmit={(e) => void handleClaimInvite(e)} style={CARD_STYLE}>
              <h4 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>{copy.joinSectionTitle}</h4>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
                  gap: '10px',
                }}
              >
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px' }}>
                  <span>{copy.inviteTokenLabel}</span>
                  <input
                    type="text"
                    required
                    data-testid="neg-claim-token-input"
                    placeholder={copy.inviteTokenPlaceholder}
                    value={claimTokenInput}
                    onChange={(e) => setClaimTokenInput(e.target.value)}
                    style={INPUT_STYLE}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px' }}>
                  <span>{copy.partyBNameLabel}</span>
                  <input
                    type="text"
                    required
                    data-testid="neg-party-b-name"
                    placeholder={copy.partyBNamePlaceholder}
                    value={partyBName}
                    onChange={(e) => setPartyBName(e.target.value)}
                    style={INPUT_STYLE}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px' }}>
                  <span>{copy.minTotalLabel}</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    data-testid="neg-claim-min-total"
                    value={claimMinTotal}
                    onChange={(e) => setClaimMinTotal(e.target.value)}
                    style={INPUT_STYLE}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px' }}>
                  <span>{copy.latestEtaLabel}</span>
                  <input
                    type="text"
                    placeholder={copy.isoUtcPlaceholder}
                    data-testid="neg-claim-latest-eta"
                    value={claimLatestEta}
                    onChange={(e) => setClaimLatestEta(e.target.value)}
                    style={INPUT_STYLE}
                  />
                </label>
              </div>
              <div>
                <button
                  type="submit"
                  data-testid="neg-claim-invite-btn"
                  disabled={busy}
                  style={BTN_PRIMARY_WHITE}
                >
                  {copy.claimInviteBtn}
                </button>
              </div>
            </form>
          )}
        </>
      ) : (
        /* Active Room View */
        <div data-testid="negotiation-active-room" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Room Header */}
          <div
            style={{
              ...CARD_STYLE,
              flexDirection: 'row',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
              <strong style={{ fontSize: '17px', color: '#F8FAFC' }}>
                {`${room.vessel_name} (IMO ${room.vessel_imo}) · ${room.unlocode} · ${room.currency}`}
              </strong>
              <span style={{ fontSize: '14px', color: '#CBD5E1' }}>
                {`${ownRole === 'party_a' ? copy.rolePartyALabel : copy.rolePartyBLabel} · ${
                  room.status === 'locked'
                    ? copy.statusLocked
                    : room.status === 'expired'
                      ? copy.statusExpired
                      : copy.statusOpen
                }`}
              </span>
              <span style={{ fontSize: '14px', color: '#CBD5E1' }}>
                {room.counterparty_joined && room.party_b_name
                  ? `${copy.counterpartyJoinedPrefix} ${room.party_b_name}`
                  : copy.counterpartyWaiting}
              </span>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {roomId && roomToken && (
                <button
                  type="button"
                  data-testid="neg-refresh-room-btn"
                  onClick={() => void loadRoomByToken(roomId, roomToken)}
                  style={BTN_NEUTRAL}
                >
                  {copy.refreshRoomBtn}
                </button>
              )}
              <button
                type="button"
                data-testid="neg-switch-room-btn"
                onClick={() => {
                  setRoom(null);
                  setRoomId(null);
                  setRoomToken(null);
                  setOwnRole(null);
                  setInviteInfo(null);
                  try {
                    window.sessionStorage?.removeItem(SESSION_ROOM_STORAGE_KEY);
                  } catch {
                    // ignore
                  }
                }}
                style={BTN_NEUTRAL}
              >
                {copy.closeLocalSessionBtn}
              </button>
            </div>
          </div>

          {/* 9.2 Single-Use Expiring Invite Link Card (Human Copy-to-Clipboard ONLY) */}
          {inviteInfo && !room.counterparty_joined && (
            <div data-testid="neg-invite-card" style={CARD_STYLE}>
              <strong style={{ fontSize: '16px', color: '#F8FAFC' }}>{copy.inviteCardTitle}</strong>
              <p style={{ margin: 0, fontSize: '14px', color: '#CBD5E1' }}>{copy.inviteManualNote}</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                <input
                  type="text"
                  readOnly
                  data-testid="neg-invite-url"
                  value={inviteInfo.invite_url}
                  style={{
                    ...INPUT_STYLE,
                    flex: '1 1 240px',
                    fontFamily: 'var(--caelus-font-mono, monospace)',
                  }}
                />
                <button
                  type="button"
                  data-testid="neg-copy-invite-btn"
                  onClick={() => void handleCopyInvite()}
                  style={BTN_PRIMARY_WHITE}
                >
                  {copiedInvite ? copy.copiedInviteLabel : copy.copyInviteBtn}
                </button>
              </div>
              <span style={{ fontSize: '14px', color: '#CBD5E1' }}>
                {`${copy.expiresAtLabel}: ${inviteInfo.expires_at_utc.replace('T', ' ').slice(0, 16)} UTC`}
              </span>
            </div>
          )}

          {/* 9.1 Caller's Own Private Limits Box */}
          {ownLimits && (
            <form data-testid="neg-own-limits-box" onSubmit={(e) => void handleUpdateLimits(e)} style={CARD_STYLE}>
              <strong style={{ fontSize: '16px', color: '#F8FAFC' }}>{copy.privateLimitsTitle}</strong>
              <p style={{ margin: 0, fontSize: '14px', color: '#CBD5E1' }}>{copy.privateLimitsNote}</p>
              {ownEval && (
                <div
                  data-testid="neg-own-limit-verdict"
                  data-within-limits={String(ownEval.within_own_limits)}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '0px',
                    border: `1px solid ${ownEval.within_own_limits ? '#2DD4BF' : '#DC2626'}`,
                    background: ownEval.within_own_limits ? '#062223' : '#220B0E',
                    color: '#F8FAFC',
                    fontSize: '14px',
                    fontWeight: 600,
                  }}
                >
                  {ownEval.within_own_limits
                    ? copy.limitPassBadge
                    : `${copy.limitBlockedBadge} (${ownEval.violations.join(', ')})`}
                </div>
              )}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 185px), 1fr))',
                  gap: '10px',
                }}
              >
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px' }}>
                  <span>{copy.maxTotalLabel}</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    disabled={room.status !== 'open'}
                    data-testid="neg-active-max-total"
                    value={limitMaxTotal}
                    onChange={(e) => setLimitMaxTotal(e.target.value)}
                    style={INPUT_STYLE}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px' }}>
                  <span>{copy.minTotalLabel}</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    disabled={room.status !== 'open'}
                    data-testid="neg-active-min-total"
                    value={limitMinTotal}
                    onChange={(e) => setLimitMinTotal(e.target.value)}
                    style={INPUT_STYLE}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px' }}>
                  <span>{copy.earliestEtaLabel}</span>
                  <input
                    type="text"
                    disabled={room.status !== 'open'}
                    placeholder={copy.isoUtcPlaceholder}
                    data-testid="neg-active-earliest-eta"
                    value={limitEarliestEta}
                    onChange={(e) => setLimitEarliestEta(e.target.value)}
                    style={INPUT_STYLE}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px' }}>
                  <span>{copy.latestEtaLabel}</span>
                  <input
                    type="text"
                    disabled={room.status !== 'open'}
                    placeholder={copy.isoUtcPlaceholder}
                    data-testid="neg-active-latest-eta"
                    value={limitLatestEta}
                    onChange={(e) => setLimitLatestEta(e.target.value)}
                    style={INPUT_STYLE}
                  />
                </label>
              </div>
              {room.status === 'open' && (
                <div>
                  <button type="submit" data-testid="neg-save-limits-btn" disabled={busy} style={BTN_NEUTRAL}>
                    {copy.saveLimitsBtn}
                  </button>
                </div>
              )}
            </form>
          )}

          {/* Structured Offer / Counter-Offer Form */}
          {room.status === 'open' && (
            <form data-testid="neg-offer-form" onSubmit={(e) => void handleSubmitOffer(e)} style={CARD_STYLE}>
              <strong style={{ fontSize: '16px', color: '#F8FAFC' }}>{copy.offerFormTitle}</strong>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))',
                  gap: '10px',
                }}
              >
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px' }}>
                  <span>{copy.offerEtaLabel}</span>
                  <input
                    type="text"
                    required
                    placeholder={copy.isoUtcPlaceholder}
                    data-testid="neg-offer-eta"
                    value={offerEtaUtc}
                    onChange={(e) => setOfferEtaUtc(e.target.value)}
                    style={INPUT_STYLE}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px' }}>
                  <span>{copy.offerDaysLabel}</span>
                  <input
                    type="number"
                    required
                    min="0.25"
                    max="120"
                    step="0.25"
                    data-testid="neg-offer-days"
                    value={offerDays}
                    onChange={(e) => setOfferDays(e.target.value)}
                    style={INPUT_STYLE}
                  />
                </label>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '14px', fontWeight: 600 }}>{copy.offerLinesLabel}</span>
                  <button
                    type="button"
                    data-testid="neg-add-line-btn"
                    onClick={() =>
                      setOfferLines((prev) => [
                        ...prev,
                        { line_code: 'pilotage', description: lineLabels.pilotage, amountText: '' },
                      ])
                    }
                    style={BTN_NEUTRAL}
                  >
                    {copy.addLineBtn}
                  </button>
                </div>
                {offerLines.map((line, idx) => (
                  <div
                    key={`line-${idx}`}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))',
                      gap: '8px',
                      alignItems: 'center',
                    }}
                  >
                    <select
                      data-testid={`neg-line-code-${idx}`}
                      value={line.line_code}
                      onChange={(e) => {
                        const code = e.target.value as DaLineCode;
                        setOfferLines((prev) =>
                          prev.map((it, i) =>
                            i === idx ? { ...it, line_code: code, description: lineLabels[code] } : it
                          )
                        );
                      }}
                      style={INPUT_STYLE}
                    >
                      {DA_LINE_CODES.map((code) => (
                        <option key={code} value={code}>
                          {lineLabels[code]}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      required
                      data-testid={`neg-line-desc-${idx}`}
                      placeholder={copy.lineDescPlaceholder}
                      value={line.description}
                      onChange={(e) =>
                        setOfferLines((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, description: e.target.value } : it))
                        )
                      }
                      style={INPUT_STYLE}
                    />
                    <input
                      type="number"
                      required
                      min="0"
                      step="0.01"
                      data-testid={`neg-line-amount-${idx}`}
                      placeholder={copy.lineAmountPlaceholder}
                      value={line.amountText}
                      onChange={(e) =>
                        setOfferLines((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, amountText: e.target.value } : it))
                        )
                      }
                      style={INPUT_STYLE}
                    />
                    {offerLines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setOfferLines((prev) => prev.filter((_, i) => i !== idx))}
                        style={BTN_NEUTRAL}
                      >
                        {copy.removeLineBtn}
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px' }}>
                <span>{copy.offerNotesLabel}</span>
                <input
                  type="text"
                  data-testid="neg-offer-notes"
                  placeholder={copy.offerNotesPlaceholder}
                  value={offerNotes}
                  onChange={(e) => setOfferNotes(e.target.value)}
                  style={INPUT_STYLE}
                />
              </label>

              <div>
                <button
                  type="submit"
                  data-testid="neg-submit-offer-btn"
                  disabled={busy}
                  style={BTN_PRIMARY_WHITE}
                >
                  {copy.submitOfferBtn}
                </button>
              </div>
            </form>
          )}

          {/* 9.3 Canonical Final Agreement & Dual Human SHA-256 Lock */}
          <div data-testid="neg-agreement-lock-card" style={CARD_STYLE}>
            <strong style={{ fontSize: '16px', color: '#F8FAFC' }}>{copy.agreementSectionTitle}</strong>

            {!room.current_offer || !room.candidate_agreement_text ? (
              <p style={{ margin: 0, fontSize: '14px', color: '#CBD5E1' }}>{copy.agreementNotReady}</p>
            ) : (
              <>
                {room.current_offer.untrusted_note_flagged && (
                  <div
                    role="status"
                    data-testid="neg-untrusted-note-warning"
                    style={{
                      padding: '10px 12px',
                      background: '#221506',
                      border: '1px solid #94A3B8',
                      borderRadius: '0px',
                      fontSize: '14px',
                      color: '#F8FAFC',
                    }}
                  >
                    {copy.untrustedNoteFlaggedNotice}
                  </div>
                )}

                {room.binding && room.locked_agreement_sha256 && (
                  <div
                    role="status"
                    data-testid="neg-locked-binding-banner"
                    style={{
                      padding: '12px',
                      background: '#062223',
                      border: '1px solid #2DD4BF',
                      borderRadius: '0px',
                      fontSize: '15px',
                      fontWeight: 700,
                      color: '#F8FAFC',
                      overflowWrap: 'anywhere',
                    }}
                  >
                    {`${copy.lockedBannerTitle} · SHA-256: ${room.locked_agreement_sha256}`}
                  </div>
                )}

                <pre
                  data-testid="neg-canonical-text"
                  style={{
                    margin: 0,
                    padding: '12px',
                    background: '#02070E',
                    border: '1px solid #1E3A5F',
                    borderRadius: '0px',
                    color: '#F8FAFC',
                    fontSize: '14px',
                    fontFamily: 'var(--caelus-font-mono, monospace)',
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'anywhere',
                    lineHeight: 1.5,
                  }}
                >
                  {room.locked_agreement_text ?? room.candidate_agreement_text}
                </pre>

                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                    fontSize: '14px',
                    fontFamily: 'var(--caelus-font-mono, monospace)',
                    overflowWrap: 'anywhere',
                  }}
                >
                  <span>{`${copy.sha256Label}:`}</span>
                  <strong data-testid="neg-canonical-sha256" style={{ color: '#93C5FD' }}>
                    {room.locked_agreement_sha256 ?? browserVerifiedSha256 ?? room.candidate_agreement_sha256}
                  </strong>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', fontSize: '14px' }}>
                  <span data-testid="neg-confirm-status-a" style={{ color: '#E2E8F0', fontWeight: 600 }}>
                    {room.confirmations.party_a_confirmed_sha256 ? copy.partyAConfirmed : copy.partyAPending}
                  </span>
                  <span data-testid="neg-confirm-status-b" style={{ color: '#E2E8F0', fontWeight: 600 }}>
                    {room.confirmations.party_b_confirmed_sha256 ? copy.partyBConfirmed : copy.partyBPending}
                  </span>
                </div>

                <p style={{ margin: 0, fontSize: '14px', color: '#CBD5E1', lineHeight: 1.5 }}>
                  {copy.confirmDecisionNote}
                </p>

                {/* SINGLE GOLD DECISION BUTTON */}
                {canPressGoldConfirm && (
                  <div>
                    <button
                      type="button"
                      data-testid="negotiation-confirm-hash-btn"
                      disabled={busy}
                      onClick={() => void handleConfirmHash()}
                      style={BTN_CONFIRM_GOLD}
                    >
                      {copy.confirmHashBtn}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Append-only Room Turns */}
          <div data-testid="neg-turns-list" style={CARD_STYLE}>
            <strong style={{ fontSize: '15px', color: '#F8FAFC' }}>{copy.turnsTitle}</strong>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {room.turns.map((t) => (
                <div
                  key={t.turn_id}
                  style={{
                    padding: '8px 10px',
                    background: '#040E1A',
                    border: '1px solid #1E293B',
                    borderRadius: '0px',
                    fontSize: '14px',
                    color: '#E2E8F0',
                    overflowWrap: 'anywhere',
                  }}
                >
                  {`#${t.seq} [${t.kind}] ${t.actor_name} — ${t.summary}`}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
