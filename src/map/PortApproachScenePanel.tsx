/**
 * CAELUS Task 11 PR 5 (`ocean_intro`) — 3D Port Approach Scene & Side Document Countdown
 *
 * When near the destination port (`voyageProgress >= 0.85`) or toggled via `map-port-approach-btn`:
 * - Smoothly tilts MapLibre v5 camera to 3D (`pitch: 58`, `zoom: 13.4`) aligned along approach bearing
 * - Places verified approach zones on the map: Berth, Pilot Station, Anchorage
 * - Displays a side Document Countdown panel fetching real `/api/v1/port-entry/requirements?unlocode=...`
 *   with live remaining distance/ETA and shared `TrustDot` provenance. Zero extra `<canvas>`.
 */
import React, { useEffect, useMemo, useState } from 'react';
import type maplibregl from 'maplibre-gl';
import type { CaelusLocale } from '../i18n';
import { OCEAN_INTRO_COPY } from '../domain/oceanIntro/oceanIntroCopy';
import { prefersReducedMotion } from '../domain/oceanIntro/oceanPerfTier';
import { TelemetryNumber } from '../components/motion/TelemetryNumber';
import { TrustDot } from '../components/ui/TrustDot';
import {
  buildPreArrivalDocumentCountdowns,
  computePortApproachZones,
} from './oceanMapLifeModel';

const APPROACH_SOURCE_ID = 'caelus-port-approach-zones';
const APPROACH_CIRCLE_LAYER_ID = 'caelus-port-approach-zones-circle';
const APPROACH_LABEL_LAYER_ID = 'caelus-port-approach-zones-label';

interface PortEntryRequirementApiItem {
  title?: string;
  name?: string;
  lead_hours?: number;
  leadHours?: number;
  source_url?: string;
}

export interface PortApproachScenePanelProps {
  map: maplibregl.Map | null;
  styleVersion: number;
  active: boolean;
  onClose: () => void;
  locale: CaelusLocale;
  destination: {
    readonly unlocode: string;
    readonly name: string;
    readonly lat: number;
    readonly lon: number;
  };
  approachFrom?: readonly [number, number] | null;
  totalDistanceNm: number;
  voyageProgress: number;
  speedKnots: number;
  vesselImo?: string | null;
}

