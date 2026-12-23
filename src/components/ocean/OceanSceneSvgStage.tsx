/**
 * CAELUS Horizon & Deep-Ocean Scene Stage (`K2` Opening + PR 5 Studio/Loader Backdrops)
 *
 * - Full opening (`!studioOverlay && !compact`): renders the twilight horizon sea (`goruntuler/acilis.png`)
 *   where the brass `<PortholeEmblem>` rises from the horizon, turns toward the viewer, casts its
 *   sapphire-and-gold reflection across the rippling water below the horizon, and flies to the top bar.
 * - `compact` (`DelayedOceanLoadFallback` > 1 s) and `studioOverlay` (`FleetStudio3DRoom` backdrop):
 *   preserves the lightweight underwater light-shaft and marine-snow SVG stage.
 * - Zero `<canvas>` DOM nodes so every screen obeys `canvasCount <= 1`.
 */
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  createFpsDegradationWatchdog,
  getOceanPerfBudget,
  prefersReducedMotion,
  resolveInitialOceanPerfTier,
  type OceanPerfTier,
} from '../../domain/oceanIntro/oceanPerfTier';
import { openingPoseAt } from '../../sea/emblem';
import { PortholeEmblem } from '../brand/PortholeEmblem';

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
  /** Render centered porthole emblem backed by byte-identical `/brand/caelus-logo.svg`. */
  showEmblem?: boolean;
  /** Compact mode for >1 s loading scenes. */
  compact?: boolean;
  /** Transparent screen-blend overlay mode for 3D Fleet Studio background depth. */
  studioOverlay?: boolean;
  /** Optional inline transform applied to the emblem (used for intro fly-to-topbar). */
  emblemTransform?: string;
  /** Optional emblem opacity override during dissolve. */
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
/** Horizon height (`47.5%` from top) matching `goruntuler/acilis.png`. */
const OPENING_HORIZON_SHARE = 0.475;
const OPENING_HORIZON_Y = VIEW_H * OPENING_HORIZON_SHARE;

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
  const isHorizonOpening = !studioOverlay && !compact && showEmblem;
  const [tier, setTier] = useState<OceanPerfTier>(() => {
    if (isHorizonOpening) {
      return (forceReducedMotion ?? prefersReducedMotion()) ? 'static' : 'full';
    }
    return resolveInitialOceanPerfTier(forceReducedMotion);
  });
  const [timeSec, setTimeSec] = useState<number>(0);
  const [pointerShift, setPointerShift] = useState<{ mx: number; my: number }>({ mx: 0, my: 0 });
  const tierRef = useRef<OceanPerfTier>(tier);
  tierRef.current = tier;
  const emblemWrapRef = useRef<HTMLDivElement | null>(null);
  const emblemTransformRef = useRef<string | undefined>(emblemTransform);
  emblemTransformRef.current = emblemTransform;
  const pointerRef = useRef<{ mx: number; my: number }>({ mx: 0, my: 0 });

  const budget = useMemo(() => getOceanPerfBudget(tier), [tier]);
  const animateScene = budget.animated;

  const particleCount = compact
    ? Math.max(12, Math.floor(budget.snowParticles * 0.45))
    : studioOverlay
      ? Math.max(18, Math.floor(budget.snowParticles * 0.55))
      : isHorizonOpening
        ? 0
        : budget.snowParticles;

  const particles = useMemo(() => buildParticles(particleCount), [particleCount]);

  useEffect(() => {
    if (!animateScene) return;
    let rafId = 0;
    let startMs = 0;
    let lastPaintMs = 0;
    const watchdog = isHorizonOpening
      ? null
      : createFpsDegradationWatchdog(tierRef.current, (next) => {
          setTier(next);
        });
    const minFrameMs = tierRef.current === 'balanced' ? 32 : 16;

    const tick = (nowMs: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (typeof document !== 'undefined' && document.hidden) return;
      watchdog?.sampleFrame(nowMs);
      if (startMs === 0) startMs = nowMs;
      if (isHorizonOpening) {
        // Imperative compositor transform only: zero React re-renders and zero SVG filter invalidations.
        if (!emblemTransformRef.current && emblemWrapRef.current) {
          const elapsedSec = (nowMs - startMs) / 1000;
          const p = openingPoseAt(Math.min(1, elapsedSec / 1.45), false);
          const dx = pointerRef.current.mx * 10;
          emblemWrapRef.current.style.transform = `perspective(960px) translate3d(${dx.toFixed(1)}px, ${p.risePx.toFixed(1)}px, 0) rotateY(${p.yawDeg.toFixed(2)}deg) scale(${p.scale.toFixed(4)})`;
        }
        return;
      }
      if (nowMs - lastPaintMs < minFrameMs) return;
      lastPaintMs = nowMs;
      setTimeSec((nowMs - startMs) / 1000);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [animateScene, isHorizonOpening]);

  useEffect(() => {
    if (!animateScene || compact || studioOverlay) return;
    const onMove = (e: PointerEvent) => {
      if (typeof window === 'undefined' || window.innerWidth <= 0 || window.innerHeight <= 0) return;
      const next = {
        mx: e.clientX / window.innerWidth - 0.5,
        my: e.clientY / window.innerHeight - 0.5,
      };
      pointerRef.current = next;
      if (!isHorizonOpening) setPointerShift(next);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [animateScene, compact, isHorizonOpening, studioOverlay]);

  const [viewportEmblemPx, setViewportEmblemPx] = useState<number>(() => {
    if (typeof window === 'undefined') return 252;
    return Math.round(
      Math.min(296, Math.max(204, Math.min(window.innerWidth * 0.6, window.innerHeight * 0.39)))
    );
  });

  useEffect(() => {
    if (compact || studioOverlay || emblemSizePx != null || typeof window === 'undefined') return;
    const onResize = () => {
      setViewportEmblemPx(
        Math.round(
          Math.min(296, Math.max(204, Math.min(window.innerWidth * 0.6, window.innerHeight * 0.39)))
        )
      );
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, [compact, emblemSizePx, studioOverlay]);

  const t = budget.animated ? timeSec : 0;
  const cx = VIEW_W / 2 + pointerShift.mx * 34;
  const cy = VIEW_H / 2 + pointerShift.my * 28;
  const breath = 0.5 + 0.5 * Math.sin(t * 0.35);
  const resolvedEmblemPx = emblemSizePx ?? (compact ? 64 : viewportEmblemPx);

  const shafts = useMemo(() => {
    if (isHorizonOpening) return [];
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
  }, [compact, cx, isHorizonOpening, studioOverlay, t]);

  const ripples = useMemo(() => {
    if (isHorizonOpening) return [];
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
  }, [isHorizonOpening, t]);

  const pose = openingPoseAt(Math.min(1, t / 1.45), !animateScene);
  const idleTransform = isHorizonOpening
    ? !animateScene
      ? 'translate3d(0px, 0px, 0)'
      : `perspective(960px) translate3d(${(pointerShift.mx * 10).toFixed(1)}px, ${pose.risePx.toFixed(1)}px, 0) rotateY(${pose.yawDeg.toFixed(2)}deg) scale(${pose.scale.toFixed(4)})`
    : !animateScene
      ? 'translate3d(0px, 0px, 0)'
      : `translate3d(${(pointerShift.mx * 12).toFixed(1)}px, ${(pointerShift.my * 12).toFixed(1)}px, 0) scale(${(1 + Math.sin(t * 0.9) * 0.012).toFixed(4)})`;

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
        background: studioOverlay ? 'transparent' : '#040B14',
        mixBlendMode: studioOverlay ? 'screen' : undefined,
        pointerEvents: 'none',
      }}
    >
      {isHorizonOpening ? (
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
            <linearGradient id={`${uid}-twilight-sky`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#433B53" />
              <stop offset="44%" stopColor="#775359" />
              <stop offset="76%" stopColor="#B86541" />
              <stop offset="94%" stopColor="#DC6F24" />
              <stop offset="100%" stopColor="#EC8632" />
            </linearGradient>
            <radialGradient id={`${uid}-horizon-sun`} cx="62%" cy="100%" r="58%">
              <stop offset="0%" stopColor="rgba(255, 178, 84, 0.44)" />
              <stop offset="48%" stopColor="rgba(228, 118, 44, 0.16)" />
              <stop offset="100%" stopColor="rgba(120, 68, 72, 0)" />
            </radialGradient>
            <linearGradient id={`${uid}-horizon-sea`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#693B25" />
              <stop offset="14%" stopColor="#352838" />
              <stop offset="42%" stopColor="#162138" />
              <stop offset="76%" stopColor="#081221" />
              <stop offset="100%" stopColor="#030811" />
            </linearGradient>
            <clipPath id={`${uid}-open-water`}>
              <rect x="0" y={OPENING_HORIZON_Y} width={VIEW_W} height={VIEW_H - OPENING_HORIZON_Y} />
            </clipPath>
            <filter id={`${uid}-open-waves`} x="-4%" y="-4%" width="108%" height="112%">
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.0085 0.095"
                numOctaves={1}
                seed={23}
                result="seaWave"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="seaWave"
                scale={22}
                xChannelSelector="R"
                yChannelSelector="G"
              />
            </filter>
          </defs>

          {/* Twilight atmosphere above the horizon */}
          <rect x="0" y="0" width={VIEW_W} height={OPENING_HORIZON_Y + 1} fill={`url(#${uid}-twilight-sky)`} />
          <rect x="0" y="0" width={VIEW_W} height={OPENING_HORIZON_Y + 1} fill={`url(#${uid}-horizon-sun)`} />

          {/* Rippling open sea below the horizon */}
          <rect
            x="0"
            y={OPENING_HORIZON_Y}
            width={VIEW_W}
            height={VIEW_H - OPENING_HORIZON_Y}
            fill={`url(#${uid}-horizon-sea)`}
          />

          {/* Static once-rasterized perspective wave troughs/facets + broken sapphire & brass water reflections */}
          <g clipPath={`url(#${uid}-open-water)`} filter={`url(#${uid}-open-waves)`}>
            {Array.from({ length: 42 }, (_, i) => {
              const u = i / 41;
              const y = OPENING_HORIZON_Y + 1.4 + u ** 1.95 * (VIEW_H - OPENING_HORIZON_Y - 2);
              const isCrest = i % 2 === 0;
              return (
                <line
                  key={`wv-${i}`}
                  x1={-40}
                  y1={y}
                  x2={VIEW_W + 40}
                  y2={y}
                  stroke={isCrest ? (u < 0.34 ? '#B66639' : '#243C5E') : '#040B16'}
                  strokeWidth={0.9 + u * 5.4}
                  strokeOpacity={isCrest ? 0.38 - u * 0.22 : 0.46}
                  strokeDasharray={`${38 + (i % 5) * 19} ${18 + (i % 4) * 13} ${54 + (i % 3) * 22} ${22 + (i % 5) * 11}`}
                  strokeDashoffset={i * 37}
                />
              );
            })}

            {Array.from({ length: 30 }, (_, i) => {
              const u = i / 29;
              const y = OPENING_HORIZON_Y + 2 + u ** 1.78 * (VIEW_H - OPENING_HORIZON_Y) * 0.86;
              const spread = 138 * (1 - u * 0.42);
              const cxShift = VIEW_W / 2;
              const op = 0.56 * (0.88 - u * 0.68);
              return (
                <g key={`rf-${i}`}>
                  <line
                    x1={cxShift - spread * 0.95}
                    y1={y}
                    x2={cxShift + spread * 0.35}
                    y2={y}
                    stroke="#3B9AF2"
                    strokeWidth={1.2 + u * 3.8}
                    strokeOpacity={Math.max(0.05, op)}
                    strokeDasharray={`${14 + (i % 4) * 9} ${8 + (i % 3) * 7} ${20 + (i % 3) * 8} ${10 + (i % 4) * 6}`}
                    strokeDashoffset={i * 23}
                    strokeLinecap="round"
                  />
                  <line
                    x1={cxShift - spread * 0.45}
                    y1={y + 0.8}
                    x2={cxShift + spread * 0.88}
                    y2={y + 0.8}
                    stroke={u < 0.25 ? '#F6D18E' : '#C99658'}
                    strokeWidth={1.0 + u * 3.1}
                    strokeOpacity={Math.max(0.04, op * 0.84)}
                    strokeDasharray={`${11 + (i % 3) * 8} ${11 + (i % 4) * 8} ${16 + (i % 2) * 9} ${12 + (i % 3) * 6}`}
                    strokeDashoffset={i * 31 + 11}
                    strokeLinecap="round"
                  />
                </g>
              );
            })}
          </g>
        </svg>
      ) : (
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

          <g fill="none" stroke="rgba(150, 210, 255, 0.08)" strokeWidth="1.3">
            {ripples.map((r) => (
              <path key={r.i} d={r.d} />
            ))}
          </g>

          <g>
            {particles.map((p) => {
              const yNorm = ((p.y0 + t * p.speed) % 1.1) - 0.05;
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

          {!studioOverlay && showEmblem && (
            <circle cx={cx} cy={cy} r={VIEW_H * 0.22} fill={`url(#${uid}-void)`} />
          )}
        </svg>
      )}

      {!studioOverlay && !isHorizonOpening && (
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

      {showEmblem && (
        <div
          ref={emblemWrapRef}
          data-testid="ocean-stage-emblem-wrap"
          style={{
            position: 'absolute',
            left: '50%',
            top: isHorizonOpening ? `${OPENING_HORIZON_SHARE * 100}%` : '50%',
            width: `${resolvedEmblemPx}px`,
            height: `${resolvedEmblemPx}px`,
            marginLeft: `${-resolvedEmblemPx / 2}px`,
            marginTop: isHorizonOpening
              ? `${-resolvedEmblemPx + 2}px`
              : `${-resolvedEmblemPx / 2}px`,
            transform: emblemTransform ?? idleTransform,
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
          <PortholeEmblem
            size={resolvedEmblemPx}
            imgTestId="ocean-stage-sacred-logo"
            testId="ocean-stage-porthole-emblem"
            forceReducedMotion={!budget.animated}
          />
        </div>
      )}
    </div>
  );
};
