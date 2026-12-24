/**
 * The drawings of the work pages: drawn at the width they really have, so their words keep the size
 * of the page's own text on a phone. The colours are the page's, day and night.
 */
import './picture.css';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

const TEXT = 15;
const GUESS = 720;

/** `onPoint` gets how far along the picture the finger is, 0 to 1. */
export function Picture({ height: tall, label, testId, onPoint, onStep, children }: {
  readonly height: number | ((width: number) => number);
  readonly label: string;
  readonly testId?: string;
  readonly onPoint?: (along: number) => void;
  readonly onStep?: (by: -1 | 1) => void;
  readonly children: (width: number) => ReactNode;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(GUESS);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const sized = new ResizeObserver(() => {
      if (el.clientWidth > 0) setWidth(el.clientWidth);
    });
    sized.observe(el);
    return () => sized.disconnect();
  }, []);
  const height = typeof tall === 'number' ? tall : tall(width);
  const point = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width > 0) onPoint?.(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)));
  };
  const key = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : null;
    if (by === null) return;
    e.preventDefault();
    onStep?.(by);
  };
  return (
    <svg
      ref={ref}
      className="hp-picture"
      style={{ height }}
      viewBox={`0 0 ${width} ${height}`}
      role={onStep ? 'group' : 'img'}
      aria-label={label}
      data-testid={testId}
      tabIndex={onStep ? 0 : undefined}
      onPointerDown={onPoint && point}
      onPointerMove={onPoint && ((e) => (e.pointerType === 'mouse' || e.buttons > 0) && point(e))}
      onKeyDown={onStep && key}
    >
      {children(width)}
    </svg>
  );
}

const span = (values: readonly number[]) => ({ lo: Math.min(0, ...values), hi: Math.max(1, ...values) });
const path = (points: readonly (readonly [number, number])[]) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');

export interface Stroke {
  readonly id: string;
  readonly name: string;
  readonly values: readonly number[];
}
const DASH = ['', '9 5', '2 5'];

/** Lines over the same years, named above them; what is under the water is money still out. */
export function LinesPicture({ label, lines, from, to, height = 330 }: {
  readonly label: string;
  readonly lines: readonly Stroke[];
  readonly from: string;
  readonly to: string;
  readonly height?: number;
}) {
  const { lo, hi } = span(lines.flatMap((l) => l.values));
  return (
    <Picture height={height} label={label}>
      {(w) => {
        const inRow = w >= 560;
        const top = (inRow ? 1 : lines.length) * (TEXT + 9) + 14;
        const y = (v: number) => top + ((hi - v) / (hi - lo)) * (height - 34 - top);
        return (
          <>
            <rect className="hp-under" x={0} y={y(0)} width={w} height={Math.max(0, height - 24 - y(0))} />
            <line className="hp-surface" x1={0} x2={w} y1={y(0)} y2={y(0)} />
            {lines.map((l, i) => {
              const x = inRow ? (i * w) / lines.length : 0;
              const row = inRow ? 0 : i * (TEXT + 9);
              return (
                <g key={l.id} className={`hp-stroke s${i}`} strokeDasharray={DASH[i]}>
                  <path d={path(l.values.map((v, k) => [(k / (l.values.length - 1)) * w, y(v)]))} />
                  <path d={`M${x} ${row + 10}h30`} />
                  <text x={x + 40} y={row + TEXT}>{l.name}</text>
                </g>
              );
            })}
            <text x={0} y={height - 4}>{from}</text>
            <text x={w} y={height - 4} textAnchor="end">{to}</text>
          </>
        );
      }}
    </Picture>
  );
}

