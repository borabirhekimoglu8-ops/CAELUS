import React, { useEffect, useRef, useState } from 'react';
import { BOSPHORUS_ART_MOTION } from './bosphorusArtMotion.generated';

/**
 * Boğaz görseli: CAELUS için sıfırdan çizilmiş, telifsiz sahne.
 * Durağan katman public/assets/v7/bosphorus-art.svg; üstündeki hareketli katman
 * (ince bulutlar, su ışıltısı, köprü ışıkları, geçen feribot) aynı görüş kutusunu kullanır.
 * İkisi de scripts/art/build_bosphorus_art.py ile üretilir.
 * "Hareketi azalt" tercihinde yalnız durağan çizim görünür; ekran dışındayken hareket durur.
 */
export const BOSPHORUS_ART_SRC = '/assets/v7/bosphorus-art.svg';
/** Eski ad korunuyor: artık özgün çizimi gösterir. */
export const BOSPHORUS_LOOP_POSTER = BOSPHORUS_ART_SRC;
/** Görünen kısa kredi (ASCII). */
export const BOSPHORUS_LOOP_CREDIT = 'Original illustration · CAELUS';
/** Ayrıntılı kredi, title olarak gösterilir. */
export const BOSPHORUS_LOOP_CREDIT_FULL = 'Drawn from scratch for CAELUS. No photo or footage used.';

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

const M = BOSPHORUS_ART_MOTION;

const MotionLayer = React.forwardRef<SVGSVGElement, { paused: boolean; style: React.CSSProperties }>(
  ({ paused, style }, ref) => {
    const glint = (g: readonly (readonly number[])[]) =>
      g.map(([x, y, l, o], i) => (
        <line
          key={i}
          x1={x}
          y1={y}
          x2={x + l}
          y2={y}
          strokeWidth={0.6 + (y - 400) / 200}
          opacity={o}
        />
      ));
    return (
      <svg
        ref={ref}
        data-testid="bosphorus-loop"
        data-paused={paused ? 'true' : 'false'}
        className="caelus-bosphorus-motion"
        aria-hidden="true"
        focusable="false"
        viewBox={M.viewBox}
        preserveAspectRatio="xMidYMid slice"
        style={style}
      >
        <g className="cxb-clouds">
          {M.clouds.map((c, i) => (
            <path key={i} d={c.d} fill={c.fill} opacity={c.opacity} />
          ))}
        </g>
        <g className="cxb-glints-a" stroke="#B4C5D8" strokeLinecap="round">
          {glint(M.glintsA)}
        </g>
        <g className="cxb-glints-b" stroke="#B4C5D8" strokeLinecap="round">
          {glint(M.glintsB)}
        </g>
        <g fill="#F4DFAE">
          {M.twinkles.map(([x, y], i) => (
            <circle
              key={i}
              className="cxb-twinkle"
              style={{ animationDelay: `-${((i * 0.73) % 5).toFixed(2)}s` }}
              cx={x}
              cy={y}
              r={1.7}
            />
          ))}
        </g>
        <g transform={`translate(0 ${M.ferry.y})`}>
          <g className="cxb-ferry">
            <path d={M.ferry.wake} fill="#9FB3C9" opacity={0.2} />
            <path d={M.ferry.hull} fill="#04080E" />
            <path d={M.ferry.deck} fill="#0B1320" />
            <path d={M.ferry.cabin} fill="#0E1828" />
            <path d={M.ferry.mast} fill="#0E1828" />
            <g fill="#EFD49A">
              {M.ferry.windows.map(([x, y], i) => (
                <rect key={i} x={x} y={y} width={3.6} height={2.2} opacity={0.85} />
              ))}
            </g>
            <g fill="#EFD49A" opacity={0.16}>
              {M.ferry.windows.slice(0, 12).map(([x, y], i) => (
                <rect key={i} x={x} y={-y + 12} width={3.6} height={5} />
              ))}
            </g>
          </g>
        </g>
      </svg>
    );
  },
);
MotionLayer.displayName = 'BosphorusMotionLayer';

export const BosphorusLoop: React.FC<{ alt: string; imgTestId?: string }> = ({ alt, imgTestId }) => {
  const motionRef = useRef<SVGSVGElement | null>(null);
  const [motion] = useState(() => !prefersReducedMotion());
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const el = motionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver(([entry]) => setPaused(!entry?.isIntersecting), { threshold: 0.05 });
    io.observe(el);
    return () => io.disconnect();
  }, [motion]);

  const fill: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    objectPosition: 'center',
    display: 'block',
  };

  return (
    <>
      <img src={BOSPHORUS_ART_SRC} alt={alt} data-testid={imgTestId} style={fill} />
      {motion ? <MotionLayer ref={motionRef} paused={paused} style={fill} /> : null}
    </>
  );
};
