import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../src/i18n';
import { fleetVaultStore, type SealedFleetVesselRecord } from '../src/data/fleetVaultStore';
import { rapidsLakehouseStore } from '../src/data/rapidsLakehouseStore';
import { persistOnboardedShipMeta } from '../src/domain/onboarding/firstRunModel';
import type { ShipModel } from '../src/naval/shipyard';
import { FleetHorizon } from '../src/screens/fleet/FleetHorizon';
import { dimensionProvenanceOf, sealedShip } from '../src/screens/fleet/fleetShip';
import { FIRST_LINE, type StoredLine, type YardBuildMetrics } from '../src/screens/fleet/yard';
import { FleetStudioView } from '../src/views/FleetStudio';

// Generic valid Modulo-10 IMO (9*7 + 1*6 + 2*5 + 3*4 + 4*3 + 5*2 = 63+6+10+12+12+10 = 113 -> check digit 3).
const GENERIC_IMO = '9123453';

const makeSealed = (imo: string, over: Partial<SealedFleetVesselRecord> = {}): SealedFleetVesselRecord => ({
  imo,
  name: 'TEST VESSEL ALPHA',
  companyId: 'cmp-generic',
  companyLegalName: 'Generic Maritime Co',
  companyHomePortUnLocode: '',
  brandColorHex: '#071729',
  accentColorHex: '#C4A66F',
  companyLogoDataUrl: null,
  mmsi: '',
  flag: 'MT',
  classificationSociety: null,
  hullArchetype: 'ROPAX_FERRY',
  shipTypeText: 'passenger ship',
  loaMeters: 42.0,
  beamMeters: 11.2,
  draftMeters: 2.1,
  serviceSpeedKnots: 0,
  grossTonnage: 480,
  paxCapacity: 0,
  carCapacity: 0,
  flipBowZ: false,
  glbSourceMode: 'PARAMETRIC_PURE',
  photoAssetSha256: null,
  glbSha256: 'a'.repeat(64),
  openUsdSha256: 'b'.repeat(64),
  executionTier: 'CPU_NATIVE_INT8',
  triangleCount: 240,
  sizeBytes: 4096,
  generationMs: 15,
  adaSparkGateVerified: false,
  ed25519SignatureHex: '',
  photoPreviewDataUrl: null,
  sealedAtIso: '2026-12-24T12:00:00Z',
  ...over,
});

const yardMock = vi.hoisted(() => ({
  layDown: vi.fn(),
  saveLine: vi.fn(),
  stored: null as StoredLine | null,
  metrics: null as YardBuildMetrics | null,
}));

vi.mock('../src/screens/fleet/yard', async (real) => ({
  ...(await real<typeof import('../src/screens/fleet/yard')>()),
  readPhoto: async () => ({ width: 24, height: 16, rgba: new Uint8ClampedArray(24 * 16 * 4) }),
  layDown: yardMock.layDown,
  loadLine: async () => yardMock.stored,
  saveLine: yardMock.saveLine,
  builtShip: () => null,
  builtMetrics: () => yardMock.metrics,
}));

const modelUploadMock = vi.hoisted(() => vi.fn());
vi.mock('../src/three/uploadedPhotoModel', () => ({
  modelUploadedPhoto: modelUploadMock,
}));

vi.mock('../src/core/vesselPhotoStore', () => ({
  loadVesselPhoto: vi.fn(async () => null),
  saveVesselPhoto: vi.fn(async () => undefined),
  deleteVesselPhoto: vi.fn(async () => undefined),
}));

