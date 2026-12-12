import React, { useEffect, useRef, useState } from 'react';

/**
 * Boğaz kartının hareketli görseli: Pexels'teki gerçek Boğaz çekiminden
 * CAELUS renklerine işlenmiş 19 saniyelik döngü (bkz. public/assets/v7/CREDITS.md).
 * Hareket azaltma tercih edilmişse ya da video yüklenemezse yalnız poster gösterilir.
 */
export const BOSPHORUS_LOOP_POSTER = '/assets/v7/bosphorus-sculpt-poster.jpg';
/** Görünen kısa kredi: İngilizce arayüzde Türkçe harf kalmasın diye ASCII. */
export const BOSPHORUS_LOOP_CREDIT = 'Video · Pexels';
/** Tam kredi (title olarak gösterilir; ayrıntı public/assets/v7/CREDITS.md). */
export const BOSPHORUS_LOOP_CREDIT_FULL = 'Sururi Ballıdağ · Pexels';

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export const BosphorusLoop: React.FC<{ alt: string; objectPosition?: string }> = ({ alt, objectPosition = 'center 55%' }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [motion] = useState(() => !prefersReducedMotion());
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          try {
            const pending = el.play() as Promise<void> | undefined;
            if (pending && typeof pending.catch === 'function') pending.catch(() => undefined);
          } catch {
            /* oynatma desteklenmiyorsa poster kalır */
          }
        } else {
          el.pause();
        }
      },
      { threshold: 0.15 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [motion, failed]);

  const fill: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    objectPosition,
    display: 'block',
  };

  return (
    <>
      <img src={BOSPHORUS_LOOP_POSTER} alt={alt} style={fill} />
      {motion && !failed ? (
        <video
          ref={videoRef}
          data-testid="bosphorus-loop"
          aria-hidden="true"
          poster={BOSPHORUS_LOOP_POSTER}
          muted
          loop
          playsInline
          autoPlay
          preload="metadata"
          onError={() => setFailed(true)}
          style={fill}
        >
          <source src="/assets/v7/bosphorus-sculpt.webm" type="video/webm" />
          <source src="/assets/v7/bosphorus-sculpt.mp4" type="video/mp4" />
        </video>
      ) : null}
    </>
  );
};
