/**
 * CAELUS OS — Dinamik Barrass Squat & Fail-Closed Karina Altı Emniyet Çekirdeği (RouteSafetySnapshot)
 *
 * Bağlayıcı Kurallar:
 *   • `selectedVessel === null` iken ASLA hayalet su çekimi (draft) veya UKC hesaplanmaz;
 *     doğrudan `status: 'UNCONFIGURED_NO_VESSEL'` döner.
 *   • Rota, derinlik veya hız verisi eksik/geçersiz/bayat ise `status: 'BLOCKED_MISSING_DATA'` döner.
 *   • `hasRoRoRamp` yalnızca `RO_PAX` için `true`; `HSC_CATAMARAN` için kesinlikle `false`.
 *   • Sığ su çökmesi (squatM), Dr. C.B. Barrass (2009) blokaj katsayılı hidrodinamik formülüyle
 *     yerel su derinliği H, gemi su çekimi T, blok katsayısı C_B ve anlık hız V_k üzerinden hesaplanır.
 */
import type { VesselHullCategory, VesselSpec } from '../contracts';
import {
  canonicalSerialize,
  createProvenanceEnvelope,
  createSimClock,
  sha256HexSync,
  StalenessGuard,
  type MissingInputError,
  type ProvenanceEnvelope,
  type SimClock,
  type StaleWarning,
} from '../core/provenance';
import type { ComputedSeaRoute } from './maritimeSeaRouter';
import { pickLocaleText } from '../i18n/activeLocale';

export type RouteSafetyVesselClass = 'HSC_CATAMARAN' | 'RO_PAX' | 'MONOHULL_FERRY' | 'CARGO';

export type RouteSafetyStatus =
  | 'UNCONFIGURED_NO_VESSEL'
  | 'BLOCKED_MISSING_DATA'
  | 'SAFE'
  | 'CAUTION'
  | 'CRITICAL_SHOAL';

export interface RouteSafetyCursorPoint {
  distanceNm: number;
  depthM: number;
  squatM: number;
  netUkcM: number;
  isShoal: boolean;
}

export interface RouteSafetyMinimum {
  distanceNm: number;
  depthM: number;
  minUkcM: number;
  shoalSegmentsCount: number;
}

export interface RouteSafetySnapshot {
  status: RouteSafetyStatus;
  vesselImo: string | null;
  vesselClass: RouteSafetyVesselClass | null;
  vesselDraftM: number | null;
  hasRoRoRamp: boolean;
  cursorPoint: RouteSafetyCursorPoint | null;
  routeMinimum: RouteSafetyMinimum | null;
  safetyProof: {
    ukcInvariantHolds: boolean;
    minMarginM: number;
    sha256: string;
  };
  provenance: ProvenanceEnvelope<{
    status: RouteSafetyStatus;
    minUkcM: number | null;
    squatAtCursorM: number | null;
  }>;
  missingInputs: MissingInputError[];
  staleWarnings: StaleWarning[];
}

export function classifyNavalVesselClass(vessel: Pick<VesselSpec, 'hullType' | 'carCapacity'>): {
  vesselClass: RouteSafetyVesselClass;
  hasRoRoRamp: boolean;
  blockCoefficient: number;
  minSafeUkcM: number;
  cautionUkcM: number;
} {
  const hull: VesselHullCategory = vessel.hullType;
  if (hull === 'catamaran_hsc') {
    return {
      vesselClass: 'HSC_CATAMARAN',
      hasRoRoRamp: false, // HSC_CATAMARAN için kesinlikle false
      blockCoefficient: 0.44,
      minSafeUkcM: 1.2,
      cautionUkcM: 2.0,
    };
  }
  if (hull === 'monohull_ropax') {
    if (vessel.carCapacity > 0) {
      return {
        vesselClass: 'RO_PAX',
        hasRoRoRamp: true,
        blockCoefficient: 0.58,
        minSafeUkcM: 1.5,
        cautionUkcM: 2.5,
      };
    }
    return {
      vesselClass: 'MONOHULL_FERRY',
      hasRoRoRamp: false,
      blockCoefficient: 0.56,
      minSafeUkcM: 1.4,
      cautionUkcM: 2.4,
    };
  }
  const cbByCargo: Record<Exclude<VesselHullCategory, 'catamaran_hsc' | 'monohull_ropax'>, number> = {
    container_ulcv: 0.65,
    lng_carrier: 0.74,
    product_tanker: 0.80,
    bulk_carrier: 0.82,
  };
  return {
    vesselClass: 'CARGO',
    hasRoRoRamp: false,
    blockCoefficient: cbByCargo[hull],
    minSafeUkcM: 1.8,
    cautionUkcM: 3.0,
  };
}