const makeModel = (over: Partial<ShipModel> = {}): ShipModel =>
  ({
    lengthM: 42.0,
    beamM: 11.2,
    draftM: 2.1,
    vertices: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 1, 0, 1]),
    indices: new Uint32Array([0, 0, 0]),
    cardVertices: new Float32Array(0),
    cardIndices: new Uint32Array(0),
    lines: new Uint32Array(0),
    texture: { width: 4, height: 4, near: new Uint8ClampedArray(64), far: new Uint8ClampedArray(64), gain: [1, 1] },
    mask: new Uint8Array(16),
    lights: [],
    bridge: null,
    measured: {
      cameraAngleDeg: 14,
      bowHeightM: 4.8,
      sternHeightM: 4.2,
      deckCount: 2,
      funnelCount: 1,
      lifeboatCount: 0,
      houseBeamM: 9.8,
      airDraftM: 12.5,
    },
    proof: {
      verdict: 'unverified',
      length: 'holds',
      fullness: 'holds',
      tonnage: null,
      builtLengthM: 41.8,
      officialLengthM: 42.0,
      blockCoefficient: 0.56,
      blockRange: [0.5, 0.7],
      builtTonnage: 510,
      officialTonnage: null,
      tonnageGap: null,
      underwaterVolumeM3: 554,
    },
    ...over,
  }) as ShipModel;

