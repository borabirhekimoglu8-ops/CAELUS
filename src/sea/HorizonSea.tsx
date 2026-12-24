import { useEffect, useRef, type RefObject } from 'react';
import { calmMotion, drawsOnProcessor } from '../components/caelus/SeaCanvas';
import { seaDraws } from '../components/caelus/oneScene';
import type { HorizonSeaEngine, SeaTier } from './engine';
import type { SeaForecast } from './forecast';
import type { ShipModel } from '../naval/shipyard';
import type { ShipPose } from './ship/pose';
import './horizon-sea.css';

/** The part of the sea that has to be on the screen for it to be drawn. */
const IN_SIGHT = 0.34;

export interface HorizonSeaProps {
  forecast: SeaForecast;
  /** The letter being said, while CAELUS speaks. */
  letter?: RefObject<string | null>;
  thinking?: boolean;
  /** Where the horizon stands, as a share of the height from the top. */
  horizon?: number;
  /** Where the words in the sky end, as a share of the height from the top; the sky is shaded down to there. */
  words?: number;
  /** A ship built by the shipyard, standing on the water at its true length. */
  ship?: ShipOnSea | null;
}

export interface ShipOnSea {
  readonly model: ShipModel;
  readonly pose: ShipPose;
}

/**
 * The sea to the horizon, loaded only when it first comes into sight. It keeps the rules of the hologram sea:
 * one live scene on a page, the canvas given back while out of sight, one still picture with reduced motion or
 * without a graphics chip, and fewer pixels on a slow device. The last frame times are left on the element
 * (data-frame-ms), for measuring on a real phone without showing anything.
 */
