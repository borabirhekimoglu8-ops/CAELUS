/**
 * K8 — Strictly Civilian Maritime GNSS Navigation Safety Advisory Types.
 *
 * Scope boundary (`docs/roadmap/k8-gnss-civilian-design.md`):
 * - Purely civilian bridge watchkeeping safety warnings (IMO MSC.1/Circ.1575, SOLAS V/19).
 * - Zero country/actor/flag attribution, zero emitter triangulation or source coordinates,
 *   zero military framing.
 */

export type GnssCellStatus = 'unknown' | 'normal' | 'candidate' | 'verified_warning';

export type GnssSignalCode =
  | 'S1_IMPLIED_SOG_JUMP'
  | 'S1_LAND_JUMP'
  | 'S2A_POINT_STACKING'
  | 'S2B_CIRCULAR_RING'
  | 'S2C_GRID_SNAPPING'
  | 'S3_SYNC_VECTOR_DRIFT';

export interface GnssAisObservation {
  readonly mmsi: string;
  readonly imo?: string | null;
  readonly name?: string | null;
  readonly lat: number;
  readonly lon: number;
  readonly sogKn?: number | null;
  readonly cogDeg?: number | null;
  readonly navStatus?: number | null;
  readonly shipType?: number | null;
  readonly reportedUtc: string;
  readonly sourceId: string;
}

export interface GnssPortAnchor {
  readonly unlocode?: string;
  readonly lat: number;
  readonly lon: number;
}

export interface GnssSourceAttribution {
  readonly id: string;
  readonly label: string;
  readonly url: string;
  readonly licence: string;
}

export interface GnssNavWarningCitation {
  readonly navarea: string;
  readonly number: string;
  readonly issuedUtc: string | null;
  readonly sourceId: string;
}

export interface GnssSafetyCell {
  /** Deterministic 0.5° × 0.5° cell identifier (e.g. `N40.5_E028.5`). */
  readonly cellId: string;
  /** `[west, south, east, north]` in WGS-84 degrees. */
  readonly bbox: readonly [number, number, number, number];
  readonly centerLon: number;
  readonly centerLat: number;
  readonly status: GnssCellStatus;
  /** True when evaluated from reports older than `staleAfterMs` (offline/aged cache; suppresses red danger styling). */
  readonly stale: boolean;
  /** Distinct valid commercial MMSIs measured in the cell's 25 nm evaluation neighbourhood. */
  readonly pairedShips: number;
  /** Distinct valid commercial MMSIs exhibiting deterministic position anomalies in the neighbourhood. */
  readonly anomalousShips: number;
  /** Subset of anomalous MMSIs carrying a verified 7-digit IMO checksum or Class A commercial ship type. */
  readonly verifiedCommercialShips: number;
  readonly signals: readonly GnssSignalCode[];
  readonly windowStartUtc: string | null;
  readonly windowEndUtc: string | null;
  readonly sources: readonly GnssSourceAttribution[];
  /** Passive official civilian WWNWS/NAVAREA citations mentioning GPS/GNSS in this region; never generates anomalies alone. */
  readonly navWarningCitations: readonly GnssNavWarningCitation[];
  readonly sha256: string;
}

export interface GnssSafetyEvaluationOptions {
  /** Reference evaluation clock in epoch milliseconds (deterministic; never calls `Date.now()`). */
  readonly nowMs: number;
  /** Rolling observation window in milliseconds (default `15 * 60_000` = 15 min). */
  readonly windowMs?: number;
  /** Maximum age before observations are marked `stale: true` (default `15 * 60_000` = 15 min). */
  readonly staleAfterMs?: number;
  /** Spatial neighbourhood radius in nautical miles (default `25` nm). */
  readonly radiusNm?: number;
  /** Minimum distinct anomalous commercial MMSIs required for a warning (default `3`). */
  readonly minAnomalousVessels?: number;
  /** Minimum verified Class A / IMO-checksum vessels among anomalous MMSIs (default `2`). */
  readonly minVerifiedCommercialVessels?: number;
  /** Known UN/LOCODE port coordinates (`<= 3.0 nm` low-speed mooring/drydock safeguard for S2a). */
  readonly ports?: readonly GnssPortAnchor[];
  /** Optional official civilian WWNWS warnings for passive broadcast number cross-reference. */
  readonly navWarnings?: ReadonlyArray<{
    readonly navarea: string;
    readonly number: string;
    readonly issuedUtc: string | null;
    readonly text: string;
    readonly sourceId?: string;
    readonly geometry?: {
      readonly type: string;
      readonly coordinates: unknown;
    } | null;
  }>;
  /** Cell IDs that already exhibited multi-vessel S1 jumps in the immediately preceding batch window. */
  readonly previousAnomalousCells?: ReadonlySet<string>;
}

export interface GnssSafetyEvaluationResult {
  readonly overallStatus: GnssCellStatus;
  readonly stale: boolean;
  readonly evaluatedAtUtc: string;
  readonly windowStartUtc: string | null;
  readonly windowEndUtc: string | null;
  readonly totalValidReports: number;
  readonly pairedShips: number;
  readonly duplicateMmsiCollisionsDropped: number;
  readonly sentinelReportsDropped: number;
  readonly cells: readonly GnssSafetyCell[];
  readonly verifiedCells: readonly GnssSafetyCell[];
  readonly candidateCells: readonly GnssSafetyCell[];
  readonly sources: readonly GnssSourceAttribution[];
  readonly sha256: string;
}

export interface GnssSafetyPack {
  readonly schema_version: 1;
  readonly generated_utc: string;
  readonly window_start_utc: string | null;
  readonly window_end_utc: string | null;
  readonly snapshot_count: number;
  readonly stale: boolean;
  readonly overall_status: GnssCellStatus;
  readonly paired_ships: number;
  readonly verified_cell_count: number;
  readonly candidate_cell_count: number;
  readonly sources: readonly GnssSourceAttribution[];
  readonly cells: readonly GnssSafetyCell[];
  readonly sha256: string;
}
