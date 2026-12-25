/** The port-call market: ask agents for quotes, weigh their offers, see what a port usually costs and who works there, and let forwarded mail fill in the records. */
import { useEffect, useState, type FormEvent } from 'react';
import { MARKETPLACE_COPY } from '../../components/marketplace/marketplaceCopy';
import { usePortCallMarket, type OfferSummary, type RfqSummary } from '../../components/marketplace/usePortCallMarket';
import { AGENCY_PREFILL_COPY } from '../../domain/marketplace/agencyRequestPrefill';
import { RFQ_SERVICE_CODES, type PortCostBenchmark } from '../../domain/marketplace/daBenchmarkAndVariance';
import { useI18n } from '../../i18n';
import type { SeaPlace } from '../../sea/useSeaHere';
import { HorizonPage, PageField, PageRows, PageSection } from './HorizonPage';
import { MARKET_COPY, MARKET_TABS, type MarketCopy, type MarketTab } from './marketCopy';
import { PortField } from './PortField';
import { useHorizonWords } from './words';

const CURRENCIES = ['EUR', 'USD', 'GBP', 'TRY'] as const;
type Currency = (typeof CURRENCIES)[number];
type Market = ReturnType<typeof usePortCallMarket>;

/** How this reader writes money, days and figures. A figure nobody has counted is unknown, never zero. */
interface Words {
  readonly copy: MarketCopy;
  readonly money: (amount: number, currency: string) => string;
  readonly day: (iso: string) => string;
  readonly time: (iso: string) => string;
  readonly count: (n: number | null | undefined) => string;
}

function useWords(): Words {
  const { intlLocale } = useI18n();
  const copy = useHorizonWords('market', MARKET_COPY);
  const when = (iso: string, shape: Intl.DateTimeFormatOptions) =>
    Number.isFinite(Date.parse(iso)) ? new Date(iso).toLocaleString(intlLocale, { ...shape, timeZone: 'UTC' }) : copy.unknown;
  return {
    copy,
    money: (amount, currency) => `${amount.toLocaleString(intlLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`,
    day: (iso) => when(iso, { day: 'numeric', month: 'long', year: 'numeric' }),
    time: (iso) => `${when(iso, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })} UTC`,
    count: (n) => (typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString(intlLocale) : copy.unknown),
  };
}