export function HorizonSea({ forecast, letter, thinking = false, horizon = 0.54, words = 0.3, ship = null }: HorizonSeaProps) {
  const place = useRef<HTMLDivElement>(null);
  const now = useRef({ forecast, thinking, horizon, words, ship });
  const redraw = useRef<() => void>(() => {});
  const changed = useRef(true);

  const { waveM, periodS, waveFromDeg, windMs, windFromDeg, cloud, place: at, timeMs } = forecast;
  useEffect(() => {
    changed.current = true;
  }, [waveM, periodS, waveFromDeg, windMs, windFromDeg, cloud?.join(), at?.lat, at?.lon, timeMs, horizon, words, ship?.model, ship?.pose]);
  useEffect(() => {
    now.current = { forecast, thinking, horizon, words, ship };
    redraw.current();
  });

  useEffect(() => {
    const box = place.current;
    if (!box || /jsdom/i.test(navigator.userAgent)) return;
    const software = drawsOnProcessor();
    const still = calmMotion() || software;
    const tier: SeaTier = software ? 'still' : window.innerWidth < 760 ? 'phone' : 'full';
    let el: HTMLCanvasElement | null = null;
    let sea: HorizonSeaEngine | null = null;
    let afloat: ShipModel | null = null;
    /** Fewer directions of sky light on a phone, and anywhere the frames turn out slow. */
    let rays: 6 | 12 = tier === 'phone' ? 6 : 12;
    let free: (() => void) | null = null;
    let wanted = false;
    let gone = false;
    let inSight = false;
    /** Which start is the current one; a slow or failed load of an older one is ignored. */
    let attempt = 0;
    /** Graphics memory taken back in a row; after a few the sea stays dark instead of looping. */
    let losses = 0;
    let scale = software ? 0.5 : Math.min(window.devicePixelRatio || 1, 1.5);
    let frame = 0;
    let last = 0;
    let voice = 0;
    let voiceTime = 0;
    let times: number[] = [];
    const look = { turn: 0, tilt: 0 };
    const goal = { turn: 0, tilt: 0 };

    const fit = () => {
      if (!el || el.clientWidth === 0) return false;
      const [w, h] = [Math.round(el.clientWidth * scale), Math.round(el.clientHeight * scale)];
      if (el.width !== w || el.height !== h) [el.width, el.height] = [w, h];
      return true;
    };
    const paint = (dt: number) => {
      if (!sea || !fit()) return;
      if (changed.current) {
        sea.set(now.current.forecast);
        changed.current = false;
      }
      const model = now.current.ship?.model ?? null;
      if (model !== afloat) void launch(model);
      const pose = model && model === afloat ? now.current.ship?.pose : undefined;
      sea.draw(dt, { horizon: now.current.horizon, words: now.current.words, voice, voiceTime, ...look, ship: pose });
    };
    /** The ship's drawing is loaded only when there is a ship. */
    const launch = async (model: ShipModel | null) => {
      afloat = model;
      const on = sea;
      delete box.dataset.ship;
      delete box.dataset.shipError;
      if (!model) return on?.setShip(null);
      const { createShipLayer } = await import('./ship/shipLayer');
      if (on !== sea || afloat !== model) return;
      try {
        on?.setShip((tools) => createShipLayer(tools, model, rays));
        box.dataset.ship = 'afloat';
      } catch (error) {
        // The sea stays; the page says beside it that the ship cannot be drawn here.
        on?.setShip(null);
        box.dataset.shipError = String(error).slice(0, 300);
      }
      if (still) hold();
    };
    const tick = (t: number) => {
      frame = requestAnimationFrame(tick);
      const ms = t - last;
      if (ms < 15) return;
      last = t;
      const dt = Math.min(ms, 100) / 1000;
      // A pause (a hidden tab, a redraw elsewhere) says nothing about the speed of the device.
      if (ms < 500) times.push(ms);
      if (times.length >= 24) {
        const mean = times.reduce((a, b) => a + b, 0) / times.length;
        box.dataset.frameMs = mean.toFixed(1);
        losses = 0;
        if (mean > 34 && afloat && rays === 12) {
          // The ship's shading goes first; the picture gets coarser only after that.
          rays = 6;
          void launch(afloat);
        } else if (mean > 34 && scale > 0.45) scale = Math.max(0.45, scale * 0.85);
        times = [];
      }
      const speaking = letter?.current != null;
      const aim = speaking ? 1.5 : now.current.thinking ? 0.45 : 0;
      voice += (aim - voice) * (1 - Math.exp(-dt * 2.2));
      if (voice < 0.003) voice = 0;
      voiceTime = speaking ? voiceTime + dt : Math.min(9, voiceTime + dt * 0.6);
      const near = 1 - Math.exp(-dt * 2);
      look.turn += (goal.turn - look.turn) * near;
      look.tilt += (goal.tilt - look.tilt) * near;
      paint(dt);
    };
    // A still picture: a long first step, so the foam has settled, then a second pass.
    const hold = () => {
      paint(2);
      paint(1 / 30);
    };
    const stop = () => {
      wanted = false;
      cancelAnimationFrame(frame);
      redraw.current = () => {};
      sea?.dispose();
      el?.remove();
      free?.();
      el = sea = free = afloat = null;
    };
    // The phone may take the graphics memory back, for one in a tab left in the background.
    const lost = (event: Event) => {
      if (event.target !== el) return;
      event.preventDefault();
      stop();
      losses += 1;
      if (inSight && losses <= 3 && document.visibilityState === 'visible') void start();
    };
    const start = async () => {
      wanted = true;
      free = seaDraws();
      const mine = ++attempt;
      const stale = () => gone || !wanted || mine !== attempt;
      try {
        const { createHorizonSea } = await import('./engine');
        if (stale()) return;
        // A canvas of its own each time: one whose context was given back can't get another.
        el = document.createElement('canvas');
        el.addEventListener('webglcontextlost', lost);
        box.prepend(el);
        sea = createHorizonSea(el, tier);
        if (!sea) return stop();
        changed.current = true;
        if (still) {
          hold();
          // Only a new forecast or size draws the still picture again.
          redraw.current = () => changed.current && hold();
        } else frame = requestAnimationFrame(tick);
      } catch (error) {
        // The engine did not download, or cannot draw here: the page's other scene gets its turn back.
        if (stale()) return;
        box.dataset.error = String(error).slice(0, 300);
        stop();
      }
    };
    const shownAgain = () => {
      if (document.visibilityState !== 'visible') return;
      losses = 0;
      if (inSight && !wanted) void start();
    };
    document.addEventListener('visibilitychange', shownAgain);
    const seen = new IntersectionObserver(
      (all) => {
        inSight = all[all.length - 1].intersectionRatio >= IN_SIGHT;
        if (inSight && !wanted) void start();
        else if (!inSight && wanted) stop();
      },
      { threshold: [0, IN_SIGHT, 0.4] }
    );
    seen.observe(box);
    const sized = new ResizeObserver(() => still && sea && hold());
    sized.observe(box);
    const move = (e: PointerEvent) => {
      const rect = box.getBoundingClientRect();
      const lean = (n: number) => Math.max(-1, Math.min(1, n));
      goal.turn = -0.12 * lean((e.clientX - rect.left - rect.width / 2) / 500);
      goal.tilt = 0.03 * lean((e.clientY - rect.top - rect.height / 2) / 500);
    };
    if (!still) window.addEventListener('pointermove', move, { passive: true });
    return () => {
      gone = true;
      stop();
      seen.disconnect();
      sized.disconnect();
      window.removeEventListener('pointermove', move);
      document.removeEventListener('visibilitychange', shownAgain);
    };
  }, [letter]);

  return <div ref={place} className="horizon-sea" data-testid="horizon-sea" aria-hidden="true" />;
}
