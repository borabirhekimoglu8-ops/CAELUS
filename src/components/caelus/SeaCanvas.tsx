import { useEffect, useRef, type RefObject } from 'react';
import './caelus-sea.css';
import { seaDraws } from './oneScene';
import { createSea, type SeaState } from './sea';

export const calmMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The page's dark --sea-bg, always the dark one: light can't be shown on white. */
const PAPER: [number, number, number] = [4 / 255, 11 / 255, 20 / 255];
/** A long still moment, by which the eased values have settled. */
const SETTLED = 20;
/** The part of the sea that has to be on the screen for it to be drawn. */
const IN_SIGHT = 0.34;

/**
 * True where the browser would draw the sea on the processor, with no graphics chip. Animating it there
 * freezes the page, so such a device gets one still picture.
 */
export function drawsOnProcessor() {
  const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  if (!gl) return true;
  // Chrome may give such a context anyway, so the driver's name is read too.
  const named = gl.getExtension('WEBGL_debug_renderer_info');
  const driver = String(gl.getParameter(named ? named.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(driver);
}

/** While CAELUS thinks, the water hums slowly to itself. */
const hum = (seconds: number) => (Math.sin(seconds * 2.6) > 0.1 ? 'uom'[Math.floor(seconds / 2.4) % 3] : null);

/**
 * The speaking sea. It moves with `letter`, leans towards the pointer and gives its canvas back while out of sight, so another scene can draw. With
 * reduced motion, or with no graphics chip, it is one still picture. On a slow device it draws fewer pixels.
 */
export function SeaCanvas({ state, letter, keel = null, bed = null, thinking = false }: { state: SeaState; letter: RefObject<string | null>; keel?: string | null; bed?: string | null; thinking?: boolean }) {
  const place = useRef<HTMLDivElement>(null);
  const keelMark = useRef<HTMLSpanElement>(null);
  const bedMark = useRef<HTMLSpanElement>(null);
  const now = useRef(state);
  const busy = useRef(thinking);
  useEffect(() => {
    busy.current = thinking;
  }, [thinking]);
  const redraw = useRef<() => void>(() => {});
  const { waveM, depthM, draftM, alarm } = state;
  useEffect(() => {
    now.current = { waveM, depthM, draftM, alarm };
    redraw.current();
  }, [waveM, depthM, draftM, alarm]);

  useEffect(() => {
    const box = place.current;
    if (!box || /jsdom/i.test(navigator.userAgent)) return;
    let el: HTMLCanvasElement | null = null;
    let sea: ReturnType<typeof createSea> = null;
    let free: (() => void) | null = null;
    const software = drawsOnProcessor();
    const reduced = calmMotion();
    const still = reduced;
    const look = { turn: 0, tilt: 0 };
    const goal = { turn: 0, tilt: 0 };
    let quality = software ? 0.5 : Math.min(2, window.devicePixelRatio || 1);
    let slow = 0;
    let last = 0;
    let frame = 0;
    let slowTimer: number | null = null;

    const paint = (seconds: number, dt: number) => {
      if (!el || !sea) return;
      const { clientWidth: width, clientHeight: height } = el;
      if (width === 0) return;
      const [w, h] = [Math.round(width * quality), Math.round(height * quality)];
      if (el.width !== w || el.height !== h) {
        el.width = w;
        el.height = h;
      }
      sea.draw(seconds, dt, letter.current?.toLocaleLowerCase('tr') ?? (busy.current ? hum(seconds) : null), now.current, look);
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
    if (still || software) redraw.current = hold;
    const stop = () => {
      cancelAnimationFrame(frame);
      if (slowTimer !== null) {
        window.clearInterval(slowTimer);
        slowTimer = null;
      }
      sea?.dispose();
      el?.remove();
      free?.();
      el = sea = free = null;
    };
    const start = () => {
      free = seaDraws();
      // A canvas of its own each time: one whose context was given back can't get another.
      el = document.createElement('canvas');
      sea = createSea(el, PAPER);
      if (!sea) return stop();
      box.prepend(el);
      if (still) {
        hold();
      } else if (software) {
        // Software rasterizer (no GPU): draw immediately at half resolution and step gently so the
        // page never freezes while the speaking sea stays alive (e.g. SwiftShader / headless CI).
        hold();
        slowTimer = window.setInterval(() => paint(performance.now() / 1000, 0.25), 400);
      } else {
        frame = requestAnimationFrame(tick);
      }
    };
    const seen = new IntersectionObserver(
      (all) => {
        const inSight = all[all.length - 1].intersectionRatio >= IN_SIGHT;
        if (inSight && !el) start();
        else if (!inSight && el) stop();
      },
      { threshold: [0, IN_SIGHT, 0.4] }
    );
    seen.observe(box);
    const sized = new ResizeObserver(() => still && hold());
    sized.observe(box);
    const move = (e: PointerEvent) => {
      const at = box.getBoundingClientRect();
      const lean = (n: number) => Math.max(-1, Math.min(1, n));
      goal.turn = -0.3 * lean((e.clientX - at.left - at.width / 2) / 500);
      goal.tilt = 0.14 * lean((e.clientY - at.top - at.height / 2) / 500);
    };
    window.addEventListener('pointermove', move, { passive: true });
    return () => {
      stop();
      seen.disconnect();
      sized.disconnect();
      window.removeEventListener('pointermove', move);
      redraw.current = () => {};
    };
  }, [letter]);

  return (
    <div ref={place} className="caelus-sea-stage" aria-hidden="true">
      {keel && <span ref={keelMark} className="caelus-sea-mark is-keel">{keel}</span>}
      {bed && <span ref={bedMark} className="caelus-sea-mark">{bed}</span>}
    </div>
  );
}
