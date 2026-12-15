/**
 * Agent 5: Gemi Kimlik (`vessel-identity`)
 *
 * Schedule: triggered on new IMO (`event: new_imo`) or `on_demand` (never scans arbitrary global ships).
 * Keyless independent sources:
 *   1. Wikidata SPARQL (P458 IMO property)
 *   2. USCG PSIX public vessel registry
 *   3. Fintraffic Digitraffic AIS vessel registry
 * Writes one `vessel_identity` fact per independent source that returns a record (plus scalar
 * `vessel_loa_m`, `vessel_beam_m`, `vessel_gt`, `vessel_flag` when non-null) so the Verifier agent
 * can compute genuine multi-source confidence (0.60 / 0.85 / 0.95) and surface registry conflicts.
 * Deterministic only (`dailyNeuronBudget = 0`).
 */
import { runVesselPhotoAgent } from '../fleet/_vessel_photo_agent';
import { queryDigitrafficByImo, queryPsixByImo } from '../fleet/imo/[imo]/_extra_sources';
import {
  queryDigitrafficByMmsi,
  queryWikidataImo,
  verifyImoCheckDigit,
} from '../fleet/imo/[imo]/harvest-and-forge';
import {
  beginAgentRun,
  finishAgentRun,
  recordSourceOutcome,
  writeFact,
} from './_sea_memory';
import type {
  AgentRunContext,
  AgentSourceDescriptor,
  AgentTrigger,
  CaelusAgent,
  RunReport,
  SubjectKind,
} from './_types';

export const VESSEL_IDENTITY_TTL_S = 7 * 86_400; // 7 days

export const VESSEL_IDENTITY_SOURCES: readonly AgentSourceDescriptor[] = [
  {
    id: 'wikidata-p458',
    label: 'Wikidata Maritime Registry (P458)',
    url: 'https://query.wikidata.org/sparql',
  },
  {
    id: 'uscg-psix',
    label: 'USCG PSIX Vessel Register',
    url: 'https://cgmix.uscg.mil/PSIX/PSIXSearch.aspx',
  },
  {
    id: 'digitraffic-ais-vessel',
    label: 'Fintraffic Digitraffic AIS Vessels',
    url: 'https://meri.digitraffic.fi/api/ais/v1/vessels',
  },
  {
    id: 'caelus-vessel-photo-agent',
    label: 'CAELUS Vessel Photo Agent (Commons/Wikidata/Openverse)',
    url: 'https://commons.wikimedia.org/w/api.php',
  },
];

export interface VesselIdentityFactValue {
  imo: string;
  name: string | null;
  mmsi: number | null;
  callSign: string | null;
  flagIso2: string | null;
  flagName: string | null;
  shipClass: string | null;
  buildYear: number | null;
  grossTonnage: number | null;
  loaM: number | null;
  beamM: number | null;
  draftM: number | null;
  verifiedPhotoCount?: number;
  primaryPhotoUrl?: string | null;
}

export interface VesselIdentityFetchHooks {
  queryWikidata?: typeof queryWikidataImo;
  queryPsix?: typeof queryPsixByImo;
  queryDigitrafficImo?: typeof queryDigitrafficByImo;
  queryDigitrafficMmsi?: typeof queryDigitrafficByMmsi;
  queryPhotoAgent?: typeof runVesselPhotoAgent;
}

