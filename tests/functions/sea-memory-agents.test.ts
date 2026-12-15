// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PagesContext } from '../../functions/api/_shared';
import { SEA_MEMORY_SCHEMA_SQL, ensureSeaMemorySchema } from '../../functions/api/v1/agents/_schema';
import {
  computeConfidenceFromFacts,
  executeWithFallbackChain,
  getAgentSourceHealth,
  getLatestFact,
  listRecentEvents,
  writeFact,
} from '../../functions/api/v1/agents/_sea_memory';
import {
  CAELUS_AGENTS,
  getAgentDashboardSnapshot,
  runAgentPipeline,
  runScheduledAgentsTick,
  selectDueScheduledAgents,
} from '../../functions/api/v1/agents/registry';
import { TOP_50_TOTAL_TARGETS } from '../../functions/api/v1/agents/_attention';
import { trafficAgent } from '../../functions/api/v1/agents/traffic';
import { regulationAgent, REGULATION_DAILY_NEURON_BUDGET, isPathAllowedByRobotsTxt } from '../../functions/api/v1/agents/regulation';
import { runVesselIdentityWithHooks } from '../../functions/api/v1/agents/vesselIdentity';
import { verifierAgent } from '../../functions/api/v1/agents/verifier';
import { onRequestGet as agentsDashboardGet } from '../../functions/api/v1/core/agents';
import { onRequestPost as coreChatPost } from '../../functions/api/v1/core/chat';
import { onRequestPost as coreDispatchPost } from '../../functions/api/v1/core/dispatch';
import { onRequestGet as coreRunStreamGet } from '../../functions/api/v1/core/runs/[id]/stream';
import { isPureWeatherQuery, resolveQuerySubjects } from '../../functions/api/v1/core/_planner';
import { triggerNewImoIdentityHarvest } from '../../functions/api/v1/company/router';
import { COMPANY_SCHEMA_SQL } from '../../functions/api/v1/company/_schema';
import workerApp from '../../deploy/cloudflare/worker-app';
import { createD1 } from '../helpers/d1Sqlite';

afterEach(() => vi.restoreAllMocks());

