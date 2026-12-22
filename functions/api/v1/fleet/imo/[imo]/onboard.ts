/**
 * `GET /api/v1/fleet/imo/:imo/onboard`
 *
 * Task 11 PR 4 — 30-Second First-Run Ship Auto-Fill Endpoint (target <= 15 s end-to-end).
 * Queries free keyless official sources in parallel, each with its own time limit (Wikidata 9 s, others 3.5 s):
 *   1. Local verified `/data/vessels_index.json` + `shipPhotoCredits.json`
 *   2. Wikidata SPARQL (P458 IMO)
 *   3. USCG PSIX Vessel Register
 *   4. Fintraffic Digitraffic AIS vessel registry + live AIS position
 *   5. Vessel Photo Agent (Wikidata P18 / Wikimedia Commons / Openverse, warmed into same-origin photo-proxy)
 *
 * Strictly zero invented values: any field no source knows is returned as `null` so the UI
 * asks the user only for genuine gaps and tags hand-entered values as `"manuel"` / `"manual"`.
 */

import { fetchAssetFromContext, jsonResponse, type PagesContext } from '../../../../_shared';
import shipPhotoCredits from '../../../../../../src/data/shipPhotoCredits.json';
import { CAELUS_EDGE_UA } from '../../../_live_maritime_edge';
import { findLivePosition, type LivePosition } from '../../../_sea_state_edge';
import { fetchAndWarmPhotoCache } from '../../_photo_byte_cache';
import { runVesselPhotoAgent } from '../../_vessel_photo_agent';
import type { ImoOnboardReply } from '../../../../../../src/contracts/fleet';
import { queryDigitrafficByImo, queryPsixByImo } from './_extra_sources';
import {
  queryDigitrafficByMmsi,
  queryWikidataImo,
  verifyImoCheckDigit,
} from './harvest-and-forge';

interface LocalCreditEntry {
  localUrl: string;
  sourceTitle?: string;
  sourceRegistry?: string;
  sourceUrl?: string;
  license?: string;
}

interface LocalVesselIndexRow {
  imo?: string;
  name?: string;
  flag?: string | null;
  mmsi?: string | null;
  loaMeters?: number | null;
  beamMeters?: number | null;
  draftMeters?: number | null;
  grossTonnage?: number | null;
  yearBuilt?: number | null;
  photoUrl?: string | null;
  photoRegistry?: string | null;
}

export interface ImoOnboardPhoto {
  readonly url: string;
  readonly artist: string;
  readonly license: string;
  readonly sourceRegistry: string;
  readonly pageUrl: string | null;
}

export interface ImoOnboardResponse {
  readonly ok: true;
  readonly imo: string;
  readonly found: boolean;
  readonly fields: {
    readonly name: string | null;
    readonly flagIso2: string | null;
    readonly grossTonnage: number | null;
    readonly buildYear: number | null;
    readonly loaMeters: number | null;
    readonly beamMeters: number | null;
    readonly draftMeters: number | null;
    readonly mmsi: string | null;
    readonly shipType: string | null;
  };
  readonly fieldSources: Record<string, string | null>;
  readonly photo: ImoOnboardPhoto | null;
  readonly lastPosition: LivePosition | null;
  readonly sources: Array<{ id: string; url: string }>;
  /** Sources that did not answer in time; their fields may be empty although the ship is known. */
  readonly unavailableSources?: string[];
  readonly elapsedMs: number;
  readonly fetchedAtUtc: string;
}

export interface ImoOnboardHooks {
  readonly queryWikidata?: typeof queryWikidataImo;
  readonly queryPsix?: typeof queryPsixByImo;
  readonly queryDigitrafficImo?: typeof queryDigitrafficByImo;
  readonly queryDigitrafficMmsi?: typeof queryDigitrafficByMmsi;
  readonly findPosition?: typeof findLivePosition;
  readonly runPhotoAgent?: typeof runVesselPhotoAgent;
  readonly warmPhoto?: typeof fetchAndWarmPhotoCache;
  readonly lookupLocalIndex?: (imoStr: string) => Promise<LocalVesselIndexRow | null>;
  readonly assetExists?: (path: string) => Promise<boolean>;
  readonly timeoutMs?: number;
}

