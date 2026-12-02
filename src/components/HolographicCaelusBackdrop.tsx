import React, { useEffect, useRef } from 'react';

/**
 * CAELUS OS — Holographic Background Watermark Emblem
 *
 * Renders the official CAELUS 3-crescent emblem (`CAELUS_OFFICIAL_3CRESCENT_V75`)
 * directly into the fixed background canvas via pure inline SVG + GPU-composited
 * CSS sheen & rAF-throttled pointer/scroll parallax (0 WebGL contexts, <= 0.14 opacity).
 */
export const HolographicCaelusBackdrop: React.FC = () => {
  const stageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    let rafId = 0;
    let targetX = 0;
    let targetY = 0;
    let scrollFactor = 0;

    const commitTransform = () => {
      rafId = 0;
      const el = stageRef.current;
      if (!el) return;
      el.style.setProperty('--holo-px', `${targetX.toFixed(2)}px`);
      el.style.setProperty('--holo-py', `${(targetY + scrollFactor).toFixed(2)}px`);
    };

    const schedule = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(commitTransform);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      const nx = e.clientX / vw - 0.5;
      const ny = e.clientY / vh - 0.5;
      targetX = nx * 24;
      targetY = ny * 16;
      schedule();
    };

    const onScroll = () => {
      const sy = window.scrollY || 0;
      scrollFactor = Math.max(-14, Math.min(14, -sy * 0.04));
      schedule();
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('scroll', onScroll, true);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div
      data-testid="holographic-caelus-backdrop"
      aria-hidden="true"
      className="caelus-holographic-backdrop caelus-no-print"
    >
      <div ref={stageRef} className="caelus-holo-stage">
        <div className="caelus-holo-drift">
          <svg
            viewBox="0 0 256 256"
            width="100%"
            height="100%"
            style={{ display: 'block', overflow: 'visible' }}
          >
            <defs>
              <radialGradient id="caelusHoloAmbient" cx="50%" cy="50%" r="54%">
                <stop offset="0%" stopColor="var(--caelus-holo-c2)" stopOpacity="0.28" />
                <stop offset="52%" stopColor="var(--caelus-holo-c3)" stopOpacity="0.14" />
                <stop offset="100%" stopColor="var(--caelus-holo-c3)" stopOpacity="0" />
              </radialGradient>

              <linearGradient id="caelusHoloOuter" x1="12%" y1="10%" x2="88%" y2="92%">
                <stop offset="0%" stopColor="var(--caelus-holo-c1)" stopOpacity="0.95" />
                <stop offset="42%" stopColor="var(--caelus-holo-c2)" stopOpacity="0.90" />
                <stop offset="78%" stopColor="var(--caelus-holo-c3)" stopOpacity="0.88" />
                <stop offset="100%" stopColor="var(--caelus-holo-c4)" stopOpacity="0.72" />
              </linearGradient>

              <linearGradient id="caelusHoloMid" x1="85%" y1="15%" x2="18%" y2="88%">
                <stop offset="0%" stopColor="var(--caelus-holo-c2)" stopOpacity="0.92" />
                <stop offset="55%" stopColor="var(--caelus-holo-c1)" stopOpacity="0.85" />
                <stop offset="100%" stopColor="var(--caelus-holo-c3)" stopOpacity="0.82" />
              </linearGradient>

              <linearGradient id="caelusHoloInner" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="var(--caelus-holo-c1)" stopOpacity="0.96" />
                <stop offset="50%" stopColor="var(--caelus-holo-c2)" stopOpacity="0.88" />
                <stop offset="100%" stopColor="var(--caelus-holo-c4)" stopOpacity="0.90" />
              </linearGradient>
            </defs>

            {/* Ambient Pearlescent Halo */}
            <circle cx="128" cy="128" r="126" fill="url(#caelusHoloAmbient)" />

            {/* Concentric Navigational Horizon Rings */}
            <g className="caelus-holo-sheen">
              <circle
                cx="128"
                cy="128"
                r="122"
                fill="none"
                stroke="url(#caelusHoloOuter)"
                strokeWidth="0.9"
                strokeDasharray="6 8"
                opacity="0.55"
              />
              <circle
                cx="128"
                cy="128"
                r="113"
                fill="none"
                stroke="url(#caelusHoloMid)"
                strokeWidth="1.2"
                opacity="0.65"
              />
              <line
                x1="6"
                y1="128"
                x2="250"
                y2="128"
                stroke="var(--caelus-holo-c2)"
                strokeWidth="0.5"
                strokeDasharray="2 10"
                opacity="0.38"
              />
              <line
                x1="128"
                y1="6"
                x2="128"
                y2="250"
                stroke="var(--caelus-holo-c3)"
                strokeWidth="0.5"
                strokeDasharray="2 10"
                opacity="0.38"
              />
            </g>

            {/* Official CAELUS 3-Crescent Vector Emblem (CAELUS_OFFICIAL_3CRESCENT_V75) */}
            <path
              d="M 196 66 C 166 26, 106 18, 66 52 C 26 86, 24 148, 60 188 C 84 214, 122 226, 158 218 C 112 216, 74 186, 64 144 C 52 94, 86 48, 136 44 C 160 42, 180 52, 196 66 Z"
              fill="url(#caelusHoloOuter)"
            />
            <path
              d="M 174 184 C 198 158, 198 116, 172 90 C 146 64, 104 66, 80 94 C 64 114, 60 142, 70 166 C 68 138, 80 110, 104 98 C 132 84, 166 98, 176 128 C 182 148, 180 168, 174 184 Z"
              fill="url(#caelusHoloMid)"
            />
            <path
              d="M 104 162 C 92 146, 94 122, 110 110 C 126 98, 150 102, 160 120 C 148 112, 130 112, 118 122 C 106 132, 104 148, 104 162 Z"
              fill="url(#caelusHoloInner)"
            />
          </svg>
        </div>
      </div>
    </div>
  );
};
