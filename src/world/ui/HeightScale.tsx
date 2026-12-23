/**
 * How high the camera stands, read like the draught marks on a hull, and moved by the same scale.
 * Extended in `K4` all the way down to the `14 m` horizon (`SCALE_SURFACE_MAX = 21`) without adding a new lever.
 */
import { useEffect, useState } from 'react';
import type maplibregl from 'maplibre-gl';
import { getActiveLocale } from '../../i18n/activeLocale';
import { formatFluent } from '../../i18n/fluentEngine';
import {
  effectiveAltitudeM,
  SCALE_MIN,
  SCALE_SURFACE_MAX,
  scaleValueFromCamera,
} from '../descent';

/** Metres above the water of a camera looking straight down (Web Mercator, 512 px tiles). */
export function cameraHeightM(zoom: number, lat: number, viewPx: number, fovDeg: number): number {
  const metresPerPx = (40_075_016.7 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom);
  return (viewPx / 2 / Math.tan((fovDeg * Math.PI) / 360)) * metresPerPx;
}

export function heightText(m: number): string {
  if (m < 100) return `${Math.max(1, Math.round(m))} m`;
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  const km = m / 1000;
  return `${km < 10 ? km.toFixed(1) : Math.round(km / (km < 1000 ? 1 : 100)) * (km < 1000 ? 1 : 100)} km`;
}

/** Keeps the words readable over a bright photo of land or sea. */
const SHADE: React.CSSProperties = { background: 'color-mix(in srgb, var(--sea-bg) 72%, transparent)', padding: '0 4px' };

export interface HeightScaleProps {
  readonly map: maplibregl.Map | null;
  readonly descentProgress?: number;
  readonly compact?: boolean;
  readonly onHold?: () => void;
  readonly onScrubScale?: (scaleValue: number) => void;
}

export function HeightScale({
  map,
  descentProgress = 0,
  compact = false,
  onHold,
  onScrubScale,
}: HeightScaleProps) {
  const [at, setAt] = useState<{ zoom: number; pitch: number; lat: number; viewPx: number; fovDeg: number } | null>(null);

  useEffect(() => {
    if (!map) return;
    const read = () =>
      setAt({
        zoom: map.getZoom(),
        pitch: typeof map.getPitch === 'function' ? map.getPitch() : 0,
        lat: map.getCenter().lat,
        viewPx: map.getContainer().clientHeight,
        fovDeg: map.getVerticalFieldOfView(),
      });
    read();
    map.on('move', read);
    return () => {
      map.off('move', read);
    };
  }, [map]);

  if (!map || !at) return null;
  const locale = getActiveLocale();
  const heightM = effectiveAltitudeM(at.zoom, at.lat, at.viewPx, at.fovDeg, at.pitch, descentProgress);
  const scaleValue = scaleValueFromCamera(at.zoom, descentProgress);
  const marks = [
    { scale: 1.6, label: formatFluent(locale, 'world-height-planet') },
    { scale: 6.5, label: formatFluent(locale, 'world-height-sea') },
    { scale: 12, label: formatFluent(locale, 'world-height-port') },
    { scale: 16, label: formatFluent(locale, 'world-height-ship') },
    { scale: SCALE_SURFACE_MAX, label: formatFluent(locale, 'world-height-horizon') },
  ];
  const down = (scale: number) => `${((scale - SCALE_MIN) / (SCALE_SURFACE_MAX - SCALE_MIN)) * 100}%`;
  return (
    <div
      data-testid="world-stage-height"
      data-descended={descentProgress >= 1 ? 'true' : undefined}
      style={{ position: 'relative', height: '100%', width: compact ? 52 : 96, fontSize: 14, color: 'var(--sea-quiet)' }}
    >
      <strong
        data-testid="world-stage-height-value"
        style={{
          position: 'absolute',
          right: 0,
          bottom: '100%',
          paddingBottom: compact ? 6 : 14,
          color: 'var(--sea-text)',
          fontVariantNumeric: 'tabular-nums',
          whiteSpace: 'nowrap',
        }}
      >
        <span style={SHADE}>{heightText(heightM)}</span>
      </strong>
      {!compact &&
        marks.map((m) => (
          <span
            key={m.scale}
            aria-hidden="true"
            style={{ position: 'absolute', right: 32, top: down(m.scale), transform: 'translateY(-50%)', whiteSpace: 'nowrap', ...SHADE }}
          >
            {m.label}
          </span>
        ))}
      <input
        type="range"
        data-testid="world-stage-height-slider"
        aria-label={formatFluent(locale, 'world-height-aria')}
        aria-orientation="vertical"
        aria-valuetext={heightText(heightM)}
        min={SCALE_MIN}
        max={SCALE_SURFACE_MAX}
        step={0.1}
        value={Math.min(SCALE_SURFACE_MAX, Math.max(SCALE_MIN, Number(scaleValue.toFixed(2))))}
        onChange={(e) => {
          // A flight under way would pull the camera back.
          onHold?.();
          const next = Number(e.currentTarget.value);
          if (onScrubScale) {
            onScrubScale(next);
          } else {
            map.jumpTo({ zoom: next });
          }
        }}
        style={{
          position: 'absolute',
          right: 0,
          top: 0,
          height: '100%',
          width: compact ? 44 : 28,
          minWidth: compact ? 44 : 28,
          minHeight: 44,
          margin: 0,
          writingMode: 'vertical-lr',
          accentColor: 'var(--sea-live)',
          borderRadius: 0,
          cursor: 'pointer',
        }}
      />
    </div>
  );
}
