/**
 * A line from the bow to the stern, drawn on the ship's own photo: three points to drag, a loupe
 * under the finger, the found edge drawn as you go. The photo never leaves the device.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { outlineShipOffPage } from '../../naval/shipyard/client';
import type { PhotoPixels, SegmentFailure } from '../../naval/shipyard/types';
import type { FleetCopy } from './fleetCopy';
import { yardInput, type PhotoLine, type Point } from './yard';

type Handle = 'bow' | 'stern' | 'corner';
type Brush = 'add' | 'remove';
type EdgeState = 'looking' | 'found' | SegmentFailure;

const SIDE_HANDLES: readonly Handle[] = ['bow', 'stern', 'corner'];
const END_HANDLES: readonly Handle[] = ['bow', 'stern'];
const ZOOM = 3;
const LOUPE = 128;
const BRUSH = 0.008;
const inside = (v: number) => Math.min(0.998, Math.max(0.002, v));

/** Everything that is not the ship is dimmed, and its edge drawn, on a canvas over the photo. */
function drawEdge(canvas: HTMLCanvasElement, mask: Uint8Array | null, { width: w, height: h }: PhotoPixels) {
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx || !mask) return;
  const image = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const edge = mask[i] && (!mask[i - 1] || !mask[i + 1] || !mask[i - w] || !mask[i + w]);
      if (edge) image.data.set([87, 224, 210, 235], i * 4);
      else if (!mask[i]) image.data.set([4, 16, 26, 140], i * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
}

export function LineOnPhoto({ url, alt, pixels, line, onChange, copy, endView = false }: {
  readonly url: string;
  readonly alt: string;
  readonly pixels: PhotoPixels;
  readonly line: PhotoLine;
  readonly onChange: (line: PhotoLine) => void;
  readonly copy: FleetCopy['line'];
  /** Bow or stern end-on photo: only the two waterline ends are placed. */
  readonly endView?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const edge = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<EdgeState>('looking');
  const [held, setHeld] = useState<Handle | null>(null);
  const [brush, setBrush] = useState<Brush | null>(null);
  const strokes = useRef(false);
  const handles = endView ? END_HANDLES : SIDE_HANDLES;

  // The edge is looked for again a moment after the line has come to rest.
  useEffect(() => {
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      setState('looking');
      const input = yardInput(pixels, line, { lengthM: 1, beamM: 1, draftM: 1, grossTonnage: null }, 'service');
      const found = await outlineShipOffPage(input, stop.signal).catch(() => null);
      if (stop.signal.aborted || !found) return;
      if (edge.current) drawEdge(edge.current, found.ok ? found.mask : null, pixels);
      setState(found.ok ? 'found' : found.reason);
    }, 350);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [pixels, line]);

  const share = (e: PointerEvent): Point => {
    const r = box.current!.getBoundingClientRect();
    return { x: inside((e.clientX - r.left) / r.width), y: inside((e.clientY - r.top) / r.height) };
  };

  const grab = (handle: Handle) => (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const button = e.currentTarget;
    button.focus({ preventScroll: true });
    button.setPointerCapture(e.pointerId);
    // The point keeps its distance to the finger, so it does not jump on touch.
    const from = share(e);
    const off = { x: line[handle].x - from.x, y: line[handle].y - from.y };
    setHeld(handle);
    const move = (m: globalThis.PointerEvent) => {
      const p = share(m as unknown as PointerEvent);
      onChange({ ...line, [handle]: { x: inside(p.x + off.x), y: inside(p.y + off.y) } });
    };
    const end = () => {
      button.removeEventListener('pointermove', move);
      setHeld(null);
    };
    button.addEventListener('pointermove', move);
    for (const kind of ['pointerup', 'pointercancel'] as const) button.addEventListener(kind, end, { once: true });
  };

  const nudge = (handle: Handle) => (e: KeyboardEvent) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    const far = e.shiftKey ? 10 : 1;
    const p = line[handle];
    onChange({ ...line, [handle]: { x: inside(p.x + (step[0] * far) / pixels.width), y: inside(p.y + (step[1] * far) / pixels.height) } });
  };

  const paint = (e: PointerEvent) => {
    if (!brush || !strokes.current) return;
    onChange({ ...line, [brush]: [...line[brush], { ...share(e), r: BRUSH }] });
  };

  const pct = (v: number) => `${v * 100}%`;
  const { bow, stern, corner } = line;
  const under = bow.y + ((corner.x - bow.x) * (stern.y - bow.y)) / (stern.x - bow.x || 1e-6);
  const at = held && line[held];
  const width = box.current?.clientWidth ?? 0;
  const height = (width * pixels.height) / pixels.width;

  return (
    <figure className="fl-line" data-testid="shipyard-line">
      <div
        ref={box}
        className="fl-line-photo"
        data-brush={brush ?? undefined}
        onPointerDown={(e) => {
          if (!brush) return;
          strokes.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          paint(e);
        }}
        onPointerMove={paint}
        onPointerUp={() => { strokes.current = false; }}
        onPointerCancel={() => { strokes.current = false; }}
      >
        <img src={url} alt={alt} draggable={false} />
        <canvas ref={edge} aria-hidden="true" style={bow.x > stern.x ? { transform: 'scaleX(-1)' } : undefined} />
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <line className="fl-line-ground" x1={bow.x * 100} y1={bow.y * 100} x2={stern.x * 100} y2={stern.y * 100} />
          <line x1={bow.x * 100} y1={bow.y * 100} x2={stern.x * 100} y2={stern.y * 100} />
          {!endView && <line className="fl-line-corner" x1={corner.x * 100} y1={corner.y * 100} x2={corner.x * 100} y2={under * 100} />}
        </svg>
        {handles.map((handle) => (
          <button
            key={handle}
            type="button"
            className="fl-point"
            data-handle={handle}
            data-testid={`shipyard-point-${handle}`}
            aria-label={`${copy.points[handle]}. ${copy.keys}`}
            aria-disabled={brush !== null}
            style={{ insetInlineStart: 'auto', left: pct(line[handle].x), top: pct(line[handle].y) }}
            onPointerDown={brush ? undefined : grab(handle)}
            onKeyDown={nudge(handle)}
          >
            <span>{copy.points[handle]}</span>
          </button>
        ))}
        {at && (
          <div
            className="fl-loupe"
            aria-hidden="true"
            style={{
              // On the side away from the finger.
              [at.x < 0.5 ? 'right' : 'left']: 8,
              backgroundImage: `url("${url}")`,
              backgroundSize: `${width * ZOOM}px ${height * ZOOM}px`,
              backgroundPosition: `${LOUPE / 2 - at.x * width * ZOOM}px ${LOUPE / 2 - at.y * height * ZOOM}px`,
            }}
          />
        )}
      </div>
      <figcaption role="status">{copy.states[state]}</figcaption>
      <div className="fl-row">
        {(['add', 'remove'] as const).map((b) => (
          <button key={b} type="button" className="fl-word" data-testid={`shipyard-brush-${b}`} aria-pressed={brush === b} onClick={() => setBrush(brush === b ? null : b)}>
            {copy.brushes[b]}
          </button>
        ))}
        {line.add.length + line.remove.length > 0 && (
          <button type="button" className="fl-word" onClick={() => onChange({ ...line, add: [], remove: [] })}>{copy.clearBrush}</button>
        )}
      </div>
    </figure>
  );
}
