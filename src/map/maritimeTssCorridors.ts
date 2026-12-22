/**
 * CAELUS v6 — MapLibre v5 Camera Presets & IMO Traffic Separation Scheme (TSS) Corridors
 * Covers the globe, the world's busiest straits and canals, the Aegean and the Eastern Mediterranean.
 */
import type { CaelusLocale } from '../i18n';

export type MaritimeCameraPresetId =
  | 'malacca'
  | 'hormuz'
  | 'bab_el_mandeb'
  | 'gibraltar'
  | 'dover'
  | 'panama'
  | 'istanbul_strait'
  | 'canakkale_strait'
  | 'aegean'
  | 'east_med'
  | 'suez'
  | 'global';

export interface MaritimeCameraPreset {
  readonly id: MaritimeCameraPresetId;
  readonly labels: Record<CaelusLocale, string>;
  readonly center: [number, number];
  readonly zoom: number;
  readonly pitch: number;
  readonly bearing: number;
  readonly forceGlobe?: boolean;
}

export const MARITIME_CAMERA_PRESETS: readonly MaritimeCameraPreset[] = [
  {
    id: 'global',
    labels: {
      tr: 'Küresel',
      en: 'Global',
      el: 'Παγκόσμιος',
      fr: 'Global',
    },
    center: [60.0, 15.0],
    zoom: 1.65,
    pitch: 8,
    bearing: 0,
    forceGlobe: true,
  },
  {
    id: 'malacca',
    labels: {
      tr: 'Malakka ve Singapur',
      en: 'Malacca and Singapore',
      el: 'Μαλάκκα και Σιγκαπούρη',
      fr: 'Malacca et Singapour',
    },
    center: [103.2, 1.7],
    zoom: 7,
    pitch: 24,
    bearing: 0,
  },
  {
    id: 'hormuz',
    labels: {
      tr: 'Hürmüz',
      en: 'Hormuz',
      el: 'Ορμούζ',
      fr: 'Ormuz',
    },
    center: [56.25, 26.4],
    zoom: 7,
    pitch: 24,
    bearing: 0,
  },
  {
    id: 'bab_el_mandeb',
    labels: {
      tr: 'Babülmendep',
      en: 'Bab el-Mandeb',
      el: 'Μπαμπ ελ-Μαντέμπ',
      fr: 'Bab el-Mandeb',
    },
    center: [43.33, 12.6],
    zoom: 7.5,
    pitch: 24,
    bearing: 0,
  },
  {
    id: 'suez',
    labels: {
      tr: 'Süveyş',
      en: 'Suez',
      el: 'Σουέζ',
      fr: 'Suez',
    },
    center: [32.36, 30.58],
    zoom: 8.1,
    pitch: 28,
    bearing: 0,
  },
  {
    id: 'gibraltar',
    labels: {
      tr: 'Cebelitarık',
      en: 'Gibraltar',
      el: 'Γιβραλτάρ',
      fr: 'Gibraltar',
    },
    center: [-5.55, 35.95],
    zoom: 8,
    pitch: 24,
    bearing: 0,
  },
  {
    id: 'dover',
    labels: {
      tr: 'Manş (Dover)',
      en: 'Dover',
      el: 'Ντόβερ',
      fr: 'Pas de Calais',
    },
    center: [1.45, 51.0],
    zoom: 8,
    pitch: 24,
    bearing: 0,
  },
  {
    id: 'panama',
    labels: {
      tr: 'Panama',
      en: 'Panama',
      el: 'Παναμάς',
      fr: 'Panama',
    },
    center: [-79.7, 9.1],
    zoom: 8,
    pitch: 24,
    bearing: 0,
  },
  {
    id: 'istanbul_strait',
    labels: {
      tr: 'İstanbul Boğazı',
      en: 'Istanbul Strait',
      el: 'Βόσπορος',
      fr: 'Bosphore',
    },
    center: [29.072, 41.125],
    zoom: 10.6,
    pitch: 36,
    bearing: 14,
  },
  {
    id: 'canakkale_strait',
    labels: {
      tr: 'Çanakkale Boğazı',
      en: 'Dardanelles',
      el: 'Δαρδανέλλια',
      fr: 'Dardanelles',
    },
    center: [26.415, 40.165],
    zoom: 10.1,
    pitch: 34,
    bearing: 28,
  },
  {
    id: 'aegean',
    labels: {
      tr: 'Ege',
      en: 'Aegean',
      el: 'Αιγαίο',
      fr: 'Égée',
    },
    center: [25.65, 38.35],
    zoom: 6.4,
    pitch: 24,
    bearing: 0,
  },
  {
    id: 'east_med',
    labels: {
      tr: 'Doğu Akdeniz',
      en: 'East Med',
      el: 'Αν. Μεσόγειος',
      fr: 'Méd. Orientale',
    },
    center: [30.6, 35.15],
    zoom: 5.5,
    pitch: 20,
    bearing: 0,
  },
];

