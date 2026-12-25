/** Puts a ship and its twin into the fleet on this device. A company is not needed for that. */
import { fleetVaultStore } from '../../data/fleetVaultStore';
import type { VerifiedImoVessel } from '../../data/imoVesselsRegistry';
import { saveVesselPhoto } from '../../core/vesselPhotoStore';
import { sha256HexSync } from '../../core/provenance';
import { buildOpenUsdVesselPackage, forgeVesselAdaptive, packOpenUsdUsdzPackage } from '../../contracts/fleetStudioIpc';
import type { CompanyProfile, HullArchetype } from '../../contracts/fleetStudioTypes';
import { carbonDaemonStore } from '../../modules/carbonDaemonStore';
import type { ShipModel } from '../../naval/shipyard';
import { shipToGlb } from '../../naval/shipyard/glb';
import type { FleetShip } from './fleetShip';

const HULL: Record<NonNullable<FleetShip['kind']>, HullArchetype> = { passenger: 'ROPAX_FERRY', cargo: 'CARGO_TANKER', service: 'TUG_PILOT' };
const BRAND = { brandColorHex: '#071729', accentColorHex: '#C4A66F' };

/** The active company, or the nameless one this device keeps ships under until the user names theirs. */
function homeOf(imo: string): CompanyProfile {
  const { companies, activeCompanyId } = fleetVaultStore.getState();
  return (
    companies.find((c) => c.companyId === activeCompanyId) ??
    companies[0] ??
    fleetVaultStore.upsertCompanyProfile({
      companyId: `fleet-${imo}`, legalName: '', shortCode: '', homePortUnLocode: '', logoAssetSha256: null, logoDataUrl: null,
      createdAtIso: new Date().toISOString(), ...BRAND,
    })
  );
}

/** The files of the ship the shipyard built: GLB, readable OpenUSD text and a USDZ that holds both. */
export async function shipFiles(ship: FleetShip, model: ShipModel) {
  const glb = await shipToGlb(model, ship.name);
  const triangles = (model.indices.length + model.cardIndices.length) / 3;
  const sha256 = sha256HexSync(glb);
  const usd = buildOpenUsdVesselPackage({
    imoNumber: ship.imo, vesselName: ship.name, companyName: '', hullArchetype: HULL[ship.kind ?? 'passenger'],
    loaMeters: model.lengthM, beamMeters: model.beamM, draftMeters: model.draftM,
    flipBowZ: false, brandColorHex: BRAND.brandColorHex, executionTier: 'CPU_NATIVE_INT8',
    triangleCount: triangles, glbSha256: sha256, adaSparkGateVerified: false,
  });
  return {
    glb, sha256, triangles, usda: usd.usdaText, usdaSha256: usd.sha256,
    usdz: () => packOpenUsdUsdzPackage(usd.usdaText, [{ path: 'geometry/hull.glb', bytes: glb }]),
  };
}

const asDataUrl = (blob: Blob): Promise<string | null> =>
  new Promise((done) => {
    const reader = new FileReader();
    reader.onload = () => done(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => done(null);
    reader.readAsDataURL(blob);
  });

export interface SaveShipOptions {
  /** A sister ship's photo is never saved or counted as this ship's own photo. */
  readonly photoIsSister?: boolean;
}

export async function saveShip(
  ship: FleetShip,
  photo: Blob | null,
  model: ShipModel | null,
  opts?: SaveShipOptions,
): Promise<VerifiedImoVessel> {
  const { lengthM, beamM, draftM } = ship;
  if (!lengthM || !beamM || !draftM) throw new Error('size unknown');
  const ownPhoto = opts?.photoIsSister ? null : photo;
  if (ownPhoto) await saveVesselPhoto(ship.imo, ownPhoto);
  const company = homeOf(ship.imo);
  const hullArchetype = HULL[ship.kind ?? 'cargo'];
  const started = performance.now();
  const files = model ? await shipFiles(ship, model) : null;
  // The globe needs some hull for a ship without a twin; on this screen such a ship is only its length.
  const plain = files
    ? null
    : await forgeVesselAdaptive(
        {
          companyId: company.companyId, imoNumber: Number(ship.imo), hullArchetype, vesselName: ship.name,
          loaMm: Math.round(lengthM * 1000), beamMm: Math.round(beamM * 1000), draftMm: Math.round(draftM * 1000), ukcMm: 2000,
          flipBowZ: false, brandColorHex: company.brandColorHex, accentColorHex: company.accentColorHex,
        },
        { tryDaemon: false, companyName: company.legalName, berthDepthMeters: Math.max(10, draftM + 3.5) },
      );
  const known = fleetVaultStore.getSealedRecordByImo(ship.imo);
  const { verifiedVessel } = await fleetVaultStore.sealVesselToVault({
    company, imo: ship.imo, name: ship.name, mmsi: ship.mmsi ?? '', flag: ship.flag ?? '',
    classificationSociety: known?.classificationSociety ?? null,
    hullArchetype: known?.hullArchetype ?? hullArchetype,
    shipTypeText: ship.typeText ?? (ship.kind ? undefined : null),
    loaMeters: lengthM, beamMeters: beamM, draftMeters: draftM,
    serviceSpeedKnots: known?.serviceSpeedKnots ?? 0, yearBuilt: ship.buildYear, grossTonnage: ship.grossTonnage,
    paxCapacity: known?.paxCapacity ?? 0, carCapacity: known?.carCapacity ?? 0, flipBowZ: false,
    glbSourceMode: files ? 'PHOTO_FORGED_CPU' : plain!.mode,
    photoAssetSha256: ownPhoto ? sha256HexSync(new Uint8Array(await ownPhoto.arrayBuffer())) : (known?.photoAssetSha256 ?? null),
    glbArrayBuffer: files ? files.glb.buffer : plain!.glbArrayBuffer,
    glbSha256: files?.sha256 ?? plain!.sha256,
    openUsdUsda: files?.usda ?? plain!.openUsdUsda,
    openUsdSha256: files?.usdaSha256 ?? plain!.openUsdSha256,
    executionTier: 'CPU_NATIVE_INT8',
    triangleCount: files?.triangles ?? plain!.triangleCount,
    generationMs: Math.round(performance.now() - started),
    // No prover has looked at this hull; the shipyard's own check is shown on the ship's page instead.
    adaSparkGateVerified: false,
    photoPreviewDataUrl: ownPhoto ? await asDataUrl(ownPhoto) : (known?.photoPreviewDataUrl ?? null),
    syncDaemonBase: carbonDaemonStore.getState().connected ? undefined : false,
  });
  return verifiedVessel;
}
