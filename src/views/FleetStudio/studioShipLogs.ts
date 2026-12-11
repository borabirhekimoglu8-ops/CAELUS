/**
 * Ship log for the Fleet Studio card panel: everything the app has actually recorded about one ship,
 * merged into one timeline (newest first). Nothing is invented; a source with no records adds nothing.
 *
 * Sources today:
 *   - fleet vault: when the ship was sealed into the fleet, its 3D model and Ed25519 seal;
 *   - photo store: when the ship's own photos were uploaded;
 *   - deck logbook: signed deck log rows recorded for this IMO;
 *   - certificates: certificates entered for this IMO in port entry;
 *   - company registry: when the ship was entered in the company fleet and its uploaded photos.
 */
import { loadVesselOtherSidePhoto, loadVesselPhoto } from '../../core/vesselPhotoStore';
import { listDeckLogbookRecordsForImo } from '../../corporate/gbrainPgliteStore';
import type { SealedFleetVesselRecord } from '../../data/fleetVaultStore';
import { loadShipCertificates } from '../../data/browserCertificateStore';
import { certificateKind } from '../../domain/portEntry/certificateTracker';
import { companyApi } from '../../data/companyApi';

export type StudioShipLogKind = 'fleet' | 'model' | 'photo' | 'deck' | 'certificate';

export interface StudioShipLogEntry {
  id: string;
  atIso: string;
  kind: StudioShipLogKind;
  /** Locale-neutral key of the event, turned into words by the panel. */
  event: 'sealed' | 'model' | 'photo' | 'photo-other' | 'deck' | 'certificate' | 'registered';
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

export interface StudioShipLogOptions {
  /** Ship row in the company fleet, when the ship came from the company registry. */
  company?: { companyId: string; shipId: string } | null;
  locale?: 'tr' | 'en' | 'el' | 'fr';
}

export async function loadStudioShipLog(
  imo: string,
  vaultRecord: SealedFleetVesselRecord | null | undefined,
  opts: StudioShipLogOptions = {},
): Promise<StudioShipLogEntry[]> {
  const entries: StudioShipLogEntry[] = [...vaultLogEntries(vaultRecord)];
  const lang = opts.locale === 'tr' ? 'tr' : 'en';
  const [photo, other, deck, registry] = await Promise.all([
    loadVesselPhoto(imo).catch(() => null),
    loadVesselOtherSidePhoto(imo).catch(() => null),
    listDeckLogbookRecordsForImo(imo).catch(() => []),
    opts.company ? companyApi.ship(opts.company.companyId, opts.company.shipId).catch(() => null) : Promise.resolve(null),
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
  for (const cert of loadShipCertificates(imo)) {
    const title = certificateKind(cert.kind)?.title[lang] ?? cert.customTitle ?? cert.kind;
    entries.push({
      id: `cert-${cert.id}`,
      atIso: cert.createdAtUtc,
      kind: 'certificate',
      event: 'certificate',
      detail: [title, cert.number, cert.issuedBy, cert.expiresOn ? `→ ${cert.expiresOn}` : ''].filter(Boolean).join(' · '),
      signature: null,
    });
  }
  if (registry) {
    const created = typeof registry.ship.created_at === 'string' ? registry.ship.created_at : null;
    if (created) {
      entries.push({
        id: `registered-${registry.ship.id}`,
        atIso: created,
        kind: 'fleet',
        event: 'registered',
        detail: [registry.ship.ship_type, registry.ship.flag_iso2, registry.ship.class_society].filter(Boolean).join(' · '),
        signature: null,
      });
    }
    for (const p of registry.photos) {
      entries.push({
        id: `api-photo-${p.id}`,
        atIso: p.created_at,
        kind: 'photo',
        event: 'photo',
        detail: [p.view, p.caption].filter(Boolean).join(' · '),
        signature: p.sha256 ? p.sha256.slice(0, 16) : null,
      });
    }
  }
  return sortShipLog(entries);
}