export async function runVesselIdentityWithHooks(
  ctx: AgentRunContext,
  trigger: AgentTrigger,
  hooks: VesselIdentityFetchHooks = {}
): Promise<RunReport> {
  const nowMs = (ctx.nowFn ?? Date.now)();
  const nowIso = new Date(nowMs).toISOString();
  const db = ctx.db ?? ctx.env.DB;
  const { runId, startedUtc } = await beginAgentRun(db, 'vessel-identity', nowMs);

  const sourcesUsed = new Set<string>();
  const writtenKeys: Array<{ subject_kind: SubjectKind; subject_id: string; predicate: string }> = [];
  let itemsWritten = 0;
  let eventsEmitted = 0;
  let lastError: string | null = null;

  try {
    const rawImo = trigger.subject?.kind === 'vessel' ? trigger.subject.id : '';
    const check = verifyImoCheckDigit(rawImo);
    if (!check.valid) {
      const msg = rawImo ? `INVALID_IMO_CHECK_DIGIT:${rawImo}` : 'MISSING_VESSEL_IMO';
      const endedUtc = await finishAgentRun(db, {
        runId,
        status: rawImo ? 'error' : 'ok',
        itemsWritten: 0,
        neuronsUsed: 0,
        error: rawImo ? msg : null,
        nowMs: (ctx.nowFn ?? Date.now)(),
      });
      return {
        run_id: runId,
        agent_id: 'vessel-identity',
        started_utc: startedUtc,
        ended_utc: endedUtc,
        status: rawImo ? 'error' : 'ok',
        items_written: 0,
        neurons_used: 0,
        sources_used: [],
        events_emitted: 0,
        written_keys: [],
        error: rawImo ? msg : null,
      };
    }

    const imoNum = check.imo;
    const imoStr = String(imoNum);

    const wdFn = hooks.queryWikidata ?? queryWikidataImo;
    const psixFn = hooks.queryPsix ?? queryPsixByImo;
    const dtImoFn = hooks.queryDigitrafficImo ?? queryDigitrafficByImo;
    const dtMmsiFn = hooks.queryDigitrafficMmsi ?? queryDigitrafficByMmsi;
    const photoFn = hooks.queryPhotoAgent ?? runVesselPhotoAgent;

    const [wdRes, psixRes, dtImoRes] = await Promise.all([
      wdFn(imoNum)
        .then((v) => ({ ok: true as const, value: v }))
        .catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) })),
      psixFn(imoStr)
        .then((v) => ({ ok: true as const, value: v }))
        .catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) })),
      dtImoFn(imoStr)
        .then((v) => ({ ok: true as const, value: v }))
        .catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) })),
    ]);

    const perSourceRecords: Array<{
      source: AgentSourceDescriptor;
      url: string;
      record: VesselIdentityFactValue;
    }> = [];

    if (wdRes.ok && wdRes.value) {
      const wd = wdRes.value;
      await recordSourceOutcome(db, { agentId: 'vessel-identity', source: VESSEL_IDENTITY_SOURCES[0], ok: true, nowMs });
      sourcesUsed.add(VESSEL_IDENTITY_SOURCES[0].id);
      perSourceRecords.push({
        source: VESSEL_IDENTITY_SOURCES[0],
        url: wd.entityUrl,
        record: {
          imo: imoStr,
          name: wd.vesselName ?? null,
          mmsi: wd.mmsi ?? null,
          callSign: wd.callSign ?? null,
          flagIso2: wd.flagIso2 ?? null,
          flagName: null,
          shipClass: wd.classLabel ?? null,
          buildYear: wd.buildYear ?? null,
          grossTonnage: wd.grossTonnage ?? null,
          loaM: wd.loaMm ? Math.round((wd.loaMm / 1000) * 100) / 100 : null,
          beamM: wd.beamMm ? Math.round((wd.beamMm / 1000) * 100) / 100 : null,
          draftM: wd.draftMm ? Math.round((wd.draftMm / 1000) * 100) / 100 : null,
        },
      });
    } else if (!wdRes.ok) {
      const out = await recordSourceOutcome(db, {
        agentId: 'vessel-identity',
        source: VESSEL_IDENTITY_SOURCES[0],
        ok: false,
        error: wdRes.error,
        nextFallbackSourceId: VESSEL_IDENTITY_SOURCES[1].id,
        nowMs,
      });
      if (out.emittedSourceDown) eventsEmitted += 1;
      lastError = wdRes.error;
    }

    if (psixRes.ok && psixRes.value) {
      const psix = psixRes.value;
      await recordSourceOutcome(db, { agentId: 'vessel-identity', source: VESSEL_IDENTITY_SOURCES[1], ok: true, nowMs });
      sourcesUsed.add(VESSEL_IDENTITY_SOURCES[1].id);
      perSourceRecords.push({
        source: VESSEL_IDENTITY_SOURCES[1],
        url: `https://cgmix.uscg.mil/PSIX/PSIXDetails.aspx?VesselID=${encodeURIComponent(psix.vesselId)}`,
        record: {
          imo: imoStr,
          name: psix.name ?? null,
          mmsi: null,
          callSign: psix.callSign ?? null,
          flagIso2: null,
          flagName: psix.flagName ?? null,
          shipClass: psix.serviceType ?? null,
          buildYear: psix.buildYear ?? null,
          grossTonnage: psix.grossTonnage ?? null,
          loaM: psix.lengthMm ? Math.round((psix.lengthMm / 1000) * 100) / 100 : null,
          beamM: psix.breadthMm ? Math.round((psix.breadthMm / 1000) * 100) / 100 : null,
          draftM: null,
        },
      });
    } else if (!psixRes.ok) {
      const out = await recordSourceOutcome(db, {
        agentId: 'vessel-identity',
        source: VESSEL_IDENTITY_SOURCES[1],
        ok: false,
        error: psixRes.error,
        nextFallbackSourceId: VESSEL_IDENTITY_SOURCES[2].id,
        nowMs,
      });
      if (out.emittedSourceDown) eventsEmitted += 1;
      lastError = psixRes.error;
    }

    const mmsi = (wdRes.ok ? wdRes.value?.mmsi : null) ?? (dtImoRes.ok ? dtImoRes.value?.mmsi : null) ?? null;
    const dtMmsi = mmsi ? await dtMmsiFn(mmsi).catch(() => null) : null;
    const dtOk = dtMmsi && (!dtMmsi.imo || dtMmsi.imo === imoNum) ? dtMmsi : null;
    if ((dtOk || (dtImoRes.ok && dtImoRes.value)) && mmsi) {
      await recordSourceOutcome(db, { agentId: 'vessel-identity', source: VESSEL_IDENTITY_SOURCES[2], ok: true, nowMs });
      sourcesUsed.add(VESSEL_IDENTITY_SOURCES[2].id);
      const loaM =
        dtOk && dtOk.referencePointA != null && dtOk.referencePointB != null && dtOk.referencePointA + dtOk.referencePointB > 5
          ? dtOk.referencePointA + dtOk.referencePointB
          : null;
      const beamM =
        dtOk && dtOk.referencePointC != null && dtOk.referencePointD != null && dtOk.referencePointC + dtOk.referencePointD > 2
          ? dtOk.referencePointC + dtOk.referencePointD
          : null;
      const draughtRaw = dtOk?.draught ?? (dtImoRes.ok ? dtImoRes.value?.draught : null) ?? null;
      perSourceRecords.push({
        source: VESSEL_IDENTITY_SOURCES[2],
        url: `https://meri.digitraffic.fi/api/ais/v1/vessels/${mmsi}`,
        record: {
          imo: imoStr,
          name: dtOk?.name ?? (dtImoRes.ok ? dtImoRes.value?.name : null) ?? null,
          mmsi,
          callSign: dtOk?.callSign ?? (dtImoRes.ok ? dtImoRes.value?.callSign : null) ?? null,
          flagIso2: null,
          flagName: null,
          shipClass: null,
          buildYear: null,
          grossTonnage: null,
          loaM,
          beamM,
          draftM: draughtRaw ? Math.round((draughtRaw / 10) * 100) / 100 : null,
        },
      });
    } else if (!dtImoRes.ok) {
      const out = await recordSourceOutcome(db, {
        agentId: 'vessel-identity',
        source: VESSEL_IDENTITY_SOURCES[2],
        ok: false,
        error: dtImoRes.error,
        nowMs,
      });
      if (out.emittedSourceDown) eventsEmitted += 1;
      lastError = dtImoRes.error;
    }

    // 4. Existing Vessel Photo Agent (deterministic strong-evidence photo harvest, 0 Workers AI neurons)
    const bestKnownName = perSourceRecords.find((r) => r.record.name)?.record.name ?? null;
    const bestKnownType = perSourceRecords.find((r) => r.record.shipClass)?.record.shipClass ?? null;
    const photoRes = await photoFn(
      { imo: imoNum, mmsi, name: bestKnownName, shipType: bestKnownType },
      { fetchImpl: ctx.fetchFn ?? fetch, maxVerified: 4, maxVisionChecks: 0 }
    )
      .then((v) => ({ ok: true as const, value: v }))
      .catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));

    let verifiedPhotosPayload: {
      count: number;
      primary_url: string | null;
      photos: Array<{ title: string; url: string; source: string; license: string | null; evidence: string[] }>;
    } | null = null;
    if (photoRes.ok && photoRes.value) {
      await recordSourceOutcome(db, { agentId: 'vessel-identity', source: VESSEL_IDENTITY_SOURCES[3], ok: true, nowMs });
      if (photoRes.value.verified.length > 0) {
        sourcesUsed.add(VESSEL_IDENTITY_SOURCES[3].id);
        verifiedPhotosPayload = {
          count: photoRes.value.verified.length,
          primary_url: photoRes.value.verified[0].directUrl,
          photos: photoRes.value.verified.slice(0, 4).map((p) => ({
            title: p.title,
            url: p.directUrl,
            source: p.sourceRegistry,
            license: p.licenseHint,
            evidence: p.evidence,
          })),
        };
        for (const item of perSourceRecords) {
          item.record.verifiedPhotoCount = verifiedPhotosPayload.count;
          item.record.primaryPhotoUrl = verifiedPhotosPayload.primary_url;
        }
      }
    } else if (!photoRes.ok) {
      const out = await recordSourceOutcome(db, {
        agentId: 'vessel-identity',
        source: VESSEL_IDENTITY_SOURCES[3],
        ok: false,
        error: photoRes.error,
        nowMs,
      });
      if (out.emittedSourceDown) eventsEmitted += 1;
    }

    if (db) {
      if (verifiedPhotosPayload) {
        const wp = await writeFact(
          db,
          {
            subject_kind: 'vessel',
            subject_id: imoStr,
            predicate: 'vessel_photos',
            value: verifiedPhotosPayload,
            unit: null,
            source_id: VESSEL_IDENTITY_SOURCES[3].id,
            source_url: verifiedPhotosPayload.primary_url || VESSEL_IDENTITY_SOURCES[3].url,
            observed_utc: nowIso,
            fetched_utc: nowIso,
            ttl_s: VESSEL_IDENTITY_TTL_S,
            confidence: 0.85,
            agent_id: 'vessel-identity',
          },
          nowMs
        );
        if (wp.inserted) itemsWritten += 1;
        writtenKeys.push({ subject_kind: 'vessel', subject_id: imoStr, predicate: 'vessel_photos' });
      }
      for (const item of perSourceRecords) {
        const w = await writeFact(
          db,
          {
            subject_kind: 'vessel',
            subject_id: imoStr,
            predicate: 'vessel_identity',
            value: item.record,
            unit: null,
            source_id: item.source.id,
            source_url: item.url,
            observed_utc: nowIso,
            fetched_utc: nowIso,
            ttl_s: VESSEL_IDENTITY_TTL_S,
            confidence: 0.6,
            agent_id: 'vessel-identity',
          },
          nowMs
        );
        if (w.inserted) itemsWritten += 1;
        writtenKeys.push({ subject_kind: 'vessel', subject_id: imoStr, predicate: 'vessel_identity' });

        if (item.record.loaM !== null) {
          const wLoa = await writeFact(
            db,
            {
              subject_kind: 'vessel',
              subject_id: imoStr,
              predicate: 'vessel_loa_m',
              value: item.record.loaM,
              unit: 'm',
              source_id: item.source.id,
              source_url: item.url,
              observed_utc: nowIso,
              fetched_utc: nowIso,
              ttl_s: VESSEL_IDENTITY_TTL_S,
              confidence: 0.6,
              agent_id: 'vessel-identity',
            },
            nowMs
          );
          if (wLoa.inserted) itemsWritten += 1;
          writtenKeys.push({ subject_kind: 'vessel', subject_id: imoStr, predicate: 'vessel_loa_m' });
        }
      }
    }

    const status = perSourceRecords.length > 0 ? (lastError ? 'degraded' : 'ok') : lastError ? 'error' : 'ok';
    const endedUtc = await finishAgentRun(db, {
      runId,
      status,
      itemsWritten,
      neuronsUsed: 0,
      error: status === 'ok' ? null : lastError,
      nowMs: (ctx.nowFn ?? Date.now)(),
    });
    return {
      run_id: runId,
      agent_id: 'vessel-identity',
      started_utc: startedUtc,
      ended_utc: endedUtc,
      status,
      items_written: itemsWritten,
      neurons_used: 0,
      sources_used: Array.from(sourcesUsed),
      events_emitted: eventsEmitted,
      written_keys: writtenKeys,
      error: status === 'ok' ? null : lastError,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const endedUtc = await finishAgentRun(db, {
      runId,
      status: 'error',
      itemsWritten,
      neuronsUsed: 0,
      error: msg,
      nowMs: (ctx.nowFn ?? Date.now)(),
    });
    return {
      run_id: runId,
      agent_id: 'vessel-identity',
      started_utc: startedUtc,
      ended_utc: endedUtc,
      status: 'error',
      items_written: itemsWritten,
      neurons_used: 0,
      sources_used: Array.from(sourcesUsed),
      events_emitted: eventsEmitted,
      written_keys: writtenKeys,
      error: msg,
    };
  }
}

export const vesselIdentityAgent: CaelusAgent = {
  id: 'vessel-identity',
  legacySpecialistId: 'caelus-vessel-harvester',
  labelTr: 'Gemi Kimlik',
  labelEn: 'Vessel Identity',
  labelEl: 'Ταυτότητα Πλοίου',
  labelFr: 'Identité Navire',
  schedule: 'on new IMO + on_demand',
  scheduleCadenceMin: null,
  modelTier: 'fast_local',
  maxSteps: 4,
  dailyNeuronBudget: 0,
  sources: VESSEL_IDENTITY_SOURCES,
  run(ctx, trigger) {
    return runVesselIdentityWithHooks(ctx, trigger);
  },
};
