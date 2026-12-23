/**
 * CAELUS Porthole Emblem (`K2`)
 *
 * Wraps the untouched `/brand/caelus-logo.svg` `<img>` in a ship's brass porthole with a live
 * time-of-day sea behind its glass, dappled water reflections below the internal horizon, and
 * sculpted 3D bevel/ridge shading parsed at runtime from `/brand/caelus-logo.svg`.
 */
import React, { useEffect, useId, useMemo, useState } from 'react';
import type { SacredEmblemGeometry } from '../../sea/emblem';
import {
  PORTHOLE_HORIZON_Y,
  portholePalette,
  type PortholeLightMode,
} from '../../sea/emblemPalette';

export interface PortholeEmblemProps {
  readonly size: number;
  readonly logoSrc?: string;
  readonly alt?: string;
  readonly mode?: PortholeLightMode;
  readonly imgTestId?: string;
  readonly testId?: string;
  readonly imgFilter?: string;
  readonly forceReducedMotion?: boolean;
}

function readDomLightMode(): PortholeLightMode {
  if (typeof document === 'undefined') return 'dusk';
  const root = document.documentElement;
  if (root.getAttribute('data-bridge-night') === 'true') return 'bridge';
  const lighting = root.getAttribute('data-lighting');
  if (lighting === 'day' || lighting === 'dusk' || lighting === 'night') return lighting;
  return 'dusk';
}

