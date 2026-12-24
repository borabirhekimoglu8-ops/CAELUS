/** The screen is the sea: the ship at its true size on it, or, without a twin, only its true length. */
import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { drawsOnProcessor } from '../../components/caelus/SeaCanvas';
import type { ShipModel } from '../../naval/shipyard';
import { HorizonSea } from '../../sea/HorizonSea';
import { seaInputs, UNKNOWN_SEA, type SeaForecast } from '../../sea/forecast';
import { distanceFor, onScreen, type ShipPose } from '../../sea/ship/pose';
import { isDay, skyAt } from '../../sea/sky';
import type { FleetCopy } from './fleetCopy';
import type { FleetShip } from './fleetShip';

export type Sight = 'side' | 'quarter' | 'bow' | 'stern' | 'other' | 'above';
export type Light = 'now' | 'evening' | 'night';

export interface ShipView {
  /** Degrees the camera looks to the right of the bow; 90 shows the port side. */
  readonly bearing: number;
  readonly above: boolean;
  /** The chosen sight, until the ship is turned by hand. */
  readonly sight: Sight | null;
  readonly look: ShipPose['look'];
  readonly light: Light;
  readonly deckLights: boolean;
  readonly sizes: boolean;
  readonly turning: boolean;
  readonly turnedRound: boolean;
}

export const SIGHTS: Record<Sight, number> = { side: 90, quarter: 118, bow: 172, stern: 8, other: -90, above: 122 };
export const FIRST_VIEW: ShipView = {
  bearing: SIGHTS.side, above: false, sight: 'side', look: 'solid', light: 'now', deckLights: false, sizes: false, turning: false, turnedRound: false,
};

const HOUR = 3_600_000;
/** The next moment of the asked light at a place: the sun just on the horizon, or well below it. */
export function momentOf(light: Light, nowMs: number, place: { lat: number; lon: number }): number {
  if (light === 'now') return nowMs;
  const wanted = light === 'evening' ? 0.02 : -0.35;
  let best = nowMs;
  let gap = Infinity;
  for (let ms = nowMs; ms < nowMs + 24 * HOUR; ms += HOUR / 6) {
    const high = skyAt(ms, place.lat, place.lon).sun[1];
    const setting = high > skyAt(ms + HOUR / 6, place.lat, place.lon).sun[1];
    const g = Math.abs(high - wanted) + (setting ? 0 : 1);
    if (g < gap) [best, gap] = [ms, g];
  }
  return best;
}

