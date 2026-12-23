/**
 * How high the camera stands, read like the draught marks on a hull, and moved by the same scale.
 */
import { useEffect, useState } from 'react';
import type maplibregl from 'maplibre-gl';
import { pickLocaleText } from '../../i18n/activeLocale';

/** Metres above the water of a camera looking straight down (Web Mercator, 512 px tiles). */
export function cameraHeightM(zoom: number, lat: number, viewPx: number, fovDeg: number): number {
  const metresPerPx = (40_075_016.7 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom);
  return (viewPx / 2 / Math.tan((fovDeg * Math.PI) / 360)) * metresPerPx;
}

export function heightText(m: number): string {
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  const km = m / 1000;
  return `${km < 10 ? km.toFixed(1) : Math.round(km / (km < 1000 ? 1 : 100)) * (km < 1000 ? 1 : 100)} km`;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 18.5;

/** Keeps the words readable over a bright photo of land or sea. */
const SHADE: React.CSSProperties = { background: 'color-mix(in srgb, var(--sea-bg) 72%, transparent)', padding: '0 4px' };

export function HeightScale({ map, onHold }: { map: maplibregl.Map | null; onHold?: () => void }) {
  const [at, setAt] = useState<{ zoom: number; heightM: number } | null>(null);

  useEffect(() => {
    if (!map) return;
    const read = () => setAt({ zoom: map.getZoom(), heightM: cameraHeightM(map.getZoom(), map.getCenter().lat, map.getContainer().clientHeight, map.getVerticalFieldOfView()) });
    read();
    map.on('move', read);
    return () => {
      map.off('move', read);
    };
  }, [map]);

  if (!map || !at) return null;
  const marks = [
    { zoom: 1.6, label: pickLocaleText({ tr: 'Gezegen', en: 'Planet' }) },
    { zoom: 6.5, label: pickLocaleText({ tr: 'Deniz', en: 'Sea' }) },
    { zoom: 12, label: pickLocaleText({ tr: 'Liman', en: 'Port' }) },
    { zoom: 16, label: pickLocaleText({ tr: 'Gemi', en: 'Ship' }) },
  ];
  const down = (zoom: number) => `${((zoom - MIN_ZOOM) / (MAX_ZOOM - MIN_ZOOM)) * 100}%`;
  return (
    <div data-testid="world-stage-height" style={{ position: 'relative', height: '100%', width: 96, fontSize: 14, color: 'var(--sea-quiet)' }}>
      <strong data-testid="world-stage-height-value" style={{ position: 'absolute', right: 0, bottom: '100%', paddingBottom: 14, color: 'var(--sea-text)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
        <span style={SHADE}>{heightText(at.heightM)}</span>
      </strong>
      {marks.map((m) => (
        <span key={m.zoom} aria-hidden="true" style={{ position: 'absolute', right: 28, top: down(m.zoom), transform: 'translateY(-50%)', ...SHADE }}>
          {m.label}
        </span>
      ))}
      <input
        type="range"
        data-testid="world-stage-height-slider"
        aria-label={pickLocaleText({ tr: 'Yükseklik', en: 'Height' })}
        aria-orientation="vertical"
        aria-valuetext={heightText(at.heightM)}
        min={MIN_ZOOM}
        max={MAX_ZOOM}
        step={0.1}
        value={Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, at.zoom))}
        onChange={(e) => {
          // A flight under way would pull the camera back.
          onHold?.();
          map.jumpTo({ zoom: Number(e.currentTarget.value) });
        }}
        style={{ position: 'absolute', right: 0, top: 0, height: '100%', width: 20, margin: 0, writingMode: 'vertical-lr', accentColor: 'var(--sea-live)', cursor: 'pointer' }}
      />
    </div>
  );
}
