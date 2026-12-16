/**
 * CAELUS Task 11 PR 5 (`ocean_intro`) — Deep-Ocean Scene Stage (Zero `<canvas>`, Pure GPU SVG)
 *
 * Faithfully reproduces the owner-approved `public/brand/logo-okyanus-sahnesi.html`:
 * - Deep abyss `#02050a`, sapphire radial nebula, vertical depth gradient
 * - 9 swaying light shafts descending from the surface
 * - 3 surface ripple curves at the waterline
 * - Drifting marine snow + turquoise bioluminescence orbs (scaled by Intel UHD 620 perf tier)
 * - Breathing dark centre void + radial edge vignette
 * - Byte-identical sacred `/brand/caelus-logo.svg` with soft sapphire/gold glow only
 *   (no stars, no extra symbols, no crescent copies, no border)
 * - Renders zero `<canvas>` DOM nodes so every screen respects the strict `canvasCount <= 1` gate.
 */
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  createFpsDegradationWatchdog,
  getOceanPerfBudget,
  resolveInitialOceanPerfTier,
  type OceanPerfTier,
} from '../../domain/oceanIntro/oceanPerfTier';

interface SnowParticle {
  readonly id: number;
  readonly x0: number;
  readonly y0: number;
  readonly speed: number;
  readonly z: number;
  readonly phase: number;
  readonly freq: number;
  readonly biolum: boolean;
}

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildParticles(count: number): readonly SnowParticle[] {
  const rand = seededRandom(0x0cae1055);
  const out: SnowParticle[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push({
      id: i,
      x0: rand(),
      y0: rand(),
      speed: rand() * 0.036 + 0.012,
      z: rand(),
      phase: rand() * Math.PI * 2,
      freq: rand() * 2 + 0.3,
      biolum: rand() < 0.09,
    });
  }
  return out;
}

export interface OceanSceneSvgStageProps {
  /** Render centered byte-identical sacred `/brand/caelus-logo.svg` with soft glow. */
  showEmblem?: boolean;
  /** Compact mode for >1 s loading scenes. */
  compact?: boolean;
  /** Transparent screen-blend overlay mode for 3D Fleet Studio background depth. */
  studioOverlay?: boolean;
  /** Optional inline transform applied to the centered emblem (used for intro shrink-to-rail). */
  emblemTransform?: string;
  /** Optional emblem scale/opacity override during dissolve. */
  emblemOpacity?: number;
  /** Optional emblem width in px. */
  emblemSizePx?: number;
  /** Optional testid on root element. */
  testId?: string;
  /** Optional override for reduced-motion (useful for deterministic unit tests). */
  forceReducedMotion?: boolean;
}

const VIEW_W = 1000;
const VIEW_H = 625;

