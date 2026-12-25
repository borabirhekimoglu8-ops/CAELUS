/**
 * CAELUS K7 Phase 8 (8.1–8.4) — Self-Drawing Screen Workspace ("Kendini Çizen Ekran").
 *
 * Visual & Security Constitution:
 *  - Sharp `0px` corners across all surfaces, controls, cards, and tables.
 *  - `>= 14px` typography everywhere, `>= 44px` touch targets, `>= 4.5:1` WCAG AA/AAA contrast.
 *  - Gold (`#E6C98F` / `#C4A66F`) is used STRICTLY on the single decision action button.
 *  - Every rendered number comes from `BoundSelfDrawingLayout` via explicit `$ref` tool provenance.
 *  - Any unresolved reference hides the layout cleanly and renders an honest message.
 *  - Supports pinning, renaming, and removing saved user views (`world + 2 scenarios + 1 decision`).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { getPortByUnlocode } from '../../data/portsRegistry';
import {
  bindSelfDrawingLayout,
  createLiveSelfDrawingToolRunner,
  executeSelfDrawingQuestion,
  listPinnedSelfDrawingViews,
  pinSelfDrawingView,
  removePinnedSelfDrawingView,
  renamePinnedSelfDrawingView,
  type BoundMetricValue,
  type ExecuteSelfDrawingResult,
  type PinnedSelfDrawingView,
  type SelfDrawingBindOutcome,
  type SelfDrawingDecisionActionId,
  type SelfDrawingLayoutSpec,
  type SelfDrawingModelPlanner,
  type SelfDrawingToolRunner,
  type StorageLike,
  type ToolResultBag,
} from '../../domain/selfDrawing';
import { useI18n } from '../../i18n';
import { useK7DomainCopy } from '../../i18n/extra/k7/loader';
import type { ComputedSeaRoute } from '../../routing/maritimeSeaRouter';
import type { VerifiedImoVessel } from '../../data/imoVesselsRegistry';
import type { QuadCoreEvaluationBundle } from '../../core/deterministicQuadEngine';
import type {
  AssistantActionDispatchers,
  AssistantScreenContext,
} from '../../voice/dualBrainAssistant';
import { SELF_DRAWING_COPY } from './selfDrawingCopy';

export interface SelfDrawingWorkspaceProps {
  readonly route?: ComputedSeaRoute | null;
  readonly vessel?: VerifiedImoVessel | null;
  readonly evalBundle?: QuadCoreEvaluationBundle | null;
  readonly screenContext?: AssistantScreenContext;
  readonly dispatchers?: AssistantActionDispatchers;
  /** Optional injected tool runner for deterministic unit/E2E testing (zero network calls). */
  readonly toolRunner?: SelfDrawingToolRunner;
  /** Optional injected model planner for novel-question schema gate tests. */
  readonly modelPlanner?: SelfDrawingModelPlanner;
  /** Optional injected storage for isolated persistence tests. */
  readonly storage?: StorageLike | null;
  /** Optional initial question to draw immediately when mounted. */
  readonly initialQuestion?: string;
}

const SURFACE_OUTER: React.CSSProperties = {
  background: '#040B14',
  color: '#F8FAFC',
  border: '1px solid #2A4365',
  borderRadius: '0px',
  padding: '16px',
  display: 'flex',
  flexDirection: 'column',
  gap: '16px',
  width: '100%',
  boxSizing: 'border-box',
};

