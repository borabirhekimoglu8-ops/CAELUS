/**
 * What the port-call market knows and can do: the company's requests, the offers on them, its port
 * calls and notices, its forwarded mail, and how well one port is covered. The old hub and the redrawn
 * page both stand on it, so they ask the server in the same words.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { matchShipByImo, subscribeAgencyPrefill, type AgencyRequestPrefill } from '../../domain/marketplace/agencyRequestPrefill';
import type { DaLineItem, PortCostBenchmark, RfqServiceCode } from '../../domain/marketplace/daBenchmarkAndVariance';

export interface CompanyMembershipSummary {
  id: string;
  legal_name: string;
  role: 'owner' | 'admin' | 'fleet_manager' | 'viewer';
}

interface CompanyShipSummary {
  id: string;
  imo: string;
  name: string;
  ship_type: string | null;
  gross_tonnage: number | null;
}

export interface RfqSummary {
  id: string;
  owner_company_id: string;
  vessel_imo: string;
  vessel_name: string;
  ship_category: string;
  unlocode: string;
  eta_from_utc: string;
  eta_to_utc: string;
  days_alongside: number;
  cargo_type: string | null;
  cargo_quantity: number | null;
  cargo_unit: string | null;
  services: string[];
  flagged_missing_certificates: Array<{ id: string; title_tr: string; title_en: string; status: string }>;
  status: 'open' | 'awarded' | 'cancelled';
  offer_count?: number;
}

export interface OfferSummary {
  id: string;
  request_id: string;
  agent_company_id: string;
  agent_entity_id: string;
  agent_entity_name?: string;
  agent_company_name?: string;
  currency: string;
  total_amount: number;
  valid_until_utc: string;
  notes: string | null;
  status: string;
  lines: DaLineItem[];
  port_cost_benchmark?: PortCostBenchmark;
}

export interface PortCallSummary {
  id: string;
  vessel_imo: string;
  vessel_name: string;
  unlocode: string;
  terminal_name: string | null;
  proforma_currency: string | null;
  proforma_total: number | null;
  final_da_currency: string | null;
  final_da_total: number | null;
  final_da_variance: { delta_amount: number; delta_pct: number | null } | null;
  evidence_id: string | null;
  source_kind: string;
  status: string;
}

interface NotificationItem {
  id: string;
  kind: string;
  title: string;
  body: string;
  read_at: string | null;
  created_at: string;
}

interface InboxSettingsSummary {
  company_id: string;
  inbox_slug: string;
  inbox_address: string;
  allowed_sender_domains: string[];
  retain_encrypted_raw: boolean;
  consent_anonymised_benchmarks: boolean;
  vault_key_id: string;
  daily_neuron_budget: number;
  neurons_used_today: number;
  domain_proofs?: InboxDomainProof[];
}

interface InboxDomainProof {
  domain: string;
  verified: boolean;
  verified_utc: string | null;
  last_checked_utc: string | null;
  last_check_detail: string | null;
  txt_record_names: string[];
  txt_record_value: string;
}

export interface InboxExtractionItem {
  id: string;
  doc_kind: string;
  subject: string;
  envelope_from: string;
  source_snippet: string;
  confidence: number;
  status: 'pending' | 'accepted' | 'rejected';
  spf_result: string;
  dkim_result: string;
  raw_encrypted_retained: boolean;
  raw_purged_utc: string | null;
  applied_evidence_id: string | null;
  extracted: {
    vessel_imo: string | null;
    vessel_name: string | null;
    unlocode: string | null;
    port_name: string | null;
    eta_utc: string | null;
    nor_tendered_utc: string | null;
    all_fast_utc: string | null;
    sailed_utc: string | null;
    agent_name: string | null;
    terminal_name: string | null;
    cargo_type: string | null;
    currency: string | null;
    total_amount: number | null;
  };
}

export interface PortCoverageSummary {
  db_bound: boolean;
  /** false when nothing could be counted (no database): every figure below is then null. */
  data_available?: boolean;
  unlocode: string;
  country_iso2: string;
  agents_total: number | null;
  agents_verified: number | null;
  agents_claimed: number | null;
  agents_verified_share_pct: number | null;
  tugs_identified: number | null;
  pilots_identified: number | null;
  tugs_and_pilots_verified: number | null;
  authorities_listed: number | null;
  authorities_verified: number | null;
  lineup_coverage: {
    has_active_feed: boolean;
    approved_extractors: number;
    pending_proposals: number;
  } | null;
  active_owners: number | null;
  active_offering_agents: number | null;
  open_rfqs: number | null;
  awarded_port_calls: number | null;
  consented_da_samples: number | null;
  benchmark_min_samples: number;
  benchmark_ready: boolean | null;
  fetched_at_utc: string;
}

