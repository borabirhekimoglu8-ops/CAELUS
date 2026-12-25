import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  ChevronDown,
  Clock,
  Crosshair,
  Download,
  HelpCircle,
  Layers,
  Lock,
  ShieldAlert,
  Unlock,
  X,
} from 'lucide-react';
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

const FROSTED_SURFACE: React.CSSProperties = {
  background: 'rgba(15, 25, 45, 0.84)',
  backdropFilter: 'blur(12px)',
  WebkitBackdropFilter: 'blur(12px)',
  border: '1px solid rgba(148, 179, 214, 0.16)',
  borderRadius: '0px',
  color: '#F1F5F9',
};

/**
 * CAELUS NEON — Section C Spatial Assistant Bar, Crisis Triage Card & One-Click "Why?" Drawer
 * Synchronized Deep Maritime Obsidian Frosted Navy HUD (WCAG AA/AAA).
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
  const [queryInput, setQueryInput] = useState('');
  const [whyOpen, setWhyOpen] = useState(false);
  // Toolbar menus: View (CAD, temporary layer) and Export (PNG, PDF).
  // Menu items stay mounted (hidden when closed) so every action keeps its test id.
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

  const toolbarMenuTriggerStyle = (open: boolean, active: boolean): React.CSSProperties => ({
    display: 'inline-flex',
    alignItems: 'center',
    gap: '3px',
    padding: '2px 6px',
    borderRadius: '0px',
    border: `1px solid ${open || active ? 'rgba(56, 189, 248, 0.45)' : 'rgba(148, 179, 214, 0.2)'}`,
    background: active ? 'var(--caelus-accent-btn-gradient)' : 'rgba(15, 25, 45, 0.72)',
    color: active ? '#F8FAFC' : '#CBD5E1',
    fontSize: '14px',
    fontWeight: 600,
    cursor: 'pointer',
  });

  const toolbarMenuPanelStyle = (open: boolean): React.CSSProperties => ({
    ...FROSTED_SURFACE,
    position: 'absolute',
    top: 'calc(100% + 4px)',
    left: 0,
    zIndex: 30,
    minWidth: '150px',
    padding: '6px',
    display: open ? 'flex' : 'none',
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: '4px',
  });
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
      {/* Item 60: Crisis Mode — Calm Zero-Clutter Triage Overlay */}
      {crisisMode && (
        <aside
          data-testid="crisis-triage-panel"
          role="region"
          aria-label={t('ui.crisisTriagePanelAria')}
          className="no-print"
          style={{
            ...FROSTED_SURFACE,
            position: 'absolute',
            top: '14px',
            left: '14px',
            zIndex: 28,
            width: '360px',
            maxWidth: 'calc(100% - 28px)',
            borderColor: 'rgba(248, 113, 113, 0.55)',
            padding: '12px 14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <ShieldAlert size={15} color="#F87171" />
              <span style={{ fontSize: '14px', fontWeight: 700, color: '#F87171', letterSpacing: '0.04em' }}>
                {t('ui.crisisTriageBanner')}
              </span>
            </div>
            <button
              type="button"
              data-testid="crisis-mode-exit-btn"
              onClick={onToggleCrisisMode}
              className="caelus-btn-ghost"
              style={{ padding: '2px 7px', fontSize: '14px' }}
            >
              {t('ui.exitCaps')}
            </button>
          </div>

          <div
            className="caelus-mono-num"
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '8px',
              marginTop: '10px',
              fontSize: '14px',
            }}
          >
            <div style={{ background: 'rgba(11, 20, 38, 0.84)', border: '1px solid rgba(148, 179, 214, 0.16)', borderRadius: '4px', padding: '7px' }}>
              <div style={{ fontSize: '14px', color: '#94A3B8' }}>{t('ui.activeCorridorCaps')}</div>
              <div style={{ fontWeight: 700, color: '#F1F5F9', marginTop: '2px' }}>
                {route.origin.unlocode} → {route.destination.unlocode}
              </div>
            </div>
            <div style={{ background: 'rgba(11, 20, 38, 0.84)', border: '1px solid rgba(148, 179, 214, 0.16)', borderRadius: '4px', padding: '7px' }}>
              <div style={{ fontSize: '14px', color: '#94A3B8' }}>{t('ui.minUkcCaps')}</div>
              <div
                style={{
                  fontWeight: 700,
                  marginTop: '2px',
                  color: minUkcMeters === null ? '#94A3B8' : minUkcMeters < 1.2 ? '#F87171' : '#34D399',
                }}
              >
                {minUkcMeters !== null ? `${minUkcMeters} m` : `${channelText} ${locale === 'tr' ? 'KANAL' : 'CHANNEL'}`}
              </div>
            </div>
          </div>

          {/* Item 60: Top 3 Prioritized Crisis Actions */}
          <div style={{ fontSize: '14px', fontWeight: 700, color: '#94A3B8', marginTop: '10px', letterSpacing: '0.06em' }}>
            {t('ui.top3ActionsCaps')}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', marginTop: '5px' }}>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                data-testid="crisis-show-cpa-btn"
                onClick={() => onSubmitQuery(locale === 'tr' ? 'CPA vektörleri' : 'CPA vectors')}
                style={{
                  flex: 1,
                  padding: '6px 8px',
                  borderRadius: '0px',
                  border: '1px solid rgba(248, 113, 113, 0.5)',
                  background: '#991B1B',
                  color: '#F8FAFC',
                  fontSize: '14px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {t('ui.action1FocusCpa')}
              </button>
              <button
                type="button"
                data-testid="crisis-open-sopep-btn"
                onClick={onOpenEmergencyCards}
                className="caelus-btn-ghost"
                style={{
                  flex: 1,
                  padding: '6px 8px',
                  borderRadius: '0px',
                  fontSize: '14px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {t('ui.action2SopepSar')}
              </button>
            </div>
            <button
              type="button"
              data-testid="crisis-export-briefing-btn"
              onClick={onExportExecutiveBriefingPdf ?? onExportExecutiveBriefing}
              className="caelus-btn-ghost"
              style={{
                width: '100%',
                padding: '6px 8px',
                borderRadius: '0px',
                borderColor: 'rgba(56, 189, 248, 0.4)',
                color: '#7DD3FC',
                fontSize: '14px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {t('ui.action3DownloadCrisis')}
            </button>
          </div>

          {/* Item 60: Draft Emergency Notice (VTS / NAVTEX / Coastal Safety) */}
          <div
            data-testid="crisis-draft-notice"
            style={{
              marginTop: '9px',
              background: 'rgba(11, 20, 38, 0.84)',
              border: '1px solid rgba(148, 179, 214, 0.16)',
              borderRadius: '0px',
              padding: '7px 8px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
              <span style={{ fontSize: '14px', fontWeight: 700, color: '#F1F5F9', letterSpacing: '0.05em' }}>
                {t('ui.draftVtsNavtexCaps')}
              </span>
              <button
                type="button"
                data-testid="crisis-copy-notice-btn"
                onClick={handleCopyDraftNotice}
                className="caelus-btn-ghost"
                style={{
                  padding: '1px 6px',
                  fontSize: '14px',
                  fontWeight: 600,
                  borderRadius: '0px',
                  color: '#38BDF8',
                  cursor: 'pointer',
                }}
              >
                {noticeCopied ? (locale === 'tr' ? 'Kopyalandı' : 'Copied') : locale === 'tr' ? 'Metni Kopyala' : 'Copy Notice'}
              </button>
            </div>
            <div
              className="caelus-mono-num"
              style={{ fontSize: '14px', color: '#CBD5E1', lineHeight: 1.4, whiteSpace: 'normal' }}
            >
              {draftNoticeText}
            </div>
          </div>
        </aside>
      )}

      {/* Items 55, 56, 57, 58, 59, 61: Compact Frosted Navy Spatial Assistant Bar */}
      {!crisisMode && (
        <div
          data-testid="spatial-assistant-bar"
          className="no-print"
          style={{
            ...FROSTED_SURFACE,
            position: 'absolute',
            top: '12px',
            left: '14px',
            zIndex: 21,
            width: '408px',
            maxWidth: 'calc(100% - 460px)',
            padding: '7px 9px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          <form onSubmit={handleSubmit} style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
            <Clock size={13} color="#38BDF8" style={{ flexShrink: 0 }} />
            <input
              type="text"
              data-testid="spatial-nl-scrub-input"
              aria-label={t('ui.spatialCommandAria')}
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder={t('ui.spatialCommandPlaceholder')}
              className="caelus-input"
              style={{
                flex: 1,
                minWidth: 0,
                padding: '4px 7px',
                fontSize: '14px',
              }}
            />
            <button
              type="submit"
              data-testid="spatial-nl-submit-btn"
              className="caelus-btn-primary"
              style={{
                borderRadius: '0px',
                padding: '4px 8px',
                fontSize: '14px',
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {t('ui.applyLabel')}
            </button>
          </form>

          {/* Compact Action Chips */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px' }}>
            <button
              type="button"
              data-testid="spatial-context-lock-btn"
              aria-pressed={contextLock.locked}
              onClick={onToggleContextLock}
              title={t('ui.lockSpatialContextTitle')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px',
                padding: '2px 6px',
                borderRadius: '0px',
                border: `1px solid ${contextLock.locked ? 'rgba(56, 189, 248, 0.45)' : 'rgba(148, 179, 214, 0.2)'}`,
                background: contextLock.locked ? 'var(--caelus-accent-btn-gradient)' : 'rgba(15, 25, 45, 0.72)',
                color: contextLock.locked ? '#F8FAFC' : '#CBD5E1',
                fontSize: '14px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {contextLock.locked ? <Lock size={10} /> : <Unlock size={10} />}
              <span>
                {contextLock.locked
                  ? locale === 'en'
                    ? 'Context Locked'
                    : locale === 'el'
                      ? 'Πλαίσιο Κλειδωμένο'
                      : locale === 'fr'
                        ? 'Contexte Verrouillé'
                        : 'Bağlam Kilitli'
                  : locale === 'en'
                    ? 'Context'
                    : locale === 'el'
                      ? 'Πλαίσιο'
                      : locale === 'fr'
                        ? 'Contexte'
                        : 'Bağlam'}
              </span>
            </button>

            <button
              type="button"
              data-testid="map-orbit-lock-btn"
              aria-pressed={orbitLock}
              onClick={onToggleOrbitLock}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px',
                padding: '2px 6px',
                borderRadius: '0px',
                border: `1px solid ${orbitLock ? 'rgba(52, 211, 153, 0.45)' : 'rgba(148, 179, 214, 0.2)'}`,
                background: orbitLock ? 'rgba(16, 185, 129, 0.22)' : 'rgba(15, 25, 45, 0.72)',
                color: orbitLock ? '#34D399' : '#CBD5E1',
                fontSize: '14px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Crosshair size={10} />
              <span>{t('ui.followLabel')}</span>
            </button>

            <span data-spatial-toolbar-menu="view" style={{ position: 'relative', display: 'inline-flex' }}>
              <button
                type="button"
                data-testid="spatial-view-menu-btn"
                aria-expanded={openToolbarMenu === 'view'}
                onClick={() => setOpenToolbarMenu((m) => (m === 'view' ? null : 'view'))}
                style={toolbarMenuTriggerStyle(openToolbarMenu === 'view', viewMenuActive)}
              >
                <Layers size={10} />
                <span>{viewMenuLabel}</span>
                <ChevronDown size={10} />
              </button>
              <div
                role="group"
                aria-label={viewMenuLabel}
                data-testid="spatial-view-menu"
                hidden={openToolbarMenu !== 'view'}
                onClick={() => setOpenToolbarMenu(null)}
                style={toolbarMenuPanelStyle(openToolbarMenu === 'view')}
              >
                <button
                  type="button"
                  data-testid="map-cad-mode-btn"
                  aria-pressed={blueprintCadMode}
                  onClick={onToggleBlueprintCad}
                  style={{
                    padding: '2px 6px',
                    borderRadius: '0px',
                    border: `1px solid ${blueprintCadMode ? 'rgba(56, 189, 248, 0.45)' : 'rgba(148, 179, 214, 0.2)'}`,
                    background: blueprintCadMode ? 'var(--caelus-accent-btn-gradient)' : 'rgba(15, 25, 45, 0.72)',
                    color: blueprintCadMode ? '#F8FAFC' : '#CBD5E1',
                    fontSize: '14px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {t('ui.cadLabel')}
                </button>

                <button
                  type="button"
                  data-testid="spatial-ephemeral-layer-btn"
                  onClick={() =>
                    activeEphemeralLayer
                      ? onClearEphemeralLayer()
                      : onSubmitQuery(locale === 'tr' ? 'geçici emniyet koridoru katmanı' : 'ephemeral safety corridor layer')
                  }
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                    padding: '2px 6px',
                    borderRadius: '0px',
                    border: `1px solid ${activeEphemeralLayer ? 'rgba(56, 189, 248, 0.45)' : 'rgba(148, 179, 214, 0.2)'}`,
                    background: activeEphemeralLayer ? 'var(--caelus-accent-btn-gradient)' : 'rgba(15, 25, 45, 0.72)',
                    color: activeEphemeralLayer ? '#F8FAFC' : '#CBD5E1',
                    fontSize: '14px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <Layers size={10} />
                  <span>
                    {activeEphemeralLayer
                      ? locale === 'en'
                        ? 'Clear Layer'
                        : locale === 'el'
                          ? 'Αφαίρεση Επιπέδου'
                          : locale === 'fr'
                            ? 'Masquer Calque'
                            : 'Katmanı Kaldır'
                      : locale === 'en'
                        ? 'Safety Corridor Layer'
                        : locale === 'el'
                          ? 'Επίπεδο Διαδρόμου Ασφαλείας'
                          : locale === 'fr'
                            ? 'Calque Couloir de Sécurité'
                            : 'Emniyet Koridoru Katmanı'}
                  </span>
                </button>
              </div>
            </span>

            <button
              type="button"
              data-testid="spatial-crisis-toggle-btn"
              onClick={onToggleCrisisMode}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px',
                padding: '2px 6px',
                borderRadius: '0px',
                border: '1px solid rgba(248, 113, 113, 0.45)',
                background: 'rgba(239, 68, 68, 0.14)',
                color: '#F87171',
                fontSize: '14px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <AlertTriangle size={10} />
              <span>{t('ui.crisisLabel')}</span>
            </button>

            <span data-spatial-toolbar-menu="export" style={{ position: 'relative', display: 'inline-flex' }}>
              <button
                type="button"
                data-testid="spatial-export-menu-btn"
                aria-expanded={openToolbarMenu === 'export'}
                onClick={() => setOpenToolbarMenu((m) => (m === 'export' ? null : 'export'))}
                style={toolbarMenuTriggerStyle(openToolbarMenu === 'export', false)}
              >
                <Download size={10} />
                <span>{exportMenuLabel}</span>
                <ChevronDown size={10} />
              </button>
              <div
                role="group"
                aria-label={exportMenuLabel}
                data-testid="spatial-export-menu"
                hidden={openToolbarMenu !== 'export'}
                onClick={() => setOpenToolbarMenu(null)}
                style={toolbarMenuPanelStyle(openToolbarMenu === 'export')}
              >
                <button
                  type="button"
                  data-testid="executive-briefing-export-btn"
                  onClick={onExportExecutiveBriefing}
                  title={t('ui.exportPngTitle')}
                  className="caelus-btn-ghost"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                    padding: '2px 6px',
                    borderRadius: '0px',
                    fontSize: '14px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <Camera size={10} />
                  <span>{t('ui.pngLabel')}</span>
                </button>

                {onExportExecutiveBriefingPdf && (
                  <button
                    type="button"
                    data-testid="executive-briefing-export-pdf-btn"
                    onClick={onExportExecutiveBriefingPdf}
                    title={t('ui.exportPdfTitle')}
                    className="caelus-btn-ghost"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '3px',
                      padding: '2px 6px',
                      borderRadius: '0px',
                      fontSize: '14px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    <span>{t('ui.pdfLabel')}</span>
                  </button>
                )}
              </div>
            </span>

            <button
              type="button"
              data-testid="why-explainability-btn"
              onClick={() => setWhyOpen((v) => !v)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px',
                padding: '2px 6px',
                borderRadius: '0px',
                border: `1px solid ${whyOpen ? 'rgba(56, 189, 248, 0.5)' : 'rgba(148, 179, 214, 0.24)'}`,
                background: whyOpen ? 'var(--caelus-accent-btn-gradient)' : 'rgba(15, 25, 45, 0.72)',
                color: whyOpen ? '#F8FAFC' : '#7DD3FC',
                fontSize: '14px',
                fontWeight: 700,
                cursor: 'pointer',
                marginLeft: 'auto',
              }}
            >
              <HelpCircle size={10} />
              <span>{t('ui.showProofLabel')}</span>
            </button>
          </div>

          {/* Item 58: Locked Entity Graph Subtree Pill */}
          {contextLock.lockedEntity && (
            <div
              data-testid="spatial-locked-entity-pill"
              className="caelus-mono-num"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '6px',
                fontSize: '14px',
                background: 'rgba(11, 20, 38, 0.84)',
                border: '1px solid rgba(56, 189, 248, 0.40)',
                borderRadius: '0px',
                padding: '3px 6px',
                color: '#F1F5F9',
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {t('ui.lockedNodeCaps')} <strong>{contextLock.lockedEntity.label}</strong> ({contextLock.lockedEntity.kind})
              </span>
              {onClearLockedEntity && (
                <button
                  type="button"
                  onClick={onClearLockedEntity}
                  aria-label={t('ui.removeLockedNodeAria')}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: '#94A3B8',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  <X size={11} />
                </button>
              )}
            </div>
          )}

          {lastOutcome && (
            <div
              data-testid="spatial-intent-feedback"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '6px',
                fontSize: '14px',
                color: '#CBD5E1',
                borderTop: '1px solid rgba(148, 179, 214, 0.14)',
                paddingTop: '4px',
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {lastOutcome.summaryText}
              </span>
              <span
                className="caelus-mono-num"
                style={{
                  fontSize: '14px',
                  fontWeight: 700,
                  color: lastOutcome.intent.z3_verdict === 'SAT' ? '#34D399' : '#F87171',
                }}
              >
                {lastOutcome.intent.z3_verdict}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Item 61: One-Click "Why?" Explainability Drawer */}
      {whyOpen && (
        <aside
          data-testid="why-explainability-drawer"
          role="dialog"
          aria-label={t('ui.explainabilityDrawerAria')}
          className="no-print"
          style={{
            ...FROSTED_SURFACE,
            position: 'absolute',
            top: '118px',
            left: '14px',
            zIndex: 29,
            width: '380px',
            maxWidth: 'calc(100% - 28px)',
            maxHeight: 'calc(100% - 140px)',
            overflowY: 'auto',
            padding: '12px 14px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <span style={{ fontSize: '14px', fontWeight: 700, color: '#F1F5F9' }}>
              {t('ui.whyDeterministicTitle')}
            </span>
            <button
              type="button"
              data-testid="why-drawer-close-btn"
              onClick={() => setWhyOpen(false)}
              className="caelus-icon-btn"
              aria-label={t('ui.closeExplainabilityAria')}
            >
              <X size={13} />
            </button>
          </div>

          {lastOutcome ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '14px' }}>
              <div
                data-testid="why-evaluation-mode-badge"
                className="caelus-mono-num"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '5px 8px',
                  background:
                    lastOutcome.evidence.evaluationMode === 'daemon_verified'
                      ? 'rgba(16, 185, 129, 0.14)'
                      : 'rgba(56, 189, 248, 0.12)',
                  border: `1px solid ${
                    lastOutcome.evidence.evaluationMode === 'daemon_verified'
                      ? 'rgba(52, 211, 153, 0.45)'
                      : 'rgba(56, 189, 248, 0.35)'
                  }`,
                  borderRadius: '0px',
                  fontSize: '14px',
                  color:
                    lastOutcome.evidence.evaluationMode === 'daemon_verified'
                      ? '#6EE7B7'
                      : '#7DD3FC',
                }}
              >
                <span>
                  {lastOutcome.evidence.evaluationMode === 'daemon_verified'
                    ? (locale === 'tr' ? 'DOĞRULAMA MODU: CANLI İSTASYON (CARBON)' : 'VERIFICATION MODE: LIVE STATION (CARBON)')
                    : (locale === 'tr' ? 'DOĞRULAMA MODU: YEREL ÇEVRİMDIŞI KURAL DEĞERLENDİRMESİ' : 'VERIFICATION MODE: LOCAL OFFLINE RULE EVALUATION')}
                </span>
                {lastOutcome.evidence.daemonInvariants && (
                  <span>{lastOutcome.evidence.daemonInvariants.summaryText}</span>
                )}
              </div>

              <div
                className="caelus-mono-num"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '6px 8px',
                  background: 'rgba(11, 20, 38, 0.84)',
                  border: '1px solid rgba(148, 179, 214, 0.16)',
                  borderRadius: '0px',
                  fontSize: '14px',
                }}
              >
                <span>{t('ui.constraintVerdictCaps')} <strong>{lastOutcome.intent.z3_verdict}</strong></span>
                <span>{t('ui.actionCaps')} {lastOutcome.intent.action_type}</span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', color: '#F1F5F9', lineHeight: 1.45 }}>
                {lastOutcome.rationaleLines.map((line, idx) => (
                  <div key={idx} style={{ paddingLeft: '8px', borderLeft: '2px solid #38BDF8' }}>
                    {line}
                  </div>
                ))}
              </div>

              {lastOutcome.intent.unsat_core_rule_ids.length > 0 && (
                <div style={{ background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(248, 113, 113, 0.45)', borderRadius: '4px', padding: '7px' }}>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: '#F87171', marginBottom: '3px' }}>
                    {t('ui.violatedRuleCoreCaps')}
                  </div>
                  <div className="caelus-mono-num" style={{ fontSize: '14px', color: '#F1F5F9' }}>
                    {lastOutcome.intent.unsat_core_rule_ids.join(', ')}
                  </div>
                </div>
              )}

              {/* Item 61: Rule Verification Tree (SAT / UNSAT) */}
              <div
                data-testid="why-rule-tree"
                style={{
                  background: 'rgba(11, 20, 38, 0.84)',
                  border: '1px solid rgba(148, 179, 214, 0.16)',
                  borderRadius: '0px',
                  padding: '7px 8px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#94A3B8', letterSpacing: '0.05em' }}>
                  {t('ui.ruleVerificationTreeZ3')}
                </div>
                {lastOutcome.evidence.ruleTree.map((node) => (
                  <div
                    key={node.ruleId}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: '6px',
                      fontSize: '14px',
                      borderLeft: `2px solid ${node.status === 'SAT' ? '#34D399' : '#F87171'}`,
                      paddingLeft: '6px',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, color: '#F1F5F9' }}>{node.label}</div>
                      <div className="caelus-mono-num" style={{ fontSize: '14px', color: '#CBD5E1', whiteSpace: 'normal' }}>
                        {node.metric}
                      </div>
                    </div>
                    <span
                      className="caelus-mono-num"
                      style={{
                        fontWeight: 700,
                        fontSize: '14px',
                        color: node.status === 'SAT' ? '#34D399' : '#F87171',
                      }}
                    >
                      {node.status}
                    </span>
                  </div>
                ))}
              </div>

              {/* Item 61: Executed Read-Only SQL & Graph Query Trace + UTC Timestamp */}
              <div
                data-testid="why-sql-graph-trace"
                className="caelus-mono-num"
                style={{
                  background: 'rgba(11, 20, 38, 0.84)',
                  border: '1px solid rgba(148, 179, 214, 0.16)',
                  borderRadius: '0px',
                  padding: '7px',
                  fontSize: '14px',
                  color: '#CBD5E1',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                  whiteSpace: 'normal',
                  wordBreak: 'break-word',
                }}
              >
                <div><strong>{t('ui.utcTimestampCaps')}</strong> {lastOutcome.evidence.timestampUtc}</div>
                <div><strong>{t('ui.sqlQueryTraceCaps')}</strong> {lastOutcome.evidence.executedSqlQuery}</div>
                <div><strong>{t('ui.graphQueryTraceCaps')}</strong> {lastOutcome.evidence.executedGraphQuery}</div>
                <div>{t('ui.intentIdCaps')} {formatIntentIdShort(lastOutcome.intent)}</div>
                <div>{t('ui.citationNodesCaps')} {lastOutcome.intent.cited_node_uids.map((u) => fixedBytesToHex(u).slice(0, 8)).join(', ')}</div>
                <div>{t('ui.ledgerSealSha256Caps')} {formatLedgerSealShort(lastOutcome.intent)}…</div>
              </div>
            </div>
          ) : (
            <div style={{ fontSize: '14px', color: '#CBD5E1', lineHeight: 1.5 }}>
              {t('ui.noSpatialCommandYet')}
            </div>
          )}
        </aside>
      )}
    </>
  );
};
