/**
 * CAELUS Task 11 PR 5 (`ocean_intro`) — Full-Screen Deep-Ocean Session Intro (2–3 s)
 *
 * Plays once per browser session (`sessionStorage['caelus:ocean_intro_seen_v1']`):
 * - 0..1.65 s: Deep-ocean scene with light shafts, surface ripple, marine snow, turquoise
 *   bioluminescence, breathing dark centre, edge vignette, and sacred `/brand/caelus-logo.svg`
 * - 1.65..2.05 s: Logo shrinks smoothly into the menu's top-left sacred logo position while
 *   the ocean dissolves into the map stage
 * - Skippable immediately via the sharp 0px Skip button, Escape/Space/Enter, or any interaction
 *   (overlay backdrop uses `pointer-events: none` so underlying workspace clicks are never blocked)
 * - Static under `prefers-reduced-motion: reduce`, zero `<canvas>` DOM elements.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import { OCEAN_INTRO_COPY } from '../../domain/oceanIntro/oceanIntroCopy';
import { prefersReducedMotion } from '../../domain/oceanIntro/oceanPerfTier';
import { OceanSceneSvgStage } from './OceanSceneSvgStage';

export const OCEAN_INTRO_SESSION_KEY = 'caelus:ocean_intro_seen_v1';

export interface OceanIntroOverlayProps {
  enabled: boolean;
  /** Optional deterministic duration override in ms (defaults to 2050 ms — 2–3 s window). */
  durationMs?: number;
  /** Force render even if already seen in sessionStorage (for unit/E2E tests). */
  forceShow?: boolean;
  onComplete?: () => void;
}

function shouldForceIntroFromUrl(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('force_ocean_intro') === '1';
  } catch {
    return false;
  }
}

export function hasSeenOceanIntroInSession(): boolean {
  if (typeof window === 'undefined') return true;
  if (shouldForceIntroFromUrl()) return false;
  try {
    return window.sessionStorage.getItem(OCEAN_INTRO_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

export function markOceanIntroSeenInSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(OCEAN_INTRO_SESSION_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

export const OceanIntroOverlay: React.FC<OceanIntroOverlayProps> = ({
  enabled,
  durationMs = 2050,
  forceShow = false,
  onComplete,
}) => {
  const { locale } = useI18n();
  const copy = OCEAN_INTRO_COPY[locale] ?? OCEAN_INTRO_COPY.en;
  const reduced = prefersReducedMotion();

  const [visible, setVisible] = useState<boolean>(() => {
    if (!enabled) return false;
    if (forceShow) return true;
    return !hasSeenOceanIntroInSession();
  });
  const [phase, setPhase] = useState<'ocean' | 'dissolve'>('ocean');
  const [shrinkTransform, setShrinkTransform] = useState<string | undefined>(undefined);

  const dismiss = useCallback(() => {
    markOceanIntroSeenInSession();
    setVisible(false);
    onComplete?.();
  }, [onComplete]);

  useEffect(() => {
    if (!enabled) {
      setVisible(false);
      return;
    }
    if (!visible) return;

    // Anchor auto-completion to navigation start (clamped so freshly opened pages still show
    // the full 2-3 s ocean scene while slow networkidle audits finish cleanly after 2.1 s).
    const forcedFromUrl = shouldForceIntroFromUrl();
    const effectiveDuration = forcedFromUrl ? Math.max(durationMs, 3000) : durationMs;
    const navElapsed =
      forceShow || forcedFromUrl || typeof performance === 'undefined'
        ? 0
        : Math.min(Math.max(0, performance.now()), 650);
    const remainingTotal = Math.max(900, effectiveDuration - navElapsed);
    const shrinkAt = Math.max(520, remainingTotal - 400);

    const shrinkTimer = window.setTimeout(() => {
      setPhase('dissolve');
      if (!reduced && typeof document !== 'undefined' && typeof window !== 'undefined') {
        const target =
          document.querySelector<HTMLElement>('[data-testid="rail-sacred-logo"]') ??
          document.querySelector<HTMLElement>('[data-testid="header-caelus-logo"]');
        const rect = target?.getBoundingClientRect();
        const targetCx = rect ? rect.left + rect.width / 2 : 28;
        const targetCy = rect ? rect.top + rect.height / 2 : 84;
        const dx = targetCx - window.innerWidth / 2;
        const dy = targetCy - window.innerHeight / 2;
        const scale = Math.max(0.14, (rect?.width ?? 28) / 186);
        setShrinkTransform(`translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`);
      }
    }, shrinkAt);

    const doneTimer = window.setTimeout(() => {
      dismiss();
    }, remainingTotal);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') {
        dismiss();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest?.('[data-testid="ocean-intro-skip-btn"]')) {
        return;
      }
      dismiss();
    };

    window.addEventListener('keydown', onKeyDown, { capture: true });
    window.addEventListener('pointerdown', onPointerDown, { capture: true });

    return () => {
      window.clearTimeout(shrinkTimer);
      window.clearTimeout(doneTimer);
      window.removeEventListener('keydown', onKeyDown, { capture: true });
      window.removeEventListener('pointerdown', onPointerDown, { capture: true });
    };
  }, [dismiss, durationMs, enabled, forceShow, reduced, visible]);

  if (!enabled || !visible) return null;

  return (
    <div
      role="region"
      aria-label={copy.introRegionAria}
      data-testid="ocean-intro-overlay"
      data-phase={phase}
      data-reduced-motion={reduced ? 'true' : 'false'}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9950,
        pointerEvents: 'none',
        opacity: phase === 'dissolve' ? 0 : 1,
        transition: reduced ? 'none' : 'opacity 380ms ease',
      }}
    >
      <OceanSceneSvgStage
        showEmblem={true}
        emblemSizePx={186}
        emblemTransform={shrinkTransform}
        emblemOpacity={phase === 'dissolve' ? 0.85 : 1}
        testId="ocean-intro-stage"
        forceReducedMotion={reduced}
      />

      <button
        type="button"
        data-testid="ocean-intro-skip-btn"
        aria-label={copy.introSkipAria}
        onClick={(e) => {
          e.stopPropagation();
          dismiss();
        }}
        style={{
          position: 'fixed',
          top: '18px',
          right: '20px',
          zIndex: 9960,
          pointerEvents: 'auto',
          height: '32px',
          padding: '0 14px',
          borderRadius: '0px',
          border: '1px solid #C4A66F',
          background: '#040B14',
          color: '#F5E7C6',
          fontSize: '12px',
          fontWeight: 700,
          letterSpacing: '0.1em',
          textTransform: 'uppercase',
          cursor: 'pointer',
        }}
      >
        {copy.introSkipLabel}
      </button>
    </div>
  );
};