/**
 * Dr. C.B. Barrass (2009) Dinamik Sığ Su Çökmesi (Squat):
 *   Etkin kanal genişliği oranı W_eff / B = 7.7 + 20 * (1 - C_B)^2
 *   Blokaj katsayısı S = (0.98 * T) / ((W_eff / B) * H_eff)
 *   δ_max = (C_B * S^0.81 * V_k^2.08) / 20  (metre)
 * Derinlik azaldıkça ve hız arttıkça monoton büyür; derin suda sönümlenir.
 */
export function computeBarrassSquatMeters(params: {
  speedKnots: number;
  draftMeters: number;
  depthMeters: number;
  blockCoefficient: number;
}): number {
  const { speedKnots, draftMeters, depthMeters, blockCoefficient } = params;
  if (speedKnots <= 0 || draftMeters <= 0 || depthMeters <= 0 || blockCoefficient <= 0) {
    return 0;
  }
  const cb = Math.min(0.9, Math.max(0.32, blockCoefficient));
  const effectiveDepth = Math.max(draftMeters * 1.02, depthMeters);
  const widthFactor = 7.7 + 20 * Math.pow(1 - cb, 2);
  // Dar liman ağzında (H/T < 1.6) yanal kısıtlama çarpanı devreye girer
  const confinementBoost = effectiveDepth / draftMeters < 1.6 ? 1.35 : 1.0;
  const blockage = Math.min(
    0.28,
    ((0.98 * draftMeters) / (widthFactor * effectiveDepth)) * confinementBoost
  );
  const squat = (cb * Math.pow(blockage, 0.81) * Math.pow(speedKnots, 2.08)) / 20;
  return Number(squat.toFixed(3));
}

export interface ComputeRouteSafetyInput {
  selectedVessel: VesselSpec | null;
  route: ComputedSeaRoute | null;
  speedKnots?: number | null;
  waveHeightMeters?: number | null;
  cursorProgressRatio?: number;
  bathymetryEnvelope?: ProvenanceEnvelope<readonly { distanceNm: number; depthM: number }[]>;
  clock?: SimClock;
}

