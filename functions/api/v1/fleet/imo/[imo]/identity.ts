/**
 * `GET /api/v1/fleet/imo/:imo/identity`
 *
 * Official particulars for one IMO number, with no scanning, photos or modelling: Wikidata (P458)
 * and, when an MMSI is known, the Fintraffic Digitraffic AIS registry. Fields no source knows are
 * returned as null; nothing is estimated or defaulted. The UI fills the vessel form from this and the
 * user supplies the photo by hand.
 */
import { jsonResponse, type PagesContext } from '../../../../_shared';
import {
  queryDigitrafficByMmsi,
  queryWikidataImo,
  verifyImoCheckDigit,
} from './harvest-and-forge';

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const raw = String((context.params as { imo?: string } | undefined)?.imo ?? '');
  const check = verifyImoCheckDigit(raw);
  if (!check.valid) {
    return jsonResponse({ ok: false, error: `INVALID_IMO_CHECK_DIGIT:${raw}` }, 422);
  }
  const imo = check.imo;
  const wd = await queryWikidataImo(imo).catch(() => null);
  const mmsi = wd?.mmsi ?? null;
  const dt = mmsi ? await queryDigitrafficByMmsi(mmsi).catch(() => null) : null;
  // Digitraffic is only trusted when it reports the same IMO.
  const dtOk = dt && (!dt.imo || dt.imo === imo) ? dt : null;
  const sources: Array<{ id: string; url: string }> = [];
  if (wd) sources.push({ id: 'wikidata', url: wd.entityUrl });
  if (dtOk && mmsi) sources.push({ id: 'digitraffic-ais', url: `https://meri.digitraffic.fi/api/ais/v1/vessels/${mmsi}` });
  const lengthFromAis =
    dtOk && dtOk.referencePointA != null && dtOk.referencePointB != null
      ? (dtOk.referencePointA + dtOk.referencePointB) * 1000
      : null;
  const beamFromAis =
    dtOk && dtOk.referencePointC != null && dtOk.referencePointD != null
      ? (dtOk.referencePointC + dtOk.referencePointD) * 1000
      : null;
  return jsonResponse({
    ok: true,
    imo,
    found: sources.length > 0,
    name: wd?.vesselName ?? dtOk?.name ?? null,
    mmsi,
    callSign: wd?.callSign ?? dtOk?.callSign ?? null,
    flagIso2: wd?.flagIso2 ?? null,
    builder: wd?.builderName ?? null,
    buildYear: wd?.buildYear ?? null,
    grossTonnage: wd?.grossTonnage ?? null,
    shipClass: wd?.classLabel ?? null,
    loaMm: wd?.loaMm ?? (lengthFromAis && lengthFromAis > 5000 ? lengthFromAis : null),
    beamMm: wd?.beamMm ?? (beamFromAis && beamFromAis > 2000 ? beamFromAis : null),
    draftMm: wd?.draftMm ?? (dtOk?.draught ? Math.round(dtOk.draught * 100) : null),
    sources,
    fetchedAtUtc: new Date().toISOString(),
  });
}
