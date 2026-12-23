export interface PortEntry {
  unlocode: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  functionCode: string;
  /** Only on entries this script added: where their position comes from. */
  coordSource?: 'unece' | 'nga_wpi_pub150' | 'searoute_ts';
}

export interface UnlocodeRow {
  unlocode: string;
  name: string;
  nameWoDiacritics: string;
  country: string;
  subdivision: string;
  functionCode: string;
  status: string;
  coords: { lat: number; lon: number } | null;
  isCanonical: boolean;
}

export interface WpiRawFeature {
  INDEX_NO?: number;
  PORT_NAME?: string;
  COUNTRY?: string;
  LATITUDE?: number;
  LONGITUDE?: number;
  indexNo?: number;
  portName?: string;
  country?: string;
  lat?: number;
  lon?: number;
}

export interface IndexedWpiFeature {
  indexNo: number | null;
  portName: string;
  country: string;
  lat: number;
  lon: number;
  candidates: Set<string>;
}

export interface Gazetteer {
  places: Map<string, Array<{ subdivision: string; lat: number; lon: number }>>;
  codesByName: Map<string, Set<string>>;
}

export interface MergeUnlocodeOptions {
  existingIndex: { ports: PortEntry[] };
  unlocodeRows: UnlocodeRow[];
  wpiFeatures?: WpiRawFeature[];
  searoutePorts?: Record<string, { name?: string; country?: string; coordinates?: number[]; coords?: number[] }> | null;
  gazetteer?: Gazetteer | null;
  onlyCodes?: Set<string> | null;
  meta?: {
    release?: string;
    releaseDate?: string;
    releaseCommit?: string;
    searouteVersion?: string;
  };
}

export interface MergeUnlocodeResult {
  meta: {
    source: string;
    sourceUrl: string;
    release: string;
    releaseDate: string;
    releaseCommit: string;
    licence: string;
    coordinateFallbacks: Array<Record<string, string>>;
    existingPreserved: number;
    addedCount: number;
    addedByCoordSource: {
      unece: number;
      nga_wpi_pub150: number;
      searoute_ts: number;
    };
    skippedNoCoords: number;
    skippedImplausibleCoords: number;
    skippedOtherPlace: number;
  };
  ports: PortEntry[];
  added: PortEntry[];
}

export declare const UNECE_DEFAULT_RELEASE: string;
export declare const UNECE_DEFAULT_RELEASE_DATE: string;
export declare const UNECE_DEFAULT_COMMIT: string;
export declare const UNECE_PUBLICATIONS_URL: string;
export declare const UNECE_GITLAB_API_BASE: string;
export declare const NGA_WPI_QUERY_URL: string;

export declare function splitCsvRow(line: string): string[];
export declare function parseUnlocodeCoordToken(tok: string, isLat: boolean): number | null;
export declare function isValidCoord(lat: number, lon: number): boolean;
export declare function parseUnlocodeCoords(raw: string): { lat: number; lon: number } | null;
export declare function parseUnlocodeCsv(csvText: string): UnlocodeRow[];
export declare function readGazetteer(csvText: string): Gazetteer;
export declare function fitsGazetteer(
  row: Pick<UnlocodeRow, 'country' | 'subdivision' | 'name' | 'nameWoDiacritics'>,
  lat: number,
  lon: number,
  gazetteer: Gazetteer | null
): boolean;
export declare function portNameCandidates(raw: string): Set<string>;
export declare function indexWpiFeaturesByCountry(wpiFeatures: WpiRawFeature[]): Map<string, IndexedWpiFeature[]>;
export declare function matchWpiFeature(
  row: Pick<UnlocodeRow, 'country' | 'name' | 'nameWoDiacritics'>,
  wpiByCountry: Map<string, IndexedWpiFeature[]>
): { lat: number; lon: number; indexNo: number | null } | null;
export declare function isPlausibleForCountry(
  country: string,
  lat: number,
  lon: number,
  peersByCountry: Map<string, Array<{ lat: number; lon: number }>>
): boolean;
export declare function mergeUnlocodePorts(opts: MergeUnlocodeOptions): MergeUnlocodeResult;
export declare function fetchUneceReleaseCsv(release?: string): Promise<string>;
export declare function fetchAllNgaWpiFeatures(): Promise<WpiRawFeature[]>;