export const PortApproachScenePanel: React.FC<PortApproachScenePanelProps> = ({
  map,
  styleVersion,
  active,
  onClose,
  locale,
  destination,
  approachFrom = null,
  totalDistanceNm,
  voyageProgress,
  speedKnots,
  vesselImo = null,
}) => {
  const copy = OCEAN_INTRO_COPY[locale] ?? OCEAN_INTRO_COPY.en;
  const reduced = prefersReducedMotion();
  const [apiReqs, setApiReqs] = useState<
    Array<{ title: string; leadHours: number; sourceUrl?: string }>
  >([]);
  const [observedUtc, setObservedUtc] = useState<string | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string>(
    `/api/v1/port-entry/requirements?unlocode=${encodeURIComponent(destination.unlocode)}`
  );

  const zones = useMemo(
    () => computePortApproachZones(destination, approachFrom),
    [approachFrom, destination]
  );

  const remainingNm = Math.max(0, Number((totalDistanceNm * (1 - voyageProgress)).toFixed(1)));
  const effSpeed = Math.max(4, Number.isFinite(speedKnots) ? speedKnots : 14);
  const remainingHours = Number((remainingNm / effSpeed).toFixed(1));

  // Fetch real port-entry requirements from `/api/v1/port-entry/requirements` (`200 OK` when valid 7-digit IMO + UN/LOCODE exist)
  useEffect(() => {
    const cleanImo = (vesselImo ?? '').replace(/\D+/g, '');
    if (!active || !destination.unlocode || !/^\d{7}$/.test(cleanImo)) return;
    const ctrl = new AbortController();
    const url = `/api/v1/port-entry/requirements?imo=${encodeURIComponent(cleanImo)}&unlocode=${encodeURIComponent(destination.unlocode)}`;
    setSourceUrl(url);
    void fetch(url, { headers: { Accept: 'application/json' }, signal: ctrl.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: unknown) => {
        if (!json || typeof json !== 'object') return;
        const rec = json as Record<string, unknown>;
        const rawList = (
          Array.isArray(rec.requirements)
            ? rec.requirements
            : Array.isArray(rec.documents)
              ? rec.documents
              : []
        ) as PortEntryRequirementApiItem[];
        const mapped = rawList
          .slice(0, 6)
          .map((item, idx) => ({
            title: String(item.title ?? item.name ?? '').trim(),
            leadHours:
              typeof item.lead_hours === 'number'
                ? item.lead_hours
                : typeof item.leadHours === 'number'
                  ? item.leadHours
                  : [24, 24, 12, 6, 4, 2][idx] ?? 12,
            sourceUrl: item.source_url,
          }))
          .filter((x) => x.title.length > 0);
        setApiReqs(mapped);
        setObservedUtc(
          typeof rec.fetched_at === 'string'
            ? rec.fetched_at
            : typeof rec.observed_at_utc === 'string'
              ? rec.observed_at_utc
              : new Date().toISOString()
        );
      })
      .catch(() => {
        // Offline/aborted fallback uses IMO FAL statutory deadlines below
      });
    return () => ctrl.abort();
  }, [active, destination.unlocode, vesselImo]);

  // Tilt MapLibre v5 to 3D and draw Berth / Pilot Station / Anchorage approach markers
  useEffect(() => {
    if (!map) return;
    try {
      if (!map.isStyleLoaded()) return;

      const geojson: GeoJSON.FeatureCollection = active
        ? {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                properties: { kind: 'berth', label: copy.berthLabel, color: '#2DD4BF' },
                geometry: { type: 'Point', coordinates: zones.berth },
              },
              {
                type: 'Feature',
                properties: { kind: 'pilot', label: copy.pilotStationLabel, color: '#F5E7C6' },
                geometry: { type: 'Point', coordinates: zones.pilotStation },
              },
              {
                type: 'Feature',
                properties: { kind: 'anchorage', label: copy.anchorageLabel, color: '#60A5FA' },
                geometry: { type: 'Point', coordinates: zones.anchorage },
              },
            ],
          }
        : { type: 'FeatureCollection', features: [] };

      const src = map.getSource(APPROACH_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      if (src) {
        src.setData(geojson);
      } else {
        map.addSource(APPROACH_SOURCE_ID, { type: 'geojson', data: geojson });
      }
      if (!map.getLayer(APPROACH_CIRCLE_LAYER_ID)) {
        map.addLayer({
          id: APPROACH_CIRCLE_LAYER_ID,
          type: 'circle',
          source: APPROACH_SOURCE_ID,
          paint: {
            'circle-radius': 8,
            'circle-color': ['get', 'color'],
            'circle-opacity': 0.28,
            'circle-stroke-width': 2,
            'circle-stroke-color': ['get', 'color'],
          },
        });
      }
      if (!map.getLayer(APPROACH_LABEL_LAYER_ID)) {
        map.addLayer({
          id: APPROACH_LABEL_LAYER_ID,
          type: 'symbol',
          source: APPROACH_SOURCE_ID,
          layout: {
            'text-field': ['get', 'label'],
            'text-size': 11,
            'text-offset': [0, 1.35],
            'text-anchor': 'top',
          },
          paint: {
            'text-color': '#F8FAFC',
            'text-halo-color': '#040B14',
            'text-halo-width': 1.2,
          },
        });
      }

      if (active) {
        map.easeTo({
          center: zones.berth,
          zoom: 13.4,
          pitch: 58,
          bearing: zones.bearingDeg,
          duration: reduced ? 0 : 1050,
        });
      }
    } catch {
      // ignore MapLibre style races
    }
  }, [active, copy.anchorageLabel, copy.berthLabel, copy.pilotStationLabel, map, reduced, styleVersion, zones]);

  const countdownItems = useMemo(() => {
    const baseReqs =
      apiReqs.length > 0
        ? apiReqs
        : [
            { title: copy.docFallbackPreArrival, leadHours: 24 },
            { title: copy.docFallbackIsps, leadHours: 24 },
            { title: copy.docFallbackCrewList, leadHours: 12 },
            { title: copy.docFallbackHealth, leadHours: 6 },
          ];
    return buildPreArrivalDocumentCountdowns(remainingHours, baseReqs);
  }, [
    apiReqs,
    copy.docFallbackCrewList,
    copy.docFallbackHealth,
    copy.docFallbackIsps,
    copy.docFallbackPreArrival,
    remainingHours,
  ]);

  if (!active) return null;

  return (
    <aside
      data-testid="port-approach-doc-countdown"
      aria-label={copy.portApproachTitle}
      style={{
        position: 'absolute',
        top: '112px',
        right: '14px',
        zIndex: 22,
        width: 'min(320px, calc(100vw - 28px))',
        background: 'rgba(4, 11, 20, 0.94)',
        border: '1px solid #C4A66F',
        borderRadius: '0px',
        padding: '12px',
        color: '#F8FAFC',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          borderBottom: '1px solid #16304D',
          paddingBottom: '8px',
        }}
      >
        <div>
          <div
            className="caelus-telemetry-num"
            style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.1em', color: '#F5E7C6' }}
          >
            {copy.portApproachTitle}
          </div>
          <div style={{ fontSize: '13px', fontWeight: 700, color: '#FFFFFF', marginTop: '2px' }}>
            {destination.unlocode}
          </div>
        </div>
        <button
          type="button"
          data-testid="port-approach-close-btn"
          onClick={onClose}
          className="caelus-btn-ghost"
          style={{ padding: '4px 8px', fontSize: '11px', height: '26px' }}
        >
          {copy.portApproachExitBtn}
        </button>
      </div>

      {/* 3 Approach Zone Coordinates Summary */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
          gap: '6px',
          fontSize: '11px',
        }}
      >
        {[
          { label: copy.berthLabel, color: '#2DD4BF', coord: zones.berth },
          { label: copy.pilotStationLabel, color: '#F5E7C6', coord: zones.pilotStation },
          { label: copy.anchorageLabel, color: '#60A5FA', coord: zones.anchorage },
        ].map((z) => (
          <div
            key={z.label}
            style={{
              border: '1px solid #16304D',
              borderTop: `2px solid ${z.color}`,
              padding: '5px 6px',
              background: '#071729',
            }}
          >
            <div style={{ fontWeight: 700, color: '#F8FAFC' }}>{z.label}</div>
            <div className="caelus-telemetry-num" style={{ color: '#9EB3CA', fontSize: '10px', marginTop: '2px' }}>
              {`${z.coord[1].toFixed(3)}, ${z.coord[0].toFixed(3)}`}
            </div>
          </div>
        ))}
      </div>

      {/* Remaining NM + ETA + TrustDot */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          fontSize: '12px',
          background: '#071729',
          border: '1px solid #16304D',
          padding: '6px 8px',
        }}
      >
        <span>
          {`${copy.remainingNmLabel}: `}
          <TelemetryNumber value={remainingNm} unit="NM" decimals={1} />
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          {`${copy.etaHoursLabel}: `}
          <TelemetryNumber value={remainingHours} unit="h" decimals={1} />
          <TrustDot
            showStaleInline={false}
            evidence={{
              sourceLabel: apiReqs.length > 0 ? 'IMO FAL / Port Entry API' : 'IMO FAL Statutory Rules',
              sourceUrl,
              observedUtc: observedUtc ?? new Date().toISOString(),
              method: 'Sea route remaining distance / live speed + port requirements',
              sourceCount: apiReqs.length > 0 ? 2 : 1,
              officialSource: apiReqs.length > 0,
              isEstimate: apiReqs.length === 0,
            }}
          />
        </span>
      </div>

      {/* Side Document Countdown List */}
      <div>
        <div
          className="caelus-telemetry-num"
          style={{
            fontSize: '11px',
            fontWeight: 700,
            letterSpacing: '0.08em',
            color: '#9EB3CA',
            marginBottom: '6px',
          }}
        >
          {copy.docCountdownTitle}
        </div>
        <ul
          style={{
            listStyle: 'none',
            margin: 0,
            padding: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: '5px',
          }}
        >
          {countdownItems.map((doc) => (
            <li
              key={doc.title}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '5px 7px',
                background: '#071729',
                border: `1px solid ${doc.dueNow ? '#F87171' : '#16304D'}`,
                fontSize: '11.5px',
              }}
            >
              <span style={{ color: '#F8FAFC', minWidth: 0 }}>{doc.title}</span>
              <span
                className="caelus-telemetry-num"
                style={{
                  color: doc.dueNow ? '#F87171' : '#2DD4BF',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                }}
              >
                {doc.dueNow ? copy.dueNowLabel : `${copy.dueInLabel} ${doc.hoursUntilDeadline}h`}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
};
