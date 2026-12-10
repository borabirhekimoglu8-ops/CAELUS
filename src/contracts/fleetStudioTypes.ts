/**
 * CAELUS OS — Lightweight Fleet Studio & NVIDIA/OpenUSD Contract Types (Zero Heavy Runtime Imports)
 */

import type { VesselHullCategory } from './index';

export type HullArchetype =
  | 'HSC_CATAMARAN'
  | 'ROPAX_FERRY'
  | 'MONOHULL_PAX'
  | 'TUG_PILOT'
  | 'CARGO_TANKER';

export type GlbSourceMode =
  | 'PHOTO_FORGED_CPU'
  | 'PHOTO_FORGED_TENSORRT'
  | 'PHOTO_FORGED_NEURAL'
  | 'PARAMETRIC_PURE'
  | 'CUSTOM_CAD_UPLOAD';

export type ExecutionTier = 'CPU_NATIVE_INT8' | 'NVIDIA_TENSORRT_FP16';

export type LakehouseExecutionBackend =
  | 'APACHE_SPARK_RAPIDS_GPU'
  | 'APACHE_SPARK_CPU_ARROW'
  | 'EMBEDDED_DUCKDB_PARQUET_ZSTD'
  | 'LOCAL_PARQUET_INGEST';

export interface CorridorBottleneckSummaryRow {
  readonly originUnlocode: string;
  readonly destUnlocode: string;
  readonly imoNumber: number;
  readonly totalVoyages: number;
  readonly totalPax: number;
  readonly avgTurnaroundMin: number;
  readonly p95BorderQueueMin: number;
  readonly totalFuelMt: number;
}

export interface CompanyProfile {
  companyId: string;
  legalName: string;
  shortCode?: string;
  brandColorHex: string;
  accentColorHex?: string;
  homePortUnLocode: string;
  logoAssetSha256: string | null;
  agencyLicenseNo?: string | null;
  logoDataUrl?: string | null;
  createdAtIso: string;
}

/**
 * Strict wire representation conforming 1:1 to `schemas/company_profile.schema.json`
 * (`additionalProperties: false`, `companyId` matching `^[a-z0-9-]{3,48}$`).
 */
export interface CarbonCompanyProfileWire {
  companyId: string;
  legalName: string;
  shortCode?: string;
  brandColorHex: string;
  accentColorHex?: string;
  homePortUnLocode: string;
  logoAssetSha256?: string | null;
  agencyLicenseNo?: string | null;
  createdAtIso: string;
}

/**
 * Strict wire representation conforming 1:1 to `schemas/vessel_fleet_record.schema.json`
 * (`additionalProperties: false`) and `caelus_vault::fleet_vault::VesselFleetRecord`.
 */
export interface CarbonVesselFleetRecordWire {
  vesselId: string;
  companyId: string;
  vesselName: string;
  imoNumber: number;
  mmsi?: number | null;
  flagIso3166?: string | null;
  classSociety?: string | null;
  hullArchetype: HullArchetype;
  loaMm: number;
  beamMm: number;
  draftMm: number;
  serviceSpeedCkn: number;
  paxCapacity: number;
  carCapacity: number;
  photoAssetSha256?: string | null;
  glbSourceMode: GlbSourceMode;
  glbSha256: string;
  openUsdSha256?: string | null;
  ed25519SignatureHex?: string | null;
  glbTriangleCount: number;
  glbSizeBytes: number;
  commercialSecret?: boolean;
  provenance: {
    sourceUri: string;
    observedAtIso: string;
    sha256: string;
    formulaChain: string[];
  };
}

export interface CarbonSparkDiagnosticEventWire {
  readonly severity: 'INFO' | 'ADVISORY' | 'FAIL_CLOSED_HALT';
  readonly diagnostic: {
    readonly i18nKey: string;
    readonly params: Record<string, string | number>;
  };
  readonly provenance: {
    readonly sourceUri: string;
    readonly observedAtIso: string;
    readonly sha256: string;
    readonly formulaChain: string[];
  };
}

export interface CarbonSparkGateVerdict {
  readonly approved: boolean;
  readonly nativeAdaSparkLinked: boolean;
  readonly imoValid: boolean;
  readonly berthUkcValid: boolean;
  readonly colreg19Valid: boolean;
  readonly effectiveUkcMm: number;
  readonly diagnostics: readonly CarbonSparkDiagnosticEventWire[];
}

export interface ForgeGlbRequest {
  companyId: string;
  imoNumber: number;
  hullArchetype: HullArchetype;
  loaMm: number;
  beamMm: number;
  draftMm: number;
  ukcMm?: number;
  flipBowZ: boolean;
  brandColorHex: string;
  accentColorHex?: string;
  photoFile?: File | null;
  vesselName?: string;
  hasVehicleRamp?: boolean;
}

export interface ForgeGlbResponse {
  glbArrayBuffer: ArrayBuffer;
  triangleCount: number;
  sizeBytes: number;
  sha256: string;
  generationMs: number;
  mode: GlbSourceMode;
}

export interface ForgeVesselResponseV2 {
  glbArrayBuffer: ArrayBuffer;
  openUsdDownloadUrl: string | null;
  executionTier: ExecutionTier;
  triangleCount: number;
  sizeBytes: number;
  generationMs: number;
  sha256: string;
  adaSparkGateVerified: boolean;
}

export function hullArchetypeHydrodynamics(arch: HullArchetype): {
  blockCoefficient: number;
  metacentricHeightM: number;
} {
  switch (arch) {
    case 'HSC_CATAMARAN':
      return { blockCoefficient: 0.44, metacentricHeightM: 4.2 };
    case 'ROPAX_FERRY':
      return { blockCoefficient: 0.58, metacentricHeightM: 2.15 };
    case 'MONOHULL_PAX':
      return { blockCoefficient: 0.54, metacentricHeightM: 1.85 };
    case 'TUG_PILOT':
      return { blockCoefficient: 0.52, metacentricHeightM: 1.65 };
    case 'CARGO_TANKER':
    default:
      return { blockCoefficient: 0.8, metacentricHeightM: 2.4 };
  }
}

export function hullArchetypeToVesselCategory(arch: HullArchetype): VesselHullCategory {
  switch (arch) {
    case 'HSC_CATAMARAN':
      return 'catamaran_hsc';
    case 'ROPAX_FERRY':
    case 'MONOHULL_PAX':
      return 'monohull_ropax';
    case 'TUG_PILOT':
      return 'bulk_carrier';
    case 'CARGO_TANKER':
    default:
      return 'product_tanker';
  }
}

export function vesselCategoryToHullArchetype(cat: VesselHullCategory): HullArchetype {
  switch (cat) {
    case 'catamaran_hsc':
      return 'HSC_CATAMARAN';
    case 'monohull_ropax':
      return 'ROPAX_FERRY';
    case 'product_tanker':
    case 'lng_carrier':
    case 'container_ulcv':
    case 'bulk_carrier':
    default:
      return 'CARGO_TANKER';
  }
}
