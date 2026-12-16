/**
 * CAELUS Task 11 PR 5 (`ocean_intro`) — Delayed Ocean Loading Moment (> 1 s)
 *
 * Shows crisp skeleton cards for fast loads (`<= 1000 ms`), and transitions smoothly into a
 * compact deep-ocean scene ONLY when a load persists beyond 1 second. Zero `<canvas>` elements.
 */
import React, { Suspense, lazy, useEffect, useState } from 'react';
import { SkeletonCard } from '../ui/SkeletonCard';

const OceanSceneSvgStageLazy = lazy(() =>
  import('./OceanSceneSvgStage').then((m) => ({ default: m.OceanSceneSvgStage }))
);

export interface DelayedOceanLoadFallbackProps {
  /** Whether the `ocean_intro` feature flag is active. */
  oceanEnabled?: boolean;
  /** Optional accessible label describing what is loading. */
  label?: string;
  /** Threshold in ms before promoting skeleton cards to the compact ocean scene (default 1000 ms). */
  delayMs?: number;
}

export const DelayedOceanLoadFallback: React.FC<DelayedOceanLoadFallbackProps> = ({
  oceanEnabled = true,
  label,
  delayMs = 1000,
}) => {
  const [showOcean, setShowOcean] = useState<boolean>(false);

  useEffect(() => {
    if (!oceanEnabled) return;
    const timer = window.setTimeout(() => {
      setShowOcean(true);
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [delayMs, oceanEnabled]);

  if (!oceanEnabled || !showOcean) {
    return (
      <div
        data-testid="ocean-skeleton-before-1s"
        style={{
          display: 'grid',
          gap: '12px',
          padding: '16px',
          width: '100%',
        }}
      >
        <SkeletonCard lines={3} minHeight="116px" />
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="ocean-delayed-loader"
      style={{
        position: 'relative',
        width: '100%',
        minHeight: '220px',
        height: '100%',
        border: '1px solid var(--caelus-border-subtle, #16304D)',
        borderRadius: '0px',
        background: '#02050A',
        overflow: 'hidden',
      }}
    >
      <Suspense fallback={<SkeletonCard lines={2} minHeight="116px" />}>
        <OceanSceneSvgStageLazy
          showEmblem={true}
          compact={true}
          emblemSizePx={64}
          testId="ocean-delayed-loader-stage"
        />
      </Suspense>
      {label && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: '16px',
            textAlign: 'center',
            fontSize: '12px',
            fontWeight: 600,
            letterSpacing: '0.08em',
            color: '#F5E7C6',
            pointerEvents: 'none',
          }}
        >
          {label}
        </div>
      )}
    </div>
  );
};