const SURFACE_CARD: React.CSSProperties = {
  background: '#071729',
  color: '#F8FAFC',
  border: '1px solid #2A4365',
  borderRadius: '0px',
  padding: '14px',
  display: 'flex',
  flexDirection: 'column',
  gap: '10px',
  boxSizing: 'border-box',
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

const BTN_PRIMARY_SLATE: React.CSSProperties = {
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

// GOLD IS RESERVED STRICTLY FOR THE SINGLE DECISION BUTTON
const BTN_DECISION_GOLD: React.CSSProperties = {
  background: '#E6C98F',
  color: '#050C17',
  border: '1px solid #F5E7C6',
  borderRadius: '0px',
  minHeight: '44px',
  padding: '10px 18px',
  fontSize: '15px',
  fontWeight: 700,
  cursor: 'pointer',
};

const INPUT_STYLE: React.CSSProperties = {
  background: '#02070E',
  color: '#F8FAFC',
  border: '1px solid #4E6E91',
  borderRadius: '0px',
  minHeight: '44px',
  padding: '10px 12px',
  fontSize: '15px',
  boxSizing: 'border-box',
  minWidth: 0,
};

const MetricListGrid: React.FC<{
  readonly metrics: readonly BoundMetricValue[];
  readonly refPrefix: string;
}> = ({ metrics, refPrefix }) => (
  <div
    style={{
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))',
      gap: '10px',
    }}
  >
    {metrics.map((m) => (
      <div
        key={m.key}
        data-testid={`self-drawing-metric-${m.key}`}
        data-ref-key={m.refKey}
        style={{
          background: '#040E1A',
          border: '1px solid #1E3A5F',
          borderRadius: '0px',
          padding: '10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: '4px',
          minWidth: 0,
        }}
      >
        <span style={{ fontSize: '14px', color: '#CBD5E1', fontWeight: 500 }}>{m.label}</span>
        <strong
          style={{
            fontSize: '17px',
            color: '#F8FAFC',
            fontWeight: 700,
            overflowWrap: 'anywhere',
          }}
        >
          {m.formatted}
        </strong>
        <span
          style={{
            fontSize: '14px',
            color: '#94A3B8',
            fontFamily: 'var(--caelus-font-mono, monospace)',
            overflowWrap: 'anywhere',
          }}
        >
          {`${refPrefix} ${m.refKey}`}
        </span>
      </div>
    ))}
  </div>
);

