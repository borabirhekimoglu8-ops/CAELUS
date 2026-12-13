import React, { useEffect, useRef, useState } from 'react';
import { BOSPHORUS_ART_MOTION } from './bosphorusArtMotion.generated';

/**
 * Boğaz görseli: gece havadan üç köprü. Kullanıcının verdiği fotoğraf
 * scripts/art/build_photo_art.py ile CAELUS paletine taşındı (lacivert gölge, altın ışık, ışık parlaması),
 * sol tarafı yazı için karartıldı: public/assets/v7/bosphorus-photo-art.webp.
 * Üstünde çok hafif bir pus katmanı ve yavaş bir yakınlaşma var.
 * "Hareketi azalt" tercihinde yalnız durağan görsel görünür; ekran dışındayken hareket durur.
 * Eski özgün çizim (bosphorus-art.svg) dosyada duruyor.
 */
const BOSPHORUS_ART_SRC = '/assets/v7/bosphorus-photo-art.webp';
/** Eski ad korunuyor: artık makyajlı fotoğrafı gösterir. */
export const BOSPHORUS_LOOP_POSTER = BOSPHORUS_ART_SRC;
/** Görünen kısa kredi (ASCII). */
export const BOSPHORUS_LOOP_CREDIT = 'Photo retouched for CAELUS';
/** Ayrıntılı kredi, title olarak gösterilir. */
export const BOSPHORUS_LOOP_CREDIT_FULL = 'Night aerial photo of the Bosphorus, colour-graded and retouched for CAELUS.';
/** Fotoğrafın odak noktası: köprüler sağda, yazı solda. */
const PHOTO_POSITION = '72% 50%';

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
    objectPosition: PHOTO_POSITION,
    display: 'block',
  };

  return (
    <>
      <img
        src={BOSPHORUS_ART_SRC}
        alt={alt}
        data-testid={imgTestId}
        className={motion ? 'caelus-bosphorus-photo' : undefined}
        data-paused={paused ? 'true' : 'false'}
        style={fill}
      />
      {motion ? <MotionLayer ref={motionRef} paused={paused} style={fill} /> : null}
    </>
  );
};
