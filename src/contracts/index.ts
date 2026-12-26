/**
 * CAELUS OS — Ortak Mimari Sözleşmeler (Opus 5.5, Sonnet 5.5, Neon ve Carbon Ortak Omurgası)
 * Tüm alt modüller bu tip sözleşmeleri tek doğruluk kaynağı olarak kullanır.
 */

export type ClassificationSocietyCode =
  | 'TURK_LOYDU'
  | 'DNV'
  | 'BUREAU_VERITAS'
  | 'LLOYDS_REGISTER'
  | 'RINA'
  | 'ABS'
  | 'CLASS_NK';

export type VesselHullCategory =
  | 'catamaran_hsc'
  | 'monohull_ropax'
  | 'container_ulcv'
  | 'lng_carrier'
  | 'product_tanker'
  | 'bulk_carrier';

/**
 * 1. VesselSpec — Gerçek IMO Sicilli Gemi Sözleşmesi (Sıfır varsayılan/sahte gemi)
 */
export interface VesselSpec {
  imo: string;
  mmsi: string;
  name: string;
  operator: string;
  flag: string;
  vesselClassLabel: string;
  hullType: VesselHullCategory;
  yearBuilt: number;
  builder: string;
  loaMeters: number;
  beamMeters: number;
  draftMeters: number;
  airDraftMeters: number;
  grossTonnage: number;
  serviceSpeedKnots: number;
  maxSpeedKnots: number;
  paxCapacity: number;
  carCapacity: number;
  teuCapacity?: number;
  propulsionSummary: string;
  mainEngineKw: number;
  fuelBurnKgPerHourAtService: number;
  /** Null when no source names it. */
  classificationSociety: ClassificationSocietyCode | null;
  photoUrl: string;
  photoAttribution: string;
}

/**
 * 2. GlobalPort — Küresel UN/LOCODE Deniz Limanı Sözleşmesi (Tüm kıtalar ve okyanuslar)
 */
export interface GlobalPort {
  unlocode: string;
  name: string;
  country: string;
  continentLabel: string;
  regionLabel: string;
  lat: number;
  lon: number;
  /** `null` where no source gives it: never a default. */
  maxDepthMeters: number | null;
  /** `null` where no source gives it. */
  maxLoaMeters: number | null;
  /** True when depth and length limit are figures the user wrote, not a record. */
  ownLimits?: boolean;
  schengenGate: boolean;
  /** `null` where no source gives it. */
  customs24h: boolean | null;
  /** `null` where no source gives it. */
  ecaZone: boolean | null;
  breakwaterExit: [number, number]; // [lon, lat]
}

export interface BathymetrySample {
  distanceNmFromOrigin: number;
  progressRatio: number; // 0..1
  coord: [number, number]; // [lon, lat]
  seabedDepthMeters: number;
  dynamicDraftWithSquatMeters: number;
  netUkcMeters: number;
  shoalingRisk: 'safe' | 'caution' | 'critical';
  /**
   * True for intermediate samples interpolated between known port/strait depths when no seabed
   * survey track is loaded; false at origin and destination where port records (or user limits) apply.
   */
  estimated?: boolean;
}

export interface TurningBasinSpec {
  portUnlocode: string;
  centerCoord: [number, number]; // [lon, lat]
  diameterMeters: number; // 2.5 × LOA
  radiusMeters: number;   // 1.25 × LOA
  polygonRing: [number, number][];
  windDriftVector: {
    fromCoord: [number, number];
    toCoord: [number, number];
    driftSpeedKnots: number;
    driftHeadingDeg: number;
  };
}

/**
 * 3. SeaRouteResult — Eurostat Marnet Tabanlı Küresel Deniz Rotası ve 4B Sefer Sözleşmesi
 */
export interface SeaRouteResult {
  origin: GlobalPort;
  destination: GlobalPort;
  viaPoints: [number, number][]; // Sürükle-bırak ara bükme noktaları [lon, lat]
  pathCoords: [number, number][];
  timestamps: number[]; // Saniye cinsinden 4B sefer zaman dizisi
  totalDistanceNm: number;
  estimatedHours: number;
  /** Null when the depth of either port is unknown; the passage is then not called deep enough. */
  minChannelDepthMeters: number | null;
  /** Limanlardan deniz yolu ağının en yakın noktasına uzaklık (büyük olanı); büyükse mesafe kabadır. */
  networkGapNm?: number;
  chokepointsTransited: string[];
  /** Empty when the depth of either port is unknown. */
  bathymetryProfile: BathymetrySample[];
  originTurningBasin: TurningBasinSpec;
  destinationTurningBasin: TurningBasinSpec;
  routingEngine: 'eurostat-marnet' | 'marnet-coastal-hybrid';
  crossesLand: false;
}

/**
 * 4. DeterministicProof — 4'lü Deterministik Çözücü İspat ve Optimum Sözleşmesi
 */
export interface DeterministicProof {
  overallSafe: boolean;
  verdictBadgeTr:
    | 'Fully Safe'
    | 'Speed Reduction Advised'
    | 'Safety Limit Exceeded'
    | 'Tam Emniyetli'
    | 'Hız Düşümü Önerilir'
    | 'Emniyet Sınırı Aşıldı';
  squatMeters: number;
  effectiveUkcMeters: number;
  requiredMinUkcMeters: number;
  recommendedSpeedKnots: number;
  recommendedDailyRoundTrips: number;
  dailyNetOperatingMarginEur: number;
  breakevenLoadFactorPct: number;
  verifiedClauses: Array<{
    id: string;
    titleTr: string;
    passed: boolean;
    measuredTextTr: string;
    thresholdTextTr: string;
  }>;
}

/**
 * 5. RegulatoryOverlay — Küresel Emisyon, Boğaz, Kabotaj ve Güvenlik Katmanı Sözleşmesi
 */
export interface RegulatoryOverlay {
  id: string;
  zoneNameTr: string;
  regimeKind: 'ECA_SOX_NOX' | 'EU_ETS_MARITIME' | 'CHOKEPOINT_VTS' | 'JWC_WAR_RISK' | 'CABOTAGE';
  scopeRatio: number; // örn. 0.0, 0.5, 1.0
  mandatoryFuelSulphurLimitPct: number;
  advisoryTr: string;
  polygonCoords?: [number, number][];
}

/**
 * 6. GlbVaultEntry — Gerçek 3B Gemi Modeli Yerel Kasa Sözleşmesi (y = 0, LOA, < 3 MB)
 */
export interface GlbVaultEntry {
  imo: string;
  loaMeters: number;
  draftMeters: number;
  waterlinePivotY: 0;
  byteLength: number;
  withinThreeMbBudget: boolean;
  compressionFlags: readonly ['-cc', '-tw', '-si', '0.35'];
  sourceEngine: 'trellis2' | 'local_upload';
  updatedAtIso: string;
}

export * from './vessel';
export * from './port';
export * from './route';
export * from './telemetry';
export * from './colregs';
export * from './physics';
export * from './glb';
export * from './events';
export * from './fleetStudioTypes';