export const SelfDrawingWorkspace: React.FC<SelfDrawingWorkspaceProps> = ({
  route = null,
  vessel = null,
  dispatchers,
  toolRunner,
  modelPlanner,
  storage,
  initialQuestion = '',
}) => {
  const { locale, uiLocale } = useI18n();
  const copy = useK7DomainCopy('selfDrawing', SELF_DRAWING_COPY, uiLocale);

  const [questionInput, setQuestionInput] = useState<string>(initialQuestion);
  const [busy, setBusy] = useState<boolean>(false);
  const [activeQuestion, setActiveQuestion] = useState<string>('');
  const [activeShapeKey, setActiveShapeKey] = useState<string>('');
  const [activeMode, setActiveMode] = useState<ExecuteSelfDrawingResult['resolutionMode'] | null>(null);
  const [activeSpec, setActiveSpec] = useState<SelfDrawingLayoutSpec | null>(null);
  const [activeToolBag, setActiveToolBag] = useState<ToolResultBag>({});
  const [bindOutcome, setBindOutcome] = useState<SelfDrawingBindOutcome | null>(null);

  const [pinTitleInput, setPinTitleInput] = useState<string>('');
  const [pinnedViews, setPinnedViews] = useState<PinnedSelfDrawingView[]>(() =>
    listPinnedSelfDrawingViews(storage)
  );
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState<string>('');
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const defaultToolRunner = useMemo(
    () =>
      createLiveSelfDrawingToolRunner({
        activeOriginUnlocode: route?.origin.unlocode ?? null,
        activeDestinationUnlocode: route?.destination.unlocode ?? null,
        activeVesselImo: vessel?.imo ?? null,
        activeVesselDraftM:
          vessel && vessel.hasVerifiedParticulars && vessel.draftMeters > 0 ? vessel.draftMeters : null,
        activeSpeedKnots:
          vessel && vessel.serviceSpeedKnots > 0 ? vessel.serviceSpeedKnots : null,
      }),
    [route, vessel]
  );

  const activeRunner = toolRunner ?? defaultToolRunner;

  const runQuestion = useCallback(
    async (rawQ: string) => {
      const q = rawQ.trim();
      if (!q || busy) return;
      setBusy(true);
      setActionNotice(null);
      try {
        const res = await executeSelfDrawingQuestion({
          question: q,
          locale,
          toolRunner: activeRunner,
          modelPlanner,
        });
        setActiveQuestion(q);
        setActiveShapeKey(res.shapeKey);
        setActiveMode(res.resolutionMode);
        setActiveSpec(res.spec);
        setActiveToolBag(res.toolBag);
        setBindOutcome(res.bindOutcome);
        if (res.bindOutcome.status === 'ready') {
          setPinTitleInput(res.bindOutcome.layout.world.primaryLabel.slice(0, 60));
        }
      } finally {
        setBusy(false);
      }
    },
    [activeRunner, busy, locale, modelPlanner]
  );

  useEffect(() => {
    if (initialQuestion.trim()) {
      void runQuestion(initialQuestion);
    }
    // Run once on initial mount when initialQuestion is supplied
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePinCurrent = () => {
    if (!activeSpec || !bindOutcome || bindOutcome.status !== 'ready') return;
    const candidateTitle = (pinTitleInput.trim() || bindOutcome.layout.headline).slice(0, 80);
    try {
      pinSelfDrawingView(
        {
          title: candidateTitle,
          question: activeQuestion || bindOutcome.layout.headline,
          shapeKey: activeShapeKey || 'manual_pin',
          spec: activeSpec,
          lastVerifiedToolBag: activeToolBag,
        },
        storage
      );
      setPinnedViews(listPinnedSelfDrawingViews(storage));
    } catch {
      // ignore invalid empty title
    }
  };

  const handleOpenPinned = async (view: PinnedSelfDrawingView) => {
    setQuestionInput(view.question);
    setActiveQuestion(view.question);
    setActiveShapeKey(view.shapeKey);
    setActiveSpec(view.spec);
    setActiveMode('model_free_cached');
    if (view.lastVerifiedToolBag) {
      setActiveToolBag(view.lastVerifiedToolBag);
      setBindOutcome(bindSelfDrawingLayout(view.spec, view.lastVerifiedToolBag, locale));
    } else {
      await runQuestion(view.question);
    }
  };

  const handleSaveRename = (id: string) => {
    if (!renameText.trim()) return;
    try {
      renamePinnedSelfDrawingView(id, renameText, { storage });
      setPinnedViews(listPinnedSelfDrawingViews(storage));
      setRenamingId(null);
      setRenameText('');
    } catch {
      // keep editing if invalid
    }
  };

  const handleRemovePinned = (id: string) => {
    removePinnedSelfDrawingView(id, storage);
    setPinnedViews(listPinnedSelfDrawingViews(storage));
    if (renamingId === id) {
      setRenamingId(null);
      setRenameText('');
    }
  };

  const handleDecisionAction = (actionId: SelfDrawingDecisionActionId, targetValue: string | null) => {
    if (typeof window === 'undefined') return;
    switch (actionId) {
      case 'open_route': {
        if (targetValue && route?.origin) {
          const dest = getPortByUnlocode(targetValue);
          if (dest && dispatchers?.onOpenRoute && dest.unlocode !== route.origin.unlocode) {
            dispatchers.onOpenRoute(route.origin, dest);
            return;
          }
        }
        window.location.hash = targetValue ? `#/agencies?dest=${encodeURIComponent(targetValue)}` : '#/passage';
        setActionNotice(targetValue ? `→ ${targetValue}` : '→ #/passage');
        return;
      }
      case 'open_port_entry': {
        window.location.hash = targetValue ? `#/agencies?dest=${encodeURIComponent(targetValue)}` : '#/agencies';
        setActionNotice(targetValue ? `→ ${targetValue}` : '→ #/agencies');
        return;
      }
      case 'open_marketplace_rfq': {
        window.location.hash = targetValue ? `#/agencies?dest=${encodeURIComponent(targetValue)}` : '#/agencies';
        setActionNotice(targetValue ? `→ ${targetValue}` : '→ #/agencies');
        return;
      }
      case 'open_fuel_emissions': {
        window.location.hash = '#/work/fuel_emissions';
        setActionNotice('→ #/work/fuel_emissions');
        return;
      }
      case 'open_straits': {
        window.location.hash = '#/straits';
        setActionNotice('→ #/straits');
        return;
      }
      case 'open_fleet_vessel': {
        window.location.hash = targetValue ? `#/fleet?imo=${encodeURIComponent(targetValue)}` : '#/fleet';
        setActionNotice(targetValue ? `→ IMO ${targetValue}` : '→ #/fleet');
        return;
      }
    }
  };

  const modeBadge =
    activeMode === 'model_free_cached'
      ? copy.modeModelFreeCached
      : activeMode === 'model_free_fresh'
        ? copy.modeModelFreeFresh
        : activeMode === 'model_validated'
          ? copy.modeModelValidated
          : null;

  return (
    <section
      data-testid="self-drawing-workspace"
      aria-label={copy.sectionTitle}
      style={SURFACE_OUTER}
    >
      {/* Header */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <h2 style={{ margin: 0, fontSize: '19px', fontWeight: 700, color: '#F8FAFC' }}>
          {copy.sectionTitle}
        </h2>
        <p style={{ margin: 0, fontSize: '14px', color: '#CBD5E1', lineHeight: 1.5 }}>
          {copy.sectionSubtitle}
        </p>
      </div>

      {/* Question Bar */}
      <form
        data-testid="self-drawing-form"
        onSubmit={(e) => {
          e.preventDefault();
          void runQuestion(questionInput);
        }}
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '8px',
          alignItems: 'stretch',
        }}
      >
        <input
          type="text"
          data-testid="self-drawing-input"
          aria-label={copy.inputLabel}
          placeholder={copy.inputPlaceholder}
          value={questionInput}
          onChange={(e) => setQuestionInput(e.target.value)}
          style={{ ...INPUT_STYLE, flex: '1 1 240px' }}
        />
        <button
          type="submit"
          data-testid="self-drawing-submit-btn"
          disabled={busy || !questionInput.trim()}
          style={{
            ...BTN_PRIMARY_SLATE,
            opacity: busy || !questionInput.trim() ? 0.55 : 1,
          }}
        >
          {busy ? copy.busyBtn : copy.submitBtn}
        </button>
      </form>

      {/* Quick realistic operator question chips */}
      <div
        role="group"
        aria-label={copy.inputLabel}
        style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}
      >
        {copy.samplePrompts.map((prompt, idx) => (
          <button
            key={prompt}
            type="button"
            data-testid={`self-drawing-chip-${idx}`}
            disabled={busy}
            onClick={() => {
              setQuestionInput(prompt);
              void runQuestion(prompt);
            }}
            style={BTN_NEUTRAL}
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Ready / Suppressed / Empty Canvas */}
      {!bindOutcome ? (
        <div
          data-testid="self-drawing-empty"
          style={{ ...SURFACE_CARD, color: '#CBD5E1', fontSize: '14px', lineHeight: 1.5 }}
        >
          {copy.emptyStateNote}
        </div>
      ) : bindOutcome.status === 'suppressed' ? (
        <div
          role="status"
          data-testid="self-drawing-suppressed"
          style={{
            ...SURFACE_CARD,
            borderColor: '#64748B',
            background: '#0A192F',
          }}
        >
          <strong style={{ fontSize: '16px', color: '#F8FAFC' }}>{copy.suppressedTitle}</strong>
          <p style={{ margin: 0, fontSize: '15px', color: '#E2E8F0', lineHeight: 1.55 }}>
            {bindOutcome.honestMessage}
          </p>
        </div>
      ) : (
        <div
          data-testid="self-drawing-canvas"
          data-screen-kind={bindOutcome.layout.screenKind}
          style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
        >
          {/* Drawn Headline + Resolution Badge + Pin View Form */}
          <div
            style={{
              ...SURFACE_CARD,
              flexDirection: 'row',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0, flex: '1 1 240px' }}>
              <h3
                data-testid="self-drawing-headline"
                style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#F8FAFC' }}
              >
                {bindOutcome.layout.headline}
              </h3>
              {modeBadge && (
                <span
                  data-testid="self-drawing-resolution-mode"
                  style={{ fontSize: '14px', color: '#93C5FD', fontWeight: 600 }}
                >
                  {modeBadge}
                </span>
              )}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
              <input
                type="text"
                data-testid="self-drawing-pin-title-input"
                aria-label={copy.pinInputPlaceholder}
                placeholder={copy.pinInputPlaceholder}
                value={pinTitleInput}
                onChange={(e) => setPinTitleInput(e.target.value)}
                style={{ ...INPUT_STYLE, width: '200px' }}
              />
              <button
                type="button"
                data-testid="self-drawing-pin-btn"
                onClick={handlePinCurrent}
                style={BTN_NEUTRAL}
              >
                {copy.pinBtn}
              </button>
            </div>
          </div>

          {/* 1. World Viewport */}
          <div data-testid="self-drawing-world" style={SURFACE_CARD}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '8px' }}>
              <span style={{ fontSize: '14px', fontWeight: 700, color: '#93C5FD' }}>
                {`${copy.componentTitles.world_viewport} · ${bindOutcome.layout.world.title}`}
              </span>
              {bindOutcome.layout.world.latitude !== null && bindOutcome.layout.world.longitude !== null && (
                <span style={{ fontSize: '14px', color: '#CBD5E1', fontFamily: 'var(--caelus-font-mono, monospace)' }}>
                  {`${copy.coordsLabel}: ${bindOutcome.layout.world.latitude.toFixed(3)}°, ${bindOutcome.layout.world.longitude.toFixed(3)}°`}
                </span>
              )}
            </div>
            <div style={{ fontSize: '18px', fontWeight: 700, color: '#F8FAFC' }}>
              {bindOutcome.layout.world.primaryLabel}
              {bindOutcome.layout.world.secondaryLabel
                ? ` · ${bindOutcome.layout.world.secondaryLabel}`
                : ''}
            </div>
            <MetricListGrid metrics={bindOutcome.layout.world.metrics} refPrefix={copy.refBadgePrefix} />
          </div>

          {/* 2. Approved Domain Component Panels */}
          {bindOutcome.layout.panels.map((panel) => (
            <div
              key={panel.component}
              data-testid={`self-drawing-panel-${panel.component}`}
              style={SURFACE_CARD}
            >
              <div style={{ fontSize: '15px', fontWeight: 700, color: '#E2E8F0' }}>
                {`${copy.componentTitles[panel.component]} · ${panel.title}`}
              </div>
              <MetricListGrid metrics={panel.metrics} refPrefix={copy.refBadgePrefix} />
              {panel.list && (
                <div style={{ width: '100%', overflowX: 'auto' }}>
                  <table
                    style={{
                      width: '100%',
                      borderCollapse: 'collapse',
                      fontSize: '14px',
                      color: '#F8FAFC',
                    }}
                  >
                    <thead>
                      <tr>
                        {panel.list.headers.map((h) => (
                          <th
                            key={h.field}
                            style={{
                              textAlign: 'start',
                              padding: '8px 10px',
                              borderBottom: '1px solid #334155',
                              color: '#CBD5E1',
                              fontSize: '14px',
                            }}
                          >
                            {h.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {panel.list.rows.map((row, rIdx) => (
                        <tr key={`${panel.list!.rowsRefKey}-${rIdx}`}>
                          {row.map((cell) => (
                            <td
                              key={cell.refKey}
                              data-ref-key={cell.refKey}
                              style={{
                                padding: '8px 10px',
                                borderBottom: '1px solid #1E293B',
                                fontSize: '14px',
                                overflowWrap: 'anywhere',
                              }}
                            >
                              {cell.formatted}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}

          {/* 3. Two Scenarios Side by Side */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#CBD5E1' }}>
              {copy.scenariosSectionTitle}
            </h4>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))',
                gap: '12px',
              }}
            >
              {bindOutcome.layout.scenarios.map((sc) => (
                <div
                  key={sc.scenarioKey}
                  data-testid={`self-drawing-scenario-${sc.scenarioKey}`}
                  style={SURFACE_CARD}
                >
                  <strong style={{ fontSize: '16px', color: '#F8FAFC' }}>{sc.title}</strong>
                  <p style={{ margin: 0, fontSize: '14px', color: '#CBD5E1', lineHeight: 1.45 }}>
                    {sc.summary}
                  </p>
                  <MetricListGrid metrics={sc.metrics} refPrefix={copy.refBadgePrefix} />
                </div>
              ))}
            </div>
          </div>

          {/* 4. Single Decision Block — ONLY PLACE WITH GOLD BUTTON */}
          <div
            data-testid="self-drawing-decision"
            style={{
              ...SURFACE_CARD,
              background: '#08182B',
              borderColor: '#4E6E91',
            }}
          >
            <span style={{ fontSize: '14px', fontWeight: 700, color: '#CBD5E1' }}>
              {bindOutcome.layout.decision.title}
            </span>
            <strong
              data-testid="self-drawing-decision-verdict"
              data-ref-key={bindOutcome.layout.decision.verdictRefKey}
              style={{ fontSize: '18px', color: '#F8FAFC' }}
            >
              {bindOutcome.layout.decision.verdictText}
            </strong>
            <p style={{ margin: 0, fontSize: '14px', color: '#CBD5E1', lineHeight: 1.5 }}>
              {bindOutcome.layout.decision.rationale}
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px', marginTop: '4px' }}>
              <button
                type="button"
                data-testid="self-drawing-decision-action"
                onClick={() =>
                  handleDecisionAction(
                    bindOutcome.layout.decision.actionId,
                    bindOutcome.layout.decision.targetValue
                  )
                }
                style={BTN_DECISION_GOLD}
              >
                {bindOutcome.layout.decision.actionLabel}
              </button>
              {actionNotice && (
                <span data-testid="self-drawing-action-notice" style={{ fontSize: '14px', color: '#CBD5E1' }}>
                  {actionNotice}
                </span>
              )}
            </div>
          </div>

          {/* 5. Provenance Sources */}
          <div data-testid="self-drawing-sources" style={{ ...SURFACE_CARD, gap: '6px' }}>
            <strong style={{ fontSize: '14px', color: '#CBD5E1' }}>{copy.sourcesLabel}</strong>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
              {bindOutcome.sources.map((src) => (
                <a
                  key={`${src.toolId}-${src.sourceUrl}`}
                  href={src.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontSize: '14px', color: '#93C5FD', textDecoration: 'underline' }}
                >
                  {`${src.sourceLabel} (${src.toolId})`}
                </a>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 8.4 Saved / Pinned Views Shelf */}
      <div data-testid="self-drawing-pinned-list" style={SURFACE_CARD}>
        <strong style={{ fontSize: '15px', color: '#F8FAFC' }}>{copy.pinnedSectionTitle}</strong>
        {pinnedViews.length === 0 ? (
          <p style={{ margin: 0, fontSize: '14px', color: '#CBD5E1' }}>{copy.pinnedEmptyNote}</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {pinnedViews.map((pv) => (
              <div
                key={pv.id}
                data-testid={`self-drawing-pinned-item-${pv.id}`}
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '10px 12px',
                  background: '#040E1A',
                  border: '1px solid #1E3A5F',
                  borderRadius: '0px',
                }}
              >
                {renamingId === pv.id ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', flex: '1 1 260px' }}>
                    <input
                      type="text"
                      data-testid={`self-drawing-rename-input-${pv.id}`}
                      value={renameText}
                      onChange={(e) => setRenameText(e.target.value)}
                      style={{ ...INPUT_STYLE, flex: '1 1 160px' }}
                    />
                    <button
                      type="button"
                      data-testid={`self-drawing-rename-save-${pv.id}`}
                      onClick={() => handleSaveRename(pv.id)}
                      style={BTN_PRIMARY_SLATE}
                    >
                      {copy.saveRenameBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(null);
                        setRenameText('');
                      }}
                      style={BTN_NEUTRAL}
                    >
                      {copy.cancelRenameBtn}
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0, flex: '1 1 200px' }}>
                    <strong style={{ fontSize: '15px', color: '#F8FAFC', overflowWrap: 'anywhere' }}>
                      {pv.title}
                    </strong>
                    <span style={{ fontSize: '14px', color: '#CBD5E1', overflowWrap: 'anywhere' }}>
                      {pv.question}
                    </span>
                  </div>
                )}

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  <button
                    type="button"
                    data-testid={`self-drawing-open-pinned-${pv.id}`}
                    onClick={() => void handleOpenPinned(pv)}
                    style={BTN_NEUTRAL}
                  >
                    {copy.openPinnedBtn}
                  </button>
                  <button
                    type="button"
                    data-testid={`self-drawing-rename-btn-${pv.id}`}
                    onClick={() => {
                      setRenamingId(pv.id);
                      setRenameText(pv.title);
                    }}
                    style={BTN_NEUTRAL}
                  >
                    {copy.renamePinnedBtn}
                  </button>
                  <button
                    type="button"
                    data-testid={`self-drawing-remove-btn-${pv.id}`}
                    onClick={() => handleRemovePinned(pv.id)}
                    style={BTN_NEUTRAL}
                  >
                    {copy.removePinnedBtn}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
