import type { Object3D as ThreeObject3D } from 'three';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import { getResolvedVesselByImo, type VerifiedImoVessel } from '../data/imoVesselsRegistry';
import { VERIFIED_MARITIME_PORTS, type MaritimePort } from '../data/portsRegistry';
import { gpuBudgetGuard } from '../core/webgl/GpuBudgetGuard';
import type { VesselGlbSource } from '../three/glbVault';
import { computeVesselRtcScale, moveRtcGroupTo } from './vesselModelPlacement';
import {
  describeError,
  getModelIssues,
  latestModelIssueId,
  reportModelIssue,
} from '../three/modelLoadDiagnostics';
import { clampDpr } from '../webgl/dprCap';
import { mountWorldMap } from '../world/mapHost';
import { scheduleIdleSlice } from '../webgl/frameSlice';
import {
  computeHorizonDistanceNm,
  iconNameForVesselClass,
  loadMaritimeIconAtlasManifest,
  RouteTimeline4DBuffer,
  selectVesselLodTier,
  type VesselLodTier,
} from '../three/vesselLodUtils';
import { getQualityLevel } from '../webgl/renderQuality';
import { computePhysicalSolarAngleCore } from '../three/solarAngle';
import {
  classifyFreshnessState,
  IpcFrameGuard,
  validatePortHierarchyNode,
  validateVesselState4D,
  vesselClassIdFromHullCategory,
  vesselClassKeyFromId,
  type PortHierarchyNode,
  type VesselState4D,
} from '../contracts/ipcArrowContract';
import { sha256HexSync } from '../core/provenance';
import type { ViewCoverage } from '../services/viewShips';
import { useViewShips } from './useViewShips';
import {
  filterPortHierarchyByZoom,
  getOrBuildStaticLayer,
  semanticLabelTierForZoom,
  SpatialLabelCuller,
  type LabelCandidate,
  type PlacedLabel,
} from './spatialLabelAndHierarchy';
import { splitEcefToDs64, wgs84ToEcef64 } from './wgs84RteDs64';
import { ingestVesselSoaToDs64 } from './spatialWorkerBridge';
import {
  computeVessel6DoFPhysicsPose,
  selectGlobeHlodTierMeters,
  HLOD_LOD0_MAX_METERS,
  HLOD_LOD0_MAX_METERS_SEA_LAYERS,
} from '../three/gpuDrivenVesselPipeline';
import { fleetVaultStore } from '../data/fleetVaultStore';
import {
  ECDIS_BRIDGE_PALETTES,
  type BridgeLightingMode,
} from '../theme/ecdisPalettes';
import { LIGHTING_THEMES } from '../theme/caelusPalette';
import { splitAntimeridianLineString } from './antimeridian';
import {
  buildNavigationGraticuleGeoJson,
  detectLocalPmtilesArchive,
  GLOBAL_MARITIME_LABELS,
} from './pmtilesProtocol';
import { buildWindWaveGeoJson } from './windWaveParticleLayer';
import {
  evaluateColregsTrafficBatch,
  synthesizeCorridorAisTraffic,
} from './ColregsCpaLayer';
import { evaluateIso15016WaveWindLoss } from './Iso15016WaveLoss';
import { evaluateBathymetryUkcCrossSection } from './BathymetryUKCLayer';
import { metresOrUnknown } from '../domain/ports/portLimits';
import { evaluateAnchorageCongestionZones } from './AnchorageHeatLayer';
import { GLOBAL_GREEN_CORRIDOR_PORTS } from './GreenCorridorLayer';
import {
  buildSubseaInfrastructureGeoJson,
  evaluateSubseaInfrastructureProximity,
} from './SubseaInfraLayer';
import { GLOBAL_GNSS_JAMMING_ZONES } from './SpoofingAnomalyLayer';
import { computeSynchronizedConvoyFormation } from './ConvoyTacticalLayer';
import {
  DEFAULT_WAVE2_MAP_LAYERS,
  type Wave2MapLayerFlags,
} from '../components/TacticalPhysicsOverlaysDrawer';
import {
  buildStraitTssCorridorsGeoJson,
  computeSpeedVectorEndCoord,
  MARITIME_CAMERA_PRESETS,
  type MapBaseLayerMode,
  type MaritimeCameraPresetId,
} from './maritimeTssCorridors';
import {
  fetchLiveTrafficVessels,
  type LiveAisVesselTarget,
} from '../services/liveMaritimeFeeds';
import { useCarbonDaemonStore } from '../modules/carbonDaemonStore';
import { fetchSeaState } from '../data/voyageClient';
import { computeWaveMotion, waveMotionAttitude, type SeaStateSample, type WaveMotion } from '../domain/seaState/seaState';
import { useI18n, localizeFeedModeLabel, type CaelusLocale } from '../i18n';
import { PortAgentsMapLayer } from './PortAgentsMapLayer';
import { NavWarningsMapLayer } from './NavWarningsMapLayer';
import { SeaLayersMapControl } from './SeaLayersMapControl';
import { NightCityLightsLayer } from './NightCityLightsLayer';
import { SeaTwinMapControl } from './SeaTwinMapControl';
import { CpaRiskMapControl } from './CpaRiskMapControl';
import { OceanMapLifeLayer } from './OceanMapLifeLayer';
import { PortApproachScenePanel } from './PortApproachScenePanel';
import { OCEAN_INTRO_COPY } from '../domain/oceanIntro/oceanIntroCopy';
import { readBrowserFeatureFlags } from '../domain/flags/featureFlags';

export interface SpatialViewportContext {
  readonly center: [number, number];
  readonly zoom: number;
  readonly bbox: [number, number, number, number];
  readonly semanticTier: string;
  readonly lodTier: VesselLodTier;
}

export interface LockedSpatialEntity {
  readonly kind: 'VESSEL' | 'PORT_AUTHORITY' | 'COASTAL_FACILITY' | 'BERTH_PIER';
  readonly uidHex: string;
  readonly code: string;
  readonly label: string;
  readonly subtreeNodes: readonly string[];
}

export interface ExecutiveBriefingExportHandlers {
  exportPng: () => Promise<string | null>;
  exportPdf: () => Promise<Uint8Array | null>;
}

interface MaritimeMapSceneProps {
  route: ComputedSeaRoute;
  vessel: VerifiedImoVessel | null;
  globeMode: boolean;
  showPortDensity: boolean;
  showWindParticles: boolean;
  bridgeLighting: BridgeLightingMode;
  voyageProgress: number; // 0..1
  playing4d?: boolean;
  windSpeedKnots?: number | null;
  windDirectionDeg?: number | null;
  weatherStatusLabel?: string | null;
  wave2Layers?: Wave2MapLayerFlags;
  ephemeralLayerGeoJson?: GeoJSON.FeatureCollection | null;
  cpaVectorsGeoJson?: GeoJSON.FeatureCollection | null;
  orbitLock?: boolean;
  blueprintCadMode?: boolean;
  onViewportContextChange?: (ctx: SpatialViewportContext) => void;
  onRegisterExportHandler?: (fn: (() => Promise<string | null>) | null) => void;
  onRegisterBriefingExporter?: (handlers: ExecutiveBriefingExportHandlers | null) => void;
  onLockSpatialEntity?: (entity: LockedSpatialEntity) => void;
  onSelectPortFromMap?: (port: MaritimePort) => void;
  onUpdateViaPoints?: (viaPoints: [number, number][]) => void;
  onToggleGlobeProjection?: (nextGlobe: boolean) => void;
  onOpenImoInFleetStudio?: (imo: string) => void;
}

const STRAIT_TSS_FC = getOrBuildStaticLayer('strait-tss-corridors', () =>
  buildStraitTssCorridorsGeoJson()
);

/** What the live ship source knows about the sea in view; `full` needs no words. */
const VIEW_COVERAGE_COPY: Record<CaelusLocale, Record<Exclude<ViewCoverage, 'full'>, string>> = {
  tr: {
    part: 'Bu bölgenin yalnız bir kısmındaki gemiler gösteriliyor',
    none: 'Bu bölgede canlı gemi verisi yok',
    too_wide: 'Gemileri görmek için yakınlaşın',
    unknown: 'Canlı gemi kaynağı şu an yanıt vermiyor',
  },
  en: {
    part: 'Showing ships for only part of this area',
    none: 'No live ship data in this area',
    too_wide: 'Zoom in to see ships',
    unknown: 'The live ship source is not answering',
  },
  el: {
    part: 'Εμφανίζονται πλοία μόνο για μέρος της περιοχής',
    none: 'Δεν υπάρχουν ζωντανά δεδομένα πλοίων εδώ',
    too_wide: 'Μεγεθύνετε για να δείτε πλοία',
    unknown: 'Η πηγή ζωντανών πλοίων δεν απαντά',
  },
  fr: {
    part: 'Navires affichés pour une partie de la zone seulement',
    none: 'Aucune donnée de navires en direct dans cette zone',
    too_wide: 'Zoomez pour voir les navires',
    unknown: 'La source de navires en direct ne répond pas',
  },
};

const MAP_V5_HUD_COPY: Record<
  CaelusLocale,
  {
    globeLabel: string;
    mercatorLabel: string;
    layerVector: string;
    layerSatellite: string;
    layerEcdis: string;
    layerTss: string;
    pmtilesActive: string;
    aisTargetsLabel: string;
    openInFleetStudio: string;
    closeBtn: string;
    imoLabel: string;
    mmsiLabel: string;
    sogCogLabel: string;
    destLabel: string;
    colregLabel: string;
    sourceLabel: string;
    staleLabel: string;
    estimatedLabel: string;
    ageMinSuffix: string;
    ageSecSuffix: string;
    modelFallbackLabel: string;
    modelFailedLabel: string;
  }
> = {
  tr: {
    globeLabel: '3B Küre (Globe)',
    mercatorLabel: 'Düz Harita (Mercator)',
    layerVector: 'Vektör (PMTiles)',
    layerSatellite: 'Uydu',
    layerEcdis: 'ECDIS / OpenSeaMap',
    layerTss: 'Boğaz TSS Koridorları',
    pmtilesActive: 'PMTiles v4.5',
    aisTargetsLabel: 'AIS Hedef',
    openInFleetStudio: 'Filo Stüdyosunda Aç (IMO)',
    closeBtn: 'Kapat',
    imoLabel: 'IMO',
    mmsiLabel: 'MMSI',
    sogCogLabel: 'SOG / COG',
    destLabel: 'Varış Limanı',
    colregLabel: 'COLREG Durumu',
    sourceLabel: 'Kaynak',
    staleLabel: 'Bayat (>15 dk)',
    estimatedLabel: 'Tahmini',
    ageMinSuffix: 'dk önce',
    ageSecSuffix: 'sn önce',
    modelFallbackLabel: '3B model yüklenemedi, yedek siluet çiziliyor',
    modelFailedLabel: '3B gemi çizilemedi',
  },
  en: {
    globeLabel: '3D Globe',
    mercatorLabel: 'Flat Mercator',
    layerVector: 'Vector (PMTiles)',
    layerSatellite: 'Satellite',
    layerEcdis: 'ECDIS / OpenSeaMap',
    layerTss: 'Strait TSS Lanes',
    pmtilesActive: 'PMTiles v4.5',
    aisTargetsLabel: 'AIS Targets',
    openInFleetStudio: 'Open in Fleet Studio (IMO)',
    closeBtn: 'Close',
    imoLabel: 'IMO',
    mmsiLabel: 'MMSI',
    sogCogLabel: 'SOG / COG',
    destLabel: 'Destination',
    colregLabel: 'COLREG Status',
    sourceLabel: 'Source',
    staleLabel: 'Stale (>15 min)',
    estimatedLabel: 'Estimated',
    ageMinSuffix: 'min ago',
    ageSecSuffix: 's ago',
    modelFallbackLabel: '3D model unavailable, drawing fallback silhouette',
    modelFailedLabel: '3D ship could not be drawn',
  },
  el: {
    globeLabel: '3D Υδρόγειος',
    mercatorLabel: 'Mercator',
    layerVector: 'Διανυσματικός (PMTiles)',
    layerSatellite: 'Δορυφορικός',
    layerEcdis: 'ECDIS / OpenSeaMap',
    layerTss: 'Διάδρομοι TSS',
    pmtilesActive: 'PMTiles v4.5',
    aisTargetsLabel: 'Στόχοι AIS',
    openInFleetStudio: 'Άνοιγμα στο Στούντιο Στόλου (IMO)',
    closeBtn: 'Κλείσιμο',
    imoLabel: 'IMO',
    mmsiLabel: 'MMSI',
    sogCogLabel: 'SOG / COG',
    destLabel: 'Προορισμός',
    colregLabel: 'Κατάσταση COLREG',
    sourceLabel: 'Πηγή',
    staleLabel: 'Παλαιωμένο (>15 λ)',
    estimatedLabel: 'Εκτίμηση',
    ageMinSuffix: 'λ πριν',
    ageSecSuffix: 'δ πριν',
    modelFallbackLabel: 'Το τρισδιάστατο μοντέλο δεν φορτώθηκε, εμφανίζεται εφεδρική σιλουέτα',
    modelFailedLabel: 'Το τρισδιάστατο πλοίο δεν σχεδιάστηκε',
  },
  fr: {
    globeLabel: 'Globe 3D',
    mercatorLabel: 'Mercator',
    layerVector: 'Vecteur (PMTiles)',
    layerSatellite: 'Satellite',
    layerEcdis: 'ECDIS / OpenSeaMap',
    layerTss: 'Couloirs TSS',
    pmtilesActive: 'PMTiles v4.5',
    aisTargetsLabel: 'Cibles AIS',
    openInFleetStudio: 'Ouvrir dans Studio Flotte (IMO)',
    closeBtn: 'Fermer',
    imoLabel: 'IMO',
    mmsiLabel: 'MMSI',
    sogCogLabel: 'SOG / COG',
    destLabel: 'Destination',
    colregLabel: 'Statut COLREG',
    sourceLabel: 'Source',
    staleLabel: 'Ancien (>15 min)',
    estimatedLabel: 'Estimé',
    ageMinSuffix: 'min',
    ageSecSuffix: 's',
    modelFallbackLabel: 'Modèle 3D indisponible, silhouette de secours affichée',
    modelFailedLabel: 'Le navire 3D n’a pas pu être affiché',
  },
};

/** Same words as `breadcrumb-unassigned-berth` in the locale files. */
const BERTH_PENDING_LABEL: Record<string, string> = {
  tr: 'Rıhtım Bekleniyor',
  en: 'Berth Pending',
  el: 'Αναμονή Προβλήτας',
  fr: 'Quai en Attente',
};

const EMPTY_FC: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

// Item 13: Cached Static Layers (computed once, never re-allocated)
const GRATICULE_FC = getOrBuildStaticLayer('graticule-15deg', () =>
  buildNavigationGraticuleGeoJson()
);
const SUBSEA_FC = getOrBuildStaticLayer('subsea-infrastructure', () =>
  buildSubseaInfrastructureGeoJson()
);

let loadedNeonGlbMod: typeof import('../three/neonGlbManager') | null = null;
async function ensureNeonGlbMod(): Promise<typeof import('../three/neonGlbManager')> {
  if (!loadedNeonGlbMod) {
    loadedNeonGlbMod = await import('../three/neonGlbManager');
  }
  return loadedNeonGlbMod;
}

const BASE_LAND_GEOJSON_URL = '/geo/ne_50m_land.geojson';
const BASE_COASTLINE_GEOJSON_URL = '/geo/ne_50m_coastline.geojson';

function estimateCameraAltitudeMetersFromZoom(zoom: number): number {
  const z = Math.max(0.5, Math.min(18, zoom));
  return Math.max(40, Math.round(40_000_000 / Math.pow(2, z + 1)));
}

function haversineDistanceNm(a: [number, number], b: [number, number]): number {
  const toRad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * toRad;
  const dLon = (b[0] - a[0]) * toRad;
  const lat1 = a[1] * toRad;
  const lat2 = b[1] * toRad;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Item 11: Loads the single 512x512 maritime vector icon atlas ONCE and slices its 16 icons
 * cleanly into MapLibre's runtime sprite table (zero external network, 1 texture fetch total).
 */
async function registerSingleMaritimeIconAtlas(map: maplibregl.Map): Promise<boolean> {
  const manifest = await loadMaritimeIconAtlasManifest();
  if (!manifest) return false;
  return new Promise<boolean>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const scratch = document.createElement('canvas');
        scratch.width = manifest.cellSize;
        scratch.height = manifest.cellSize;
        const ctx = scratch.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(false);
          return;
        }
        for (const [iconName, rect] of Object.entries(manifest.icons)) {
          if (map.hasImage(iconName)) continue;
          ctx.clearRect(0, 0, rect.width, rect.height);
          ctx.drawImage(
            img,
            rect.x,
            rect.y,
            rect.width,
            rect.height,
            0,
            0,
            rect.width,
            rect.height
          );
          const imageData = ctx.getImageData(0, 0, rect.width, rect.height);
          map.addImage(
            iconName,
            {
              width: rect.width,
              height: rect.height,
              data: new Uint8Array(imageData.data.buffer),
            },
            { pixelRatio: 2 }
          );
        }
        resolve(true);
      } catch {
        resolve(false);
      }
    };
    img.onerror = () => resolve(false);
    img.src = manifest.image;
  });
}

function rgbTupleToHex(rgb: [number, number, number]): string {
  return (
    '#' +
    rgb
      .map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0'))
      .join('')
  );
}

/**
 * Estimates camera distance to sea surface in nautical miles from MapLibre zoom level,
 * driving deterministic 3-Tier LOD selection (<2.5 NM -> 2.5-12 NM -> >12 NM).
 */
function estimateCameraDistanceNmFromZoom(zoom: number): number {
  if (zoom >= 10.5) return 1.2;  // Tier 0: Full .GLB mesh + Contact AO
  if (zoom >= 6.5) return 5.5;   // Tier 1: Mid-zoom corridor 3D hull + directional icon
  return 24.0;                   // Tier 2: Regional/Globe crisp directional vector icon atlas
}

/**
 * Builds local 3D parametric quay footprint polygons around origin & destination ports
 * for MapLibre fill-extrusion rendering (Item 38 + Item 43).
 */
