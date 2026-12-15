/**
 * Source Module 1 — AIS Service Vessel Behaviour (Types 50/51/52/53/55)
 *
 * Vessels with AIS ship type 50 (pilot), 51 (SAR), 52 (tug), 53 (port tender),
 * or 55 (law enforcement) dwelling inside a port area on >= 5 distinct days in 30
 * generate `'activity'` evidence for pilotage, towage, and coast-guard authorities.
 * Where the operator cannot be resolved from registry data, the entity is labelled
 * honestly as `"<role> operator unknown, vessel name <X>"`.
 */

import {
  detectPortServiceDwell,
  type AisDwellObservation,
  type DwellDetectionResult,
  type PortEntityRecord,
} from '../../../../../src/domain/entities/evidenceChain';

export interface AisDwellSourceResult {
  sourceId: 'AIS_SERVICE_DWELL';
  sourceUrl: string;
  detections: DwellDetectionResult[];
  entities: PortEntityRecord[];
}

export function buildEntitiesFromAisDwell(params: {
  unlocode: string;
  countryIso2: string;
  lat: number;
  lon: number;
  observations: readonly AisDwellObservation[];
  nowMs?: number;
  minDistinctDays?: number;
}): AisDwellSourceResult {
  const detections = detectPortServiceDwell(
    params.observations,
    { unlocode: params.unlocode, lat: params.lat, lon: params.lon, radiusKm: 15 },
    { nowMs: params.nowMs, minDistinctDays: params.minDistinctDays ?? 5, windowDays: 30 }
  );

  const entities: PortEntityRecord[] = detections.map((det) => ({
    id: det.evidence.entity_id,
    kind: det.entityKind,
    name: det.entityName,
    country: params.countryIso2.toUpperCase(),
    unlocode: params.unlocode.toUpperCase(),
    website: null,
    lei: null,
    registry_ids: { mmsi: det.mmsi },
    claimed_by_company_id: null,
    evidence: [det.evidence],
  }));

  return {
    sourceId: 'AIS_SERVICE_DWELL',
    sourceUrl: detections[0]?.evidence.source_url ?? 'https://openwaters.io/ais',
    detections,
    entities,
  };
}
