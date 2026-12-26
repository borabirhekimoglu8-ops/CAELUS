import React, { useEffect, useState } from 'react';
import {
  formatIntentIdShort,
  formatLedgerSealShort,
  type EphemeralSpatialLayerRecord,
  type ParsedSpatialIntentOutcome,
  type SpatialContextLock,
} from '../../assistant/spatialIntentEngine';
import { fixedBytesToHex } from '../../contracts/ipcArrowContract';
import type { ComputedSeaRoute } from '../../routing/maritimeSeaRouter';
import type { VerifiedImoVessel } from '../../data/imoVesselsRegistry';
import { useI18n } from '../../i18n';
import { routeMapCopy } from '../route/routeMapCopy';
import { metresOrUnknown } from '../../domain/ports/portLimits';

interface SpatialAssistantOverlayProps {
  route: ComputedSeaRoute;
  vessel: VerifiedImoVessel | null;
  contextLock: SpatialContextLock;
  onToggleContextLock: () => void;
  onSubmitQuery: (query: string) => void;
  activeEphemeralLayer: EphemeralSpatialLayerRecord | null;
  onClearEphemeralLayer: () => void;
  lastOutcome: ParsedSpatialIntentOutcome | null;
  crisisMode: boolean;
  onToggleCrisisMode: () => void;
  onOpenEmergencyCards: () => void;
  onExportExecutiveBriefing: () => void;
  onExportExecutiveBriefingPdf?: () => void;
  onClearLockedEntity?: () => void;
  blueprintCadMode: boolean;
  onToggleBlueprintCad: () => void;
  orbitLock: boolean;
  onToggleOrbitLock: () => void;
}

/**
 * The chart's own line to ask in, the emergency sheet and the "Why?" sheet.
 */
