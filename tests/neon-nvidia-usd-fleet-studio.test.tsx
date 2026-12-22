import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider, formatFluent, formatCaelusDiagnostic, BCP47_LOCALES } from '../src/i18n';
import { runFluentCompletenessGate } from '../src/i18n/i18n_completeness_gate';
import { FleetStudioView } from '../src/views/FleetStudio';
import {
  buildOpenUsdVesselPackage,
  evaluateFormalVesselSafetyGate,
  forgeVesselAdaptive,
  forgeVesselGlb,
  verifyAdaSparkViaCarbonDaemon,
} from '../src/contracts/fleetStudioIpc';
import {
  fleetVaultStore,
  toCarbonCompanyProfile,
  toCarbonVesselFleetRecord,
} from '../src/data/fleetVaultStore';
import { rapidsLakehouseStore } from '../src/data/rapidsLakehouseStore';
import {
  computeVessel6DoFPhysicsPose,
  WGSL_VESSEL_6DOF_WAVE_VERTEX_SHADER,
} from '../src/three/gpuDrivenVesselPipeline';
import { buildStandaloneHtmlReport, computeExecutiveFeasibilityMetrics } from '../src/components/ExecutiveFeasibilityReportView';
import { ModuleM07PaxHeat } from '../src/modules/passenger';
import { ModuleM33AuthBorder } from '../src/modules/authorities';
import { ModuleM25ExecA4, ModuleM45WrkDiff, ModuleChartAbSplit } from '../src/modules/executive';
import { computeMaritimeSeaRoute } from '../src/routing/maritimeSeaRouter';
import { VERIFIED_MARITIME_PORTS } from '../src/data/portsRegistry';
import { handleCompanyApi } from '../functions/api/v1/company/router';
import { createD1, createKv } from './helpers/d1Sqlite';

/** Routes the page's company-ecosystem calls to the real worker handler on an in-memory D1. */
function stubCompanyBackend() {
  const env = { DB: createD1(), SHIP_PHOTOS: createKv() };
  let cookie = '';
  const realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input), 'https://app.caelusmaritime.dev');
    if (!/^\/api\/v1\/(auth|companies|invites)/.test(url.pathname)) return realFetch(input, init);
    const headers = new Headers(init?.headers);
    if (cookie) headers.set('Cookie', cookie);
    const res = (await handleCompanyApi(new Request(url, { ...init, headers }), env as never, url.pathname))!;
    const set = res.headers.get('Set-Cookie');
    if (set) cookie = set.split(';')[0];
    return res;
  });
  return env;
}
import { evaluateClassAndMaintenanceCosts, evaluateSixChannelCommercialModel } from '../src/commercial/salesAndClassMaintenance';
import { findForbiddenJargon } from '../src/utils/jargonGuard';
import type { VisionModulesContextData } from '../src/modules/types';

const REPO_ROOT = path.resolve(__dirname, '..');
/** Busy CI runners have taken over 10 s for the in-app hull forge; the test itself gets 90 s. */
const FORGE_SETTLE_TIMEOUT_MS = 30_000;

function makeVisionCtx(overrides: Partial<VisionModulesContextData> = {}): VisionModulesContextData {
  return {
    route: null,
    vessel: null,
    allVessels: [],
    evalBundle: null,
    commercial: null,
    maintenance: null,
    avgTicketFareEur: 38,
    expectedLoadFactorPct: 68,
    fuelPriceEurPerTon: 815,
    windSpeedKnots: 16,
    waveHeightMeters: 1.4,
    visibilityNm: 9.0,
    planLocked: false,
    onTogglePlanLock: vi.fn(),
    scenarioName: 'STUDIO-VERIFY-2026',
    onChangeScenarioName: vi.fn(),
    decisionNotes: [],
    onAddDecisionNote: vi.fn(),
    activeRole: 'executive',
    onChangeRole: vi.fn(),
    onOpenVoiceLog: vi.fn(),
    onShowProvenance: vi.fn(),
    onNotifySuccess: vi.fn(),
    calmNotice: null,
    ...overrides,
  };
}