export function MarketPage({ unlocode, place, onOpenCompany, onBack }: {
  /** The port of the voyage in hand, if there is one. */
  readonly unlocode: string;
  readonly place: SeaPlace | null;
  readonly onOpenCompany: () => void;
  readonly onBack: () => void;
}) {
  const words = useWords();
  const { copy, money } = words;
  const market = usePortCallMarket(unlocode);
  const [tab, setTab] = useState<MarketTab>('ask');
  const [portName, setPortName] = useState<string | null>(null);
  const [currency, setCurrency] = useState<Currency>('EUR');
  const { prefill, coverage, records, activeCompany, companies, refreshWorkspace, loadCoverage } = market;
  useEffect(() => {
    if (prefill) setTab('ask');
  }, [prefill]);

  // One port for the whole page: what is asked for, what it costs and who works there.
  const port = market.formPort;
  const named = portName ?? port;
  const setPort = (code: string, name: string | null) => {
    market.setFormPort(code);
    market.setCoveragePortInput(code);
    setPortName(name);
  };
  const costs = useUsualCosts(tab === 'costs' ? port : '', currency);
  const median = costs?.status === 'ready' ? costs.median_total : null;

  const open = market.rfqs.filter((r) => r.owner_company_id === activeCompany?.id && r.status === 'open').length;
  const waiting = market.extractions.filter((x) => x.status === 'pending').length;
  const own = tab === 'requests' || tab === 'mail';
  const title =
    own && !activeCompany ? (records === 'reading' ? copy.reading : records === 'failed' ? copy.unread : copy.account)
    : tab === 'ask' ? copy.ask
    : tab === 'requests' ? (records === 'failed' ? copy.unread : open > 0 ? copy.yours(open) : records === 'reading' ? copy.reading : copy.none)
    : tab === 'mail' ? (waiting > 0 ? copy.waiting(waiting) : copy.forward)
    : !port ? copy.whichPort
    : tab === 'costs' ? (median !== null && costs ? copy.costs(named, money(median, costs.currency)) : copy.tooFew)
    : typeof coverage?.agents_total === 'number' ? copy.agents(named, coverage.agents_total)
    : copy.uncounted(named);
  const lead =
    tab === 'ask' ? copy.askLead
    : tab === 'costs' ? copy.costsLead
    : tab === 'coverage' ? copy.coverageLead
    : records === 'failed' ? copy.unreadLead
    : tab === 'requests' ? copy.requestsLead
    : copy.mailLead;

  const portField = (testId: string, error?: string | null) => (
    <PortField key={prefill?.unlocode ?? tab} name={copy.port} hint={copy.portHint} code={portName ? `${portName} (${port})` : port} error={error} testId={testId} onCode={setPort} />
  );

  return (
    <HorizonPage testId="market-page" screen="marketplace" title={title} place={place} onBack={onBack} lead={<p>{lead}</p>}>
      <div className="hp-tabs" role="group" aria-label={title}>
        {MARKET_TABS.map((t) => (
          <button key={t} type="button" data-testid={`market-tab-${t}`} aria-pressed={t === tab} onClick={() => setTab(t)}>{copy.tabs[t]}</button>
        ))}
      </div>

      {tab !== 'costs' && tab !== 'coverage' && <Outcome market={market} copy={copy} />}
      {tab === 'ask' && <Ask market={market} words={words} portField={portField} onOpenCompany={onOpenCompany} />}
      {own && !activeCompany && records !== 'reading' && <SignIn copy={copy} onOpenCompany={onOpenCompany} />}
      {tab === 'requests' && activeCompany && <Requests market={market} words={words} />}
      {tab === 'costs' && (
        <PageSection title={copy.tabs.costs} note={copy.samplesNote} testId="market-costs">
          <div className="hp-form">
            {portField('market-costs-port')}
            <PageField name={copy.currency}>
              <select data-testid="market-costs-currency" value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
                {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </PageField>
          </div>
          {port && <UsualCosts costs={costs} words={words} />}
        </PageSection>
      )}
      {tab === 'coverage' && (
        <PageSection title={copy.tabs.coverage} note={copy.verifiedNote} testId="market-coverage">
          <div className="hp-form">{portField('market-coverage-port')}</div>
          {port && <Coverage market={market} words={words} />}
        </PageSection>
      )}
      {tab === 'mail' && activeCompany && <Mail market={market} words={words} />}

      {(companies.length > 1 || (activeCompany && !market.canMutate)) && tab !== 'costs' && tab !== 'coverage' && (
        <PageSection title={copy.company} note={activeCompany && !market.canMutate ? copy.viewer : null} testId="market-company">
          <PageField name={copy.company}>
            <select data-testid="marketplace-company-select" value={market.activeCompanyId} onChange={(e) => market.chooseCompany(e.target.value)}>
              {companies.map((c) => <option key={c.id} value={c.id}>{`${c.legal_name}, ${copy.roles[c.role]}`}</option>)}
            </select>
          </PageField>
        </PageSection>
      )}
      <button type="button" className="hp-word" data-testid="marketplace-refresh-btn" onClick={() => { void refreshWorkspace(); void loadCoverage(port); }}>{copy.refresh}</button>
    </HorizonPage>
  );
}

/** What the server made of the last thing asked of it. */
function Outcome({ market: { outcome }, copy }: { readonly market: Market; readonly copy: MarketCopy }) {
  if (!outcome) return null;
  const text = outcome.ok ? copy.done[outcome.action] : (copy.reasons[outcome.code] ?? copy.failed(outcome.code));
  return <p role={outcome.ok ? 'status' : 'alert'} className={outcome.ok ? undefined : 'hp-late'} data-testid="market-outcome">{text}</p>;
}

const SignIn = ({ copy, onOpenCompany }: { readonly copy: MarketCopy; readonly onOpenCompany: () => void }) => (
  <PageSection title={copy.account} testId="market-sign-in">
    <p>{copy.signIn}</p>
    <button type="button" className="hp-act" data-testid="market-open-company" onClick={onOpenCompany}>{copy.openCompany}</button>
  </PageSection>
);

/** The field holds the time as the browser writes it; the server is told it is UTC. */
const toUtc = (typed: string) => (typed ? `${typed}:00Z` : '');
const fromUtc = (iso: string) => iso.slice(0, 16);

function Ask({ market, words: { copy }, portField, onOpenCompany }: {
  readonly market: Market;
  readonly words: Words;
  readonly portField: (testId: string, error?: string | null) => React.ReactNode;
  readonly onOpenCompany: () => void;
}) {
  const { locale } = useI18n();
  const services = (MARKETPLACE_COPY[locale] ?? MARKETPLACE_COPY.en).serviceLabels;
  const handed = AGENCY_PREFILL_COPY[locale] ?? AGENCY_PREFILL_COPY.en;
  const [asked, setAsked] = useState(false);
  const { activeCompany, canMutate, records, ships, prefill, prefillShip } = market;
  const publish = (e: FormEvent) => {
    e.preventDefault();
    setAsked(true);
    if (market.formPort) void market.handlePublishRfq(e);
  };
  return (
    <form data-testid="marketplace-rfq-form" onSubmit={publish}>
      <PageSection
        title={copy.tabs.ask}
        note={prefill ? <span data-testid="marketplace-prefill-banner">{handed.banner}{prefill.shipImo && activeCompany && !prefillShip ? ` ${handed.shipNotInCompany}` : ''}</span> : null}
      >
        <div className="hp-form">
          {portField('market-port', asked && !market.formPort ? copy.portWrong : null)}
          {activeCompany && ships.length > 0 && (
            <PageField name={copy.ship}>
              <select data-testid="market-ship" value={market.formShipId} onChange={(e) => market.setFormShipId(e.target.value)}>
                {ships.map((s) => <option key={s.id} value={s.id}>{`${s.name} (IMO ${s.imo})`}</option>)}
              </select>
            </PageField>
          )}
          <PageField name={copy.from}>
            <input type="datetime-local" required data-testid="market-from" value={fromUtc(market.formEtaFrom)} onChange={(e) => market.setFormEtaFrom(toUtc(e.target.value))} />
          </PageField>
          <PageField name={copy.to}>
            <input type="datetime-local" required data-testid="market-to" value={fromUtc(market.formEtaTo)} onChange={(e) => market.setFormEtaTo(toUtc(e.target.value))} />
          </PageField>
          <PageField name={copy.days}>
            <input type="number" inputMode="decimal" required min="0.5" max="120" step="0.5" data-testid="market-days" value={market.formDays} onChange={(e) => market.setFormDays(e.target.value)} />
          </PageField>
          <PageField name={copy.cargo}>
            <input type="text" data-testid="market-cargo" placeholder={copy.cargoHint} value={market.formCargo} onChange={(e) => market.setFormCargo(e.target.value)} />
          </PageField>
        </div>
      </PageSection>
      <PageSection title={copy.needs} note={copy.publishNote}>
        <div className="hp-chips" role="group" aria-label={copy.needs}>
          {RFQ_SERVICE_CODES.map((s) => (
            <button key={s} type="button" data-testid={`market-service-${s}`} aria-pressed={market.formServices.includes(s)} onClick={() => market.toggleService(s)}>{services[s]}</button>
          ))}
        </div>
        {activeCompany && canMutate && ships.length > 0 ? (
          <button type="submit" className="hp-act" data-testid="marketplace-publish-rfq-btn">{copy.publish}</button>
        ) : activeCompany && canMutate ? (
          <p>{copy.noShip}</p>
        ) : activeCompany ? (
          <p>{copy.viewer}</p>
        ) : records === 'reading' ? null : (
          <>
            <p>{copy.signIn}</p>
            <button type="button" className="hp-act" data-testid="market-open-company" onClick={onOpenCompany}>{copy.openCompany}</button>
          </>
        )}
      </PageSection>
    </form>
  );
}

function Requests({ market, words }: { readonly market: Market; readonly words: Words }) {
  const { copy, money } = words;
  const { rfqs, activeCompany, portCalls, notifications, records } = market;
  const mine = rfqs.filter((r) => r.owner_company_id === activeCompany?.id);
  const others = rfqs.filter((r) => r.owner_company_id !== activeCompany?.id);
  const list = (all: readonly RfqSummary[]) => (
    <ul className="hp-list">
      {all.map((r) => <Request key={r.id} request={r} mine={r.owner_company_id === activeCompany?.id} market={market} words={words} />)}
    </ul>
  );
  if (records !== 'read') return null;
  return (
    <>
      <PageSection title={copy.requests} testId="market-requests">{mine.length > 0 ? list(mine) : <p>{copy.none}.</p>}</PageSection>
      {others.length > 0 && <PageSection title={copy.others} testId="market-others">{list(others)}</PageSection>}
      <PageSection title={copy.calls} testId="market-calls">
        {portCalls.length === 0 ? <p>{copy.noCalls}</p> : (
          <PageRows
            rows={portCalls.map((c) => {
              const last = c.final_da_total !== null;
              const amount = last ? c.final_da_total : c.proforma_total;
              const unit = (last ? c.final_da_currency : c.proforma_currency) ?? '';
              return {
                name: `${c.vessel_name}, ${c.terminal_name ?? c.unlocode}`,
                value: amount === null ? copy.unknown : money(amount, unit),
                note: amount === null ? null : [last ? copy.final : copy.proforma, last && c.final_da_variance && copy.difference(money(c.final_da_variance.delta_amount, unit))].filter(Boolean).join(', '),
              };
            })}
          />
        )}
      </PageSection>
      <PageSection title={copy.notices} testId="market-notices">
        {notifications.length === 0 ? <p>{copy.noNotices}</p> : (
          <ul className="hp-list">
            {notifications.slice(0, 6).map((n) => <li key={n.id}>{n.title}<small>{n.body}</small></li>)}
          </ul>
        )}
      </PageSection>
    </>
  );
}

function Request({ request: r, mine, market, words }: { readonly request: RfqSummary; readonly mine: boolean; readonly market: Market; readonly words: Words }) {
  const { locale } = useI18n();
  const { copy, money, day, time } = words;
  const [chosen, setChosen] = useState<string | null>(null);
  const { selectedRfqId, selectedRfqOffers: offers, offersRead, selectedBenchmark: usual } = market;
  const opened = selectedRfqId === r.id;
  const papers = r.flagged_missing_certificates.map((c) => (locale === 'tr' ? c.title_tr : c.title_en));
  const who = (o: OfferSummary) => o.agent_entity_name ?? o.agent_company_name ?? o.agent_entity_id;
  return (
    <li data-testid={`marketplace-rfq-${r.id}`} data-urgent={(r.status === 'open' && papers.length > 0) || undefined}>
      {`${r.vessel_name}, ${r.unlocode}`}
      <small>{`${time(r.eta_from_utc)} – ${time(r.eta_to_utc)}, ${copy.states[r.status]}`}</small>
      {papers.length > 0 && <small>{`${copy.papers} ${papers.join(', ')}`}</small>}
      <button type="button" className="hp-word" data-testid={`market-offers-${r.id}`} aria-expanded={opened} onClick={() => { setChosen(null); void market.inspectRfqOffers(r.id); }}>
        {typeof r.offer_count === 'number' ? copy.offers(r.offer_count) : copy.tabs.requests}
      </button>
      {opened && offersRead === false && <p role="alert">{copy.offersUnread}</p>}
      {opened && offersRead && (
        <div data-testid="market-offers">
          {usual && (
            <PageRows rows={[{
              name: copy.benchmark,
              value: usual.median_total === null ? copy.unknown : money(usual.median_total, usual.currency),
              note: `${copy.samples}: ${usual.sample_count} / ${usual.min_samples_required}`,
            }]} />
          )}
          {offers.length === 0 && <p>{copy.noOffers}</p>}
          {offers.map((o) => (
            <div key={o.id} data-testid={`market-offer-${o.id}`}>
              <PageRows rows={[{ name: who(o), value: money(o.total_amount, o.currency), note: copy.validUntil(day(o.valid_until_utc)) }]} />
              <Lines offer={o} money={money} />
              {o.notes && <small>{o.notes}</small>}
              {mine && market.canMutate && r.status === 'open' && o.status === 'submitted' && (chosen === o.id ? (
                <>
                  <small>{copy.acceptNote}</small>
                  <button type="button" className="hp-act" data-testid={`market-accept-${o.id}`} onClick={() => void market.handleAcceptOffer(r.id, o.id)}>{copy.accept(who(o))}</button>
                </>
              ) : (
                <button type="button" className="hp-word" data-testid={`market-choose-${o.id}`} onClick={() => setChosen(o.id)}>{copy.choose}</button>
              ))}
            </div>
          ))}
        </div>
      )}
    </li>
  );
}

function Lines({ offer, money }: { readonly offer: OfferSummary; readonly money: Words['money'] }) {
  const { locale } = useI18n();
  const labels = (MARKETPLACE_COPY[locale] ?? MARKETPLACE_COPY.en).lineLabels;
  return <small>{offer.lines.map((l) => `${labels[l.line_code] ?? l.line_code} ${money(l.amount, l.currency)}`).join(', ')}</small>;
}

/** What calls at a port have cost, from the accounts companies agreed to share; null when it could not be read. */
function useUsualCosts(unlocode: string, currency: Currency): PortCostBenchmark | null {
  const [costs, setCosts] = useState<PortCostBenchmark | null>(null);
  useEffect(() => {
    setCosts(null);
    if (!unlocode) return;
    const stop = new AbortController();
    void fetch(`/api/v1/marketplace/benchmarks?unlocode=${encodeURIComponent(unlocode)}&currency=${currency}`, { signal: stop.signal })
      .then(async (res) => {
        const data = (await res.json()) as { ok?: boolean; db_bound?: boolean; benchmark?: PortCostBenchmark };
        // Without its store the server counts nothing, and says zero.
        if (data.ok && data.db_bound && data.benchmark) setCosts(data.benchmark);
      })
      .catch(() => undefined);
    return () => stop.abort();
  }, [unlocode, currency]);
  return costs;
}

function UsualCosts({ costs, words: { copy, money } }: { readonly costs: PortCostBenchmark | null; readonly words: Words }) {
  const { locale } = useI18n();
  const labels = (MARKETPLACE_COPY[locale] ?? MARKETPLACE_COPY.en).lineLabels;
  const ready = costs?.status === 'ready' ? costs : null;
  const amount = (n: number | null | undefined) => (typeof n === 'number' && ready ? money(n, ready.currency) : copy.unknown);
  return (
    <PageRows
      rows={[
        { name: copy.median, value: amount(ready?.median_total) },
        ...(ready && ready.p25_total !== null && ready.p75_total !== null ? [{ name: copy.middleHalf, value: `${amount(ready.p25_total)} – ${amount(ready.p75_total)}` }] : []),
        ...Object.entries(ready?.line_medians ?? {}).map(([line, n]) => ({ name: labels[line as keyof typeof labels] ?? line, value: amount(n) })),
        { name: copy.samples, value: costs ? `${costs.sample_count} / ${costs.min_samples_required}` : copy.unknown },
      ]}
    />
  );
}

function Coverage({ market: { coverage: c }, words: { copy, count } }: { readonly market: Market; readonly words: Words }) {
  const both = typeof c?.tugs_identified === 'number' && typeof c.pilots_identified === 'number' ? c.tugs_identified + c.pilots_identified : null;
  return (
    <PageRows
      rows={[
        { name: copy.verified, value: typeof c?.agents_verified === 'number' && typeof c.agents_total === 'number' ? `${count(c.agents_verified)} / ${count(c.agents_total)}` : copy.unknown },
        { name: copy.tugs, value: count(both) },
        { name: copy.authorities, value: count(c?.authorities_listed) },
        { name: copy.lineup, value: !c?.lineup_coverage ? copy.unknown : c.lineup_coverage.has_active_feed ? copy.lineupOn : copy.lineupOff },
        { name: copy.owners, value: count(c?.active_owners) },
        { name: copy.open, value: count(c?.open_rfqs) },
        { name: copy.samples, value: typeof c?.consented_da_samples === 'number' ? `${count(c.consented_da_samples)} / ${count(c.benchmark_min_samples)}` : copy.unknown, note: copy.samplesNote },
      ]}
    />
  );
}

function Mail({ market, words: { copy, time } }: { readonly market: Market; readonly words: Words }) {
  const { locale } = useI18n();
  const hub = MARKETPLACE_COPY[locale] ?? MARKETPLACE_COPY.en;
  const { inboxSettings: inbox, extractions, canAdmin, canMutate } = market;
  const proofs = inbox?.domain_proofs ?? [];
  const waiting = extractions.some((x) => x.status === 'pending');
  const keep = [
    { id: 'retain', words: copy.retain, on: market.retainRawInput, set: market.setRetainRawInput },
    { id: 'consent', words: copy.consent, on: market.consentBenchInput, set: market.setConsentBenchInput },
  ];
  return (
    <>
      <PageSection title={copy.awaiting} testId="market-letters">
        {extractions.length === 0 ? <p>{copy.noMail}</p> : (
          <ul className="hp-list">
            {extractions.map((x) => (
              <li key={x.id} data-testid={`inbox-extraction-${x.id}`}>
                {`${x.extracted.vessel_name ?? copy.unknown}, ${x.extracted.port_name ?? x.extracted.unlocode ?? copy.unknown}`}
                <small>{[x.doc_kind, x.subject, x.raw_encrypted_retained ? copy.sealed : copy.deleted, x.status === 'accepted' ? copy.confirmed : x.status === 'rejected' && copy.rejected].filter(Boolean).join(', ')}</small>
                <small>{x.source_snippet}</small>
                {x.status === 'pending' && canMutate && (
                  <div className="hp-row">
                    <button type="button" className="hp-word" data-testid={`market-approve-${x.id}`} onClick={() => void market.handleReviewExtraction(x.id, 'accept')}>{copy.confirm}</button>
                    <button type="button" className="hp-word" data-testid={`market-reject-${x.id}`} onClick={() => void market.handleReviewExtraction(x.id, 'reject')}>{copy.reject}</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </PageSection>
      <PageSection title={copy.forward} note={canAdmin ? null : copy.adminOnly} testId="market-forwarding">
        <form data-testid="inbox-settings-form" onSubmit={(e) => void market.handleSaveInbox(e)}>
          {inbox && <PageRows rows={[{ name: copy.address, value: inbox.inbox_address }]} />}
          <div className="hp-form">
            <PageField name={copy.slug}>
              <input type="text" autoComplete="off" autoCapitalize="none" data-testid="market-slug" disabled={!canAdmin} value={market.inboxSlugInput} onChange={(e) => market.setInboxSlugInput(e.target.value)} />
            </PageField>
            <PageField name={copy.domains}>
              <input type="text" autoComplete="off" autoCapitalize="none" data-testid="market-domains" disabled={!canAdmin} placeholder={hub.inboxDomainsPlaceholder} value={market.inboxDomainsInput} onChange={(e) => market.setInboxDomainsInput(e.target.value)} />
            </PageField>
          </div>
          {keep.map((k) => (
            <label key={k.id} className="hp-switch">
              <span>{k.words[0]}<small>{k.words[1]}</small></span>
              <input type="checkbox" role="switch" data-testid={`market-${k.id}`} disabled={!canAdmin} checked={k.on} onChange={(e) => k.set(e.target.checked)} />
            </label>
          ))}
          {/* A waiting letter is the decision of this page until there is none. */}
          {canAdmin && <button type="submit" className={waiting ? 'hp-word' : 'hp-act'} data-testid="inbox-save-settings-btn">{copy.save}</button>}
        </form>
      </PageSection>
      {proofs.length > 0 && (
        <PageSection title={copy.proof} note={copy.proofNote} testId="inbox-domain-proofs">
          <ul className="hp-list">
            {proofs.map((p) => (
              <li key={p.domain} data-testid={`inbox-domain-proof-${p.domain}`} data-verified={String(p.verified)} data-urgent={!p.verified || undefined}>
                {`${p.domain}: ${p.verified ? copy.proven : copy.unproven}`}
                <small className="hp-code">{`TXT ${p.txt_record_names.join(', ')}`}</small>
                <small className="hp-code">{p.txt_record_value}</small>
                {p.last_checked_utc && <small>{copy.checked(time(p.last_checked_utc))}</small>}
                {canAdmin && (
                  <button type="button" className="hp-word" data-testid={`inbox-domain-proof-check-${p.domain}`} disabled={market.domainCheckBusy !== null} onClick={() => void market.handleCheckDomainProof(p.domain)}>{copy.check}</button>
                )}
              </li>
            ))}
          </ul>
        </PageSection>
      )}
      <PageSection title={copy.privacy} testId="inbox-privacy-notice"><p>{copy.privacyNote}</p></PageSection>
    </>
  );
}
