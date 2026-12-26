/**
 * CAELUS Task 11 PR 5 (`ocean_intro`) — Living Map Layer (Zero Extra `<canvas>`)
 *
 * Adds live maritime motion to MapLibre GL JS v5 without creating a second `<canvas>`:
 * - Glowing 24h ship trails that fade (`caelus-ocean-trails-24h`, real AIS fix history)
 * - One status ring per real ship icon (`green` / `amber` / `red`, colour-blind safe aware)
 * - Real sky & sea atmosphere from ship local solar time (`day` / `dusk` / `night`)
 * - Storm cloud veil & rain streaks ONLY when real live wind >= 22 kn or wave >= 2.0 m
 * - Open-Meteo wind streamlines (`map-wind-flow-svg`, oriented to real `windDirectionDeg`)
 * - Flowing turquoise route pulse along `route.pathCoords`
 * - Smooth `TelemetryNumber` transitions + real wave-height sway angle (`computeWaveMotion`); the own
 *   ship's icon swings with that roll at the real wave period (prompt 21.6)
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type maplibregl from 'maplibre-gl';
import type { CaelusLocale } from '../i18n';
import type { LiveAisVesselTarget } from '../services/liveMaritimeFeeds';
import { computeWaveMotion, type SeaStateSample } from '../domain/seaState/seaState';
import { vesselSwayOffsetDeg } from '../domain/seaState/vesselSway';
import { OCEAN_INTRO_COPY } from '../domain/oceanIntro/oceanIntroCopy';
import {
  prefersReducedMotion,
  resolveInitialOceanPerfTier,
} from '../domain/oceanIntro/oceanPerfTier';
import { TelemetryNumber } from '../components/motion/TelemetryNumber';
import { fetchAisVesselTrack, type AisVesselTrackReply } from '../contracts/aisHistory';
import {
  buildFading24hShipTrailsGeoJson,
  buildShipStatusRingsGeoJson,
  computeShipLocalSolarPhase,
  summarizeStoredTrailCoverage,
} from './oceanMapLifeModel';

const MAX_TRACK_FETCH_VESSELS = 24;
const TRACK_CACHE_TTL_MS = 5 * 60_000;

const TRAIL_SOURCE_ID = 'caelus-ocean-trails-24h';
/** The own ship's icon layer in MaritimeMapScene. */
const VESSEL_SYMBOL_LAYER_ID = 'active-vessel-atlas-symbol';
const TRAIL_GLOW_LAYER_ID = 'caelus-ocean-trails-24h-glow';
const TRAIL_LINE_LAYER_ID = 'caelus-ocean-trails-24h-line';
const RING_SOURCE_ID = 'caelus-ship-status-rings';
const RING_LAYER_ID = 'caelus-ship-status-rings-circle';
const ROUTE_FLOW_SOURCE_ID = 'caelus-route-flow-pulse';
const ROUTE_FLOW_LAYER_ID = 'caelus-route-flow-pulse-line';

export interface OceanMapLifeLayerProps {
  map: maplibregl.Map | null;
  styleVersion: number;
  enabled?: boolean;
  locale: CaelusLocale;
  routeCoords: ReadonlyArray<[number, number]>;
  shipLon: number;
  liveAisVessels: readonly LiveAisVesselTarget[];
  windSpeedKnots: number;
  windDirectionDeg: number;
  seaSample: SeaStateSample | null;
  loaMeters: number;
  beamMeters: number;
  /** Optional host container so the HUD shares flow with map notices instead of overlapping them. */
  hudContainer?: HTMLElement | null;
  /** Optional injected track loader for deterministic component tests. */
  loadVesselTrack?: (mmsi: string, hours: number, signal?: AbortSignal) => Promise<AisVesselTrackReply>;
}