export function computeRouteSafetySnapshot(input: ComputeRouteSafetyInput): RouteSafetySnapshot {
  const clock = input.clock ?? createSimClock('2026-12-01T09:00:00.000Z');

  // 1. Fail-Closed: Gemi seçilmemişse ASLA hayalet draft veya UKC üretme!
  if (input.selectedVessel === null) {
    const missingInputs: MissingInputError[] = [
      {
        field: 'selectedVessel',
        code: 'UNCONFIGURED_NO_VESSEL',
        messageTr: pickLocaleText({
          tr: 'Seçili gemi yok: su çekimi ve karina altı açıklık hesaplanamaz.',
          en: 'No vessel selected: draft and under-keel clearance cannot be calculated.',
        }),
      },
    ];
    const proofHash = sha256HexSync(
      canonicalSerialize({
        status: 'UNCONFIGURED_NO_VESSEL',
        observedAtIso: clock.nowIso(),
      })
    );
    return {
      status: 'UNCONFIGURED_NO_VESSEL',
      vesselImo: null,
      vesselClass: null,
      vesselDraftM: null,
      hasRoRoRamp: false,
      cursorPoint: null,
      routeMinimum: null,
      safetyProof: {
        ukcInvariantHolds: false,
        minMarginM: 0,
        sha256: proofHash,
      },
      provenance: createProvenanceEnvelope({
        value: { status: 'UNCONFIGURED_NO_VESSEL', minUkcM: null, squatAtCursorM: null },
        origin: 'COMPUTED_DETERMINISTIC',
        sourceUri: 'caelus://safety/route-ukc/unconfigured',
        observedAtIso: clock.nowIso(),
        ttlSeconds: null,
        status: 'UNVERIFIED',
        clock,
      }),
      missingInputs,
      staleWarnings: [],
    };
  }

  const vessel = input.selectedVessel;
  const navClass = classifyNavalVesselClass(vessel);
  const missingInputs: MissingInputError[] = [];
  const staleWarnings: StaleWarning[] = [];

  if (!(typeof vessel.draftMeters === 'number' && Number.isFinite(vessel.draftMeters) && vessel.draftMeters > 0)) {
    missingInputs.push({
      field: 'selectedVessel.draftMeters',
      code: 'BLOCKED_MISSING_DATA',
      messageTr: pickLocaleText({
        tr: 'Geminin su çekimi (draftMeters) eksik veya geçersiz.',
        en: 'Vessel draft (draftMeters) is missing or invalid.',
      }),
    });
  }

  const effectiveSpeed =
    input.speedKnots !== undefined && input.speedKnots !== null
      ? input.speedKnots
      : vessel.serviceSpeedKnots;

  if (!(typeof effectiveSpeed === 'number' && Number.isFinite(effectiveSpeed) && effectiveSpeed > 0)) {
    missingInputs.push({
      field: 'speedKnots',
      code: 'BLOCKED_MISSING_DATA',
      messageTr: pickLocaleText({
        tr: 'Seyir hızı (speedKnots) eksik veya geçersiz.',
        en: 'Cruising speed (speedKnots) is missing or invalid.',
      }),
    });
  }

  if (!input.route || (!input.bathymetryEnvelope && input.route.bathymetryProfile.length === 0)) {
    missingInputs.push({
      field: 'route.bathymetryProfile',
      code: 'BLOCKED_MISSING_DATA',
      messageTr: pickLocaleText({
        tr: 'Rota veya batimetri kesiti eksik.',
        en: 'Route or bathymetry profile is missing.',
      }),
    });
  }

  if (input.bathymetryEnvelope) {
    const checked = StalenessGuard.evaluate(input.bathymetryEnvelope, clock);
    if (checked.staleWarning) {
      staleWarnings.push(checked.staleWarning);
      missingInputs.push({
        field: 'bathymetryEnvelope',
        code: 'BLOCKED_STALE_DATA',
        messageTr: pickLocaleText({
          tr: 'Batimetri verisi geçerlilik süresini (TTL) aşmış.',
          en: 'Bathymetry data has exceeded its validity period (TTL).',
        }),
      });
    }
    if (!input.bathymetryEnvelope.value || input.bathymetryEnvelope.value.length === 0) {
      missingInputs.push({
        field: 'bathymetryEnvelope.value',
        code: 'BLOCKED_MISSING_DATA',
        messageTr: pickLocaleText({
          tr: 'Batimetri örneklemi boş.',
          en: 'Bathymetry sample set is empty.',
        }),
      });
    }
  }

  if (missingInputs.length > 0 || !input.route) {
    const proofHash = sha256HexSync(
      canonicalSerialize({
        status: 'BLOCKED_MISSING_DATA',
        vesselImo: vessel.imo,
        missingInputs,
        observedAtIso: clock.nowIso(),
      })
    );
    return {
      status: 'BLOCKED_MISSING_DATA',
      vesselImo: vessel.imo,
      vesselClass: navClass.vesselClass,
      vesselDraftM: Number.isFinite(vessel.draftMeters) ? vessel.draftMeters : null,
      hasRoRoRamp: navClass.hasRoRoRamp,
      cursorPoint: null,
      routeMinimum: null,
      safetyProof: {
        ukcInvariantHolds: false,
        minMarginM: 0,
        sha256: proofHash,
      },
      provenance: createProvenanceEnvelope({
        value: { status: 'BLOCKED_MISSING_DATA', minUkcM: null, squatAtCursorM: null },
        origin: 'COMPUTED_DETERMINISTIC',
        sourceUri: `caelus://safety/route-ukc/${vessel.imo}/blocked`,
        observedAtIso: clock.nowIso(),
        ttlSeconds: null,
        status: staleWarnings.length > 0 ? 'STALE' : 'UNVERIFIED',
        clock,
      }),
      missingInputs,
      staleWarnings,
    };
  }

  const waveAllowanceM =
    typeof input.waveHeightMeters === 'number' && Number.isFinite(input.waveHeightMeters) && input.waveHeightMeters > 0
      ? Number((input.waveHeightMeters * 0.35).toFixed(3))
      : 0;

  const rawSamples: ReadonlyArray<{ distanceNm: number; depthM: number }> = input.bathymetryEnvelope
    ? input.bathymetryEnvelope.value
    : input.route.bathymetryProfile.map((s) => ({
        distanceNm: s.distanceNmFromOrigin,
        depthM: s.seabedDepthMeters,
      }));

  const evaluatedPoints: RouteSafetyCursorPoint[] = rawSamples.map((pt) => {
    const squatM = computeBarrassSquatMeters({
      speedKnots: effectiveSpeed,
      draftMeters: vessel.draftMeters,
      depthMeters: pt.depthM,
      blockCoefficient: navClass.blockCoefficient,
    });
    const netUkcM = Number((pt.depthM - (vessel.draftMeters + squatM + waveAllowanceM)).toFixed(2));
    return {
      distanceNm: Number(pt.distanceNm.toFixed(2)),
      depthM: Number(pt.depthM.toFixed(2)),
      squatM: Number(squatM.toFixed(2)),
      netUkcM,
      isShoal: netUkcM < navClass.minSafeUkcM,
    };
  });

  let minPt = evaluatedPoints[0];
  let shoalSegmentsCount = 0;
  for (const pt of evaluatedPoints) {
    if (pt.netUkcM < minPt.netUkcM) {
      minPt = pt;
    }
    if (pt.isShoal) {
      shoalSegmentsCount += 1;
    }
  }

  const clampedRatio = Math.min(1, Math.max(0, input.cursorProgressRatio ?? 0));
  const cursorIdx = Math.min(
    evaluatedPoints.length - 1,
    Math.round(clampedRatio * (evaluatedPoints.length - 1))
  );
  const cursorPoint = evaluatedPoints[cursorIdx];

  const minMarginM = Number((minPt.netUkcM - navClass.minSafeUkcM).toFixed(2));
  const ukcInvariantHolds = minPt.netUkcM >= navClass.minSafeUkcM;

  const status: RouteSafetyStatus = !ukcInvariantHolds
    ? 'CRITICAL_SHOAL'
    : minPt.netUkcM < navClass.cautionUkcM
      ? 'CAUTION'
      : 'SAFE';

  const proofSha = sha256HexSync(
    canonicalSerialize({
      vesselImo: vessel.imo,
      vesselClass: navClass.vesselClass,
      vesselDraftM: vessel.draftMeters,
      speedKnots: effectiveSpeed,
      waveAllowanceM,
      minUkcM: minPt.netUkcM,
      minMarginM,
      shoalSegmentsCount,
      ukcInvariantHolds,
    })
  );

  return {
    status,
    vesselImo: vessel.imo,
    vesselClass: navClass.vesselClass,
    vesselDraftM: vessel.draftMeters,
    hasRoRoRamp: navClass.hasRoRoRamp,
    cursorPoint,
    routeMinimum: {
      distanceNm: minPt.distanceNm,
      depthM: minPt.depthM,
      minUkcM: minPt.netUkcM,
      shoalSegmentsCount,
    },
    safetyProof: {
      ukcInvariantHolds,
      minMarginM,
      sha256: proofSha,
    },
    provenance: createProvenanceEnvelope({
      value: {
        status,
        minUkcM: minPt.netUkcM,
        squatAtCursorM: cursorPoint.squatM,
      },
      origin: 'COMPUTED_DETERMINISTIC',
      sourceUri: `caelus://safety/route-ukc/${vessel.imo}/${input.route.origin.unlocode}-${input.route.destination.unlocode}`,
      observedAtIso: clock.nowIso(),
      ttlSeconds: null,
      status: 'FRESH',
      clock,
    }),
    missingInputs: [],
    staleWarnings,
  };
}