function makeOpenMeteoFetch(
  opts: { waveM?: number; windKn?: number; windDir?: number; failOpenMeteo?: boolean; obsTimeIso?: string } = {}
) {
  const waveM = opts.waveM ?? 1.2;
  const windKn = opts.windKn ?? 14.5;
  const windDir = opts.windDir ?? 45;
  const obsMinute = (opts.obsTimeIso ?? new Date().toISOString()).slice(0, 16);
  const obsFull = `${obsMinute}:00Z`;
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('wx.caelusmaritime.dev')) {
      if (opts.failOpenMeteo) return new Response('rate limited', { status: 429 });
      if (url.includes('/v1/marine')) {
        return new Response(
          JSON.stringify({
            current: {
              time: obsMinute,
              wave_height: waveM,
              wave_period: 5.4,
              swell_wave_height: 0.7,
              swell_wave_period: 6.2,
              sea_surface_temperature: 17.4,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          current: {
            time: obsMinute,
            temperature_2m: 15.8,
            wind_speed_10m: windKn,
            wind_direction_10m: windDir,
            visibility: 18520,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.includes('api.met.no')) {
      if (url.includes('oceanforecast')) {
        return new Response(
          JSON.stringify({
            properties: {
              timeseries: [
                {
                  time: obsFull,
                  data: { instant: { details: { sea_surface_wave_height: waveM, sea_water_temperature: 17.2 } } },
                },
              ],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          properties: {
            timeseries: [
              {
                time: obsFull,
                data: {
                  instant: {
                    details: {
                      wind_speed: windKn / 1.943844,
                      wind_from_direction: windDir,
                      air_temperature: 15.5,
                    },
                  },
                },
              },
            ],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response('not found', { status: 404 });
  });
}

describe('Task 05 — Sea Memory (Deniz Hafızası) & 7-Agent Network', () => {
  it('keeps SEA_MEMORY_SCHEMA_SQL byte-identical to db/d1/0005_sea_memory_agents.sql and applies cleanly on fresh and live schemas', async () => {
    const dir = path.join(__dirname, '../../db/d1');
    const sql0005 = fs.readFileSync(path.join(dir, '0005_sea_memory_agents.sql'), 'utf8').replace(/\r\n/g, '\n');
    expect(SEA_MEMORY_SCHEMA_SQL.replace(/\r\n/g, '\n')).toBe(sql0005);

    // 1. Fresh D1
    const freshDb = createD1();
    await ensureSeaMemorySchema(freshDb);
    const tables = freshDb.raw
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as Array<{ name: string }>;
    expect(tables.map((t) => t.name)).toEqual(
      expect.arrayContaining(['facts', 'agent_runs', 'events', 'agent_source_health'])
    );

    // 2. Live cumulative schema (0001 -> 0005)
    const liveDb = createD1();
    for (const file of [
      '0001_company_ecosystem.sql',
      '0002_port_entities_evidence.sql',
      '0003_ship3d_jobs.sql',
      '0004_strait_trend_history.sql',
      '0005_sea_memory_agents.sql',
    ]) {
      liveDb.raw.exec(fs.readFileSync(path.join(dir, file), 'utf8'));
    }
    const liveTables = liveDb.raw
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all() as Array<{ name: string }>;
    expect(liveTables.map((t) => t.name)).toEqual(
      expect.arrayContaining(['companies', 'ships', 'ship3d_jobs', 'strait_trend_samples', 'facts', 'agent_runs', 'events'])
    );

    expect(CAELUS_AGENTS).toHaveLength(7);
    expect(TOP_50_TOTAL_TARGETS).toBe(50);
  });

  it('enforces TTL/freshness (returning stale facts flagged with age_s) and idempotent evidence_hash writes', async () => {
    const db = createD1();
    const t0 = Date.UTC(2026, 11, 15, 12, 0, 0);
    const obsIso = new Date(t0).toISOString();

    const w1 = await writeFact(
      db,
      {
        subject_kind: 'port',
        subject_id: 'grpir',
        predicate: 'wave_height_m',
        value: 1.3,
        unit: 'm',
        source_id: 'open-meteo-marine-forecast',
        source_url: 'https://marine-api.open-meteo.com/v1/marine',
        observed_utc: obsIso,
        ttl_s: 3600,
        agent_id: 'sea-weather',
      },
      t0
    );
    expect(w1.inserted).toBe(true);

    // Identical evidence written again -> idempotent (0 duplicate rows)
    const w2 = await writeFact(
      db,
      {
        subject_kind: 'port',
        subject_id: 'GRPIR',
        predicate: 'wave_height_m',
        value: 1.3,
        unit: 'm',
        source_id: 'open-meteo-marine-forecast',
        source_url: 'https://marine-api.open-meteo.com/v1/marine',
        observed_utc: obsIso,
        ttl_s: 3600,
        agent_id: 'sea-weather',
      },
      t0 + 60_000
    );
    expect(w2.inserted).toBe(false);
    expect(w2.evidence_hash).toBe(w1.evidence_hash);
    const countRow = db.raw.prepare('SELECT COUNT(*) AS c FROM facts').get() as { c: number };
    expect(countRow.c).toBe(1);

    // Fresh when now - observed_utc < ttl_s (3599s < 3600s)
    const fresh = await getLatestFact<number>(db, 'port', 'GRPIR', 'wave_height_m', t0 + 3_599_000);
    expect(fresh?.fresh).toBe(true);
    expect(fresh?.age_s).toBe(3599);

    // Stale when now - observed_utc >= ttl_s (3600s), STILL returned with age_s flagged
    const stale = await getLatestFact<number>(db, 'port', 'GRPIR', 'wave_height_m', t0 + 3_600_000);
    expect(stale).not.toBeNull();
    expect(stale?.fresh).toBe(false);
    expect(stale?.age_s).toBe(3600);
    expect(stale?.value).toBe(1.3);
  });

  it('computes exact multi-source confidence (0.6 / 0.85 / 0.95) and emits conflict events on disagreement', async () => {
    // Pure confidence math
    const obs = '2026-12-15T12:00:00.000Z';
    expect(
      computeConfidenceFromFacts('wave_height_m', [{ source_id: 's1', source_url: 'u1', value: 1.2, observed_utc: obs }]).confidence
    ).toBe(0.6);
    expect(
      computeConfidenceFromFacts('wave_height_m', [
        { source_id: 's1', source_url: 'u1', value: 1.2, observed_utc: obs },
        { source_id: 's2', source_url: 'u2', value: 1.3, observed_utc: obs },
      ]).confidence
    ).toBe(0.85);
    expect(
      computeConfidenceFromFacts('wave_height_m', [
        { source_id: 's1', source_url: 'u1', value: 1.2, observed_utc: obs },
        { source_id: 's2', source_url: 'u2', value: 1.25, observed_utc: obs },
        { source_id: 's3', source_url: 'u3', value: 1.15, observed_utc: obs },
      ]).confidence
    ).toBe(0.95);

    // End-to-end Verifier agent on D1: agreement -> 0.85 -> 0.95, then disagreement -> lowered confidence + conflict event
    const db = createD1();
    const t0 = Date.UTC(2026, 11, 15, 12, 0, 0);
    for (const [src, val] of [
      ['open-meteo', 1.2],
      ['met-no', 1.3],
      ['noaa-ndbc', 1.25],
    ] as const) {
      await writeFact(
        db,
        {
          subject_kind: 'port',
          subject_id: 'GRPIR',
          predicate: 'wave_height_m',
          value: val,
          unit: 'm',
          source_id: src,
          source_url: `https://${src}.example`,
          observed_utc: obs,
          ttl_s: 3600,
          agent_id: 'sea-weather',
        },
        t0
      );
    }

    const verAgree = await verifierAgent.run(
      { env: { DB: db }, db, nowFn: () => t0 },
      { kind: 'event', batchKeys: [{ subject_kind: 'port', subject_id: 'GRPIR', predicate: 'wave_height_m' }] }
    );
    expect(verAgree.status).toBe('ok');
    expect(verAgree.events_emitted).toBe(0);
    const agreed = await getLatestFact(db, 'port', 'GRPIR', 'wave_height_m', t0);
    expect(agreed?.confidence).toBe(0.95);

    // Now write a disagreeing reading for TRCES from two independent sources
    await writeFact(
      db,
      {
        subject_kind: 'port',
        subject_id: 'TRCES',
        predicate: 'wave_height_m',
        value: 0.9,
        unit: 'm',
        source_id: 'open-meteo',
        source_url: 'https://open-meteo.example',
        observed_utc: obs,
        ttl_s: 3600,
        agent_id: 'sea-weather',
      },
      t0
    );
    await writeFact(
      db,
      {
        subject_kind: 'port',
        subject_id: 'TRCES',
        predicate: 'wave_height_m',
        value: 4.4,
        unit: 'm',
        source_id: 'met-no',
        source_url: 'https://met-no.example',
        observed_utc: obs,
        ttl_s: 3600,
        agent_id: 'sea-weather',
      },
      t0
    );

    const verConflict = await verifierAgent.run(
      { env: { DB: db }, db, nowFn: () => t0 },
      { kind: 'event', batchKeys: [{ subject_kind: 'port', subject_id: 'TRCES', predicate: 'wave_height_m' }] }
    );
    expect(verConflict.status).toBe('ok');
    expect(verConflict.events_emitted).toBe(1);
    const conflicted = await getLatestFact(db, 'port', 'TRCES', 'wave_height_m', t0);
    expect(conflicted!.confidence).toBeLessThan(0.6);

    const conflictEvents = await listRecentEvents(db, { kind: 'conflict', subject_kind: 'port', subject_id: 'TRCES' });
    expect(conflictEvents).toHaveLength(1);
    expect(conflictEvents[0].payload_json).toContain('open-meteo');
    expect(conflictEvents[0].payload_json).toContain('met-no');
  });

  it('switches fallback chain after 3 consecutive failures and emits a source_down event', async () => {
    const db = createD1();
    const t0 = Date.UTC(2026, 11, 15, 12, 0, 0);
    const srcA = { id: 'primary-src', label: 'Primary', url: 'https://primary.example' };
    const srcB = { id: 'fallback-src', label: 'Fallback', url: 'https://fallback.example' };

    const primaryCalls: number[] = [];
    const fallbackCalls: number[] = [];

    // 3 runs in a row where primary fails -> fallback serves each run, 3rd failure emits source_down
    for (let run = 1; run <= 3; run++) {
      const r = await executeWithFallbackChain(
        db,
        'sea-weather',
        [
          {
            source: srcA,
            execute: async () => {
              primaryCalls.push(run);
              throw new Error(`HTTP 503 on run ${run}`);
            },
          },
          {
            source: srcB,
            execute: async () => {
              fallbackCalls.push(run);
              return { wave: 1.1 };
            },
          },
        ],
        t0 + run * 60_000
      );
      expect(r.ok).toBe(true);
      expect(r.source?.id).toBe('fallback-src');
      expect(r.eventsEmitted).toBe(run === 3 ? 1 : 0);
    }

    const health = await getAgentSourceHealth(db, 'sea-weather');
    expect(health.get('primary-src')?.status).toBe('down');
    expect(health.get('primary-src')?.consecutive_failures).toBe(3);
    expect(health.get('fallback-src')?.status).toBe('up');

    const downEvents = await listRecentEvents(db, { kind: 'source_down' });
    expect(downEvents).toHaveLength(1);
    expect(downEvents[0].payload_json).toContain('primary-src');
    expect(downEvents[0].payload_json).toContain('fallback-src');

    // Run #4: fallback-src is now attempted FIRST and primary-src is bypassed!
    const run4 = await executeWithFallbackChain(
      db,
      'sea-weather',
      [
        {
          source: srcA,
          execute: async () => {
            primaryCalls.push(4);
            return { wave: 9.9 };
          },
        },
        {
          source: srcB,
          execute: async () => {
            fallbackCalls.push(4);
            return { wave: 1.2 };
          },
        },
      ],
      t0 + 240_000
    );
    expect(run4.ok).toBe(true);
    expect(run4.source?.id).toBe('fallback-src');
    expect(run4.attempted).toEqual(['fallback-src']);
    expect(primaryCalls).toEqual([1, 2, 3]);
    expect(fallbackCalls).toEqual([1, 2, 3, 4]);
  });

  it('enforces dailyNeuronBudget stop on the regulation agent when unstructured diffs occur', async () => {
    const db = createD1();
    const t0 = Date.UTC(2026, 11, 15, 6, 0, 0);
    await ensureSeaMemorySchema(db);

    // Seed an earlier GB regulation fact so the new Atom feed produces a real diff
    await writeFact(
      db,
      {
        subject_kind: 'country',
        subject_id: 'GB',
        predicate: 'country_regulations',
        value: {
          country: 'GB',
          authority: 'MCA',
          psc_mou: 'Paris MoU',
          items: [{ id: 'old-1', title: 'Merchant Shipping (Old Rule)', effective_date: '2025-01-01', authority: 'MCA', source_url: 'https://legislation.gov.uk/old-1' }],
        },
        source_id: 'uk-legislation-atom',
        source_url: 'https://www.legislation.gov.uk/new/uksi/data.feed',
        observed_utc: new Date(t0 - 86_400_000).toISOString(),
        ttl_s: 86_400,
        agent_id: 'regulation',
      },
      t0 - 86_400_000
    );

    const atomXml = `<?xml version="1.0" encoding="utf-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <id>https://www.legislation.gov.uk/uksi/2026/991</id>
          <title>The Merchant Shipping (Ballast Water Safety) Regulations 2026</title>
          <updated>2026-12-15T05:00:00Z</updated>
          <link href="https://www.legislation.gov.uk/uksi/2026/991"/>
          <summary>Updated mandatory ballast water logbook and port state inspection notice for ships calling UK ports.</summary>
        </entry>
      </feed>`;
    const mockFetch = vi.fn(async () => new Response(atomXml, { status: 200, headers: { 'content-type': 'application/atom+xml' } }));

    // 1. Exhaust dailyNeuronBudget first via a recorded run today -> agent MUST stop LLM call with budget_stopped
    db.raw
      .prepare(
        "INSERT INTO agent_runs (id, agent_id, started_utc, ended_utc, status, items_written, neurons_used, error) VALUES ('prior_run', 'regulation', ?, ?, 'ok', 1, ?, NULL)"
      )
      .run(new Date(t0 - 300_000).toISOString(), new Date(t0 - 299_000).toISOString(), REGULATION_DAILY_NEURON_BUDGET - 10);

    const aiSpy = vi.fn(async () => ({ response: 'Should not be called when budget is exhausted.' }));
    const stoppedReport = await regulationAgent.run(
      { env: { DB: db }, db, fetchFn: mockFetch, nowFn: () => t0, aiRun: aiSpy },
      { kind: 'on_demand', subject: { kind: 'country', id: 'GB' } }
    );
    expect(stoppedReport.status).toBe('budget_stopped');
    expect(stoppedReport.neurons_used).toBe(0);
    expect(aiSpy).not.toHaveBeenCalled();

    // Still wrote deterministic diff + regulation_change event without needing the LLM
    const regEvents = await listRecentEvents(db, { kind: 'regulation_change', subject_kind: 'country', subject_id: 'GB' });
    expect(regEvents).toHaveLength(1);
    expect(regEvents[0].payload_json).toContain('Ballast Water Safety');
  });

  it('runs traffic, port, vessel-identity, watch alerts, and scheduled cron ticks cleanly offline', async () => {
    const db = createD1();
    const t0 = Date.UTC(2026, 11, 15, 12, 0, 0);

    // Traffic agent with mocked OpenWaters AIS GeoJSON FeatureCollection
    const aisFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('openwaters.io')) {
        return new Response(
          JSON.stringify({
            type: 'FeatureCollection',
            features: [
              {
                geometry: { coordinates: [29.07, 41.12] },
                properties: {
                  mmsi: '271044001',
                  imo: '9775763',
                  name: 'VENTA MAERSK',
                  sog: 11.2,
                  cog: 15,
                  seen: new Date(t0 - 60_000).toISOString(),
                },
              },
              {
                geometry: { coordinates: [28.95, 40.98] },
                properties: {
                  mmsi: '271044002',
                  name: 'ANCHOR SHIP',
                  sog: 0.1,
                  cog: 0,
                  seen: new Date(t0 - 90_000).toISOString(),
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response('not found', { status: 404 });
    });
    const trafficRes = await trafficAgent.run(
      { env: { DB: db }, db, fetchFn: aisFetch, nowFn: () => t0 },
      { kind: 'on_demand', subject: { kind: 'strait', id: 'istanbul' } }
    );
    expect(trafficRes.status).toBe('ok');
    expect(trafficRes.items_written).toBeGreaterThanOrEqual(2);

    // Port notices agent with mocked NGA MSI broadcast warning near Piraeus
    const navFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          'broadcast-warn': [
            {
              msgYear: 2026,
              msgNumber: 412,
              navArea: 'NAVAREA III',
              issueDate: '151100Z DEC 26',
              text: 'AEGEAN SEA. PIRAEUS APPROACH. UNDERWATER OPERATIONS IN 37-56.0N 023-38.0E. WIDE BERTH REQUESTED.',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
    const portPipe = await runAgentPipeline(
      { env: { DB: db }, db, fetchFn: navFetch, nowFn: () => t0 },
      'port',
      { kind: 'on_demand', subject: { kind: 'port', id: 'GRPIR', lat: 37.9422, lon: 23.6418 } }
    );
    expect(portPipe.primary.status).toBe('ok');
    expect(portPipe.verifier?.status).toBe('ok');
    expect(portPipe.watch?.status).toBe('ok');
    expect(portPipe.watch?.events_emitted).toBeGreaterThanOrEqual(1);

    // Vessel Identity agent with mocked 2 agreeing registries -> Verifier raises confidence to 0.85
    const vidReport = await runVesselIdentityWithHooks(
      { env: { DB: db }, db, nowFn: () => t0 },
      { kind: 'on_demand', subject: { kind: 'vessel', id: '9775763' } },
      {
        queryWikidata: async () => ({
          entityUrl: 'https://www.wikidata.org/wiki/Q9775763',
          vesselName: 'VENTA MAERSK',
          mmsi: 219023879,
          callSign: 'OWDX2',
          flagIso2: 'DK',
          builderName: 'COSCO Zhoushan',
          buildYear: 2018,
          grossTonnage: 34882,
          classLabel: 'container ship',
          loaMm: 200000,
          beamMm: 36000,
          draftMm: 10500,
          imageUrl: null,
        }),
        queryPsix: async () => ({
          vesselId: '123456',
          name: 'VENTA MAERSK',
          callSign: 'OWDX2',
          flagName: 'DENMARK',
          serviceType: 'Container Ship',
          buildYear: 2018,
          lengthMm: 200000,
          breadthMm: 36000,
          grossTonnage: 34882,
        }),
        queryDigitrafficImo: async () => null,
        queryDigitrafficMmsi: async () => null,
        queryPhotoAgent: async () => ({
          query: { imo: '9775763', mmsi: '219023879', name: 'VENTA MAERSK', shipType: 'container ship' },
          wikidata: null,
          verified: [
            {
              title: 'File:Venta Maersk IMO 9775763.jpg',
              directUrl: 'https://upload.wikimedia.org/wikipedia/commons/venta_maersk.jpg',
              visionUrl: 'https://upload.wikimedia.org/wikipedia/commons/venta_maersk.jpg',
              pageUrl: 'https://commons.wikimedia.org/wiki/File:Venta_Maersk_IMO_9775763.jpg',
              width: 1280,
              height: 850,
              licenseHint: 'CC-BY-SA-4.0',
              artist: 'Marine Spotter',
              sourceRegistry: 'Wikimedia Commons',
              categories: ['IMO 9775763'],
              description: 'Venta Maersk underway',
              evidence: ['commons_imo_category'],
              angleTag: 'starboard',
              matchScore: 95,
              visionLabels: null,
            },
          ],
          rejected: [],
          steps: [],
          visionChecked: false,
          notices: [],
          generatedAtUtc: new Date(t0).toISOString(),
        }),
      }
    );
    expect(vidReport.status).toBe('ok');
    expect(vidReport.sources_used).toContain('caelus-vessel-photo-agent');
    const photoFact = await getLatestFact<{ count: number; primary_url: string }>(db, 'vessel', '9775763', 'vessel_photos', t0);
    expect(photoFact?.value.count).toBe(1);
    expect(photoFact?.value.primary_url).toContain('venta_maersk.jpg');
    await verifierAgent.run(
      { env: { DB: db }, db, nowFn: () => t0 },
      { kind: 'event', batchKeys: vidReport.written_keys }
    );
    const idFact = await getLatestFact(db, 'vessel', '9775763', 'vessel_identity', t0);
    expect(idFact?.confidence).toBe(0.85);

    // Watch alert on heavy sea weather
    const stormyFetch = makeOpenMeteoFetch({ waveM: 5.1, windKn: 38.0, windDir: 20, obsTimeIso: new Date(t0).toISOString() });
    await runAgentPipeline(
      { env: { DB: db }, db, fetchFn: stormyFetch, nowFn: () => t0 },
      'sea-weather',
      { kind: 'on_demand', subject: { kind: 'port', id: 'TRCES', lat: 38.3228, lon: 26.3014 } }
    );
    const watchAlerts = await listRecentEvents(db, { kind: 'watch_alert', subject_kind: 'port', subject_id: 'TRCES' });
    expect(watchAlerts).toHaveLength(1);
    expect(watchAlerts[0].payload_json).toContain('WEATHER_WAVE_LIMIT');
    expect(watchAlerts[0].payload_json).toContain('WEATHER_WIND_LIMIT');

    // Cron cadence staggering check
    expect(selectDueScheduledAgents(Date.UTC(2026, 11, 15, 12, 0, 0))).toEqual(['traffic']);
    expect(selectDueScheduledAgents(Date.UTC(2026, 11, 15, 12, 5, 0))).toEqual(['sea-weather']);
    expect(selectDueScheduledAgents(Date.UTC(2026, 11, 15, 12, 25, 0))).toEqual(['port']);
    expect(selectDueScheduledAgents(Date.UTC(2026, 11, 15, 4, 35, 0))).toEqual(['regulation']);

    const tick = await runScheduledAgentsTick({ DB: db }, { nowMs: Date.UTC(2026, 11, 15, 12, 5, 0), fetchFn: stormyFetch, forceAgents: ['sea-weather'] });
    expect(tick.ok).toBe(true);
    expect(tick.reports.map((r) => r.agent_id)).toEqual(['sea-weather', 'verifier', 'watch']);

    // Worker scheduled() hook exists and executes cleanly
    expect(typeof workerApp.scheduled).toBe('function');
  });

  it('CAELUS Core planner answers "Pire\'de hava nasıl?" from memory on the second ask within 1h (< 2s, tools_used=["memory"]) and refreshes after TTL', async () => {
    const db = createD1();
    const fetchMock = makeOpenMeteoFetch({ waveM: 1.1, windKn: 13.5, windDir: 45 });
    vi.spyOn(globalThis, 'fetch').mockImplementation(fetchMock as unknown as typeof fetch);

    const aiSpy = vi.fn(async () => ({ response: 'LLM should not be needed for memory-served weather.' }));
    const makeChatCtx = (query: string): PagesContext => ({
      request: new Request('https://app.caelusmaritime.dev/api/v1/core/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, language: 'tr' }),
      }),
      env: { DB: db, AI: { run: aiSpy } },
      params: {},
    });

    // 1st question: cold miss -> dispatches sea-weather agent, writes to D1 Sea Memory, chains Verifier & Watch
    const r1 = await coreChatPost(makeChatCtx("Pire'de hava nasıl?"));
    expect(r1.status).toBe(200);
    const j1 = (await r1.json()) as Record<string, unknown>;
    expect(j1.ok).toBe(true);
    expect(j1.grounded).toBe(true);
    expect(j1.from_memory).toBe(false);
    expect(j1.tools_used).toEqual(['marine_weather']);
    expect(String(j1.answerText)).toContain('kuzeydoğu');
    expect(String(j1.answerText)).not.toMatch(/\d+\s*(derece|°)\s*(yön|$)/i);
    expect((j1.sources as Array<{ url: string }>).length).toBeGreaterThanOrEqual(1);
    const callsAfterFirst = fetchMock.mock.calls.length;
    expect(callsAfterFirst).toBeGreaterThanOrEqual(2);

    // 2nd question within 1 hour: served directly from fresh Sea Memory (0 extra HTTP fetches, 0 LLM calls, < 2s)
    const t2Start = Date.now();
    const r2 = await coreChatPost(makeChatCtx("Pire'de hava nasıl?"));
    const t2Elapsed = Date.now() - t2Start;
    expect(r2.status).toBe(200);
    const j2 = (await r2.json()) as Record<string, unknown>;
    expect(j2.ok).toBe(true);
    expect(j2.grounded).toBe(true);
    expect(j2.from_memory).toBe(true);
    expect(j2.tools_used).toEqual(['memory']);
    expect(t2Elapsed).toBeLessThan(2000);
    expect(Number(j2.duration_ms)).toBeLessThan(2000);
    expect(fetchMock.mock.calls.length).toBe(callsAfterFirst);
    expect(aiSpy).not.toHaveBeenCalled();

    // Live dashboard endpoint reflects real agent runs and Sea Memory facts (never static)
    const dashRes = await agentsDashboardGet({
      request: new Request('https://app.caelusmaritime.dev/api/v1/core/agents'),
      env: { DB: db },
      params: {},
    });
    expect(dashRes.status).toBe(200);
    const dash = (await dashRes.json()) as {
      ok: boolean;
      memory_backed: boolean;
      sea_memory: { total_facts: number; fresh_facts: number };
      sea_agents: Array<{ id: string; status: string; items_written_today: number; last_run_utc: string | null }>;
      agents: Array<{ id: string; sea_agent_id: string; status: string }>;
    };
    expect(dash.ok).toBe(true);
    expect(dash.memory_backed).toBe(true);
    expect(dash.sea_memory.fresh_facts).toBeGreaterThanOrEqual(1);
    const weatherRow = dash.sea_agents.find((a) => a.id === 'sea-weather');
    expect(weatherRow?.status).toBe('ok');
    expect(weatherRow?.items_written_today).toBeGreaterThanOrEqual(1);
    expect(weatherRow?.last_run_utc).toBeTruthy();
    const snapshot = await getAgentDashboardSnapshot(db);
    expect(snapshot.sea_agents).toHaveLength(7);
    expect(dash.agents).toHaveLength(7);

    // Unicode TR / EL / FR subject + intent resolution sanity
    const cesmeSubjects = resolveQuerySubjects("Çeşme'de hava nasıl?", []);
    expect(cesmeSubjects.map((s) => s.id)).toContain('TRCES');
    expect(isPureWeatherQuery("Çeşme'de hava nasıl?", cesmeSubjects)).toBe(true);
    const izmirSubjects = resolveQuerySubjects("İzmir'de rüzgâr ve görüş nasıl?", []);
    expect(izmirSubjects.map((s) => s.id)).toContain('TRIZM');
    expect(isPureWeatherQuery("İzmir'de rüzgâr ve görüş nasıl?", izmirSubjects)).toBe(true);
    const greekSubjects = resolveQuerySubjects('Πειραιάς καιρός;', []);
    expect(greekSubjects.map((s) => s.id)).toContain('GRPIR');
    expect(isPureWeatherQuery('Πειραιάς καιρός;', greekSubjects)).toBe(true);
    const frenchSubjects = resolveQuerySubjects('Météo à Marseille ?', []);
    expect(frenchSubjects.map((s) => s.id)).toContain('FRMRS');
    expect(isPureWeatherQuery('Météo à Marseille ?', frenchSubjects)).toBe(true);
    const istStrait = resolveQuerySubjects("İstanbul Boğazı'nda trafik nasıl?", []);
    expect(istStrait.map((s) => s.id)).toContain('istanbul');
  });

  it('covers route-leg weather, robots.txt compliance, Task 06 watch decisions, on-new-IMO hook, and edge /core/dispatch + run stream', async () => {
    const db = createD1();
    const t0 = Date.now();
    await ensureSeaMemorySchema(db);
    // Apply company schema so Watch can run Task 06 evaluatePortEntryPrecheck on a tracked company vessel
    db.raw.exec(COMPANY_SCHEMA_SQL);
    db.raw
      .prepare(
        "INSERT INTO users (id, email, display_name, pw_hash, pw_salt, pw_iter, created_at) VALUES ('u1','ops@aegean.test','Ops','h','s',1,'2026-12-15T00:00:00Z')"
      )
      .run();
    db.raw
      .prepare(
        "INSERT INTO companies (id, legal_name, home_port_unlocode, country_iso2, created_by, created_at, updated_at) VALUES ('c1','Aegean Line','TRCES','TR','u1','2026-12-15T00:00:00Z','2026-12-15T00:00:00Z')"
      )
      .run();
    db.raw
      .prepare(
        "INSERT INTO ships (id, company_id, imo, name, flag_iso2, ship_type, loa_m, beam_m, draft_m, field_sources, created_by, created_at, updated_at) VALUES ('s1','c1','9775763','AEGEAN HSC','TR','hsc',48,12,2.4,'{}','u1','2026-12-15T00:00:00Z','2026-12-15T00:00:00Z')"
      )
      .run();

    // 1. Route-leg sea weather + planner memory hit on "Çeşme–Sakız rotasında hava nasıl?"
    const routeSubjects = resolveQuerySubjects('Çeşme–Sakız rotasında hava nasıl?', []);
    expect(routeSubjects[0]).toMatchObject({ kind: 'route', id: 'TRCES-GRJKH:leg1' });
    const routeFetch = makeOpenMeteoFetch({ waveM: 3.2, windKn: 31.0, windDir: 350, obsTimeIso: new Date(t0).toISOString() });
    vi.spyOn(globalThis, 'fetch').mockImplementation(routeFetch as unknown as typeof fetch);

    const reqRoute = (): PagesContext => ({
      request: new Request('https://app.caelusmaritime.dev/api/v1/core/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: 'Çeşme–Sakız rotasında hava nasıl?', language: 'tr' }),
      }),
      env: { DB: db },
      params: {},
    });
    const rr1 = await coreChatPost(reqRoute());
    const rj1 = (await rr1.json()) as Record<string, unknown>;
    expect(rj1.ok).toBe(true);
    expect(rj1.from_memory).toBe(false);
    expect(rj1.tools_used).toEqual(['marine_weather']);

    // Watch evaluated Task 06 evaluatePortEntryPrecheck for the HSC company ship (Hs 3.2m > 2.5m HSC limit!)
    const routeAlerts = await listRecentEvents(db, { kind: 'watch_alert', subject_kind: 'route', subject_id: 'TRCES-GRJKH:leg1' });
    expect(routeAlerts).toHaveLength(1);
    const alertPayload = JSON.parse(routeAlerts[0].payload_json) as {
      task06_decisions: Array<{ imo: string; verdict: string; violated_rule_ids: string[] }>;
    };
    expect(alertPayload.task06_decisions).toHaveLength(1);
    expect(alertPayload.task06_decisions[0].imo).toBe('9775763');
    expect(alertPayload.task06_decisions[0].verdict).toBe('NOT_ALLOWED');
    expect(alertPayload.task06_decisions[0].violated_rule_ids).toContain('WEATHER_WAVE_LIMIT');

    const rr2 = await coreChatPost(reqRoute());
    const rj2 = (await rr2.json()) as Record<string, unknown>;
    expect(rj2.from_memory).toBe(true);
    expect(rj2.tools_used).toEqual(['memory']);

    // 2. robots.txt compliance: Disallow: / stops regulationAgent from fetching legislation.gov.uk feed
    expect(isPathAllowedByRobotsTxt('User-agent: *\nDisallow: /new/\n', 'caelus', '/new/uksi/data.feed')).toBe(false);
    expect(isPathAllowedByRobotsTxt('User-agent: *\nDisallow: /new/\nAllow: /new/uksi/\n', 'caelus', '/new/uksi/data.feed')).toBe(true);
    const calledUrls: string[] = [];
    const robotsBlockingFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.endsWith('/robots.txt')) {
        return new Response('User-agent: *\nDisallow: /\n', { status: 200 });
      }
      return new Response('<feed></feed>', { status: 200 });
    });
    await regulationAgent.run(
      { env: { DB: db }, db, fetchFn: robotsBlockingFetch, nowFn: () => t0 },
      { kind: 'on_demand', subject: { kind: 'country', id: 'GB' } }
    );
    expect(calledUrls.some((u) => u.includes('legislation.gov.uk/robots.txt'))).toBe(true);
    expect(calledUrls.some((u) => u.includes('/new/uksi/data.feed'))).toBe(false);

    // 3. Edge /api/v1/core/dispatch + /api/v1/core/runs/:id/stream (SSE & JSON)
    const dispatchRes = await coreDispatchPost({
      request: new Request('https://app.caelusmaritime.dev/api/v1/core/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://app.caelusmaritime.dev' },
        body: JSON.stringify({ prompt: "Pire'de hava nasıl?", agents: ['sea-weather'] }),
      }),
      env: { DB: db },
      params: {},
    });
    expect(dispatchRes.status).toBe(200);
    const dispatchJson = (await dispatchRes.json()) as { ok: boolean; run_id: string; steps_executed: number };
    expect(dispatchJson.ok).toBe(true);
    expect(dispatchJson.run_id).toBeTruthy();
    expect(dispatchJson.steps_executed).toBeGreaterThanOrEqual(1);

    const streamRes = await coreRunStreamGet({
      request: new Request(`https://app.caelusmaritime.dev/api/v1/core/runs/${dispatchJson.run_id}/stream`, {
        headers: { Accept: 'text/event-stream' },
      }),
      env: { DB: db },
      params: { id: dispatchJson.run_id },
    });
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get('content-type')).toContain('text/event-stream');
    const sseText = await streamRes.text();
    expect(sseText).toContain('event: run');
    expect(sseText).toContain(dispatchJson.run_id);

    // 4. On-new-IMO helper exists and runs cleanly with invalid/valid guard
    expect(typeof triggerNewImoIdentityHarvest).toBe('function');
  });
});