export const SpatialAssistantOverlay: React.FC<SpatialAssistantOverlayProps> = ({
  route,
  vessel,
  contextLock,
  onToggleContextLock,
  onSubmitQuery,
  activeEphemeralLayer,
  onClearEphemeralLayer,
  lastOutcome,
  crisisMode,
  onToggleCrisisMode,
  onOpenEmergencyCards,
  onExportExecutiveBriefing,
  onExportExecutiveBriefingPdf,
  onClearLockedEntity,
  blueprintCadMode,
  onToggleBlueprintCad,
  orbitLock,
  onToggleOrbitLock,
}) => {
  const { locale, t } = useI18n();
  const copy = routeMapCopy();
  const [queryInput, setQueryInput] = useState('');
  const [whyOpen, setWhyOpen] = useState(false);
  // Toolbar menus: View (CAD, temporary layer) and Export (PNG, PDF).
  // Menu items stay mounted (hidden when closed) so every action keeps its test id.
  const [wordsOpen, setWordsOpen] = useState(false);
  const [openToolbarMenu, setOpenToolbarMenu] = useState<null | 'view' | 'export'>(null);

  useEffect(() => {
    if (!openToolbarMenu) return undefined;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && target.closest('[data-spatial-toolbar-menu]')) return;
      setOpenToolbarMenu(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenToolbarMenu(null);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openToolbarMenu]);

  const viewMenuLabel =
    locale === 'tr' ? 'Görünüm' : locale === 'el' ? 'Προβολή' : locale === 'fr' ? 'Affichage' : 'View';
  const exportMenuLabel =
    locale === 'tr' ? 'Dışa aktar' : locale === 'el' ? 'Εξαγωγή' : locale === 'fr' ? 'Exporter' : 'Export';
  const viewMenuActive = blueprintCadMode || Boolean(activeEphemeralLayer);

  const [noticeCopied, setNoticeCopied] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!queryInput.trim()) return;
    onSubmitQuery(queryInput.trim());
    setQueryInput('');
  };

  const channelText = metresOrUnknown(route.minChannelDepthMeters);
  const minUkcMeters = vessel && route.minChannelDepthMeters !== null
    ? Number((route.minChannelDepthMeters - vessel.draftMeters).toFixed(2))
    : null;

  const draftNoticeText =
    locale === 'tr'
      ? `VTS / KIYI EMNİYETİ TASLAK BİLDİRİMİ · ${new Date(contextLock.activeUtcMs).toISOString().slice(0, 19)} UTC · KORİDOR ${route.origin.unlocode}→${route.destination.unlocode} · GEMİ ${vessel ? `${vessel.name} (IMO ${vessel.imo})` : 'ATANMADI'} · ASGARİ UKC: ${minUkcMeters !== null ? `${minUkcMeters} m` : channelText} · SEFER İLERLEME %${Math.round(contextLock.voyageProgress * 100)}.`
      : `VTS / COASTAL SAFETY DRAFT NOTICE · ${new Date(contextLock.activeUtcMs).toISOString().slice(0, 19)} UTC · CORRIDOR ${route.origin.unlocode}→${route.destination.unlocode} · VESSEL ${vessel ? `${vessel.name} (IMO ${vessel.imo})` : 'UNASSIGNED'} · MIN UKC: ${minUkcMeters !== null ? `${minUkcMeters} m` : channelText} · VOYAGE PROGRESS ${Math.round(contextLock.voyageProgress * 100)}%.`;

  const handleCopyDraftNotice = () => {
    try {
      navigator.clipboard?.writeText(draftNoticeText);
    } catch {
      // clipboard optional in headless
    }
    setNoticeCopied(true);
    setTimeout(() => setNoticeCopied(false), 1800);
  };

  return (
    <>
      {/* An emergency: only what is needed now. */}
      {crisisMode && (
        <aside
          data-testid="crisis-triage-panel"
          role="region"
          aria-label={t('ui.crisisTriagePanelAria')}
          className="rm-panel rm-side no-print"
        >
          <header>
            <h2 className="rm-late">{t('ui.crisisTriageBanner')}</h2>
            <button type="button" data-testid="crisis-mode-exit-btn" onClick={onToggleCrisisMode}>
              {t('ui.exitCaps')}
            </button>
          </header>
          <dl className="rm-rows">
            <div>
              <dt>{t('ui.activeCorridorCaps')}</dt>
              <dd>{route.origin.unlocode} → {route.destination.unlocode}</dd>
            </div>
            <div>
              <dt>{t('ui.minUkcCaps')}</dt>
              <dd className={minUkcMeters !== null && minUkcMeters < 1.2 ? 'rm-late' : undefined}>
                {minUkcMeters !== null ? `${minUkcMeters} m` : `${channelText} ${locale === 'tr' ? 'kanal' : 'channel'}`}
              </dd>
            </div>
          </dl>

          <h3>{t('ui.top3ActionsCaps')}</h3>
          <div className="rm-lines">
            <button
              type="button"
              data-testid="crisis-show-cpa-btn"
              onClick={() => onSubmitQuery(locale === 'tr' ? 'CPA vektörleri' : 'CPA vectors')}
            >
              {t('ui.action1FocusCpa')}
            </button>
            <button type="button" data-testid="crisis-open-sopep-btn" onClick={onOpenEmergencyCards}>
              {t('ui.action2SopepSar')}
            </button>
            <button
              type="button"
              data-testid="crisis-export-briefing-btn"
              onClick={onExportExecutiveBriefingPdf ?? onExportExecutiveBriefing}
            >
              {t('ui.action3DownloadCrisis')}
            </button>
          </div>

          <div data-testid="crisis-draft-notice">
            <h3>{t('ui.draftVtsNavtexCaps')}</h3>
            <p>{draftNoticeText}</p>
            <button type="button" className="rm-word" data-testid="crisis-copy-notice-btn" onClick={handleCopyDraftNotice}>
              {noticeCopied ? (locale === 'tr' ? 'Kopyalandı' : 'Copied') : locale === 'tr' ? 'Metni kopyala' : 'Copy notice'}
            </button>
          </div>
        </aside>
      )}

      {/* One line to ask the chart, and what else it can do as words after it. */}
      {!crisisMode && (
        <div data-testid="spatial-assistant-bar" className="rm-ask no-print" data-more={wordsOpen || undefined}>
          <form onSubmit={handleSubmit}>
            <input
              type="text"
              data-testid="spatial-nl-scrub-input"
              aria-label={t('ui.spatialCommandAria')}
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder={t('ui.spatialCommandPlaceholder')}
            />
            <button type="submit" data-testid="spatial-nl-submit-btn" className="rm-word">{t('ui.applyLabel')}</button>
            <button
              type="button"
              className="rm-word rm-more"
              data-testid="spatial-more-btn"
              aria-expanded={wordsOpen}
              onClick={() => setWordsOpen((v) => !v)}
            >
              {wordsOpen ? copy.close : copy.more}
            </button>
          </form>

          <div className="rm-words">
            <button
              type="button"
              className="rm-word"
              data-testid="spatial-context-lock-btn"
              aria-pressed={contextLock.locked}
              onClick={onToggleContextLock}
              title={t('ui.lockSpatialContextTitle')}
            >
              {contextLock.locked
                ? locale === 'tr' ? 'Bağlam kilitli' : locale === 'el' ? 'Πλαίσιο κλειδωμένο' : locale === 'fr' ? 'Contexte verrouillé' : 'Context locked'
                : locale === 'tr' ? 'Bağlam' : locale === 'el' ? 'Πλαίσιο' : locale === 'fr' ? 'Contexte' : 'Context'}
            </button>
            <button type="button" className="rm-word" data-testid="map-orbit-lock-btn" aria-pressed={orbitLock} onClick={onToggleOrbitLock}>
              {t('ui.followLabel')}
            </button>

            <span data-spatial-toolbar-menu="view" className="rm-menu">
              <button
                type="button"
                className="rm-word"
                data-testid="spatial-view-menu-btn"
                data-on={viewMenuActive || undefined}
                aria-expanded={openToolbarMenu === 'view'}
                onClick={() => setOpenToolbarMenu((m) => (m === 'view' ? null : 'view'))}
              >
                {viewMenuLabel}
              </button>
              <div
                role="group"
                aria-label={viewMenuLabel}
                data-testid="spatial-view-menu"
                hidden={openToolbarMenu !== 'view'}
                onClick={() => setOpenToolbarMenu(null)}
              >
                <button type="button" className="rm-word" data-testid="map-cad-mode-btn" aria-pressed={blueprintCadMode} onClick={onToggleBlueprintCad}>
                  {t('ui.cadLabel')}
                </button>
                <button
                  type="button"
                  className="rm-word"
                  data-testid="spatial-ephemeral-layer-btn"
                  onClick={() =>
                    activeEphemeralLayer
                      ? onClearEphemeralLayer()
                      : onSubmitQuery(locale === 'tr' ? 'geçici emniyet koridoru katmanı' : 'ephemeral safety corridor layer')
                  }
                >
                  {activeEphemeralLayer
                    ? locale === 'tr' ? 'Katmanı kaldır' : locale === 'el' ? 'Αφαίρεση επιπέδου' : locale === 'fr' ? 'Masquer le calque' : 'Clear layer'
                    : locale === 'tr' ? 'Emniyet koridoru katmanı' : locale === 'el' ? 'Επίπεδο διαδρόμου ασφαλείας' : locale === 'fr' ? 'Calque couloir de sécurité' : 'Safety corridor layer'}
                </button>
              </div>
            </span>

            <span data-spatial-toolbar-menu="export" className="rm-menu">
              <button
                type="button"
                className="rm-word"
                data-testid="spatial-export-menu-btn"
                aria-expanded={openToolbarMenu === 'export'}
                onClick={() => setOpenToolbarMenu((m) => (m === 'export' ? null : 'export'))}
              >
                {exportMenuLabel}
              </button>
              <div
                role="group"
                aria-label={exportMenuLabel}
                data-testid="spatial-export-menu"
                hidden={openToolbarMenu !== 'export'}
                onClick={() => setOpenToolbarMenu(null)}
              >
                <button type="button" className="rm-word" data-testid="executive-briefing-export-btn" onClick={onExportExecutiveBriefing} title={t('ui.exportPngTitle')}>
                  {t('ui.pngLabel')}
                </button>
                {onExportExecutiveBriefingPdf && (
                  <button type="button" className="rm-word" data-testid="executive-briefing-export-pdf-btn" onClick={onExportExecutiveBriefingPdf} title={t('ui.exportPdfTitle')}>
                    {t('ui.pdfLabel')}
                  </button>
                )}
              </div>
            </span>

            <button type="button" className="rm-word" data-testid="why-explainability-btn" aria-expanded={whyOpen} onClick={() => setWhyOpen((v) => !v)}>
              {t('ui.showProofLabel')}
            </button>
            <button type="button" className="rm-word rm-late" data-testid="spatial-crisis-toggle-btn" onClick={onToggleCrisisMode}>
              {t('ui.crisisLabel')}
            </button>
          </div>

          {contextLock.lockedEntity && (
            <p data-testid="spatial-locked-entity-pill">
              {t('ui.lockedNodeCaps')} <strong>{contextLock.lockedEntity.label}</strong> ({contextLock.lockedEntity.kind}){' '}
              {onClearLockedEntity && (
                <button type="button" className="rm-word" onClick={onClearLockedEntity} aria-label={t('ui.removeLockedNodeAria')}>×</button>
              )}
            </p>
          )}
          {lastOutcome && (
            <p data-testid="spatial-intent-feedback">
              {lastOutcome.summaryText}{' '}
              <strong className={lastOutcome.intent.z3_verdict === 'SAT' ? undefined : 'rm-late'}>{lastOutcome.intent.z3_verdict}</strong>
            </p>
          )}
        </div>
      )}

      {/* Why the last answer came out as it did. */}
      {whyOpen && (
        <aside
          data-testid="why-explainability-drawer"
          role="dialog"
          aria-label={t('ui.explainabilityDrawerAria')}
          className="rm-panel rm-side no-print"
        >
          <header>
            <h2>{t('ui.whyDeterministicTitle')}</h2>
            <button
              type="button"
              data-testid="why-drawer-close-btn"
              onClick={() => setWhyOpen(false)}
              aria-label={t('ui.closeExplainabilityAria')}
            >
              {copy.close}
            </button>
          </header>

          {lastOutcome ? (
            <>
              <p data-testid="why-evaluation-mode-badge">
                {lastOutcome.evidence.evaluationMode === 'daemon_verified'
                  ? (locale === 'tr' ? 'Doğrulama: canlı istasyon' : 'Checked by: live station')
                  : (locale === 'tr' ? 'Doğrulama: bu cihazdaki çevrimdışı kurallar' : 'Checked by: offline rules on this device')}
                {lastOutcome.evidence.daemonInvariants && ` · ${lastOutcome.evidence.daemonInvariants.summaryText}`}
              </p>
              <dl className="rm-rows">
                <div>
                  <dt>{t('ui.constraintVerdictCaps')}</dt>
                  <dd className={lastOutcome.intent.z3_verdict === 'SAT' ? undefined : 'rm-late'}>{lastOutcome.intent.z3_verdict}</dd>
                </div>
                <div>
                  <dt>{t('ui.actionCaps')}</dt>
                  <dd>{lastOutcome.intent.action_type}</dd>
                </div>
                {lastOutcome.intent.unsat_core_rule_ids.length > 0 && (
                  <div>
                    <dt>{t('ui.violatedRuleCoreCaps')}</dt>
                    <dd className="rm-late">{lastOutcome.intent.unsat_core_rule_ids.join(', ')}</dd>
                  </div>
                )}
              </dl>
              {lastOutcome.rationaleLines.map((line, idx) => <p key={idx}>{line}</p>)}

              <div data-testid="why-rule-tree">
                <h3>{t('ui.ruleVerificationTreeZ3')}</h3>
                <dl className="rm-rows">
                  {lastOutcome.evidence.ruleTree.map((node) => (
                    <div key={node.ruleId}>
                      <dt>{node.label}<small>{node.metric}</small></dt>
                      <dd className={node.status === 'SAT' ? undefined : 'rm-late'}>{node.status}</dd>
                    </div>
                  ))}
                </dl>
              </div>

              <div data-testid="why-sql-graph-trace" className="rm-trace">
                <p><strong>{t('ui.utcTimestampCaps')}</strong> {lastOutcome.evidence.timestampUtc}</p>
                <p><strong>{t('ui.sqlQueryTraceCaps')}</strong> {lastOutcome.evidence.executedSqlQuery}</p>
                <p><strong>{t('ui.graphQueryTraceCaps')}</strong> {lastOutcome.evidence.executedGraphQuery}</p>
                <p>{t('ui.intentIdCaps')} {formatIntentIdShort(lastOutcome.intent)}</p>
                <p>{t('ui.citationNodesCaps')} {lastOutcome.intent.cited_node_uids.map((u) => fixedBytesToHex(u).slice(0, 8)).join(', ')}</p>
                <p>{t('ui.ledgerSealSha256Caps')} {formatLedgerSealShort(lastOutcome.intent)}…</p>
              </div>
            </>
          ) : (
            <p>{t('ui.noSpatialCommandYet')}</p>
          )}
        </aside>
      )}
    </>
  );
};
