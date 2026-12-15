import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { PMTiles, type RangeResponse, type Source } from 'pmtiles';
import {
  expandMaritimeSynonyms,
  rankSemanticDocumentsOffline,
  embedLocalOffline,
  cosineSimilarity,
} from '../src/ai/localBrowserFallback';
import {
  translateAndExtractCorrespondence,
  translateCorrespondenceAsync,
} from '../src/operations/correspondenceTranslator';
import { scanWatchlistAnomalies } from '../src/operations/watchlistEngine';
import { buildChokepointOverrideRecord } from '../src/components/WorldMonitorTab';
import {
  evaluateNaturalLanguageSpatialQuery,
  enrichSpatialIntentWithDaemon,
} from '../src/assistant/spatialIntentEngine';
import {
  buildSyntheticVoicePcm16k,
  getActiveVoiceEngineDisplayLabel,
  installUserWhisperWasmBundle,
  processOfflineVoicePcm16k,
} from '../src/voice/whisperWorkerBridge';
import { formatDurationMinutes, formatFluent, translate, SUPPORTED_LOCALES } from '../src/i18n';
import {
  VesselOfficeReplica,
  syncReplicaWithCarbonDaemon,
} from '../src/domain/sync/crdt-vessel-office';
import { PHOTO_TO_3D_ENGINES, MAX_GLB_BUDGET_BYTES } from '../src/three/photoToGlbBridge';
import { findForbiddenJargon } from '../src/utils/jargonGuard';
import { getPortByUnlocode } from '../src/data/portsRegistry';
import { computeMaritimeSeaRoute } from '../src/routing/maritimeSeaRouter';

import { onRequestGet as healthGet } from '../functions/api/health';
import { onRequestGet as pmtilesGet } from '../functions/api/tiles/basemap.pmtiles';
import { onRequestGet as vesselsGet } from '../functions/api/vessels';
import { onRequestGet as portsGet } from '../functions/api/ports';
import { onRequestGet as geoGet } from '../functions/api/geo/[name]';
import { onRequestGet as slmStatusGet } from '../functions/api/slm-status';
import { onRequestPost as slmTranslatePost } from '../functions/api/slm-translate';
import { onRequestGet as glbPipelineGet } from '../functions/api/glb-pipeline';
import { onRequestGet as agenciesGet } from '../functions/api/v1/agencies';
import { onRequestGet as invariantsGet } from '../functions/api/v1/invariants';
import { onRequestGet as snapshotGet } from '../functions/api/v1/snapshot';

afterEach(() => {
  vi.restoreAllMocks();
});

function createNodeFilePmTilesSource(filePath: string): Source {
  const buf = fs.readFileSync(filePath);
  return {
    getKey: () => filePath,
    async getBytes(offset: number, length: number): Promise<RangeResponse> {
      const slice = buf.subarray(offset, offset + length);
      const ab = slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength);
      return { data: ab };
    },
  };
}

function makeCfContext<P extends Record<string, string> = Record<string, string>>(
  url: string,
  init?: RequestInit,
  params: P = {} as P
) {
  const request = new Request(url, init);
  return {
    request,
    env: {
      ASSETS: {
        async fetch(req: Request | string): Promise<Response> {
          const u = new URL(typeof req === 'string' ? req : req.url);
          const rel = u.pathname.replace(/^\/+/, '');
          const abs = path.resolve(process.cwd(), 'public', rel);
          if (!fs.existsSync(abs)) {
            return new Response('Not found', { status: 404 });
          }
          const data = fs.readFileSync(abs);
          const rangeHeader = req instanceof Request ? req.headers.get('Range') : null;
          if (rangeHeader) {
            const m = rangeHeader.match(/^bytes=(\d+)-(\d*)$/);
            if (m) {
              const start = Number(m[1]);
              const end = m[2] ? Math.min(Number(m[2]), data.length - 1) : data.length - 1;
              const slice = data.subarray(start, end + 1);
              return new Response(slice, {
                status: 206,
                headers: {
                  'Content-Range': `bytes ${start}-${end}/${data.length}`,
                  'Content-Length': String(slice.length),
                  'Accept-Ranges': 'bytes',
                },
              });
            }
          }
          return new Response(data, {
            status: 200,
            headers: { 'Content-Length': String(data.length), 'Accept-Ranges': 'bytes' },
          });
        },
      },
    },
    params,
  };
}