/** A first (uncached) Wikidata query often takes 4 to 5 s; 3.5 s returned an empty ship. */
const WIKIDATA_TIMEOUT_MS = 9000;

const CREDITS = shipPhotoCredits as Record<string, LocalCreditEntry>;

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return Promise.race([
    p.catch(() => fallback),
    new Promise<T>((resolve) => {
      timer = setTimeout(() => resolve(fallback), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

async function lookupLocalVesselIndex(
  context: PagesContext | null,
  imoStr: string
): Promise<LocalVesselIndexRow | null> {
  if (!context) return null;
  try {
    const resp = await fetchAssetFromContext(context, '/data/vessels_index.json');
    if (!resp || !resp.ok || (resp.headers.get('content-type') || '').includes('text/html')) {
      return null;
    }
    const parsed = (await resp.json()) as LocalVesselIndexRow[] | { vessels?: LocalVesselIndexRow[] };
    const rows = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.vessels) ? parsed.vessels : [];
    return rows.find((r) => String(r.imo || '').trim() === imoStr) ?? null;
  } catch {
    return null;
  }
}

async function checkLocalAssetExists(
  context: PagesContext | null,
  assetPath: string
): Promise<boolean> {
  if (!context) return false;
  try {
    const resp = await fetchAssetFromContext(context, assetPath);
    if (!resp || !resp.ok) return false;
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    return !ct.includes('text/html');
  } catch {
    return false;
  }
}

function mmToMeters(mm: number | null | undefined): number | null {
  if (typeof mm !== 'number' || !Number.isFinite(mm) || mm <= 0) return null;
  return Math.round((mm / 1000) * 10) / 10;
}

export async function resolveImoOnboardingBundle(
  rawImo: string,
  context: PagesContext | null = null,
  hooks: ImoOnboardHooks = {}
): Promise<{ status: number; body: ImoOnboardResponse | { ok: false; error: string } }> {
  const t0 = Date.now();
  const check = verifyImoCheckDigit(rawImo);
  if (!check.valid) {
    return { status: 422, body: { ok: false, error: `INVALID_IMO_CHECK_DIGIT:${rawImo}` } };
  }

  const imoNum = check.imo;
  const imoStr = String(imoNum);
  const timeoutMs = hooks.timeoutMs ?? 3500;
  const wikidataTimeoutMs = hooks.timeoutMs ?? WIKIDATA_TIMEOUT_MS;

  const qWd = hooks.queryWikidata ?? queryWikidataImo;
  const qPsix = hooks.queryPsix ?? queryPsixByImo;
  const qDtImo = hooks.queryDigitrafficImo ?? queryDigitrafficByImo;
  const qDtMmsi = hooks.queryDigitrafficMmsi ?? queryDigitrafficByMmsi;
  const qPos = hooks.findPosition ?? findLivePosition;
  const qPhoto = hooks.runPhotoAgent ?? runVesselPhotoAgent;
  const warmPhoto = hooks.warmPhoto ?? fetchAndWarmPhotoCache;
  const localIdxFn = hooks.lookupLocalIndex ?? ((id: string) => lookupLocalVesselIndex(context, id));
  const assetExistsFn = hooks.assetExists ?? ((p: string) => checkLocalAssetExists(context, p));

  const localCredit = CREDITS[imoStr] ?? null;

  const unavailable = new Set<string>();
  const wikidataDown = () => {
    unavailable.add('wikidata');
    return null;
  };
  const wdLookup = qWd(imoNum, { timeoutMs: wikidataTimeoutMs, onUnavailable: wikidataDown }).catch(wikidataDown);

  const [localRow, localPhotoOk, wd, psix, dtImo, posResult] = await Promise.all([
    withTimeout(localIdxFn(imoStr), 1500, null),
    localCredit?.localUrl ? withTimeout(assetExistsFn(localCredit.localUrl), 1000, false) : Promise.resolve(false),
    withTimeout(wdLookup, wikidataTimeoutMs + 200, undefined).then((r) => (r === undefined ? wikidataDown() : r)),
    withTimeout(qPsix(imoStr), timeoutMs, null),
    withTimeout(qDtImo(imoStr), timeoutMs, null),
    withTimeout(qPos(imoNum, wdLookup), wikidataTimeoutMs + 200, {
      position: null,
      voyage: { mmsi: null, name: null, destination: null, reportedEtaUtc: null, draughtM: null },
    }),
  ]);

  const mmsiNum =
    wd?.mmsi ??
    dtImo?.mmsi ??
    posResult?.voyage?.mmsi ??
    (localRow?.mmsi && /^\d{9}$/.test(localRow.mmsi) ? Number(localRow.mmsi) : null);

  const dtMmsi = mmsiNum ? await withTimeout(qDtMmsi(mmsiNum), 2000, null) : null;
  const dtOk = dtMmsi && (!dtMmsi.imo || dtMmsi.imo === imoNum) ? dtMmsi : null;

  const sources: Array<{ id: string; url: string }> = [];
  if (wd) sources.push({ id: 'wikidata', url: wd.entityUrl });
  if (psix) {
    sources.push({
      id: 'uscg-psix',
      url: `https://cgmix.uscg.mil/PSIX/PSIXDetails.aspx?VesselID=${encodeURIComponent(psix.vesselId)}`,
    });
  }
  if ((dtOk || dtImo) && mmsiNum) {
    sources.push({ id: 'digitraffic-ais', url: `https://meri.digitraffic.fi/api/ais/v1/vessels/${mmsiNum}` });
  }
  if (localRow) {
    sources.push({ id: 'caelus-registry', url: '/data/vessels_index.json' });
  }

  const pick = <T,>(
    candidates: Array<{ val: T | null | undefined; src: string }>
  ): { val: T | null; src: string | null } => {
    for (const c of candidates) {
      if (c.val !== null && c.val !== undefined && c.val !== '') {
        return { val: c.val, src: c.src };
      }
    }
    return { val: null, src: null };
  };

  const namePick = pick([
    { val: wd?.vesselName, src: 'wikidata' },
    { val: psix?.name, src: 'uscg-psix' },
    { val: dtOk?.name ?? dtImo?.name ?? posResult?.voyage?.name, src: 'digitraffic-ais' },
    { val: localRow?.name, src: 'caelus-registry' },
  ]);

  const flagPick = pick([
    { val: wd?.flagIso2?.toUpperCase() || null, src: 'wikidata' },
    { val: localRow?.flag?.toUpperCase() || null, src: 'caelus-registry' },
  ]);

  const gtPick = pick([
    { val: wd?.grossTonnage, src: 'wikidata' },
    { val: psix?.grossTonnage, src: 'uscg-psix' },
    { val: localRow?.grossTonnage, src: 'caelus-registry' },
  ]);

  const yearPick = pick([
    { val: wd?.buildYear, src: 'wikidata' },
    { val: psix?.buildYear, src: 'uscg-psix' },
    { val: localRow?.yearBuilt, src: 'caelus-registry' },
  ]);

  const aisLoaM =
    dtOk && dtOk.referencePointA != null && dtOk.referencePointB != null
      ? dtOk.referencePointA + dtOk.referencePointB
      : null;
  const aisBeamM =
    dtOk && dtOk.referencePointC != null && dtOk.referencePointD != null
      ? dtOk.referencePointC + dtOk.referencePointD
      : null;
  const aisDraughtM =
    posResult?.voyage?.draughtM ??
    (typeof dtOk?.draught === 'number' && dtOk.draught > 0 ? dtOk.draught / 10 : null) ??
    (typeof dtImo?.draught === 'number' && dtImo.draught > 0 ? dtImo.draught / 10 : null);

  const loaPick = pick([
    { val: mmToMeters(wd?.loaMm), src: 'wikidata' },
    { val: mmToMeters(psix?.lengthMm), src: 'uscg-psix' },
    { val: aisLoaM && aisLoaM > 5 ? aisLoaM : null, src: 'digitraffic-ais' },
    { val: localRow?.loaMeters, src: 'caelus-registry' },
  ]);

  const beamPick = pick([
    { val: mmToMeters(wd?.beamMm), src: 'wikidata' },
    { val: mmToMeters(psix?.breadthMm), src: 'uscg-psix' },
    { val: aisBeamM && aisBeamM > 2 ? aisBeamM : null, src: 'digitraffic-ais' },
    { val: localRow?.beamMeters, src: 'caelus-registry' },
  ]);

  const draftPick = pick([
    { val: mmToMeters(wd?.draftMm), src: 'wikidata' },
    { val: aisDraughtM && aisDraughtM > 0.5 ? Math.round(aisDraughtM * 10) / 10 : null, src: 'digitraffic-ais' },
    { val: localRow?.draftMeters, src: 'caelus-registry' },
  ]);

  const typePick = pick([
    { val: wd?.classLabel, src: 'wikidata' },
    { val: psix?.serviceType, src: 'uscg-psix' },
  ]);

  // Photo resolution: instant local verified WebP when present, else Vessel Photo Agent + warm cache
  let photo: ImoOnboardPhoto | null = null;
  if (localCredit && localPhotoOk) {
    photo = {
      url: localCredit.localUrl,
      artist: localCredit.sourceRegistry || 'Verified Registry',
      license: localCredit.license || 'Registry Reference',
      sourceRegistry: localCredit.sourceRegistry || 'CAELUS',
      pageUrl: localCredit.sourceUrl ?? null,
    };
  } else {
    const report = await withTimeout(
      qPhoto(
        {
          imo: imoStr,
          mmsi: mmsiNum ? String(mmsiNum) : null,
          name: namePick.val,
          shipType: typePick.val,
        },
        {
          ai: null,
          userAgent: CAELUS_EDGE_UA,
          openverseClientId: null,
          openverseClientSecret: null,
        }
      ),
      Math.min(timeoutMs, 3200),
      null
    );
    const best = report?.verified?.[0] ?? null;
    if (best?.directUrl) {
      const warmed = await warmPhoto(best.directUrl);
      if (warmed.ok) {
        photo = {
          url: warmed.proxiedUrl,
          artist: best.artist || best.sourceRegistry || 'Wikimedia Commons',
          license: best.licenseHint || 'Open Licence',
          sourceRegistry: best.sourceRegistry || 'Wikimedia Commons',
          pageUrl: best.pageUrl ?? null,
        };
      }
    }
  }

  const onboardBody = {
    ok: true,
    imo: imoStr,
    found: sources.length > 0 || Boolean(photo) || Boolean(posResult?.position),
    fields: {
      name: namePick.val,
      flagIso2: flagPick.val,
      grossTonnage: gtPick.val,
      buildYear: yearPick.val,
      loaMeters: loaPick.val,
      beamMeters: beamPick.val,
      draftMeters: draftPick.val,
      mmsi: mmsiNum ? String(mmsiNum) : null,
      shipType: typePick.val,
    },
    fieldSources: {
      name: namePick.src,
      flagIso2: flagPick.src,
      grossTonnage: gtPick.src,
      buildYear: yearPick.src,
      loaMeters: loaPick.src,
      beamMeters: beamPick.src,
      draftMeters: draftPick.src,
    },
    photo,
    lastPosition: posResult?.position ?? null,
    sources,
    unavailableSources: [...unavailable],
    elapsedMs: Date.now() - t0,
    fetchedAtUtc: new Date().toISOString(),
  } satisfies ImoOnboardReply;

  return {
    status: 200,
    body: onboardBody,
  };
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const raw = String((context.params as { imo?: string } | undefined)?.imo ?? '');
  const result = await resolveImoOnboardingBundle(raw, context);
  // An answer with a silent source is incomplete: cached, it would keep the ship empty on every retry.
  const incomplete = !result.body.ok || (result.body.unavailableSources?.length ?? 0) > 0;
  return jsonResponse(result.body, result.status, {
    'Cache-Control': incomplete ? 'no-store' : 'public, max-age=300, s-maxage=300',
  });
}