function buildPortQuayFootprintsGeoJson(route: ComputedSeaRoute): GeoJSON.FeatureCollection {
  const ports = [route.origin, route.destination];
  const features: GeoJSON.Feature<GeoJSON.Polygon>[] = [];
  for (const p of ports) {
    const dLon = 0.0024;
    const dLat = 0.0009;
    features.push({
      type: 'Feature',
      properties: {
        unlocode: p.unlocode,
        heightM: 4.5,
        baseM: 0,
      },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [p.lon - dLon, p.lat - dLat],
            [p.lon + dLon, p.lat - dLat],
            [p.lon + dLon, p.lat + dLat],
            [p.lon - dLon, p.lat + dLat],
            [p.lon - dLon, p.lat - dLat],
          ],
        ],
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

function buildMaritimeVectorStyle(
  lighting: BridgeLightingMode,
  blueprintCad = false
): maplibregl.StyleSpecification {
  const pal = ECDIS_BRIDGE_PALETTES[lighting];
  const isLight = lighting === 'day' || blueprintCad;
  const routeHex = rgbTupleToHex(pal.routeRgb);
  // Exact Swiss Cartography bathymetry tokens from design/design_tokens.json
  const seaBg = blueprintCad ? '#FFFFFF' : isLight ? '#DCE6F0' : pal.seaBg;
  const shallowShelf = blueprintCad ? '#E2E8F0' : isLight ? '#CBD5E1' : '#1E3A5F';
  const landFill = blueprintCad ? '#F8FAFC' : isLight ? '#FFFFFF' : pal.landFill;

  return {
    version: 8,
    name: 'CAELUS Swiss Cartography 3D/4D Spatial Chart',
    sources: {
      'caelus-graticule': { type: 'geojson', data: GRATICULE_FC },
      'caelus-land': { type: 'geojson', data: EMPTY_FC },
      'caelus-coastline': { type: 'geojson', data: EMPTY_FC },
      'caelus-subsea': { type: 'geojson', data: SUBSEA_FC },
      'caelus-subsea-alerts': { type: 'geojson', data: EMPTY_FC },
      'caelus-wind': { type: 'geojson', data: EMPTY_FC },
      'caelus-spoofing': { type: 'geojson', data: EMPTY_FC },
      'caelus-anchorage': { type: 'geojson', data: EMPTY_FC },
      'caelus-green-ports': { type: 'geojson', data: EMPTY_FC },
      'caelus-turning-basins': { type: 'geojson', data: EMPTY_FC },
      'caelus-port-quays-3d': { type: 'geojson', data: EMPTY_FC },
      'caelus-route-base': { type: 'geojson', data: EMPTY_FC },
      'caelus-route-shoals': { type: 'geojson', data: EMPTY_FC },
      'caelus-route-progress': { type: 'geojson', data: EMPTY_FC },
      'caelus-colregs': { type: 'geojson', data: EMPTY_FC },
      'caelus-cpa-vectors': { type: 'geojson', data: EMPTY_FC },
      'caelus-ephemeral': { type: 'geojson', data: EMPTY_FC },
      'caelus-convoy': { type: 'geojson', data: EMPTY_FC },
      'caelus-bend-handles': { type: 'geojson', data: EMPTY_FC },
      'caelus-ports': { type: 'geojson', data: EMPTY_FC },
      'caelus-vessel-cursor': { type: 'geojson', data: EMPTY_FC },
      'caelus-tss-corridors': { type: 'geojson', data: STRAIT_TSS_FC },
      'caelus-live-ais-vectors': { type: 'geojson', data: EMPTY_FC },
      'caelus-live-ais-vessels': { type: 'geojson', data: EMPTY_FC },
    },
    layers: [
      {
        id: 'abyssal-sea-bg',
        type: 'background',
        paint: {
          'background-color': seaBg,
        },
      },
      {
        id: 'navigation-graticule',
        type: 'line',
        source: 'caelus-graticule',
        paint: {
          'line-color': isLight ? '#94A3B8' : '#334155',
          'line-width': ['case', ['==', ['get', 'kind'], 'equator'], 1.1, 0.5],
          'line-opacity': isLight ? 0.35 : 0.25,
        },
      },
      // Item 33 & 36: Bathymetric Coastal Shelf Band + Crisp Coastline Contact Line (zero neon blur)
      {
        id: 'coastal-shelf-bathymetry',
        type: 'line',
        source: 'caelus-coastline',
        paint: {
          'line-color': shallowShelf,
          'line-width': 8.0,
          'line-opacity': isLight ? 0.55 : 0.35,
        },
      },
      {
        id: 'continental-land-fill',
        type: 'fill',
        source: 'caelus-land',
        paint: {
          'fill-color': landFill,
          'fill-opacity': 0.99,
        },
      },
      {
        id: 'coastline-crisp',
        type: 'line',
        source: 'caelus-coastline',
        paint: {
          'line-color': isLight ? '#475569' : pal.coastLine,
          'line-width': 1.0,
          'line-opacity': 0.88,
        },
      },
      // Item 38: 3D Extruded Parametric Quays & Breakwater Aprons (deferred visibility until quays load)
      {
        id: 'port-quays-3d-extrusion',
        type: 'fill-extrusion',
        source: 'caelus-port-quays-3d',
        minzoom: 9,
        layout: { visibility: 'none' },
        paint: {
          'fill-extrusion-color': '#CBD5E1',
          'fill-extrusion-height': ['coalesce', ['get', 'heightM'], 4.5],
          'fill-extrusion-base': 0,
          'fill-extrusion-opacity': 0.92,
        },
      },
      {
        id: 'global-port-density-heat',
        type: 'heatmap',
        source: 'caelus-ports',
        layout: { visibility: 'none' },
        paint: {
          'heatmap-weight': ['interpolate', ['linear'], ['get', 'maxLoaMeters'], 100, 0.3, 400, 1.0],
          'heatmap-intensity': 1.05,
          'heatmap-radius': 26,
          'heatmap-opacity': 0.55,
        },
      },
      // Item 43: 3D Restricted Zones & Spoofing Corridor Volumes (hidden until overlay slice activates)
      {
        id: 'spoofing-jamming-volume',
        type: 'fill-extrusion',
        source: 'caelus-spoofing',
        layout: { visibility: 'none' },
        paint: {
          'fill-extrusion-color': '#B91C1C',
          'fill-extrusion-height': 1800,
          'fill-extrusion-base': 0,
          'fill-extrusion-opacity': 0.12,
        },
      },
      {
        id: 'spoofing-jamming-line',
        type: 'line',
        source: 'caelus-spoofing',
        layout: { visibility: 'none' },
        paint: {
          'line-color': '#B91C1C',
          'line-width': 1.2,
          'line-dasharray': [4, 3],
          'line-opacity': 0.72,
        },
      },
      // Item 57: Ephemeral Spatial Layer (hidden until populated)
      {
        id: 'assistant-ephemeral-fill',
        type: 'fill',
        source: 'caelus-ephemeral',
        layout: { visibility: 'none' },
        paint: {
          'fill-color': '#0369A1',
          'fill-opacity': 0.14,
        },
      },
      {
        id: 'assistant-ephemeral-line',
        type: 'line',
        source: 'caelus-ephemeral',
        layout: { visibility: 'none' },
        paint: {
          'line-color': '#0369A1',
          'line-width': 2.0,
          'line-dasharray': [3, 2],
          'line-opacity': 0.88,
        },
      },
      {
        id: 'subsea-cables-line',
        type: 'line',
        source: 'caelus-subsea',
        layout: { visibility: 'none' },
        paint: {
          'line-color': [
            'case',
            ['==', ['get', 'kind'], 'gas_pipeline'],
            '#B91C1C',
            isLight ? '#0369A1' : '#94A3B8',
          ],
          'line-width': ['case', ['==', ['get', 'kind'], 'gas_pipeline'], 1.8, 1.15],
          'line-opacity': isLight ? 0.5 : 0.42,
          'line-dasharray': [4, 2],
        },
      },
      {
        id: 'subsea-alert-beacons',
        type: 'circle',
        source: 'caelus-subsea-alerts',
        layout: { visibility: 'none' },
        paint: {
          'circle-radius': 7,
          'circle-color': ['case', ['==', ['get', 'alertLevel'], 'critical'], '#B91C1C', '#B45309'],
          'circle-opacity': 0.88,
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#FFFFFF',
        },
      },
      {
        id: 'wind-wave-flow-streaks',
        type: 'line',
        source: 'caelus-wind',
        paint: {
          'line-color': isLight ? '#1E3A5F' : '#93C5FD',
          'line-width': 1.15,
          'line-opacity': ['coalesce', ['get', 'opacity'], 0.38],
        },
      },
      {
        id: 'turning-basins-fill',
        type: 'fill',
        source: 'caelus-turning-basins',
        layout: { visibility: 'none' },
        paint: {
          'fill-color': '#0369A1',
          'fill-opacity': 0.12,
        },
      },
      {
        id: 'turning-basins-line',
        type: 'line',
        source: 'caelus-turning-basins',
        layout: { visibility: 'none' },
        paint: {
          'line-color': '#0369A1',
          'line-width': 1.25,
          'line-opacity': 0.72,
        },
      },
      {
        id: 'anchorage-zones-circle',
        type: 'circle',
        source: 'caelus-anchorage',
        layout: { visibility: 'none' },
        paint: {
          'circle-radius': ['coalesce', ['get', 'radiusPx'], 7],
          'circle-color': '#B45309',
          'circle-opacity': 0.28,
          'circle-stroke-width': 1.2,
          'circle-stroke-color': '#B45309',
        },
      },
      {
        id: 'green-corridor-ports',
        type: 'circle',
        source: 'caelus-green-ports',
        layout: { visibility: 'none' },
        paint: {
          'circle-radius': 5.5,
          'circle-color': '#047857',
          'circle-opacity': 0.88,
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#FFFFFF',
        },
      },
      {
        id: 'active-sea-route-base',
        type: 'line',
        source: 'caelus-route-base',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': isLight ? '#0369A1' : routeHex,
          'line-width': 2.8,
          'line-opacity': 0.82,
        },
      },
      {
        id: 'active-sea-route-shoals',
        type: 'line',
        source: 'caelus-route-shoals',
        layout: { 'line-cap': 'round' },
        paint: {
          'line-color': ['case', ['==', ['get', 'risk'], 'critical'], '#B91C1C', '#B45309'],
          'line-width': 4.5,
          'line-opacity': 0.92,
        },
      },
      {
        id: 'active-sea-route-progress',
        type: 'line',
        source: 'caelus-route-progress',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': isLight ? '#0F172A' : '#FFFFFF',
          'line-width': 3.8,
          'line-opacity': 0.95,
        },
      },
      // Item 59: CPA / TCPA 3D Vector Arrows (Line + Intercept Point)
      {
        id: 'cpa-tcpa-vectors-line',
        type: 'line',
        source: 'caelus-cpa-vectors',
        filter: ['==', ['geometry-type'], 'LineString'],
        paint: {
          'line-color': ['case', ['==', ['get', 'risk'], 'critical'], '#B91C1C', '#B45309'],
          'line-width': 2.2,
          'line-dasharray': [2, 1.5],
          'line-opacity': 0.92,
        },
      },
      {
        id: 'cpa-tcpa-intercept-point',
        type: 'circle',
        source: 'caelus-cpa-vectors',
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-radius': 6,
          'circle-color': '#B91C1C',
          'circle-stroke-width': 2,
          'circle-stroke-color': '#FFFFFF',
        },
      },
      {
        id: 'colregs-targets-circle',
        type: 'circle',
        source: 'caelus-colregs',
        paint: {
          'circle-radius': 5.2,
          'circle-color': ['case', ['==', ['get', 'risk'], 'high'], '#B91C1C', '#0369A1'],
          'circle-stroke-width': 1.4,
          'circle-stroke-color': '#FFFFFF',
        },
      },
      {
        id: 'convoy-members-circle',
        type: 'circle',
        source: 'caelus-convoy',
        paint: {
          'circle-radius': 4.8,
          'circle-color': '#0369A1',
          'circle-stroke-width': 1.4,
          'circle-stroke-color': '#FFFFFF',
        },
      },
      {
        id: 'global-maritime-ports-circle',
        type: 'circle',
        source: 'caelus-ports',
        paint: {
          'circle-radius': [
            'case',
            ['any', ['==', ['get', 'role'], 'origin'], ['==', ['get', 'role'], 'destination']],
            7.0,
            3.8,
          ],
          'circle-color': [
            'case',
            ['==', ['get', 'role'], 'origin'],
            '#0369A1',
            ['==', ['get', 'role'], 'destination'],
            '#B91C1C',
            isLight ? '#475569' : '#94A3B8',
          ],
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#FFFFFF',
          'circle-opacity': 0.94,
        },
      },
      {
        id: 'route-bend-handles-circle',
        type: 'circle',
        source: 'caelus-bend-handles',
        paint: {
          'circle-radius': 5.5,
          'circle-color': '#FFFFFF',
          'circle-stroke-width': 2.0,
          'circle-stroke-color': '#0369A1',
        },
      },
      // Item 4 & 11: Tier 2 (> 12 NM) Crisp Directional Vessel Vector Icon (Single Texture Atlas)
      {
        id: 'active-vessel-cursor-circle',
        type: 'circle',
        source: 'caelus-vessel-cursor',
        paint: {
          'circle-radius': 6.0,
          'circle-color': '#0369A1',
          'circle-stroke-width': 2.0,
          'circle-stroke-color': '#FFFFFF',
          'circle-opacity': ['case', ['==', ['get', 'atlasReady'], true], 0.18, 0.96],
        },
      },
      {
        id: 'active-vessel-atlas-symbol',
        type: 'symbol',
        source: 'caelus-vessel-cursor',
        layout: {
          'icon-image': ['coalesce', ['get', 'iconName'], 'vessel_ropax'],
          'icon-size': 0.56,
          'icon-rotate': ['coalesce', ['get', 'headingDeg'], 0],
          'icon-rotation-alignment': 'map',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
        paint: {
          'icon-opacity': ['case', ['any', ['>=', ['get', 'lodTier'], 1], ['==', ['get', 'globeMode'], true]], 1.0, 0.0],
        },
      },
      {
        id: 'cpa-warning-atlas-symbol',
        type: 'symbol',
        source: 'caelus-cpa-vectors',
        filter: ['==', ['geometry-type'], 'Point'],
        layout: {
          'icon-image': 'cpa_warning',
          'icon-size': 0.36,
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      },
      {
        id: 'ports-atlas-symbol',
        type: 'symbol',
        source: 'caelus-ports',
        filter: ['any', ['==', ['get', 'role'], 'origin'], ['==', ['get', 'role'], 'destination']],
        layout: {
          'icon-image': ['coalesce', ['get', 'iconName'], 'port_authority'],
          'icon-size': 0.38,
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      },
      {
        id: 'strait-tss-corridors-line',
        type: 'line',
        source: 'caelus-tss-corridors',
        paint: {
          'line-color': ['case', ['==', ['get', 'lane'], 'northbound'], '#22C55E', ['==', ['get', 'lane'], 'southbound'], '#F59E0B', '#38BDF8'],
          'line-width': 2.2,
          'line-dasharray': [5, 2],
          'line-opacity': 0.85,
        },
      },
      {
        id: 'live-ais-speed-vectors',
        type: 'line',
        source: 'caelus-live-ais-vectors',
        paint: {
          'line-color': '#38BDF8',
          'line-width': 1.4,
          'line-opacity': 0.85,
        },
      },
      {
        id: 'live-ais-vessel-circle',
        type: 'circle',
        source: 'caelus-live-ais-vessels',
        paint: {
          'circle-radius': 5.5,
          'circle-color': '#00205B',
          'circle-stroke-width': 1.8,
          'circle-stroke-color': '#FFFFFF',
        },
      },
      {
        id: 'live-ais-vessel-symbol',
        type: 'symbol',
        source: 'caelus-live-ais-vessels',
        layout: {
          'icon-image': 'cargo',
          'icon-size': 0.42,
          // Point the icon only when a heading or course is known; an unknown one stays unrotated.
          'icon-rotate': ['case', ['==', ['get', 'heading_source'], 'unknown'], 0, ['coalesce', ['get', 'heading_deg'], 0]],
          'icon-rotation-alignment': 'map',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      },
    ],
  };
}

interface MapModelSubject {
  key: string;
  imo: string;
  name: string;
  hullType: string;
  loa: number;
  beam: number;
  draft: number;
  speedKn: number;
  isAis: boolean;
  vesselLike: VerifiedImoVessel | null;
  ais: { id: string; mmsi: string; imo: string } | null;
}

const CLASS_DEFAULT_DIMS: Record<number, { loa: number; beam: number; draft: number }> = {
  0: { loa: 145, beam: 23, draft: 5.6 },
  1: { loa: 72, beam: 17.5, draft: 2.4 },
  2: { loa: 118, beam: 18.2, draft: 6.8 },
  3: { loa: 158, beam: 26, draft: 9.2 },
  4: { loa: 168, beam: 25.4, draft: 8.8 },
  5: { loa: 34, beam: 11.4, draft: 4.6 },
};

/**
 * Keeps the selected hull readable at every zoom: grows to a minimum on-screen length, true scale once close.
 * The result is in plugin world units per model metre: `Creator.createRTCGroup()` uses an explicit scale
 * verbatim (1 unit ~ 39 m), so a raw `>= 1` scale drew a 120 m ship kilometres long.
 */
function computeSubjectVisualScale(zoom: number, latDeg: number, loaMeters: number): number {
  return computeVesselRtcScale(latDeg, zoom, loaMeters);
}

async function fetchClassGlbBytes(classKey: string, subjectKey?: string): Promise<Uint8Array | null> {
  const url = `/assets/models/${classKey}.glb`;
  try {
    const resp = await fetch(url, { cache: 'force-cache' });
    const ct = (resp.headers?.get?.('content-type') || '').toLowerCase();
    if (!resp.ok || ct.includes('text/html')) {
      reportModelIssue({
        stage: 'class-glb',
        subjectKey,
        message: ct.includes('text/html')
          ? `class model ${url} is missing (server returned an HTML page)`
          : `class model ${url} returned HTTP ${resp.status}`,
      });
      return null;
    }
    const bytes = new Uint8Array(await resp.arrayBuffer());
    // glTF binary magic "glTF"
    if (bytes.byteLength < 28 || bytes[0] !== 0x67 || bytes[1] !== 0x6c || bytes[2] !== 0x54 || bytes[3] !== 0x46) {
      reportModelIssue({
        stage: 'class-glb',
        subjectKey,
        message: `class model ${url} is not a valid GLB (${bytes.byteLength} bytes, missing glTF header)`,
      });
      return null;
    }
    return bytes;
  } catch (err) {
    reportModelIssue({
      stage: 'class-glb',
      subjectKey,
      message: `class model ${url} fetch failed (${describeError(err) || 'network error'})`,
    });
    return null;
  }
}

/** Visible outcome of the selected ship's 3D model load (null = drawn from a real model, or nothing selected). */
interface ModelLoadStatus {
  subjectKey: string;
  state: 'fallback' | 'failed';
  /** Most relevant reasons, newest last (already one-line). */
  reasons: string[];
}

/** Collects the reasons recorded during one subject load (vault + map stages), newest last, de-duplicated. */
function collectModelLoadReasons(sinceId: number, imo: string | undefined, subjectKey: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const issue of getModelIssues({ sinceId })) {
    if (issue.severity === 'info') continue;
    if (issue.subjectKey !== subjectKey && (!imo || issue.imo !== imo)) continue;
    const text = issue.detail && !issue.message.includes(issue.detail)
      ? `${issue.message}: ${issue.detail}`
      : issue.message;
    if (seen.has(text)) continue;
    seen.add(text);
    out.push(text);
  }
  return out.slice(-3);
}

export const MaritimeMapScene: React.FC<MaritimeMapSceneProps> = ({
  route,
  vessel,
  globeMode,
  showPortDensity,
  showWindParticles,
  bridgeLighting,
  voyageProgress,
  playing4d = false,
  windSpeedKnots = null,
  windDirectionDeg = null,
  weatherStatusLabel = null,
  wave2Layers = DEFAULT_WAVE2_MAP_LAYERS,
  ephemeralLayerGeoJson = null,
  cpaVectorsGeoJson = null,
  orbitLock = false,
  blueprintCadMode = false,
  onViewportContextChange,
  onRegisterExportHandler,
  onRegisterBriefingExporter,
  onLockSpatialEntity,
  onSelectPortFromMap,
  onUpdateViaPoints,
  onToggleGlobeProjection,
  onOpenImoInFleetStudio,
}) => {
  const { locale } = useI18n();
  const hudCopy = MAP_V5_HUD_COPY[locale] ?? MAP_V5_HUD_COPY.en;
  const daemonState = useCarbonDaemonStore();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const styleReadyRef = useRef<boolean>(false);
  const atlasReadyRef = useRef<boolean>(false);
  const mapSceneRef = useRef<any>(null);
  const parsedGlbTemplateRef = useRef<any>(null);
  const instancedPoolRef = useRef<{ disposeAll: () => void } | null>(null);
  const shipGroupRef = useRef<any>(null);
  const animTimerRef = useRef<number>(0);
  const lastInteractionMsRef = useRef<number>(performance.now());
  const timeline4dRef = useRef<RouteTimeline4DBuffer>(new RouteTimeline4DBuffer(512));
  const labelCullerRef = useRef<SpatialLabelCuller>(new SpatialLabelCuller(96, 6));
  // Item 24: Stateful Arrow IPC Contract Guards (retains last valid frame on malformed packet)
  const vesselIpcGuardRef = useRef<IpcFrameGuard<VesselState4D>>(
    new IpcFrameGuard(validateVesselState4D)
  );
  const portIpcGuardRef = useRef<IpcFrameGuard<PortHierarchyNode>>(
    new IpcFrameGuard(validatePortHierarchyNode)
  );
  const cpaCalloutsRef = useRef<Array<{ id: string; coord: [number, number]; text: string }>>([]);
  const draggingViaIdxRef = useRef<number | null>(null);
  const recomputeScreenLabelsRef = useRef<(() => void) | null>(null);

  const routeRef = useRef(route);
  const vesselRef = useRef(vessel);
  const globeModeRef = useRef(globeMode);
  const voyageProgressRef = useRef(voyageProgress);
  const playing4dRef = useRef(playing4d);
  const onUpdateViaPointsRef = useRef(onUpdateViaPoints);
  const onSelectPortRef = useRef(onSelectPortFromMap);
  const onLockEntityRef = useRef(onLockSpatialEntity);
  const onViewportChangeRef = useRef(onViewportContextChange);

  routeRef.current = route;
  vesselRef.current = vessel;
  globeModeRef.current = globeMode;
  voyageProgressRef.current = voyageProgress;
  playing4dRef.current = playing4d;
  onUpdateViaPointsRef.current = onUpdateViaPoints;
  onSelectPortRef.current = onSelectPortFromMap;
  onLockEntityRef.current = onLockSpatialEntity;
  onViewportChangeRef.current = onViewportContextChange;

  const [placedLabels, setPlacedLabels] = useState<PlacedLabel[]>([]);
  const [activeLodTier, setActiveLodTier] = useState<VesselLodTier>(2);
  const [semanticTier, setSemanticTier] = useState<string>('PORT_AUTHORITY');
  const [styleReadyVersion, setStyleReadyVersion] = useState<number>(0);
  // Bumped when a photo-matched GLB has been forged & vaulted for the selected ship, to redraw it
  const [photoGlbVersion, setPhotoGlbVersion] = useState<number>(0);
  const [localGlobeOverride, setLocalGlobeOverride] = useState<boolean | null>(null);
  const effectiveGlobeMode = localGlobeOverride ?? globeMode;
  const [baseLayerMode, setBaseLayerMode] = useState<MapBaseLayerMode>('vector_pmtiles');
  const [showTssCorridors, setShowTssCorridors] = useState<boolean>(true);
  const [pmtilesReady, setPmtilesReady] = useState<boolean>(false);
  const [activePresetId, setActivePresetId] = useState<MaritimeCameraPresetId | null>(null);
  const [feedAisVessels, setFeedAisVessels] = useState<LiveAisVesselTarget[]>([]);
  const [feedAisSourceMode, setLiveAisSourceMode] = useState<
    'LIVE AIS' | 'STALE AIS' | 'LOCAL NMEA' | 'RECORDED REPLAY' | 'CANLI AIS' | 'YEREL NMEA' | 'KAYITLI TEKRAR'
  >('RECORDED REPLAY');
  const [liveAisFetchedAt, setLiveAisFetchedAt] = useState<string | null>(null);
  const [selectedAisVessel, setSelectedAisVessel] = useState<LiveAisVesselTarget | null>(null);
  const [modelLoadStatus, setModelLoadStatus] = useState<ModelLoadStatus | null>(null);
  const oceanIntroEnabled = useMemo(() => readBrowserFeatureFlags().ocean_intro, []);
  const seaLayersEnabled = useMemo(() => readBrowserFeatureFlags().sea_layers, []);
  const nightCityLightsEnabled = useMemo(() => readBrowserFeatureFlags().night_city_lights, []);
  const seaTwinEnabled = useMemo(() => readBrowserFeatureFlags().sea_twin_beta, []);
  const seaLayersEnabledRef = useRef(seaLayersEnabled);
  const oceanCopy = OCEAN_INTRO_COPY[locale] ?? OCEAN_INTRO_COPY.en;
  const [portApproachOpen, setPortApproachOpen] = useState<boolean>(false);
  const portApproachAutoTriggeredRef = useRef<string | null>(null);

  useEffect(() => {
    if (!oceanIntroEnabled || !route?.destination) return;
    if (voyageProgress >= 0.85 && portApproachAutoTriggeredRef.current !== route.destination.unlocode) {
      portApproachAutoTriggeredRef.current = route.destination.unlocode;
      setPortApproachOpen(true);
    }
  }, [oceanIntroEnabled, route?.destination, voyageProgress]);
  // The regional feed plus every ship reported in the view, anywhere in the world
  const { vessels: liveAisVessels, coverage: viewCoverage } = useViewShips(mapRef.current, feedAisVessels);
  // Fresh reports in the view are live whatever the regional feed is doing
  const liveAisSourceMode =
    feedAisSourceMode !== 'LOCAL NMEA' && feedAisSourceMode !== 'YEREL NMEA' && liveAisVessels.some((v) => v.freshness === 'live')
      ? 'CANLI AIS'
      : feedAisSourceMode;
  const liveAisVesselsRef = useRef<LiveAisVesselTarget[]>([]);
  liveAisVesselsRef.current = liveAisVessels;
  globeModeRef.current = effectiveGlobeMode;

  useEffect(() => {
    setLocalGlobeOverride(null);
  }, [globeMode]);

  // Live AIS polling from `/api/v1/traffic/live` (zero static demo vessels when offline)
  useEffect(() => {
    let active = true;
    const syncAis = async () => {
      const payload = await fetchLiveTrafficVessels();
      if (!active) return;
      setFeedAisVessels(payload.vessels);
      setLiveAisSourceMode(payload.source_mode);
      setLiveAisFetchedAt(payload.lastLiveAt ?? payload.fetched_at);
    };
    void syncAis();
    const timer = daemonState.connected ? window.setInterval(() => void syncAis(), 15_000) : null;
    return () => {
      active = false;
      if (timer) window.clearInterval(timer);
    };
  }, [daemonState.connected, daemonState.lastHeartbeatIso]);

  // Keep Zero-Allocation 4D Timeline Buffer synchronized with active sea route (Items 6 & 7)
  useEffect(() => {
    const startMs = Date.UTC(2026, 6, 15, 8, 0, 0);
    const speedKn = Math.max(8, vessel?.serviceSpeedKnots ?? 18);
    const durationMs = Math.max(1_800_000, Math.round((route.totalDistanceNm / speedKn) * 3_600_000));
    timeline4dRef.current.loadRoutePath(
      route.pathCoords,
      startMs,
      durationMs,
      speedKn,
      vessel?.draftMeters ?? 5.4
    );
  }, [route.pathCoords, route.totalDistanceNm, vessel?.serviceSpeedKnots, vessel?.draftMeters]);

  // Single WebGL Context Initialization (MapLibre GL JS v5 — Native Mercator <-> Globe, DPR <= 2.0x)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const midIdx = Math.floor(route.pathCoords.length / 2);
    const initialCenter = route.pathCoords[midIdx] || [12.0, 28.0];

    const host = mountWorldMap(
      el,
      () => ({
        style: buildMaritimeVectorStyle(bridgeLighting, blueprintCadMode),
        center: initialCenter,
        zoom: globeMode ? 2.1 : 4.2,
        pitch: blueprintCadMode ? 0 : globeMode ? 12 : 42,
        bearing: blueprintCadMode || globeMode ? 0 : -8,
        attributionControl: false,
        maxPitch: 68,
      }),
      {
        releaseScene: () => {
          window.cancelAnimationFrame(animTimerRef.current);
          if (instancedPoolRef.current) {
            instancedPoolRef.current.disposeAll();
            instancedPoolRef.current = null;
          }

          if (parsedGlbTemplateRef.current && !parsedGlbTemplateRef.current.userData?.caelusLruManaged) {
            loadedNeonGlbMod?.disposeObject3DRecursive(parsedGlbTemplateRef.current);
          }
          parsedGlbTemplateRef.current = null;

          if (mapSceneRef.current) {
            try {
              const ms: any = mapSceneRef.current;
              if (ms._cameraSync) {
                if (typeof ms._cameraSync.syncCamera === 'function' && mapRef.current) {
                  mapRef.current.off('move', ms._cameraSync.syncCamera);
                }
                ms._cameraSync.dispose?.();
              }
              ms._renderer?.dispose?.();
              ms.dispose?.();
              if (mapRef.current?.getLayer('map_scene_layer')) {
                mapRef.current.removeLayer('map_scene_layer');
              }
            } catch {
              // safe Three.js cleanup
            }
            mapSceneRef.current = null;
          }
          shipGroupRef.current = null;
          mapRef.current = null;
        },
        onPixelRatio: (ratio) => mapSceneRef.current?._renderer?.setPixelRatio?.(ratio),
        onContextRestored: () => setStyleReadyVersion((v) => v + 1),
      }
    );

    const map = host.map;
    if (!map) {
      return () => {
        host.release();
      };
    }

    mapRef.current = map;
    if (import.meta.env.DEV && typeof window !== 'undefined') {
      // Dev-only handle for visual verification scripts (Playwright): never shipped in production builds
      (window as any).__caelusMapSceneRef = mapSceneRef;
    }

    // Items 5, 15, 16, 24, 52, 59: Horizon/Frustum Culling + Collision-Free Labels + Zoom Semantic Hierarchy + IPC Guard
    const recomputeScreenLabelsAndContext = () => {
      if (host.isDisposed() || mapRef.current !== map) return;
      lastInteractionMsRef.current = performance.now();
      const w = el.clientWidth || 1280;
      const h = el.clientHeight || 720;
      const zoom = map.getZoom();
      const camAltM = estimateCameraAltitudeMetersFromZoom(zoom);
      const distMeters = estimateCameraDistanceNmFromZoom(zoom) * 1852;
      const lod = Math.min(
        selectVesselLodTier(estimateCameraDistanceNmFromZoom(zoom)),
        selectGlobeHlodTierMeters(distMeters, seaLayersEnabledRef.current ? HLOD_LOD0_MAX_METERS_SEA_LAYERS : HLOD_LOD0_MAX_METERS)
      ) as VesselLodTier;
      const semTier = semanticLabelTierForZoom(zoom);
      const horizonLimitNm = computeHorizonDistanceNm(camAltM, 24);
      setActiveLodTier(lod);
      setSemanticTier(semTier);

      const center = map.getCenter();
      // Jitter-Free WGS84 RTE + Double-Single ds64 camera ECEF split (sub-mm berth precision)
      const camDs64 = splitEcefToDs64(wgs84ToEcef64(center.lat, center.lng, camAltM));
      if (typeof window !== 'undefined') {
        (window as unknown as Record<string, unknown>).__CAELUS_WGS84_RTE_DS64__ = {
          camHigh: camDs64.high,
          camLow: camDs64.low,
          hlodTier: lod,
        };
      }
      const centerCoord: [number, number] = [center.lng, center.lat];
      const bounds = map.getBounds();
      if (onViewportChangeRef.current) {
        onViewportChangeRef.current({
          center: [Number(center.lng.toFixed(4)), Number(center.lat.toFixed(4))],
          zoom: Number(zoom.toFixed(2)),
          bbox: [
            Number(bounds.getWest().toFixed(3)),
            Number(bounds.getSouth().toFixed(3)),
            Number(bounds.getEast().toFixed(3)),
            Number(bounds.getNorth().toFixed(3)),
          ],
          semanticTier: semTier,
          lodTier: lod,
        });
      }

      const candidates: LabelCandidate[] = [];
      const curRoute = routeRef.current;
      const curVessel = vesselRef.current;

      // Item 24: Validate active vessel 4D state & port hierarchy nodes through IpcFrameGuard
      const pose = timeline4dRef.current.sampleAtProgress(voyageProgressRef.current);
      // Worker-isolated WGS84 -> ECEF ds64 SOA ingestion (zero main-thread stalls)
      const singleSoa = new Float64Array([pose.lon, pose.lat, 0]);
      void ingestVesselSoaToDs64(singleSoa, 1);
      const activeUtcMs =
        Date.UTC(2026, 6, 15, 8, 0, 0) +
        Math.round(
          voyageProgressRef.current *
            (curRoute.totalDistanceNm / Math.max(8, curVessel?.serviceSpeedKnots ?? 18)) *
            3_600_000
        );

      if (curVessel && Number.isFinite(pose.lon) && Number.isFinite(pose.lat)) {
        const vesselImoInt = Number(curVessel.imo.replace(/\D/g, '')) || 0;
        const mmsiInt = Number(String(curVessel.mmsi ?? '271000001').replace(/\D/g, '')) || 271000001;
        const vesselClassId = vesselClassIdFromHullCategory(curVessel.hullType);
        vesselIpcGuardRef.current.ingestBatch(
          [
            {
              caelus_uid: sha256HexSync(`VESSEL:${curVessel.imo}`).slice(0, 32),
              imo: vesselImoInt,
              mmsi: mmsiInt,
              vessel_class_id: vesselClassId,
              valid_time_ms: activeUtcMs,
              system_time_ms: Date.now(),
              h3_res9: 617700169958293503n,
              lat: pose.lat,
              lon: pose.lon,
              sog_kn: Math.max(0, Math.min(80, pose.sogKn || curVessel.serviceSpeedKnots || 16)),
              cog_deg: Math.max(0, Math.min(360, pose.headingDeg)),
              heading_deg: Math.max(0, Math.min(360, pose.headingDeg)),
              draft_m: Math.max(0.5, Math.min(40, curVessel.draftMeters || 5.4)),
              nav_status_id: 0,
              sanction_risk_tier: 0,
              freshness_state: classifyFreshnessState(activeUtcMs, Date.now(), playing4dRef.current),
              glb_asset_hash: sha256HexSync(`GLB:${vesselClassId}`).slice(0, 32),
            },
          ],
          Date.now()
        );
      }

      // Build and validate Port Authority -> Coastal Facility -> Berth Pier hierarchy via IpcFrameGuard
      const rawHierarchyNodes = [curRoute.origin, curRoute.destination].flatMap((p) => {
        const paUid = sha256HexSync(`PA:${p.unlocode}`).slice(0, 32);
        const cfUid = sha256HexSync(`CF:${p.unlocode}`).slice(0, 32);
        const bpUid = sha256HexSync(`BP:${p.unlocode}:PENDING`).slice(0, 32);
        return [
          {
            caelus_uid: paUid,
            parent_uid: null,
            node_type: 'PORT_AUTHORITY',
            un_locode: p.unlocode,
            canonical_name: p.name,
            h3_res9: 617700169958293503n,
            max_draft_m: p.maxDepthMeters ?? 0,
            dem_elevation_m: 2.6,
          },
          {
            caelus_uid: cfUid,
            parent_uid: paUid,
            node_type: 'COASTAL_FACILITY',
            un_locode: `${p.unlocode}-TERM`,
            canonical_name: `${p.name} Terminal`,
            h3_res9: 617700169958293504n,
            max_draft_m: p.maxDepthMeters ?? 0,
            dem_elevation_m: 2.6,
          },
          {
            caelus_uid: bpUid,
            parent_uid: cfUid,
            node_type: 'BERTH_PIER',
            un_locode: `${p.unlocode}-BERTH`,
            // No live source assigns a berth yet, so the node says so instead of naming one.
            canonical_name: `${p.name} · ${BERTH_PENDING_LABEL[locale] ?? BERTH_PENDING_LABEL.en}`,
            h3_res9: 617700169958293505n,
            max_draft_m: p.maxDepthMeters ?? 0,
            dem_elevation_m: 2.6,
          },
        ];
      });
      portIpcGuardRef.current.ingestBatch(rawHierarchyNodes, Date.now());
      const validHierarchy = portIpcGuardRef.current.getLastValidFrame();
      const visibleHierarchy = filterPortHierarchyByZoom(validHierarchy, zoom);

      if (typeof window !== 'undefined') {
        (window as unknown as Record<string, unknown>).__CAELUS_IPC_GUARD__ = {
          vessel: vesselIpcGuardRef.current.getStats(),
          portHierarchy: portIpcGuardRef.current.getStats(),
          visibleHierarchyNodes: visibleHierarchy.length,
          horizonLimitNm: Number(horizonLimitNm.toFixed(1)),
        };
      }

      // Item 5: Frustum + Earth-Horizon culling helper before submitting screen labels
      const withinHorizonAndFrustum = (coord: [number, number]): boolean => {
        if (globeModeRef.current && haversineDistanceNm(centerCoord, coord) > horizonLimitNm * 12) {
          return false;
        }
        const pt = map.project(coord);
        return pt.x >= -60 && pt.x <= w + 60 && pt.y >= -60 && pt.y <= h + 60;
      };

      // Priority 100: Active Vessel Label with Hairline Leader Line
      if (
        curVessel &&
        Number.isFinite(pose.lon) &&
        Number.isFinite(pose.lat) &&
        withinHorizonAndFrustum([pose.lon, pose.lat])
      ) {
        const pt = map.project([pose.lon, pose.lat]);
        candidates.push({
          id: `vessel:${curVessel.imo}`,
          text: `${curVessel.name} · ${pose.sogKn.toFixed(1)} kn`,
          subtext: `HDG ${Math.round(pose.headingDeg).toString().padStart(3, '0')}° · LOD${lod}`,
          anchorX: pt.x,
          anchorY: pt.y,
          widthPx: 162,
          heightPx: 30,
          priority: 100,
          allowLeaderLine: true,
        });
      }

      // Priority 95: CPA / TCPA Callout Badges (Item 59)
      for (const callout of cpaCalloutsRef.current) {
        if (!withinHorizonAndFrustum(callout.coord)) continue;
        const pt = map.project(callout.coord);
        candidates.push({
          id: `cpa:${callout.id}`,
          text: callout.text,
          subtext:
            (typeof document !== 'undefined' ? document.documentElement.lang : '').startsWith('en')
              ? 'CPA / TCPA ALERT'
              : (typeof document !== 'undefined' ? document.documentElement.lang : '').startsWith('el')
                ? 'ΕΙΔΟΠΟΙΗΣΗ CPA / TCPA'
                : (typeof document !== 'undefined' ? document.documentElement.lang : '').startsWith('fr')
                  ? 'ALERTE CPA / TCPA'
                  : 'CPA / TCPA UYARI',
          anchorX: pt.x,
          anchorY: pt.y,
          widthPx: 152,
          heightPx: 28,
          priority: 95,
          allowLeaderLine: true,
        });
      }

      // Priority 90: Active Origin & Destination Ports (Zoom-based Port Authority -> Coastal Facility -> Berth Pier)
      const activeHtmlLang = (typeof document !== 'undefined' ? document.documentElement.lang : 'en').toLowerCase();
      const roleOriginLabel = activeHtmlLang.startsWith('en')
        ? 'ORIGIN'
        : activeHtmlLang.startsWith('el')
          ? 'ΑΦΕΤΗΡΙΑ'
          : activeHtmlLang.startsWith('fr')
            ? 'DÉPART'
            : 'KALKIŞ';
      const roleDestLabel = activeHtmlLang.startsWith('en')
        ? 'DEST'
        : activeHtmlLang.startsWith('el')
          ? 'ΠΡΟΟΡΙΣΜΟΣ'
          : activeHtmlLang.startsWith('fr')
            ? 'ARRIVÉE'
            : 'VARIŞ';
      for (const { port, role } of [
        { port: curRoute.origin, role: roleOriginLabel },
        { port: curRoute.destination, role: roleDestLabel },
      ]) {
        if (!withinHorizonAndFrustum([port.lon, port.lat])) continue;
        const matchingNodes = visibleHierarchy.filter((n) => n.un_locode.startsWith(port.unlocode));
        const deepestNode = matchingNodes[matchingNodes.length - 1];
        const pt = map.project([port.lon, port.lat]);
        candidates.push({
          id: `port:${port.unlocode}`,
          text: `${port.unlocode} · ${deepestNode?.canonical_name ?? port.name}`,
          subtext: `${role} · ${(deepestNode?.node_type ?? semTier).replace('_', ' ')}`,
          anchorX: pt.x,
          anchorY: pt.y,
          widthPx: 166,
          heightPx: 28,
          priority: 90,
          allowLeaderLine: true,
        });
      }

      // Priority 40: Semantic Hydrographic / Basin Reference Labels (filtered by zoom + frustum)
      for (const lbl of GLOBAL_MARITIME_LABELS) {
        if (zoom < 3.5 && lbl.kind === 'strait') continue;
        if (zoom > 7.5 && lbl.kind === 'ocean') continue;
        if (!withinHorizonAndFrustum(lbl.coord)) continue;
        const pt = map.project(lbl.coord);
        candidates.push({
          id: `sea:${lbl.label}`,
          text: lbl.label,
          anchorX: pt.x,
          anchorY: pt.y,
          widthPx: Math.min(148, lbl.label.length * 7 + 16),
          heightPx: 18,
          priority: lbl.kind === 'strait' ? 55 : 35,
          allowLeaderLine: false,
        });
      }

      setPlacedLabels(labelCullerRef.current.placeLabels(candidates, w, h));

      loadedNeonGlbMod?.neonGlbManager.updateTelemetry({
        activeLodCounts: {
          tier0: lod === 0 ? 1 : 0,
          tier1: lod === 1 ? 1 : 0,
          tier2: lod === 2 ? 1 : 0,
        },
        idleThrottled: false,
      });
    };

    map.on('style.load', () => {
      if (host.isDisposed()) return;
      styleReadyRef.current = true;
      setStyleReadyVersion((v) => v + 1);
      try {
        map.setProjection({ type: globeModeRef.current ? 'globe' : 'mercator' } as any);
        if (globeModeRef.current && typeof (map as any).setSky === 'function') {
          (map as any).setSky({
            'sky-color': '#E2ECF5',
            'sky-horizon-blend': 0.35,
            'horizon-color': '#F8FAFC',
            'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.78, 5, 0.38, 7, 0],
          });
        }
      } catch {
        // projection fallback
      }

      const loadGeoJsonFallback = () => {
        scheduleIdleSlice(() => {
          if (host.isDisposed() || mapRef.current !== map) return;
          try {
            (map.getSource('caelus-land') as maplibregl.GeoJSONSource | undefined)?.setData(
              BASE_LAND_GEOJSON_URL
            );
          } catch {
            // style closing safely
          }
          scheduleIdleSlice(() => {
            if (host.isDisposed() || mapRef.current !== map) return;
            try {
              (map.getSource('caelus-coastline') as maplibregl.GeoJSONSource | undefined)?.setData(
                BASE_COASTLINE_GEOJSON_URL
              );
            } catch {
              // style closing safely
            }
          }, 160);
        }, 60);
      };

      detectLocalPmtilesArchive().then((desc) => {
        if (host.isDisposed() || mapRef.current !== map) return;
        if (!desc.available || !desc.pmtilesUrl) {
          loadGeoJsonFallback();
          return;
        }
        setPmtilesReady(true);
        try {
          if (!map.getSource('caelus-pmtiles-basemap')) {
            map.addSource('caelus-pmtiles-basemap', {
              type: 'vector',
              url: desc.pmtilesUrl,
            });
          }
          const pal = ECDIS_BRIDGE_PALETTES[bridgeLighting];
          const beforeId = map.getLayer('navigation-graticule') ? 'navigation-graticule' : undefined;
          if (!map.getLayer('pmtiles-land-fill')) {
            map.addLayer(
              {
                id: 'pmtiles-land-fill',
                type: 'fill',
                source: 'caelus-pmtiles-basemap',
                'source-layer': 'land',
                paint: {
                  'fill-color': blueprintCadMode ? '#111E33' : pal.landFill,
                  'fill-opacity': 0.96,
                },
              },
              beforeId
            );
          }
          if (!map.getLayer('pmtiles-eca-fill')) {
            map.addLayer(
              {
                id: 'pmtiles-eca-fill',
                type: 'line',
                source: 'caelus-pmtiles-basemap',
                'source-layer': 'eca_zones',
                paint: {
                  'line-color': pal.coastGlow,
                  'line-width': 1.1,
                  'line-dasharray': [4, 3],
                  'line-opacity': 0.45,
                },
              },
              beforeId
            );
          }
          if (!map.getLayer('pmtiles-coastline-crisp')) {
            map.addLayer(
              {
                id: 'pmtiles-coastline-crisp',
                type: 'line',
                source: 'caelus-pmtiles-basemap',
                'source-layer': 'coastline',
                paint: {
                  'line-color': pal.coastLine,
                  'line-width': ['interpolate', ['linear'], ['zoom'], 0, 0.7, 5, 1.3, 8, 1.8],
                  'line-opacity': 0.92,
                },
              },
              beforeId
            );
          }
          if (!map.getLayer('pmtiles-chokepoints-line')) {
            map.addLayer(
              {
                id: 'pmtiles-chokepoints-line',
                type: 'line',
                source: 'caelus-pmtiles-basemap',
                'source-layer': 'chokepoints',
                paint: {
                  'line-color': '#38BDF8',
                  'line-width': 1.5,
                  'line-opacity': 0.65,
                },
              },
              beforeId
            );
          }
        } catch {
          // PMTiles setup failed — activate GeoJSON ne_50m_land & ne_50m_coastline fallback
          loadGeoJsonFallback();
        }
      });

      // Item 11: Defer single vector icon atlas upload to an idle slice after initial map paint
      scheduleIdleSlice(() => {
        if (host.isDisposed() || mapRef.current !== map) return;
        registerSingleMaritimeIconAtlas(map).then((loaded) => {
          if (host.isDisposed() || mapRef.current !== map) return;
          atlasReadyRef.current = loaded;
          if (loaded) {
            map.triggerRepaint();
          }
        });
      }, 220);

      recomputeScreenLabelsAndContext();
    });

    map.on('move', recomputeScreenLabelsAndContext);
    map.on('zoom', recomputeScreenLabelsAndContext);
    recomputeScreenLabelsRef.current = recomputeScreenLabelsAndContext;

    // Click handler for ports, vessels & route bending + Item 58 Spatial-Aware Context Lock
    const handlePortClick = (ev: maplibregl.MapLayerMouseEvent) => {
      lastInteractionMsRef.current = performance.now();
      const feat = ev.features?.[0];
      const code = feat?.properties?.unlocode;
      if (code) {
        const found = VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === code);
        if (found) {
          onSelectPortRef.current?.(found);
          onLockEntityRef.current?.({
            kind: map.getZoom() >= 11.5 ? 'BERTH_PIER' : map.getZoom() >= 8.0 ? 'COASTAL_FACILITY' : 'PORT_AUTHORITY',
            uidHex: sha256HexSync(`PA:${found.unlocode}`).slice(0, 16).toUpperCase(),
            code: found.unlocode,
            label: `${found.unlocode} · ${found.name}`,
            subtreeNodes: [
              `COUNTRY:${found.unlocode.slice(0, 2)}`,
              `PORT_AUTHORITY:${found.unlocode}`,
              `COASTAL_FACILITY:${found.unlocode}-TERM`,
              `BERTH_PIER:${found.unlocode}-BERTH`,
            ],
          });
        }
      }
    };
    map.on('click', 'global-maritime-ports-circle', handlePortClick);
    map.on('click', 'ports-atlas-symbol', handlePortClick);

    const handleVesselClick = () => {
      lastInteractionMsRef.current = performance.now();
      const v = vesselRef.current;
      if (!v) return;
      onLockEntityRef.current?.({
        kind: 'VESSEL',
        uidHex: sha256HexSync(`VESSEL:${v.imo}`).slice(0, 16).toUpperCase(),
        code: `IMO ${v.imo}`,
        label: `${v.name} (IMO ${v.imo})`,
        subtreeNodes: [
          `VESSEL:IMO_${v.imo}`,
          `CORRIDOR:${routeRef.current.origin.unlocode}-${routeRef.current.destination.unlocode}`,
          `ORIGIN:${routeRef.current.origin.unlocode}`,
          `DESTINATION:${routeRef.current.destination.unlocode}`,
        ],
      });
    };
    map.on('click', 'active-vessel-cursor-circle', handleVesselClick);
    map.on('click', 'active-vessel-atlas-symbol', handleVesselClick);

    const handleLiveAisClick = (ev: maplibregl.MapLayerMouseEvent) => {
      lastInteractionMsRef.current = performance.now();
      const props = ev.features?.[0]?.properties;
      const imo = String(props?.imo ?? '');
      const mmsi = String(props?.mmsi ?? '');
      const hit = liveAisVesselsRef.current.find(
        (v) => (imo && v.imo === imo) || (mmsi && v.mmsi === mmsi)
      );
      if (hit) {
        setSelectedAisVessel(hit);
      }
    };
    map.on('click', 'live-ais-vessel-circle', handleLiveAisClick);
    map.on('click', 'live-ais-vessel-symbol', handleLiveAisClick);

    map.on('click', 'active-sea-route-base', (ev) => {
      if (onUpdateViaPointsRef.current) {
        const clicked: [number, number] = [
          Number(ev.lngLat.lng.toFixed(4)),
          Number(ev.lngLat.lat.toFixed(4)),
        ];
        onUpdateViaPointsRef.current([...routeRef.current.viaPoints, clicked]);
      }
    });

    map.on('mousedown', 'route-bend-handles-circle', (ev) => {
      const feat = ev.features?.[0];
      if (!feat || !onUpdateViaPointsRef.current) return;
      ev.preventDefault();
      map.dragPan.disable();
      const isVirtual = Boolean(feat.properties?.isVirtual);
      const idx = Number(feat.properties?.idx ?? 0);
      if (isVirtual) {
        const coord: [number, number] = [
          Number(ev.lngLat.lng.toFixed(4)),
          Number(ev.lngLat.lat.toFixed(4)),
        ];
        onUpdateViaPointsRef.current([coord]);
        draggingViaIdxRef.current = 0;
      } else {
        draggingViaIdxRef.current = idx;
      }
    });

    const onMouseMove = (ev: maplibregl.MapMouseEvent) => {
      if (draggingViaIdxRef.current === null || !onUpdateViaPointsRef.current) return;
      const idx = draggingViaIdxRef.current;
      const next = [...routeRef.current.viaPoints];
      next[idx] = [Number(ev.lngLat.lng.toFixed(4)), Number(ev.lngLat.lat.toFixed(4))];
      onUpdateViaPointsRef.current(next);
    };

    const onMouseUp = () => {
      if (draggingViaIdxRef.current !== null) {
        draggingViaIdxRef.current = null;
        map.dragPan.enable();
      }
    };

    map.on('mousemove', onMouseMove);
    map.on('mouseup', onMouseUp);

    // Item 55: High-Res Executive Briefing Export Handler (PNG & PDF with Scale Bar, North Arrow, UTC & Legend)
    const renderExecutiveBriefingPngDataUrl = async (): Promise<string | null> => {
      const m = mapRef.current;
      if (!m) return null;
      return new Promise<string | null>((resolve) => {
        m.once('render', () => {
          try {
            const srcCanvas = m.getCanvas();
            const out = document.createElement('canvas');
            out.width = srcCanvas.width;
            out.height = srcCanvas.height;
            const ctx = out.getContext('2d');
            if (!ctx) {
              resolve(null);
              return;
            }
            ctx.drawImage(srcCanvas, 0, 0);

            // Swiss Cartography Executive Title Plate (White Frosted + 1px Hairline Border)
            const pad = 24;
            ctx.fillStyle = 'rgba(255,255,255,0.94)';
            ctx.fillRect(pad, pad, 440, 72);
            ctx.strokeStyle = '#E2E8F0';
            ctx.lineWidth = 2;
            ctx.strokeRect(pad, pad, 440, 72);

            ctx.fillStyle = '#0F172A';
            ctx.font = '700 18px "CAELUS Sans", sans-serif';
            ctx.fillText(
              `CAELUS OS · ${routeRef.current.origin.unlocode} → ${routeRef.current.destination.unlocode}`,
              pad + 14,
              pad + 28
            );
            ctx.fillStyle = '#475569';
            ctx.font = '600 13px "CAELUS Mono", monospace';
            const vesselLabel = vesselRef.current ? `IMO ${vesselRef.current.imo} · ` : '';
            ctx.fillText(
              `${vesselLabel}${routeRef.current.totalDistanceNm.toFixed(1)} NM · ${new Date().toISOString().replace('T', ' ').slice(0, 19)} UTC`,
              pad + 14,
              pad + 54
            );

            // North Arrow (Top-Right)
            const nx = out.width - 52;
            const ny = 58;
            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.arc(nx, ny, 24, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#0F172A';
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.fillStyle = '#0F172A';
            ctx.beginPath();
            ctx.moveTo(nx, ny - 15);
            ctx.lineTo(nx + 7, ny + 10);
            ctx.lineTo(nx, ny + 4);
            ctx.closePath();
            ctx.fill();
            ctx.font = '700 11px "CAELUS Mono", monospace';
            ctx.fillText('N', nx - 4, ny + 20);

            // Cartographic Legend Plate (Bottom-Left)
            const lgX = pad;
            const lgY = out.height - 134;
            ctx.fillStyle = 'rgba(255,255,255,0.94)';
            ctx.fillRect(lgX, lgY, 248, 110);
            ctx.strokeStyle = '#E2E8F0';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(lgX, lgY, 248, 110);

            ctx.fillStyle = '#0F172A';
            ctx.font = '700 11px "CAELUS Sans", sans-serif';
            ctx.fillText(locale === 'tr' ? 'LEJANT' : 'LEGEND', lgX + 12, lgY + 20);

            const legendItems: Array<{ color: string; label: string }> =
              locale === 'tr'
                ? [
                    { color: '#0369A1', label: 'Aktif Deniz Rotası & Gemi' },
                    { color: '#047857', label: 'Emniyetli Koridor / Yeşil Liman' },
                    { color: '#B45309', label: 'UKC / Demirleme Dikkat Bölgesi' },
                    { color: '#B91C1C', label: 'Kısıtlı Bölge / CPA Uyarı Vektörü' },
                  ]
                : [
                    { color: '#0369A1', label: 'Active Sea Route & Vessel' },
                    { color: '#047857', label: 'Safe Corridor / Green Port' },
                    { color: '#B45309', label: 'UKC / Anchorage Caution Zone' },
                    { color: '#B91C1C', label: 'Restricted Area / CPA Alert Vector' },
                  ];
            legendItems.forEach((item, idx) => {
              const rowY = lgY + 38 + idx * 18;
              ctx.fillStyle = item.color;
              ctx.fillRect(lgX + 12, rowY - 8, 14, 8);
              ctx.fillStyle = '#475569';
              ctx.font = '600 11px "CAELUS Sans", sans-serif';
              ctx.fillText(item.label, lgX + 34, rowY);
            });

            // Cartographic Scale Bar (Bottom-Right)
            const sbX = out.width - 210;
            const sbY = out.height - 40;
            ctx.fillStyle = 'rgba(255,255,255,0.92)';
            ctx.fillRect(sbX - 10, sbY - 22, 196, 36);
            ctx.strokeStyle = '#E2E8F0';
            ctx.strokeRect(sbX - 10, sbY - 22, 196, 36);
            ctx.fillStyle = '#0F172A';
            ctx.fillRect(sbX, sbY, 120, 4);
            ctx.font = '600 12px "CAELUS Mono", monospace';
            const approxNm = Math.max(0.5, Number((48 / Math.pow(2, Math.max(0, m.getZoom() - 5))).toFixed(1)));
            ctx.fillText(`0        ${approxNm} NM`, sbX, sbY - 6);

            resolve(out.toDataURL('image/png'));
          } catch {
            resolve(null);
          }
        });
        m.triggerRepaint();
      });
    };

    const renderExecutiveBriefingPdfBytes = async (): Promise<Uint8Array | null> => {
      const pngDataUrl = await renderExecutiveBriefingPngDataUrl();
      if (!pngDataUrl) return null;
      try {
        const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
        const pdfDoc = await PDFDocument.create();
        const page = pdfDoc.addPage([842, 595]); // A4 Landscape
        const base64 = pngDataUrl.split(',')[1];
        const binStr = atob(base64);
        const pngBytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) pngBytes[i] = binStr.charCodeAt(i);
        const pngImg = await pdfDoc.embedPng(pngBytes);
        const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
        const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

        page.drawRectangle({ x: 0, y: 0, width: 842, height: 595, color: rgb(1, 1, 1) });
        page.drawText(
          `CAELUS OS EXECUTIVE BRIEFING — ${routeRef.current.origin.unlocode} -> ${routeRef.current.destination.unlocode}`,
          { x: 28, y: 560, size: 13, font: fontBold, color: rgb(0.06, 0.09, 0.16) }
        );
        page.drawText(
          `DIST: ${routeRef.current.totalDistanceNm.toFixed(1)} NM | UTC: ${new Date().toISOString().slice(0, 19)}Z | MIN DEPTH: ${metresOrUnknown(routeRef.current.minChannelDepthMeters)}`,
          { x: 28, y: 544, size: 9.5, font: fontMono, color: rgb(0.28, 0.33, 0.41) }
        );
        const dims = pngImg.scaleToFit(786, 496);
        page.drawImage(pngImg, {
          x: 28,
          y: 34,
          width: dims.width,
          height: dims.height,
        });
        return await pdfDoc.save();
      } catch {
        return null;
      }
    };

    if (onRegisterExportHandler) {
      onRegisterExportHandler(renderExecutiveBriefingPngDataUrl);
    }
    if (onRegisterBriefingExporter) {
      onRegisterBriefingExporter({
        exportPng: renderExecutiveBriefingPngDataUrl,
        exportPdf: renderExecutiveBriefingPdfBytes,
      });
    }

    return () => {
      styleReadyRef.current = false;
      recomputeScreenLabelsRef.current = null;
      map.off('move', recomputeScreenLabelsAndContext);
      map.off('zoom', recomputeScreenLabelsAndContext);
      map.off('mousemove', onMouseMove);
      map.off('mouseup', onMouseUp);
      if (onRegisterExportHandler) onRegisterExportHandler(null);
      if (onRegisterBriefingExporter) onRegisterBriefingExporter(null);
      host.release();
    };
  }, []);

  // Blueprint Orthographic Mode & Lighting Palette Sync (day/dusk/night synced with LIGHTING_THEMES)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const pal = ECDIS_BRIDGE_PALETTES[bridgeLighting];
    const theme = LIGHTING_THEMES[bridgeLighting];
    const isCad = blueprintCadMode;
    const isDay = bridgeLighting === 'day' && !isCad;
    const routeHex = isDay ? '#0369A1' : rgbTupleToHex(pal.routeRgb);
    const seaColor = isCad ? '#0B1528' : theme.mapSea;
    const landColor = isCad ? '#111E33' : theme.mapLand;
    const coastColor = isCad ? pal.coastLine : theme.mapCoast;
    try {
      map.setPaintProperty('abyssal-sea-bg', 'background-color', seaColor);
      map.setPaintProperty('coastal-shelf-bathymetry', 'line-color', isCad ? '#1E3A5F' : isDay ? '#CBD5E1' : pal.coastGlow);
      map.setPaintProperty('continental-land-fill', 'fill-color', landColor);
      map.setPaintProperty('coastline-crisp', 'line-color', coastColor);
      if (map.getLayer('pmtiles-land-fill')) {
        map.setPaintProperty('pmtiles-land-fill', 'fill-color', landColor);
      }
      if (map.getLayer('pmtiles-coastline-crisp')) {
        map.setPaintProperty('pmtiles-coastline-crisp', 'line-color', coastColor);
      }
      if (map.getLayer('pmtiles-eca-fill')) {
        map.setPaintProperty('pmtiles-eca-fill', 'line-color', isCad ? '#1E3A5F' : isDay ? '#64748B' : pal.coastGlow);
      }
      map.setPaintProperty('navigation-graticule', 'line-color', isDay ? '#94A3B8' : '#1E3A5F');
      map.setPaintProperty('wind-wave-flow-streaks', 'line-color', isDay ? '#1E3A5F' : '#93C5FD');
      map.setPaintProperty('active-sea-route-base', 'line-color', routeHex);
      map.setPaintProperty('active-sea-route-progress', 'line-color', isDay ? '#0F172A' : '#F1F5F9');
      if (blueprintCadMode) {
        map.easeTo({ pitch: 0, bearing: 0, duration: 420 });
      }
    } catch {
      // style loading
    }
  }, [bridgeLighting, blueprintCadMode, styleReadyVersion]);

  // Single-Context MapLibre v5 Projection Switch: Mercator <-> Native 3D Globe
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const applyProjection = () => {
      try {
        map.setProjection({ type: effectiveGlobeMode ? 'globe' : 'mercator' } as any);
        const midIdx = Math.floor(routeRef.current.pathCoords.length / 2);
        const center = routeRef.current.pathCoords[midIdx] || [18.0, 26.0];
        if (effectiveGlobeMode) {
          map.easeTo({
            center,
            zoom: 1.55,
            pitch: 10,
            bearing: 0,
            duration: 650,
          });
        } else if (routeRef.current.pathCoords.length >= 2) {
          const bounds = new maplibregl.LngLatBounds(
            routeRef.current.pathCoords[0],
            routeRef.current.pathCoords[0]
          );
          for (const pt of routeRef.current.pathCoords) bounds.extend(pt);
          map.fitBounds(bounds, {
            padding: { top: 82, bottom: 112, left: 96, right: 82 },
            pitch: blueprintCadMode ? 0 : 42,
            bearing: blueprintCadMode ? 0 : -8,
            duration: 650,
            maxZoom: 10.2,
          });
        }
      } catch {
        // safe transition
      }
    };

    if (styleReadyRef.current || map.isStyleLoaded()) {
      applyProjection();
    } else {
      map.once('style.load', applyProjection);
    }
  }, [effectiveGlobeMode, blueprintCadMode, styleReadyVersion]);

  // MapLibre v5 Layer Mode Switcher (Vector PMTiles / Satellite Relief / ECDIS OpenSeaMap) + Strait TSS Toggle
  useEffect(() => {
    const map = mapRef.current;
    if (!map || (!styleReadyRef.current && !map.isStyleLoaded())) return;
    try {
      const theme = LIGHTING_THEMES[bridgeLighting];
      const seaColor =
        baseLayerMode === 'satellite'
          ? '#031324'
          : baseLayerMode === 'ecdis_openseamap'
            ? '#CBE3F4'
            : theme.mapSea;
      const landColor =
        baseLayerMode === 'satellite'
          ? '#1A2B1F'
          : baseLayerMode === 'ecdis_openseamap'
            ? '#EFE9CF'
            : theme.mapLand;
      const coastColor =
        baseLayerMode === 'satellite'
          ? '#6EE7B7'
          : baseLayerMode === 'ecdis_openseamap'
            ? '#00205B'
            : theme.mapCoast;
      if (map.getLayer('abyssal-sea-bg')) {
        map.setPaintProperty('abyssal-sea-bg', 'background-color', seaColor);
      }
      if (map.getLayer('continental-land-fill')) {
        map.setPaintProperty('continental-land-fill', 'fill-color', landColor);
      }
      if (map.getLayer('pmtiles-land-fill')) {
        map.setPaintProperty('pmtiles-land-fill', 'fill-color', landColor);
      }
      if (map.getLayer('coastline-crisp')) {
        map.setPaintProperty('coastline-crisp', 'line-color', coastColor);
      }
      if (map.getLayer('pmtiles-coastline-crisp')) {
        map.setPaintProperty('pmtiles-coastline-crisp', 'line-color', coastColor);
      }
      if (map.getLayer('pmtiles-eca-fill')) {
        map.setLayoutProperty(
          'pmtiles-eca-fill',
          'visibility',
          baseLayerMode === 'ecdis_openseamap' || baseLayerMode === 'vector_pmtiles' ? 'visible' : 'none'
        );
      }
      if (map.getLayer('strait-tss-corridors-line')) {
        map.setLayoutProperty(
          'strait-tss-corridors-line',
          'visibility',
          showTssCorridors ? 'visible' : 'none'
        );
      }
      map.triggerRepaint();
    } catch {
      // style transitioning
    }
  }, [baseLayerMode, showTssCorridors, bridgeLighting, styleReadyVersion]);

  // Synchronize Live AIS Vessel Markers & Heading Velocity Vectors on MapLibre v5
  useEffect(() => {
    const map = mapRef.current;
    if (!map || (!styleReadyRef.current && !map.isStyleLoaded())) return;
    try {
      const pointFeatures: GeoJSON.Feature<GeoJSON.Point>[] = liveAisVessels.map((v) => ({
        type: 'Feature',
        properties: {
          id: v.id,
          imo: v.imo,
          mmsi: v.mmsi,
          name: v.name,
          sog_knots: v.sog_knots,
          heading_deg: v.heading_deg,
          heading_source: v.heading_source ?? 'true_heading',
          source_mode: v.source_mode,
        },
        geometry: { type: 'Point', coordinates: [v.lon, v.lat] },
      }));
      const vectorFeatures: GeoJSON.Feature<GeoJSON.LineString>[] = liveAisVessels
        .filter((v) => v.heading_source !== 'unknown')
        .map((v) => ({
        type: 'Feature',
        properties: { imo: v.imo, sog_knots: v.sog_knots },
        geometry: {
          type: 'LineString',
          coordinates: [
            [v.lon, v.lat],
            computeSpeedVectorEndCoord(v.lon, v.lat, v.heading_deg, v.sog_knots),
          ],
        },
      }));
      (map.getSource('caelus-live-ais-vessels') as maplibregl.GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features: pointFeatures,
      });
      (map.getSource('caelus-live-ais-vectors') as maplibregl.GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features: vectorFeatures,
      });
      map.triggerRepaint();
    } catch {
      // source transitioning
    }
  }, [liveAisVessels, styleReadyVersion]);

  const handleToggleProjection = () => {
    const next = !effectiveGlobeMode;
    setLocalGlobeOverride(next);
    onToggleGlobeProjection?.(next);
  };

  const handleFlyToPreset = (presetId: MaritimeCameraPresetId) => {
    const preset = MARITIME_CAMERA_PRESETS.find((p) => p.id === presetId);
    const map = mapRef.current;
    if (!preset || !map) return;
    setActivePresetId(presetId);
    if (preset.forceGlobe) {
      setLocalGlobeOverride(true);
      onToggleGlobeProjection?.(true);
    } else if (effectiveGlobeMode) {
      setLocalGlobeOverride(false);
      onToggleGlobeProjection?.(false);
    }
    try {
      map.easeTo({
        center: preset.center,
        zoom: preset.zoom,
        pitch: blueprintCadMode ? 0 : preset.pitch,
        bearing: blueprintCadMode ? 0 : preset.bearing,
        duration: 650,
      });
    } catch {
      // safe easeTo guard
    }
  };

  const handleOpenSelectedImoInStudio = (imo: string) => {
    if (onOpenImoInFleetStudio) {
      onOpenImoInFleetStudio(imo);
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('caelus:open-imo-fleet-studio', { detail: { imo } }));
    }
  };

  // Fit bounds when origin/destination changes in Mercator mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map || globeMode || route.pathCoords.length < 2) return;
    const bounds = new maplibregl.LngLatBounds(route.pathCoords[0], route.pathCoords[0]);
    for (const pt of route.pathCoords) bounds.extend(pt);
    try {
      map.fitBounds(bounds, {
        padding: { top: 82, bottom: 112, left: 96, right: 82 },
        pitch: blueprintCadMode ? 0 : 42,
        bearing: blueprintCadMode ? 0 : -8,
        duration: 700,
        maxZoom: 10.2,
      });
    } catch {
      // antimeridian safe
    }
  }, [route.origin.unlocode, route.destination.unlocode, globeMode, blueprintCadMode]);

  // Every selected ship (route vessel OR a live AIS target) gets its own 3D hull model.
  const modelSubject = useMemo<MapModelSubject | null>(() => {
    if (selectedAisVessel) {
      const a = selectedAisVessel;
      const cleanImo = (a.imo || '').replace(/\D/g, '');
      const resolved = cleanImo.length === 7 ? getResolvedVesselByImo(cleanImo) : null;
      const hull = resolved?.hullType || a.vessel_type || '';
      const dims = CLASS_DEFAULT_DIMS[vesselClassIdFromHullCategory(hull)] ?? CLASS_DEFAULT_DIMS[0];
      return {
        key: `ais:${a.mmsi || a.imo || a.id}`,
        imo: cleanImo.length === 7 ? cleanImo : '',
        name: a.name,
        hullType: hull,
        loa: resolved?.loaMeters || dims.loa,
        beam: resolved?.beamMeters || dims.beam,
        draft: resolved?.draftMeters || dims.draft,
        speedKn: a.sog_knots,
        isAis: true,
        vesselLike: resolved,
        ais: { id: a.id, mmsi: a.mmsi, imo: a.imo },
      };
    }
    if (vessel) {
      return {
        key: `route:${vessel.imo}`,
        imo: vessel.imo,
        name: vessel.name,
        hullType: vessel.hullType,
        loa: vessel.loaMeters || 120,
        beam: vessel.beamMeters || 20,
        draft: vessel.draftMeters || 5.4,
        speedKn: vessel.serviceSpeedKnots ?? 16,
        isAis: false,
        vesselLike: vessel,
        ais: null,
      };
    }
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selectedAisVessel?.mmsi,
    selectedAisVessel?.imo,
    selectedAisVessel?.id,
    selectedAisVessel?.vessel_type,
    vessel?.imo,
  ]);
  const modelSubjectRef = useRef(modelSubject);
  modelSubjectRef.current = modelSubject;

  const sampleSubjectPose = (): { lon: number; lat: number; headingDeg: number; sogKn: number } => {
    const subj = modelSubjectRef.current;
    if (subj?.isAis && subj.ais) {
      const live =
        liveAisVesselsRef.current.find(
          (v) =>
            (subj.ais!.mmsi && v.mmsi === subj.ais!.mmsi) ||
            (subj.ais!.imo && v.imo === subj.ais!.imo) ||
            v.id === subj.ais!.id
        ) ?? null;
      const a = live ?? selectedAisVessel;
      if (a && Number.isFinite(a.lon) && Number.isFinite(a.lat)) {
        const hdg = Number.isFinite(a.heading_deg) && a.heading_deg >= 0 && a.heading_deg < 360 ? a.heading_deg : a.cog_deg;
        return { lon: a.lon, lat: a.lat, headingDeg: Number.isFinite(hdg) ? hdg : 0, sogKn: a.sog_knots };
      }
    }
    const p = timeline4dRef.current.sampleAtProgress(voyageProgressRef.current);
    return { lon: p.lon, lat: p.lat, headingDeg: p.headingDeg, sogKn: p.sogKn };
  };

  // Live sea state at the selected ship (Open-Meteo, refreshed every 20 minutes). Its waves drive the
  // model's roll, pitch and heave; with no answer the hull stays level instead of moving to a made-up sea.
  const mapSeaRef = useRef<{ subjectKey: string; sample: SeaStateSample } | null>(null);
  const [mapSeaVersion, setMapSeaVersion] = useState(0);
  useEffect(() => {
    mapSeaRef.current = null;
    const key = modelSubject?.key;
    if (!key || typeof window === 'undefined' || /jsdom/i.test(navigator.userAgent || '')) return;
    const ctrl = new AbortController();
    const load = () => {
      const pose = sampleSubjectPose();
      if (!Number.isFinite(pose.lat) || !Number.isFinite(pose.lon)) return;
      void fetchSeaState(pose.lat, pose.lon, ctrl.signal).then((r) => {
        if (ctrl.signal.aborted || modelSubjectRef.current?.key !== key) return;
        mapSeaRef.current = r?.current ? { subjectKey: key, sample: r.current } : null;
        setMapSeaVersion((v) => v + 1);
      });
    };
    load();
    const timer = window.setInterval(load, 20 * 60 * 1000);
    return () => {
      ctrl.abort();
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelSubject?.key]);

  // Decode & cache verified 3D `.glb` ONCE per vessel change (await MeshoptDecoder.ready + KTX2Loader!)
  // ZERO re-fetch or re-parse when scrubbing 4D voyageProgress!
  useEffect(() => {
    let active = true;
    const detachLruManagedChildren = (root: any) => {
      if (!root || typeof root.traverse !== 'function') return;
      const toDetach: Array<{ parent: any; child: any }> = [];
      root.traverse((obj: any) => {
        if (obj !== root && obj?.userData?.caelusLruManaged && obj.parent) {
          toDetach.push({ parent: obj.parent, child: obj });
        }
      });
      for (const { parent, child } of toDetach) {
        parent.remove(child);
      }
    };

    const cleanupGroups = () => {
      if (mapSceneRef.current && shipGroupRef.current) {
        const list = Array.isArray(shipGroupRef.current)
          ? shipGroupRef.current
          : [shipGroupRef.current];
        for (const grp of list) {
          try {
            detachLruManagedChildren(grp);
            mapSceneRef.current.removeObject(grp);
          } catch {
            // safe cleanup
          }
        }
      }
      shipGroupRef.current = null;
      if (instancedPoolRef.current) {
        instancedPoolRef.current.disposeAll();
        instancedPoolRef.current = null;
      }

      if (parsedGlbTemplateRef.current && !parsedGlbTemplateRef.current.userData?.caelusLruManaged) {
        loadedNeonGlbMod?.disposeObject3DRecursive(parsedGlbTemplateRef.current);
      }
      parsedGlbTemplateRef.current = null;
    };

    cleanupGroups();
    setModelLoadStatus(null);
    if (!modelSubject || !mapRef.current) return;
    const subj = modelSubject;
    let detachZoomListener: (() => void) | null = null;
    const loadStartIssueId = latestModelIssueId();
    const subjImoDigits = subj.imo ? String(subj.imo).replace(/\D/g, '') : undefined;
    const publishModelStatus = (state: ModelLoadStatus['state']) => {
      if (!active) return;
      setModelLoadStatus({
        subjectKey: subj.key,
        state,
        reasons: collectModelLoadReasons(loadStartIssueId, subjImoDigits, subj.key),
      });
    };

    let loadedSource: VesselGlbSource | null = null;
    const loadSubjectBytes = async (): Promise<Uint8Array | null> => {
      if (subj.imo) {
        try {
          const { loadImoVesselGlbWithSource } = await import('../three/glbVault');
          const res = await loadImoVesselGlbWithSource(subj.imo, subj.vesselLike);
          const b = res?.bytes ?? null;
          if (b && b.byteLength > 28) {
            loadedSource = res?.source ?? null;
            return b;
          }
          reportModelIssue({
            stage: 'render',
            severity: 'info',
            imo: subjImoDigits,
            subjectKey: subj.key,
            message: 'no vault/class/synthesized GLB for this IMO, trying the class model',
          });
        } catch (err) {
          // fall through to class model
          reportModelIssue({
            stage: 'render',
            imo: subjImoDigits,
            subjectKey: subj.key,
            message: 'IMO model lookup threw, trying the class model',
            error: err,
          });
        }
      }
      const ck = vesselClassKeyFromId(vesselClassIdFromHullCategory(subj.hullType));
      return fetchClassGlbBytes(ck, subj.key);
    };

    loadSubjectBytes().then(async (bytes) => {
      if (!active || !mapRef.current) return;
      const [
        { Creator, MapScene },
        THREE,
        glbMod,
        {
          createWaterlineSelectionRing,
          installMapSceneVesselLights,
          makeHullMaterialsDoubleSided,
        },
      ] = await Promise.all([
        import('@dvt3d/maplibre-three-plugin'),
        import('three'),
        ensureNeonGlbMod(),
        import('../three/vesselMotionAndLights'),
      ]);
      const {
        createSafeSilhouetteFallbackGroup,
        InstancedHullPool,
        neonGlbManager,
        seatVesselAtWaterline,
      } = glbMod;
      if (!active || !mapRef.current) return;

      if (!mapSceneRef.current && (styleReadyRef.current || mapRef.current.isStyleLoaded())) {
        try {
          mapSceneRef.current = new MapScene(mapRef.current as any, {
            enablePostProcessing: false,
            preserveDrawingBuffer: false,
          });
          mapSceneRef.current?._renderer?.setPixelRatio?.(clampDpr());
          // The plugin's scene has no lights: without these every PBR hull renders black
          installMapSceneVesselLights(mapSceneRef.current);
        } catch (err) {
          mapSceneRef.current = null;
          reportModelIssue({
            stage: 'map-scene',
            severity: 'error',
            subjectKey: subj.key,
            message: '3D map layer (WebGL scene) could not be created',
            error: err,
          });
        }
      }
      if (!mapSceneRef.current) {
        // Retried when the map style finishes loading (styleReadyVersion re-runs this effect)
        if (styleReadyRef.current || mapRef.current.isStyleLoaded()) {
          publishModelStatus('failed');
        }
        return;
      }

      const internalRenderer = mapSceneRef.current?._renderer ?? null;
      const classId = vesselClassIdFromHullCategory(subj.hullType);
      const classKey = vesselClassKeyFromId(classId);
      const lruKey = `map:${subj.key}:${classKey}:${bytes?.byteLength ?? 0}`;

      let glbInstance: any;
      let lod1Geo: any = null;
      let lod1Mat: any = null;
      let isLruManagedInstance = false;

      try {
        if (!bytes) throw new Error('no-glb-bytes');
        const cachedEntry = await neonGlbManager.decodeAndCacheGlbBuffer(
          lruKey,
          classKey,
          classId,
          `/assets/models/${classKey}.glb`,
          bytes.slice().buffer,
          internalRenderer
        );
        if (!active || !mapSceneRef.current) return;
        glbInstance = neonGlbManager.instantiateCachedScene(cachedEntry);
        isLruManagedInstance = true;
        lod1Geo = cachedEntry.lod1Geometry;
        lod1Mat = cachedEntry.lod1Material;
      } catch (err) {
        if (!active || !mapSceneRef.current) return;
        if (!(err instanceof Error && err.message === 'no-glb-bytes')) {
          reportModelIssue({
            stage: 'decode',
            subjectKey: subj.key,
            message: `GLB (${bytes?.byteLength ?? 0} bytes) could not be decoded`,
            error: err,
          });
        }
        publishModelStatus('fallback');
        // Item 8: Safe Missing-Model Fallback (lofted naval silhouette, NEVER raw cube)
        glbInstance = createSafeSilhouetteFallbackGroup(
          classKey,
          subj.loa,
          subj.beam,
          subj.draft,
          'FALLBACK SILHOUETTE'
        );
      }

      // Enforce clean single-tier visibility (LOD0 visible, LOD1/LOD2 hidden by default)
      let hasLod0 = false;
      glbInstance.traverse((obj: any) => {
        if (obj.name === 'LOD0' || obj.name.startsWith('LOD0')) hasLod0 = true;
      });
      if (hasLod0) {
        glbInstance.traverse((obj: any) => {
          if (obj.name === 'LOD1' || obj.name === 'LOD2' || obj.name.includes('LOD2')) {
            obj.visible = false;
          }
        });
      }

      seatVesselAtWaterline(glbInstance, subj.loa, subj.draft);
      // Centre the hull footprint on the AIS/route position so the ship sits exactly on its coordinate
      glbInstance.updateMatrixWorld(true);
      const hullBox = new THREE.Box3().setFromObject(glbInstance);
      if (!hullBox.isEmpty()) {
        const hullCenter = hullBox.getCenter(new THREE.Vector3());
        glbInstance.position.x -= hullCenter.x;
        glbInstance.position.z -= hullCenter.z;
      }
      glbInstance.userData = {
        ...glbInstance.userData,
        caelusLruManaged: isLruManagedInstance,
      };
      if (isLruManagedInstance) {
        glbInstance.traverse((obj: any) => {
          obj.userData = {
            ...obj.userData,
            caelusLruManaged: true,
          };
        });
      }
      // Sealed USER_VAULT bow flip is applied through the holder yaw (6-DoF yawFlipRad); brand livery tint here
      const vaultedRec = subj.imo ? fleetVaultStore.getSealedRecordByImo(subj.imo) : null;
      if (vaultedRec) {
        glbInstance.traverse((obj: any) => {
          if (obj.isMesh && obj.name?.includes('FUNNEL') && obj.material?.color && !obj.material.map) {
            obj.material = obj.material.clone();
            obj.material.color.set(vaultedRec.brandColorHex);
          }
        });
      }
      // Item 53: #0369A1 selection marker on the selected 3D .GLB vessel. On the map it is a waterline
      // ring (added below): the inverted-hull outline needs a watertight mesh and showed through
      // hollow class hulls as a solid blue blob. Fleet Studio 360 keeps the inverted-hull outline.
      makeHullMaterialsDoubleSided(glbInstance);
      // Holder rotates/heaves about the waterline centre (roll/pitch/yaw never swing the hull off its position)
      const hullHolder = new THREE.Group();
      hullHolder.name = 'CAELUS_HULL_CENTER_HOLDER';
      // A digital twin carries its radar scanner as its own node: the map turns it (see the radar loop).
      let twinRadar: ThreeObject3D | null = null;
      glbInstance.traverse((obj: ThreeObject3D) => {
        if (!twinRadar && obj.name === 'TWIN_RADAR_SCANNER') twinRadar = obj;
      });
      hullHolder.userData = {
        caelusBaseWaterlineY: 0,
        caelusLruManaged: isLruManagedInstance,
        caelusTwinRadar: twinRadar,
      };
      hullHolder.add(glbInstance);
      parsedGlbTemplateRef.current = hullHolder;

      const pose = sampleSubjectPose();
      const headingRad = ((-pose.headingDeg + 90) * Math.PI) / 180;

      if (wave2Layers.convoyTactical && lod1Geo && lod1Mat) {
        // Item 3: Render all same-class convoy hulls in ONE single InstancedMesh draw call!
        const snap = computeSynchronizedConvoyFormation({
          route: routeRef.current,
          voyageProgress: voyageProgressRef.current,
          leadVessel: vessel,
        });
        const leadPos = snap.members[0]?.position ?? [pose.lon || route.origin.lon, pose.lat || route.origin.lat];
        const pool = new InstancedHullPool(Math.max(16, snap.members.length));
        const instMesh = pool.registerClassPrototype(classKey, lod1Geo.clone(), lod1Mat.clone());
        const upAxis = new THREE.Vector3(0, 1, 0);
        const metersPerDegLat = 111_320;
        const metersPerDegLon = Math.max(10_000, 111_320 * Math.cos((leadPos[1] * Math.PI) / 180));

        pool.updateClassInstances(
          classKey,
          snap.members.map((m) => {
            const dxM = (m.position[0] - leadPos[0]) * metersPerDegLon;
            const dzM = -(m.position[1] - leadPos[1]) * metersPerDegLat;
            const q = new THREE.Quaternion().setFromAxisAngle(
              upAxis,
              ((-m.headingDeg + 90) * Math.PI) / 180
            );
            return {
              position: [dxM, 0, dzM] as [number, number, number],
              quaternion: q,
              scale: 1,
            };
          })
        );
        instancedPoolRef.current = pool;
        // Instance offsets are metres in a Y-up frame: metric scale + Y-up -> Z-up (not raw [1,1,1])
        const convoyScale = computeSubjectVisualScale(mapRef.current?.getZoom?.() ?? 10, leadPos[1], subj.loa);
        const rtcGroup = Creator.createRTCGroup(
          [leadPos[0], leadPos[1], 0],
          [Math.PI / 2, 0, 0],
          [convoyScale, convoyScale, convoyScale]
        );
        rtcGroup.add(instMesh);
        mapSceneRef.current.addObject(rtcGroup);
        shipGroupRef.current = [rtcGroup];
      } else {
        const currentZoom = mapRef.current?.getZoom?.() ?? 10;
        const poseLat = pose.lat || route.origin.lat;
        const visScale = computeSubjectVisualScale(currentZoom, poseLat, subj.loa);
        const rtcGroup = Creator.createRTCGroup(
          [pose.lon || route.origin.lon, pose.lat || route.origin.lat, 0],
          [0, 0, headingRad],
          [visScale, visScale, visScale]
        );
        // Convert Three.js Y-up glTF/TRELLIS vessel to MapLibre Z-up surface frame so the ship sits upright on its keel
        const uprightPivot = new THREE.Group();
        uprightPivot.name = 'CAELUS_ZUP_UPRIGHT_PIVOT';
        uprightPivot.rotation.x = Math.PI / 2;
        uprightPivot.add(hullHolder);
        uprightPivot.add(createWaterlineSelectionRing(subj.loa, subj.beam, '#0369A1'));
        rtcGroup.add(uprightPivot);
        mapSceneRef.current.addObject(rtcGroup);
        shipGroupRef.current = [rtcGroup];
        // Re-fit the hull scale on every zoom change so the selected ship stays visible and seated
        const zoomMap = mapRef.current;
        const onZoomRescale = () => {
          const g = shipGroupRef.current?.[0];
          const m = mapRef.current;
          if (!g || !m) return;
          const latNow = sampleSubjectPose().lat || route.origin.lat;
          const sc = computeSubjectVisualScale(m.getZoom(), latNow, subj.loa);
          g.scale?.set?.(sc, sc, sc);
          m.triggerRepaint();
        };
        zoomMap?.on('zoom', onZoomRescale);
        detachZoomListener = () => zoomMap?.off('zoom', onZoomRescale);
        // Frame camera smoothly onto the newly selected vessel so it is immediately visible
        if ((vaultedRec || subj.isAis) && mapRef.current && currentZoom < 12.2) {
          try {
            mapRef.current.easeTo({
              center: [pose.lon || route.origin.lon, pose.lat || route.origin.lat],
              zoom: 12.8,
              pitch: 56,
              duration: 750,
            });
          } catch {
            // safe during map transition
          }
        }
      }

      neonGlbManager.updateTelemetry(
        {
          activeLodCounts: {
            tier0: activeLodTier === 0 ? 1 : 0,
            tier1: activeLodTier === 1 ? (wave2Layers.convoyTactical ? 4 : 1) : 0,
            tier2: activeLodTier === 2 ? 1 : 0,
          },
        },
        internalRenderer
      );
      mapRef.current?.triggerRepaint();

      // Every selected ship with an IMO gets its OWN photo-matched hull: when only the shared
      // hull-class model (or a local synthesis) was available, forge one from the ship's real photo
      // in the background, seal it into the IMO vault and redraw with it.
      if (subjImoDigits && subjImoDigits.length === 7 && loadedSource !== 'imo_vault') {
        void import('../three/photoMatchedVesselGlb')
          .then(({ forgePhotoMatchedVesselGlb }) =>
            forgePhotoMatchedVesselGlb({
              imo: subjImoDigits,
              vesselName: subj.name,
              photoUrl: subj.vesselLike?.photoUrl ?? null,
              loaMeters: subj.loa,
              beamMeters: subj.beam,
              draftMeters: subj.draft,
              vesselType: subj.vesselLike?.hullType ?? null,
            })
          )
          .then((forged) => {
          if (!forged) {
            reportModelIssue({
              stage: 'render',
              severity: 'info',
              imo: subjImoDigits,
              subjectKey: subj.key,
              message: 'no photo-matched model yet (no verified photo of this ship), keeping the hull-class model',
            });
            return;
          }
          if (active && modelSubjectRef.current?.key === subj.key) {
            setPhotoGlbVersion((v) => v + 1);
          }
        });
      }
    }).catch((err) => {
      // Any unexpected failure while building/placing the hull used to vanish as an unhandled rejection
      reportModelIssue({
        stage: 'render',
        severity: 'error',
        imo: subjImoDigits,
        subjectKey: subj.key,
        message: 'ship model could not be placed on the map',
        error: err,
      });
      publishModelStatus('failed');
    });

    return () => {
      active = false;
      detachZoomListener?.();
      cleanupGroups();
    };
  }, [modelSubject?.key, wave2Layers.convoyTactical, globeMode, styleReadyVersion, photoGlbVersion]);

  // Zero-Allocation 4D SLERP Position & Heading Update + 4D Physical Solar Angle + Orbit-Lock Camera (Items 6, 7, 44, 49)
  useEffect(() => {
    lastInteractionMsRef.current = performance.now();
    const pose = sampleSubjectPose();
    const subj = modelSubjectRef.current;
    const map = mapRef.current;

    // Item 44: Drive MapLibre directional light from 4D UTC timestamp
    if (map && styleReadyRef.current && Number.isFinite(pose.lat) && Number.isFinite(pose.lon)) {
      const speedKn = Math.max(8, vessel?.serviceSpeedKnots ?? 18);
      const activeUtcMs =
        Date.UTC(2026, 6, 15, 8, 0, 0) +
        Math.round(voyageProgress * (route.totalDistanceNm / speedKn) * 3_600_000);
      const solar = computePhysicalSolarAngleCore(activeUtcMs, pose.lat, pose.lon);
      try {
        map.setLight({
          anchor: 'viewport',
          color: solar.nightFactor > 0.7 ? '#94A3B8' : '#FFFFFF',
          intensity: Number((0.18 + (1 - solar.nightFactor) * 0.45).toFixed(2)),
          position: [1.5, solar.azimuthDeg, Math.max(12, 90 - Math.max(0, solar.elevationDeg))],
        });
      } catch {
        // style transitioning
      }
    }

    if (orbitLock && map && Number.isFinite(pose.lon) && Number.isFinite(pose.lat)) {
      try {
        map.easeTo({
          center: [pose.lon, pose.lat],
          bearing: blueprintCadMode ? 0 : pose.headingDeg,
          duration: 160,
        });
      } catch {
        // safe
      }
    }

    // Update placed 3D RTC group transform in-place if single vessel (ZERO re-parse!)
    if (
      !wave2Layers.convoyTactical &&
      shipGroupRef.current &&
      shipGroupRef.current.length === 1 &&
      mapSceneRef.current &&
      parsedGlbTemplateRef.current
    ) {
      const grp = shipGroupRef.current[0];
      // createRTCGroup returns a plain THREE.Group (no setPosition): move it via its world position,
      // so the route ship follows 4D scrubbing and a selected AIS ship follows its live reports
      try {
        moveRtcGroupTo(grp, pose.lon, pose.lat);
      } catch {
        // noop
      }
      if (grp?.rotation) {
        const vaultedRec = subj?.imo ? fleetVaultStore.getSealedRecordByImo(subj.imo) : null;
        const seaRec = mapSeaRef.current;
        const sea = seaRec && seaRec.subjectKey === subj?.key ? seaRec.sample : null;
        const resolvedWindKn = windSpeedKnots ?? sea?.windKn ?? null;
        const resolvedWindDir = windDirectionDeg ?? sea?.windFromDeg ?? null;
        const derivedHsM =
          sea?.waveHeightM != null && Number.isFinite(sea.waveHeightM) && sea.waveHeightM > 0
            ? Number(sea.waveHeightM.toFixed(2))
            : resolvedWindKn !== null
              ? Number(Math.max(0.25, Math.min(4.5, resolvedWindKn * 0.085)).toFixed(2))
              : 0;
        const sixDof = computeVessel6DoFPhysicsPose({
          timeSec: voyageProgress * 120,
          waveHeightHsMeters: derivedHsM,
          windSpeedKnots: resolvedWindKn ?? 0,
          windDirectionDeg: resolvedWindDir ?? 0,
          vesselHeadingDeg: pose.headingDeg,
          speedKnots: pose.sogKn || subj?.speedKn || 16,
          loaMeters: subj?.loa || 120,
          beamMeters: subj?.beam || 20,
          draftMeters: subj?.draft || 5.4,
          channelDepthMeters: route.minChannelDepthMeters ?? undefined,
          flipBowZ: vaultedRec?.flipBowZ ?? false,
        });
        grp.rotation.z = ((-pose.headingDeg + 90) * Math.PI) / 180;
        const baseWaterlineY =
          typeof parsedGlbTemplateRef.current.userData?.caelusBaseWaterlineY === 'number'
            ? parsedGlbTemplateRef.current.userData.caelusBaseWaterlineY
            : 0;
        // Roll, pitch and heave come from the measured waves at the ship (mapSeaRef); squat from speed.
        const seaMotion: WaveMotion | null =
          sea && sea.waveHeightM != null && sea.wavePeriodS != null && sea.waveFromDeg != null
            ? computeWaveMotion({
                waveHeightM: sea.waveHeightM,
                wavePeriodS: sea.wavePeriodS,
                waveFromDeg: sea.waveFromDeg,
                headingDeg: pose.headingDeg,
                loaMeters: subj?.loa || 120,
                beamMeters: subj?.beam || 20,
                speedKn: pose.sogKn,
              })
            : null;
        const att = seaMotion ? waveMotionAttitude(seaMotion, performance.now() / 1000) : { rollRad: 0, pitchRad: 0, heaveMeters: 0 };
        parsedGlbTemplateRef.current.userData.caelusSeaMotion = seaMotion;
        parsedGlbTemplateRef.current.userData.caelusSquatBaseY = baseWaterlineY - sixDof.squatMeters;
        parsedGlbTemplateRef.current.rotation.x = att.rollRad;
        parsedGlbTemplateRef.current.rotation.z = att.pitchRad;
        parsedGlbTemplateRef.current.rotation.y = sixDof.yawFlipRad;
        parsedGlbTemplateRef.current.position.y = baseWaterlineY - sixDof.squatMeters + att.heaveMeters;
      }
      // Item 4: 3-Tier Distance LOD switching (<2.5 NM full .GLB -> 2.5-12 NM LOD1/mid-zoom -> >12 NM vector atlas icon)
      parsedGlbTemplateRef.current.visible = activeLodTier < 2;
      let hasExplicitLod1 = false;
      parsedGlbTemplateRef.current.traverse((obj: any) => {
        if (obj.name === 'LOD1') hasExplicitLod1 = true;
      });
      parsedGlbTemplateRef.current.traverse((obj: any) => {
        if (obj.name === 'LOD0') obj.visible = activeLodTier === 0 || (activeLodTier === 1 && !hasExplicitLod1);
        if (obj.name === 'LOD1') obj.visible = activeLodTier === 1;
      });
      map?.triggerRepaint();
    }

    // Re-validate VesselState4D IPC frame & refresh leader-line labels on vessel selection / 4D scrub
    recomputeScreenLabelsRef.current?.();
  }, [voyageProgress, modelSubject?.key, liveAisVessels, orbitLock, blueprintCadMode, activeLodTier, wave2Layers.convoyTactical, mapSeaVersion]);

  // Digital twin radar and sea motion: while the selected ship's model is close enough to see
  // (zoom >= 13), turn a twin's scanner at 24 rpm and move the hull with the measured waves,
  // redrawing at most 15 times a second. Nothing runs for other models or when the
  // user asked the system for reduced motion.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof requestAnimationFrame !== 'function') return;
    const reduced =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;
    let raf = 0;
    let last = 0;
    const tick = (nowMs: number) => {
      raf = requestAnimationFrame(tick);
      if (nowMs - last < 66) return;
      const holder = parsedGlbTemplateRef.current;
      const radar = holder?.userData?.caelusTwinRadar as ThreeObject3D | null | undefined;
      const motion = holder?.userData?.caelusSeaMotion as WaveMotion | null | undefined;
      const map = mapRef.current;
      if (!holder || (!radar && !motion) || !map || (typeof document !== 'undefined' && document.hidden)) return;
      if (!holder.visible || (map.getZoom?.() ?? 0) < 13) return;
      last = nowMs;
      if (radar) radar.rotation.y = ((nowMs / 1000) * 2 * Math.PI) / 2.5;
      if (motion) {
        const att = waveMotionAttitude(motion, nowMs / 1000);
        holder.rotation.x = att.rollRad;
        holder.rotation.z = att.pitchRad;
        const baseY = typeof holder.userData.caelusSquatBaseY === 'number' ? holder.userData.caelusSquatBaseY : 0;
        holder.position.y = baseY + att.heaveMeters;
      }
      map.triggerRepaint();
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Synchronize all native MapLibre GeoJSON sources & On-Demand Wind/Wave Particles
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const pushStaticSources = () => {
      const setSourceData = (id: string, fc: GeoJSON.FeatureCollection) => {
        try {
          (map.getSource(id) as maplibregl.GeoJSONSource | undefined)?.setData(fc);
        } catch {
          // source initializing
        }
      };

      const pose = timeline4dRef.current.sampleAtProgress(voyageProgress);
      const shipIdx = Math.min(
        route.pathCoords.length - 1,
        Math.max(0, Math.round(voyageProgress * (route.pathCoords.length - 1)))
      );
      const activeShipCoord: [number, number] =
        Number.isFinite(pose.lon) && Number.isFinite(pose.lat) && timeline4dRef.current.getLength() > 0
          ? [pose.lon, pose.lat]
          : route.pathCoords[shipIdx] || [route.origin.lon, route.origin.lat];

      const loaMeters = vessel?.loaMeters ?? 120;
      const draftMeters = vessel?.draftMeters ?? 5.5;
      const calmSpeedKnots = vessel?.serviceSpeedKnots ?? 20;

      const setVis = (layerId: string, visible: boolean) => {
        try {
          if (map.getLayer(layerId)) {
            map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
          }
        } catch {
          // style transitioning
        }
      };

      // Core frame-1 route & navigation sources (low shader footprint)
      const splitRoute = splitAntimeridianLineString(route.pathCoords);
      setSourceData('caelus-route-base', {
        type: 'FeatureCollection',
        features: splitRoute.map((coords) => ({
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: coords },
        })),
      });

      const progressSlice = route.pathCoords.slice(0, Math.max(2, shipIdx + 1));
      const splitProgress = splitAntimeridianLineString(progressSlice);
      setSourceData('caelus-route-progress', {
        type: 'FeatureCollection',
        features: splitProgress.map((coords) => ({
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: coords },
        })),
      });

      // Defer secondary tactical & 3D extrusion overlays to a later idle slice so MapLibre
      // does not compile fill-extrusion + dashed-line + symbol shader families on frame 1.
      const pushDeferredOverlays = () => {
        // 0. Parametric 3D Port Quays & Ephemeral Spatial Layer
        setSourceData('caelus-port-quays-3d', buildPortQuayFootprintsGeoJson(route));
        setVis('port-quays-3d-extrusion', true);
        const hasEphemeral = Boolean(ephemeralLayerGeoJson && ephemeralLayerGeoJson.features.length > 0);
        setSourceData('caelus-ephemeral', ephemeralLayerGeoJson ?? EMPTY_FC);
        setVis('assistant-ephemeral-fill', hasEphemeral);
        setVis('assistant-ephemeral-line', hasEphemeral);

        // 1. Subsea Infrastructure
        if (wave2Layers.subseaInfra) {
          setSourceData('caelus-subsea', SUBSEA_FC);
          const hits = evaluateSubseaInfrastructureProximity([
            activeShipCoord,
            route.origin.breakwaterExit,
            route.destination.breakwaterExit,
            route.destinationTurningBasin.windDriftVector.toCoord,
          ]).filter((h) => h.alertLevel !== 'safe');
          setSourceData('caelus-subsea-alerts', {
            type: 'FeatureCollection',
            features: hits.map((h) => ({
              type: 'Feature',
              properties: { alertLevel: h.alertLevel, nameTr: h.asset.nameTr },
              geometry: { type: 'Point', coordinates: h.closestPointOnAsset },
            })),
          });
          setVis('subsea-cables-line', true);
          setVis('subsea-alert-beacons', hits.length > 0);
        } else {
          setSourceData('caelus-subsea', EMPTY_FC);
          setSourceData('caelus-subsea-alerts', EMPTY_FC);
          setVis('subsea-cables-line', false);
          setVis('subsea-alert-beacons', false);
        }

        // 4. Turning Basins
        if (wave2Layers.turningBasin) {
          setSourceData('caelus-turning-basins', {
            type: 'FeatureCollection',
            features: [route.originTurningBasin, route.destinationTurningBasin].map((tb) => ({
              type: 'Feature',
              properties: { port: tb.portUnlocode },
              geometry: { type: 'Polygon', coordinates: [tb.polygonRing] },
            })),
          });
          setVis('turning-basins-fill', true);
          setVis('turning-basins-line', true);
        } else {
          setSourceData('caelus-turning-basins', EMPTY_FC);
          setVis('turning-basins-fill', false);
          setVis('turning-basins-line', false);
        }

        // 5. GNSS Spoofing / Jamming 3D Restricted Corridor Volumes
        if (wave2Layers.spoofingAnomaly) {
          setSourceData('caelus-spoofing', {
            type: 'FeatureCollection',
            features: GLOBAL_GNSS_JAMMING_ZONES.map((z) => ({
              type: 'Feature',
              properties: { id: z.id, severity: z.severity },
              geometry: { type: 'Polygon', coordinates: [z.polygonRing] },
            })),
          });
          setVis('spoofing-jamming-volume', true);
          setVis('spoofing-jamming-line', true);
        } else {
          setSourceData('caelus-spoofing', EMPTY_FC);
          setVis('spoofing-jamming-volume', false);
          setVis('spoofing-jamming-line', false);
        }

        // 6. Anchorage Congestion Zones
        if (wave2Layers.anchorageHeat) {
          const zones = evaluateAnchorageCongestionZones(route.origin, route.destination);
          setSourceData('caelus-anchorage', {
            type: 'FeatureCollection',
            features: zones.map((z: any) => ({
              type: 'Feature',
              properties: { radiusPx: Math.min(18, Math.max(6, Math.round((z.congestionIndex ?? 0.5) * 16))) },
              geometry: { type: 'Point', coordinates: z.coord },
            })),
          });
          setVis('anchorage-zones-circle', zones.length > 0);
        } else {
          setSourceData('caelus-anchorage', EMPTY_FC);
          setVis('anchorage-zones-circle', false);
        }

        // 7. Green Corridor Ports
        if (wave2Layers.greenCorridor) {
          setSourceData('caelus-green-ports', {
            type: 'FeatureCollection',
            features: GLOBAL_GREEN_CORRIDOR_PORTS.map((gp) => ({
              type: 'Feature',
              properties: { unlocode: gp.unlocode },
              geometry: { type: 'Point', coordinates: gp.coord },
            })),
          });
          setVis('green-corridor-ports', true);
        } else {
          setSourceData('caelus-green-ports', EMPTY_FC);
          setVis('green-corridor-ports', false);
        }
      };

      // 3. Bathymetry / UKC Shoaling Warning Segments + ISO 15016
      const shoalFeatures: GeoJSON.Feature<GeoJSON.LineString>[] = [];
      const ukcAudit = wave2Layers.bathymetryUkc
        ? evaluateBathymetryUkcCrossSection({
            route,
            vesselDraftMeters: draftMeters,
            speedKnots: calmSpeedKnots,
          })
        : null;
      const bathy = ukcAudit ? ukcAudit.samples : route.bathymetryProfile;
      for (let i = 0; i < bathy.length - 1; i++) {
        const s0: any = bathy[i];
        const s1: any = bathy[i + 1];
        const risk0 = s0.shoalingRisk ?? s0.riskLevel ?? 'safe';
        const risk1 = s1.shoalingRisk ?? s1.riskLevel ?? 'safe';
        if (risk0 !== 'safe' || risk1 !== 'safe') {
          const c0 = s0.coord;
          const c1 = s1.coord;
          if (c0 && c1 && Math.abs(c1[0] - c0[0]) <= 180) {
            shoalFeatures.push({
              type: 'Feature',
              properties: {
                risk: risk0 === 'critical' || risk1 === 'critical' ? 'critical' : 'caution',
              },
              geometry: { type: 'LineString', coordinates: [c0, c1] },
            });
          }
        }
      }
      const liveSeaSample = mapSeaRef.current?.sample ?? null;
      const resolvedWindKn = windSpeedKnots ?? liveSeaSample?.windKn ?? null;
      const resolvedWindDir = windDirectionDeg ?? liveSeaSample?.windFromDeg ?? null;
      if (wave2Layers.iso15016WaveLoss && resolvedWindKn !== null && resolvedWindDir !== null) {
        const measuredWaveM =
          liveSeaSample?.waveHeightM != null && Number.isFinite(liveSeaSample.waveHeightM) && liveSeaSample.waveHeightM > 0
            ? liveSeaSample.waveHeightM
            : Math.max(0.6, resolvedWindKn * 0.085);
        evaluateIso15016WaveWindLoss({
          pathCoords: route.pathCoords,
          calmWaterSpeedKnots: calmSpeedKnots,
          displacementTons: Math.max(
            250,
            loaMeters * (vessel?.beamMeters ?? 18) * draftMeters * 0.58 * 1.025
          ),
          loaMeters,
          waveHeightMeters: measuredWaveM,
          waveFromDirectionDeg: resolvedWindDir,
          windSpeedKnots: resolvedWindKn,
          windFromDirectionDeg: resolvedWindDir,
        });
      }
      setSourceData('caelus-route-shoals', { type: 'FeatureCollection', features: shoalFeatures });

      scheduleIdleSlice(() => {
        if (mapRef.current !== map) return;
        pushDeferredOverlays();
      }, 280);

      // 8. COLREGs CPA Traffic & Item 59 CPA/TCPA Vector Arrows
      if (wave2Layers.colregsCpa) {
        const { ownShip, targets } = synthesizeCorridorAisTraffic(route, voyageProgress);
        const assessed = evaluateColregsTrafficBatch(ownShip, targets);
        setSourceData('caelus-colregs', {
          type: 'FeatureCollection',
          features: assessed.map((a: any) => ({
            type: 'Feature',
            properties: { risk: a.riskLevel === 'critical' || a.riskLevel === 'high' ? 'high' : 'low' },
            geometry: { type: 'Point', coordinates: a.target?.coord ?? a.coord ?? activeShipCoord },
          })),
        });

        // Synthesize crisp CPA/TCPA vector arrow GeoJSON + callout badges if caller didn't override
        const nextCallouts: Array<{ id: string; coord: [number, number]; text: string }> = [];
        if (cpaVectorsGeoJson) {
          setSourceData('caelus-cpa-vectors', cpaVectorsGeoJson);
        } else {
          const vecFeats: GeoJSON.Feature[] = [];
          for (let ci = 0; ci < (assessed as any[]).length; ci++) {
            const a = (assessed as any[])[ci];
            const tgtCoord = a.target?.coord ?? a.coord;
            if (!tgtCoord) continue;
            const risk = a.riskLevel === 'critical' || a.riskLevel === 'high' ? 'critical' : 'warning';
            const cpaNm = Number((a.cpaNm ?? 0.4).toFixed(2));
            const tcpaMin = Math.round(a.tcpaMinutes ?? 8);
            const midPt: [number, number] = [
              (activeShipCoord[0] + tgtCoord[0]) * 0.5,
              (activeShipCoord[1] + tgtCoord[1]) * 0.5,
            ];
            nextCallouts.push({
              id: `tgt-${ci}`,
              coord: midPt,
              text: `CPA ${cpaNm} NM · TCPA ${tcpaMin} dk`,
            });
            vecFeats.push(
              {
                type: 'Feature',
                properties: { risk, cpaNm, tcpaMin },
                geometry: { type: 'LineString', coordinates: [activeShipCoord, midPt, tgtCoord] },
              },
              {
                type: 'Feature',
                properties: { risk, cpaNm, tcpaMin },
                geometry: { type: 'Point', coordinates: midPt },
              }
            );
          }
          setSourceData('caelus-cpa-vectors', { type: 'FeatureCollection', features: vecFeats });
        }
        cpaCalloutsRef.current = nextCallouts.slice(0, 3);
      } else {
        cpaCalloutsRef.current = [];
        setSourceData('caelus-colregs', EMPTY_FC);
        setSourceData('caelus-cpa-vectors', cpaVectorsGeoJson ?? EMPTY_FC);
      }

      if (wave2Layers.convoyTactical) {
        const snap = computeSynchronizedConvoyFormation({
          route,
          voyageProgress,
          leadVessel: vessel,
        });
        setSourceData('caelus-convoy', {
          type: 'FeatureCollection',
          features: snap.members.map((m) => ({
            type: 'Feature',
            properties: { id: m.imo },
            geometry: { type: 'Point', coordinates: m.position },
          })),
        });
      } else {
        setSourceData('caelus-convoy', EMPTY_FC);
      }

      const portAtlasIcon =
        semanticTier === 'BERTH_PIER'
          ? 'berth_pier'
          : semanticTier === 'COASTAL_FACILITY'
            ? 'coastal_facility'
            : 'port_authority';
      // 9. Ports, Route Bend Handles, Active Vessel Cursor & Density Heatmap Visibility
      setSourceData('caelus-ports', {
        type: 'FeatureCollection',
        features: VERIFIED_MARITIME_PORTS.map((p) => ({
          type: 'Feature',
          properties: {
            unlocode: p.unlocode,
            maxLoaMeters: p.maxLoaMeters,
            iconName: portAtlasIcon,
            role:
              p.unlocode === route.origin.unlocode
                ? 'origin'
                : p.unlocode === route.destination.unlocode
                  ? 'destination'
                  : 'network',
          },
          geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
        })),
      });

      try {
        map.setLayoutProperty(
          'global-port-density-heat',
          'visibility',
          showPortDensity ? 'visible' : 'none'
        );
      } catch {
        // safe
      }

      const midCoord = route.pathCoords[Math.floor(route.pathCoords.length * 0.5)] || [0, 0];
      const handles =
        route.viaPoints.length > 0
          ? route.viaPoints.map((coord, idx) => ({ coord, idx, isVirtual: false }))
          : [{ coord: midCoord, idx: 0, isVirtual: true }];
      setSourceData('caelus-bend-handles', {
        type: 'FeatureCollection',
        features: handles.map((h) => ({
          type: 'Feature',
          properties: { idx: h.idx, isVirtual: h.isVirtual },
          geometry: { type: 'Point', coordinates: h.coord },
        })),
      });

      const vesselAtlasIcon = iconNameForVesselClass(
        vesselClassKeyFromId(vesselClassIdFromHullCategory(vessel?.hullType))
      );
      setSourceData('caelus-vessel-cursor', {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: {
              headingDeg: pose.headingDeg,
              lodTier: activeLodTier,
              globeMode,
              iconName: vesselAtlasIcon,
              atlasReady: atlasReadyRef.current,
            },
            geometry: { type: 'Point', coordinates: activeShipCoord },
          },
        ],
      });
    };

    if (styleReadyRef.current || map.isStyleLoaded()) {
      pushStaticSources();
    } else {
      map.once('style.load', pushStaticSources);
    }

    const activeWindKn = windSpeedKnots ?? mapSeaRef.current?.sample?.windKn ?? null;
    const activeWindDir = windDirectionDeg ?? mapSeaRef.current?.sample?.windFromDeg ?? null;
    if (!showWindParticles || blueprintCadMode || activeWindKn === null || activeWindDir === null) {
      if (styleReadyRef.current || map.isStyleLoaded()) {
        (map.getSource('caelus-wind') as maplibregl.GeoJSONSource | undefined)?.setData(EMPTY_FC);
      }
      return;
    }

    let minLon = Infinity;
    let minLat = Infinity;
    let maxLon = -Infinity;
    let maxLat = -Infinity;
    for (const [lon, lat] of route.pathCoords) {
      if (lon < minLon) minLon = lon;
      if (lat < minLat) minLat = lat;
      if (lon > maxLon) maxLon = lon;
      if (lat > maxLat) maxLat = lat;
    }
    const routeBbox: [number, number, number, number] = Number.isFinite(minLon)
      ? [minLon, minLat, maxLon, maxLat]
      : [-20, 10, 100, 55];

    const startMs = performance.now();
    let lastUpdateMs = 0;
    let idleReported = false;

    // Item 9: On-Demand Rendering — drop to idle FPS (0 repaints) when camera & 4D timeline are static (>2.5s)
    const tickWind = (nowMs: number) => {
      if (mapRef.current !== map) return;
      const isStaticIdle = !playing4dRef.current && nowMs - lastInteractionMsRef.current > 2500;
      if (isStaticIdle) {
        if (!idleReported) {
          idleReported = true;
          loadedNeonGlbMod?.neonGlbManager.updateTelemetry({ idleThrottled: true });
        }
        animTimerRef.current = window.requestAnimationFrame(tickWind);
        return;
      }
      idleReported = false;
      if (getQualityLevel() >= 2) {
        animTimerRef.current = window.requestAnimationFrame(tickWind);
        return;
      }
      if ((styleReadyRef.current || map.isStyleLoaded()) && (lastUpdateMs === 0 || nowMs - lastUpdateMs >= (getQualityLevel() >= 1 ? 320 : 180))) {
        const dt = lastUpdateMs > 0 ? Math.max(1, nowMs - lastUpdateMs) : 140;
        lastUpdateMs = nowMs;
        const estDrawCalls = mapSceneRef.current?._renderer?.info?.render?.calls ?? 24;
        const budget = gpuBudgetGuard.recordFrame({
          fps: Math.min(60, 1000 / Math.max(16.6, dt / 8)),
          drawCalls: estDrawCalls,
        });
        const phaseSec = (nowMs - startMs) / 1000;
        const windFc = buildWindWaveGeoJson({
          bbox: routeBbox,
          windSpeedKnots: budget.withinAllBudgets ? activeWindKn : Math.max(4, activeWindKn * 0.7),
          windFromDirectionDeg: activeWindDir,
          phaseSec,
          nightMode: bridgeLighting === 'night',
        });
        (map.getSource('caelus-wind') as maplibregl.GeoJSONSource | undefined)?.setData(windFc);
      }
      animTimerRef.current = window.requestAnimationFrame(tickWind);
    };

    animTimerRef.current = window.requestAnimationFrame(tickWind);
    return () => {
      window.cancelAnimationFrame(animTimerRef.current);
    };
  }, [
    route,
    vessel,
    showPortDensity,
    showWindParticles,
    bridgeLighting,
    voyageProgress,
    windSpeedKnots,
    windDirectionDeg,
    wave2Layers,
    ephemeralLayerGeoJson,
    cpaVectorsGeoJson,
    blueprintCadMode,
    globeMode,
    activeLodTier,
    styleReadyVersion,
    mapSeaVersion,
  ]);

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        background: '#070D19',
      }}
    >
      <div
        ref={containerRef}
        data-testid="passage-map-canvas"
        data-projection={effectiveGlobeMode ? 'globe' : 'mercator'}
        data-base-layer={baseLayerMode}
        data-pmtiles-ready={pmtilesReady ? 'true' : 'false'}
        data-tss-visible={showTssCorridors ? 'true' : 'false'}
        data-ais-source={liveAisSourceMode}
        data-ais-count={liveAisVessels.length}
        data-lod-tier={activeLodTier}
        data-semantic-tier={semanticTier}
        style={{
          width: '100%',
          height: '100%',
          position: 'relative',
        }}
      />

      {/* MapLibre v5 Projection, Layers, Camera Presets & Live AIS Source Strip (0px v6 Geometry, Zero Overlap with Spatial Bar & CPA/SeaTwin Drawers) */}
      <div
        data-testid="map-v5-controls-bar"
        style={{
          position: 'absolute',
          top: '128px',
          left: '14px',
          zIndex: 10,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: '4px',
          maxWidth: 'min(540px, calc(100% - 456px))',
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '4px',
            background: 'rgba(0, 0, 0, 0.90)',
            border: '1px solid #222222',
            padding: '4px 6px',
            borderRadius: '0px',
            pointerEvents: 'auto',
          }}
        >
          <button
            type="button"
            data-testid="map-projection-toggle-btn"
            aria-pressed={effectiveGlobeMode}
            onClick={handleToggleProjection}
            style={{
              background: effectiveGlobeMode ? '#FFFFFF' : '#00205B',
              color: effectiveGlobeMode ? '#000000' : '#FFFFFF',
              border: '1px solid #FFFFFF',
              borderRadius: '0px',
              padding: '4px 8px',
              fontSize: '14px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {effectiveGlobeMode ? hudCopy.globeLabel : hudCopy.mercatorLabel}
          </button>

          {(
            [
              { id: 'vector_pmtiles' as const, label: hudCopy.layerVector, tid: 'map-layer-vector' },
              { id: 'satellite' as const, label: hudCopy.layerSatellite, tid: 'map-layer-satellite' },
              { id: 'ecdis_openseamap' as const, label: hudCopy.layerEcdis, tid: 'map-layer-ecdis' },
            ] as const
          ).map((layerBtn) => (
            <button
              key={layerBtn.id}
              type="button"
              data-testid={layerBtn.tid}
              aria-pressed={baseLayerMode === layerBtn.id}
              onClick={() => setBaseLayerMode(layerBtn.id)}
              style={{
                background: baseLayerMode === layerBtn.id ? '#FFFFFF' : '#0A0A0A',
                color: baseLayerMode === layerBtn.id ? '#000000' : '#E2E8F0',
                border: '1px solid #333333',
                borderRadius: '0px',
                padding: '4px 8px',
                fontSize: '14px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {layerBtn.label}
            </button>
          ))}

          <button
            type="button"
            data-testid="map-layer-tss-toggle"
            aria-pressed={showTssCorridors}
            onClick={() => setShowTssCorridors((prev) => !prev)}
            style={{
              background: showTssCorridors ? '#00205B' : '#0A0A0A',
              color: '#FFFFFF',
              border: showTssCorridors ? '1px solid #38BDF8' : '1px solid #333333',
              borderRadius: '0px',
              padding: '4px 8px',
              fontSize: '14px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {hudCopy.layerTss}
          </button>

          {oceanIntroEnabled && route?.destination && (
            <button
              type="button"
              data-testid="map-port-approach-btn"
              aria-pressed={portApproachOpen}
              onClick={() => setPortApproachOpen((prev) => !prev)}
              style={{
                background: portApproachOpen ? '#C4A66F' : '#0A0A0A',
                color: portApproachOpen ? '#040B14' : '#F5E7C6',
                border: portApproachOpen ? '1px solid #F5E7C6' : '1px solid #C4A66F',
                borderRadius: '0px',
                padding: '4px 8px',
                fontSize: '14px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {portApproachOpen ? oceanCopy.portApproachExitBtn : oceanCopy.portApproachBtn}
            </button>
          )}

          <span
            data-testid="map-ais-source-badge"
            className="caelus-mono-num"
            style={{
              marginLeft: '4px',
              padding: '3px 7px',
              background: '#050505',
              border: '1px solid #2A2A2A',
              color:
                liveAisSourceMode === 'CANLI AIS' || liveAisSourceMode === 'LIVE AIS'
                  ? '#4ADE80'
                  : '#E2E8F0',
              fontSize: '14px',
              fontWeight: 700,
            }}
          >
            {`${localizeFeedModeLabel(liveAisSourceMode, locale)} · ${liveAisVessels.length} ${hudCopy.aisTargetsLabel} · ${hudCopy.pmtilesActive}`}
          </span>

          {showWindParticles && (
            <span
              data-testid="map-weather-status"
              role="status"
              style={{
                marginLeft: '4px',
                padding: '3px 7px',
                background: '#050505',
                border: '1px solid #2A2A2A',
                color:
                  (windSpeedKnots ?? mapSeaRef.current?.sample?.windKn ?? null) === null
                    ? '#F5D58A'
                    : '#93C5FD',
                fontSize: '14px',
                fontWeight: 600,
              }}
            >
              {(windSpeedKnots ?? mapSeaRef.current?.sample?.windKn ?? null) === null
                ? (weatherStatusLabel ??
                    (locale === 'tr'
                      ? 'Hava verisi yok'
                      : locale === 'el'
                        ? 'Χωρίς δεδομένα καιρού'
                        : locale === 'fr'
                          ? 'Pas de données météo'
                          : 'No weather data'))
                : `${(windSpeedKnots ?? mapSeaRef.current?.sample?.windKn ?? 0).toFixed(1)} kn${weatherStatusLabel ? ` · ${weatherStatusLabel}` : ''}`}
            </span>
          )}

          {viewCoverage && viewCoverage !== 'full' && (
            <span
              data-testid="map-view-coverage"
              data-coverage={viewCoverage}
              role="status"
              style={{ marginLeft: '4px', padding: '3px 7px', color: '#F5D58A', fontSize: '12px', fontWeight: 600 }}
            >
              {VIEW_COVERAGE_COPY[locale][viewCoverage]}
            </span>
          )}

          {modelLoadStatus && modelLoadStatus.subjectKey === modelSubject?.key && (
            <span
              data-testid="map-3d-model-status"
              data-model-state={modelLoadStatus.state}
              role="status"
              aria-live="polite"
              title={modelLoadStatus.reasons.join('\n') || undefined}
              style={{
                marginLeft: '4px',
                padding: '3px 7px',
                background: '#050505',
                border: `1px solid ${modelLoadStatus.state === 'failed' ? '#B91C1C' : '#A16207'}`,
                color: modelLoadStatus.state === 'failed' ? '#FCA5A5' : '#FCD34D',
                fontSize: '12px',
                fontWeight: 700,
                maxWidth: '440px',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {modelLoadStatus.state === 'failed' ? hudCopy.modelFailedLabel : hudCopy.modelFallbackLabel}
              {modelLoadStatus.reasons.length > 0
                ? ` · ${modelLoadStatus.reasons[modelLoadStatus.reasons.length - 1]}`
                : ''}
            </span>
          )}
        </div>

        {/* 6 Maritime Camera Presets */}
        <div
          data-testid="map-camera-presets-bar"
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '4px',
            background: 'rgba(0, 0, 0, 0.86)',
            border: '1px solid #222222',
            padding: '3px 6px',
            borderRadius: '0px',
            pointerEvents: 'auto',
          }}
        >
          {MARITIME_CAMERA_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              data-testid={`map-preset-${preset.id}`}
              aria-pressed={activePresetId === preset.id}
              onClick={() => handleFlyToPreset(preset.id)}
              style={{
                background: activePresetId === preset.id ? '#FFFFFF' : 'transparent',
                color: activePresetId === preset.id ? '#000000' : '#CBD5E1',
                border: '1px solid #333333',
                borderRadius: '0px',
                padding: '2px 7px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {preset.labels[locale] ?? preset.labels.en}
            </button>
          ))}
        </div>
      </div>

      {/* Live AIS Vessel Detail Slide-In Panel (0px v6 Geometry) */}
      {selectedAisVessel && (
        <aside
          data-testid="map-ais-vessel-drawer"
          style={{
            position: 'absolute',
            top: '62px',
            right: '14px',
            width: '300px',
            zIndex: 14,
            background: '#000000',
            border: '1px solid #333333',
            borderRadius: '0px',
            padding: '12px',
            color: '#FFFFFF',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <div style={{ fontSize: '13px', fontWeight: 700, letterSpacing: '0.02em' }}>
              {selectedAisVessel.name}
            </div>
            <button
              type="button"
              onClick={() => setSelectedAisVessel(null)}
              style={{
                background: 'transparent',
                color: '#FFFFFF',
                border: '1px solid #444444',
                borderRadius: '0px',
                padding: '2px 6px',
                fontSize: '12px',
                cursor: 'pointer',
              }}
            >
              {hudCopy.closeBtn}
            </button>
          </div>
          <img
            src={selectedAisVessel.photo_url || '/brand/caelus-logo.svg'}
            alt={selectedAisVessel.name}
            style={{
              width: '100%',
              height: '110px',
              objectFit: 'contain',
              background: '#0A0F18',
              border: '1px solid #222222',
            }}
          />
          <div className="caelus-mono-num" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', fontSize: '12px' }}>
            <div>
              <div style={{ fontSize: '12px', color: '#94A3B8' }}>{hudCopy.imoLabel}</div>
              <div>{selectedAisVessel.imo || '—'}</div>
            </div>
            <div>
              <div style={{ fontSize: '12px', color: '#94A3B8' }}>{hudCopy.mmsiLabel}</div>
              <div>{selectedAisVessel.mmsi}</div>
            </div>
            <div>
              <div style={{ fontSize: '12px', color: '#94A3B8' }}>{hudCopy.sogCogLabel}</div>
              <div>{`${selectedAisVessel.sog_known === false ? '—' : selectedAisVessel.sog_knots} kn / ${selectedAisVessel.heading_source === 'unknown' ? '—' : Math.round(selectedAisVessel.cog_deg)}°`}</div>
            </div>
            <div>
              <div style={{ fontSize: '12px', color: '#94A3B8' }}>{hudCopy.destLabel}</div>
              <div>{selectedAisVessel.destination || '—'}</div>
            </div>
          </div>
          <div style={{ fontSize: '12px', color: '#E2E8F0', borderTop: '1px solid #222222', paddingTop: '6px' }}>
            <div>{`${hudCopy.colregLabel}: ${selectedAisVessel.colreg_status}`}</div>
            {(() => {
              const reportedIso = selectedAisVessel.reported_at_utc ?? selectedAisVessel.fetched_at ?? liveAisFetchedAt ?? '';
              const parsedTs = Date.parse(reportedIso);
              const ageSec =
                typeof selectedAisVessel.age_seconds === 'number'
                  ? selectedAisVessel.age_seconds
                  : Number.isFinite(parsedTs)
                    ? Math.max(0, Math.round((Date.now() - parsedTs) / 1000))
                    : null;
              const isStale = Boolean(selectedAisVessel.stale) || (ageSec !== null && ageSec > 900);
              const ageText =
                ageSec === null
                  ? reportedIso
                  : ageSec < 60
                    ? `${ageSec} ${hudCopy.ageSecSuffix}`
                    : `${Math.round(ageSec / 60)} ${hudCopy.ageMinSuffix}`;
              const providerLabel =
                selectedAisVessel.source_name ||
                selectedAisVessel.source_id ||
                localizeFeedModeLabel(selectedAisVessel.source_mode, locale);
              return (
                <div
                  className="caelus-mono-num"
                  data-testid="map-ais-vessel-source-age"
                  data-stale={isStale ? 'true' : 'false'}
                  style={{
                    fontSize: '12px',
                    color: isStale ? '#F5D58A' : '#94A3B8',
                    opacity: isStale ? 0.72 : 1,
                    marginTop: '3px',
                  }}
                >
                  {`${hudCopy.sourceLabel}: ${providerLabel} · ${ageText}`}
                  {isStale ? ` · ${hudCopy.staleLabel}` : ''}
                  {selectedAisVessel.estimated ? ` · ${hudCopy.estimatedLabel}` : ''}
                </div>
              );
            })()}
          </div>
          <button
            type="button"
            data-testid="map-ais-open-fleet-studio-btn"
            disabled={!selectedAisVessel.imo}
            onClick={() => handleOpenSelectedImoInStudio(selectedAisVessel.imo)}
            style={{
              background: '#FFFFFF',
              color: '#000000',
              border: '1px solid #FFFFFF',
              borderRadius: '0px',
              padding: '7px 10px',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {`${hudCopy.openInFleetStudio} (${selectedAisVessel.imo || 'IMO —'})`}
          </button>
        </aside>
      )}

      {/* Items 15, 16, 52: Collision-Free Swiss Cartography Labels & 1px Hairline Vector Leader Lines */}
      <svg
        aria-hidden="true"
        data-testid="map-hairline-leaders-svg"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          zIndex: 4,
        }}
      >
        {placedLabels.map((lbl) =>
          lbl.hasLeaderLine && lbl.leaderPathSvg ? (
            <g key={`leader-${lbl.id}`}>
              <path
                d={lbl.leaderPathSvg}
                fill="none"
                stroke="#0F172A"
                strokeWidth="1"
                strokeOpacity="0.55"
              />
              <circle cx={lbl.anchorX} cy={lbl.anchorY} r="2.5" fill="#0369A1" />
            </g>
          ) : null
        )}
      </svg>

      <div
        aria-hidden="true"
        data-testid="map-collision-free-labels"
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          zIndex: 5,
          overflow: 'hidden',
        }}
      >
        {placedLabels.map((lbl) => {
          const isEntity =
            lbl.id.startsWith('vessel:') || lbl.id.startsWith('port:') || lbl.id.startsWith('cpa:');
          if (!isEntity) {
            return (
              <div
                key={lbl.id}
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  transform: `translate3d(${lbl.x}px, ${lbl.y}px, 0)`,
                  willChange: 'transform',
                  fontSize: '12px',
                  fontWeight: 600,
                  letterSpacing: '0.14em',
                  color: '#94A3B8',
                  opacity: 0.72,
                  whiteSpace: 'nowrap',
                  textTransform: 'uppercase',
                }}
              >
                {lbl.text}
              </div>
            );
          }
          const isVessel = lbl.id.startsWith('vessel:');
          const isCpa = lbl.id.startsWith('cpa:');
          return (
            <div
              key={lbl.id}
              className="caelus-mono-num"
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                transform: `translate3d(${lbl.x}px, ${lbl.y}px, 0)`,
                willChange: 'transform',
                background: 'rgba(15, 25, 45, 0.88)',
                border: isCpa
                  ? '1px solid #F87171'
                  : isVessel
                    ? '1px solid #38BDF8'
                    : '1px solid rgba(148, 179, 214, 0.24)',
                borderRadius: '0px',
                padding: '2px 6px',
                fontSize: '12px',
                lineHeight: 1.25,
                color: isCpa ? '#F87171' : '#F1F5F9',
                whiteSpace: 'nowrap',
              }}
            >
              <div style={{ fontWeight: 700 }}>{lbl.text}</div>
              {lbl.subtext && (
                <div style={{ fontSize: '12px', color: '#CBD5E1', letterSpacing: '0.04em' }}>
                  {lbl.subtext}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <PortAgentsMapLayer
        map={mapRef.current}
        styleVersion={styleReadyVersion}
        port={route?.destination ? { unlocode: route.destination.unlocode, name: route.destination.name, lat: route.destination.lat, lon: route.destination.lon } : null}
        locale={locale}
      />
      <NavWarningsMapLayer
        map={mapRef.current}
        styleVersion={styleReadyVersion}
        locale={locale}
      />
      <CpaRiskMapControl
        map={mapRef.current}
        styleVersion={styleReadyVersion}
        locale={locale}
        liveVessels={liveAisVessels}
        route={route}
        vessel={vessel}
        voyageProgress={voyageProgress}
        enabled={seaTwinEnabled}
        onClose={() => {}}
      />
      <SeaLayersMapControl
        map={mapRef.current}
        styleVersion={styleReadyVersion}
        locale={locale}
        enabled={seaLayersEnabled}
      />
      <NightCityLightsLayer
        map={mapRef.current}
        styleVersion={styleReadyVersion}
        bridgeLighting={bridgeLighting}
        blueprintCadMode={blueprintCadMode}
        enabled={nightCityLightsEnabled}
      />
      <SeaTwinMapControl
        map={mapRef.current}
        styleVersion={styleReadyVersion}
        locale={locale}
        enabled={seaTwinEnabled}
        vessels={liveAisVessels}
      />
      <OceanMapLifeLayer
        map={mapRef.current}
        styleVersion={styleReadyVersion}
        enabled={oceanIntroEnabled}
        locale={locale}
        routeCoords={route.pathCoords}
        shipLon={
          route.pathCoords[
            Math.min(
              route.pathCoords.length - 1,
              Math.max(0, Math.round(voyageProgress * Math.max(0, route.pathCoords.length - 1)))
            )
          ]?.[0] ?? route.origin.lon
        }
        liveAisVessels={liveAisVessels}
        windSpeedKnots={windSpeedKnots ?? mapSeaRef.current?.sample?.windKn ?? 0}
        windDirectionDeg={windDirectionDeg ?? mapSeaRef.current?.sample?.windFromDeg ?? 0}
        seaSample={mapSeaRef.current?.sample ?? null}
        loaMeters={vessel?.loaMeters ?? 120}
        beamMeters={vessel?.beamMeters ?? 18}
      />
      {oceanIntroEnabled && route?.destination && (
        <PortApproachScenePanel
          map={mapRef.current}
          styleVersion={styleReadyVersion}
          active={portApproachOpen}
          onClose={() => setPortApproachOpen(false)}
          locale={locale}
          destination={{
            unlocode: route.destination.unlocode,
            name: route.destination.name,
            lat: route.destination.lat,
            lon: route.destination.lon,
          }}
          approachFrom={
            route.pathCoords.length >= 2
              ? route.pathCoords[route.pathCoords.length - 2]
              : [route.origin.lon, route.origin.lat]
          }
          totalDistanceNm={route.totalDistanceNm}
          voyageProgress={voyageProgress}
          speedKnots={vessel?.serviceSpeedKnots ?? 14}
          vesselImo={vessel?.imo ?? null}
        />
      )}
    </div>
  );
};