export const OceanSceneSvgStage: React.FC<OceanSceneSvgStageProps> = ({
  showEmblem = true,
  compact = false,
  studioOverlay = false,
  emblemTransform,
  emblemOpacity = 1,
  emblemSizePx,
  testId = 'ocean-scene-svg-stage',
  forceReducedMotion,
}) => {
  const uid = useId().replace(/:/g, '');
  const [tier, setTier] = useState<OceanPerfTier>(() =>
    resolveInitialOceanPerfTier(forceReducedMotion)
  );
  const [timeSec, setTimeSec] = useState<number>(0);
  const [pointerShift, setPointerShift] = useState<{ mx: number; my: number }>({ mx: 0, my: 0 });
  const tierRef = useRef<OceanPerfTier>(tier);
  tierRef.current = tier;

  const budget = useMemo(() => getOceanPerfBudget(tier), [tier]);
  const particleCount = compact
    ? Math.max(12, Math.floor(budget.snowParticles * 0.45))
    : studioOverlay
      ? Math.max(18, Math.floor(budget.snowParticles * 0.55))
      : budget.snowParticles;

  const particles = useMemo(() => buildParticles(particleCount), [particleCount]);

  useEffect(() => {
    if (!budget.animated) return;
    let rafId = 0;
    let startMs = 0;
    let lastPaintMs = 0;
    const watchdog = createFpsDegradationWatchdog(tierRef.current, (next) => {
      setTier(next);
    });
    const minFrameMs = tierRef.current === 'balanced' ? 32 : 16;

    const tick = (nowMs: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (typeof document !== 'undefined' && document.hidden) return;
      watchdog.sampleFrame(nowMs);
      if (startMs === 0) startMs = nowMs;
      if (nowMs - lastPaintMs < minFrameMs) return;
      lastPaintMs = nowMs;
      setTimeSec((nowMs - startMs) / 1000);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [budget.animated]);

  useEffect(() => {
    if (!budget.animated || compact || studioOverlay) return;
    const onMove = (e: PointerEvent) => {
      if (typeof window === 'undefined' || window.innerWidth <= 0 || window.innerHeight <= 0) return;
      setPointerShift({
        mx: e.clientX / window.innerWidth - 0.5,
        my: e.clientY / window.innerHeight - 0.5,
      });
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [budget.animated, compact, studioOverlay]);

  const t = budget.animated ? timeSec : 0;
  const cx = VIEW_W / 2 + pointerShift.mx * 34;
  const cy = VIEW_H / 2 + pointerShift.my * 28;
  const breath = 0.5 + 0.5 * Math.sin(t * 0.35);
  const resolvedEmblemPx = emblemSizePx ?? (compact ? 64 : 186);

  const shafts = useMemo(() => {
    const count = compact ? 5 : 9;
    return Array.from({ length: count }, (_, k) => {
      const denom = Math.max(1, count - 1);
      const x0 = VIEW_W * (k / denom) + Math.sin(t * 0.13 + k * 1.7) * VIEW_W * 0.08;
      const w = VIEW_W * (0.03 + 0.04 * (0.5 + 0.5 * Math.sin(t * 0.21 + k)));
      const al = (0.045 + 0.04 * Math.sin(t * 0.3 + k * 2.1)) * (studioOverlay ? 0.65 : 1);
      const bx = cx + (x0 - cx) * 0.15;
      const points = `${(x0 - w).toFixed(1)},0 ${(x0 + w).toFixed(1)},0 ${(bx + w * 0.22).toFixed(1)},${VIEW_H} ${(bx - w * 0.22).toFixed(1)},${VIEW_H}`;
      return { k, points, opacity: Math.max(0.012, al) };
    });
  }, [compact, cx, studioOverlay, t]);

  const ripples = useMemo(() => {
    return [0, 1, 2].map((i) => {
      const pts: string[] = [];
      for (let x = 0; x <= VIEW_W; x += 25) {
        const y =
          VIEW_H * 0.04 +
          i * 7 +
          Math.sin(x * 0.008 + t * 0.8 + i) * 5.2 +
          Math.sin(x * 0.021 - t * 0.5) * 2.6;
        pts.push(`${x === 0 ? 'M' : 'L'}${x},${y.toFixed(1)}`);
      }
      return { i, d: pts.join(' ') };
    });
  }, [t]);

  return (
    <div
      data-testid={testId}
      data-ocean-tier={tier}
      data-reduced-motion={!budget.animated ? 'true' : 'false'}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        background: studioOverlay ? 'transparent' : '#02050A',
        mixBlendMode: studioOverlay ? 'screen' : undefined,
        pointerEvents: 'none',
      }}
    >
      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'block',
        }}
      >
        <defs>
          <radialGradient id={`${uid}-nebula`} cx="50%" cy="50%" r="65%">
            <stop offset="0%" stopColor="rgba(20, 70, 120, 0.34)" />
            <stop offset="50%" stopColor="rgba(6, 40, 60, 0.14)" />
            <stop offset="100%" stopColor="rgba(0, 0, 0, 0)" />
          </radialGradient>
          <linearGradient id={`${uid}-sea`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgba(14, 78, 146, 0.24)" />
            <stop offset="38%" stopColor="rgba(7, 23, 41, 0.16)" />
            <stop offset="100%" stopColor="rgba(0, 3, 8, 0.34)" />
          </linearGradient>
          <linearGradient id={`${uid}-shaft`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgba(120, 190, 255, 0.92)" />
            <stop offset="100%" stopColor="rgba(120, 190, 255, 0)" />
          </linearGradient>
          <radialGradient id={`${uid}-biolum`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(80, 230, 220, 0.85)" />
            <stop offset="100%" stopColor="rgba(80, 230, 220, 0)" />
          </radialGradient>
          <radialGradient id={`${uid}-void`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={`rgba(0, 0, 0, ${(0.55 + 0.25 * breath).toFixed(2)})`} />
            <stop offset="100%" stopColor="rgba(0, 0, 0, 0)" />
          </radialGradient>
        </defs>

        {!studioOverlay && (
          <>
            <rect width={VIEW_W} height={VIEW_H} fill={`url(#${uid}-sea)`} />
            <circle cx={cx} cy={cy} r={VIEW_H * 0.72} fill={`url(#${uid}-nebula)`} />
          </>
        )}

        {/* 9 light shafts descending from the ocean surface */}
        <g>
          {shafts.map((s) => (
            <polygon
              key={s.k}
              points={s.points}
              fill={`url(#${uid}-shaft)`}
              fillOpacity={s.opacity}
            />
          ))}
        </g>

        {/* 3 surface ripple wave curves */}
        <g fill="none" stroke="rgba(150, 210, 255, 0.08)" strokeWidth="1.3">
          {ripples.map((r) => (
            <path key={r.i} d={r.d} />
          ))}
        </g>

        {/* Marine snow & turquoise bioluminescence */}
        <g>
          {particles.map((p) => {
            const yNorm = (p.y0 + t * p.speed) % 1.1 - 0.05;
            const xNorm = (p.x0 + Math.sin(t * 0.4 + p.phase) * 0.018 + 1) % 1;
            const px = xNorm * VIEW_W;
            const py = yNorm * VIEW_H;
            const tw = 0.5 + 0.5 * Math.sin(t * p.freq + p.phase);
            if (p.biolum) {
              const rad = (5 + p.z * 6.5) * (compact ? 0.75 : 1);
              return (
                <circle
                  key={p.id}
                  cx={px.toFixed(1)}
                  cy={py.toFixed(1)}
                  r={rad.toFixed(1)}
                  fill={`url(#${uid}-biolum)`}
                  fillOpacity={(0.42 * tw * (studioOverlay ? 0.75 : 1)).toFixed(2)}
                />
              );
            }
            const rad = 0.7 + p.z * 1.45;
            return (
              <circle
                key={p.id}
                cx={px.toFixed(1)}
                cy={py.toFixed(1)}
                r={rad.toFixed(2)}
                fill="rgb(200, 220, 235)"
                fillOpacity={((0.12 + 0.26 * p.z * tw) * (studioOverlay ? 0.65 : 1)).toFixed(2)}
              />
            );
          })}
        </g>

        {/* Breathing dark centre void behind the sacred crescents */}
        {!studioOverlay && showEmblem && (
          <circle cx={cx} cy={cy} r={VIEW_H * 0.22} fill={`url(#${uid}-void)`} />
        )}
      </svg>

      {/* Edge Vignette */}
      {!studioOverlay && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            background: 'radial-gradient(circle, transparent 45%, rgba(0, 0, 0, 0.85) 100%)',
          }}
        />
      )}

      {/* Byte-identical Sacred 3-Crescent Emblem with soft external glow only */}
      {showEmblem && (
        <div
          data-testid="ocean-stage-emblem-wrap"
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            width: `${resolvedEmblemPx}px`,
            height: `${resolvedEmblemPx}px`,
            marginLeft: `${-resolvedEmblemPx / 2}px`,
            marginTop: `${-resolvedEmblemPx / 2}px`,
            transform:
              emblemTransform ??
              `translate3d(${(pointerShift.mx * 12).toFixed(1)}px, ${(pointerShift.my * 12).toFixed(1)}px, 0) scale(${(1 + Math.sin(t * 0.9) * 0.012).toFixed(4)})`,
            opacity: emblemOpacity,
            transition: emblemTransform
              ? 'transform 420ms cubic-bezier(0.16, 1, 0.3, 1), opacity 360ms ease'
              : undefined,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            willChange: 'transform, opacity',
          }}
        >
          <img
            src="/brand/caelus-logo.svg"
            alt="CAELUS"
            data-testid="ocean-stage-sacred-logo"
            width={resolvedEmblemPx}
            height={resolvedEmblemPx}
            style={{
              display: 'block',
              width: '100%',
              height: '100%',
              filter:
                'drop-shadow(0 0 18px rgba(34, 121, 202, 0.65)) drop-shadow(0 0 28px rgba(245, 231, 198, 0.36))',
            }}
          />
        </div>
      )}
    </div>
  );
};
