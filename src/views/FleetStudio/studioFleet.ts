/**
 * Fleet Studio roster: the ships shown as cards in the strip at the top of the studio stage.
 *
 * The strip reads one shape only (`StudioFleetShip`), so the source of the fleet can change without
 * touching the stage. Today ships come from the sealed fleet vault (IndexedDB) and their real photos
 * from the per-IMO photo store. When company profiles with manually entered fleets land, their ship
 * rows map into the same shape here (`source: 'company'`).
 */
import { useEffect, useMemo, useState } from 'react';
import { loadVesselPhoto } from '../../core/vesselPhotoStore';
import type { SealedFleetVesselRecord } from '../../data/fleetVaultStore';

export interface StudioFleetShip {
  /** Stable key: the IMO for vault ships, the ship row id for company ships. */
  id: string;
  imo: string;
  name: string;
  /** ISO 3166-1 alpha-2 flag, upper case, or '' when unknown. */
  flag: string;
  loaMeters: number | null;
  beamMeters: number | null;
  buildYear: number | null;
  /** The ship's own photo (object URL, data URL or https URL); null when none was uploaded. */
  photoUrl: string | null;
  brandColorHex: string;
  /** When the ship joined the fleet. */
  addedAtIso: string | null;
  source: 'vault' | 'company';
}

const finiteOrNull = (n: unknown): number | null =>
  typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;

export function vaultRecordToStudioShip(rec: SealedFleetVesselRecord, photoUrl: string | null): StudioFleetShip {
  return {
    id: rec.imo,
    imo: rec.imo,
    name: rec.name || `IMO ${rec.imo}`,
    flag: (rec.flag || '').toUpperCase().slice(0, 2),
    loaMeters: finiteOrNull(rec.loaMeters),
    beamMeters: finiteOrNull(rec.beamMeters),
    buildYear: null,
    photoUrl: photoUrl ?? rec.photoPreviewDataUrl ?? null,
    brandColorHex: rec.brandColorHex || '#38BDF8',
    addedAtIso: rec.sealedAtIso || null,
    source: 'vault',
  };
}

/**
 * Ships of the active company (all ships when no company is active), newest first, each with its own
 * uploaded photo when the vault record carries none.
 */
export function useStudioFleetRoster(
  vessels: readonly SealedFleetVesselRecord[],
  activeCompanyId: string | null,
): StudioFleetShip[] {
  const scoped = useMemo(
    () =>
      vessels
        .filter((v) => !activeCompanyId || v.companyId === activeCompanyId)
        .slice()
        .sort((a, b) => (a.sealedAtIso < b.sealedAtIso ? 1 : -1)),
    [vessels, activeCompanyId],
  );
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const imoKey = scoped.map((v) => v.imo).join(',');

  useEffect(() => {
    let cancelled = false;
    const created: string[] = [];
    void (async () => {
      const next: Record<string, string> = {};
      const stored = await Promise.all(scoped.map((v) => loadVesselPhoto(v.imo)));
      stored.forEach((rec, i) => {
        if (rec?.blob && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          const url = URL.createObjectURL(rec.blob);
          created.push(url);
          next[scoped[i].imo] = url;
        }
      });
      if (cancelled) return;
      setPhotoUrls(next);
    })();
    return () => {
      cancelled = true;
      for (const u of created) URL.revokeObjectURL(u);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imoKey]);

  return useMemo(() => scoped.map((v) => vaultRecordToStudioShip(v, photoUrls[v.imo] ?? null)), [scoped, photoUrls]);
}