/** The cash of a year as a tide: above the line there is money, under it there is none. */
export function TidePicture({ label, weeks, chosen, floor, floorName, months, say, onChoose, height = 270 }: {
  readonly label: string;
  readonly weeks: readonly number[];
  readonly chosen: number;
  readonly floor: number;
  readonly floorName: string;
  readonly months: readonly { readonly at: number; readonly name: string }[];
  readonly say: string;
  readonly onChoose: (week: number) => void;
  readonly height?: number;
}) {
  const { lo, hi } = span([...weeks, floor]);
  const y = (v: number) => 40 + ((hi - v) / (hi - lo)) * (height - 72);
  const n = weeks.length - 1;
  return (
    <Picture height={height} label={label} testId="cash-picture" onPoint={(a) => onChoose(Math.round(a * n))} onStep={(by) => onChoose(Math.min(n, Math.max(0, chosen + by)))}>
      {(w) => {
        const x = (i: number) => (i / n) * w;
        const line = weeks.map((v, i) => [x(i), y(v)] as const);
        return (
          <>
            <rect className="hp-under" x={0} y={y(0)} width={w} height={Math.max(0, height - 24 - y(0))} />
            <path className="hp-fill" d={`${path([[0, y(0)], ...line.map(([a, b]) => [a, Math.min(b, y(0))] as const), [w, y(0)]])}Z`} />
            <path className="hp-fill low" d={`${path([[0, y(0)], ...line.map(([a, b]) => [a, Math.max(b, y(0))] as const), [w, y(0)]])}Z`} />
            <line className="hp-surface" x1={0} x2={w} y1={y(0)} y2={y(0)} />
            <line className="hp-limit" x1={0} x2={w} y1={y(floor)} y2={y(floor)} />
            <text x={w} y={y(floor) - 6} textAnchor="end">{floorName}</text>
            <g className="hp-stroke s1"><path d={path(line)} /></g>
            <rect className={weeks[chosen] < floor ? 'hp-mark low' : 'hp-mark'} x={x(chosen) - 5} y={y(weeks[chosen]) - 5} width={10} height={10} />
            <text className="hp-said" x={0} y={18}>{say}</text>
            {months.filter((m) => x(m.at) < w - 60).map((m) => (
              <text key={m.at} x={x(m.at)} y={height - 4}>{m.name}</text>
            ))}
          </>
        );
      }}
    </Picture>
  );
}

/** A year of days: how full each is expected to be, the limit that asks for another trip, and the holidays. */
export function YearPicture({ label, days, limit, limitName, chosen, onChoose, height = 230 }: {
  readonly label: string;
  readonly days: readonly { readonly demand: number; readonly holiday: boolean; readonly month: string | null }[];
  readonly limit: number;
  readonly limitName: string;
  readonly chosen: number;
  readonly onChoose: (day: number) => void;
  readonly height?: number;
}) {
  const hi = Math.max(limit, ...days.map((d) => d.demand)) * 1.06;
  const ground = height - 26;
  const y = (v: number) => ground - (Math.max(0, v) / hi) * (ground - 14);
  const n = days.length;
  return (
    <Picture height={height} label={label} testId="season-picture" onPoint={(a) => onChoose(Math.min(n - 1, Math.floor(a * n)))} onStep={(by) => onChoose(chosen + by)}>
      {(w) => {
        const x = (i: number) => (i / n) * w;
        const every = w < 560 ? 3 : 1;
        return (
          <>
            <path className="hp-fill" d={`${path([[0, ground], ...days.map((d, i) => [x(i + 0.5), y(d.demand)] as const), [w, ground]])}Z`} />
            <path className="hp-over" d={days.map((d, i) => (d.demand >= limit ? `M${x(i + 0.5).toFixed(1)} ${y(limit).toFixed(1)}V${y(d.demand).toFixed(1)}` : '')).join('')} strokeWidth={Math.max(1, w / n)} />
            <line className="hp-limit" x1={0} x2={w} y1={y(limit)} y2={y(limit)} />
            <text x={0} y={y(limit) - 7}>{limitName}</text>
            <path className="hp-ticks" d={days.map((d, i) => (d.holiday ? `M${x(i + 0.5).toFixed(1)} ${ground}v6` : '')).join('')} />
            <line className="hp-surface" x1={x(chosen + 0.5)} x2={x(chosen + 0.5)} y1={0} y2={ground} />
            {days
              .flatMap((d, i) => (d.month ? [{ i, name: d.month }] : []))
              .filter((m, k) => k % every === 0 && x(m.i) < w - 34)
              .map((m) => (
                <text key={m.i} x={x(m.i)} y={height - 3}>{m.name}</text>
              ))}
          </>
        );
      }}
    </Picture>
  );
}

