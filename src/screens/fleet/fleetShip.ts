/** One ship of the user's fleet as this screen needs it. Unknown stays null; nothing stands in for it. */
import { companyApi, type ApiShip } from '../../data/companyApi';
import { sealedRecordToVerifiedImoVessel, type SealedFleetVesselRecord } from '../../data/fleetVaultStore';
import type { VerifiedImoVessel } from '../../data/imoVesselsRegistry';
import { loadVesselPhoto } from '../../core/vesselPhotoStore';
import {
  FIRST_RUN_FIELD_ORDER,
  getDraftManualKeys,
  loadOnboardedShipMeta,
  parsePositiveNumber,
  type FirstRunDraftState,
  type FirstRunFieldKey,
} from '../../domain/onboarding/firstRunModel';
import type { ShipKind } from '../../naval/shipyard/types';
import type { FleetCopy } from './fleetCopy';
import { kindOfType } from './yard';

export type DimensionProvenance = 'official' | 'manual' | 'unknown';

export interface FleetShip {
  readonly imo: string;
  readonly name: string;
  readonly mmsi: string | null;
  readonly flag: string | null;
  readonly typeText: string | null;
  readonly kind: ShipKind | null;
  readonly lengthM: number | null;
  readonly beamM: number | null;
  readonly draftM: number | null;
  readonly grossTonnage: number | null;
  readonly buildYear: number | null;
  /** Fields somebody typed in; null when provenance was not recorded. */
  readonly typedIn: readonly FirstRunFieldKey[] | null;
  /** Fields explicitly verified against an official open registry; empty when unverified. */
  readonly officialFields?: readonly FirstRunFieldKey[];
  /** Registries the verified official particulars came from. */
  readonly sources: readonly string[];
  /** The photo's author and licence, when it came from an open archive. */
  readonly credit: { readonly text: string; readonly url: string | null } | null;
  readonly photo: () => Promise<Blob | null>;
  /** For the rest of the app, when the ship is sealed on this device. */
  readonly vessel: VerifiedImoVessel | null;
}

const DIM_KEYS: readonly FirstRunFieldKey[] = ['loaMeters', 'beamMeters', 'draftMeters'];

/**
 * Determines whether a ship's principal dimensions (LOA, beam, draught) genuinely came from an
 * official registry, were typed by hand, or have no verified provenance ("unknown" / "bilinmiyor").
 * Unverified or fallback dimensions are NEVER labelled `'official'`.
 */
export function dimensionProvenanceOf(ship: Pick<FleetShip, 'lengthM' | 'beamM' | 'draftM' | 'typedIn' | 'officialFields' | 'sources'>): DimensionProvenance {
  if (!ship.lengthM || !ship.beamM || !ship.draftM) return 'unknown';
  if (ship.typedIn?.some((k) => DIM_KEYS.includes(k))) return 'manual';
  const official = ship.officialFields;
  if (official && DIM_KEYS.every((k) => official.includes(k)) && ship.sources.length > 0) return 'official';
  // Backwards compatibility with legacy mocks where `officialFields` was omitted but `typedIn` is an explicit empty list AND `sources` is non-empty.
  if (official === undefined && ship.typedIn !== null && ship.typedIn.length === 0 && ship.sources.length > 0) return 'official';
  return 'unknown';
}

export function fieldProvenanceNote(ship: FleetShip, key: FirstRunFieldKey, copy: FleetCopy): string | null {
  if (ship.typedIn?.includes(key)) return copy.identity.typedIn;
  const isOfficial =
    ship.officialFields !== undefined
      ? ship.officialFields.includes(key) && ship.sources.length > 0
      : ship.typedIn !== null && !ship.typedIn.includes(key) && ship.sources.length > 0;
  if (isOfficial) return ship.sources.join(', ');
  return copy.identity.sourceUnknown;
}

const positive = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

function noted(imo: string): Pick<FleetShip, 'typedIn' | 'officialFields' | 'sources' | 'credit'> {
  const meta = loadOnboardedShipMeta(imo);
  if (!meta) return { typedIn: null, officialFields: [], sources: [], credit: null };
  const keys = Object.keys(meta.fieldProvenance) as FirstRunFieldKey[];
  const officialFields = keys.filter((k) => meta.fieldProvenance[k] === 'official' && Boolean(meta.fieldSources[k]));
  return {
    typedIn: keys.filter((k) => meta.fieldProvenance[k] === 'manual'),
    officialFields,
    sources: [...new Set(officialFields.map((k) => meta.fieldSources[k]).filter((s): s is string => Boolean(s)))],
    credit: meta.photo && { text: `${meta.photo.artist}, ${meta.photo.license}`, url: meta.photo.pageUrl },
  };
}

