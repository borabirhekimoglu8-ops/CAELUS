/** Who works at a port, how an agency scores, the statement of facts, and native port/authority tools M31–M40 (K5.08). */
import { useCallback, useId, useLayoutEffect, useMemo, useState } from 'react';
import { ACCREDITATION_OPTIONS, SERVICE_OPTIONS, useAgencyDirectory } from '../../components/agency/useAgencyDirectory';
import { useAgencyScorecard } from '../../components/agency/useAgencyScorecard';
import { SOF_EVENT_CODES, useSof } from '../../components/agency/useSof';
import { TelemetryNumber } from '../../components/motion/TelemetryNumber';
import { isOptimizationUnconfigured } from '../../core/deterministicQuadEngine';
import { isBrowserVaultMode, isMappedSource, isOfficialRegisterSource, type BimcoSofRecord, type GlobalAgencyRecord } from '../../data/globalAgencySofClient';
import { getPortByUnlocode } from '../../data/portsRegistry';
import { escapeHtml } from '../../exports/boardPackFormat';
import { printSheet } from '../../exports/printSheet';
import { useI18n } from '../../i18n';
import { getModulesForSlot } from '../../modules/registry';
import { ModuleCardLook, type VisionCardSpec, type VisionModulesContextData } from '../../modules/types';
import type { SeaPlace } from '../../sea/useSeaHere';
import { AGENTS_COPY, type AgentsCopy } from './agentsCopy';
import { GAUGES_COPY, type GaugesCopy } from './gaugesCopy';
import { useHorizonWords } from './words';
import { HorizonPage, PageField, PageRows, PageSection, type PageRow } from './HorizonPage';
import { StepsPicture } from './Picture';
import { PortField } from './PortField';

type Tab = 'who' | 'score' | 'facts' | 'tools';

interface Words {
  readonly title: string;
  readonly lead: string;
}

const isWeb = (url: string) => /^https?:\/\//.test(url);

const EMPTY_VISION_CTX: VisionModulesContextData = {
  route: null,
  vessel: null,
  allVessels: [],
  evalBundle: null,
  commercial: null,
  maintenance: null,
  avgTicketFareEur: 38,
  expectedLoadFactorPct: 68,
  fuelPriceEurPerTon: 815,
  windSpeedKnots: null,
  waveHeightMeters: null,
  visibilityNm: null,
  planLocked: false,
  onTogglePlanLock: () => {},
  scenarioName: 'CORRIDOR-PLAN-2026',
  onChangeScenarioName: () => {},
  decisionNotes: [],
  onAddDecisionNote: () => {},
  activeRole: 'compliance',
  onChangeRole: () => {},
  onOpenVoiceLog: () => {},
  onPrintAuthorityRedacted: () => {
    if (typeof window !== 'undefined') window.print();
  },
  onShowProvenance: () => {},
  onNotifySuccess: () => {},
  calmNotice: null,
};

function questionOfTool(id: string, g: GaugesCopy, fallback: string): string {
  if (id === 'M05') return g.questions.passenger[4] ?? fallback;
  const num = Number(id.slice(1));
  if (Number.isFinite(num) && num >= 31 && num <= 40) {
    return g.questions.port[num - 31] ?? fallback;
  }
  return fallback;
}