describe('CAELUS NEON — Fleet Studio, Adaptive Photo-to-GLB/OpenUSD, Ada SPARK, RAPIDS & 6-DoF Globe', () => {
  beforeEach(() => {
    fleetVaultStore.resetAll();
    rapidsLakehouseStore.reset();
  });

  it('1. 4-Language Fluent i18n parity passes 100% for all Fleet Studio, OpenUSD, Ada SPARK & RAPIDS keys', () => {
    const report = runFluentCompletenessGate(path.join(REPO_ROOT, 'src', 'i18n', 'locales'));
    expect(report.failures).toEqual([]);
    expect(report.ok).toBe(true);

    // Exact verbatim strings from CAELUS_NEON_NVIDIA_OpenUSD_Studio_Pack.zip & CAELUS_NEON_Fleet_GLB_Studio_Pack.zip
    expect(formatFluent('tr-TR', 'studio-tier-cpu')).toBe('Motor: CPU-Native INT8 (< 1 sn)');
    expect(formatFluent('en-US', 'studio-tier-tensorrt')).toBe('Engine: NVIDIA TensorRT (< 50 ms)');
    expect(formatFluent('el-GR', 'studio-btn-export-usd')).toBe('Εξαγωγή OpenUSD (.usdc)');
    expect(formatFluent('fr-FR', 'studio-badge-ada-spark-ok')).toBe('Porte de Sécurité Ada SPARK : VÉRIFIÉE');
    expect(formatFluent('en-US', 'studio-badge-rapids-synced')).toBe('Spark + RAPIDS Parquet Summary: READY');
    expect(formatFluent('tr-TR', 'fleet-studio-title')).toBe('Filo ve 3D Gemi Stüdyosu');
    expect(formatFluent('en-US', 'fleet-empty-state')).toBe(
      'Fleet vault is empty. Create a company profile and add your first vessel to begin.'
    );
    expect(formatFluent('el-GR', 'fleet-btn-flip-bow')).toBe('Αντιστροφή Πλώρης (+Z)');
    expect(formatFluent('fr-FR', 'fleet-btn-seal-vault')).toBe('Ajouter à la Flotte et Sceller');

    for (const loc of BCP47_LOCALES) {
      expect(findForbiddenJargon(formatFluent(loc, 'studio-badge-rapids-synced'))).toEqual([]);
      expect(findForbiddenJargon(formatFluent(loc, 'fleet-photo-dropzone'))).toEqual([]);
    }
  });

  it('2. Empty-Start Fleet Studio renders zero demo ships, creates company, validates IMO mod-10, forges GLB + OpenUSD, flips bow & seals to USER_VAULT', async () => {
    stubCompanyBackend();
    const onVesselSealed = vi.fn();
    const { container } = render(
      <I18nProvider initialLocale="en">
        <FleetStudioView onVesselSealed={onVesselSealed} />
      </I18nProvider>
    );

    // Empty-start state: zero demo vessels, empty banner visible, zero forbidden jargon
    expect(screen.getByTestId('fleet-empty-state-banner')).toHaveTextContent(
      'Fleet vault is empty. Create a company profile and add your first vessel to begin.'
    );
    expect(fleetVaultStore.getState().vessels).toHaveLength(0);
    expect(findForbiddenJargon(container.textContent || '')).toEqual([]);

    // Company ecosystem: create an account, then set up the company profile (no preset list).
    fireEvent.click(await screen.findByTestId('company-auth-tab-register'));
    fireEvent.change(screen.getByTestId('company-auth-name'), { target: { value: 'Deniz Kaya' } });
    fireEvent.change(screen.getByTestId('company-auth-email'), { target: { value: 'deniz@aegean.example' } });
    fireEvent.change(screen.getByTestId('company-auth-password'), { target: { value: 'long enough password' } });
    fireEvent.submit(screen.getByTestId('company-auth-form'));
    fireEvent.change(await screen.findByTestId('company-field-legal_name'), {
      target: { value: 'Aegean Maritime Holdings' },
    });
    fireEvent.change(screen.getByTestId('company-field-brand_color'), {
      target: { value: '#1e3a5f' },
    });
    fireEvent.submit(screen.getByTestId('company-create-form'));
    await waitFor(() => expect(fleetVaultStore.getState().companies).toHaveLength(1));
    expect(fleetVaultStore.getState().companies[0].brandColorHex).toBe('#1E3A5F');
    expect(await screen.findByTestId('company-my-role')).toHaveTextContent('Owner');

    // Manually entered fleet: add a ship with its particulars.
    fireEvent.click(screen.getByText('Vessel (IMO)'));
    fireEvent.click(await screen.findByTestId('fleet-ship-add'));
    fireEvent.change(screen.getByTestId('fleet-ship-field-imo'), { target: { value: '9074729' } });
    fireEvent.change(screen.getByTestId('fleet-ship-field-name'), { target: { value: 'AEGEAN ARROW' } });
    fireEvent.change(screen.getByTestId('fleet-ship-field-loa_m'), { target: { value: '42' } });
    fireEvent.submit(screen.getByTestId('fleet-ship-form'));
    expect(await screen.findByTestId('fleet-registry-ship-9074729')).toHaveTextContent('AEGEAN ARROW');

    // Fill Vessel Technical Form & check live IMO modulo-10 check digit
    fireEvent.change(screen.getByTestId('fleet-vessel-name-input'), {
      target: { value: 'M/V AEGEAN ARROW' },
    });

    // Invalid IMO first -> Fail-Closed Ada SPARK halt
    fireEvent.change(screen.getByTestId('fleet-imo-input'), {
      target: { value: '9074720' },
    });
    expect(screen.getByTestId('fleet-imo-mod10-badge').getAttribute('data-valid')).toBe('false');
    expect(screen.getByTestId('studio-ada-spark-badge').getAttribute('data-gate-status')).toBe('FAIL_CLOSED_HALT');

    // Valid IMO 9074729 (9*7+0*6+7*5+4*4+7*3+2*2 = 63+0+35+16+21+4 = 139 -> 9) -> CLEARED
    fireEvent.change(screen.getByTestId('fleet-imo-input'), {
      target: { value: '9074729' },
    });
    expect(screen.getByTestId('fleet-imo-mod10-badge').getAttribute('data-valid')).toBe('true');
    // No size given yet: nothing is made up, so the gate does not clear, no figure is shown and no model is built.
    expect(screen.getByTestId('studio-ada-spark-badge').getAttribute('data-gate-status')).toBe('FAIL_CLOSED_HALT');
    expect(screen.getByTestId('studio-metrics-readout').textContent).not.toMatch(/\d/);
    expect(screen.getByTestId('fleet-flag-input')).toHaveValue('');
    fireEvent.click(screen.getByTestId('fleet-btn-parametric-fallback'));
    expect(screen.getByTestId('fleet-size-required')).toHaveTextContent('Enter the length, beam and draft first');
    expect(screen.getByTestId('fleet-btn-seal-vault')).toBeDisabled();
    fireEvent.change(screen.getByTestId('fleet-loa-input'), { target: { value: '42' } });
    fireEvent.change(screen.getByTestId('fleet-beam-input'), { target: { value: '11.2' } });
    fireEvent.change(screen.getByTestId('fleet-draft-input'), { target: { value: '2.1' } });
    expect(screen.getByTestId('studio-ada-spark-badge').getAttribute('data-gate-status')).toBe('CLEARED');

    // 1-Click Parametric Hull Forge (< 1s local CPU-Native INT8)
    fireEvent.click(screen.getByTestId('fleet-btn-parametric-fallback'));
    // The seal button is enabled only once the forge has fully settled (`forging` false and a model
    // present). A click on a still-disabled button is silently ignored, which is how this test used
    // to time out with "spy called 0 times" on busy runners. Wait for that precondition itself.
    await waitFor(
      () => {
        expect(screen.getByTestId('fleet-forge-status-line')).toBeInTheDocument();
        // If the button stays disabled, this names the missing item in the log.
        expect(screen.queryByTestId('fleet-seal-missing')?.textContent ?? '').toBe('');
        expect(screen.getByTestId('fleet-btn-seal-vault')).not.toBeDisabled();
        expect(screen.getByTestId('fleet-btn-parametric-fallback')).not.toBeDisabled();
      },
      // Locally the forge settles in ~1.5 s; on a CI runner shared with the Rust build it has gone
      // past 10 s (#82, #94, #119), so allow 30 s.
      { timeout: FORGE_SETTLE_TIMEOUT_MS }
    );
    expect(screen.getByTestId('studio-btn-export-glb')).not.toBeDisabled();
    expect(screen.getByTestId('studio-btn-export-usd')).not.toBeDisabled();

    // Flip Bow (+Z)
    const flipBtn = screen.getByTestId('fleet-btn-flip-bow');
    expect(flipBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(flipBtn);
    expect(flipBtn.getAttribute('aria-pressed')).toBe('true');

    // Seal to USER_VAULT
    fireEvent.click(screen.getByTestId('fleet-btn-seal-vault'));
    // Sealing signs the record and lazy-loads the GLB vault module, which can pass 1 s on a busy runner.
    await waitFor(
      () => {
        expect(onVesselSealed).toHaveBeenCalledTimes(1);
      },
      { timeout: FORGE_SETTLE_TIMEOUT_MS }
    );
    expect(fleetVaultStore.getState().vessels).toHaveLength(1);
    expect(fleetVaultStore.getState().vessels[0].imo).toBe('9074729');
    expect(fleetVaultStore.getState().vessels[0].flipBowZ).toBe(true);
    expect(fleetVaultStore.getState().vessels[0]).toMatchObject({ flag: '', shipTypeText: null, paxCapacity: 0 });
    expect(fleetVaultStore.getState().vessels[0].ed25519SignatureHex).toHaveLength(128);

    // Click KANIT/PROOF on Ada SPARK safety badge -> ProvenancePopover displays SHA-256 & Ed25519
    fireEvent.click(screen.getByTestId('studio-ada-spark-proof-btn'));
    expect(screen.getByTestId('provenance-popover')).toBeInTheDocument();
    expect(screen.getByTestId('provenance-formal-gate-row').textContent).toContain('CLEARED');
    expect(screen.getByTestId('provenance-ed25519-row').textContent).toContain('Ed25519');
    vi.unstubAllGlobals();
  }, 90_000);

  it('2b. A company whose server id ends with a hyphen can seal, and the screen names what is still missing until then', async () => {
    stubCompanyBackend();
    // About 3 in 100 server ids end with "-". The vault trims that hyphen, so force one on every run.
    const realRandom = globalThis.crypto.getRandomValues.bind(globalThis.crypto);
    const random = vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(((bytes: Uint8Array) => {
      realRandom(bytes);
      if (bytes.length === 12) bytes[11] = (bytes[11] & 0xc0) | 62;
      return bytes;
    }) as typeof globalThis.crypto.getRandomValues);
    const onVesselSealed = vi.fn();
    render(
      <I18nProvider initialLocale="en">
        <FleetStudioView onVesselSealed={onVesselSealed} />
      </I18nProvider>
    );
    const missing = () => screen.queryByTestId('fleet-seal-missing')?.textContent ?? '';

    // Nothing typed yet: no list of demands on an untouched page.
    expect(missing()).toBe('');
    fireEvent.change(screen.getByTestId('fleet-vessel-name-input'), { target: { value: 'M/V AEGEAN ARROW' } });
    for (const what of ['company profile', 'valid IMO number', 'length, beam and draft', '3D model']) expect(missing()).toContain(what);
    expect(missing()).not.toContain('vessel name');

    fireEvent.click(await screen.findByTestId('company-auth-tab-register'));
    fireEvent.change(screen.getByTestId('company-auth-name'), { target: { value: 'Deniz Kaya' } });
    fireEvent.change(screen.getByTestId('company-auth-email'), { target: { value: 'deniz2@aegean.example' } });
    fireEvent.change(screen.getByTestId('company-auth-password'), { target: { value: 'long enough password' } });
    fireEvent.submit(screen.getByTestId('company-auth-form'));
    fireEvent.change(await screen.findByTestId('company-field-legal_name'), { target: { value: 'Aegean Maritime Holdings' } });
    fireEvent.submit(screen.getByTestId('company-create-form'));
    await screen.findByTestId('company-my-role');
    random.mockRestore();
    await waitFor(() => expect(missing()).not.toContain('company profile'));

    fireEvent.change(screen.getByTestId('fleet-imo-input'), { target: { value: '9074729' } });
    // Name and IMO are in, the size is not: the step with the size boxes stays open.
    expect(screen.getByTestId('fleet-stage-card-2')).toHaveAttribute('data-status', 'done');
    expect(screen.getByTestId('fleet-loa-input')).toBeVisible();
    fireEvent.change(screen.getByTestId('fleet-loa-input'), { target: { value: '42' } });
    fireEvent.change(screen.getByTestId('fleet-beam-input'), { target: { value: '11.2' } });
    fireEvent.change(screen.getByTestId('fleet-draft-input'), { target: { value: '2.1' } });
    expect(missing()).toMatch(/: \W*3D model\W*$/);

    fireEvent.click(screen.getByTestId('fleet-btn-parametric-fallback'));
    await waitFor(() => expect(screen.getByTestId('fleet-btn-seal-vault')).not.toBeDisabled(), {
      timeout: FORGE_SETTLE_TIMEOUT_MS,
    });
    expect(screen.queryByTestId('fleet-seal-missing')).toBeNull();
    fireEvent.click(screen.getByTestId('fleet-btn-seal-vault'));
    await waitFor(() => expect(onVesselSealed).toHaveBeenCalledTimes(1));
    expect(fleetVaultStore.getState().vessels[0]).toMatchObject({ imo: '9074729', loaMeters: 42, beamMeters: 11.2, draftMeters: 2.1 });
    // The sealed ship is listed under this company too.
    expect(await screen.findByTestId('studio-fleet-card-9074729')).toBeInTheDocument();
  }, 90_000);

  it('3. Adaptive IPC handles NVIDIA TensorRT (<50ms) daemon response & builds valid OpenUSD (.usdc) package', async () => {
    const originalFetch = globalThis.fetch;
    try {
      // Build real minimal glTF binary via offline forge first so ArrayBuffer is authentic
      const localRes = await forgeVesselAdaptive(
        {
          companyId: 'cmp_test',
          imoNumber: 9074729,
          hullArchetype: 'ROPAX_FERRY',
          loaMm: 128_000,
          beamMm: 21_500,
          draftMm: 5_200,
          flipBowZ: false,
          brandColorHex: '#1E3A5F',
        },
        { tryDaemon: false, companyName: 'Test Marine Co' }
      );

      expect(localRes.executionTier).toBe('CPU_NATIVE_INT8');
      expect(localRes.triangleCount).toBeGreaterThan(100);
      expect(new DataView(localRes.glbArrayBuffer).getUint32(0, true)).toBe(0x46546c67); // 'glTF'
      const usdText = new TextDecoder().decode(localRes.openUsdBytes);
      expect(usdText).toContain('#usda 1.0');
      expect(usdText).toContain('defaultPrim = "CaelusVessel"');
      expect(usdText).toContain('originConvention = "WaterlineMidships_BowPlusZ"');
      expect(usdText).toContain('int caelus:imoNumber = 9074729');
      expect(usdText).toContain('int64 caelus:loaMm = 128000');
      expect(usdText).toContain('def Mesh "HullWatertightMesh"');
      expect(usdText).toContain('def Xform "HydrodynamicPhysics"');
      expect(usdText).toContain('PhysicsRigidBodyAPI');
      expect(usdText).toContain('bool caelusAdaSparkVerified = true');

      // Mock CARBON JSON response (`fleet_api.rs` default JSON payload with `glbBase64` + `openUsdUsda` + `TIER1_NVIDIA_RTX_TENSOR_RT`)
      const b64Glb = Buffer.from(new Uint8Array(localRes.glbArrayBuffer)).toString('base64');
      globalThis.fetch = vi.fn(async () =>
        new Response(
          JSON.stringify({
            imoNumber: 9074729,
            glbBase64: b64Glb,
            glbSha256: localRes.sha256,
            glbSizeBytes: localRes.glbArrayBuffer.byteLength,
            glbSourceMode: 'PHOTO_FORGED_TENSORRT',
            openUsdUsda: usdText,
            openUsdSha256: localRes.openUsdSha256,
            telemetry: {
              hardware: { activeTier: 'TIER1_NVIDIA_RTX_TENSOR_RT' },
              lod0Triangles: 6420,
              totalMs: 38,
            },
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }
        )
      ) as unknown as typeof fetch;

      const v1Res = await forgeVesselGlb({
        companyId: 'cmp-test',
        imoNumber: 9074729,
        hullArchetype: 'ROPAX_FERRY',
        loaMm: 128_000,
        beamMm: 21_500,
        draftMm: 5_200,
        flipBowZ: false,
        brandColorHex: '#1E3A5F',
      });
      expect(v1Res.triangleCount).toBe(6420);
      expect(v1Res.generationMs).toBe(38);
      expect(v1Res.mode).toBe('PHOTO_FORGED_TENSORRT');

      const trtRes = await forgeVesselAdaptive({
        companyId: 'cmp-test',
        imoNumber: 9074729,
        hullArchetype: 'ROPAX_FERRY',
        loaMm: 128_000,
        beamMm: 21_500,
        draftMm: 5_200,
        flipBowZ: false,
        brandColorHex: '#1E3A5F',
      });
      expect(trtRes.executionTier).toBe('NVIDIA_TENSORRT_FP16');
      expect(trtRes.source).toBe('CARBON_DAEMON');
      expect(trtRes.generationMs).toBe(38);
      expect(trtRes.adaSparkGateVerified).toBe(true);
      expect(trtRes.mode).toBe('PHOTO_FORGED_TENSORRT');

      // Direct OpenUSD package builder check
      const usd = buildOpenUsdVesselPackage({
        imoNumber: 9074729,
        vesselName: 'AEGEAN STAR',
        companyId: 'cmp-test',
        companyName: 'Test Marine Co',
        hullArchetype: 'HSC_CATAMARAN',
        loaMeters: 48,
        beamMeters: 12.4,
        draftMeters: 2.2,
        flipBowZ: true,
        brandColorHex: '#0F172A',
        executionTier: 'NVIDIA_TENSORRT_FP16',
        triangleCount: 6420,
        glbSha256: localRes.sha256,
        adaSparkGateVerified: true,
      });
      expect(usd.filename).toBe('IMO_9074729_CAELUS_OpenUSD.usdc');
      expect(new TextDecoder().decode(usd.bytes)).toContain('double3 xformOp:rotateXYZ = (0, 180, 0)');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('4. Spark + RAPIDS Parquet sync propagates to M07, M33, and M45; Company branding propagates to M25 White A4; Sealed vessels appear in A/B Compare', async () => {
    const company = fleetVaultStore.createCompanyProfile({
      legalName: 'Hellenic Blue Line SA',
      homePortUnLocode: 'GRPIR',
      brandColorHex: '#0F4C81',
    });

    // Ingest valid local Apache Parquet binary ('PAR1' magic)
    const fakeParquet = new Uint8Array(2048);
    fakeParquet.set([0x50, 0x41, 0x52, 0x31], 0); // 'PAR1'
    fakeParquet.set([0x50, 0x41, 0x52, 0x31], fakeParquet.length - 4);
    const ingestRes = rapidsLakehouseStore.ingestLocalParquetBytes('rapids_m07_m33_m45.parquet', fakeParquet, 1280);
    expect(ingestRes.ok).toBe(true);

    const ctx = makeVisionCtx();
    render(
      <I18nProvider initialLocale="en">
        <div>
          <ModuleM07PaxHeat ctx={ctx} />
          <ModuleM25ExecA4 ctx={ctx} />
          <ModuleM33AuthBorder ctx={ctx} />
          <ModuleM45WrkDiff ctx={ctx} />
          <ModuleChartAbSplit ctx={ctx} />
        </div>
      </I18nProvider>
    );

    expect(screen.getByTestId('m07-rapids-parquet-badge')).toHaveTextContent('Spark + RAPIDS Parquet Summary: READY');
    expect(screen.getByTestId('m33-rapids-parquet-badge')).toHaveTextContent('Spark + RAPIDS Parquet Summary: READY');
    expect(screen.getByTestId('m45-rapids-parquet-badge')).toHaveTextContent('Spark + RAPIDS Parquet Summary: READY');
    expect(screen.getByTestId('m25-brand-badge')).toHaveTextContent('Hellenic Blue Line SA');

    // Verify M25 standalone HTML A4 printout receives company profile branding & high-contrast ink
    const route = computeMaritimeSeaRoute(VERIFIED_MARITIME_PORTS[0], VERIFIED_MARITIME_PORTS[1]);
    const commercial = evaluateSixChannelCommercialModel({
      baseOneWayFareEur: 38,
      dailyRoundTrips: 2,
      vesselPaxCapacity: 400,
      expectedLoadFactorPct: 70,
      operatingDaysPerYear: 215,
    });
    const maintenance = evaluateClassAndMaintenanceCosts({
      vessel: null,
      societyId: 'DNV',
      scenario: 'baseline',
    });
    const dummyBundle = {
      safety: {
        overallSafe: true,
        verdictBadgeTr: 'Tam Emniyetli',
        squatMeters: 0.3,
        effectiveUkcMeters: 5.5,
        requiredMinUkcMeters: 1.2,
        maxWaveLimitMeters: 2.5,
        clauses: [],
        executiveSummaryTr: 'OK',
      },
      optimization: {
        solverStatus: 'OK',
        recommendedSpeedKnots: 22,
        recommendedDailyRoundTrips: 2,
        oneWayDurationMinutes: 60,
        turnaroundMinutes: 30,
        fuelPerRoundTripKg: 1000,
        dailyFuelCostEur: 1600,
        dailyEtsCarbonCostEur: 220,
        dailyPortDuesEur: 800,
        dailyGrossRevenueEur: 21000,
        dailyNetOperatingMarginEur: 17000,
        breakevenLoadFactorPct: 28,
        breakevenPassengersPerLeg: 110,
      },
      impactGraph: { nodes: [], edges: [] },
    } as any;
    const metrics = computeExecutiveFeasibilityMetrics({
      vessel: null,
      evalBundle: dummyBundle,
      commercial,
      maintenance,
    });
    const html = buildStandaloneHtmlReport({
      route,
      vessel: null,
      evalBundle: dummyBundle,
      commercial,
      maintenance,
      metrics,
      locale: 'en',
      companyProfile: company,
    });
    expect(html).toContain('Hellenic Blue Line SA');
    expect(html).toContain('#0F4C81');
    expect(html).toContain('color: #0f172a');
  });

  it('5. WGSL 6-DoF Wave/Draft/Squat shader & deterministic evaluator stay bounded and sub-8.3ms', () => {
    expect(WGSL_VESSEL_6DOF_WAVE_VERTEX_SHADER).toContain('vs_vessel_6dof');
    expect(WGSL_VESSEL_6DOF_WAVE_VERTEX_SHADER).toContain('flipBowZ');
    expect(WGSL_VESSEL_6DOF_WAVE_VERTEX_SHADER).toContain('squatM');

    const pose = computeVessel6DoFPhysicsPose({
      timeSec: 18.5,
      waveHeightHsMeters: 2.1,
      windSpeedKnots: 24,
      windDirectionDeg: 310,
      vesselHeadingDeg: 220,
      speedKnots: 26,
      loaMeters: 48,
      beamMeters: 12.2,
      draftMeters: 2.2,
      channelDepthMeters: 8.5,
      flipBowZ: true,
    });

    expect(Math.abs(pose.rollRad)).toBeLessThan(0.08);
    expect(Math.abs(pose.pitchRad)).toBeLessThan(0.04);
    expect(pose.squatMeters).toBeGreaterThan(0);
    expect(pose.dynamicDraftMeters).toBeGreaterThan(2.2);
    expect(pose.yawFlipRad).toBeCloseTo(Math.PI, 4);

    // Formal gate rejects dangerous draft exceeding berth depth
    const haltGate = evaluateFormalVesselSafetyGate({
      imoNumber: '9074729',
      loaMeters: 120,
      beamMeters: 20,
      draftMeters: 11.5,
      berthDepthMeters: 12.0,
    });
    expect(haltGate.status).toBe('FAIL_CLOSED_HALT');
    expect(haltGate.z3Lean4Verified).toBe(false);
  });

  it('6. Legacy Purge Checklist: zero MOCK_VESSELS, DEMO_FLEET, BoxGeometry, VisionModulesHub.tsx, or dark #000000 inputs', () => {
    expect(fs.existsSync(path.join(REPO_ROOT, 'src', 'modules', 'VisionModulesHub.tsx'))).toBe(false);
    const fleetStudioDir = path.join(REPO_ROOT, 'src', 'views', 'FleetStudio');
    for (const file of fs.readdirSync(fleetStudioDir)) {
      if (!file.endsWith('.tsx') && !file.endsWith('.ts')) continue;
      const content = fs.readFileSync(path.join(fleetStudioDir, file), 'utf8');
      expect(content).not.toContain('BoxGeometry');
      expect(content).not.toContain('MOCK_VESSELS');
      expect(content).not.toContain('DEMO_FLEET');
      expect(content).not.toContain('#000000');
      expect(content).not.toMatch(/boxShadow:\s*['"`](?!none\b)/i);
    }
  });

  it('7. End-to-End NEON <-> CARBON Contract Alignment: strict JSON schemas, all 13 CARBON diagnostic keys in 4 locales, and MCP Ada SPARK bridge', async () => {
    // 1. Validate all 13 canonical CARBON diagnostic keys from schemas/diagnostic_keys.json exist in all 4 .ftl bundles
    const diagSchema = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'schemas', 'diagnostic_keys.json'), 'utf8')
    ) as { keys: Record<string, { params: Record<string, string> }> };
    const allKeys = Object.keys(diagSchema.keys);
    expect(allKeys.length).toBeGreaterThanOrEqual(13);
    expect(allKeys).toContain('diag-spark-imo-checkdigit-invalid');
    expect(allKeys).toContain('diag-spark-berth-ukc-rejected');
    expect(allKeys).toContain('diag-spark-colreg19-rejected');

    for (const loc of BCP47_LOCALES) {
      const renderedImo = formatCaelusDiagnostic(loc, {
        i18nKey: 'diag-spark-imo-checkdigit-invalid',
        params: { imo_candidate: 9552071 },
      });
      expect(renderedImo).toContain('9552071');
      expect(renderedImo).not.toBe(formatFluent(loc, 'status-no-data'));

      const renderedUkc = formatCaelusDiagnostic(loc, {
        diagnostic: {
          i18nKey: 'diag-spark-berth-ukc-rejected',
          params: {
            vessel_imo: 9552070,
            effective_ukc_mm: 700,
            min_ukc_mm: 1500,
            port_unlocode: 'TRIZM',
          },
        },
      });
      expect(renderedUkc).toContain('TRIZM');
      expect(renderedUkc).toContain('700');
    }

    // 2. Validate strict CompanyProfile & VesselFleetRecord serialization against CARBON JSON schemas
    const companySchema = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'schemas', 'company_profile.schema.json'), 'utf8')
    ) as { properties: Record<string, unknown>; required: string[] };
    const vesselSchema = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'schemas', 'vessel_fleet_record.schema.json'), 'utf8')
    ) as { properties: Record<string, unknown>; required: string[] };

    const company = fleetVaultStore.createCompanyProfile({
      legalName: 'Marmara Express Lines A.S.',
      homePortUnLocode: 'TRIST',
      brandColorHex: '#0A3D62',
      logoDataUrl: 'data:image/png;base64,AAAA',
    });
    const companyWire = toCarbonCompanyProfile(company);
    expect(companyWire.companyId).toMatch(/^[a-z0-9-]{3,48}$/);
    for (const reqKey of companySchema.required) {
      expect(companyWire).toHaveProperty(reqKey);
    }
    for (const actualKey of Object.keys(companyWire)) {
      expect(companySchema.properties).toHaveProperty(actualKey);
    }

    const forged = await forgeVesselAdaptive(
      {
        companyId: company.companyId,
        imoNumber: 9552070,
        hullArchetype: 'HSC_CATAMARAN',
        loaMm: 88_000,
        beamMm: 24_000,
        draftMm: 3_600,
        flipBowZ: false,
        brandColorHex: company.brandColorHex,
      },
      { tryDaemon: false, companyName: company.legalName }
    );
    const { record } = await fleetVaultStore.sealVesselToVault({
      company,
      imo: '9552070',
      name: 'OSMANGAZI-1',
      mmsi: '271000999',
      flag: 'TR',
      classificationSociety: 'DNV',
      hullArchetype: 'HSC_CATAMARAN',
      loaMeters: 88,
      beamMeters: 24,
      draftMeters: 3.6,
      serviceSpeedKnots: 28,
      paxCapacity: 800,
      carCapacity: 120,
      flipBowZ: false,
      glbSourceMode: forged.mode,
      glbArrayBuffer: forged.glbArrayBuffer,
      glbSha256: forged.sha256,
      openUsdUsda: forged.openUsdUsda,
      openUsdSha256: forged.openUsdSha256,
      executionTier: forged.executionTier,
      triangleCount: forged.triangleCount,
      generationMs: forged.generationMs,
      adaSparkGateVerified: true,
    });
    const vesselWire = toCarbonVesselFleetRecord(record);
    expect(vesselWire.loaMm).toBe(88_000);
    expect(vesselWire.serviceSpeedCkn).toBe(2_800);
    expect(vesselWire.flagIso3166).toBe('TR');
    for (const reqKey of vesselSchema.required) {
      expect(vesselWire).toHaveProperty(reqKey);
    }
    for (const actualKey of Object.keys(vesselWire)) {
      expect(vesselSchema.properties).toHaveProperty(actualKey);
    }

    // 3. Verify MCP `verify_ada_spark_safety_gate` client roundtrip
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = vi.fn(async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}'));
        expect(body.method).toBe('tools/call');
        expect(body.params.name).toBe('verify_ada_spark_safety_gate');
        return new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              approved: true,
              nativeAdaSparkLinked: true,
              imoValid: true,
              berthUkcValid: true,
              colreg19Valid: true,
              effectiveUkcMm: 2200,
              diagnostics: [],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as unknown as typeof fetch;

      const sparkVerdict = await verifyAdaSparkViaCarbonDaemon({
        imoNumber: 9552070,
        vesselLoaMm: 88_000,
        vesselBeamMm: 24_000,
        vesselDraftMm: 3_600,
        portDepthMm: 6_500,
        minUkcMm: 1_500,
        portUnlocode: 'TRIST',
      });
      expect(sparkVerdict?.approved).toBe(true);
      expect(sparkVerdict?.nativeAdaSparkLinked).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
