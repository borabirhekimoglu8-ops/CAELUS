/**
 * Ship log for the Fleet Studio card panel: everything the app has actually recorded about one ship,
 * merged into one timeline (newest first). Nothing is invented; a source with no records adds nothing.
 *
 * Sources today:
 *   - fleet vault: when the ship was sealed into the fleet, its 3D model and Ed25519 seal;
 *   - photo store: when the ship's own photos were uploaded;
 *   - deck logbook: signed deck log rows recorded for this IMO.
 */
import { loadVesselOtherSidePhoto, loadVesselPhoto } from '../../core/vesselPhotoStore';
import { listDeckLogbookRecordsForImo } from '../../corporate/gbrainPgliteStore';
import type { SealedFleetVesselRecord } from '../../data/fleetVaultStore';

export type StudioShipLogKind = 'fleet' | 'model' | 'photo' | 'deck';

export interface StudioShipLogEntry {
  id: string;
  atIso: string;
  kind: StudioShipLogKind;
  /** Locale-neutral key of the event, turned into words by the panel. */
  event: 'sealed' | 'model' | 'photo' | 'photo-other' | 'deck';
  /** Free text recorded with the event (deck log row) or measured values. */
  detail: string;
  /** Short signature or hash recorded with the event, when there is one. */
  signature: string | null;
}

const fmtBytes = (n: number): string => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function vaultLogEntries(rec: SealedFleetVesselRecord | null | undefined): StudioShipLogEntry[] {
  if (!rec || !rec.sealedAtIso) return [];
  const out: StudioShipLogEntry[] = [
    {
      id: `sealed-${rec.imo}`,
      atIso: rec.sealedAtIso,
      kind: 'fleet',
      event: 'sealed',
      detail: [rec.companyLegalName, rec.flag, rec.classificationSociety].filter(Boolean).join(' · '),
      signature: rec.ed25519SignatureHex ? rec.ed25519SignatureHex.slice(0, 16) : null,
    },
  ];
  if (rec.triangleCount > 0 || rec.sizeBytes > 0) {
    out.push({
      id: `model-${rec.imo}`,
      atIso: rec.sealedAtIso,
      kind: 'model',
      event: 'model',
      detail: [
        rec.triangleCount > 0 ? `${rec.triangleCount.toLocaleString('en-US')} tris` : '',
        rec.sizeBytes > 0 ? fmtBytes(rec.sizeBytes) : '',
        rec.loaMeters > 0 ? `${rec.loaMeters} × ${rec.beamMeters} × ${rec.draftMeters} m` : '',
      ]
        .filter(Boolean)
        .join(' · '),
      signature: rec.glbSha256 ? rec.glbSha256.slice(0, 16) : null,
    });
  }
  return out;
}

export function sortShipLog(entries: StudioShipLogEntry[]): StudioShipLogEntry[] {
  return entries
    .filter((e) => e.atIso && !Number.isNaN(Date.parse(e.atIso)))
    .sort((a, b) => Date.parse(b.atIso) - Date.parse(a.atIso));
}

export async function loadStudioShipLog(
  imo: string,
  vaultRecord: SealedFleetVesselRecord | null | undefined,
): Promise<StudioShipLogEntry[]> {
  const entries: StudioShipLogEntry[] = [...vaultLogEntries(vaultRecord)];
  const [photo, other, deck] = await Promise.all([
    loadVesselPhoto(imo).catch(() => null),
    loadVesselOtherSidePhoto(imo).catch(() => null),
    listDeckLogbookRecordsForImo(imo).catch(() => []),
  ]);
  if (photo?.savedAtUtc) {
    entries.push({ id: `photo-${imo}`, atIso: photo.savedAtUtc, kind: 'photo', event: 'photo', detail: photo.name, signature: null });
  }
  if (other?.savedAtUtc) {
    entries.push({ id: `photo-other-${imo}`, atIso: other.savedAtUtc, kind: 'photo', event: 'photo-other', detail: other.name, signature: null });
  }
  for (const row of deck) {
    entries.push({
      id: `deck-${row.id}`,
      atIso: row.recorded_at,
      kind: 'deck',
      event: 'deck',
      detail: [row.event_time, row.official_row].filter(Boolean).join(' · '),
      signature: row.signature_hex ? row.signature_hex.slice(0, 16) : null,
    });
  }
  return sortShipLog(entries);
}
