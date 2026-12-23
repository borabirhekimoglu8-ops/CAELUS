import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type maplibregl from 'maplibre-gl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { wrapLon, type StopCamera } from '../../src/world/camera/stops';
import {
  cameraFromScaleValue,
  createDescentController,
  CROSSFADE_START,
  DESCENT_PITCH_DEG,
  DESCENT_ZOOM,
  descentCameraAt,
  descentTargetCamera,
  effectiveAltitudeM,
  EYE_HEIGHT_M,
  mapHorizonShare,
  SCALE_DESCENT_START,
  SCALE_MIN,
  SCALE_SURFACE_MAX,
  scaleValueFromCamera,
  seaCrossfadeOpacity,
  type DescentSnapshot,
} from '../../src/world/descent';
import { cameraHeightM, HeightScale, heightText } from '../../src/world/ui/HeightScale';

function seededRandom(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

describe('K4 world-to-sea descent math & horizon alignment', () => {
  afterEach(() => cleanup());

  it('places MapLibre and HorizonSea horizons at the exact same screen height share across pitches and FOVs', () => {
    for (const fovDeg of [28, 34, 36.86989764584402, 45]) {
      for (const pitchDeg of [75, 80, 83, DESCENT_PITCH_DEG, 87]) {
        const share = mapHorizonShare(pitchDeg, fovDeg);
        expect(share).toBeGreaterThan(0);
        expect(share).toBeLessThan(0.5);

        // Verify against HorizonSea's camera equation (`src/sea/engine.ts:273`):
        // `pitch_sea = -atan(ty * (1 - 2 * horizon))`, so a horizontal ray (world y = 0) projects to:
        // `y_ndc = tan(-pitch_sea) / ty = 1 - 2 * horizon` -> `screenY / H = (1 - y_ndc) / 2 = horizon`.
        const tySea = Math.tan((34 * Math.PI) / 360);
        const seaPitchRad = -Math.atan(tySea * (1 - 2 * share));
        const seaNdcY = Math.tan(-seaPitchRad) / tySea;
        const seaScreenShare = (1 - seaNdcY) / 2;
        expect(seaScreenShare).toBeCloseTo(share, 10);

        // Verify against MapLibre v5's `u_horizon` / `isPointOnMapSurface` (`height / 2 - Te(transform)`):
        const viewHeight = 900;
        const cameraToCenterDistance = viewHeight / 2 / Math.tan((fovDeg * Math.PI) / 360);
        const te =
          cameraToCenterDistance *
          Math.min(
            0.85 * Math.tan(((90 - pitchDeg) * Math.PI) / 180),
            Math.tan(((89.25 - pitchDeg) * Math.PI) / 180),
          );
        const maplibreHorizonShare = (viewHeight / 2 - te) / viewHeight;
        expect(share).toBeCloseTo(maplibreHorizonShare, 10);
      }
    }
  });

  it('retraces the exact reverse camera trajectory on ascent across 1,000 random sea descents', () => {
    const rand = seededRandom(41);
    for (let i = 0; i < 1000; i += 1) {
      const origin: StopCamera = {
        lon: rand() * 360 - 180,
        lat: rand() * 140 - 70,
        zoom: 1.6 + rand() * 12,
        pitch: rand() * 45,
        bearing: rand() * 360 - 180,
      };
      const target = descentTargetCamera(
        origin,
        { lon: rand() * 360 - 180, lat: rand() * 140 - 70 },
        Date.UTC(2026, 11, 24, 12, 0, 0),
      );
      const u = rand();

      // Forward at progress `u` vs reverse ascent at elapsed `1 - u` (progress = 1 - (1 - u) = u),
      // AND symmetry against `cameraBetween(target, origin, 1 - u)`.
      const down = descentCameraAt(origin, target, u);
      const up = descentCameraAt(target, origin, 1 - u);
      for (const key of ['lon', 'lat', 'zoom', 'pitch', 'bearing'] as const) {
        const diff = key === 'lon' || key === 'bearing' ? Math.abs(wrapLon(down[key] - up[key])) : Math.abs(down[key] - up[key]);
        expect(diff).toBeLessThan(1e-6);
      }
    }
  });

  it('animates descent and reverse ascent smoothly, supports mid-flight reversal, and switches directly under reduced motion', () => {
    const history: DescentSnapshot[] = [];
    let pending: ((nowMs: number) => void) | null = null;
    const ctrl = createDescentController(
      (snap) => history.push(snap),
      (step) => {
        pending = step;
        return 1;
      },
      () => {
        pending = null;
      },
    );
    const stepFrame = (nowMs: number) => {
      const fn = pending;
      pending = null;
      fn?.(nowMs);
    };

    const planet: StopCamera = { lon: 27, lat: 30, zoom: 1.6, pitch: 0, bearing: 0 };
    const seaPt = { lon: 18.5, lat: 35.8 };

    // 1. Animated descent (1000 ms)
    ctrl.descend(planet, seaPt, Date.UTC(2026, 11, 24, 12, 0), 1000);
    stepFrame(0);
    stepFrame(500);
    const midDown = history.at(-1)!;
    expect(midDown.progress).toBeCloseTo(0.5, 5);
    expect(midDown.active).toBe(true);
    expect(midDown.moving).toBe(true);
    expect(seaCrossfadeOpacity(midDown.progress, false)).toBe(0);

    stepFrame(880);
    const nearSea = history.at(-1)!;
    expect(nearSea.progress).toBeGreaterThan(CROSSFADE_START);
    expect(seaCrossfadeOpacity(nearSea.progress, false)).toBeGreaterThan(0);

    stepFrame(1000);
    const atSea = history.at(-1)!;
    expect(atSea.progress).toBe(1);
    expect(atSea.moving).toBe(false);
    expect(atSea.camera?.zoom).toBeCloseTo(DESCENT_ZOOM, 5);
    expect(atSea.camera?.pitch).toBeCloseTo(DESCENT_PITCH_DEG, 5);
    expect(seaCrossfadeOpacity(atSea.progress, false)).toBe(1);

    // 2. Animated ascent reverses through the exact midpoint camera back to planet
    ctrl.rise(1000);
    stepFrame(2000);
    stepFrame(2500);
    const midUp = history.at(-1)!;
    expect(midUp.progress).toBeCloseTo(0.5, 5);
    expect(midUp.camera).toEqual(midDown.camera);

    stepFrame(3000);
    const backAtPlanet = history.at(-1)!;
    expect(backAtPlanet.progress).toBe(0);
    expect(backAtPlanet.active).toBe(false);
    expect(backAtPlanet.camera?.zoom).toBeCloseTo(planet.zoom, 5);
    expect(backAtPlanet.camera?.pitch).toBeCloseTo(planet.pitch, 5);
    expect(pending).toBeNull();

    // 3. Reduced motion (`durationMs = 0`): direct switch without scheduling any animation frame
    ctrl.descend(planet, seaPt, Date.UTC(2026, 11, 24, 12, 0), 0);
    expect(pending).toBeNull();
    expect(history.at(-1)?.progress).toBe(1);
    expect(seaCrossfadeOpacity(0.85, true)).toBe(0);
    expect(seaCrossfadeOpacity(1, true)).toBe(1);

    ctrl.rise(0);
    expect(pending).toBeNull();
    expect(history.at(-1)?.progress).toBe(0);
    expect(history.at(-1)?.active).toBe(false);
  });

  it('extends HeightScale continuously to the 14 m horizon without adding a second slider control', () => {
    // Pure scale round-trip
    expect(cameraFromScaleValue(SCALE_MIN)).toEqual({ zoom: SCALE_MIN, pitch: 0, descentProgress: 0 });
    expect(cameraFromScaleValue(9)).toEqual({ zoom: 9, pitch: 0, descentProgress: 0 });
    expect(scaleValueFromCamera(9, 0)).toBe(9);

    const surface = cameraFromScaleValue(SCALE_SURFACE_MAX);
    expect(surface).toEqual({ zoom: DESCENT_ZOOM, pitch: DESCENT_PITCH_DEG, descentProgress: 1 });
    expect(scaleValueFromCamera(surface.zoom, surface.descentProgress)).toBe(SCALE_SURFACE_MAX);

    const halfDescent = cameraFromScaleValue((SCALE_DESCENT_START + SCALE_SURFACE_MAX) / 2);
    expect(halfDescent.descentProgress).toBeCloseTo(0.5, 5);
    expect(halfDescent.pitch).toBeCloseTo(DESCENT_PITCH_DEG * 0.5, 5);

    // Altitude matches cameraHeightM at pitch 0 and settles at 14 m on the horizon sea
    const highM = cameraHeightM(6.5, 35, 800, 36.87);
    expect(effectiveAltitudeM(6.5, 35, 800, 36.87, 0, 0)).toBeCloseTo(highM, 6);
    expect(effectiveAltitudeM(DESCENT_ZOOM, 35, 800, 36.87, DESCENT_PITCH_DEG, 1)).toBe(EYE_HEIGHT_M);
    expect(heightText(EYE_HEIGHT_M)).toBe('14 m');

    // Component check: still exactly ONE range slider (`world-stage-height-slider`)
    const scrubbed: number[] = [];
    const fakeMap = {
      getZoom: () => DESCENT_ZOOM,
      getPitch: () => DESCENT_PITCH_DEG,
      getCenter: () => ({ lat: 35, lng: 18 }),
      getContainer: () => ({ clientHeight: 800 }),
      getVerticalFieldOfView: () => 36.87,
      on: vi.fn(),
      off: vi.fn(),
      jumpTo: vi.fn(),
    } as unknown as maplibregl.Map;

    render(
      <HeightScale
        map={fakeMap}
        descentProgress={1}
        onScrubScale={(v) => scrubbed.push(v)}
      />,
    );

    const sliders = screen.getAllByRole('slider');
    expect(sliders).toHaveLength(1);
    expect(screen.getByTestId('world-stage-height-value')).toHaveTextContent('14 m');
    expect(screen.getByTestId('world-stage-height')).toHaveTextContent(/Horizon|Ufuk/);

    fireEvent.change(screen.getByTestId('world-stage-height-slider'), { target: { value: '9' } });
    expect(scrubbed).toEqual([9]);
  });
});