/** How often each outcome came up; those that lose money are marked, and three outcomes are named. */
export function ChancePicture({ label, bins, marks, height = 230 }: {
  readonly label: string;
  readonly bins: readonly { readonly from: number; readonly to: number; readonly share: number }[];
  readonly marks: readonly { readonly at: number; readonly name: string }[];
  readonly height?: number;
}) {
  const top = Math.max(0.01, ...bins.map((b) => b.share));
  const from = bins[0]?.from ?? 0;
  const to = bins[bins.length - 1]?.to ?? 1;
  const ground = height - 12;
  const words = marks.length * (TEXT + 6);
  return (
    <Picture height={height} label={label}>
      {(w) => {
        const x = (v: number) => ((v - from) / Math.max(1, to - from)) * w;
        return (
          <>
            {bins.map((b) => {
              const h = (b.share / top) * (ground - words - 10);
              return <rect key={b.from} className={b.to <= 0 ? 'hp-bar low' : 'hp-bar'} x={x(b.from) + 1} y={ground - h} width={Math.max(1, x(b.to) - x(b.from) - 2)} height={h} />;
            })}
            {marks.map((m, i) => {
              const at = x(m.at);
              return (
                <g key={m.name}>
                  <line className="hp-surface" x1={at} x2={at} y1={i * (TEXT + 6) + 4} y2={ground} />
                  <text x={Math.max(0, Math.min(at + 7, w - m.name.length * 8))} y={i * (TEXT + 6) + TEXT}>{m.name}</text>
                </g>
              );
            })}
          </>
        );
      }}
    </Picture>
  );
}

