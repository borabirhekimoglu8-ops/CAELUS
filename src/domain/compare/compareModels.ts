/**
 * Prompt 27 (Part A.2) — Pure comparison builders for two ships or two ports.
 *
 * Reuses existing ship card / identity and port-entry / PortWatch data shapes.
 * Every cell carries a `TrustEvidenceChain` (for `TrustDot`) and an explicit source label.
 * Unknown or missing values are never fabricated or substituted with defaults.
 */
import type { TrustEvidenceChain } from '../trust/trustModel';
import type { VesselIdentityReply } from '../../contracts/vesselIdentity';
import type { VerifiedImoVessel } from '../../data/imoVesselsRegistry';
import type { MaritimePort } from '../../data/portsRegistry';
import type { PortEntryResponse } from '../../views/PortEntry/PortEntryPanel';

export type CompareModeKind = 'ships' | 'ports';

export type CompareRowLabelKey =
  | 'imo'
  | 'flag'
  | 'shipType'
  | 'buildYear'
  | 'grossTonnage'
  | 'deadweight'
  | 'loa'
  | 'beam'
  | 'draft'
  | 'mmsi'
  | 'callSign'
  | 'builder'
  | 'unlocode'
  | 'country'
  | 'coordinates'
  | 'authority'
  | 'pscRegime'
  | 'eca'
  | 'reqRequired'
  | 'reqConditional'
  | 'reqUnknown'
  | 'portDailyCalls';

export interface CompareCell {
  readonly value: string | null;
  readonly isUnknown: boolean;
  readonly evidence: TrustEvidenceChain;
  readonly sourceLabel: string | null;
}

export interface CompareRow {
  readonly id: CompareRowLabelKey;
  readonly labelKey: CompareRowLabelKey;
  readonly left: CompareCell;
  readonly right: CompareCell;
}

export interface CompareShipInput {
  readonly imo: string;
  readonly name: string | null;
  readonly flagIso2?: string | null;
  readonly shipType?: string | null;
  readonly buildYear?: number | null;
  readonly grossTonnage?: number | null;
  readonly deadweightT?: number | null;
  readonly loaMeters?: number | null;
  readonly beamMeters?: number | null;
  readonly draftMeters?: number | null;
  readonly mmsi?: string | number | null;
  readonly callSign?: string | null;
  readonly builder?: string | null;
  readonly observedUtc?: string | null;
  readonly sourceLabel: string;
  readonly sourceUrl?: string | null;
  readonly officialSource: boolean;
  readonly sourceCount: number;
  readonly method: string;
}

export interface ComparePortActivityInput {
  readonly avgDailyCalls30d: number | null;
  readonly observedUtc: string | null;
  readonly sourceLabel: string;
  readonly sourceUrl: string | null;
}

export interface ComparePortInput {
  readonly unlocode: string;
  readonly name: string | null;
  readonly countryIso2?: string | null;
  readonly lat?: number | null;
  readonly lon?: number | null;
  readonly authorityName?: string | null;
  readonly authorityUrl?: string | null;
  readonly pscRegimeName?: string | null;
  readonly pscRegimeUrl?: string | null;
  readonly ecaStatus?: 'inside' | 'outside' | 'uncertain' | null;
  readonly ecaZoneName?: string | null;
  readonly requirementSummary?: {
    readonly required: number;
    readonly conditional: number;
    readonly upcoming: number;
    readonly unknown: number;
  } | null;
  readonly activity?: ComparePortActivityInput | null;
  readonly observedUtc?: string | null;
  readonly sourceLabel: string;
  readonly sourceUrl?: string | null;
  readonly officialSource: boolean;
  readonly sourceCount: number;
  readonly method: string;
}

function unknownCell(sourceLabel: string | null = null): CompareCell {
  return {
    value: null,
    isUnknown: true,
    sourceLabel,
    evidence: {
      sourceLabel: sourceLabel ?? 'none',
      sourceUrl: null,
      observedUtc: null,
      method: 'missing',
      sourceCount: 0,
      officialSource: false,
      isUnknown: true,
    },
  };
}