export type MarketAction = 'publish' | 'accept' | 'inbox' | 'domain' | 'review';

/** What became of the last thing asked of the server; `code` is the server's own word for it. */
export interface MarketOutcome {
  readonly action: MarketAction;
  readonly ok: boolean;
  readonly code: string;
}

async function send(method: 'POST' | 'PUT', url: string, body: unknown): Promise<{ ok?: boolean; error?: string; check?: { detail?: string } }> {
  try {
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return (await res.json()) as { ok?: boolean; error?: string; check?: { detail?: string } };
  } catch {
    return { ok: false, error: 'NO_ANSWER' };
  }
}

export function usePortCallMarket(initialUnlocode = '') {
  const [companies, setCompanies] = useState<CompanyMembershipSummary[]>([]);
  const [activeCompanyId, setActiveCompanyId] = useState<string>('');
  const [ships, setShips] = useState<CompanyShipSummary[]>([]);
  const [rfqs, setRfqs] = useState<RfqSummary[]>([]);
  const [selectedRfqId, setSelectedRfqId] = useState<string | null>(null);
  const [selectedRfqOffers, setSelectedRfqOffers] = useState<OfferSummary[]>([]);
  const [selectedBenchmark, setSelectedBenchmark] = useState<PortCostBenchmark | null>(null);
  /** null while the offers are being read, false when they could not be. */
  const [offersRead, setOffersRead] = useState<boolean | null>(null);
  const [portCalls, setPortCalls] = useState<PortCallSummary[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  // RFQ creation form state
  const [formShipId, setFormShipId] = useState<string>('');
  const [formPort, setFormPort] = useState<string>(initialUnlocode);
  const [formEtaFrom, setFormEtaFrom] = useState<string>('');
  const [formEtaTo, setFormEtaTo] = useState<string>('');
  const [formDays, setFormDays] = useState<string>('');
  const [formCargo, setFormCargo] = useState<string>('');
  const [formServices, setFormServices] = useState<RfqServiceCode[]>(['husbandry']);
  const [outcome, setOutcome] = useState<MarketOutcome | null>(null);
  /** Whether the company's records could be read; an empty list means "none" only when they were. */
  const [records, setRecords] = useState<'reading' | 'read' | 'failed'>('reading');

  // Inbox state
  const [inboxSettings, setInboxSettings] = useState<InboxSettingsSummary | null>(null);
  const [inboxSlugInput, setInboxSlugInput] = useState<string>('');
  const [inboxDomainsInput, setInboxDomainsInput] = useState<string>('');
  const [retainRawInput, setRetainRawInput] = useState<boolean>(false);
  const [consentBenchInput, setConsentBenchInput] = useState<boolean>(false);
  const [extractions, setExtractions] = useState<InboxExtractionItem[]>([]);

  // Coverage scoreboard state
  const [coveragePortInput, setCoveragePortInput] = useState<string>(initialUnlocode);
  const [coverage, setCoverage] = useState<PortCoverageSummary | null>(null);

  // Prompt 27 (Part A.10): a port page can hand over its port (and ship) for a one-click agency request.
  const [prefill, setPrefill] = useState<AgencyRequestPrefill | null>(null);
  useEffect(
    () =>
      subscribeAgencyPrefill((p) => {
        setPrefill(p);
        setFormPort(p.unlocode);
        setCoveragePortInput(p.unlocode);
        // The arrival window is the user's to enter; the old example dates are not carried over.
        setFormEtaFrom('');
        setFormEtaTo('');
      }),
    []
  );
  const prefillShip = prefill ? matchShipByImo(ships, prefill.shipImo) : null;
  const prefillShipId = prefillShip?.id;
  useEffect(() => {
    if (prefillShipId) setFormShipId(prefillShipId);
  }, [prefillShipId, prefill]);

  const activeCompany = companies.find((c) => c.id === activeCompanyId) ?? null;
  const canMutate = activeCompany ? activeCompany.role !== 'viewer' : false;
  const canAdmin = activeCompany ? activeCompany.role === 'owner' || activeCompany.role === 'admin' : false;

  const loadCoverage = useCallback(async (portCode: string) => {
    const clean = portCode.trim().toUpperCase();
    // The figures of the port before are not this port's.
    setCoverage(null);
    if (!/^[A-Z]{2}[A-Z0-9]{3}$/.test(clean)) return;
    try {
      const res = await fetch(`/api/v1/marketplace/port-coverage?unlocode=${encodeURIComponent(clean)}`);
      if (!res.ok) return;
      const data = (await res.json()) as PortCoverageSummary & { ok?: boolean };
      if (data.ok) setCoverage(data);
    } catch {
      // keep clean non-error UI
    }
  }, []);

  const refreshWorkspace = useCallback(async () => {
    try {
      const meRes = await fetch('/api/v1/auth/me');
      let nextCompanyId = activeCompanyId;
      if (meRes.ok) {
        const meData = (await meRes.json()) as {
          companies?: CompanyMembershipSummary[];
        };
        const list = Array.isArray(meData.companies) ? meData.companies : [];
        setCompanies(list);
        if (!nextCompanyId && list.length > 0) {
          nextCompanyId = list[0].id;
          setActiveCompanyId(nextCompanyId);
        }
      }

      const [rfqRes, pcRes, notifRes] = await Promise.all([
        fetch(`/api/v1/marketplace/requests${nextCompanyId ? `?company_id=${encodeURIComponent(nextCompanyId)}` : ''}`),
        fetch(`/api/v1/marketplace/port-calls${nextCompanyId ? `?company_id=${encodeURIComponent(nextCompanyId)}` : ''}`),
        fetch(`/api/v1/marketplace/notifications${nextCompanyId ? `?company_id=${encodeURIComponent(nextCompanyId)}` : ''}`),
      ]);

      setRecords(rfqRes.ok && pcRes.ok ? 'read' : 'failed');
      if (rfqRes.ok) {
        const d = (await rfqRes.json()) as { requests?: RfqSummary[] };
        setRfqs(Array.isArray(d.requests) ? d.requests : []);
      }
      if (pcRes.ok) {
        const d = (await pcRes.json()) as { port_calls?: PortCallSummary[] };
        setPortCalls(Array.isArray(d.port_calls) ? d.port_calls : []);
      }
      if (notifRes.ok) {
        const d = (await notifRes.json()) as { notifications?: NotificationItem[] };
        setNotifications(Array.isArray(d.notifications) ? d.notifications : []);
      }

      if (nextCompanyId) {
        const [shipRes, setRes, extRes] = await Promise.all([
          fetch(`/api/v1/companies/${encodeURIComponent(nextCompanyId)}/ships`),
          fetch(`/api/v1/inbox/settings?company_id=${encodeURIComponent(nextCompanyId)}`),
          fetch(`/api/v1/inbox/extractions?company_id=${encodeURIComponent(nextCompanyId)}`),
        ]);
        if (shipRes.ok) {
          const sd = (await shipRes.json()) as { ships?: CompanyShipSummary[] };
          const sList = Array.isArray(sd.ships) ? sd.ships : [];
          setShips(sList);
          // A ship of the company before is not one of this company's.
          setFormShipId((id) => (sList.some((s) => s.id === id) ? id : (sList[0]?.id ?? '')));
        }
        if (setRes.ok) {
          const isd = (await setRes.json()) as { settings?: InboxSettingsSummary | null };
          const st = isd.settings ?? null;
          setInboxSettings(st);
          setInboxSlugInput(st?.inbox_slug ?? '');
          setInboxDomainsInput(st?.allowed_sender_domains.join(', ') ?? '');
          setRetainRawInput(st?.retain_encrypted_raw ?? false);
          setConsentBenchInput(st?.consent_anonymised_benchmarks ?? false);
        }
        if (extRes.ok) {
          const ed = (await extRes.json()) as { extractions?: InboxExtractionItem[] };
          setExtractions(Array.isArray(ed.extractions) ? ed.extractions : []);
        }
      }
    } catch {
      setRecords('failed');
    }
  }, [activeCompanyId]);

  useEffect(() => {
    void loadCoverage(coveragePortInput);
  }, [loadCoverage, coveragePortInput]);

  useEffect(() => {
    void refreshWorkspace();
  }, [refreshWorkspace]);

  const inspectRfqOffers = async (rfqId: string) => {
    setSelectedRfqId(rfqId);
    // The offers of the request before are not this one's.
    setSelectedRfqOffers([]);
    setSelectedBenchmark(null);
    setOffersRead(null);
    try {
      const res = await fetch(`/api/v1/marketplace/requests/${encodeURIComponent(rfqId)}`);
      if (!res.ok) {
        setOffersRead(false);
        return;
      }
      const data = (await res.json()) as {
        offers?: OfferSummary[];
        port_cost_benchmark?: PortCostBenchmark;
      };
      setSelectedRfqOffers(Array.isArray(data.offers) ? data.offers : []);
      setSelectedBenchmark(data.port_cost_benchmark ?? null);
      setOffersRead(true);
    } catch {
      setOffersRead(false);
    }
  };

  /** Another company's requests, offers and mail are not this one's. */
  const chooseCompany = (id: string) => {
    setSelectedRfqId(null);
    setOutcome(null);
    setActiveCompanyId(id);
  };

  const settle = (action: MarketAction, data: { ok?: boolean; error?: string; check?: { detail?: string } }) =>
    setOutcome({ action, ok: Boolean(data.ok), code: data.ok ? data.check?.detail || 'OK' : data.error || 'ERR' });

  const handlePublishRfq = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeCompanyId || !formShipId || !canMutate) return;
    setOutcome(null);
    settle('publish', await send('POST', '/api/v1/marketplace/requests', {
      company_id: activeCompanyId,
      ship_id: formShipId,
      unlocode: formPort,
      eta_from_utc: formEtaFrom,
      eta_to_utc: formEtaTo,
      days_alongside: Number(formDays),
      cargo_type: formCargo || null,
      services: formServices,
    }));
    await refreshWorkspace();
    await loadCoverage(coveragePortInput);
  };

  const handleAcceptOffer = async (rfqId: string, offerId: string) => {
    if (!canMutate) return;
    settle('accept', await send('POST', `/api/v1/marketplace/requests/${encodeURIComponent(rfqId)}/accept`, { offer_id: offerId }));
    await refreshWorkspace();
    await inspectRfqOffers(rfqId);
  };

  const handleSaveInbox = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeCompanyId || !canAdmin) return;
    settle('inbox', await send('PUT', '/api/v1/inbox/settings', {
      company_id: activeCompanyId,
      inbox_slug: inboxSlugInput || undefined,
      allowed_sender_domains: inboxDomainsInput.split(/[\s,;]+/).filter(Boolean),
      retain_encrypted_raw: retainRawInput,
      consent_anonymised_benchmarks: consentBenchInput,
    }));
    await refreshWorkspace();
  };

  const [domainCheckBusy, setDomainCheckBusy] = useState<string | null>(null);

  const handleCheckDomainProof = async (domain: string) => {
    if (!activeCompanyId || !canAdmin) return;
    setDomainCheckBusy(domain);
    settle('domain', await send('POST', '/api/v1/inbox/domains/verify', { company_id: activeCompanyId, domain }));
    setDomainCheckBusy(null);
    await refreshWorkspace();
  };

  const handleReviewExtraction = async (extractionId: string, decision: 'accept' | 'reject') => {
    if (!canMutate) return;
    settle('review', await send('POST', `/api/v1/inbox/extractions/${encodeURIComponent(extractionId)}/review`, { decision }));
    await refreshWorkspace();
  };

  const toggleService = (svc: RfqServiceCode) => {
    setFormServices((prev) => (prev.includes(svc) ? prev.filter((x) => x !== svc) : [...prev, svc]));
  };

  return {
    companies, activeCompanyId, chooseCompany, activeCompany, canMutate, canAdmin,
    ships, rfqs, records, portCalls, notifications, prefill, prefillShip,
    selectedRfqId, selectedRfqOffers, offersRead, selectedBenchmark, inspectRfqOffers, handleAcceptOffer,
    formShipId, setFormShipId, formPort, setFormPort, formEtaFrom, setFormEtaFrom, formEtaTo, setFormEtaTo,
    formDays, setFormDays, formCargo, setFormCargo, formServices, toggleService, handlePublishRfq,
    inboxSettings, inboxSlugInput, setInboxSlugInput, inboxDomainsInput, setInboxDomainsInput,
    retainRawInput, setRetainRawInput, consentBenchInput, setConsentBenchInput, handleSaveInbox,
    domainCheckBusy, handleCheckDomainProof, extractions, handleReviewExtraction,
    coveragePortInput, setCoveragePortInput, coverage, loadCoverage, refreshWorkspace, outcome,
  };
}