beforeEach(() => {
  localStorage.clear();
  fleetVaultStore.resetAll();
  rapidsLakehouseStore.reset();
  yardMock.stored = null;
  yardMock.metrics = null;
  yardMock.layDown.mockReset();
  yardMock.saveLine.mockReset();
  modelUploadMock.mockReset();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, found: false }), { status: 200 })));
  URL.createObjectURL = vi.fn(() => 'blob:test-photo');
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('K1b(3)(i) — Generic dimension provenance fix (unverified/manual dimensions are NEVER "official-record")', () => {
  it('never labels unrecorded or partially missing vault dimensions as official in FleetHorizon', async () => {
    // Case 1: No onboarded metadata at all (e.g. legacy or unverified vault record with 42.0 × 11.2 × 2.1 m).
    const unverifiedRec = makeSealed(GENERIC_IMO, { photoPreviewDataUrl: 'data:image/png;base64,AA==' });
    expect(dimensionProvenanceOf(sealedShip(unverifiedRec))).toBe('unknown');

    // Case 2: Onboarded when identity endpoint returned found: false (provenance: 'missing', typedIn === [] and sources === []).
    persistOnboardedShipMeta({
      imo: GENERIC_IMO,
      grossTonnage: null,
      buildYear: null,
      fieldProvenance: { loaMeters: 'missing', beamMeters: 'missing', draftMeters: 'missing' },
      fieldSources: {},
      photo: null,
      lastPosition: null,
      onboardingElapsedMs: 10,
      onboardedAtUtc: '2026-12-24T00:00:00Z',
    });
    expect(dimensionProvenanceOf(sealedShip(unverifiedRec))).toBe('unknown');

    // Put record into real store via hydrate simulation:
    vi.spyOn(fleetVaultStore, 'getState').mockReturnValue({
      companies: [],
      activeCompanyId: null,
      vessels: [unverifiedRec],
      hydrated: true,
    });
    yardMock.stored = { line: FIRST_LINE, kind: 'passenger', primaryBlob: new Blob(['x']), sisterConfirmed: true, sisterOf: 'SISTER ONE' };
    yardMock.layDown.mockResolvedValue({
      ok: true,
      ship: makeModel({
        ownPhotoCount: 0,
        sisterShips: ['SISTER ONE'],
        surfaceOrigins: [
          { region: 'nearSide', source: 'sister', view: 'primary', sisterName: 'SISTER ONE', sisterTag: 'kardeş gemi: SISTER ONE' },
          { region: 'farSide', source: 'sister', view: 'primary', sisterName: 'SISTER ONE', sisterTag: 'kardeş gemi: SISTER ONE' },
          { region: 'bow', source: 'rule' },
          { region: 'stern', source: 'rule' },
          { region: 'underwaterAndDecks', source: 'rule' },
        ],
      }),
    });

    render(
      <I18nProvider initialLocale="tr">
        <FleetHorizon
          selectedVessel={null}
          homePort={null}
          asked={null}
          onSelectVessel={vi.fn()}
          onStartVoyage={vi.fn()}
          onAskCore={vi.fn()}
          onOpenOnGlobe={vi.fn()}
          onBack={vi.fn()}
          workshop={<p>workshop</p>}
        />
      </I18nProvider>,
    );

    const originDims = await screen.findByTestId('fleet-origin-dimensions');
    expect(originDims).toHaveAttribute('data-source', 'unverified');
    expect(originDims).toHaveTextContent('Kaynağı doğrulanmadı (bilinmiyor)');
    expect(originDims).not.toHaveTextContent('Açık kayıttan');

    const identitySize = screen.getByTestId('fleet-identity-size');
    expect(identitySize).toHaveTextContent('bilinmiyor');

    // Sister-ship provenance in UI: labelled "kardeş gemi: SISTER ONE" and own photo count is strictly 0.
    expect(screen.getByTestId('fleet-origin-sister')).toHaveTextContent('kardeş gemi: SISTER ONE');
    expect(screen.getByTestId('fleet-own-photo-count')).toHaveTextContent('Bu geminin kendi fotoğrafı: 0');
  });

  it('keeps legacy 3D engines strictly idle behind "Diğer yollar" in FleetStudioView, and downgrades unverified "official-record" provenance', async () => {
    render(
      <I18nProvider initialLocale="tr">
        <FleetStudioView />
      </I18nProvider>,
    );

    // Selecting a photo + typing manual dimensions must NOT auto-start any legacy 3D engine or download models.
    fireEvent.change(screen.getByTestId('fleet-imo-input'), { target: { value: GENERIC_IMO } });
    fireEvent.change(screen.getByTestId('fleet-vessel-name-input'), { target: { value: 'TEST VESSEL ALPHA' } });
    fireEvent.change(screen.getByTestId('fleet-loa-input'), { target: { value: '42' } });
    fireEvent.change(screen.getByTestId('fleet-beam-input'), { target: { value: '11.2' } });
    fireEvent.change(screen.getByTestId('fleet-draft-input'), { target: { value: '2.1' } });

    fireEvent.click(screen.getByText('Fotoğraf'));
    const fileInput = screen.getByTestId('fleet-photo-file-input');
    fireEvent.change(fileInput, { target: { files: [new File(['img'], 'side.jpg', { type: 'image/jpeg' })] } });

    // Nothing started automatically!
    expect(modelUploadMock).not.toHaveBeenCalled();

    // Open Stage 4 ("Model") -> legacy engines sit inside closed <details data-testid="studio-other-ways"> ("Diğer yollar").
    fireEvent.click(screen.getByText('Model'));
    const details = screen.getByTestId('studio-other-ways') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(within(details).getByText('Diğer yollar')).toBeInTheDocument();

    // Even when a legacy engine returns `{ part: 'hull', source: 'official-record' }`,
    // FleetStudioView downgrades it to manual/unverified because the dimensions were NOT from an official record!
    const minimalGlb = new Uint8Array(12);
    new DataView(minimalGlb.buffer).setUint32(0, 0x46546c67, true);
    new DataView(minimalGlb.buffer).setUint32(4, 2, true);
    new DataView(minimalGlb.buffer).setUint32(8, 12, true);
    modelUploadMock.mockResolvedValue({
      ok: true,
      glbBytes: minimalGlb,
      engine: 'twin',
      kind: 'twin',
      segmentation: 'heuristic',
      stats: { bowSide: 'left' },
      provenance: [
        { part: 'hull', source: 'official-record', detail: 'length, beam and draft' },
        { part: 'superstructure', source: 'photo-measured', detail: 'blocks' },
      ],
      generationMs: 12,
    });

    fireEvent.click(screen.getByTestId('fleet-model-engine-twin'));
    await waitFor(() => expect(modelUploadMock).toHaveBeenCalledOnce());

    const provList = await screen.findByTestId('fleet-twin-provenance');
    expect(provList).toHaveTextContent('Elle girildi');
    expect(provList).not.toHaveTextContent('Resmi kayıt');
    expect(provList.querySelector('.fleet-twin-source--official-record')).toBeNull();
  });
});

