import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../src/i18n';
import type { SealedFleetVesselRecord } from '../src/data/fleetVaultStore';
import { FleetHorizon, type FleetHorizonProps } from '../src/screens/fleet/FleetHorizon';
import type { ShipModel } from '../src/naval/shipyard';
import { FLEET_COPY } from '../src/screens/fleet/fleetCopy';
import { momentOf } from '../src/screens/fleet/ShipStage';
import { FIRST_LINE, kindOfType, yardInput } from '../src/screens/fleet/yard';
import { skyAt } from '../src/sea/sky';
import { onScreen, type ShipPose } from '../src/sea/ship/pose';

const copy = FLEET_COPY.en;
const IMOS = ['7633155', '8405880', '7359656'];
const record = (imo: string, name: string, more: Partial<SealedFleetVesselRecord> = {}): SealedFleetVesselRecord => ({
  imo, name, companyId: 'fleet-test', companyLegalName: '', companyHomePortUnLocode: '', brandColorHex: '#071729', accentColorHex: '#C4A66F',
  companyLogoDataUrl: null, mmsi: '', flag: 'AX', classificationSociety: null, hullArchetype: 'ROPAX_FERRY', shipTypeText: 'passenger ship',
  loaMeters: 121.1, beamMeters: 24.5, draftMeters: 5.25, serviceSpeedKnots: 0, grossTonnage: 12358, paxCapacity: 0, carCapacity: 0, flipBowZ: false,
  glbSourceMode: 'PARAMETRIC_PURE', photoAssetSha256: null, glbSha256: 'a'.repeat(64), openUsdSha256: 'b'.repeat(64), executionTier: 'CPU_NATIVE_INT8',
  triangleCount: 1, sizeBytes: 1, generationMs: 1, adaSparkGateVerified: false, ed25519SignatureHex: 'c'.repeat(128), photoPreviewDataUrl: null,
  sealedAtIso: '2026-12-24T00:00:00Z', ...more,
});


const vault = vi.hoisted(() => ({ vessels: [] as unknown[], hydrated: true }));
vi.mock('../src/data/fleetVaultStore', async (real) => ({
  ...(await real<typeof import('../src/data/fleetVaultStore')>()),
  useFleetVaultStore: () => ({ companies: [], activeCompanyId: null, ...vault }),
}));
const yard = vi.hoisted(() => ({ layDown: vi.fn(), saveLine: vi.fn(), line: null as unknown }));
vi.mock('../src/screens/fleet/yard', async (real) => ({
  ...(await real<typeof import('../src/screens/fleet/yard')>()),
  readPhoto: async () => ({ width: 10, height: 8, rgba: new Uint8ClampedArray(320) }),
  layDown: yard.layDown,
  loadLine: async () => yard.line,
  saveLine: yard.saveLine,
}));
vi.mock('../src/naval/shipyard/client', () => ({
  buildShipOffPage: vi.fn(),
  outlineShipOffPage: vi.fn(async () => ({ ok: false, reason: 'no-edge' })),
}));
const save = vi.hoisted(() => vi.fn());
vi.mock('../src/screens/fleet/saveShip', () => ({ saveShip: save, shipFiles: vi.fn() }));

const model = (verdict: string) =>
  ({
    lengthM: 121.1, beamM: 24.5, draftM: 5.25, vertices: new Float32Array(3), indices: new Uint32Array(3), cardIndices: new Uint32Array(0),
    measured: { cameraAngleDeg: 26, bowHeightM: 11.1, sternHeightM: 9, deckCount: 4, funnelCount: 1, lifeboatCount: 3, houseBeamM: 24, airDraftM: 32 },
    proof: { verdict, builtLengthM: 121.5, officialLengthM: 121.1, blockCoefficient: 0.51, blockRange: [0.5, 0.7], builtTonnage: 14400, officialTonnage: 12358, tonnageGap: 0.16, underwaterVolumeM3: 7900 },
  }) as unknown as ShipModel;

const answers: Record<string, unknown> = {};
const setup = (over: Partial<FleetHorizonProps> = {}) => {
  const props: FleetHorizonProps = {
    selectedVessel: null, homePort: null, asked: null, onSelectVessel: vi.fn(), onStartVoyage: vi.fn(), onAskCore: vi.fn(),
    onOpenOnGlobe: vi.fn(), onBack: vi.fn(), workshop: <p>old studio</p>, ...over,
  };
  render(<I18nProvider initialLocale="en"><FleetHorizon {...props} /></I18nProvider>);
  return props;
};
const press = (id: string) => fireEvent.click(screen.getByTestId(id));

