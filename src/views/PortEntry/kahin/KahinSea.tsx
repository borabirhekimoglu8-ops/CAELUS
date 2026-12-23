import { useEffect, useRef, type RefObject } from 'react';
import { createSea, type SeaState } from './sea';

export const calmMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The page's --k-bg, always the dark one: light can't be shown on white. */
const PAPER: [number, number, number] = [4 / 255, 11 / 255, 20 / 255];
/** A long still moment, by which the eased values have settled. */
const SETTLED = 20;

/**
 * The speaking sea. It moves with `letter`, leans towards the pointer and stops while out of sight. With
 * reduced motion it is one still picture. On a slow device it draws fewer pixels.
 */
export function KahinSea({ state, letter, keel, bed }: { state: SeaState; letter: RefObject<string | null>; keel: string | null; bed: string | null }) {
  const place = useRef<HTMLDivElement>(null);
  const keelMark = useRef<HTMLSpanElement>(null);
  const bedMark = useRef<HTMLSpanElement>(null);
  const now = useRef(state);
  const redraw = useRef<() => void>(() => {});
  const { waveM, depthM, draftM, alarm } = state;
  useEffect(() => {
    now.current = { waveM, depthM, draftM, alarm };
    redraw.current();
  }, [waveM, depthM, draftM, alarm]);

  useEffect(() => {
    const box = place.current;
    if (!box || /jsdom/i.test(navigator.userAgent)) return;
    // A canvas of its own for each run: one whose context was given back can't get another.
    const el = document.createElement('canvas');
    const sea = createSea(el, PAPER);
    if (!sea) return;
    box.prepend(el);
    const still = calmMotion();
    const look = { turn: 0, tilt: 0 };
    const goal = { turn: 0, tilt: 0 };
    let quality = Math.min(2, window.devicePixelRatio || 1);
    let slow = 0;
    let last = 0;
    let frame = 0;
    let visible = false;

    const paint = (seconds: number, dt: number) => {
      const { clientWidth: width, clientHeight: height } = el;
      if (width === 0) return;
      const [w, h] = [Math.round(width * quality), Math.round(height * quality)];
      if (el.width !== w || el.height !== h) {
        el.width = w;
        el.height = h;
      }
      sea.draw(seconds, dt, letter.current?.toLocaleLowerCase('tr') ?? null, now.current, look);
      const marks = sea.marks();
      for (const [mark, at, side] of [[keelMark, marks.keel, 'calc(-100% - 3px)'], [bedMark, marks.bed, '6px']] as const)
        if (mark.current) mark.current.style.transform = `translate(${(at[0] * width).toFixed(1)}px, ${(at[1] * height).toFixed(1)}px) translate(-50%, ${side})`;
    };
    const tick = (t: number) => {
      frame = requestAnimationFrame(tick);
      const dt = t - last;
      if (dt < 15) return;
      last = t;
      if (dt < 500) slow += ((dt > 36 ? 1 : 0) - slow) * 0.05;
      if (slow > 0.8 && quality > 1) {
        quality *= 0.75;
        slow = 0;
      }
      const near = 1 - Math.exp(-Math.min(dt, 100) / 500);
      look.turn += (goal.turn - look.turn) * near;
      look.tilt += (goal.tilt - look.tilt) * near;
      paint(t / 1000, Math.min(dt, 100) / 1000);
    };
    const hold = () => paint(8, SETTLED);
    if (still) redraw.current = hold;
    const seen = new IntersectionObserver(([e]) => {
      if (e.isIntersecting === visible) return;
      visible = e.isIntersecting;
      cancelAnimationFrame(frame);
      if (!visible) return;
      if (still) hold();
      else frame = requestAnimationFrame(tick);
    });
    seen.observe(el);
    const sized = new ResizeObserver(() => still && visible && hold());
    sized.observe(el);
    const move = (e: PointerEvent) => {
      const at = el.getBoundingClientRect();
      const lean = (n: number) => Math.max(-1, Math.min(1, n));
      goal.turn = -0.3 * lean((e.clientX - at.left - at.width / 2) / 500);
      goal.tilt = 0.14 * lean((e.clientY - at.top - at.height / 2) / 500);
    };
    window.addEventListener('pointermove', move, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      seen.disconnect();
      sized.disconnect();
      window.removeEventListener('pointermove', move);
      redraw.current = () => {};
      sea.dispose();
      el.remove();
    };
  }, [letter]);

  return (
    <div ref={place} className="kahin-sea" aria-hidden="true">
      {keel && <span ref={keelMark} className="kahin-mark is-keel">{keel}</span>}
      {bed && <span ref={bedMark} className="kahin-mark">{bed}</span>}
    </div>
  );
}
