import { afterEach, describe, expect, it, vi } from 'vitest';
import { onRequestGet as agenciesGet } from '../../functions/api/v1/agencies';
import { handleShip3dApi } from '../../functions/api/v1/fleet/ship3d';
import { buildPublicLiveFleetPreview } from '../../functions/api/v1/fleet/public-live-preview';
import { resolveImoOnboardingBundle } from '../../functions/api/v1/fleet/imo/[imo]/onboard';
import { onRequestPost as photoViewPost } from '../../functions/api/v1/fleet/photo-view';
import { onRequest as vesselPhotoAgentReq } from '../../functions/api/v1/fleet/vessel-photo-agent';
import {
  AgenciesQueryInputSchema,
  ContractMismatchError,
  EdgeAgenciesReplySchema,
  MaritimeAgencySchema,
} from '../../src/contracts/agencies';
import { MaritimeAgencySchema as ReexportedMaritimeAgencySchema } from '../../src/schemas/agencySof.zod';
import {
  EnqueueShip3dJobReplySchema,
  ImoOnboardReplySchema,
  PhotoViewInputSchema,
  PhotoViewReplySchema,
  PublicLivePreviewReplySchema,
  Ship3dModelStatusReplySchema,
  VesselPhotoAgentReplySchema,
} from '../../src/contracts/fleet';
import { fetchPortAgents } from '../../src/data/portAgentsClient';
import { queryGlobalAgencies } from '../../src/data/globalAgencySofClient';
import { enqueueShip3dJob, fetchBestShip3dModel } from '../../src/data/ship3dQueueClient';
import { fetchAgentShipPhotos } from '../../src/data/vesselPhotoAgentClient';
import { parsePhotoViewReply } from '../../src/data/photoViewAgentClient';