beforeEach(() => {
  for (const k of Object.keys(answers)) delete answers[k];
  localStorage.clear();
  vault.vessels = [];
  vault.hydrated = true;
  yard.line = null;
  yard.layDown.mockReset();
  save.mockReset();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const key = Object.keys(answers).find((k) => String(url).includes(k));
    return key ? new Response(JSON.stringify(answers[key]), { status: 200 }) : new Response('{}', { status: 404 });
  }));
  URL.createObjectURL = vi.fn(() => 'blob:photo');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the Fleet Studio on the sea', () => {
  it('asks an empty fleet one question and nothing else', async () => {
    setup();
    expect(screen.getByTestId('fleet-title')).toHaveTextContent(copy.firstShip);
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    expect(screen.queryByTestId('fleet-add-cancel')).toBeNull();
    expect(screen.queryByTestId('fleet-start-voyage')).toBeNull();
  });

  it('waits for the fleet to be read before calling it empty', () => {
    vault.hydrated = false;
    setup();
    expect(screen.queryByTestId('fleet-add')).toBeNull();
  });

  it('opens the ship looked at last, and shows only its length when it has no photo', async () => {
    vault.vessels = [record(IMOS[0], 'ECKERÖ'), record(IMOS[1], 'OTSO', { loaMeters: 98.6 })];
    localStorage.setItem('caelus.fleet-last-ship', IMOS[1]);
    setup();
    expect(screen.getByTestId('fleet-title')).toHaveTextContent('OTSO');
    await waitFor(() => expect(screen.getByTestId('fleet-state')).toHaveTextContent(copy.noTwin.noPhoto));
    expect(screen.getByTestId('fleet-true-length')).toHaveTextContent('98.6 m');
    press(`fleet-ship-${IMOS[0]}`);
    expect(screen.getByTestId('fleet-title')).toHaveTextContent('ECKERÖ');
    expect(localStorage.getItem('caelus.fleet-last-ship')).toBe(IMOS[0]);
  });

  it('says what the ship broadcasts, and that it is silent when it is', async () => {
    vault.vessels = [record(IMOS[0], 'ECKERÖ')];
    answers['/voyage/eta'] = {
      ok: true, position: { lat: 60.1, lon: 18.9, sogKn: 6, cogDeg: 327, headingDeg: 327, reportedAtUtc: '2026-12-23T14:05:00Z', source: 'digitraffic' },
      voyage: { destination: 'GRISSLEHAMN' }, seaAtShip: { waveHeightM: 0, windKn: 9 }, computedAtUtc: '2026-12-23T14:06:00Z',
    };
    setup();
    await waitFor(() => expect(screen.getByTestId('fleet-state')).toHaveTextContent('Under way at 6 knots.'));
    const now = screen.getByTestId('fleet-section-now');
    expect(now).toHaveTextContent('GRISSLEHAMN');
    // 0 m is what the model writes where it computes nothing.
    expect(within(now).getByText(copy.now.wave).closest('div')).toHaveTextContent(copy.unknown);
  });

  it('keeps eight ships on the strip and finds the rest behind "All"', () => {
    vault.vessels = Array.from({ length: 20 }, (_, i) => record(String(1000000 + i), `SHIP ${i}`));
    setup();
    expect(screen.getAllByTestId(/^fleet-ship-/)).toHaveLength(8);
    press('fleet-all');
    const sheet = screen.getByTestId('fleet-all-sheet');
    fireEvent.change(within(sheet).getByRole('searchbox'), { target: { value: 'ship 19' } });
    fireEvent.click(within(sheet).getByRole('button', { name: /SHIP 19/ }));
    expect(screen.getByTestId('fleet-title')).toHaveTextContent('SHIP 19');
  });

  it('builds a saved ship from its own photo and line, and shows the proof and the sources', async () => {
    vault.vessels = [record(IMOS[0], 'ECKERÖ', { photoPreviewDataUrl: 'data:photo' })];
    answers['data:photo'] = {};
    yard.line = { line: FIRST_LINE, kind: 'passenger' };
    yard.layDown.mockResolvedValue({ ok: true, ship: model('roughly') });
    setup();
    await waitFor(() => expect(screen.getByTestId('fleet-proof-verdict')).toHaveAttribute('data-verdict', 'roughly'));
    expect(screen.getByTestId('fleet-proof-verdict')).toHaveTextContent('16 percent above');
    expect(screen.getByTestId('fleet-section-behind')).toHaveTextContent(copy.behind.unverified);
    press('fleet-view');
    press('fleet-look-sources');
    expect(screen.getByTestId('fleet-view-panel')).toHaveTextContent(copy.view.sourcesNote);
    fireEvent.click(screen.getByTestId('fleet-show-sizes'));
    expect(screen.getByTestId('fleet-sizes')).toHaveTextContent('length 121.1 m');
    press('fleet-files');
    expect(screen.queryByTestId('fleet-view-panel')).toBeNull();
    for (const kind of ['glb', 'usdz', 'usda', 'rest']) expect(screen.getByTestId(`fleet-file-${kind}`)).toBeInTheDocument();
  });

  it('adds a ship step by step, marks what was typed, and asks for no account', async () => {
    answers['/onboard'] = {
      ok: true, imo: IMOS[0], found: true,
      fields: { name: 'ECKERÖ', flagIso2: 'AX', grossTonnage: 12358, buildYear: 1979, loaMeters: 121.1, beamMeters: 24.5, draftMeters: null, mmsi: null, shipType: 'passenger ship' },
      fieldSources: { name: 'wikidata' }, photo: null, lastPosition: null, sources: [{ id: 'wikidata', url: 'https://www.wikidata.org' }], elapsedMs: 5, fetchedAtUtc: '2026-12-24T00:00:00Z',
    };
    yard.layDown.mockResolvedValue({ ok: true, ship: model('holds') });
    save.mockResolvedValue({ imo: IMOS[0], name: 'ECKERÖ' });
    const props = setup();
    fireEvent.change(screen.getByTestId('fleet-add-imo'), { target: { value: '1234568' } });
    press('fleet-add-lookup');
    expect(screen.getByTestId('fleet-add-note')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('fleet-add-imo'), { target: { value: IMOS[0] } });
    press('fleet-add-lookup');
    await screen.findByTestId('fleet-add-draftMeters');
    press('fleet-add-next');
    expect(screen.getByTestId('fleet-add-note')).toHaveTextContent(copy.add.missing);
    fireEvent.change(screen.getByTestId('fleet-add-draftMeters'), { target: { value: '5,25' } });
    press('fleet-add-next');
    const file = await screen.findByTestId('fleet-add-photo-input');
    fireEvent.change(file, { target: { files: [new File(['x'], 'ship.jpg', { type: 'image/jpeg' })] } });
    await screen.findByTestId('shipyard-line');
    const bow = screen.getByTestId('shipyard-point-bow');
    const before = bow.style.left;
    fireEvent.keyDown(bow, { key: 'ArrowRight' });
    expect(bow.style.left).not.toBe(before);
    press('fleet-add-build');
    await screen.findByTestId('fleet-add-save');
    expect(yard.layDown.mock.calls[0][1]).toMatchObject({ kind: 'passenger', bowTo: 'left', particulars: { draftM: 5.25, grossTonnage: 12358 } });
    await waitFor(() => expect(screen.getByTestId('fleet-title')).toHaveTextContent('ECKERÖ is ready'));
    press('fleet-add-save');
    await waitFor(() => expect(props.onSelectVessel).toHaveBeenCalledWith({ imo: IMOS[0], name: 'ECKERÖ' }));
    expect(save.mock.calls[0][0]).toMatchObject({ draftM: 5.25, typedIn: ['draftMeters'] });
    expect(yard.saveLine).toHaveBeenCalledWith(IMOS[0], expect.objectContaining({ kind: 'passenger' }));
  });

  it('says plainly when a photo does not fit its record', async () => {
    vault.vessels = [record(IMOS[0], 'ECKERÖ', { photoPreviewDataUrl: 'data:photo' })];
    answers['data:photo'] = {};
    yard.layDown.mockResolvedValue({ ok: true, ship: model('fails') });
    setup();
    await waitFor(() => expect(screen.getByTestId('fleet-state')).toHaveTextContent(copy.noTwin.noLine));
    press('fleet-build-twin');
    await screen.findByTestId('shipyard-line');
    press('fleet-add-build');
    await waitFor(() => expect(screen.getByTestId('fleet-title')).toHaveTextContent('does not match its record'));
  });

  it('keeps every old tool one press away', () => {
    vault.vessels = [record(IMOS[0], 'ECKERÖ')];
    const props = setup();
    press('fleet-start-voyage');
    expect(props.onStartVoyage).toHaveBeenCalledOnce();
    press('fleet-ask');
    expect(props.onAskCore).toHaveBeenCalledWith({ screenId: 'fleet_studio', shipImo: IMOS[0], shipName: 'ECKERÖ' });
    press('fleet-view');
    press('fleet-open-map');
    expect(props.onOpenOnGlobe).toHaveBeenCalledWith(expect.objectContaining({ imo: IMOS[0] }));
    press('fleet-open-workshop');
    expect(screen.getByText('old studio')).toBeInTheDocument();
    press('fleet-workshop-back');
    expect(screen.getByTestId('fleet-title')).toHaveTextContent('ECKERÖ');
  });

  it('opens a ship or a number asked for elsewhere', async () => {
    vault.vessels = [record(IMOS[0], 'ECKERÖ'), record(IMOS[1], 'OTSO')];
    setup({ asked: 'otso' });
    expect(screen.getByTestId('fleet-title')).toHaveTextContent('OTSO');
    fireEvent(window, new CustomEvent('caelus:open-imo-fleet-studio', { detail: { imo: IMOS[2] } }));
    expect(await screen.findByTestId('fleet-add')).toBeInTheDocument();
  });
});

