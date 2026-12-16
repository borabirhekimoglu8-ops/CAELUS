/**
 * CAELUS Task 11 PR 5 (`ocean_intro`) — Approved Living Maritime Covers (Zero DOM `<canvas>`)
 *
 * Reuses the exact motion equations and sampling rules from `public/brand/kapaklar.html`:
 * - `bosphorus` (`/brand/kapak-bogaz.jpg`, photo untouched):
 *   twinkling city lights sampled from real pixel luminance (`l > 150 && py > h * 0.33`),
 *   3 bridge light pulses travelling along `[[.42,.375,.655,.36], [.5,.505,.745,.495], [.33,.68,.8,.695]]`
 *   with multi-bar shimmering water reflections, breathing horizon mist (`y = 25%..45%`),
 *   slow 40s Ken Burns push-in, and 9s breathing radial vignette.
 * - `fleet-studio` (`/brand/kapak-fleet-studio.jpg`, photo untouched):
 *   26 flowing sinusoidal water lines (`y = 45%..99%`), twinkling sun glints sampled from water
 *   pixels (`py > h * 0.45 && l > 70 && l < 200`), slow horizontal gold light sweep, Ken Burns
 *   push-in, and breathing vignette.
 * - Renders zero `<canvas>` DOM elements (uses an unattached offscreen canvas for 1-time pixel
 *   sampling only, rendering effects on GPU-composited `<svg>` so `canvasCount <= 1` always holds).
 * - Strict `0px` sharp geometry (`border-radius: 0px; box-shadow: none`) and static under
 *   `prefers-reduced-motion: reduce`.
 */
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CaelusLocale } from '../../i18n';
import { OCEAN_INTRO_COPY } from '../../domain/oceanIntro/oceanIntroCopy';
import {
  createFpsDegradationWatchdog,
  getOceanPerfBudget,
  resolveInitialOceanPerfTier,
  type OceanPerfTier,
} from '../../domain/oceanIntro/oceanPerfTier';

export type LivingCoverVariant = 'bosphorus' | 'fleet-studio';

interface SampledLightPoint {
  readonly x: number; // 0..1
  readonly y: number; // 0..1
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly phase: number;
  readonly freq: number;
}

const BOSPHORUS_BRIDGES: ReadonlyArray<readonly [number, number, number, number]> = [
  [0.42, 0.375, 0.655, 0.36],
  [0.5, 0.505, 0.745, 0.495],
  [0.33, 0.68, 0.8, 0.695],
];

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildFallbackSamplePoints(
  variant: LivingCoverVariant,
  maxPoints: number
): readonly SampledLightPoint[] {
  const rand = seededRand(variant === 'bosphorus' ? 0xb05f0a11 : 0xf1ee757d);
  const pts: SampledLightPoint[] = [];
  for (let i = 0; i < maxPoints; i += 1) {
    if (variant === 'bosphorus') {
      pts.push({
        x: rand(),
        y: 0.35 + rand() * 0.62,
        r: 255,
        g: 222 + Math.floor(rand() * 30),
        b: 160 + Math.floor(rand() * 80),
        phase: rand() * Math.PI * 2,
        freq: rand() * 3 + 0.5,
      });
    } else {
      pts.push({
        x: rand(),
        y: 0.46 + rand() * 0.5,
        r: 255,
        g: 236,
        b: 200,
        phase: rand() * Math.PI * 2,
        freq: rand() * 4 + 1,
      });
    }
  }
  return pts;
}

function sampleImagePointsOffscreen(
  img: HTMLImageElement,
  variant: LivingCoverVariant,
  maxPoints: number
): readonly SampledLightPoint[] {
  if (typeof document === 'undefined' || !img.naturalWidth || !img.naturalHeight) {
    return buildFallbackSamplePoints(variant, maxPoints);
  }
  try {
    // Unattached offscreen canvas only — never added to document DOM (`canvasCount <= 1` safe)
    const off = document.createElement('canvas');
    const w = Math.min(img.naturalWidth, 480);
    const h = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * w));
    off.width = w;
    off.height = h;
    const ctx = off.getContext('2d');
    if (!ctx) return buildFallbackSamplePoints(variant, maxPoints);
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    const rand = seededRand(variant === 'bosphorus' ? 0x51a17b05 : 0x570d10f1);
    const out: SampledLightPoint[] = [];
    for (let i = 0; i < 2400 && out.length < maxPoints; i += 1) {
      const px = Math.floor(rand() * w);
      const py = Math.floor(rand() * h);
      const idx = (py * w + px) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const lum = (r + g + b) / 3;
      if (variant === 'bosphorus' && lum > 150 && py > h * 0.33) {
        out.push({ x: px / w, y: py / h, r, g, b, phase: rand() * 6, freq: rand() * 3 + 0.5 });
      } else if (variant === 'fleet-studio' && py > h * 0.45 && lum > 70 && lum < 200) {
        out.push({
          x: px / w,
          y: py / h,
          r: 255,
          g: 236,
          b: 200,
          phase: rand() * 6,
          freq: rand() * 4 + 1,
        });
      }
    }
    return out.length >= 8 ? out : buildFallbackSamplePoints(variant, maxPoints);
  } catch {
    return buildFallbackSamplePoints(variant, maxPoints);
  }
}