describe('K1b(3)(i) — "Perde arkası" honest verification audit', () => {
  it('displays "doğrulanmadı" on every single unmeasured line under "Perde arkası"', async () => {
    const rec = makeSealed(GENERIC_IMO, { ed25519SignatureHex: '' });
    vi.spyOn(fleetVaultStore, 'getState').mockReturnValue({
      companies: [],
      activeCompanyId: null,
      vessels: [rec],
      hydrated: true,
    });

    render(
      <I18nProvider initialLocale="tr">
        <FleetHorizon
          selectedVessel={null}
          homePort={null}
          asked={null}
          onSelectVessel={vi.fn()}
          onStartVoyage={vi.fn()}
          onAskCore={vi.fn()}
          onOpenOnGlobe={vi.fn()}
          onBack={vi.fn()}
          workshop={<p>workshop</p>}
        />
      </I18nProvider>,
    );

    const behind = await screen.findByTestId('fleet-section-behind');
    for (const id of [
      'fleet-behind-fingerprint',
      'fleet-behind-budget',
      'fleet-behind-prover',
      'fleet-behind-seal',
      'fleet-behind-rapids',
      'fleet-behind-int8',
      'fleet-behind-network',
    ]) {
      expect(within(behind).getByTestId(id).querySelector('dd')).toHaveTextContent('doğrulanmadı');
    }
  });

  it('shows real values ONLY for lines with live measurements while keeping unmeasured lines as "doğrulanmadı"', async () => {
    const validSig = 'ab'.repeat(64); // 128 hex chars
    const rec = makeSealed(GENERIC_IMO, { photoPreviewDataUrl: 'data:image/png;base64,AA==', ed25519SignatureHex: validSig });
    vi.spyOn(fleetVaultStore, 'getState').mockReturnValue({
      companies: [],
      activeCompanyId: null,
      vessels: [rec],
      hydrated: true,
    });
    yardMock.stored = { line: FIRST_LINE, kind: 'passenger', primaryBlob: new Blob(['x']), sisterConfirmed: true, sisterOf: 'SISTER' };
    yardMock.metrics = { buildMs: 42, triangles: 1280, measuredNetworkCalls: 0 };
    yardMock.layDown.mockResolvedValue({ ok: true, ship: makeModel() });

    render(
      <I18nProvider initialLocale="tr">
        <FleetHorizon
          selectedVessel={null}
          homePort={null}
          asked={null}
          onSelectVessel={vi.fn()}
          onStartVoyage={vi.fn()}
          onAskCore={vi.fn()}
          onOpenOnGlobe={vi.fn()}
          onBack={vi.fn()}
          workshop={<p>workshop</p>}
        />
      </I18nProvider>,
    );

    await screen.findByTestId('fleet-proof-verdict');
    expect(screen.getByTestId('fleet-behind-fingerprint').querySelector('dd')?.textContent).toMatch(/^[0-9a-f]{16}…$/);
    expect(screen.getByTestId('fleet-behind-budget').querySelector('dd')).toHaveTextContent('42 ms');
    expect(screen.getByTestId('fleet-behind-seal').querySelector('dd')).toHaveTextContent(`${validSig.slice(0, 16)}…`);
    expect(screen.getByTestId('fleet-behind-network').querySelector('dd')).toHaveTextContent('0 ağ isteği (ölçüldü)');

    // Unmeasured lines (Ada SPARK, Spark/RAPIDS, INT8) MUST still say "doğrulanmadı"!
    expect(screen.getByTestId('fleet-behind-prover').querySelector('dd')).toHaveTextContent('doğrulanmadı');
    expect(screen.getByTestId('fleet-behind-rapids').querySelector('dd')).toHaveTextContent('doğrulanmadı');
    expect(screen.getByTestId('fleet-behind-int8').querySelector('dd')).toHaveTextContent('doğrulanmadı');
  });
});