const API_FIELD_MAP: ReadonlyArray<readonly [apiKey: string, fieldKey: FirstRunFieldKey]> = [
  ['name', 'name'],
  ['flag_iso2', 'flagIso2'],
  ['gross_tonnage', 'grossTonnage'],
  ['build_year', 'buildYear'],
  ['loa_m', 'loaMeters'],
  ['beam_m', 'beamMeters'],
  ['draft_m', 'draftMeters'],
];

function companyProvenance(row: ApiShip): Pick<FleetShip, 'typedIn' | 'officialFields' | 'sources' | 'credit'> {
  const local = noted(row.imo);
  const fs = row.field_sources;
  if (!fs || Object.keys(fs).length === 0) return local;
  const typedIn: FirstRunFieldKey[] = [];
  const officialFields: FirstRunFieldKey[] = [];
  for (const [apiKey, fieldKey] of API_FIELD_MAP) {
    if (fs[apiKey] === 'manual') typedIn.push(fieldKey);
    else if (fs[apiKey] === 'official' && local.sources.length > 0) officialFields.push(fieldKey);
  }
  return {
    typedIn,
    officialFields,
    sources: officialFields.length > 0 ? local.sources : [],
    credit: local.credit,
  };
}

const fetchBlob = async (url: string | null): Promise<Blob | null> => {
  if (!url) return null;
  try {
    const answer = await fetch(url);
    return answer.ok ? await answer.blob() : null;
  } catch {
    return null;
  }
};

export function sealedShip(rec: SealedFleetVesselRecord): FleetShip {
  return {
    imo: rec.imo, name: rec.name, mmsi: rec.mmsi || null, flag: rec.flag || null, typeText: rec.shipTypeText ?? null,
    kind: kindOfType(rec.shipTypeText, rec.hullArchetype),
    lengthM: positive(rec.loaMeters), beamM: positive(rec.beamMeters), draftM: positive(rec.draftMeters),
    grossTonnage: positive(rec.grossTonnage), buildYear: positive(rec.yearBuilt),
    ...noted(rec.imo),
    photo: async () => (await loadVesselPhoto(rec.imo))?.blob ?? fetchBlob(rec.photoPreviewDataUrl),
    vessel: sealedRecordToVerifiedImoVessel(rec),
  };
}

export function companyShip(row: ApiShip, companyId: string): FleetShip {
  return {
    imo: row.imo, name: row.name || `IMO ${row.imo}`, mmsi: row.mmsi ? String(row.mmsi) : null, flag: text(row.flag_iso2)?.toUpperCase() ?? null,
    typeText: text(row.ship_type), kind: kindOfType(text(row.ship_type)),
    lengthM: positive(row.loa_m), beamM: positive(row.beam_m), draftM: positive(row.draft_m),
    grossTonnage: positive(row.gross_tonnage), buildYear: positive(row.build_year),
    ...companyProvenance(row),
    photo: async () => {
      if (!row.primary_photo_id) return (await loadVesselPhoto(row.imo))?.blob ?? null;
      return companyApi.photoBlob(companyId, row.id, String(row.primary_photo_id)).catch(() => null);
    },
    vessel: null,
  };
}

/** A ship that is still being added, from what the registries answered and what the user typed. */
export function draftShip(draft: FirstRunDraftState, kind: ShipKind | null): FleetShip {
  const f = draft.fields;
  const officialFields = FIRST_RUN_FIELD_ORDER.filter((k) => f[k].provenance === 'official' && Boolean(f[k].sourceId));
  return {
    imo: draft.imo, name: f.name.value.trim() || `IMO ${draft.imo}`, mmsi: draft.mmsi, flag: f.flagIso2.value.trim().toUpperCase() || null,
    typeText: draft.shipType, kind: kind ?? kindOfType(draft.shipType),
    lengthM: parsePositiveNumber(f.loaMeters.value), beamM: parsePositiveNumber(f.beamMeters.value), draftM: parsePositiveNumber(f.draftMeters.value),
    grossTonnage: parsePositiveNumber(f.grossTonnage.value), buildYear: parsePositiveNumber(f.buildYear.value),
    typedIn: getDraftManualKeys(draft),
    officialFields,
    sources: [...new Set(officialFields.map((k) => f[k].sourceId).filter((s): s is string => Boolean(s)))],
    credit: draft.photo && { text: `${draft.photo.artist}, ${draft.photo.license}`, url: draft.photo.pageUrl },
    photo: () => fetchBlob(draft.photo?.url ?? null),
    vessel: null,
  };
}