function knownCell(
  value: string,
  meta: {
    sourceLabel: string;
    sourceUrl?: string | null;
    observedUtc?: string | null;
    method: string;
    sourceCount: number;
    officialSource: boolean;
    isEstimate?: boolean;
  }
): CompareCell {
  return {
    value,
    isUnknown: false,
    sourceLabel: meta.sourceLabel,
    evidence: {
      sourceLabel: meta.sourceLabel,
      sourceUrl: meta.sourceUrl ?? null,
      observedUtc: meta.observedUtc ?? null,
      method: meta.method,
      sourceCount: meta.sourceCount,
      officialSource: meta.officialSource,
      isEstimate: meta.isEstimate ?? false,
      isUnknown: false,
    },
  };
}

function fmtNum(v: number | null | undefined, unit?: string, digits = 1): string | null {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return null;
  const formatted = Number.isInteger(v) ? String(v) : v.toFixed(digits);
  return unit ? `${formatted} ${unit}` : formatted;
}

function fmtCount(v: number | null | undefined): string | null {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return null;
  return String(Math.round(v));
}

function fmtStr(v: string | number | null | undefined): string | null {
  if (v === null || v === undefined) return null;
  const trimmed = String(v).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function shipFieldCell(ship: CompareShipInput | null, val: string | null): CompareCell {
  if (!ship || val === null) return unknownCell();
  return knownCell(val, {
    sourceLabel: ship.sourceLabel,
    sourceUrl: ship.sourceUrl,
    observedUtc: ship.observedUtc,
    method: ship.method,
    sourceCount: ship.sourceCount,
    officialSource: ship.officialSource,
  });
}

export function buildShipComparisonRows(
  left: CompareShipInput | null,
  right: CompareShipInput | null
): CompareRow[] {
  const mk = (
    id: CompareRowLabelKey,
    pick: (s: CompareShipInput | null) => string | null
  ): CompareRow => ({
    id,
    labelKey: id,
    left: shipFieldCell(left, pick(left)),
    right: shipFieldCell(right, pick(right)),
  });

  return [
    mk('imo', (s) => fmtStr(s?.imo)),
    mk('flag', (s) => fmtStr(s?.flagIso2)?.toUpperCase() ?? null),
    mk('shipType', (s) => fmtStr(s?.shipType)),
    mk('buildYear', (s) =>
      typeof s?.buildYear === 'number' && Number.isFinite(s.buildYear) && s.buildYear > 1800
        ? String(Math.round(s.buildYear))
        : null
    ),
    mk('grossTonnage', (s) => fmtNum(s?.grossTonnage, 'GT', 0)),
    mk('deadweight', (s) => fmtNum(s?.deadweightT, 't', 0)),
    mk('loa', (s) => fmtNum(s?.loaMeters, 'm', 1)),
    mk('beam', (s) => fmtNum(s?.beamMeters, 'm', 1)),
    mk('draft', (s) => fmtNum(s?.draftMeters, 'm', 2)),
    mk('mmsi', (s) => fmtStr(s?.mmsi)),
    mk('callSign', (s) => fmtStr(s?.callSign)),
    mk('builder', (s) => fmtStr(s?.builder)),
  ];
}

function portBaseCell(port: ComparePortInput | null, val: string | null, overrideUrl?: string | null): CompareCell {
  if (!port || val === null) return unknownCell();
  return knownCell(val, {
    sourceLabel: port.sourceLabel,
    sourceUrl: overrideUrl ?? port.sourceUrl ?? null,
    observedUtc: port.observedUtc,
    method: port.method,
    sourceCount: port.sourceCount,
    officialSource: port.officialSource,
  });
}

function portActivityCell(port: ComparePortInput | null): CompareCell {
  const act = port?.activity;
  if (!act || typeof act.avgDailyCalls30d !== 'number' || !Number.isFinite(act.avgDailyCalls30d)) {
    return unknownCell();
  }
  return knownCell(act.avgDailyCalls30d.toFixed(1), {
    sourceLabel: act.sourceLabel,
    sourceUrl: act.sourceUrl,
    observedUtc: act.observedUtc,
    method: 'satellite-ais-estimate',
    sourceCount: 1,
    officialSource: false,
    isEstimate: true,
  });
}

export interface PortEcaLabels {
  readonly inside: string;
  readonly outside: string;
  readonly uncertain: string;
}

export function buildPortComparisonRows(
  left: ComparePortInput | null,
  right: ComparePortInput | null,
  ecaLabels: PortEcaLabels = { inside: 'Inside ECA', outside: 'Outside ECA', uncertain: 'uncertain' }
): CompareRow[] {
  const fmtCoords = (p: ComparePortInput | null): string | null => {
    if (
      !p ||
      typeof p.lat !== 'number' ||
      typeof p.lon !== 'number' ||
      !Number.isFinite(p.lat) ||
      !Number.isFinite(p.lon)
    ) {
      return null;
    }
    return `${p.lat.toFixed(3)}°, ${p.lon.toFixed(3)}°`;
  };

  const fmtEca = (p: ComparePortInput | null): string | null => {
    if (!p?.ecaStatus) return null;
    if (p.ecaStatus === 'inside') {
      return p.ecaZoneName ? `${ecaLabels.inside} (${p.ecaZoneName})` : ecaLabels.inside;
    }
    if (p.ecaStatus === 'outside') return ecaLabels.outside;
    return ecaLabels.uncertain;
  };

  return [
    {
      id: 'unlocode',
      labelKey: 'unlocode',
      left: portBaseCell(left, fmtStr(left?.unlocode)?.toUpperCase() ?? null),
      right: portBaseCell(right, fmtStr(right?.unlocode)?.toUpperCase() ?? null),
    },
    {
      id: 'country',
      labelKey: 'country',
      left: portBaseCell(left, fmtStr(left?.countryIso2)?.toUpperCase() ?? null),
      right: portBaseCell(right, fmtStr(right?.countryIso2)?.toUpperCase() ?? null),
    },
    {
      id: 'coordinates',
      labelKey: 'coordinates',
      left: portBaseCell(left, fmtCoords(left)),
      right: portBaseCell(right, fmtCoords(right)),
    },
    {
      id: 'authority',
      labelKey: 'authority',
      left: portBaseCell(left, fmtStr(left?.authorityName), left?.authorityUrl),
      right: portBaseCell(right, fmtStr(right?.authorityName), right?.authorityUrl),
    },
    {
      id: 'pscRegime',
      labelKey: 'pscRegime',
      left: portBaseCell(left, fmtStr(left?.pscRegimeName), left?.pscRegimeUrl),
      right: portBaseCell(right, fmtStr(right?.pscRegimeName), right?.pscRegimeUrl),
    },
    {
      id: 'eca',
      labelKey: 'eca',
      left: portBaseCell(left, fmtEca(left)),
      right: portBaseCell(right, fmtEca(right)),
    },
    {
      id: 'reqRequired',
      labelKey: 'reqRequired',
      left: portBaseCell(left, fmtCount(left?.requirementSummary?.required)),
      right: portBaseCell(right, fmtCount(right?.requirementSummary?.required)),
    },
    {
      id: 'reqConditional',
      labelKey: 'reqConditional',
      left: portBaseCell(left, fmtCount(left?.requirementSummary?.conditional)),
      right: portBaseCell(right, fmtCount(right?.requirementSummary?.conditional)),
    },
    {
      id: 'reqUnknown',
      labelKey: 'reqUnknown',
      left: portBaseCell(left, fmtCount(left?.requirementSummary?.unknown)),
      right: portBaseCell(right, fmtCount(right?.requirementSummary?.unknown)),
    },
    {
      id: 'portDailyCalls',
      labelKey: 'portDailyCalls',
      left: portActivityCell(left),
      right: portActivityCell(right),
    },
  ];
}

export function shipIdentityToCompareInput(
  reply: VesselIdentityReply,
  fallbackSourceLabel: string
): CompareShipInput {
  const srcIds = reply.sources.map((s) => s.id).filter(Boolean);
  const sourceLabel = srcIds.length > 0 ? srcIds.join(' + ') : fallbackSourceLabel;
  return {
    imo: String(reply.imo),
    name: reply.name,
    flagIso2: reply.flagIso2,
    shipType: reply.shipClass,
    buildYear: reply.buildYear,
    grossTonnage: reply.grossTonnage,
    deadweightT: null,
    loaMeters: typeof reply.loaMm === 'number' && reply.loaMm > 0 ? reply.loaMm / 1000 : null,
    beamMeters: typeof reply.beamMm === 'number' && reply.beamMm > 0 ? reply.beamMm / 1000 : null,
    draftMeters: typeof reply.draftMm === 'number' && reply.draftMm > 0 ? reply.draftMm / 1000 : null,
    mmsi: reply.mmsi,
    callSign: reply.callSign,
    builder: reply.builder,
    observedUtc: reply.fetchedAtUtc,
    sourceLabel,
    sourceUrl: reply.sources[0]?.url ?? null,
    officialSource: reply.sources.length > 0,
    sourceCount: reply.sources.length,
    method: 'official-imo-identity',
  };
}

export function vaultVesselToCompareInput(
  vessel: VerifiedImoVessel,
  sourceLabel: string
): CompareShipInput {
  return {
    imo: vessel.imo,
    name: vessel.name || null,
    flagIso2: vessel.flag || null,
    shipType: vessel.vesselClassLabel || vessel.hullType || null,
    buildYear: vessel.yearBuilt > 1800 ? vessel.yearBuilt : null,
    grossTonnage: vessel.grossTonnage > 0 ? vessel.grossTonnage : null,
    deadweightT: null,
    loaMeters: vessel.loaMeters > 0 ? vessel.loaMeters : null,
    beamMeters: vessel.beamMeters > 0 ? vessel.beamMeters : null,
    draftMeters: vessel.draftMeters > 0 ? vessel.draftMeters : null,
    mmsi: vessel.mmsi || null,
    callSign: null,
    builder: vessel.builder || null,
    observedUtc: null,
    sourceLabel,
    sourceUrl: null,
    officialSource: false,
    sourceCount: 1,
    method: 'local-fleet-vault',
  };
}

export function portEntryToCompareInput(
  entry: PortEntryResponse,
  sourceLabel: string,
  activity?: ComparePortActivityInput | null
): ComparePortInput {
  const ecaStatus: ComparePortInput['ecaStatus'] =
    entry.eca.inside === true
      ? 'inside'
      : entry.eca.inside === false
        ? 'outside'
        : 'uncertain';
  const ecaZoneName = entry.eca.area ?? null;
  return {
    unlocode: entry.port.unlocode,
    name: entry.port.name,
    countryIso2: entry.port.countryIso2,
    lat: entry.port.lat,
    lon: entry.port.lon,
    authorityName: entry.port.authority?.name ?? null,
    authorityUrl: entry.port.authority?.url ?? null,
    pscRegimeName: entry.port.pscRegime?.name ?? null,
    pscRegimeUrl: entry.port.pscRegime?.url ?? null,
    ecaStatus,
    ecaZoneName,
    requirementSummary: entry.summary,
    activity: activity ?? null,
    observedUtc: entry.fetchedAtUtc,
    sourceLabel,
    sourceUrl: entry.port.authority?.url ?? entry.port.pscRegime?.url ?? null,
    officialSource: entry.port.found,
    sourceCount: entry.port.found ? 1 : 0,
    method: 'port-entry-rules',
  };
}

export function maritimePortToCompareInput(
  port: MaritimePort,
  sourceLabel: string,
  activity?: ComparePortActivityInput | null
): ComparePortInput {
  return {
    unlocode: port.unlocode,
    name: port.name,
    countryIso2: port.country ?? null,
    lat: port.lat,
    lon: port.lon,
    authorityName: null,
    authorityUrl: null,
    pscRegimeName: null,
    pscRegimeUrl: null,
    ecaStatus: typeof port.ecaZone === 'boolean' ? (port.ecaZone ? 'inside' : 'outside') : null,
    ecaZoneName: null,
    requirementSummary: null,
    activity: activity ?? null,
    observedUtc: null,
    sourceLabel,
    sourceUrl: null,
    officialSource: true,
    sourceCount: 1,
    method: 'unlocode-directory',
  };
}
