/**
 * `GET /api/v1/fleet/imo/:imo/identity`
 *
 * Official particulars for one IMO number, with no scanning, photos or modelling. Sources, queried
 * together: Wikidata (P458), the US Coast Guard PSIX register (foreign ships included, keyed by IMO)
 * and the Fintraffic Digitraffic AIS registry (searched by IMO and by MMSI). Fields no source knows are
 * returned as null; nothing is estimated or defaulted. The UI fills the vessel form from this and the
 * user supplies the photo by hand.
 */
import type { VesselIdentityReply } from '../../../../../../src/contracts/vesselIdentity';
import { jsonResponse, type PagesContext } from '../../../../_shared';
import {
  queryDigitrafficByMmsi,
  queryWikidataImo,
  verifyImoCheckDigit,
} from './harvest-and-forge';
import { queryDigitrafficByImo, queryPsixByImo } from './_extra_sources';

/** The official record of one IMO number, from every source that answered. */
export async function lookupOfficialIdentity(imo: number): Promise<VesselIdentityReply> {
  const [wd, psix, dtImo] = await Promise.all([
    queryWikidataImo(imo).catch(() => null),
    queryPsixByImo(String(imo)).catch(() => null),
    queryDigitrafficByImo(String(imo)).catch(() => null),
  ]);
  const mmsi = wd?.mmsi ?? dtImo?.mmsi ?? null;
  const dt = mmsi ? await queryDigitrafficByMmsi(mmsi).catch(() => null) : null;
  // Digitraffic is only trusted when it reports the same IMO.
  const dtOk = dt && (!dt.imo || dt.imo === imo) ? dt : null;
  const sources: Array<{ id: string; url: string }> = [];
  if (wd) sources.push({ id: 'wikidata', url: wd.entityUrl });
  if (psix) sources.push({ id: 'uscg-psix', url: `https://cgmix.uscg.mil/PSIX/PSIXDetails.aspx?VesselID=${encodeURIComponent(psix.vesselId)}` });
  if ((dtOk || dtImo) && mmsi) sources.push({ id: 'digitraffic-ais', url: `https://meri.digitraffic.fi/api/ais/v1/vessels/${mmsi}` });
  const lengthFromAis =
    dtOk && dtOk.referencePointA != null && dtOk.referencePointB != null
      ? (dtOk.referencePointA + dtOk.referencePointB) * 1000
      : null;
  const beamFromAis =
    dtOk && dtOk.referencePointC != null && dtOk.referencePointD != null
      ? (dtOk.referencePointC + dtOk.referencePointD) * 1000
      : null;
  const aisDraught = dtOk?.draught ?? dtImo?.draught ?? null;
  return {
    ok: true,
    imo,
    found: sources.length > 0,
    name: wd?.vesselName ?? psix?.name ?? dtOk?.name ?? dtImo?.name ?? null,
    mmsi,
    callSign: wd?.callSign ?? psix?.callSign ?? dtOk?.callSign ?? dtImo?.callSign ?? null,
    flagIso2: wd?.flagIso2 ?? null,
    flagName: psix?.flagName ?? null,
    builder: wd?.builderName ?? null,
    buildYear: wd?.buildYear ?? psix?.buildYear ?? null,
    grossTonnage: wd?.grossTonnage ?? psix?.grossTonnage ?? null,
    shipClass: wd?.classLabel ?? psix?.serviceType ?? null,
    loaMm: wd?.loaMm ?? psix?.lengthMm ?? (lengthFromAis && lengthFromAis > 5000 ? lengthFromAis : null),
    beamMm: wd?.beamMm ?? psix?.breadthMm ?? (beamFromAis && beamFromAis > 2000 ? beamFromAis : null),
    draftMm: wd?.draftMm ?? (aisDraught ? Math.round(aisDraught * 100) : null),
    sources,
    fetchedAtUtc: new Date().toISOString(),
  };
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const raw = String((context.params as { imo?: string } | undefined)?.imo ?? '');
  const check = verifyImoCheckDigit(raw);
  if (!check.valid) {
    return jsonResponse({ ok: false, error: `INVALID_IMO_CHECK_DIGIT:${raw}` }, 422);
  }
  return jsonResponse(await lookupOfficialIdentity(check.imo));
}