/** From one amount to another, step by step, top to bottom, so every step has room for its name. */
export function StepsPicture({ label, steps }: {
  readonly label: string;
  readonly steps: readonly { readonly id: string; readonly name: string; readonly from: number; readonly to: number; readonly whole: boolean; readonly said: string }[];
}) {
  // Where a name and its amount do not fit side by side, the amount goes on a line of its own.
  const rowOf = (w: number) => (steps.some((s) => s.name.length * 8 + s.said.length * 10 + 12 > w) ? 68 : 46);
  const { lo, hi } = span(steps.flatMap((s) => [s.from, s.to]));
  return (
    <Picture height={(w) => steps.length * rowOf(w)} label={label}>
      {(w) => {
        const row = rowOf(w);
        const amount = row - 46 + TEXT + 3;
        const x = (v: number) => ((v - lo) / (hi - lo)) * w;
        return steps.map((s, i) => (
          <g key={s.id}>
            <text x={0} y={i * row + TEXT + 3}>{s.name}</text>
            <text x={w} y={i * row + amount} textAnchor="end" className="hp-said">{s.said}</text>
            {s.from !== s.to && <rect className={s.whole ? 'hp-bar whole' : s.to < s.from ? 'hp-bar low' : 'hp-bar'} x={Math.min(x(s.from), x(s.to))} y={i * row + amount + 8} width={Math.max(2, Math.abs(x(s.to) - x(s.from)))} height={8} />}
          </g>
        ));
      }}
    </Picture>
  );
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface Harbour {
  readonly id: string;
  readonly name: string;
  readonly lat: number;
  readonly lon: number;
}

/** Ports where they really lie, the lines that would run between them, and the ones that meet at the hub. */
export function NetworkPicture({ label, hub, spokes, height = 320 }: {
  readonly label: string;
  readonly hub: Harbour;
  readonly spokes: readonly Harbour[];
  readonly height?: number;
}) {
  const all = [hub, ...spokes];
  const lats = all.map((p) => p.lat);
  const lons = all.map((p) => p.lon);
  const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const midLon = (Math.min(...lons) + Math.max(...lons)) / 2;
  const squeeze = Math.cos((midLat * Math.PI) / 180);
  return (
    <Picture height={height} label={label} testId="hub-picture">
      {(w) => {
        const scale = Math.min(
          (w - 130) / Math.max(0.2, (Math.max(...lons) - Math.min(...lons)) * squeeze),
          (height - 76) / Math.max(0.2, Math.max(...lats) - Math.min(...lats)),
        );
        const at = (p: Harbour) => [w / 2 + (p.lon - midLon) * squeeze * scale, height / 2 - (p.lat - midLat) * scale] as const;
        // Two names on one spot cannot be read: each takes the first free side of its port, further out if it must.
        const taken: Box[] = all.map((p) => {
          const [x, y] = at(p);
          return { x: x - 5, y: y - 5, w: 10, h: 10 };
        });
        const names = all.map((p) => {
          const [x, y] = at(p);
          const wide = p.name.length * (p === hub ? 9.4 : 8);
          const sides = [0, 20, 40].flatMap((out) => [
            { x: x - wide / 2, y: y - 12 - out },
            { x: x - wide / 2, y: y + 24 + out },
            { x: x + 12, y: y + 5 + out },
            { x: x - 12 - wide, y: y + 5 + out },
            { x: x + 12, y: y + 5 - out },
            { x: x - 12 - wide, y: y + 5 - out },
          ]);
          const boxes = sides.map((side) => ({ x: Math.min(w - wide, Math.max(0, side.x)), y: side.y - TEXT, w: wide, h: TEXT + 4 }));
          const spot = boxes.find((b) => !taken.some((t) => b.x < t.x + t.w && t.x < b.x + b.w && b.y < t.y + t.h && t.y < b.y + b.h)) ?? boxes[0];
          taken.push(spot);
          return spot;
        });
        return (
          <>
            {all.flatMap((a, i) => all.slice(i + 1).map((b) => <path key={`${a.id}-${b.id}`} className={i === 0 ? 'hp-spoke' : 'hp-direct'} d={path([at(a), at(b)])} />))}
            {all.map((p, i) => {
              const [x, y] = at(p);
              return (
                <g key={p.id}>
                  <circle className={p === hub ? 'hp-harbour hub' : 'hp-harbour'} cx={x} cy={y} r={p === hub ? 7 : 4} />
                  <text className={p === hub ? 'hp-said' : undefined} x={names[i].x} y={names[i].y + TEXT}>{p.name}</text>
                </g>
              );
            })}
          </>
        );
      }}
    </Picture>
  );
}

/** The ship across the water: what it draws, what speed and sea take, and the bottom. Heights are to scale. */
export function KeelPicture({ label, draught, sinks, bed, words, short, height = 280 }: {
  readonly label: string;
  readonly draught: number;
  readonly sinks: number;
  readonly bed: number;
  readonly words: { readonly draught: string; readonly sinks: string; readonly bed: string };
  readonly short: boolean;
  readonly height?: number;
}) {
  const sea = 56;
  const deepest = Math.max(bed, draught + sinks, 1);
  const y = (metres: number) => sea + (metres / deepest) * (height - sea - 34);
  return (
    <Picture height={height} label={label} testId="keel-picture">
      {(w) => {
        const left = w * 0.08;
        const right = w * 0.92;
        const keel = y(draught);
        return (
          <>
            <rect className="hp-under" x={0} y={sea} width={w} height={Math.max(0, y(bed) - sea)} />
            <path className="hp-ship" d={`M${left} ${sea - 26}H${right}L${right - 14} ${keel}H${left + 22}Z`} />
            <rect className="hp-fill low" x={left + 22} y={keel} width={right - left - 36} height={Math.max(0, y(draught + sinks) - keel)} />
            <line className="hp-surface" x1={0} x2={w} y1={sea} y2={sea} />
            <rect className={short ? 'hp-bar low' : 'hp-bar'} x={0} y={y(bed)} width={w} height={4} />
            <text className="hp-hull" x={left + 34} y={Math.max(sea + TEXT + 2, (sea + keel) / 2 + 5)}>{words.draught}</text>
            <text x={left + 34} y={Math.min(y(bed) - 6, y(draught + sinks) + TEXT + 2)}>{words.sinks}</text>
            <text x={0} y={height - 8}>{words.bed}</text>
          </>
        );
      }}
    </Picture>
  );
}