export function AgentsPage({ place, port, imo, ctx, onPort, onChooseRoute, onBack }: {
  readonly place: SeaPlace | null;
  readonly port: { readonly unlocode: string; readonly name: string } | null;
  readonly imo: string;
  /** Operational slot context for native agency & authority tools (`M31–M40`). */
  readonly ctx?: VisionModulesContextData;
  /** Opens the port's own page: its water, papers and weather. */
  readonly onPort: () => void;
  /** Leads to route & vessel selection when a port-call calculation waits for them. */
  readonly onChooseRoute?: () => void;
  readonly onBack: () => void;
}) {
  const { t, tEnum, tCode, locale, fmtNum, fmtUtc, fmtDuration } = useI18n();
  const copy = useHorizonWords('agents', AGENTS_COPY);
  const gaugesCopy = useHorizonWords('gauges', GAUGES_COPY);
  const resolvedCtx = ctx ?? EMPTY_VISION_CTX;
  const [tab, setTab] = useState<Tab>('who');
  const [agency, setAgency] = useState<GlobalAgencyRecord | null>(null);
  const [portName, setPortName] = useState(port?.name ?? null);
  const who = useAgencyDirectory(port?.unlocode ?? '');
  const card = useAgencyScorecard(agency);
  const sof = useSof({ initialUnlocode: port?.unlocode, initialVesselImo: imo, selectedAgencyId: agency?.agency_id });

  const slotModules = useMemo(() => getModulesForSlot('ports_authorities', resolvedCtx.activeRole, true), [resolvedCtx.activeRole]);
  const [toolReady, setToolReady] = useState<Readonly<Record<string, boolean>>>({});
  const reportTool = useCallback((id: string, is: boolean) => setToolReady((all) => (all[id] === is ? all : { ...all, [id]: is })), []);
  const waitingTools = slotModules.filter((m) => toolReady[m.id] === false).length;

  const activePortDepthM = useMemo(() => {
    const code = who.unlocode || port?.unlocode || '';
    const reg = code ? getPortByUnlocode(code) : undefined;
    return reg?.maxDepthMeters ?? null;
  }, [who.unlocode, port?.unlocode]);

  const voyageUnconfigured = Boolean(
    !resolvedCtx.route ||
    !resolvedCtx.evalBundle ||
    isOptimizationUnconfigured(resolvedCtx.evalBundle.optimization)
  );
  const shipPaxUnknown = !(resolvedCtx.vessel && resolvedCtx.vessel.paxCapacity > 0);
  const shipMeasuresUnknown = !(resolvedCtx.vessel && resolvedCtx.vessel.loaMeters > 0);

  const toolLook = useCallback(
    (spec: VisionCardSpec, onWhy: () => void) => (
      <AgencyToolRow
        card={spec}
        copy={copy}
        question={questionOfTool(spec.id, gaugesCopy, spec.title)}
        voyageUnconfigured={voyageUnconfigured}
        shipPaxUnknown={shipPaxUnknown}
        shipMeasuresUnknown={shipMeasuresUnknown}
        fallbackPortDepthM={activePortDepthM}
        onWhy={onWhy}
        onReady={reportTool}
      />
    ),
    [copy, locale, voyageUnconfigured, shipPaxUnknown, shipMeasuresUnknown, activePortDepthM, reportTool]
  );

  const sourceOf = (a: GlobalAgencyRecord) =>
    !a.registry_sources?.length ? null : isMappedSource(a.registry_sources) ? t('agency.srcOsm') : isOfficialRegisterSource(a.registry_sources) ? t('agency.srcRegistry') : t('agency.srcGleif');
  const whole = card.scorecard?.composite_score ?? null;
  const where = portName ?? (who.unlocode || who.country);
  const unread = who.status === 'OFFLINE' || who.status === 'VALIDATION_ERROR';

  const words: Record<Tab, () => Words> = {
    who: () =>
      who.needPort || !where ? { title: copy.ask, lead: copy.askLead }
      : who.loading ? { title: copy.reading, lead: '' }
      : unread ? { title: copy.unread, lead: copy.unreadLead }
      : who.agencies.length === 0 ? { title: copy.none(where), lead: copy.noneLead }
      : { title: copy.found(where, fmtNum(who.totalCount, { maximumFractionDigits: 0 })), lead: copy.foundLead },
    score: () =>
      !agency ? { title: copy.score.which, lead: t('agency.scorecardSelectPrompt') }
      : whole === null ? { title: copy.score.bare(agency.legal_name), lead: copy.score.bareLead }
      : { title: copy.score.of(agency.legal_name, fmtNum(whole, { maximumFractionDigits: 1 })), lead: copy.score.lead },
    facts: () =>
      !sof.activeSof || !sof.summary ? { title: copy.facts.ask, lead: copy.facts.askLead }
      : sof.summary.netLaytimeMinutes === null ? { title: copy.facts.open, lead: copy.facts.openLead }
      : { title: copy.facts.net(fmtDuration(sof.summary.netLaytimeMinutes)), lead: copy.facts.lead(fmtDuration(sof.summary.totalTurnaroundMinutes), fmtDuration(sof.summary.deductibleDelayMinutes)) },
    tools: () => ({
      title: copy.tools.title,
      lead: waitingTools === 0 ? copy.tools.allReady : copy.tools.waiting(waitingTools, slotModules.length),
    }),
  };
  const { title, lead } = words[tab]();

  /** What a register knows of an agency; a line it does not hold is left out. */
  const known = (a: GlobalAgencyRecord): PageRow[] =>
    [
      [t('agency.addressLabel'), a.physical_address],
      [t('agency.colContact'), [a.ops_email, a.ops_phone_24_7].filter(Boolean).join(', ')],
      [t('agency.colPorts'), a.port_coverage.map((p) => p.unlocode).join(', ')],
      [t('agency.colAccreditations'), a.accreditations.map((c) => tEnum('accreditation', c)).join(', ')],
      [t('agency.colHqUnlocode'), a.headquarters_unlocode],
      [t('agency.colCountry'), a.iso_country_code],
      [t('agency.colImoCompany'), a.imo_company_number],
      [t('agency.leiLabel'), a.lei_code],
      [t('agency.registryStatusLabel'), a.legal_status],
      [t('agency.foundedLabel'), a.founded_year ? String(a.founded_year) : null],
      [t('agency.verifiedAt'), fmtUtc(a.verified_at_utc)],
      [copy.seal, a.sha256_provenance.slice(0, 12)],
    ].flatMap(([name, value]) => (value ? [{ name: name!, value }] : []));
  const source = (a: GlobalAgencyRecord) => isWeb(a.source_url) && <a className="hp-word" href={a.source_url} target="_blank" rel="noreferrer">{t('agency.verifiedSource')}</a>;

  const about = (s: BimcoSofRecord): PageRow[] => [
    { name: t('sof.fieldVesselImo'), value: s.vessel_imo },
    { name: t('sof.fieldPort'), value: s.unlocode },
    { name: t('sof.fieldVoyage'), value: s.voyage_number ?? '—' },
    { name: t('sof.fieldBerth'), value: s.berth_or_terminal ?? '—' },
    { name: t('sof.fieldNor'), value: fmtUtc(s.nor_tendered_utc) },
    { name: t('sof.fieldAllFast'), value: fmtUtc(s.all_fast_utc) },
    { name: t('sof.fieldAtd'), value: fmtUtc(s.atd_utc) },
    { name: t('sof.fieldSeal'), value: s.sha256_seal.slice(0, 12) },
  ];
  const print = () => {
    if (!sof.activeSof || !sof.summary) return;
    const line = (cells: readonly string[], tag = 'td') => `<tr>${cells.map((c) => `<${tag}>${escapeHtml(c)}</${tag}>`).join('')}</tr>`;
    const sums: [string, string][] = [
      [t('sof.summaryTurnaround'), fmtDuration(sof.summary.totalTurnaroundMinutes)],
      [t('sof.summaryDeductible'), fmtDuration(sof.summary.deductibleDelayMinutes)],
      [t('sof.summaryNetLaytime'), fmtDuration(sof.summary.netLaytimeMinutes)],
    ];
    printSheet(`<!doctype html><html lang="${locale}"><meta charset="utf-8"><title>SOF</title>
<style>@page{size:A4;margin:16mm}body{font:12pt sans-serif;color:#0f172a;background:#fff}h1{font-size:17pt;font-weight:500}table{width:100%;border-collapse:collapse;margin:0 0 18pt}td,th{padding:5pt 8pt 5pt 0;border-bottom:1px solid #cbd5e1;text-align:left;font-weight:400}th{color:#475569}</style>
<h1>${escapeHtml(t('sof.title'))}</h1>
<table>${about(sof.activeSof).map((r) => line([r.name, String(r.value)])).join('')}${sums.map((r) => line(r)).join('')}</table>
<table>${line([t('sof.colTimestamp'), t('sof.colEvent'), t('sof.colDuration'), t('sof.colDeductible'), t('sof.colRecordedBy')], 'th')}${sof.activeSof.events
      .map((e) => line([fmtUtc(e.timestamp_utc), tEnum('sofEvent', e.event_code), fmtDuration(e.duration_minutes), e.is_deductible ? t('sof.deductibleYes') : t('sof.deductibleNo'), e.recorded_by ?? '—']))
      .join('')}</table></html>`);
  };

  return (
    <HorizonPage
      testId="agents-page"
      screen="port_agents"
      title={title}
      lead={
        <>
          {lead && <p data-testid="agents-lead">{lead}</p>}
          {tab === 'tools' && (!resolvedCtx.route || !resolvedCtx.vessel) && onChooseRoute && (
            <button type="button" className="hp-act" data-testid="agents-tools-choose-route" onClick={onChooseRoute}>
              {copy.tools.chooseRoute}
            </button>
          )}
        </>
      }
      place={place}
      onBack={onBack}
    >
      <div className="hp-tabs" role="tablist" aria-label={t('agency.hubTitle')}>
        {(['who', 'score', 'facts', 'tools'] as const).map((id) => (
          <button key={id} type="button" role="tab" data-testid={`agents-tab-${id}`} aria-selected={tab === id} onClick={() => setTab(id)}>{copy.tabs[id]}</button>
        ))}
      </div>

      {tab === 'who' && (
        <>
          <PageSection title={copy.port}>
            <div className="hp-form">
              <PortField
                name={copy.port} hint={copy.portHint} code={port ? `${port.name} (${port.unlocode})` : ''} testId="agents-port"
                onCode={(code, name) => {
                  who.setUnlocode(code);
                  setPortName(name);
                }}
              />
              <PageField name={t('agency.filterSearch')}><input type="search" data-testid="agency-filter-search" value={who.searchQuery} onChange={(e) => who.setSearchQuery(e.target.value)} /></PageField>
            </div>
            <details>
              <summary className="hp-word" data-testid="agents-narrow">{copy.narrow}</summary>
              <div className="hp-form">
                <PageField name={t('agency.filterCountry')}><input data-testid="agency-filter-country" maxLength={2} autoCapitalize="characters" value={who.country} onChange={(e) => who.setCountry(e.target.value.toUpperCase().slice(0, 2))} /></PageField>
                <PageField name={t('agency.filterAccreditation')}>
                  <select data-testid="agency-filter-accreditation" value={who.accreditation} onChange={(e) => who.setAccreditation(e.target.value)}>
                    <option value="">{t('agency.filterAll')}</option>
                    {ACCREDITATION_OPTIONS.map((c) => <option key={c} value={c}>{tEnum('accreditation', c)}</option>)}
                  </select>
                </PageField>
                <PageField name={t('agency.filterService')}>
                  <select data-testid="agency-filter-service" value={who.service} onChange={(e) => who.setService(e.target.value)}>
                    <option value="">{t('agency.filterAll')}</option>
                    {SERVICE_OPTIONS.map((c) => <option key={c} value={c}>{tEnum('service', c)}</option>)}
                  </select>
                </PageField>
              </div>
            </details>
            <div className="hp-row">
              <button type="button" className="hp-word" disabled={who.loading} onClick={() => void who.loadAgencies({ bypassEtag: true })}>{copy.again}</button>
              <button type="button" className="hp-word" data-testid="agents-port-page" onClick={onPort}>{copy.portPage}</button>
              {(who.unlocode.startsWith('TR') || who.country === 'TR') && <a className="hp-word" href="https://acente.uab.gov.tr" target="_blank" rel="noreferrer" data-testid="agency-tr-registry-link">{t('agency.trRegistryLink')}</a>}
            </div>
          </PageSection>
          {who.agencies.length > 0 && (
            <PageSection title={copy.tabs.who}>
              <ol className="hp-list" data-testid="agents-list">
                {who.agencies.map((a) => (
                  <li key={a.agency_id}>
                    <h3>{a.legal_name}</h3>
                    <p>{[sourceOf(a), typeof a.distance_km === 'number' && copy.km(fmtNum(a.distance_km, { maximumFractionDigits: 1 }))].filter(Boolean).join(', ')}</p>
                    <PageRows rows={known(a)} />
                    <div className="hp-row">
                      <button type="button" className="hp-word" data-testid="agents-score" onClick={() => { setAgency(a); setTab('score'); }}>{t('agency.inspectScorecardBtn')}</button>
                      {source(a)}
                    </div>
                  </li>
                ))}
              </ol>
              {who.nextCursor && <button type="button" className="hp-word" data-testid="agency-load-more-btn" disabled={who.loading} onClick={() => void who.loadAgencies({ cursor: who.nextCursor!, append: true })}>{t('agency.loadMoreBtn')}</button>}
            </PageSection>
          )}
        </>
      )}

      {tab === 'score' && !agency && (
        <PageSection title={copy.score.which}><button type="button" className="hp-act" onClick={() => setTab('who')}>{copy.tabs.who}</button></PageSection>
      )}
      {tab === 'score' && agency && (
        <>
          <PageSection title={copy.tabs.score} note={isBrowserVaultMode() ? t('agency.browserVaultNote') : null} testId="agency-scorecard-view">
            <PageField name={t('agency.scorecardScope')}>
              <select data-testid="scorecard-scope-select" value={card.selectedUnlocode} onChange={(e) => card.setSelectedUnlocode(e.target.value)}>
                <option value="">{t('agency.scorecardGlobalScope')}</option>
                {card.scopePorts.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </PageField>
            <dl className="hp-scores">
              {card.axes.map((x) => (
                <div key={x.key} data-testid={`scorecard-axis-${x.key}`} data-whole={x.key === 'composite' || undefined}>
                  <dt>{x.label}</dt>
                  <dd>{x.value === null ? '—' : fmtNum(x.value, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</dd>
                  <span aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, x.value ?? 0))}%` }} /></span>
                </div>
              ))}
            </dl>
            <PageRows
              rows={[
                { name: t('agency.methodologyVersion'), value: card.scorecard?.methodology_version ?? '—' },
                { name: t('agency.calculatedAt'), value: card.scorecard ? fmtUtc(card.scorecard.calculated_at_utc) : '—' },
                { name: t('agency.sourceProvenance'), value: card.scorecard?.source_provenance.map((h) => h.slice(0, 12)).join(', ') || '—' },
                ...(card.errorCode ? [{ name: t('agency.statusLabel'), value: tCode(card.errorCode) }] : []),
              ]}
            />
          </PageSection>
          <PageSection title={t('agency.evidenceTitle')} note={sourceOf(agency)} testId="agency-registry-evidence">
            <PageRows rows={known(agency)} />
            {source(agency)}
          </PageSection>
        </>
      )}

      {tab === 'facts' && (
        <>
          {sof.activeSof && sof.summary && (
            <PageSection title={copy.facts.happened} note={isBrowserVaultMode() ? t('sof.browserVaultNote') : null} testId="sof-kept">
              {sof.sealedNotice && <p data-testid="sof-sealed-notice">{t('sof.createSuccessBanner', { seal: sof.sealedNotice })}</p>}
              {sof.records.length > 1 && (
                <PageField name={copy.facts.kept}>
                  <select data-testid="sof-record-selector" value={sof.selectedIdx} onChange={(e) => sof.setSelectedIdx(Number(e.target.value))}>
                    {sof.records.map((r, i) => <option key={r.sof_id} value={i}>{[r.vessel_imo, r.unlocode, r.voyage_number ?? r.sha256_seal.slice(0, 8)].join(', ')}</option>)}
                  </select>
                </PageField>
              )}
              {sof.summary.totalTurnaroundMinutes !== null && sof.summary.netLaytimeMinutes !== null && (
                <StepsPicture
                  label={copy.facts.picture}
                  steps={[
                    { id: 'all', name: t('sof.summaryTurnaround'), from: 0, to: sof.summary.totalTurnaroundMinutes, whole: true, said: fmtDuration(sof.summary.totalTurnaroundMinutes) },
                    { id: 'off', name: t('sof.summaryDeductible'), from: sof.summary.totalTurnaroundMinutes, to: sof.summary.netLaytimeMinutes, whole: false, said: fmtDuration(sof.summary.deductibleDelayMinutes) },
                    { id: 'net', name: t('sof.summaryNetLaytime'), from: 0, to: sof.summary.netLaytimeMinutes, whole: true, said: fmtDuration(sof.summary.netLaytimeMinutes) },
                  ]}
                />
              )}
              <ol className="hp-list" data-testid="sof-events">
                {sof.activeSof.events.map((e) => (
                  <li key={e.event_id} data-urgent={e.is_deductible || undefined}>
                    <h3>{tEnum('sofEvent', e.event_code)}</h3>
                    <p>{[fmtUtc(e.timestamp_utc), e.duration_minutes !== null && fmtDuration(e.duration_minutes), e.is_deductible && t('sof.colDeductible'), e.recorded_by].filter(Boolean).join(', ')}</p>
                  </li>
                ))}
              </ol>
              <PageRows rows={about(sof.activeSof)} />
              <div className="hp-row" role="group" aria-label={copy.facts.files}>
                <button type="button" className="hp-act" data-testid="sof-print" onClick={print}>{t('sof.printA4Btn')}</button>
                <button type="button" className="hp-word" data-testid="sof-export-csv-btn" onClick={() => void sof.handleExportCsv()}>{t('sof.exportCsvBtn')}</button>
                <button type="button" className="hp-word" data-testid="sof-export-json-btn" onClick={() => void sof.handleExportJson()}>{t('sof.exportJsonBtn')}</button>
              </div>
              {sof.exportError && <p role="alert">{t('sof.exportErrorBanner', { code: tCode(sof.exportError) })}</p>}
            </PageSection>
          )}
          <PageSection title={copy.facts.add} note={copy.facts.utc}>
            <form data-testid="sof-create-form" onSubmit={(e) => void sof.handleCreateSubmit(e)}>
              <div className="hp-form">
                <PageField name={t('sof.filterVesselImo')}><input inputMode="numeric" data-testid="sof-create-imo" value={sof.draftImo} onChange={(e) => sof.setDraftImo(e.target.value.replace(/\D/g, '').slice(0, 7))} /></PageField>
                <PageField name={t('sof.filterPort')}><input data-testid="sof-create-unlocode" autoCapitalize="characters" value={sof.draftUnlocode} onChange={(e) => sof.setDraftUnlocode(e.target.value.toUpperCase().slice(0, 5))} /></PageField>
                <PageField name={t('sof.fieldVoyage')}><input data-testid="sof-create-voyage" value={sof.draftVoyage} onChange={(e) => sof.setDraftVoyage(e.target.value)} /></PageField>
                <PageField name={t('sof.fieldBerth')}><input data-testid="sof-create-berth" value={sof.draftBerth} onChange={(e) => sof.setDraftBerth(e.target.value)} /></PageField>
                <PageField name={t('sof.fieldNor')}><input type="datetime-local" data-testid="sof-create-nor" value={sof.draftNor} onChange={(e) => sof.setDraftNor(e.target.value)} /></PageField>
                <PageField name={t('sof.fieldAllFast')}><input type="datetime-local" data-testid="sof-create-allfast" value={sof.draftAllFast} onChange={(e) => sof.setDraftAllFast(e.target.value)} /></PageField>
                <PageField name={t('sof.fieldAtd')}><input type="datetime-local" data-testid="sof-create-atd" value={sof.draftAtd} onChange={(e) => sof.setDraftAtd(e.target.value)} /></PageField>
              </div>
              <ol className="hp-list">
                {sof.draftEvents.map((row, i) => {
                  const put = (part: Partial<typeof row>) => sof.setDraftEvents((prev) => prev.map((r) => (r.localId === row.localId ? { ...r, ...part } : r)));
                  return (
                    <li key={row.localId}>
                      <div className="hp-form">
                        <PageField name={t('sof.colEvent')}>
                          <select data-testid={`sof-event-${i}`} value={row.event_code} onChange={(e) => put({ event_code: e.target.value })}>
                            {SOF_EVENT_CODES.map((c) => <option key={c} value={c}>{tEnum('sofEvent', c)}</option>)}
                          </select>
                        </PageField>
                        <PageField name={t('sof.colTimestamp')}><input type="datetime-local" data-testid={`sof-event-time-${i}`} value={row.timestamp_utc} onChange={(e) => put({ timestamp_utc: e.target.value })} /></PageField>
                        <PageField name={`${t('sof.colDuration')} (${t('sof.minutesUnit')})`}><input inputMode="numeric" data-testid={`sof-event-minutes-${i}`} value={row.duration_minutes} onChange={(e) => put({ duration_minutes: e.target.value.replace(/\D/g, '') })} /></PageField>
                        <PageField name={t('sof.colRecordedBy')}><input value={row.recorded_by} onChange={(e) => put({ recorded_by: e.target.value })} /></PageField>
                      </div>
                      <div className="hp-row">
                        <button type="button" className="hp-word" aria-pressed={row.is_deductible} data-testid={`sof-event-off-${i}`} onClick={() => put({ is_deductible: !row.is_deductible })}>{`${t('sof.colDeductible')}: ${row.is_deductible ? t('sof.deductibleYes') : t('sof.deductibleNo')}`}</button>
                        <button type="button" className="hp-word" onClick={() => sof.setDraftEvents((prev) => prev.filter((r) => r.localId !== row.localId))}>{t('sof.removeEventBtn')}</button>
                      </div>
                    </li>
                  );
                })}
              </ol>
              {sof.formError && <p role="alert">{sof.formError}</p>}
              <div className="hp-row">
                <button type="button" className="hp-word" data-testid="sof-add-event-btn" onClick={sof.handleAddDraftEvent}>{t('sof.addEventBtn')}</button>
                <button type="submit" className={sof.activeSof ? 'hp-word' : 'hp-act'} data-testid="sof-submit-create-btn" disabled={sof.submitting}>{copy.facts.save}</button>
              </div>
            </form>
          </PageSection>
          <PageSection title={copy.facts.kept}>
            <div className="hp-form">
              <PageField name={t('sof.filterPort')}><input data-testid="sof-filter-unlocode" autoCapitalize="characters" value={sof.unlocode} onChange={(e) => sof.setUnlocode(e.target.value.toUpperCase().slice(0, 5))} /></PageField>
              <PageField name={t('sof.filterVesselImo')}><input inputMode="numeric" data-testid="sof-filter-imo" value={sof.vesselImo} onChange={(e) => sof.setVesselImo(e.target.value.replace(/\D/g, '').slice(0, 7))} /></PageField>
            </div>
            {sof.records.length === 0 && <p data-testid="bimco-sof-empty">{sof.status === 'OFFLINE' || sof.status === 'VALIDATION_ERROR' ? copy.unread : t('sof.emptyTitle')}</p>}
            <button type="button" className="hp-word" disabled={sof.loading} onClick={() => void sof.loadSof()}>{copy.again}</button>
          </PageSection>
        </>
      )}

      {tab === 'tools' && (
        <PageSection title={copy.tools.section} note={copy.tools.sectionNote} testId="agents-tools-section">
          <ModuleCardLook.Provider value={toolLook}>
            <ul className="hp-gauges" data-testid="agents-native-tools">
              {slotModules.map(({ id, Component }) => (
                <Component key={id} ctx={resolvedCtx} />
              ))}
            </ul>
          </ModuleCardLook.Provider>
          <div className="hp-row">
            <button type="button" className="hp-word" data-testid="agents-tools-port-page" onClick={onPort}>{copy.portPage}</button>
          </div>
        </PageSection>
      )}
    </HorizonPage>
  );
}

function AgencyToolRow({
  card,
  copy,
  question,
  voyageUnconfigured,
  shipPaxUnknown,
  shipMeasuresUnknown,
  fallbackPortDepthM,
  onWhy,
  onReady,
}: {
  readonly card: VisionCardSpec;
  readonly copy: AgentsCopy;
  readonly question: string;
  readonly voyageUnconfigured: boolean;
  readonly shipPaxUnknown: boolean;
  readonly shipMeasuresUnknown: boolean;
  readonly fallbackPortDepthM: number | null;
  readonly onWhy: () => void;
  readonly onReady: (id: string, ready: boolean) => void;
}) {
  const [open, setOpen] = useState(card.id === 'M38');
  const body = useId();

  // Never show an uncomputed 0 €/day (M35), 0 pax/day (M37), 8 min from 0 pax (M33), or 0 m LOA (M31).
  const blockedByInputs =
    (card.id === 'M31' && shipMeasuresUnknown) ||
    (card.id === 'M33' && shipPaxUnknown) ||
    (card.id === 'M35' && voyageUnconfigured) ||
    (card.id === 'M37' && (voyageUnconfigured || shipPaxUnknown));

  const resolvedValue = blockedByInputs
    ? null
    : card.id === 'M40' && card.metricValue === null && fallbackPortDepthM !== null
      ? fallbackPortDepthM
      : card.metricValue;

  const known = resolvedValue !== null && Number.isFinite(resolvedValue);
  useLayoutEffect(() => onReady(card.id, known), [card.id, known, onReady]);

  return (
    <li
      data-testid={`vision-module-${card.id}`}
      data-module-id={card.id}
      data-module-code={card.code}
      data-commercial-secret={card.commercialSecret || undefined}
      data-urgent={(known && card.status === 'critical') || undefined}
      className={card.commercialSecret ? 'caelus-redacted-print' : undefined}
    >
      <button type="button" aria-expanded={open} aria-controls={body} onClick={() => setOpen((v) => !v)}>
        <span>
          {question}
          <small>{card.detailLine}</small>
        </span>
        <span>
          {known ? (
            <TelemetryNumber
              value={resolvedValue}
              unit={card.metricUnit}
              decimals={card.metricDecimals ?? 0}
              commercialSecret={card.commercialSecret}
            />
          ) : (
            '—'
          )}
          {known && card.status === 'critical' && <small>{copy.tools.critical}</small>}
        </span>
      </button>
      <div id={body} hidden={!open}>
        <p>{card.subtitle}</p>
        <div className="hp-row">
          {card.actionLabel && card.onAction && (
            <button type="button" className="hp-word" data-testid={`module-action-${card.id}`} onClick={card.onAction}>
              {card.actionLabel}
            </button>
          )}
          <button type="button" className="hp-word" data-testid={`provenance-btn-${card.id}`} onClick={onWhy}>
            {copy.tools.why}
          </button>
        </div>
        {card.extraFooter && <div className="hp-old">{card.extraFooter}</div>}
      </div>
    </li>
  );
}
