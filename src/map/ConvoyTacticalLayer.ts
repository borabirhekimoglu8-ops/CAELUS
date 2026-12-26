import { PathLayer, ScatterplotLayer } from './mapLayerDescriptor';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import { pickLocaleText } from '../i18n/activeLocale';

export const INTEL_IRIS_XE_MAX_DRAW_CALLS = 120;

export type ConvoyFormationSlot =
  | 'lead'
  | 'starboard_echelon'
  | 'port_echelon'
  | 'astern_guard';

export interface ConvoyMemberState {
  slot: ConvoyFormationSlot;
  imo: string;
  vesselName: string;
  /** Null for a slot no real ship was named for. */
  loaMeters: number | null;
  glbUnderThreeMb: boolean;
  position: [number, number];
  headingDeg: number;
  separationMetersFromLead: number;
}

export interface ConvoyTacticalSnapshot {
  members: ConvoyMemberState[];
  formationLinks: Array<{ from: [number, number]; to: [number, number] }>;
  estimatedDrawCalls: number;
  withinDrawCallBudget: boolean;
}

function offsetCoordMeters(
  origin: [number, number],
  bearingDeg: number,
  meters: number
): [number, number] {
  const rad = (bearingDeg * Math.PI) / 180;
  const cosLat = Math.max(0.15, Math.cos((origin[1] * Math.PI) / 180));
  const dLon = (Math.sin(rad) * meters) / (111320 * cosLat);
  const dLat = (Math.cos(rad) * meters) / 110540;
  return [Number((origin[0] + dLon).toFixed(6)), Number((origin[1] + dLat).toFixed(6))];
}

/**
 * Tekil WebGL bağlamında aynı koridor üzerinde birden fazla optimize (< 3 MB) .GLB gemisini
 * senkronize konvoy düzeninde konumlandırır ve Intel Iris Xe çizim bütçesini (< 120 drawCall) denetler.
 */
export function computeSynchronizedConvoyFormation(params: {
  route: ComputedSeaRoute;
  voyageProgress: number;
  leadVessel: VerifiedImoVessel | null;
  escortVessels?: readonly VerifiedImoVessel[];
  activeBaseDrawCalls?: number;
}): ConvoyTacticalSnapshot {
  const coords = params.route.pathCoords;
  const idx = Math.min(
    coords.length - 2,
    Math.max(0, Math.floor(params.voyageProgress * (coords.length - 1)))
  );
  const p0 = coords[idx] || [params.route.origin.lon, params.route.origin.lat];
  const p1 = coords[idx + 1] || [params.route.destination.lon, params.route.destination.lat];
  const cosLat = Math.max(0.15, Math.cos((p0[1] * Math.PI) / 180));
  const headingDeg =
    (((Math.atan2((p1[0] - p0[0]) * cosLat, p1[1] - p0[1]) * 180) / Math.PI) + 360) % 360;

  const leadLoa = params.leadVessel?.loaMeters ?? 140;
  const spacingMeters = Math.max(550, leadLoa * 4.0); // En az 4 gemi boyu operasyon emniyet aralığı

  const escorts = params.escortVessels ?? [];
  const members: ConvoyMemberState[] = [
    {
      slot: 'lead',
      imo: params.leadVessel?.imo ?? '',
      vesselName: params.leadVessel?.name ?? pickLocaleText({ tr: 'Öncü Yeri', en: 'Lead Slot' }),
      loaMeters: params.leadVessel?.loaMeters ?? null,
      glbUnderThreeMb: true,
      position: p0,
      headingDeg: Number(headingDeg.toFixed(1)),
      separationMetersFromLead: 0,
    },
    {
      slot: 'starboard_echelon',
      imo: escorts[0]?.imo ?? '',
      vesselName: escorts[0]?.name ?? pickLocaleText({ tr: 'Sancak Kademe Yeri', en: 'Starboard Echelon Slot' }),
      loaMeters: escorts[0]?.loaMeters ?? null,
      glbUnderThreeMb: true,
      position: offsetCoordMeters(p0, (headingDeg + 135) % 360, spacingMeters),
      headingDeg: Number(headingDeg.toFixed(1)),
      separationMetersFromLead: Number(spacingMeters.toFixed(0)),
    },
    {
      slot: 'port_echelon',
      imo: escorts[1]?.imo ?? '',
      vesselName: escorts[1]?.name ?? pickLocaleText({ tr: 'İskele Kademe Yeri', en: 'Port Echelon Slot' }),
      loaMeters: escorts[1]?.loaMeters ?? null,
      glbUnderThreeMb: true,
      position: offsetCoordMeters(p0, (headingDeg + 225) % 360, spacingMeters),
      headingDeg: Number(headingDeg.toFixed(1)),
      separationMetersFromLead: Number(spacingMeters.toFixed(0)),
    },
    {
      slot: 'astern_guard',
      imo: escorts[2]?.imo ?? '',
      vesselName: escorts[2]?.name ?? pickLocaleText({ tr: 'Artçı Yeri', en: 'Astern Slot' }),
      loaMeters: escorts[2]?.loaMeters ?? null,
      glbUnderThreeMb: true,
      position: offsetCoordMeters(p0, (headingDeg + 180) % 360, spacingMeters * 1.45),
      headingDeg: Number(headingDeg.toFixed(1)),
      separationMetersFromLead: Number((spacingMeters * 1.45).toFixed(0)),
    },
  ];

  const formationLinks = [
    { from: members[0].position, to: members[1].position },
    { from: members[0].position, to: members[2].position },
    { from: members[0].position, to: members[3].position },
    { from: members[1].position, to: members[3].position },
    { from: members[2].position, to: members[3].position },
  ];

  // Her sıkıştırılmış tek-parça .GLB gövde 2–4 mesh çağrısı + 2 toplu konvoy katman çağrısı üretir
  const baseCalls = params.activeBaseDrawCalls ?? 24;
  const estimatedDrawCalls = baseCalls + members.length * 3 + 2;

  return {
    members,
    formationLinks,
    estimatedDrawCalls,
    withinDrawCallBudget: estimatedDrawCalls < INTEL_IRIS_XE_MAX_DRAW_CALLS,
  };
}

/**
 * Konvoy dizilim bağlarını ve filo gemi konumlarını 2 toplu deck.gl katmanıyla çizer.
 */
export function buildConvoyTacticalLayers(
  snapshot: ConvoyTacticalSnapshot,
  nightMode = false
): any[] {
  return [
    new PathLayer({
      id: 'convoy-tactical-formation-links',
      data: snapshot.formationLinks,
      getPath: (d: any) => [d.from, d.to],
      getColor: nightMode ? [229, 159, 104, 175] : [229, 206, 159, 185],
      getWidth: 2,
      widthUnits: 'pixels',
    }),
    new ScatterplotLayer({
      id: 'convoy-tactical-fleet-nodes',
      data: snapshot.members,
      pickable: true,
      getPosition: (d: ConvoyMemberState) => d.position,
      getFillColor: (d: ConvoyMemberState) =>
        d.slot === 'lead' ? [229, 206, 159, 250] : [12, 83, 155, 235],
      getLineColor: [180, 153, 111, 245],
      stroked: true,
      lineWidthMinPixels: 2,
      getRadius: (d: ConvoyMemberState) => (d.slot === 'lead' ? 8.5 : 6.5),
      radiusUnits: 'pixels',
    }),
  ];
}
