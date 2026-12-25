import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { AGENCY_PREFILL_COPY } from '../../domain/marketplace/agencyRequestPrefill';
import {
  Briefcase,
  Mail,
  ShieldCheck,
  RefreshCw,
  Bell,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  MapPin,
  Lock,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { DA_LINE_CODES, RFQ_SERVICE_CODES } from '../../domain/marketplace/daBenchmarkAndVariance';
import { COVERAGE_PRESETS, MARKETPLACE_COPY } from './marketplaceCopy';
import { NEGOTIATION_ROOM_COPY } from './NegotiationRoomCopy';
import { isNegotiationTabRequestedInWindowLocation } from '../../domain/negotiationRoom';
import { usePortCallMarket } from './usePortCallMarket';

const NegotiationRoomPanelLazy = lazy(() =>
  import('./NegotiationRoomPanel').then((m) => ({ default: m.NegotiationRoomPanel }))
);

type HubTabId = 'rfq' | 'inbox' | 'coverage' | 'negotiation';

const UTC_FORMAT_HINT = 'YYYY-MM-DDTHH:MM:SSZ';

/** A count the server could not measure stays "no data"; it is never shown as 0. */
function formatCoverageCount(value: number | null | undefined, noDataText: string): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : noDataText;
}

export interface PortCallMarketplaceHubProps {
  initialUnlocode?: string;
}

