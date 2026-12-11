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
import { companyApi, type ApiShip } from '../../data/companyApi';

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
  /** Ship row in the company fleet, for company ships. */
  companyRef?: { companyId: string; shipId: string } | null;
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

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

export function companyShipToStudioShip(ship: ApiShip, companyId: string, brandColorHex: string): StudioFleetShip {
  return {
    id: `company:${ship.id}`,
    imo: ship.imo,
    name: ship.name || `IMO ${ship.imo}`,
    flag: String(ship.flag_iso2 ?? '').toUpperCase().slice(0, 2),
    loaMeters: num(ship.loa_m),
    beamMeters: num(ship.beam_m),
    buildYear: num(ship.build_year),
    photoUrl: ship.primary_photo_id ? companyApi.photoUrl(companyId, ship.id, String(ship.primary_photo_id)) : null,
    brandColorHex,
    addedAtIso: typeof ship.created_at === 'string' ? ship.created_at : null,
    source: 'company',
    companyRef: { companyId, shipId: ship.id },
  };
}

/**
 * The company fleet (manually entered ships with their uploaded photos) for the active company.
 * `refreshKey` lets the caller re-read the list after the registry changed it.
 */
export function useCompanyFleetShips(companyId: string | null, brandColorHex: string, refreshKey: unknown): StudioFleetShip[] {
  const [ships, setShips] = useState<ApiShip[]>([]);
  useEffect(() => {
    if (!companyId) {
      setShips([]);
      return;
    }
    let cancelled = false;
    void companyApi
      .ships(companyId)
      .then((r) => {
        if (!cancelled) setShips(r.ships);
      })
      .catch(() => {
        if (!cancelled) setShips([]);
      });
    return () => {
      cancelled = true;
    };
  }, [companyId, refreshKey]);
  return useMemo(
    () => (companyId ? ships.map((s) => companyShipToStudioShip(s, companyId, brandColorHex)) : []),
    [ships, companyId, brandColorHex],
  );
}

/** Company ships first, then sealed vault ships of the same company that the registry does not list. */
export function mergeStudioFleet(company: readonly StudioFleetShip[], vault: readonly StudioFleetShip[]): StudioFleetShip[] {
  const seen = new Set(company.map((s) => s.imo));
  return [...company, ...vault.filter((s) => !seen.has(s.imo))];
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