describe('what the shipyard is given', () => {
  const photo = { width: 4, height: 2, rgba: new Uint8ClampedArray(32).map((_, i) => i) };
  const size = { lengthM: 100, beamM: 20, draftM: 5, grossTonnage: null };

  it('turns a photo whose bow points right, points and pixels together', () => {
    const line = { ...FIRST_LINE, bow: { x: 0.75, y: 0.5 }, stern: { x: 0.25, y: 0.5 }, corner: { x: 0.5, y: 0.25 } };
    const input = yardInput(photo, line, size, 'cargo');
    expect(input.bowTo).toBe('right');
    expect(input.waterline).toMatchObject({ bowX: 1, bowY: 1, sternX: 3, sternY: 1 });
    expect(input.rgba.slice(0, 4)).toEqual(photo.rgba.slice(12, 16));
    expect(yardInput(photo, FIRST_LINE, size, 'cargo').rgba).toBe(photo.rgba);
  });

  it('does not guess a kind nobody named', () => {
    expect(kindOfType(null, 'CARGO_TANKER')).toBeNull();
    expect(kindOfType('icebreaker')).toBe('service');
    expect(kindOfType('ro-ro passenger ship')).toBe('passenger');
    expect(kindOfType('bulk carrier')).toBe('cargo');
    expect(kindOfType(undefined, 'TUG_PILOT')).toBe('service');
  });

  it('finds the evening and the night of the place itself', () => {
    const place = { lat: 38.4, lon: 27.1 };
    const noon = Date.parse('2026-06-21T10:00:00Z');
    expect(momentOf('now', noon, place)).toBe(noon);
    const evening = momentOf('evening', noon, place);
    expect(Math.abs(skyAt(evening, place.lat, place.lon).sun[1])).toBeLessThan(0.06);
    expect(evening).toBeGreaterThan(noon);
    expect(skyAt(momentOf('night', noon, place), place.lat, place.lon).sun[1]).toBeLessThan(-0.25);
  });

  it('puts the bow left and the stern right for a ship seen from port', () => {
    const pose: ShipPose = { azimuth: 90, heading: 0, distanceM: 250, eyeM: 15, speedKn: 0, lights: 0, look: 'solid', built: null };
    const bow = onScreen([60, 0, 0], pose, 1.6, 0.6)!;
    const stern = onScreen([-60, 0, 0], pose, 1.6, 0.6)!;
    expect(bow.x).toBeLessThan(0.5);
    expect(bow.x + stern.x).toBeCloseTo(1);
    // The waterline lies under the horizon.
    expect(bow.y).toBeGreaterThan(0.6);
    expect(onScreen([0, 0, -400], pose, 1.6, 0.6)).toBeNull();
  });
});