export const PortCallMarketplaceHub: React.FC<PortCallMarketplaceHubProps> = ({
  initialUnlocode = '',
}) => {
  const { locale } = useI18n();
  const copy = MARKETPLACE_COPY[locale] ?? MARKETPLACE_COPY.en;
  const negCopy = NEGOTIATION_ROOM_COPY[locale] ?? NEGOTIATION_ROOM_COPY.en;

  const [activeTab, setActiveTab] = useState<HubTabId>(() => {
    if (isNegotiationTabRequestedInWindowLocation()) {
      return 'negotiation';
    }
    return 'coverage';
  });
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onLocationChange = () => {
      if (isNegotiationTabRequestedInWindowLocation()) {
        setActiveTab('negotiation');
      }
    };
    window.addEventListener('hashchange', onLocationChange);
    window.addEventListener('popstate', onLocationChange);
    return () => {
      window.removeEventListener('hashchange', onLocationChange);
      window.removeEventListener('popstate', onLocationChange);
    };
  }, []);
  const hubRef = useRef<HTMLElement | null>(null);
  const {
    companies, activeCompanyId, chooseCompany, activeCompany, canMutate, canAdmin,
    ships, rfqs, portCalls, notifications, prefill, prefillShip,
    selectedRfqId, selectedRfqOffers, selectedBenchmark, inspectRfqOffers, handleAcceptOffer,
    formShipId, setFormShipId, formPort, setFormPort, formEtaFrom, setFormEtaFrom, formEtaTo, setFormEtaTo,
    formDays, setFormDays, formCargo, setFormCargo, formServices, toggleService, handlePublishRfq,
    inboxSettings, inboxSlugInput, setInboxSlugInput, inboxDomainsInput, setInboxDomainsInput,
    retainRawInput, setRetainRawInput, consentBenchInput, setConsentBenchInput, handleSaveInbox,
    domainCheckBusy, handleCheckDomainProof, extractions, handleReviewExtraction,
    coveragePortInput, setCoveragePortInput, coverage, loadCoverage, refreshWorkspace, outcome,
  } = usePortCallMarket(initialUnlocode);
  const actionMessage = outcome?.code ?? null;

  // A port handed over by the port page opens the request form and brings it into view.
  const prefillCopy = AGENCY_PREFILL_COPY[locale] ?? AGENCY_PREFILL_COPY.en;
  useEffect(() => {
    if (!prefill) return;
    setActiveTab('rfq');
    hubRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, [prefill]);

  const borderStyle = '1px solid var(--caelus-border-strong, #2d3748)';

  return (
    <section
      ref={hubRef}
      data-testid="port-call-marketplace-hub"
      aria-label={copy.title}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
        background: 'var(--caelus-surface, #0a0a0a)',
        color: 'var(--caelus-ink-primary, #f8fafc)',
        padding: '18px',
        borderRadius: '0px',
        border: borderStyle,
        width: '100%',
        maxWidth: '1240px',
        margin: '0 auto',
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, letterSpacing: '-0.01em' }}>
            {copy.title}
          </h2>
          <p style={{ margin: 0, fontSize: '12px', color: 'var(--caelus-ink-secondary, #cbd5e1)', lineHeight: 1.5 }}>
            {copy.subtitle}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {companies.length > 0 && (
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}>
              <span>{copy.companySelectorLabel}</span>
              <select
                data-testid="marketplace-company-select"
                value={activeCompanyId}
                onChange={(e) => chooseCompany(e.target.value)}
                style={{
                  borderRadius: '0px',
                  border: borderStyle,
                  background: 'var(--caelus-bg, #000000)',
                  color: 'var(--caelus-ink-primary, #ffffff)',
                  padding: '5px 8px',
                  fontSize: '12px',
                }}
              >
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {`${c.legal_name} (${c.role})`}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            data-testid="marketplace-refresh-btn"
            onClick={() => {
              void refreshWorkspace();
              void loadCoverage(coveragePortInput);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 10px',
              borderRadius: '0px',
              border: borderStyle,
              background: 'transparent',
              color: 'var(--caelus-ink-primary, #ffffff)',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={13} />
            <span>{copy.refreshBtn}</span>
          </button>
        </div>
      </div>

      {/* Tab bar */}
      <div
        role="tablist"
        aria-label={copy.title}
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '6px',
          borderBottom: borderStyle,
          paddingBottom: '10px',
        }}
      >
        {(
          [
            { id: 'coverage' as const, label: copy.tabCoverage, icon: MapPin },
            { id: 'rfq' as const, label: copy.tabRfq, icon: Briefcase },
            { id: 'inbox' as const, label: copy.tabInbox, icon: Mail },
            { id: 'negotiation' as const, label: negCopy.tabLabel, icon: Lock },
          ]
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`marketplace-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                borderRadius: '0px',
                border: borderStyle,
                background: active ? 'var(--caelus-ink-primary, #ffffff)' : 'transparent',
                color: active ? 'var(--caelus-bg, #000000)' : 'var(--caelus-ink-primary, #e2e8f0)',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Icon size={14} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {prefill && activeTab === 'rfq' && (
        <div
          role="status"
          data-testid="marketplace-prefill-banner"
          style={{ padding: '8px 12px', borderRadius: '0px', border: borderStyle, fontSize: '12px' }}
        >
          {prefillCopy.banner}
          {prefill.shipImo && !prefillShip ? ` ${prefillCopy.shipNotInCompany}` : ''}
        </div>
      )}

      {actionMessage && (
        <div
          data-testid="marketplace-action-status"
          style={{
            padding: '8px 12px',
            borderRadius: '0px',
            border: borderStyle,
            fontSize: '12px',
            fontWeight: 600,
          }}
        >
          {actionMessage}
        </div>
      )}

      {/* ── TAB 3 (Default): Part C One-Port Beachhead Scoreboard ── */}
      {activeTab === 'coverage' && (
        <div data-testid="marketplace-coverage-view" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700 }}>{copy.coverageTitle}</h3>
              <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--caelus-ink-secondary, #cbd5e1)' }}>
                {copy.coverageSubtitle}
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              {COVERAGE_PRESETS.map((code) => (
                <button
                  key={code}
                  type="button"
                  data-testid={`coverage-preset-${code.toLowerCase()}`}
                  aria-pressed={coveragePortInput === code}
                  onClick={() => setCoveragePortInput(code)}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '0px',
                    border: borderStyle,
                    background: coveragePortInput === code ? 'var(--caelus-ink-primary, #ffffff)' : 'transparent',
                    color: coveragePortInput === code ? 'var(--caelus-bg, #000000)' : 'var(--caelus-ink-primary, #ffffff)',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {copy.presetPorts[code]}
                </button>
              ))}
              <input
                type="text"
                data-testid="coverage-port-input"
                aria-label={copy.portLabel}
                placeholder={copy.portInputPlaceholder}
                value={coveragePortInput}
                onChange={(e) => setCoveragePortInput(e.target.value.toUpperCase())}
                style={{
                  width: '120px',
                  padding: '6px 8px',
                  borderRadius: '0px',
                  border: borderStyle,
                  background: 'var(--caelus-bg, #000000)',
                  color: 'var(--caelus-ink-primary, #ffffff)',
                  fontSize: '12px',
                }}
              />
              <button
                type="button"
                data-testid="coverage-load-btn"
                onClick={() => void loadCoverage(coveragePortInput)}
                style={{
                  padding: '6px 10px',
                  borderRadius: '0px',
                  border: borderStyle,
                  background: 'transparent',
                  color: 'var(--caelus-ink-primary, #ffffff)',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {copy.loadCoverageBtn}
              </button>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))',
              gap: '10px',
            }}
          >
            {[
              {
                id: 'agents-verified',
                label: copy.kpiAgentsVerified,
                value:
                  coverage && coverage.agents_verified_share_pct !== null && coverage.agents_total !== null
                    ? `${coverage.agents_verified_share_pct}% (${coverage.agents_verified}/${coverage.agents_total})`
                    : coverage && coverage.agents_verified !== null && coverage.agents_total !== null
                      ? `${coverage.agents_verified}/${coverage.agents_total}`
                      : copy.noDataText,
              },
              {
                id: 'tugs-pilots',
                label: copy.kpiTugsPilots,
                value:
                  coverage && coverage.tugs_identified !== null && coverage.pilots_identified !== null
                    ? `${coverage.tugs_identified + coverage.pilots_identified}`
                    : copy.noDataText,
              },
              {
                id: 'authorities',
                label: copy.kpiAuthorities,
                value: formatCoverageCount(coverage?.authorities_listed, copy.noDataText),
              },
              {
                id: 'lineup',
                label: copy.kpiLineup,
                value: !coverage?.lineup_coverage
                  ? copy.noDataText
                  : coverage.lineup_coverage.has_active_feed
                    ? copy.lineupActive
                    : copy.lineupNone,
              },
              {
                id: 'active-owners',
                label: copy.kpiActiveOwners,
                value: formatCoverageCount(coverage?.active_owners, copy.noDataText),
              },
              {
                id: 'open-rfqs',
                label: copy.kpiOpenRfqs,
                value: formatCoverageCount(coverage?.open_rfqs, copy.noDataText),
              },
              {
                id: 'benchmark-samples',
                label: copy.kpiBenchmarkSamples,
                value:
                  coverage && coverage.consented_da_samples !== null
                    ? `${coverage.consented_da_samples}/${coverage.benchmark_min_samples}`
                    : copy.noDataText,
              },
            ].map((card) => (
              <div
                key={card.id}
                data-testid={`coverage-kpi-${card.id}`}
                style={{
                  padding: '12px',
                  borderRadius: '0px',
                  border: borderStyle,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <span style={{ fontSize: '11px', color: 'var(--caelus-ink-secondary, #cbd5e1)', fontWeight: 600 }}>
                  {card.label}
                </span>
                <strong style={{ fontSize: '18px', fontWeight: 700 }}>{card.value}</strong>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── TAB 1: Part A Port-Call RFQ Marketplace ── */}
      {activeTab === 'rfq' && (
        <div data-testid="marketplace-rfq-view" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {!activeCompany && (
            <div style={{ padding: '10px 12px', borderRadius: '0px', border: borderStyle, fontSize: '12px' }}>
              {copy.signInRequiredNote}
            </div>
          )}
          {activeCompany && !canMutate && (
            <div style={{ padding: '10px 12px', borderRadius: '0px', border: borderStyle, fontSize: '12px' }}>
              {copy.viewerReadOnlyNote}
            </div>
          )}

          {activeCompany && canMutate && (
            <form
              onSubmit={handlePublishRfq}
              data-testid="marketplace-rfq-form"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                padding: '14px',
                borderRadius: '0px',
                border: borderStyle,
              }}
            >
              <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700 }}>{copy.rfqFormTitle}</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                  <span>{copy.shipLabel}</span>
                  <select
                    value={formShipId}
                    onChange={(e) => setFormShipId(e.target.value)}
                    style={{ padding: '6px', borderRadius: '0px', border: borderStyle, background: 'var(--caelus-bg, #000)', color: 'var(--caelus-ink-primary, #fff)' }}
                  >
                    {ships.map((s) => (
                      <option key={s.id} value={s.id}>
                        {`${s.name} (IMO ${s.imo})`}
                      </option>
                    ))}
                  </select>
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                  <span>{copy.portLabel}</span>
                  <input
                    type="text"
                    value={formPort}
                    onChange={(e) => setFormPort(e.target.value.toUpperCase())}
                    style={{ padding: '6px', borderRadius: '0px', border: borderStyle, background: 'var(--caelus-bg, #000)', color: 'var(--caelus-ink-primary, #fff)' }}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                  <span>{copy.etaFromLabel}</span>
                  <input
                    type="text"
                    value={formEtaFrom}
                    placeholder={UTC_FORMAT_HINT}
                    onChange={(e) => setFormEtaFrom(e.target.value)}
                    style={{ padding: '6px', borderRadius: '0px', border: borderStyle, background: 'var(--caelus-bg, #000)', color: 'var(--caelus-ink-primary, #fff)' }}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                  <span>{copy.etaToLabel}</span>
                  <input
                    type="text"
                    value={formEtaTo}
                    placeholder={UTC_FORMAT_HINT}
                    onChange={(e) => setFormEtaTo(e.target.value)}
                    style={{ padding: '6px', borderRadius: '0px', border: borderStyle, background: 'var(--caelus-bg, #000)', color: 'var(--caelus-ink-primary, #fff)' }}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                  <span>{copy.daysLabel}</span>
                  <input
                    type="number"
                    min="0.5"
                    step="0.5"
                    value={formDays}
                    onChange={(e) => setFormDays(e.target.value)}
                    style={{ padding: '6px', borderRadius: '0px', border: borderStyle, background: 'var(--caelus-bg, #000)', color: 'var(--caelus-ink-primary, #fff)' }}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                  <span>{copy.cargoLabel}</span>
                  <input
                    type="text"
                    value={formCargo}
                    onChange={(e) => setFormCargo(e.target.value)}
                    style={{ padding: '6px', borderRadius: '0px', border: borderStyle, background: 'var(--caelus-bg, #000)', color: 'var(--caelus-ink-primary, #fff)' }}
                  />
                </label>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                <span style={{ fontSize: '12px', fontWeight: 600 }}>{copy.servicesLabel}</span>
                {RFQ_SERVICE_CODES.map((svc) => (
                  <label key={svc} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}>
                    <input
                      type="checkbox"
                      checked={formServices.includes(svc)}
                      onChange={() => toggleService(svc)}
                    />
                    <span>{copy.serviceLabels[svc]}</span>
                  </label>
                ))}
              </div>

              <div>
                <button
                  type="submit"
                  data-testid="marketplace-publish-rfq-btn"
                  style={{
                    padding: '8px 14px',
                    borderRadius: '0px',
                    border: borderStyle,
                    background: 'var(--caelus-ink-primary, #ffffff)',
                    color: 'var(--caelus-bg, #000000)',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {copy.createRfqBtn}
                </button>
              </div>
            </form>
          )}

          {/* RFQs list */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700 }}>{copy.rfqListTitle}</h3>
            {rfqs.length === 0 ? (
              <p style={{ margin: 0, fontSize: '12px', color: 'var(--caelus-ink-secondary, #cbd5e1)' }}>{copy.emptyRfqs}</p>
            ) : (
              rfqs.map((r) => (
                <div
                  key={r.id}
                  data-testid={`marketplace-rfq-${r.id}`}
                  style={{
                    padding: '12px',
                    borderRadius: '0px',
                    border: borderStyle,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                    <strong>{`${r.vessel_name} (${r.vessel_imo}) — ${r.unlocode} · ${r.status.toUpperCase()}`}</strong>
                    <button
                      type="button"
                      onClick={() => void inspectRfqOffers(r.id)}
                      style={{
                        padding: '4px 10px',
                        borderRadius: '0px',
                        border: borderStyle,
                        background: 'transparent',
                        color: 'var(--caelus-ink-primary, #fff)',
                        fontSize: '11px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {copy.inspectOffersBtn}
                    </button>
                  </div>
                  {r.flagged_missing_certificates.length > 0 && (
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11px' }}>
                      <AlertTriangle size={13} />
                      <span>{`${copy.flaggedCertsPrefix}: ${r.flagged_missing_certificates.length}`}</span>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Offers + Port Cost Benchmark */}
          {selectedRfqId && (
            <div style={{ padding: '14px', borderRadius: '0px', border: borderStyle, display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700 }}>{copy.offersTitle}</h3>
              {selectedBenchmark && (
                <div data-testid="marketplace-benchmark-card" style={{ padding: '8px 10px', border: borderStyle, fontSize: '12px' }}>
                  <strong>{copy.benchmarkLabel}</strong>
                  {' — '}
                  {selectedBenchmark.status === 'ready' && selectedBenchmark.median_total !== null
                    ? `${selectedBenchmark.currency} ${selectedBenchmark.median_total.toFixed(2)} (${selectedBenchmark.sample_count})`
                    : `${copy.benchmarkInsufficient} (${selectedBenchmark.sample_count}/${selectedBenchmark.min_samples_required})`}
                </div>
              )}
              {selectedRfqOffers.map((o) => (
                <div key={o.id} style={{ padding: '10px', border: borderStyle, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <strong>{`${o.agent_entity_name ?? o.agent_entity_id} — ${o.currency} ${o.total_amount.toFixed(2)}`}</strong>
                    {canMutate && o.status === 'submitted' && (
                      <button
                        type="button"
                        onClick={() => void handleAcceptOffer(selectedRfqId, o.id)}
                        style={{
                          padding: '6px 10px',
                          borderRadius: '0px',
                          border: borderStyle,
                          background: 'var(--caelus-ink-primary, #ffffff)',
                          color: 'var(--caelus-bg, #000000)',
                          fontSize: '11px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {copy.acceptOfferBtn}
                      </button>
                    )}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', fontSize: '11px' }}>
                    {o.lines.map((l, idx) => (
                      <span key={`${o.id}-${idx}`}>
                        {`${DA_LINE_CODES.includes(l.line_code) ? copy.lineLabels[l.line_code] : l.line_code}: ${l.amount.toFixed(2)} ${l.currency}`}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Recorded Port Calls + Notifications */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '12px' }}>
            <div style={{ padding: '12px', borderRadius: '0px', border: borderStyle, display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <h3 style={{ margin: 0, fontSize: '13px', fontWeight: 700 }}>{copy.portCallsTitle}</h3>
              {portCalls.length === 0 ? (
                <span style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary, #cbd5e1)' }}>{copy.emptyPortCalls}</span>
              ) : (
                portCalls.map((pc) => (
                  <div key={pc.id} style={{ fontSize: '12px', borderTop: borderStyle, paddingTop: '6px' }}>
                    <strong>{`${pc.vessel_name} · ${pc.unlocode}`}</strong>
                    {' — '}
                    <span>
                      {pc.final_da_total !== null
                        ? `${pc.final_da_currency ?? ''} ${pc.final_da_total.toFixed(2)}`
                        : pc.proforma_total !== null
                          ? `${pc.proforma_currency ?? ''} ${pc.proforma_total.toFixed(2)}`
                          : copy.unknownText}
                    </span>
                  </div>
                ))
              )}
            </div>

            <div style={{ padding: '12px', borderRadius: '0px', border: borderStyle, display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Bell size={13} />
                <h3 style={{ margin: 0, fontSize: '13px', fontWeight: 700 }}>{copy.notificationsTitle}</h3>
              </div>
              {notifications.length === 0 ? (
                <span style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary, #cbd5e1)' }}>{copy.emptyNotifications}</span>
              ) : (
                notifications.slice(0, 6).map((n) => (
                  <div key={n.id} style={{ fontSize: '12px', borderTop: borderStyle, paddingTop: '6px' }}>
                    <strong>{n.title}</strong>
                    <div style={{ fontSize: '11px', color: 'var(--caelus-ink-secondary, #cbd5e1)' }}>{n.body}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── TAB 2: Part B Inbox-to-Company-Twin ── */}
      {activeTab === 'inbox' && (
        <div data-testid="marketplace-inbox-view" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Plain-language Data & Privacy Notice */}
          <div
            data-testid="inbox-privacy-notice"
            style={{
              padding: '12px 14px',
              borderRadius: '0px',
              border: borderStyle,
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 700 }}>
              <ShieldCheck size={14} />
              <span>{copy.privacyNoticeTitle}</span>
            </div>
            <p style={{ margin: 0, fontSize: '12px', color: 'var(--caelus-ink-secondary, #cbd5e1)', lineHeight: 1.55 }}>
              {copy.privacyNoticeBody}
            </p>
          </div>

          {!activeCompany ? (
            <div style={{ padding: '10px 12px', borderRadius: '0px', border: borderStyle, fontSize: '12px' }}>
              {copy.signInRequiredNote}
            </div>
          ) : (
            <>
              {!canMutate && (
                <div style={{ padding: '10px 12px', borderRadius: '0px', border: borderStyle, fontSize: '12px' }}>
                  {copy.viewerReadOnlyNote}
                </div>
              )}

              <form
                onSubmit={handleSaveInbox}
                data-testid="inbox-settings-form"
                style={{
                  padding: '14px',
                  borderRadius: '0px',
                  border: borderStyle,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700 }}>{copy.inboxSetupTitle}</h3>
                {inboxSettings && (
                  <div style={{ fontSize: '12px' }}>
                    <strong>{copy.inboxAddressLabel}</strong>
                    {': '}
                    <code>{inboxSettings.inbox_address}</code>
                  </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                    <span>{copy.inboxSlugLabel}</span>
                    <input
                      type="text"
                      value={inboxSlugInput}
                      onChange={(e) => setInboxSlugInput(e.target.value)}
                      disabled={!canAdmin}
                      style={{ padding: '6px', borderRadius: '0px', border: borderStyle, background: 'var(--caelus-bg, #000)', color: 'var(--caelus-ink-primary, #fff)' }}
                    />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                    <span>{copy.inboxDomainsLabel}</span>
                    <input
                      type="text"
                      placeholder={copy.inboxDomainsPlaceholder}
                      value={inboxDomainsInput}
                      onChange={(e) => setInboxDomainsInput(e.target.value)}
                      disabled={!canAdmin}
                      style={{ padding: '6px', borderRadius: '0px', border: borderStyle, background: 'var(--caelus-bg, #000)', color: 'var(--caelus-ink-primary, #fff)' }}
                    />
                  </label>
                </div>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
                  <input
                    type="checkbox"
                    checked={retainRawInput}
                    onChange={(e) => setRetainRawInput(e.target.checked)}
                    disabled={!canAdmin}
                  />
                  <span>{copy.inboxRetainRawLabel}</span>
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
                  <input
                    type="checkbox"
                    checked={consentBenchInput}
                    onChange={(e) => setConsentBenchInput(e.target.checked)}
                    disabled={!canAdmin}
                  />
                  <span>{copy.inboxConsentBenchLabel}</span>
                </label>
                {canAdmin && (
                  <div>
                    <button
                      type="submit"
                      data-testid="inbox-save-settings-btn"
                      style={{
                        padding: '8px 14px',
                        borderRadius: '0px',
                        border: borderStyle,
                        background: 'var(--caelus-ink-primary, #ffffff)',
                        color: 'var(--caelus-bg, #000000)',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {copy.saveInboxBtn}
                    </button>
                  </div>
                )}
              </form>

              {inboxSettings && (inboxSettings.domain_proofs ?? []).length > 0 && (
                <div
                  data-testid="inbox-domain-proofs"
                  style={{
                    padding: '14px',
                    borderRadius: '0px',
                    border: borderStyle,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700 }}>{copy.domainProofTitle}</h3>
                  <p style={{ margin: 0, fontSize: '12px', color: 'var(--caelus-ink-secondary, #cbd5e1)', lineHeight: 1.55 }}>
                    {copy.domainProofHelp}
                  </p>
                  {(inboxSettings.domain_proofs ?? []).map((proof) => (
                    <div
                      key={proof.domain}
                      data-testid={`inbox-domain-proof-${proof.domain}`}
                      data-verified={String(proof.verified)}
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        padding: '10px',
                        borderRadius: '0px',
                        border: borderStyle,
                        fontSize: '12px',
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0, flex: '1 1 260px' }}>
                        <strong>{proof.domain}</strong>
                        <code style={{ wordBreak: 'break-all' }}>{`TXT ${proof.txt_record_names.join(' | ')}`}</code>
                        <code style={{ wordBreak: 'break-all' }}>{proof.txt_record_value}</code>
                        {proof.last_checked_utc && (
                          <span style={{ color: 'var(--caelus-ink-secondary, #cbd5e1)' }}>
                            {`${copy.domainProofLastChecked}: ${proof.last_checked_utc.replace('T', ' ').slice(0, 16)} UTC`}
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontWeight: 700 }}>
                          {proof.verified ? copy.domainProofVerified : copy.domainProofPending}
                        </span>
                        {canAdmin && (
                          <button
                            type="button"
                            data-testid={`inbox-domain-proof-check-${proof.domain}`}
                            disabled={domainCheckBusy !== null}
                            onClick={() => {
                              void handleCheckDomainProof(proof.domain);
                            }}
                            style={{
                              padding: '6px 10px',
                              borderRadius: '0px',
                              border: borderStyle,
                              background: 'transparent',
                              color: 'var(--caelus-ink-primary, #ffffff)',
                              fontSize: '12px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            {copy.domainProofCheckBtn}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Human Review Queue */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 700 }}>{copy.reviewQueueTitle}</h3>
                {extractions.length === 0 ? (
                  <p style={{ margin: 0, fontSize: '12px', color: 'var(--caelus-ink-secondary, #cbd5e1)' }}>{copy.emptyQueue}</p>
                ) : (
                  extractions.map((item) => (
                    <div
                      key={item.id}
                      data-testid={`inbox-extraction-${item.id}`}
                      style={{
                        padding: '12px',
                        borderRadius: '0px',
                        border: borderStyle,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', fontSize: '12px' }}>
                        <strong>{`[${item.doc_kind}] ${item.extracted.vessel_name ?? copy.unknownText} · ${item.extracted.unlocode ?? item.extracted.port_name ?? copy.unknownText}`}</strong>
                        <span>{item.raw_encrypted_retained ? copy.rawEncryptedLabel : copy.rawPurgedLabel}</span>
                      </div>
                      <p style={{ margin: 0, fontSize: '11px', color: 'var(--caelus-ink-secondary, #cbd5e1)' }}>
                        {item.source_snippet}
                      </p>
                      {item.status === 'pending' && canMutate && (
                        <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                          <button
                            type="button"
                            onClick={() => void handleReviewExtraction(item.id, 'accept')}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '6px 10px',
                              borderRadius: '0px',
                              border: borderStyle,
                              background: 'var(--caelus-ink-primary, #ffffff)',
                              color: 'var(--caelus-bg, #000000)',
                              fontSize: '11px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            <CheckCircle2 size={13} />
                            <span>{copy.acceptExtractionBtn}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleReviewExtraction(item.id, 'reject')}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '6px 10px',
                              borderRadius: '0px',
                              border: borderStyle,
                              background: 'transparent',
                              color: 'var(--caelus-ink-primary, #ffffff)',
                              fontSize: '11px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            <XCircle size={13} />
                            <span>{copy.rejectExtractionBtn}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      )}
      {activeTab === 'negotiation' && (
        <Suspense fallback={null}>
          <NegotiationRoomPanelLazy
            initialUnlocode={coveragePortInput || formPort}
            activeCompanyId={activeCompanyId}
            activeCompanyName={activeCompany?.legal_name ?? ''}
          />
        </Suspense>
      )}
    </section>
  );
};
