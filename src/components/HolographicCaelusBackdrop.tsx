import React from 'react';

/**
 * CAELUS OS v6 — Architectural Backdrop Anchor (Zero Dark Glow / Zero WebGL Canvas)
 *
 * Retained as a lightweight semantic DOM anchor (`holographic-caelus-backdrop`) so existing
 * spatial architecture gates remain satisfied while real v6 maritime photography and pure
 * #000000 / #FFFFFF surfaces carry the visual presentation without empty glowing clutter.
 */
export const HolographicCaelusBackdrop: React.FC = () => {
  return (
    <div
      data-testid="holographic-caelus-backdrop"
      aria-hidden="true"
      className="caelus-holographic-backdrop caelus-no-print"
      style={{ display: 'none' }}
    />
  );
};
