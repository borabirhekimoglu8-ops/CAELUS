import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  runZeroFakeGate,
  scanTypeScriptSourceForZeroFake,
} from '../scripts/zero-fake-gate';
import {
  LocalEntityRegistry,
  localEntityRegistry,
} from '../src/data/localEntityRegistry';
import {
  AEGEAN_COMPETITORS_2026,
  fetchRegisteredAgentsForPorts,
  getCompetitorsForRoute,
  VERIFIED_PORT_AGENTS,
} from '../src/commercial/portAgentsAndCompetitors';
import { defaultSampleQuotes } from '../src/engines/suppliersLegal/quotes';
import { evaluateAllCertificates } from '../src/engines/classFleet/certificates';
import {
  AirGapViolationError,
  getOfflineState,
  installOfflineFetchGuard,
  resetOfflineModeTelemetry,
  setNetworkDisciplineMode,
} from '../src/core/offlineModeController';
import { fetchPortLiveWeatherEnvelope } from '../src/data/liveWeather';
import { probeLocalSyncService } from '../src/contracts/telemetry';
import { createSimClock } from '../src/core/provenance';
import { seedLocalEntityRegistryForTests } from './fixtures/localEntityTestSeeds';

describe('CARBON P0/P1 — Zero-Fake Gate, LocalEntityRegistry Encrypted Vault & Air-Gap Circuit Breaker', () => {
  beforeEach(() => {
    resetOfflineModeTelemetry();
    installOfflineFetchGuard();
  });

  afterEach(() => {
    resetOfflineModeTelemetry();
    seedLocalEntityRegistryForTests();
  });

  it('1. Compile-time AST Zero-Fake Gate passes 100% of src/ with 0 violations and catches all forbidden patterns', () => {
    const prodReport = runZeroFakeGate(process.cwd());
    expect(prodReport.scannedFiles).toBeGreaterThanOrEqual(260);
    expect(prodReport.violations).toEqual([]);
    expect(prodReport.ok).toBe(true);

    const badSnippet = `
      const label = "Örnek kayıt: Tedarikçi C";
      const draft = activeVessel?.draftMeters ?? 2.05;
      const fuelPrice = input.fuelPrice ?? 850;
      const comps = AEGEAN_COMPETITORS_2026.slice(0, 5);
      const t = Date.now();
      const r = Math.random();
    `;
    const caught = scanTypeScriptSourceForZeroFake(
      badSnippet,
      'src/commercial/unifiedFeasibilityEngine.ts'
    );
    const rules = new Set(caught.map((v) => v.rule));
    expect(rules.has('ZERO_MOCK_STRING')).toBe(true);
    expect(rules.has('ZERO_SILENT_DEFAULT')).toBe(true);
    expect(rules.has('ZERO_HARDCODED_FALLBACK')).toBe(true);
    expect(rules.has('DETERMINISM_VIOLATION')).toBe(true);
    expect(caught.length).toBeGreaterThanOrEqual(6);
  });

  it('2. Cold-Start Unseeded Production State returns [] and MISSING_USER_DATA with zero fake critical badges', async () => {
    localEntityRegistry.clear();

    expect(VERIFIED_PORT_AGENTS.length).toBe(0);
    expect(AEGEAN_COMPETITORS_2026.length).toBe(0);

    const agentQuery = localEntityRegistry.queryPortAgents(['TRSEF', 'GRSMI']);
    expect(agentQuery.status).toBe('MISSING_USER_DATA');
    expect(agentQuery.items).toEqual([]);

    const compQuery = localEntityRegistry.queryCompetitors('TRSEF', 'GRSMI');
    expect(compQuery.status).toBe('MISSING_USER_DATA');
    expect(compQuery.items).toEqual([]);

    const liveAgents = await fetchRegisteredAgentsForPorts('TRSEF', 'GRSMI', 37.756, 26.976);
    expect(liveAgents.status).toBe('MISSING_USER_DATA');
    expect(liveAgents.agents).toEqual([]);
    expect(getCompetitorsForRoute('TRSEF', 'GRSMI')).toEqual([]);
    expect(defaultSampleQuotes('bunkering')).toEqual([]);

    const certs = evaluateAllCertificates(new Date('2026-07-15T00:00:00.000Z'), {});
    const criticals = certs.filter((c) => c.bucket === 'expired' || c.bucket === 'd30');
    expect(criticals).toEqual([]);
  });

  it('3. LocalEntityRegistry WebCrypto AES-256-GCM encryption & ProvenanceEnvelope seal roundtrip', async () => {
    const isolated = new LocalEntityRegistry();
    const aesKey = await globalThis.crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      true,
      ['encrypt', 'decrypt']
    );
    isolated.setEncryptionKey(aesKey);

    isolated.upsertPortAgents(
      [
        {
          id: 'vault-agent-1',
          unlocode: 'TRCES',
          agencyName: 'Çeşme Deniz Acenteliği A.Ş.',
          registryBody: 'İMEAK DTO',
          licenseCode: 'DTO-3599',
          corporateDomain: 'cesmedto.com.tr',
          quayAddress: 'Ulusoy Limanı No:2',
          phone: '+90 232 712 00 00',
          servicesTr: ['Hudut Manifesto'],
          isOfficialChamberMember: true,
          hasCorporateSslDomain: true,
          hasPhysicalQuayOffice: true,
          hasVisaManifestAuth: true,
          yearsActive: 11,
        },
      ],
      { observedAtIso: '2026-07-15T08:00:00.000Z' }
    );

    const q = isolated.queryPortAgents(['TRCES']);
    expect(q.status).toBe('OK');
    expect(q.envelopes[0].origin).toBe('USER_VAULT');
    expect(q.envelopes[0].sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('4. Air-Gap Circuit Breaker blocks external fetch (503) & WebSocket (throw) in offline modes and Local Sync returns DISABLED_LOCAL_ONLY immediately', async () => {
    const clock = createSimClock('2026-07-15T12:00:00.000Z');
    setNetworkDisciplineMode('AIRGAPPED_FORCED', clock.nowIso());

    const st0 = getOfflineState();
    expect(st0.mode).toBe('AIRGAPPED_FORCED');
    expect(st0.airGapActive).toBe(true);

    // External fetch is intercepted at runtime (503 Offline Mode Active, zero external packets)
    const blockedRes = await window.fetch(
      'https://api.open-meteo.com/v1/forecast?latitude=38.2&longitude=26.7'
    );
    expect(blockedRes.status).toBe(503);
    const blockedJson = (await blockedRes.json()) as { offlineBlocked: boolean; mode: string };
    expect(blockedJson.offlineBlocked).toBe(true);
    expect(blockedJson.mode).toBe('AIRGAPPED_FORCED');

    // External WebSocket is blocked synchronously by Air-Gap Circuit Breaker
    expect(() => new WebSocket('wss://stream.aisstream.io/v0/stream')).toThrowError(
      AirGapViolationError
    );

    const stAfter = getOfflineState();
    expect(stAfter.circuitBreakerTripped).toBe(true);
    expect(stAfter.blockedExternalCount).toBeGreaterThanOrEqual(2);
    expect(stAfter.blockedWebSocketCount).toBeGreaterThanOrEqual(1);

    // Live weather respects air-gap without hitting external network (never INGEST_LIVE)
    const weatherEnv = await fetchPortLiveWeatherEnvelope(38.198, 26.765, clock);
    expect(weatherEnv.origin).toBe('COMPUTED_DETERMINISTIC');

    // Missing local-sync (127.0.0.1:8787) returns DISABLED_LOCAL_ONLY in < 100ms without timeout stall
    const t0 = performance.now();
    const syncProbe = await probeLocalSyncService('http://127.0.0.1:8787');
    const elapsedMs = performance.now() - t0;
    expect(syncProbe.syncMode).toBe('DISABLED_LOCAL_ONLY');
    expect(syncProbe.online).toBe(false);
    expect(elapsedMs).toBeLessThan(100);

    // Simulate browser offline event transition
    setNetworkDisciplineMode('ONLINE_OPT_IN', clock.nowIso());
    expect(getOfflineState().mode).toBe('ONLINE_OPT_IN');
    window.dispatchEvent(new Event('offline'));
    expect(getOfflineState().mode).toBe('BROWSER_OFFLINE');
  });
});