describe('K1b(3)(e) — AddShip sister-ship confirmation gate', () => {
  it('blocks using a photo as sister ship until explicit confirmation checkbox and sister ship name are given', async () => {
    vi.spyOn(fleetVaultStore, 'getState').mockReturnValue({
      companies: [],
      activeCompanyId: null,
      vessels: [],
      hydrated: true,
    });
    yardMock.layDown.mockResolvedValue({ ok: true, ship: makeModel() });

    render(
      <I18nProvider initialLocale="tr">
        <FleetHorizon
          selectedVessel={null}
          homePort={null}
          asked={null}
          onSelectVessel={vi.fn()}
          onStartVoyage={vi.fn()}
          onAskCore={vi.fn()}
          onOpenOnGlobe={vi.fn()}
          onBack={vi.fn()}
          workshop={<p>workshop</p>}
        />
      </I18nProvider>,
    );

    // Offline manual entry (0 fetch calls for lookup)
    const fetchSpy = vi.mocked(globalThis.fetch);
    fetchSpy.mockClear();
    fireEvent.change(screen.getByTestId('fleet-add-imo'), { target: { value: GENERIC_IMO } });
    fireEvent.click(screen.getByTestId('fleet-add-manual'));
    expect(fetchSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId('fleet-add-name'), { target: { value: 'NEW VESSEL' } });
    fireEvent.change(screen.getByTestId('fleet-add-flagIso2'), { target: { value: 'MT' } });
    fireEvent.change(screen.getByTestId('fleet-add-loaMeters'), { target: { value: '121.1' } });
    fireEvent.change(screen.getByTestId('fleet-add-beamMeters'), { target: { value: '24.5' } });
    fireEvent.change(screen.getByTestId('fleet-add-draftMeters'), { target: { value: '5.25' } });
    fireEvent.click(screen.getByTestId('fleet-add-kind-passenger'));
    fireEvent.click(screen.getByTestId('fleet-add-next'));

    // Toggle sister ship ON without confirming -> photo selection is blocked with alert!
    const sisterToggle = await screen.findByTestId('fleet-sister-toggle');
    fireEvent.click(sisterToggle);
    const fileInput = screen.getByTestId('fleet-add-photo-input');
    fireEvent.change(fileInput, { target: { files: [new File(['x'], 'sister.jpg', { type: 'image/jpeg' })] } });
    expect(screen.getByTestId('fleet-add-note')).toHaveTextContent('onay kutusunu işaretleyin');
    expect(screen.queryByTestId('shipyard-line')).toBeNull();

    // Confirm checkbox AND type sister name -> tag preview "kardeş gemi: SISTER NORD" appears and build succeeds!
    fireEvent.click(screen.getByTestId('fleet-sister-confirm'));
    fireEvent.change(screen.getByTestId('fleet-sister-name'), { target: { value: 'SISTER NORD' } });
    expect(screen.getByTestId('fleet-sister-tag-preview')).toHaveTextContent('kardeş gemi: SISTER NORD');

    fireEvent.change(fileInput, { target: { files: [new File(['x'], 'sister.jpg', { type: 'image/jpeg' })] } });
    await screen.findByTestId('shipyard-line');
    fireEvent.click(screen.getByTestId('fleet-add-build'));
    expect(await screen.findByTestId('fleet-save-sister-tag')).toHaveTextContent('kardeş gemi: SISTER NORD');
    expect(yardMock.layDown.mock.calls[0][1]).toMatchObject({
      sisterConfirmed: true,
      sisterOf: 'SISTER NORD',
    });
  });
});