export type MapBaseLayerMode = 'vector_pmtiles' | 'satellite' | 'ecdis_openseamap';

/**
 * IMO Traffic Separation Scheme (TSS) & Regulated Strait Corridor Geometry (GeoJSON)
 * for İstanbul Boğazı, Çanakkale Boğazı, Samos/Ege approaches, and Suez approaches.
 */
export function buildStraitTssCorridorsGeoJson(): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { id: 'TSS_TRIST_NB', name: 'Bosphorus Strait Northbound Lane (TSS)', lane: 'northbound' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [28.985, 40.965],
            [29.015, 41.022],
            [29.055, 41.078],
            [29.076, 41.132],
            [29.112, 41.215],
            [29.138, 41.275],
          ],
        },
      },
      {
        type: 'Feature',
        properties: { id: 'TSS_TRIST_SB', name: 'Bosphorus Strait Southbound Lane (TSS)', lane: 'southbound' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [29.115, 41.275],
            [29.092, 41.215],
            [29.062, 41.134],
            [29.041, 41.080],
            [29.002, 41.024],
            [28.965, 40.965],
          ],
        },
      },
      {
        type: 'Feature',
        properties: { id: 'TSS_TRCKZ_NB', name: 'Dardanelles Strait Northbound Lane (TSS)', lane: 'northbound' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [26.155, 39.995],
            [26.295, 40.062],
            [26.395, 40.145],
            [26.472, 40.215],
            [26.645, 40.355],
            [26.765, 40.445],
          ],
        },
      },
      {
        type: 'Feature',
        properties: { id: 'TSS_TRCKZ_SB', name: 'Dardanelles Strait Southbound Lane (TSS)', lane: 'southbound' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [26.742, 40.460],
            [26.625, 40.368],
            [26.455, 40.228],
            [26.378, 40.155],
            [26.278, 40.075],
            [26.135, 40.015],
          ],
        },
      },
      {
        type: 'Feature',
        properties: { id: 'TSS_SUEZ_CORRIDOR', name: 'Suez Canal Approach Corridor', lane: 'bidirectional' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [32.325, 31.320],
            [32.312, 30.980],
            [32.338, 30.600],
            [32.362, 30.350],
            [32.558, 29.935],
          ],
        },
      },
    ],
  };
}

/**
 * Computes a short heading velocity vector endpoint (`[lon, lat]`) proportional to SOG knots.
 */
export function computeSpeedVectorEndCoord(
  lon: number,
  lat: number,
  headingDeg: number,
  sogKnots: number
): [number, number] {
  const rad = (headingDeg * Math.PI) / 180;
  // 12-minute lookahead vector in degrees (~0.0033 deg per knot)
  const distDeg = Math.max(0.012, Math.min(0.28, sogKnots * 0.0065));
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const dLat = Math.cos(rad) * distDeg;
  const dLon = (Math.sin(rad) * distDeg) / cosLat;
  return [Number((lon + dLon).toFixed(5)), Number((lat + dLat).toFixed(5))];
}