describe('CAELUS NEON — Final Integration & Zero-Fake Suite', () => {
  it('1. 3-tier offline voice rejects invalid wasm magic, never echoes blind hints, and parses daemon transcription', async () => {
    const badBuf = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00, 0x00, 0x00]).buffer;
    const badWasm = await installUserWhisperWasmBundle({
      modelName: 'corrupt.wasm',
      wasmBytes: badBuf,
    });
    expect(badWasm.ok).toBe(false);

    for (const loc of SUPPORTED_LOCALES) {
      const label = getActiveVoiceEngineDisplayLabel('web_speech_pcm_vad', loc);
      expect(label.length).toBeGreaterThan(4);
      expect(findForbiddenJargon(label)).toEqual([]);
    }

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          transcript: 'hızı 26 knot yap',
          rms_energy: 0.14,
          backend_used: 'whisper.cpp-daemon',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const pcm = buildSyntheticVoicePcm16k(0.6);
    const result = await processOfflineVoicePcm16k({
      samples: pcm,
      lang: 'tr',
      transcriptHint: 'SHOULD_NEVER_ECHO_BLIND_HINT',
      forceDaemonProbe: true,
    });
    expect(result.activeEngine).toBe('daemon_whisper_cpp');
    expect(result.transcript).toBe('hızı 26 knot yap');
    expect(result.transcript).not.toContain('SHOULD_NEVER_ECHO_BLIND_HINT');
    expect(Number.isFinite(result.estimatedSnrDb)).toBe(true);
  });

  it('2. Hybrid BM25 + char n-gram + 4-language maritime synonym search matches TR/EN/EL/FR queries', async () => {
    const expanded = expandMaritimeSynonyms(['demurrage', 'βαθυμετρία', 'sanctions']);
    expect(expanded.canonicalConcepts.length).toBeGreaterThanOrEqual(2);

    const docs = [
      {
        id: 'doc-laytime',
        title: 'GENCON 1994 Sürastarya ve Laytime Bildirimi',
        content: 'Liman bekleme süresi ve demurrage hesabı BIMCO SOF zaman çizelgesine göre yapılır.',
      },
      {
        id: 'doc-ukc',
        title: 'Omurga Altı Su Derinliği ve Barrass Squat Kısıtı',
        content: 'Sığ kanal geçişinde su çekimi ve batimetri güvenliği zorunludur.',
      },
      {
        id: 'doc-sanctions',
        title: 'OFAC ve AB Yaptırım Uyum Tarama Protokolü',
        content: 'Gölge filo ve ambargo taraması liman girişinden önce tamamlanır.',
      },
    ];

    const elHits = rankSemanticDocumentsOffline(docs, 'βύθισμα βαθυμετρία ukc');
    expect(elHits.length).toBeGreaterThan(0);
    expect(elHits[0].doc.id).toBe('doc-ukc');

    const frHits = rankSemanticDocumentsOffline(docs, 'sanctions embargo flotte fantôme');
    expect(frHits.length).toBeGreaterThan(0);
    expect(frHits[0].doc.id).toBe('doc-sanctions');

    const v1 = await embedLocalOffline('under keel clearance draft squat bathymetry');
    const v2 = await embedLocalOffline('omurga altı su derinliği su çekimi batimetri');
    const v3 = await embedLocalOffline('bilet komisyonu acente kampanyası');
    expect(v1.vector.length).toBe(384);
    expect(cosineSimilarity(v1.vector, v2.vector)).toBeGreaterThan(
      cosineSimilarity(v1.vector, v3.vector)
    );
  });

  it('3. Correspondence translator extracts real deadlines/amounts & uses daemon correspondence hook', async () => {
    const rawEmail =
      'Subject: Piraeus Berth 4 — NOR & Port Dues\nDear Master, Notice of Readiness tendered at Piraeus Berth 4. Please submit FAL Crew List and confirm port dues of EUR 4,250 before 18 July 2026 14:00 UTC to avoid demurrage.';
    const det = translateAndExtractCorrespondence({ rawText: rawEmail });
    expect(det.detectedLanguage).toBe('en');
    expect(det.extractedAmounts.some((a) => /4[.,]?250/.test(a))).toBe(true);
    expect(det.extractedDeadlines.length).toBeGreaterThan(0);
    expect(det.turkishExecutiveSummary.length).toBeGreaterThan(20);
    expect(det.diplomaticReplyBody.length).toBeGreaterThan(20);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          subject: 'RE: Piraeus Berth 4 — NOR & Port Dues',
          body: 'Dear Operations Team, Confirmed and attached. Best regards.',
          turkish_summary: 'Pire Rıhtım 4 NOR ve 4.250 EUR liman ücreti onayı isteniyor.',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const asyncRes = await translateCorrespondenceAsync({
      rawText: rawEmail,
      forceDaemonProbe: true,
    });
    expect(asyncRes.engineUsed).toBe('carbon_daemon');
    expect(asyncRes.diplomaticReplyBody).toContain('Confirmed and attached');
  });

  it('4. Zero-Fake Watchlist stays silent without real observations and alerts strictly on real events', () => {
    const calmAlerts = scanWatchlistAnomalies({
      activeCorridorCode: 'TRKUS-GRSMI',
      windSpeedKnots: 12,
      waveHeightMeters: 0.6,
    });
    expect(calmAlerts).toEqual([]);

    const realAlerts = scanWatchlistAnomalies({
      activeCorridorCode: 'TRKUS-GRSMI',
      windSpeedKnots: 28,
      waveHeightMeters: 2.2,
      observedCompetitorFare: {
        operatorName: 'Observed Carrier',
        previousFareEur: 42,
        currentFareEur: 36,
        sourceLabelTr: 'Liman Tarife PDF',
      },
      observedAisTarget: {
        vesselName: 'M/V HORIZON',
        mmsi: '271000123',
        speedKnots: 21.4,
        sourceLabelTr: 'NMEA AIVDM',
      },
    });
    expect(realAlerts.some((a) => a.kind === 'competitor_price_drop')).toBe(true);
    expect(realAlerts.some((a) => a.kind === 'storm_squall')).toBe(true);
    expect(realAlerts.some((a) => a.kind === 'new_ais_vessel')).toBe(true);
  });

  it('5. WorldMonitor SHA-256 provenance override & SpatialIntent daemon enrichment work cleanly', async () => {
    const override = buildChokepointOverrideRecord({
      id: 'bosphorus',
      waitHoursNorthbound: 14,
      waitHoursSouthbound: 11,
      surfaceCurrentKnots: 3.4,
      dailyTransits: 108,
      riskLevel: 'elevated',
      noteText: 'KEGM southbound traffic suspended due to fog.',
      sourceUri: 'https://kegm.gov.tr/navtex/2026-041',
    });
    expect(override.sha256Hex).toMatch(/^[0-9a-f]{64}$/);
    expect(override.sourceUri).toBe('https://kegm.gov.tr/navtex/2026-041');

    const origin = getPortByUnlocode('TRKUS')!;
    const dest = getPortByUnlocode('GRSMI')!;
    const route = computeMaritimeSeaRoute(origin, dest);
    const localOutcome = evaluateNaturalLanguageSpatialQuery({
      query: '30 dk ileri CPA vektörleri',
      route,
      vessel: null,
      contextLock: {
        locked: true,
        corridorCode: 'TRKUS-GRSMI',
        vesselImo: null,
        vesselName: null,
        viewport: null,
        activeUtcMs: Date.parse('2026-07-01T10:00:00Z'),
        voyageProgress: 0.25,
      },
    });
    expect(localOutcome.evidence.evaluationMode).toBe('local_deterministic');

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            summary: 'Daemon spatial index verified 0 UKC violations.',
            sql_trace: 'SELECT * FROM spatial_corridor WHERE code = TRKUS-GRSMI',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'VERIFIED',
            ada_spark: { passed: true },
            z3_smt: { passed: true },
            lean4_olean: { verified: true },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const enriched = await enrichSpatialIntentWithDaemon(localOutcome, {
      query: '30 dk ileri CPA vektörleri',
      corridorCode: 'TRKUS-GRSMI',
      vesselImo: '9357597',
      forceDaemonProbe: true,
    });
    expect(enriched.evidence.evaluationMode).toBe('daemon_verified');
    expect(enriched.evidence.daemonInvariants?.overallPassed).toBe(true);
  });

  it('6. i18n formatDurationMinutes & formatFluent fallback chain handle all edge cases across 4 locales', () => {
    expect(formatDurationMinutes('tr', 59.6)).toBe('1sa 00dk');
    expect(formatDurationMinutes('en', 59.6)).toBe('1h 00m');
    expect(formatDurationMinutes('tr', 119.6)).toBe('2sa 00dk');
    expect(formatDurationMinutes('en', -75)).toBe('-1h 15m');
    expect(formatDurationMinutes('el', 0)).toContain('0');
    expect(formatDurationMinutes('fr', null)).toBe('—');
    expect(formatDurationMinutes('tr', Number.NaN)).toBe('—');

    for (const loc of SUPPORTED_LOCALES) {
      const res = formatFluent(loc, 'non-existent-fluent-message-id-xyz');
      expect(res.length).toBeGreaterThan(0);
      expect(translate(loc, 'ui.reloadPage').length).toBeGreaterThan(2);
    }
  });

  it('7. Offline basemap.pmtiles archive is < 15 MiB and serves valid MVT tiles globally & in Med/North Sea', async () => {
    const pmPath = path.resolve(process.cwd(), 'public/tiles/basemap.pmtiles');
    expect(fs.existsSync(pmPath)).toBe(true);
    const stat = fs.statSync(pmPath);
    expect(stat.size).toBeGreaterThan(100_000);
    expect(stat.size).toBeLessThan(15 * 1024 * 1024);

    const pm = new PMTiles(createNodeFilePmTilesSource(pmPath));
    const header = await pm.getHeader();
    expect(header.minZoom).toBe(0);
    expect(header.maxZoom).toBeGreaterThanOrEqual(5);

    const tileGlobal = await pm.getZxy(0, 0, 0);
    expect(tileGlobal?.data.byteLength ?? 0).toBeGreaterThan(500);
    const tileAegean = await pm.getZxy(4, 9, 6);
    expect(tileAegean?.data.byteLength ?? 0).toBeGreaterThan(100);
    const tileNorthSea = await pm.getZxy(5, 16, 10);
    expect(tileNorthSea?.data.byteLength ?? 0).toBeGreaterThan(50);
  });

  it('8. All Cloudflare Pages Functions (/api/*) return real JSON or binary Range 206 with zero HTML fallback', async () => {
    const hRes = await healthGet(makeCfContext('https://app.caelusmaritime.dev/api/health'));
    expect(hRes.status).toBe(200);
    expect(hRes.headers.get('content-type')).toContain('application/json');
    const hJson = (await hRes.json()) as { status: string; mode: string };
    expect(hJson.status).toBe('OK');

    const pmRes = await pmtilesGet(
      makeCfContext('https://app.caelusmaritime.dev/api/tiles/basemap.pmtiles', {
        headers: { Range: 'bytes=0-6' },
      })
    );
    expect(pmRes.status).toBe(206);
    expect(pmRes.headers.get('x-caelus-pmtiles')).toBe('1');
    const magic = new TextDecoder().decode(new Uint8Array(await pmRes.arrayBuffer()));
    expect(magic).toBe('PMTiles');

    const vRes = await vesselsGet(makeCfContext('https://app.caelusmaritime.dev/api/vessels?q=9357597'));
    expect(vRes.status).toBe(200);
    expect(vRes.headers.get('content-type')).toContain('application/json');

    const pRes = await portsGet(makeCfContext('https://app.caelusmaritime.dev/api/ports?q=TRIST'));
    expect(pRes.status).toBe(200);
    const pJson = (await pRes.json()) as { ports: unknown[] };
    expect(Array.isArray(pJson.ports)).toBe(true);

    const gRes = await geoGet(makeCfContext('https://app.caelusmaritime.dev/api/geo/land', undefined, { name: 'land' }));
    expect(gRes.status).toBe(200);
    expect(gRes.headers.get('content-type')).toContain('json');

    const sRes = await slmStatusGet(makeCfContext('https://app.caelusmaritime.dev/api/slm-status'));
    expect(sRes.status).toBe(200);
    expect(sRes.headers.get('content-type')).toContain('application/json');

    const tRes = await slmTranslatePost(
      makeCfContext('https://app.caelusmaritime.dev/api/slm-translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'correspondence',
          rawText: 'Subject: NOR Tendered\nNotice of Readiness tendered at Piraeus. Port dues EUR 2,500 due 12 July 2026.',
        }),
      })
    );
    expect(tRes.status).toBe(200);
    const tJson = (await tRes.json()) as { correspondence: { turkishExecutiveSummary: string } };
    expect(tJson.correspondence.turkishExecutiveSummary.length).toBeGreaterThan(10);

    const glbRes = await glbPipelineGet();
    expect(glbRes.status).toBe(200);
    expect(glbRes.headers.get('content-type')).toContain('application/json');

    // The agencies endpoint requires ?unlocode= or ?country= (400 otherwise); keep the registry calls hermetic.
    const agFetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const target = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const body = target.includes('overpass') ? { elements: [] } : { data: [] };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    const agRes = await agenciesGet(
      makeCfContext('https://app.caelusmaritime.dev/api/v1/agencies?unlocode=TRIST')
    );
    agFetch.mockRestore();
    expect(agRes.status).toBe(200);
    expect(agRes.headers.get('content-type')).toContain('application/json');

    const invRes = await invariantsGet(makeCfContext('https://app.caelusmaritime.dev/api/v1/invariants'));
    expect(invRes.status).toBe(200);
    expect(invRes.headers.get('content-type')).toContain('application/json');
    const inv = (await invRes.json()) as {
      z3_mode: string;
      z3_verified: boolean;
      z3_cases: { verdict: string; as_expected: boolean }[];
    };
    expect(inv.z3_mode).toBe('ci_evidence');
    expect(inv.z3_cases.length).toBeGreaterThanOrEqual(9);
    expect(inv.z3_cases.some((c) => c.verdict === 'UNSAT')).toBe(true);
    expect(inv.z3_verified).toBe(inv.z3_cases.every((c) => c.as_expected));

    const snapRes = await snapshotGet(makeCfContext('https://app.caelusmaritime.dev/api/v1/snapshot'));
    expect(snapRes.status).toBe(200);
    expect(snapRes.headers.get('content-type')).toContain('application/json');
  });

  it('9. CRDT daemon sync fails closed offline and photoToGlbBridge descriptors remain wired', async () => {
    const replica = new VesselOfficeReplica('vessel-test-01');
    replica.setRegister('corridor', 'TRKUS-GRSMI');
    const syncRes = await syncReplicaWithCarbonDaemon(replica, {
      forceDaemonProbe: false,
    });
    expect(syncRes.synced).toBe(true);
    expect(syncRes.mode).toBe('local_offline_crdt');

    expect(MAX_GLB_BUDGET_BYTES).toBe(3 * 1024 * 1024);
    expect(PHOTO_TO_3D_ENGINES.map((e) => e.id)).toEqual(['trellis2', 'hunyuan3d2', 'triposr']);
  });
});