function formatCoverageHours(hours: number): string {
  const rounded = Math.round(hours * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export const OceanMapLifeLayer: React.FC<OceanMapLifeLayerProps> = ({
  map,
  styleVersion,
  enabled = true,
  locale,
  routeCoords,
  shipLon,
  liveAisVessels,
  windSpeedKnots,
  windDirectionDeg,
  seaSample,
  loaMeters,
  beamMeters,
  hudContainer,
  loadVesselTrack,
}) => {
  const copy = OCEAN_INTRO_COPY[locale] ?? OCEAN_INTRO_COPY.en;
  const reduced = prefersReducedMotion();
  const perfTier = useMemo(() => resolveInitialOceanPerfTier(reduced), [reduced]);
  const trackCacheRef = useRef<Map<string, { fetchedAtMs: number; reply: AisVesselTrackReply }>>(
    new Map()
  );
  const [storedCoordsByMmsi, setStoredCoordsByMmsi] = useState<
    ReadonlyMap<string, ReadonlyArray<[number, number]>>
  >(() => new Map());
  const [coverageHoursByMmsi, setCoverageHoursByMmsi] = useState<ReadonlyMap<string, number>>(
    () => new Map()
  );
  const [pointsCountByMmsi, setPointsCountByMmsi] = useState<ReadonlyMap<string, number>>(
    () => new Map()
  );
  const [phaseTick, setPhaseTick] = useState<number>(0);

  const visibleMmsis = useMemo(() => {
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const v of liveAisVessels) {
      const mmsi = (v.mmsi ?? '').trim();
      if (!/^\d{9}$/.test(mmsi) || seen.has(mmsi)) continue;
      seen.add(mmsi);
      unique.push(mmsi);
      if (unique.length >= MAX_TRACK_FETCH_VESSELS) break;
    }
    return unique;
  }, [liveAisVessels]);
  const visibleMmsiKey = visibleMmsis.join(',');

  // Prompt 26.2 (21.6): fetch stored 24 h AIS tracks from `/api/v1/ais/track/:mmsi?hours=24`
  // instead of accumulating in-memory fixes or drawing estimated wakes.
  useEffect(() => {
    if (!enabled) return;
    if (visibleMmsis.length === 0) {
      setStoredCoordsByMmsi(new Map());
      setCoverageHoursByMmsi(new Map());
      setPointsCountByMmsi(new Map());
      return;
    }

    const controller = new AbortController();
    let cancelled = false;
    const fetcher =
      loadVesselTrack ??
      ((mmsi: string, hours: number, signal?: AbortSignal) =>
        fetchAisVesselTrack(mmsi, hours, fetch, signal));

    const applySnapshot = () => {
      const nextCoords = new Map<string, ReadonlyArray<[number, number]>>();
      const nextCoverage = new Map<string, number>();
      const nextCounts = new Map<string, number>();
      for (const mmsi of visibleMmsis) {
        const cached = trackCacheRef.current.get(mmsi);
        if (!cached) continue;
        const pts: Array<[number, number]> = cached.reply.points.map((p) => [p.lon, p.lat]);
        nextCounts.set(mmsi, pts.length);
        nextCoverage.set(mmsi, cached.reply.coverageHours);
        if (pts.length >= 2) {
          nextCoords.set(mmsi, pts);
        }
      }
      setStoredCoordsByMmsi(nextCoords);
      setCoverageHoursByMmsi(nextCoverage);
      setPointsCountByMmsi(nextCounts);
    };

    const nowMs = Date.now();
    const toFetch = visibleMmsis.filter((mmsi) => {
      const cached = trackCacheRef.current.get(mmsi);
      return !cached || nowMs - cached.fetchedAtMs >= TRACK_CACHE_TTL_MS;
    });

    if (toFetch.length === 0) {
      applySnapshot();
      return () => {
        cancelled = true;
        controller.abort();
      };
    }

    void Promise.all(
      toFetch.map(async (mmsi) => {
        try {
          const reply = await fetcher(mmsi, 24, controller.signal);
          if (!cancelled) {
            trackCacheRef.current.set(mmsi, { fetchedAtMs: Date.now(), reply });
          }
        } catch {
          // Offline or aborted: keep store honest (no estimated trail invented).
        }
      })
    ).then(() => {
      if (!cancelled) applySnapshot();
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [enabled, loadVesselTrack, visibleMmsiKey, visibleMmsis]);

  const effectiveWindKn = seaSample?.windKn ?? windSpeedKnots;
  const effectiveWindDir = seaSample?.windFromDeg ?? windDirectionDeg;
  const effectiveWaveM = seaSample?.waveHeightM ?? null;
  const isStorm = effectiveWindKn >= 22 || (effectiveWaveM !== null && effectiveWaveM >= 2.0);
  const solar = useMemo(() => computeShipLocalSolarPhase(shipLon), [shipLon]);

  const swayRollDeg = useMemo(() => {
    if (
      !seaSample ||
      seaSample.waveHeightM == null ||
      seaSample.wavePeriodS == null ||
      seaSample.waveFromDeg == null
    ) {
      return null;
    }
    const motion = computeWaveMotion({
      waveHeightM: seaSample.waveHeightM,
      wavePeriodS: seaSample.wavePeriodS,
      waveFromDeg: seaSample.waveFromDeg,
      headingDeg: null,
      loaMeters,
      beamMeters,
      speedKn: null,
    });
    return Number(((motion.rollAmpRad * 180) / Math.PI).toFixed(1));
  }, [beamMeters, loaMeters, seaSample]);

  // Mount / update MapLibre 24h trails, status rings, and flowing route line layers
  useEffect(() => {
    if (!enabled || !map) return;
    const isColorBlind =
      typeof document !== 'undefined' && document.documentElement.dataset.colorblind === 'true';

    try {
      if (!map.isStyleLoaded()) return;

      // 1. Glowing 24h fading ship trails (stored AIS track points only — zero estimated wake)
      const trailsData = buildFading24hShipTrailsGeoJson(liveAisVessels, storedCoordsByMmsi);
      const existingTrailSrc = map.getSource(TRAIL_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      if (existingTrailSrc) {
        existingTrailSrc.setData(trailsData);
      } else {
        map.addSource(TRAIL_SOURCE_ID, { type: 'geojson', data: trailsData });
      }
      if (!map.getLayer(TRAIL_GLOW_LAYER_ID)) {
        map.addLayer({
          id: TRAIL_GLOW_LAYER_ID,
          type: 'line',
          source: TRAIL_SOURCE_ID,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#2DD4BF',
            'line-width': 6,
            'line-blur': 5,
            'line-opacity': ['*', ['get', 'opacity'], 0.35],
          },
        });
      }
      if (!map.getLayer(TRAIL_LINE_LAYER_ID)) {
        map.addLayer({
          id: TRAIL_LINE_LAYER_ID,
          type: 'line',
          source: TRAIL_SOURCE_ID,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#2DD4BF',
            'line-width': 1.8,
            'line-opacity': ['get', 'opacity'],
          },
        });
      }

      // 2. One status ring per real ship icon (green / amber / red)
      const ringsData = buildShipStatusRingsGeoJson(liveAisVessels, effectiveWindKn, isColorBlind);
      const existingRingSrc = map.getSource(RING_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      if (existingRingSrc) {
        existingRingSrc.setData(ringsData);
      } else {
        map.addSource(RING_SOURCE_ID, { type: 'geojson', data: ringsData });
      }
      if (!map.getLayer(RING_LAYER_ID)) {
        map.addLayer({
          id: RING_LAYER_ID,
          type: 'circle',
          source: RING_SOURCE_ID,
          paint: {
            'circle-radius': 10,
            'circle-color': 'rgba(0,0,0,0)',
            'circle-stroke-width': 2.2,
            'circle-stroke-color': ['get', 'ringColor'],
            'circle-stroke-opacity': 0.88,
          },
        });
      }

      // 3. Flowing turquoise route line pulse
      const routeFlowData: GeoJSON.FeatureCollection =
        routeCoords.length >= 2
          ? {
              type: 'FeatureCollection',
              features: [
                {
                  type: 'Feature',
                  properties: {},
                  geometry: {
                    type: 'LineString',
                    coordinates: routeCoords as [number, number][],
                  },
                },
              ],
            }
          : { type: 'FeatureCollection', features: [] };

      const existingFlowSrc = map.getSource(ROUTE_FLOW_SOURCE_ID) as
        | maplibregl.GeoJSONSource
        | undefined;
      if (existingFlowSrc) {
        existingFlowSrc.setData(routeFlowData);
      } else {
        map.addSource(ROUTE_FLOW_SOURCE_ID, { type: 'geojson', data: routeFlowData });
      }
      if (!map.getLayer(ROUTE_FLOW_LAYER_ID)) {
        map.addLayer({
          id: ROUTE_FLOW_LAYER_ID,
          type: 'line',
          source: ROUTE_FLOW_SOURCE_ID,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#2DD4BF',
            'line-width': 2.5,
            'line-opacity': 0.78,
            'line-dasharray': [2, 3],
          },
        });
      }
    } catch {
      // Ignore MapLibre style-reload races safely
    }
  }, [effectiveWindKn, enabled, liveAisVessels, map, routeCoords, storedCoordsByMmsi, styleVersion]);

  // Prompt 21.6: the own ship's icon swings with the real roll and wave period at its position.
  const wavePeriodS = seaSample?.wavePeriodS ?? null;
  useEffect(() => {
    if (!enabled || !map || reduced || perfTier === 'static' || swayRollDeg === null || wavePeriodS === null) return;
    const heading = ['coalesce', ['get', 'headingDeg'], 0];
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        if (map.isStyleLoaded() && map.getLayer(VESSEL_SYMBOL_LAYER_ID)) {
          const offset = vesselSwayOffsetDeg(swayRollDeg, wavePeriodS, Date.now());
          map.setLayoutProperty(VESSEL_SYMBOL_LAYER_ID, 'icon-rotate', ['+', heading, offset] as never);
        }
      } catch {
        // ignore mid-reload
      }
    }, 150);
    return () => {
      window.clearInterval(timer);
      try {
        if (map.getLayer(VESSEL_SYMBOL_LAYER_ID)) map.setLayoutProperty(VESSEL_SYMBOL_LAYER_ID, 'icon-rotate', heading as never);
      } catch {
        // map already gone
      }
    };
  }, [enabled, map, perfTier, reduced, swayRollDeg, wavePeriodS]);

  // Animate flowing route dash-array & SVG wind flow streamlines (paused under reduced-motion)
  useEffect(() => {
    if (!enabled || reduced || perfTier === 'static') return;
    const dashSteps: readonly number[][] = [
      [0, 4, 3],
      [0.5, 4, 2.5],
      [1, 4, 2],
      [1.5, 4, 1.5],
      [2, 4, 1],
      [2.5, 4, 0.5],
      [3, 4, 0],
    ];
    let stepIdx = 0;
    const intervalMs = perfTier === 'balanced' ? 180 : 120;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      stepIdx = (stepIdx + 1) % dashSteps.length;
      setPhaseTick((n) => (n + 1) % 360);
      if (map) {
        try {
          if (map.isStyleLoaded() && map.getLayer(ROUTE_FLOW_LAYER_ID)) {
            map.setPaintProperty(ROUTE_FLOW_LAYER_ID, 'line-dasharray', dashSteps[stepIdx]);
          }
        } catch {
          // ignore mid-reload
        }
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [enabled, map, perfTier, reduced]);

  const trailCoverage = useMemo(
    () => summarizeStoredTrailCoverage(coverageHoursByMmsi, pointsCountByMmsi),
    [coverageHoursByMmsi, pointsCountByMmsi]
  );
  const trailCoverageLabel =
    !trailCoverage.hasAnyRecord || !trailCoverage.hasDrawableTrack
      ? copy.trailNoRecordLabel
      : trailCoverage.maxCoverageHours >= 24
        ? copy.trailFull24hLabel
        : copy.trailShortRecordLabel.replace('{h}', formatCoverageHours(trailCoverage.maxCoverageHours));

  if (!enabled) return null;

  const solarLabel =
    solar.phase === 'day'
      ? copy.solarDay
      : solar.phase === 'dusk'
        ? copy.solarDusk
        : copy.solarNight;

  const skyTint =
    solar.phase === 'day'
      ? 'linear-gradient(180deg, rgba(14, 78, 146, 0.14) 0%, transparent 26%)'
      : solar.phase === 'dusk'
        ? 'linear-gradient(180deg, rgba(196, 166, 111, 0.16) 0%, rgba(7, 23, 41, 0.14) 26%, transparent 40%)'
        : 'linear-gradient(180deg, rgba(2, 5, 10, 0.34) 0%, transparent 30%)';

  const streamlineCount = perfTier === 'balanced' ? 8 : 14;
  const windAngleRad = (((effectiveWindDir + 180) % 360) * Math.PI) / 180;
  const dx = Math.sin(windAngleRad);
  const dy = -Math.cos(windAngleRad);
  const swayPx =
    !reduced && swayRollDeg !== null ? Math.sin(phaseTick * 0.25) * Math.min(3.5, swayRollDeg * 0.6) : 0;

  return (
    <>
      {/* Ship-local sky/sea tint + Open-Meteo wind streamlines + real storm rain (0 <canvas>) */}
      <div
        aria-hidden="true"
        data-testid="map-sky-sea-atmosphere"
        data-solar-phase={solar.phase}
        data-storm-active={isStorm ? 'true' : 'false'}
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          zIndex: 3,
          background: skyTint,
          overflow: 'hidden',
        }}
      >
        <svg
          data-testid="map-wind-flow-svg"
          viewBox="0 0 1000 560"
          preserveAspectRatio="none"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
        >
          <g stroke="rgba(45, 212, 191, 0.24)" strokeWidth="1.2" fill="none">
            {Array.from({ length: streamlineCount }, (_, i) => {
              const baseX = ((i * 173 + 60) % 920) + 40;
              const baseY = ((i * 97 + 45) % 470) + 45;
              const travel = reduced ? 0 : ((phaseTick * (1.2 + effectiveWindKn * 0.08) + i * 27) % 72) - 36;
              const len = Math.min(72, 22 + effectiveWindKn * 1.4);
              const x1 = baseX + dx * travel;
              const y1 = baseY + dy * travel;
              const x2 = x1 + dx * len;
              const y2 = y1 + dy * len;
              return (
                <line
                  key={i}
                  x1={x1.toFixed(1)}
                  y1={y1.toFixed(1)}
                  x2={x2.toFixed(1)}
                  y2={y2.toFixed(1)}
                />
              );
            })}
          </g>
          {isStorm && (
            <g stroke="rgba(186, 230, 253, 0.26)" strokeWidth="1">
              {Array.from({ length: perfTier === 'balanced' ? 14 : 28 }, (_, i) => {
                const rx = ((i * 89 + (reduced ? 0 : phaseTick * 9)) % 1000);
                const ry = ((i * 67 + (reduced ? 0 : phaseTick * 17)) % 560);
                return (
                  <line
                    key={`rain-${i}`}
                    x1={rx.toFixed(1)}
                    y1={ry.toFixed(1)}
                    x2={(rx + 6).toFixed(1)}
                    y2={(ry + 18).toFixed(1)}
                  />
                );
              })}
            </g>
          )}
        </svg>
      </div>

      {/* Compact sharp 0px Live Sea Stage HUD pill with smooth TelemetryNumber counters */}
      {(() => {
        const hud = (
          <div
            data-testid="map-ocean-life-hud"
            data-solar-phase={solar.phase}
            style={{
              position: 'absolute',
              bottom: '16px',
              left: '14px',
              zIndex: 18,
              display: 'inline-flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '10px',
              padding: '6px 10px',
              background: 'rgba(4, 11, 20, 0.92)',
              border: '1px solid #16304D',
              borderLeft: '2px solid #2DD4BF',
              borderRadius: '0px',
              color: '#F8FAFC',
              fontSize: '11.5px',
              pointerEvents: 'auto',
              transform: swayPx !== 0 ? `translateY(${swayPx.toFixed(2)}px)` : undefined,
            }}
          >
            <span
              className="caelus-telemetry-num"
              style={{ color: '#F5E7C6', fontWeight: 700, letterSpacing: '0.08em' }}
            >
              {solarLabel}
            </span>
            <span style={{ color: '#D6E1EE' }}>
              {`${copy.windLabel}: `}
              <TelemetryNumber value={effectiveWindKn} unit="kt" decimals={1} />
              {` · ${Math.round(effectiveWindDir)}°`}
            </span>
            {effectiveWaveM !== null && (
              <span style={{ color: '#2DD4BF' }}>
                {`${copy.waveLabel}: `}
                <TelemetryNumber value={effectiveWaveM} unit="m" decimals={1} />
                {swayRollDeg !== null ? ` (±${swayRollDeg}°)` : ''}
              </span>
            )}
            {isStorm && (
              <span style={{ color: '#FBBF24', fontWeight: 700 }}>{copy.stormActiveLabel}</span>
            )}
            <span
              data-testid="map-ocean-trail-coverage"
              data-coverage-hours={trailCoverage.maxCoverageHours}
              style={{ color: trailCoverage.hasDrawableTrack ? '#2DD4BF' : '#94A3B8' }}
            >
              {trailCoverageLabel}
            </span>
          </div>
        );
        return hudContainer ? createPortal(hud, hudContainer) : hud;
      })()}
    </>
  );
};
