import {
  evaluateColregsCpaTarget,
  type OwnShipKinematicState,
  type AisTargetVessel,
  type ColregsCpaAssessment,
} from '../../map/ColregsCpaLayer';

import { projectFleet, bandFor, type FutureViewVessel, type ErrorBand } from '../seaTwin/futureView';
import { type SeaTwinAccuracy, type SeaTwinHorizon } from '../seaTwin/accuracy';
import { type SeaTwinAreaId } from '../seaTwin/areas';
import { type ProjectionContext } from '../seaTwin/project';
import { SEA_TWIN_HORIZONS_H } from '../seaTwin/accuracy';
import { isCaelusFeatureFlag } from '../flags/featureFlags';

export interface CpaRiskCard {
  mmsi: string;
  name: string;
  cpaNm: number;
  tcpaMinutes: number;
  method: 'stationary' | 'route' | 'dead_reckoning' | 'colregs_live';
  errorBand: ErrorBand | null;
  source: 'sea_twin_projected' | 'live_ais_colregs';
  timestamp: string;
  horizonH: SeaTwinHorizon;
  area: SeaTwinAreaId;
  riskLevel: 'critical' | 'warning' | 'safe';
  situation: ColregsCpaAssessment['situation'];
  responsibility: ColregsCpaAssessment['responsibility'];
}

export interface CpaRiskInput {
  ownShip: OwnShipKinematicState;
  liveAisTargets: readonly AisTargetVessel[];
  seaTwinVessels: readonly FutureViewVessel[];
  seaTwinAccuracy: Pick<SeaTwinAccuracy, 'buckets' | 'minSamplesToShow' | 'measuredHorizons'>;
  projectionContext: ProjectionContext;
  nowMs: number;
  horizonH: SeaTwinHorizon;
  flags: Record<string, boolean>;
}

function isSeaTwinBetaEnabled(flags: Record<string, boolean>): boolean {
  return isCaelusFeatureFlag('sea_twin_beta') && flags['sea_twin_beta'] === true;
}

function hasMeasuredBand(
  accuracy: Pick<SeaTwinAccuracy, 'buckets' | 'minSamplesToShow' | 'measuredHorizons'>,
  area: SeaTwinAreaId,
  horizonH: SeaTwinHorizon,
  method: 'stationary' | 'route' | 'dead_reckoning'
): boolean {
  const band = bandFor(accuracy, area, horizonH, method);
  return band !== null && band.n >= accuracy.minSamplesToShow;
}

export function assessCpaRisk(input: CpaRiskInput): CpaRiskCard[] {
  const {
    ownShip,
    liveAisTargets,
    seaTwinVessels,
    seaTwinAccuracy,
    projectionContext,
    nowMs,
    horizonH,
    flags,
  } = input;

  const cards: CpaRiskCard[] = [];
  const timestamp = new Date(nowMs).toISOString();

  if (!SEA_TWIN_HORIZONS_H.includes(horizonH)) {
    return cards;
  }

  for (const target of liveAisTargets) {
    const assessment = evaluateColregsCpaTarget(ownShip, target);
    cards.push({
      mmsi: target.mmsi,
      name: target.name,
      cpaNm: assessment.cpaNm,
      tcpaMinutes: assessment.tcpaMinutes,
      method: 'colregs_live',
      errorBand: null,
      source: 'live_ais_colregs',
      timestamp,
      horizonH,
      area: 'live' as SeaTwinAreaId,
      riskLevel: assessment.riskLevel,
      situation: assessment.situation,
      responsibility: assessment.responsibility,
    });
  }

  if (!isSeaTwinBetaEnabled(flags)) {
    return cards;
  }

  const projected = projectFleet(seaTwinVessels, horizonH, seaTwinAccuracy, nowMs, projectionContext);

  for (const item of projected) {
    if (item.kind !== 'projected') continue;

    const { mmsi, name, area, method, lat, lon, band } = item;

    if (!hasMeasuredBand(seaTwinAccuracy, area, horizonH, method)) {
      continue;
    }

    const syntheticTarget: AisTargetVessel = {
      mmsi,
      imo: undefined,
      name,
      position: [lon, lat],
      cogDeg: 0,
      sogKnots: 0,
      loaMeters: 100,
      vesselTypeTr: '',
    };

    const assessment = evaluateColregsCpaTarget(ownShip, syntheticTarget);

    cards.push({
      mmsi,
      name,
      cpaNm: assessment.cpaNm,
      tcpaMinutes: assessment.tcpaMinutes,
      method,
      errorBand: band,
      source: 'sea_twin_projected',
      timestamp,
      horizonH,
      area,
      riskLevel: assessment.riskLevel,
      situation: assessment.situation,
      responsibility: assessment.responsibility,
    });
  }

  return cards;
}

export function filterRiskCardsByHorizon(
  cards: readonly CpaRiskCard[],
  horizonH: SeaTwinHorizon
): CpaRiskCard[] {
  return cards.filter((c) => c.horizonH === horizonH);
}

export function filterRiskCardsByRiskLevel(
  cards: readonly CpaRiskCard[],
  level: CpaRiskCard['riskLevel']
): CpaRiskCard[] {
  return cards.filter((c) => c.riskLevel === level);
}

export function sortRiskCardsByCpa(cards: readonly CpaRiskCard[]): CpaRiskCard[] {
  return [...cards].sort((a, b) => a.cpaNm - b.cpaNm);
}

export function sortRiskCardsByTcpa(cards: readonly CpaRiskCard[]): CpaRiskCard[] {
  return [...cards].sort((a, b) => a.tcpaMinutes - b.tcpaMinutes);
}