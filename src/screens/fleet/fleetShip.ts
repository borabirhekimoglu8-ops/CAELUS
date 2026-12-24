/** One ship of the user's fleet as this screen needs it. Unknown stays null; nothing stands in for it. */
import { companyApi, type ApiShip } from '../../data/companyApi';
import { sealedRecordToVerifiedImoVessel, type SealedFleetVesselRecord } from '../../data/fleetVaultStore';
import type { VerifiedImoVessel } from '../../data/imoVesselsRegistry';
import { loadVesselPhoto } from '../../core/vesselPhotoStore';
import { getDraftManualKeys, loadOnboardedShipMeta, parsePositiveNumber, type FirstRunDraftState, type FirstRunFieldKey } from '../../domain/onboarding/firstRunModel';
import type { ShipKind } from '../../naval/shipyard/types';
import { kindOfType } from './yard';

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
  /** Fields somebody typed in; the rest came from a registry. Null when that was not written down. */
  readonly typedIn: readonly FirstRunFieldKey[] | null;
  /** Registries the particulars came from. */
  readonly sources: readonly string[];
  /** The photo's author and licence, when it came from an open archive. */
  readonly credit: { readonly text: string; readonly url: string | null } | null;
  readonly photo: () => Promise<Blob | null>;
  /** For the rest of the app, when the ship is sealed on this device. */
  readonly vessel: VerifiedImoVessel | null;
}

const positive = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

function noted(imo: string): Pick<FleetShip, 'typedIn' | 'sources' | 'credit'> {
  const meta = loadOnboardedShipMeta(imo);
  if (!meta) return { typedIn: null, sources: [], credit: null };
  const keys = Object.keys(meta.fieldProvenance) as FirstRunFieldKey[];
  return {
    typedIn: keys.filter((k) => meta.fieldProvenance[k] === 'manual'),
    sources: [...new Set(keys.filter((k) => meta.fieldProvenance[k] === 'official').map((k) => meta.fieldSources[k]).filter((s): s is string => Boolean(s)))],
    credit: meta.photo && { text: `${meta.photo.artist}, ${meta.photo.license}`, url: meta.photo.pageUrl },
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
    typedIn: null, sources: [], credit: null,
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
  return {
    imo: draft.imo, name: f.name.value.trim() || `IMO ${draft.imo}`, mmsi: draft.mmsi, flag: f.flagIso2.value.trim().toUpperCase() || null,
    typeText: draft.shipType, kind: kind ?? kindOfType(draft.shipType),
    lengthM: parsePositiveNumber(f.loaMeters.value), beamM: parsePositiveNumber(f.beamMeters.value), draftM: parsePositiveNumber(f.draftMeters.value),
    grossTonnage: parsePositiveNumber(f.grossTonnage.value), buildYear: parsePositiveNumber(f.buildYear.value),
    typedIn: getDraftManualKeys(draft), sources: draft.sources.map((s) => s.id),
    credit: draft.photo && { text: `${draft.photo.artist}, ${draft.photo.license}`, url: draft.photo.pageUrl },
    photo: () => fetchBlob(draft.photo?.url ?? null),
    vessel: null,
  };
}
