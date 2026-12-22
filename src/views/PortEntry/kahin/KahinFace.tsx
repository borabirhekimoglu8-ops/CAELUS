import { useEffect, useRef, type RefObject } from 'react';
import { drawFace, REST, type Pose } from './face';

export type Mood = 'calm' | 'curious' | 'grave';

/** The mouth's shape for a letter: how far the jaw drops, and how round the lips are. */
const SHAPES: Record<string, [number, number]> = {
  a: [0.75, 0], e: [0.45, -0.5], ı: [0.25, -0.2], i: [0.2, -0.7], o: [0.55, 0.9], ö: [0.45, 1], u: [0.25, 1], ü: [0.2, 1], y: [0.2, -0.5],
  m: [0, 0], b: [0, 0], p: [0, 0], f: [0.08, 0], v: [0.08, 0],
};
const BROW: Record<Mood, number> = { calm: 0.1, curious: 0.55, grave: -0.75 };
const SMILE: Record<Mood, number> = { calm: 0.4, curious: 0.2, grave: -0.3 };

export const calmMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The living face. It breathes, blinks, glances about, follows the pointer, looks down at the field being
 * filled in and moves its lips with `letter`. With reduced motion it holds still. It stops while out of sight.
 */
export function KahinFace({ mood, letter }: { mood: Mood; letter: RefObject<string | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const feeling = useRef(mood);
  const redraw = useRef<() => void>(() => {});
  useEffect(() => {
    feeling.current = mood;
    redraw.current();
  }, [mood]);

  useEffect(() => {
    const el = canvas.current;
    if (!el || /jsdom/i.test(navigator.userAgent)) return;
    const ctx = el.getContext('2d');
    if (!ctx) return;

    const now: Pose = { ...REST };
    const pointer = { x: 0, y: 0, at: -Infinity };
    const glance = { x: 0, y: 0, until: 0 };
    let blinkAt = 1500;
    let last = 0;
    let frame = 0;
    let visible = false;
    const still = calmMotion();

    const paint = () => {
      const { width, height } = el.getBoundingClientRect();
      if (width === 0) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const [w, h] = [Math.round(width * dpr), Math.round(height * dpr)];
      if (el.width !== w || el.height !== h) {
        el.width = w;
        el.height = h;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const style = getComputedStyle(el);
      const ink = style.color;
      const paper = style.backgroundColor;
      const sum = (c: string) => (c.match(/[\d.]+/g) ?? []).slice(0, 3).reduce((s, n) => s + Number(n), 0);
      drawFace(ctx, width, height, now, { line: ink, paper, iris: style.borderTopColor, light: sum(ink) > sum(paper) });
    };

    const tick = (t: number) => {
      frame = requestAnimationFrame(tick);
      const dt = t - last;
      if (dt < 30) return;
      last = t;
      const toward = (key: keyof Pose, goal: number, ms: number) => {
        now[key] += (goal - now[key]) * (1 - Math.exp(-Math.min(dt, 100) / ms));
      };
      const box = el.getBoundingClientRect();
      const field = document.activeElement?.closest('.kahin input') ? document.activeElement : null;
      let [x, y] = [0, 0];
      if (field) {
        const f = field.getBoundingClientRect();
        x = (f.left + f.width / 2 - box.left - box.width / 2) / 400;
        y = -0.9;
      } else if (t - pointer.at < 4000) {
        x = (pointer.x - box.left - box.width / 2) / 420;
        y = -(pointer.y - box.top - box.height * 0.35) / 420;
      } else {
        if (t > glance.until) {
          const away = Math.random() < 0.45;
          glance.x = away ? Math.random() * 1.2 - 0.6 : 0;
          glance.y = away ? Math.random() * 0.6 - 0.35 : 0;
          glance.until = t + (away ? 700 : 1800) + Math.random() * 1600;
        }
        ({ x, y } = glance);
      }
      x = Math.max(-1, Math.min(1, x));
      y = Math.max(-1, Math.min(1, y));
      toward('lookX', x, 55);
      toward('lookY', y, 55);
      const said = letter.current?.toLocaleLowerCase('tr') ?? null;
      const talk = said === null ? 0 : 1;
      toward('yaw', x * 0.2 + 0.035 * Math.sin(t / 2300) + talk * 0.03 * Math.sin(t / 410), 320);
      toward('pitch', -y * 0.1 + 0.018 * Math.sin(t / 1700) + talk * 0.035 * Math.sin(t / 290), 320);
      toward('roll', (feeling.current === 'curious' ? 0.06 : 0) + 0.012 * Math.sin(t / 3100), 500);
      toward('brow', BROW[feeling.current] + talk * 0.12 * Math.sin(t / 530), 260);
      toward('smile', SMILE[feeling.current], 400);
      const [jaw, round] = said === null ? [0, 0] : (SHAPES[said] ?? (/\p{L}/u.test(said) ? [0.16, 0] : [0, 0]));
      toward('jaw', jaw, 45);
      toward('round', round, 60);
      if (t > blinkAt + 190) blinkAt = t + 1800 + Math.random() * 3600;
      const b = (t - blinkAt) / 190;
      now.lids = b > 0 && b < 1 ? Math.sin(b * Math.PI) ** 0.7 : field ? 0.28 : 0;
      paint();
    };

    const hold = () => {
      Object.assign(now, REST, { brow: BROW[feeling.current], smile: SMILE[feeling.current] });
      paint();
    };
    if (still) redraw.current = hold;
    const run = (on: boolean) => {
      if (on === visible) return;
      visible = on;
      if (still) {
        if (on) hold();
        return;
      }
      cancelAnimationFrame(frame);
      if (on) frame = requestAnimationFrame(tick);
    };
    const seen = new IntersectionObserver(([e]) => run(e.isIntersecting));
    seen.observe(el);
    const sized = new ResizeObserver(() => still && hold());
    sized.observe(el);
    const move = (e: PointerEvent) => Object.assign(pointer, { x: e.clientX, y: e.clientY, at: performance.now() });
    window.addEventListener('pointermove', move, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      seen.disconnect();
      sized.disconnect();
      window.removeEventListener('pointermove', move);
      redraw.current = () => {};
    };
  }, [letter]);

  return <canvas ref={canvas} className="kahin-face" aria-hidden="true" />;
}