const PortholeEmblemInner: React.FC<PortholeEmblemProps> = ({
  size,
  logoSrc = '/brand/caelus-logo.svg',
  alt = 'CAELUS',
  mode: explicitMode,
  imgTestId,
  testId = 'caelus-porthole-emblem',
  imgFilter,
  forceReducedMotion,
}) => {
  const uid = useId().replace(/:/g, '');
  const [domMode, setDomMode] = useState<PortholeLightMode>(() => explicitMode ?? readDomLightMode());
  const [geometry, setGeometry] = useState<SacredEmblemGeometry | null>(null);

  useEffect(() => {
    if (explicitMode) {
      setDomMode(explicitMode);
      return;
    }
    setDomMode(readDomLightMode());
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const obs = new MutationObserver(() => setDomMode(readDomLightMode()));
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-lighting', 'data-bridge-night'],
    });
    return () => obs.disconnect();
  }, [explicitMode]);

  useEffect(() => {
    let alive = true;
    void import('../../sea/emblem').then(({ loadSacredEmblem }) =>
      loadSacredEmblem('/brand/caelus-logo.svg').then((parsed) => {
        if (alive && parsed) setGeometry(parsed);
      }),
    );
    return () => {
      alive = false;
    };
  }, []);

  const activeMode = explicitMode ?? domMode;
  const palette = useMemo(() => portholePalette(activeMode), [activeMode]);
  const isBridge = activeMode === 'bridge';
  const richWaves = size >= 72;

  return (
    <span
      className="caelus-porthole-emblem"
      data-testid={testId}
      data-porthole-mode={activeMode}
      data-reduced-motion={forceReducedMotion ? 'true' : undefined}
      style={{
        position: 'relative',
        display: 'inline-block',
        width: `${size}px`,
        height: `${size}px`,
        flexShrink: 0,
        borderRadius: '0px',
        overflow: 'hidden',
        contain: 'layout paint size',
        filter: imgFilter,
      }}
    >
      <img
        src={logoSrc}
        alt={alt}
        data-testid={imgTestId}
        width={size}
        height={size}
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
          position: 'relative',
          zIndex: 1,
          borderRadius: '0px',
          clipPath: 'circle(50% at 50% 50%)',
        }}
      />

      <svg
        className="caelus-porthole-layer"
        viewBox="0 0 256 256"
        aria-hidden="true"
        focusable="false"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          zIndex: 2,
          pointerEvents: 'none',
          display: 'block',
          overflow: 'hidden',
        }}
      >
        <defs>
          <clipPath id={`${uid}-glass`}>
            <circle cx="128" cy="128" r="121.2" />
          </clipPath>
          <clipPath id={`${uid}-water`}>
            <rect x="0" y={PORTHOLE_HORIZON_Y} width="256" height={256 - PORTHOLE_HORIZON_Y} />
          </clipPath>

          <linearGradient id={`${uid}-sky`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={palette.skyTop} />
            <stop offset="60%" stopColor={palette.skyMid} />
            <stop offset="86%" stopColor={palette.skyLow} />
            <stop offset="97%" stopColor={palette.horizonGlow} />
            <stop offset="100%" stopColor={palette.horizonLine} />
          </linearGradient>

          <linearGradient id={`${uid}-sea`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={palette.seaHorizon} />
            <stop offset="40%" stopColor={palette.seaMid} />
            <stop offset="100%" stopColor={palette.seaDeep} />
          </linearGradient>

          <radialGradient id={`${uid}-sunroad`} cx="50%" cy="0%" r="72%">
            <stop offset="0%" stopColor={palette.glintColor} stopOpacity="0.62" />
            <stop offset="48%" stopColor={palette.horizonGlow} stopOpacity="0.22" />
            <stop offset="100%" stopColor={palette.seaDeep} stopOpacity="0" />
          </radialGradient>

          <linearGradient id={`${uid}-brass`} x1="14%" y1="10%" x2="86%" y2="90%">
            <stop offset="0%" stopColor={palette.rimLight} />
            <stop offset="34%" stopColor={palette.rimMid} />
            <stop offset="68%" stopColor={palette.rimShadow} />
            <stop offset="86%" stopColor={palette.rimMid} />
            <stop offset="100%" stopColor={palette.rimShadow} />
          </linearGradient>

          <radialGradient id={`${uid}-vignette`} cx="50%" cy="46%" r="54%">
            <stop offset="66%" stopColor="rgba(0,0,0,0)" />
            <stop offset="90%" stopColor="rgba(2,6,12,0.42)" />
            <stop offset="100%" stopColor="rgba(1,4,9,0.78)" />
          </radialGradient>

          {richWaves && (
            <>
              <radialGradient id={`${uid}-sheen-blue`} cx="34%" cy="22%" r="56%">
                <stop offset="0%" stopColor={isBridge ? '#FF5500' : '#9ED8FF'} stopOpacity="0.72" />
                <stop offset="46%" stopColor={isBridge ? '#B82E00' : '#3592E8'} stopOpacity="0.18" />
                <stop offset="100%" stopColor="#000000" stopOpacity="0" />
              </radialGradient>

              <radialGradient id={`${uid}-sheen-gold`} cx="56%" cy="26%" r="48%">
                <stop offset="0%" stopColor={isBridge ? '#FF6200' : '#FFFFFF'} stopOpacity="0.82" />
                <stop offset="44%" stopColor={isBridge ? '#C23400' : '#FFF1CC'} stopOpacity="0.24" />
                <stop offset="100%" stopColor="#000000" stopOpacity="0" />
              </radialGradient>

              <filter id={`${uid}-ripple`} x="-6%" y="-6%" width="112%" height="118%">
                <feTurbulence
                  type="fractalNoise"
                  baseFrequency="0.032 0.24"
                  numOctaves={1}
                  seed={11}
                  result="waveNoise"
                />
                <feDisplacementMap
                  in="SourceGraphic"
                  in2="waveNoise"
                  scale={10}
                  xChannelSelector="R"
                  yChannelSelector="G"
                />
              </filter>
            </>
          )}

          {geometry?.crescents.map((c, idx) => (
            <linearGradient
              key={`grad-${idx}`}
              id={`${uid}-c-${idx}`}
              x1={c.x1}
              y1={c.y1}
              x2={c.x2}
              y2={c.y2}
            >
              {isBridge ? (
                <>
                  <stop offset="0%" stopColor={idx === 0 ? '#C23200' : '#E04800'} />
                  <stop offset="55%" stopColor={idx === 0 ? '#8F2000' : '#A62D00'} />
                  <stop offset="100%" stopColor="#420C00" />
                </>
              ) : (
                c.stops.map((st, sIdx) => (
                  <stop key={sIdx} offset={st.offset} stopColor={st.color} />
                ))
              )}
            </linearGradient>
          ))}
        </defs>

        <g clipPath={`url(#${uid}-glass)`}>
          {geometry ? (
            <>
              <rect x="0" y="0" width="256" height={PORTHOLE_HORIZON_Y + 1} fill={`url(#${uid}-sky)`} />
              <rect
                x="0"
                y={PORTHOLE_HORIZON_Y}
                width="256"
                height={256 - PORTHOLE_HORIZON_Y}
                fill={`url(#${uid}-sea)`}
              />
            </>
          ) : (
            <rect
              x="0"
              y={PORTHOLE_HORIZON_Y}
              width="256"
              height={256 - PORTHOLE_HORIZON_Y}
              fill={`url(#${uid}-sea)`}
              fillOpacity="0.46"
            />
          )}

          {/* Dappled sun-glint wavelets and rippled crescent reflections on the water */}
          <g
            clipPath={`url(#${uid}-water)`}
            filter={richWaves ? `url(#${uid}-ripple)` : undefined}
          >
            <ellipse
              cx="128"
              cy={PORTHOLE_HORIZON_Y + 4}
              rx="104"
              ry="42"
              fill={`url(#${uid}-sunroad)`}
            />
            {richWaves && geometry && (
              <g
                opacity="0.52"
                transform={`translate(0, ${PORTHOLE_HORIZON_Y * 2 + 2}) scale(1, -0.66)`}
              >
                {geometry.crescents.map((c, idx) => (
                  <path key={`refl-${idx}`} d={c.d} fill={`url(#${uid}-c-${idx})`} />
                ))}
              </g>
            )}
            {(richWaves ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] : [2, 7]).map((k) => {
              const u = k / 11;
              const y = PORTHOLE_HORIZON_Y + 2 + u ** 1.72 * 67;
              const half = Math.max(18, Math.sqrt(Math.max(0, 118 * 118 - (y - 128) ** 2)) - 4);
              return (
                <line
                  key={`gl-${k}`}
                  x1={128 - half}
                  y1={y}
                  x2={128 + half}
                  y2={y}
                  stroke={palette.glintColor}
                  strokeWidth={0.85 + u * 1.35}
                  strokeOpacity={0.68 - u * 0.42}
                  strokeDasharray={`${3 + (k % 3) * 2} ${6 + (k % 4) * 3} ${5 + (k % 2) * 3} ${9 + (k % 3) * 4}`}
                  strokeDashoffset={k * 19}
                  strokeLinecap="round"
                />
              );
            })}
          </g>

          <line
            x1="8"
            y1={PORTHOLE_HORIZON_Y}
            x2="248"
            y2={PORTHOLE_HORIZON_Y}
            stroke={palette.horizonLine}
            strokeWidth="1.05"
            strokeOpacity="0.78"
          />

          <circle cx="128" cy="128" r="121.5" fill={`url(#${uid}-vignette)`} />

          {/* Three sacred crescents read at runtime from /brand/caelus-logo.svg with 3D sculpted volume */}
          {geometry && (
            <g>
              {geometry.crescents.map((c, idx) => (
                <g key={`crescent-${idx}`}>
                  {richWaves && (
                    <path
                      d={c.d}
                      transform="translate(0, 3.8)"
                      fill="#010409"
                      fillOpacity="0.66"
                    />
                  )}
                  <path
                    d={c.d}
                    transform="translate(1.9, 2.3)"
                    fill={isBridge ? '#2B0700' : c.bevelColor}
                  />
                  <path d={c.d} fill={`url(#${uid}-c-${idx})`} />
                  {richWaves && (
                    <path
                      d={c.d}
                      fill={`url(#${uid}-${idx === 0 ? 'sheen-blue' : 'sheen-gold'})`}
                    />
                  )}
                  <path
                    d={c.d}
                    fill="none"
                    stroke={isBridge ? '#FF5900' : c.ridgeColor}
                    strokeWidth={idx === 0 ? '1.35' : '1.15'}
                    strokeOpacity="0.64"
                  />
                </g>
              ))}
            </g>
          )}

          {/* Convex porthole glass specular arc */}
          <path
            d="M 28 96 A 108 108 0 0 1 166 24"
            fill="none"
            stroke={palette.glassArc}
            strokeWidth="1.9"
            strokeOpacity="0.22"
            strokeLinecap="round"
          />
        </g>

        <circle cx="128" cy="128" r="124.6" fill="none" stroke="#040910" strokeWidth="1.1" />
        <circle cx="128" cy="128" r="122.8" fill="none" stroke={`url(#${uid}-brass)`} strokeWidth="2.9" />
        <circle cx="128" cy="128" r="121.0" fill="none" stroke="#050B14" strokeWidth="0.95" />
        <circle
          cx="128"
          cy="128"
          r="114.2"
          fill="none"
          stroke={palette.tickMinor}
          strokeOpacity="0.28"
          strokeWidth="0.8"
        />

        {geometry ? (
          <g strokeLinecap="square">
            {geometry.ticks.map((tk, idx) => (
              <line
                key={idx}
                x1={tk.x1}
                y1={tk.y1}
                x2={tk.x2}
                y2={tk.y2}
                stroke={tk.cardinal ? palette.tickCardinal : palette.tickMinor}
                strokeWidth={tk.cardinal ? '2.4' : '1.25'}
                strokeOpacity={tk.cardinal ? '0.96' : '0.68'}
              />
            ))}
          </g>
        ) : (
          <g stroke={palette.tickCardinal} strokeWidth="2.2" strokeLinecap="square">
            <line x1="128" y1="6" x2="128" y2="17" />
            <line x1="128" y1="239" x2="128" y2="250" />
            <line x1="6" y1="128" x2="17" y2="128" />
            <line x1="239" y1="128" x2="250" y2="128" />
          </g>
        )}
      </svg>
    </span>
  );
};

export const PortholeEmblem = React.memo(PortholeEmblemInner);