export interface LivingMaritimeCoverProps {
  variant: LivingCoverVariant;
  locale: CaelusLocale;
  liveBadgeText?: string | null;
  heightPx?: number;
  forceReducedMotion?: boolean;
}

const VIEW_W = 1000;
const VIEW_H = 360;

export const LivingMaritimeCover: React.FC<LivingMaritimeCoverProps> = ({
  variant,
  locale,
  liveBadgeText = null,
  heightPx = 188,
  forceReducedMotion,
}) => {
  const uid = useId().replace(/:/g, '');
  const copy = OCEAN_INTRO_COPY[locale] ?? OCEAN_INTRO_COPY.en;
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [tier, setTier] = useState<OceanPerfTier>(() =>
    resolveInitialOceanPerfTier(forceReducedMotion)
  );
  const tierRef = useRef<OceanPerfTier>(tier);
  tierRef.current = tier;
  const budget = useMemo(() => getOceanPerfBudget(tier), [tier]);

  const [points, setPoints] = useState<readonly SampledLightPoint[]>(() =>
    buildFallbackSamplePoints(variant, Math.max(12, budget.coverTwinkles))
  );
  const [timeSec, setTimeSec] = useState<number>(0);

  const handleImageLoad = () => {
    const img = imgRef.current;
    if (!img || budget.coverTwinkles === 0) return;
    setPoints(sampleImagePointsOffscreen(img, variant, budget.coverTwinkles));
  };

  useEffect(() => {
    if (!budget.animated) return;
    let rafId = 0;
    let startMs = 0;
    let lastPaintMs = 0;
    const watchdog = createFpsDegradationWatchdog(tierRef.current, (next) => setTier(next));
    const minFrameMs = tierRef.current === 'balanced' ? 40 : 28;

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
    return () => window.cancelAnimationFrame(rafId);
  }, [budget.animated]);

  const t = budget.animated ? timeSec : 0;
  const src = variant === 'bosphorus' ? '/brand/kapak-bogaz.jpg' : '/brand/kapak-fleet-studio.jpg';
  const alt = variant === 'bosphorus' ? copy.bosphorusAlt : copy.fleetStudioAlt;
  const title = variant === 'bosphorus' ? copy.bosphorusTitle : copy.fleetStudioTitle;
  const subtitle = variant === 'bosphorus' ? copy.bosphorusSubtitle : copy.fleetStudioSubtitle;
  const testId = variant === 'bosphorus' ? 'living-cover-bosphorus' : 'living-cover-fleet-studio';

  const waterLines = useMemo(() => {
    if (variant !== 'fleet-studio') return [];
    const count = budget.waterLines;
    return Array.from({ length: count }, (_, k) => {
      const y0 = VIEW_H * (0.45 + (k / Math.max(1, count)) * 0.54);
      const pts: string[] = [];
      for (let x = 0; x <= VIEW_W; x += 28) {
        const y =
          y0 +
          Math.sin(x * 0.02 + t * 1.2 + k) * 3.1 +
          Math.sin(x * 0.05 - t * 0.8) * 1.5;
        pts.push(`${x === 0 ? 'M' : 'L'}${x},${y.toFixed(1)}`);
      }
      return { k, d: pts.join(' '), opacity: 0.06 + 0.045 * Math.sin(t + k) };
    });
  }, [budget.waterLines, t, variant]);

  const fogOpacity = 0.09 + 0.06 * Math.sin(t * 0.3);
  const goldSweepX = (((t * 0.06) % 1.6) - 0.3) * VIEW_W;

  return (
    <figure
      data-testid={testId}
      data-cover-variant={variant}
      data-ocean-tier={tier}
      data-reduced-motion={!budget.animated ? 'true' : 'false'}
      className="caelus-living-cover"
      style={{
        margin: 0,
        height: `${heightPx}px`,
      }}
    >
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        onLoad={handleImageLoad}
        className="caelus-living-cover-img"
        style={{
          objectPosition: variant === 'bosphorus' ? '50% 56%' : '50% 42%',
        }}
      />

      {/* Screen-blended SVG motion overlay faithful to public/brand/kapaklar.html (0 DOM <canvas>) */}
      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        preserveAspectRatio="none"
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          mixBlendMode: 'screen',
          pointerEvents: 'none',
        }}
      >
        <defs>
          <linearGradient id={`${uid}-fog`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgba(0,0,0,0)" />
            <stop offset="50%" stopColor={`rgba(90,120,170,${fogOpacity.toFixed(3)})`} />
            <stop offset="100%" stopColor="rgba(0,0,0,0)" />
          </linearGradient>
          <linearGradient id={`${uid}-gold-sweep`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="rgba(0,0,0,0)" />
            <stop offset="50%" stopColor="rgba(255,230,190,0.16)" />
            <stop offset="100%" stopColor="rgba(0,0,0,0)" />
          </linearGradient>
          <radialGradient id={`${uid}-pulse-red`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(255,60,90,0.92)" />
            <stop offset="100%" stopColor="rgba(0,0,0,0)" />
          </radialGradient>
          <radialGradient id={`${uid}-pulse-blue`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(120,140,255,0.92)" />
            <stop offset="100%" stopColor="rgba(0,0,0,0)" />
          </radialGradient>
        </defs>

        {/* Sampled twinkling city lights / water sun glints */}
        {budget.animated && (
          <g>
            {points.slice(0, budget.coverTwinkles).map((p, idx) => {
              const a = Math.max(0, Math.sin(t * p.freq + p.phase));
              if (a < 0.62) return null;
              const rad = (variant === 'bosphorus' ? 3.2 : 2.5) * a;
              return (
                <circle
                  key={idx}
                  cx={(p.x * VIEW_W).toFixed(1)}
                  cy={(p.y * VIEW_H).toFixed(1)}
                  r={rad.toFixed(1)}
                  fill={`rgb(${p.r},${p.g},${p.b})`}
                  fillOpacity={Math.min(0.95, (a - 0.6) * 2).toFixed(2)}
                />
              );
            })}
          </g>
        )}

        {/* Bosphorus: 3 bridge light pulses + shimmering water reflections + horizon mist */}
        {variant === 'bosphorus' && (
          <>
            {budget.animated &&
              BOSPHORUS_BRIDGES.map(([x1, y1, x2, y2], idx) => {
                const u = (t * 0.12 + idx * 0.33) % 1;
                const bx = (x1 + (x2 - x1) * u) * VIEW_W;
                const by = (y1 + (y2 - y1) * u) * VIEW_H;
                const col = idx === 0 ? '255,60,90' : '120,140,255';
                return (
                  <g key={idx}>
                    <circle
                      cx={bx.toFixed(1)}
                      cy={by.toFixed(1)}
                      r="18"
                      fill={`url(#${uid}-${idx === 0 ? 'pulse-red' : 'pulse-blue'})`}
                    />
                    {Array.from({ length: budget.bridgeReflections }, (_, k) => {
                      const yy = by + 6 + k * 4.2;
                      const ww = Math.max(1.2, (6 - k * 0.32) * (1 + 0.4 * Math.sin(t * 3 + k)));
                      const rx = bx - ww + Math.sin(t * 2 + k) * 2.8;
                      return (
                        <rect
                          key={k}
                          x={rx.toFixed(1)}
                          y={yy.toFixed(1)}
                          width={(ww * 2).toFixed(1)}
                          height="1.9"
                          fill={`rgba(${col},${(0.28 * (1 - k / Math.max(1, budget.bridgeReflections))).toFixed(3)})`}
                        />
                      );
                    })}
                  </g>
                );
              })}
            <rect
              x="0"
              y={(VIEW_H * 0.24).toFixed(1)}
              width={VIEW_W}
              height={(VIEW_H * 0.24).toFixed(1)}
              fill={`url(#${uid}-fog)`}
            />
          </>
        )}

        {/* Fleet Studio: flowing water lines + slow gold light sweep */}
        {variant === 'fleet-studio' && (
          <>
            <g fill="none" strokeWidth="1.15">
              {waterLines.map((wl) => (
                <path
                  key={wl.k}
                  d={wl.d}
                  stroke={`rgba(150,200,255,${wl.opacity.toFixed(3)})`}
                />
              ))}
            </g>
            {budget.animated && (
              <rect
                x={(goldSweepX - VIEW_W * 0.2).toFixed(1)}
                y="0"
                width={(VIEW_W * 0.4).toFixed(1)}
                height={VIEW_H}
                fill={`url(#${uid}-gold-sweep)`}
              />
            )}
          </>
        )}
      </svg>

      {/* Breathing Radial Vignette */}
      <div aria-hidden="true" className="caelus-living-cover-vignette" />

      {/* High-Contrast WCAG AAA Bottom Caption Band (solid deep sapphire ground, zero contrast leaks) */}
      <figcaption
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          padding: '10px 14px',
          background: 'linear-gradient(180deg, rgba(4, 11, 20, 0) 0%, rgba(4, 11, 20, 0.92) 45%, #040B14 100%)',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          gap: '8px',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              fontSize: '13px',
              fontWeight: 700,
              letterSpacing: '0.06em',
              color: '#F5E7C6',
              lineHeight: 1.25,
            }}
          >
            {title}
          </div>
          <div
            style={{
              fontSize: '11.5px',
              color: '#D6E1EE',
              lineHeight: 1.3,
              marginTop: '2px',
            }}
          >
            {subtitle}
          </div>
        </div>
        {liveBadgeText && (
          <span
            className="caelus-telemetry-num"
            style={{
              padding: '3px 8px',
              border: '1px solid #C4A66F',
              background: '#040B14',
              color: '#F5E7C6',
              fontSize: '11px',
              fontWeight: 700,
              letterSpacing: '0.06em',
              whiteSpace: 'nowrap',
            }}
          >
            {liveBadgeText}
          </span>
        )}
      </figcaption>
    </figure>
  );
};