describe('Prompt 26.5 (18.2): shared Zod contracts for agencies and fleet endpoints', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps agencySof.zod.ts as a single-source re-export of src/contracts/agencies.ts', () => {
    expect(ReexportedMaritimeAgencySchema).toBe(MaritimeAgencySchema);
  });

  it('validates /api/v1/agencies query inputs via safeParse and matches EdgeAgenciesReplySchema', async () => {
    expect(AgenciesQueryInputSchema.safeParse({ unlocode: 'TRIZM', limit: '25' }).success).toBe(true);
    expect(AgenciesQueryInputSchema.safeParse({ limit: '9999' }).success).toBe(false);

    const badRes = await agenciesGet({
      request: new Request('https://app.caelusmaritime.dev/api/v1/agencies?unlocode=TRIZM&limit=9999'),
      env: {},
      params: {},
    });
    expect(badRes.status).toBe(400);

    // Mock empty upstream JSON responses for deterministic live-handler contract test.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ data: [], elements: [], results: [], items: [] }), { status: 200 }))
    );

    const okRes = await agenciesGet({
      request: new Request('https://app.caelusmaritime.dev/api/v1/agencies?country=TR&geocode=0'),
      env: {},
      params: {},
    });
    expect(okRes.status).toBe(200);
    const body = await okRes.json();
    expect(EdgeAgenciesReplySchema.safeParse(body).error).toBeUndefined();
  });

  it('throws CONTRACT_MISMATCH in agencies clients when a 200 reply renames or drops a contract field', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            // Renamed `items` -> `agencies`, missing required contract fields.
            agencies: [],
            count: 0,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
    );

    await expect(fetchPortAgents({ unlocode: 'TRIZM' })).rejects.toThrow(/CONTRACT_MISMATCH/);
    await expect(
      queryGlobalAgencies({ unlocode: 'TRIZM' }, { daemonOrigin: 'http://127.0.0.1:8787' })
    ).rejects.toThrow(/CONTRACT_MISMATCH/);
  });

  it('validates /api/v1/fleet/ship3d/:imo status and rejects contract drift with CONTRACT_MISMATCH', async () => {
    const res = await handleShip3dApi(
      new Request('https://app.caelusmaritime.dev/api/v1/fleet/ship3d/9074729'),
      {},
      '/api/v1/fleet/ship3d/9074729'
    );
    expect(res?.status).toBe(200);
    const body = await res!.json();
    expect(Ship3dModelStatusReplySchema.safeParse(body).error).toBeUndefined();

    // Valid client parse
    const ok = await fetchBestShip3dModel(
      '9074729',
      (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch
    );
    expect(ok?.imo).toBe('9074729');

    // Mutated field on 200 reply -> CONTRACT_MISMATCH
    const { provenance: _dropped, ...mutated } = body as Record<string, unknown>;
    await expect(
      fetchBestShip3dModel(
        '9074729',
        (async () =>
          new Response(JSON.stringify({ ...mutated, modelOrigin: 'in-browser' }), { status: 200 })) as unknown as typeof fetch
      )
    ).rejects.toThrow(/CONTRACT_MISMATCH/);

    // Enqueue client throws CONTRACT_MISMATCH on malformed 200 reply
    await expect(
      enqueueShip3dJob(
        { imo: '9074729', loaMeters: 100, beamMeters: 18, photoKeys: ['k1'] },
        (async () => new Response(JSON.stringify({ ok: true, wrong: true }), { status: 200 })) as unknown as typeof fetch
      )
    ).rejects.toThrow(/CONTRACT_MISMATCH/);

    expect(
      EnqueueShip3dJobReplySchema.safeParse({
        ok: true,
        idempotent: false,
        imo: '9074729',
        photo_hash: 'a'.repeat(64),
        jobs: { blender: null, pixal3d: null },
      }).success
    ).toBe(true);
  });

  it('validates public-live-preview, imo/onboard, vessel-photo-agent, and photo-view contracts', async () => {
    // 1. public-live-preview offline reply satisfies contract
    const preview = await buildPublicLiveFleetPreview({
      fetchFn: (async () => new Response('', { status: 503 })) as unknown as typeof fetch,
      nowFn: () => Date.parse('2026-12-21T12:00:00.000Z'),
    });
    expect(PublicLivePreviewReplySchema.safeParse(preview).error).toBeUndefined();

    // 2. imo/:imo/onboard reply satisfies contract
    const onboard = await resolveImoOnboardingBundle(
      '9074729',
      { request: new Request('https://app.caelusmaritime.dev/api/v1/fleet/imo/9074729/onboard'), env: {}, params: { imo: '9074729' } },
      {
        queryWikidata: async () => null,
        queryPsix: async () => null,
        queryDigitrafficImo: async () => null,
        queryDigitrafficMmsi: async () => null,
        findPosition: async () => ({
          position: null,
          voyage: { mmsi: null, name: null, destination: null, reportedEtaUtc: null, draughtM: null },
        }),
        runPhotoAgent: async () => ({
          query: { imo: '9074729', mmsi: null, name: null, shipType: null },
          wikidata: null,
          verified: [],
          rejected: [],
          steps: [],
          visionChecked: false,
          notices: [],
          generatedAtUtc: '2026-12-21T12:00:00.000Z',
        }),
        lookupLocalIndex: async () => null,
      }
    );
    expect(onboard.status).toBe(200);
    expect(ImoOnboardReplySchema.safeParse(onboard.body).error).toBeUndefined();

    // 3. vessel-photo-agent input & client CONTRACT_MISMATCH
    const badPhotoAgent = await vesselPhotoAgentReq({
      request: new Request('https://app.caelusmaritime.dev/api/v1/fleet/vessel-photo-agent'),
      env: {},
      params: {},
    });
    expect(badPhotoAgent.status).toBe(400);

    await expect(
      fetchAgentShipPhotos({
        imo: '9074729',
        fetchImpl: (async () =>
          new Response(JSON.stringify({ ok: true, photos: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })) as unknown as typeof fetch,
      })
    ).rejects.toThrow(/CONTRACT_MISMATCH/);

    expect(VesselPhotoAgentReplySchema.safeParse({ ok: true, verified: [] }).success).toBe(true);

    // 4. photo-view input safeParse & client CONTRACT_MISMATCH
    expect(PhotoViewInputSchema.safeParse({ image: 'not-a-data-url' }).success).toBe(false);
    const badViewRes = await photoViewPost({
      request: new Request('https://app.caelusmaritime.dev/api/v1/fleet/photo-view', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: 'https://example.com/ship.jpg' }),
      }),
      env: {},
      params: {},
    });
    expect(badViewRes.status).toBe(400);

    const validView = {
      ok: true,
      agent: 'caelus-core-vision',
      model: '@cf/meta/llama-4-scout-17b-16e-instruct',
      bowSide: 'right',
      view: 'side',
      yawDeg: 0,
      confidence: 0.9,
    };
    expect(PhotoViewReplySchema.safeParse(validView).error).toBeUndefined();
    expect(parsePhotoViewReply(validView)).toEqual({ bowSide: 'right', yawDeg: 0, confidence: 0.9 });
    expect(() => parsePhotoViewReply({ ok: true, bowSide: 'up' })).toThrow(ContractMismatchError);
  });
});
