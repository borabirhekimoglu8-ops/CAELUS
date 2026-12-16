/**
 * CAELUS Task 11 PR 6 — Touch & Pointer Swipeable Situation Card Wrapper
 *
 * Keeps desktop layout wide and identical while giving mobile & touch operators
 * horizontal swipe actions:
 *   - Swipe right (>= +64px): execute card primary action
 *   - Swipe left (<= -64px): acknowledge / restore card in session
 *
 * Supports both TouchEvent (mobile Safari/Android & jsdom) and PointerEvent (desktop/pen),
 * and respects `prefers-reduced-motion: reduce` (disables translation transform).
 */
import React, { useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { MOBILE_BRIDGE_COPY_BY_LOCALE } from '../../domain/mobile/mobileBridgeCopy';

const SWIPE_TRIGGER_PX = 64;
const SWIPE_LOCK_PX = 14;
const SWIPE_MAX_VISUAL_PX = 88;

export interface SwipeableSituationCardProps {
  readonly cardId: string;
  readonly acknowledged: boolean;
  readonly onSwipePrimary: () => void;
  readonly onSwipeToggleAck: () => void;
  readonly children: React.ReactNode;
}

function prefersReducedMotionNow(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  } catch {
    return false;
  }
}

export const SwipeableSituationCard: React.FC<SwipeableSituationCardProps> = ({
  cardId,
  acknowledged,
  onSwipePrimary,
  onSwipeToggleAck,
  children,
}) => {
  const { locale } = useI18n();
  const copy = MOBILE_BRIDGE_COPY_BY_LOCALE[locale] ?? MOBILE_BRIDGE_COPY_BY_LOCALE.en;

  const startRef = useRef<{
    x: number;
    y: number;
    kind: 'touch' | 'pointer';
    pointerId?: number;
    lockedAxis: 'none' | 'x' | 'y';
  } | null>(null);
  const [dragDx, setDragDx] = useState(0);

  const swipeDirection: 'none' | 'right' | 'left' =
    dragDx >= SWIPE_LOCK_PX ? 'right' : dragDx <= -SWIPE_LOCK_PX ? 'left' : 'none';

  const beginSwipe = (
    target: EventTarget | null,
    x: number,
    y: number,
    kind: 'touch' | 'pointer',
    pointerId?: number
  ) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const el = target as HTMLElement | null;
    if (el && typeof el.closest === 'function' && el.closest('button, a, input, select, textarea')) {
      return;
    }
    startRef.current = { x, y, kind, pointerId, lockedAxis: 'none' };
  };

  const moveSwipe = (x: number, y: number, kind: 'touch' | 'pointer', pointerId?: number) => {
    const start = startRef.current;
    if (!start || start.kind !== kind) return;
    if (kind === 'pointer' && start.pointerId !== pointerId) return;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const dx = x - start.x;
    const dy = y - start.y;

    if (start.lockedAxis === 'none') {
      if (Math.abs(dy) > SWIPE_LOCK_PX && Math.abs(dy) > Math.abs(dx)) {
        start.lockedAxis = 'y';
        setDragDx(0);
        return;
      }
      if (Math.abs(dx) >= SWIPE_LOCK_PX && Math.abs(dx) >= Math.abs(dy)) {
        start.lockedAxis = 'x';
      } else {
        return;
      }
    }

    if (start.lockedAxis === 'x') {
      const clamped = Math.max(-SWIPE_MAX_VISUAL_PX, Math.min(SWIPE_MAX_VISUAL_PX, dx));
      setDragDx(clamped);
    }
  };

  const endSwipe = (
    x: number,
    kind: 'touch' | 'pointer',
    cancelled: boolean,
    pointerId?: number
  ) => {
    const start = startRef.current;
    if (!start || start.kind !== kind) return;
    if (kind === 'pointer' && start.pointerId !== pointerId) return;
    const dx = Number.isFinite(x) ? x - start.x : 0;
    const axis = start.lockedAxis;
    startRef.current = null;
    setDragDx(0);

    if (cancelled || axis !== 'x') return;
    if (dx >= SWIPE_TRIGGER_PX) {
      onSwipePrimary();
    } else if (dx <= -SWIPE_TRIGGER_PX) {
      onSwipeToggleAck();
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (!t) return;
    beginSwipe(e.target, t.clientX, t.clientY, 'touch');
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (!t) return;
    moveSwipe(t.clientX, t.clientY, 'touch');
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>, cancelled: boolean) => {
    const t = e.changedTouches[0];
    endSwipe(t ? t.clientX : NaN, 'touch', cancelled);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    beginSwipe(e.target, e.clientX, e.clientY, 'pointer', e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    moveSwipe(e.clientX, e.clientY, 'pointer', e.pointerId);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    if (e.pointerType === 'touch') return;
    endSwipe(e.clientX, 'pointer', cancelled, e.pointerId);
  };

  const reduced = prefersReducedMotionNow();
  const translatePx = reduced ? 0 : dragDx;

  return (
    <div
      className="caelus-swipe-card-shell"
      data-testid={`bugun-swipe-shell-${cardId}`}
      data-swipe-state={swipeDirection}
      data-acknowledged={acknowledged ? 'true' : 'false'}
      data-reduced-motion={reduced ? 'true' : 'false'}
      aria-roledescription={copy.swipeAriaHelp}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={(e) => handleTouchEnd(e, false)}
      onTouchCancel={(e) => handleTouchEnd(e, true)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => handlePointerEnd(e, false)}
      onPointerCancel={(e) => handlePointerEnd(e, true)}
      style={{
        position: 'relative',
        overflow: 'hidden',
        touchAction: 'pan-y',
      }}
    >
      {swipeDirection !== 'none' && (
        <div
          aria-hidden="true"
          className="caelus-telemetry-num"
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: swipeDirection === 'right' ? 'flex-start' : 'flex-end',
            padding: '0 14px',
            fontSize: '11.5px',
            fontWeight: 700,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            background:
              swipeDirection === 'right'
                ? 'rgba(196, 166, 111, 0.22)'
                : 'rgba(45, 212, 191, 0.18)',
            color: 'var(--caelus-ink-primary)',
            pointerEvents: 'none',
          }}
        >
          <span>{swipeDirection === 'right' ? copy.swipeHintRight : copy.swipeHintLeft}</span>
        </div>
      )}

      <div
        data-testid={`bugun-swipe-track-${cardId}`}
        style={{
          position: 'relative',
          transform: translatePx !== 0 ? `translate3d(${translatePx}px, 0, 0)` : undefined,
          transition: translatePx === 0 && !reduced ? 'transform 140ms ease' : 'none',
          opacity: acknowledged ? 0.78 : 1,
        }}
      >
        {children}
      </div>
    </div>
  );
};
