import React, { useEffect, useRef, useState } from 'react';

const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/·—';

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : true;
}

/**
 * Text that decodes into place when it changes: characters resolve left to right out of a short
 * glyph scramble. One line, never wraps, ellipsis when it does not fit, so animated labels cannot
 * spill over their neighbours. Screen readers get the final text at once.
 */
export const DecodeText: React.FC<{
  text: string;
  className?: string;
  durationMs?: number;
  as?: 'span' | 'h2' | 'h3' | 'div';
  testId?: string;
}> = ({ text, className, durationMs = 640, as = 'span', testId }) => {
  const [shown, setShown] = useState(text);
  const rafRef = useRef(0);

  useEffect(() => {
    if (prefersReducedMotion() || !text) {
      setShown(text);
      return;
    }
    const start = performance.now();
    const chars = Array.from(text);
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / durationMs);
      const resolved = Math.floor(k * chars.length);
      let out = '';
      for (let i = 0; i < chars.length; i++) {
        const c = chars[i];
        if (i < resolved || c === ' ') out += c;
        else out += GLYPHS[(Math.floor(now / 40) + i * 7) % GLYPHS.length];
      }
      setShown(out);
      if (k < 1) rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [text, durationMs]);

  const Tag = as;
  return (
    <Tag className={`fs-decode ${className ?? ''}`} aria-label={text} title={text} data-testid={testId}>
      <span aria-hidden="true">{shown}</span>
    </Tag>
  );
};