const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function ShipStage({ ship, model, view, onView, sea, heading, speedKn, rising, narrowed, copy, children }: {
  readonly ship: FleetShip | null;
  readonly model: ShipModel | null;
  readonly view: ShipView;
  readonly onView: (view: ShipView) => void;
  /** The forecast where the ship is; everything unknown when its place is not known. */
  readonly sea: SeaForecast;
  /** From the ship's own AIS message; null when it sent none. */
  readonly heading: number | null;
  readonly speedKn: number;
  /** Show the ship rising from its keel once. */
  readonly rising: boolean;
  /** A panel covers the lower part of a phone's screen. */
  readonly narrowed: boolean;
  readonly copy: FleetCopy['stage'];
  readonly children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 1200, h: 800 });
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // The hull grows from the keel up in about two and a half seconds, once.
  const [built, setBuilt] = useState<number | null>(null);
  useEffect(() => {
    // Without a graphics chip each step would be a whole new still picture.
    if (!model || !rising || calm() || drawsOnProcessor()) return setBuilt(null);
    let frame = 0;
    const from = performance.now();
    const step = (t: number) => {
      const done = (t - from) / 2400;
      setBuilt(done < 1 ? Math.max(0, done) : null);
      if (done < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [model, rising]);

  const held = useRef(false);
  const latest = useRef({ view, onView });
  latest.current = { view, onView };
  useEffect(() => {
    if (!view.turning || !model || calm()) return;
    let frame = 0;
    let last = performance.now();
    const step = (t: number) => {
      const { view: v, onView: change } = latest.current;
      if (!held.current) change({ ...v, bearing: v.bearing + ((t - last) / 1000) * 7, sight: null });
      last = t;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [view.turning, model]);

  const wide = size.w >= 760;
  const aspect = size.w / Math.max(1, size.h);
  const horizon = view.above ? 0.24 : wide ? 0.6 : narrowed ? 0.3 : 0.43;
  const forecast = useMemo<SeaForecast>(
    () => (sea.place && sea.timeMs !== null ? { ...sea, timeMs: momentOf(view.light, sea.timeMs, sea.place) } : sea),
    [sea, view.light],
  );
  const day = useMemo(() => isDay(seaInputs(forecast).sky.sun), [forecast]);

  const course = (heading ?? 327) + (view.turnedRound ? 180 : 0);
  const pose = useMemo<ShipPose | null>(() => {
    if (!model) return null;
    const across = Math.abs(Math.sin((view.bearing * Math.PI) / 180));
    const seen = model.lengthM * Math.max(across, 0.42) + model.beamM * (1 - across);
    const share = wide ? (model.lengthM > 150 ? 0.62 : 0.54) : 0.9;
    return {
      azimuth: course + view.bearing, heading: course, distanceM: distanceFor(seen, share, aspect),
      eyeM: view.above ? 52 : wide ? 15 : 12, speedKn, lights: view.deckLights ? 1 : 0, look: view.look, built,
    };
  }, [model, view.bearing, view.above, view.look, view.deckLights, course, wide, aspect, speedKn, built]);

  const grab = (e: PointerEvent<HTMLDivElement>) => {
    if (!model || (e.target instanceof Element && e.target.closest('button, a, input, form, select, aside, figure, details'))) return;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    held.current = true;
    let x = e.clientX;
    const move = (m: globalThis.PointerEvent) => {
      const { view: v, onView: change } = latest.current;
      change({ ...v, bearing: v.bearing - (m.clientX - x) * (wide ? 0.22 : 0.45), above: false, sight: null });
      x = m.clientX;
    };
    const end = () => {
      held.current = false;
      el.removeEventListener('pointermove', move);
    };
    el.addEventListener('pointermove', move);
    for (const kind of ['pointerup', 'pointercancel'] as const) el.addEventListener(kind, end, { once: true });
  };

  return (
    <div
      ref={box}
      className="fl-stage"
      data-testid="fleet-stage"
      data-day={day || undefined}
      data-turns={model ? 'true' : undefined}
      onPointerDown={grab}
    >
      <HorizonSea forecast={forecast ?? UNKNOWN_SEA} horizon={horizon} words={wide ? 0.36 : 0.42} ship={model && pose ? { model, pose } : null} />
      {!model && ship?.lengthM ? <TrueLength metres={ship.lengthM} width={size.w} horizon={horizon} copy={copy} /> : null}
      {model && pose && view.sizes && built === null ? <Sizes model={model} pose={pose} aspect={aspect} horizon={horizon} copy={copy} /> : null}
      {children}
    </div>
  );
}

/** A ship whose shape is not known is not given another ship's shape: a bar as long as the ship lies on the water. */
function TrueLength({ metres, width, horizon, copy }: { metres: number; width: number; horizon: number; copy: FleetCopy['stage'] }) {
  const long = Math.min(width * (width >= 760 ? 0.54 : 0.84), 900) * Math.min(1, Math.max(0.28, metres / 250));
  return (
    <div className="fl-length" data-testid="fleet-true-length" style={{ width: long, top: `calc(${horizon * 100}% + 34px)` }}>
      <span>{copy.metres(metres)}</span>
    </div>
  );
}

function Sizes({ model, pose, aspect, horizon, copy }: { model: ShipModel; pose: ShipPose; aspect: number; horizon: number; copy: FleetCopy['stage'] }) {
  const half = model.lengthM / 2;
  const near = Math.sin(((pose.azimuth - pose.heading) * Math.PI) / 180) > 0 ? -1 : 1;
  const side = near * (model.beamM / 2 + 5);
  const at = (x: number, y: number, z: number) => onScreen([x, y, z], pose, aspect, horizon);
  const lines = [
    { name: copy.length(model.lengthM), from: at(-half, 0.2, side), to: at(half, 0.2, side) },
    { name: copy.beam(model.beamM), from: at(half + 5, 0.2, -model.beamM / 2), to: at(half + 5, 0.2, model.beamM / 2) },
    { name: copy.height(model.measured.airDraftM), from: at(-half - 5, 0, side), to: at(-half - 5, model.measured.airDraftM, side) },
  ];
  return (
    <div className="fl-sizes" data-testid="fleet-sizes">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {lines.map(({ name, from, to }) =>
          from && to ? <line key={name} x1={from.x * 100} y1={from.y * 100} x2={to.x * 100} y2={to.y * 100} /> : null,
        )}
      </svg>
      {lines.map(({ name, from, to }) =>
        from && to ? (
          <span key={name} style={{ left: `clamp(48px, ${((from.x + to.x) / 2) * 100}%, calc(100% - 48px))`, top: `${((from.y + to.y) / 2) * 100}%` }}>{name}</span>
        ) : null,
      )}
    </div>
  );
}
