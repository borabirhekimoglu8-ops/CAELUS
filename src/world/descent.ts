/**
 * One vertical axis from the planet down to the water (`K4` — "İniş" / "The descent"):
 * tapping a sea on the world lowers and tilts the MapLibre camera into `src/sea` (`HorizonSea`)
 * with both horizons locked to the same screen height, and rising retraces the exact reverse path.
 */
import { skyAt } from '../sea/sky';
import { cameraBetween, wrapLon, type StopCamera } from './camera/stops';
import { cameraHeightM } from './ui/HeightScale';

/** Bridge-wing eye height of `src/sea/engine.ts` (`EYE = 14` m). */
export const EYE_HEIGHT_M = 14;

/** MapLibre zoom and pitch at the bottom of the descent, right before handing over to `HorizonSea`. */
export const DESCENT_ZOOM = 19;
export const DESCENT_PITCH_DEG = 85;
export const DESCENT_MS = 3600;

/** The single `HeightScale` range: `1..17.5` moves map zoom; `17.5..21` tilts & lowers to the 14 m horizon. */
export const SCALE_MIN = 1;
export const SCALE_DESCENT_START = 17.5;
export const SCALE_SURFACE_MAX = 21;

/** Point along the descent (`0..1`) where `HorizonSea` begins cross-fading over the tilted map water. */
export const CROSSFADE_START = 0.76;

/** MapLibre v5 internal horizon asymptote (`const be = 89.25` in `maplibre-gl`). */
const MAPLIBRE_HORIZON_ASYMPTOTE_DEG = 89.25;
const DEFAULT_FOV_DEG = 36.86989764584402;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth01 = (t: number) => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

/**
 * Where MapLibre v5 projects its horizon line (`u_horizon` & `isPointOnMapSurface`), as a share of the
 * viewport height from the top (`0` = top edge, `1` = bottom edge). Passing this exact share to
 * `<HorizonSea horizon={...} />` locks both scenes' horizons to the same pixel row (`0.0 px` offset).
 */
export function mapHorizonShare(pitchDeg: number, fovDeg: number = DEFAULT_FOV_DEG): number {
  const safeFov = Number.isFinite(fovDeg) && fovDeg > 1 && fovDeg < 179 ? fovDeg : DEFAULT_FOV_DEG;
  const safePitch = clamp(Number.isFinite(pitchDeg) ? pitchDeg : 0, 0, MAPLIBRE_HORIZON_ASYMPTOTE_DEG - 0.05);
  const halfTan = Math.tan((safeFov * Math.PI) / 360);
  if (halfTan <= 0) return 0.5;
  const aboveCenterRatio =
    Math.min(
      0.85 * Math.tan(((90 - safePitch) * Math.PI) / 180),
      Math.tan(((MAPLIBRE_HORIZON_ASYMPTOTE_DEG - safePitch) * Math.PI) / 180),
    ) /
    (2 * halfTan);
  return clamp(0.5 - aboveCenterRatio, 0, 1);
}

/**
 * Compass bearing (`[-180, 180)`) that `src/sea/engine.ts` looks along for a given `(lat, lon, timeMs)`:
 * `atan2(sun.east, sun.north) + 0.3 rad`, so the sun's road on the water stands at the same azimuth.
 */
export function descentBearingDeg(lat: number, lon: number, timeMs: number): number {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(timeMs)) return 0;
  const { sun } = skyAt(timeMs, lat, lon);
  const azRad = Math.atan2(sun[0], sun[2]) + 0.3;
  return wrapLon((azRad * 180) / Math.PI);
}

/** Target MapLibre camera at the end of a sea descent (`progress = 1`). */
export function descentTargetCamera(
  origin: StopCamera,
  seaPoint: { readonly lon: number; readonly lat: number },
  timeMs?: number | null,
): StopCamera {
  const lat = clamp(seaPoint.lat, -85, 85);
  const lon = wrapLon(seaPoint.lon);
  const bearing =
    timeMs !== undefined && timeMs !== null && Number.isFinite(timeMs)
      ? descentBearingDeg(lat, lon, timeMs)
      : wrapLon(origin.bearing);
  return {
    lon,
    lat,
    zoom: DESCENT_ZOOM,
    pitch: DESCENT_PITCH_DEG,
    bearing,
  };
}

/**
 * Camera at `progress` (`0..1`) between `origin` (`0`) and `surface` (`1`).
 * Because `cameraBetween(a, b, t)` is symmetric (`cameraBetween(a, b, 1 - u) === cameraBetween(b, a, u)`),
 * rising (`progress: 1 -> 0`) retraces the exact reverse path of descending (`progress: 0 -> 1`).
 */
export function descentCameraAt(origin: StopCamera, surface: StopCamera, progress: number): StopCamera {
  return cameraBetween(origin, surface, clamp(progress, 0, 1));
}

/** Opacity (`0..1`) of the `HorizonSea` layer during the final cross-fade into sea level. */
export function seaCrossfadeOpacity(progress: number, reducedMotion = false): number {
  const p = clamp(progress, 0, 1);
  if (reducedMotion) return p >= 1 ? 1 : 0;
  if (p <= CROSSFADE_START) return 0;
  return smooth01((p - CROSSFADE_START) / (1 - CROSSFADE_START));
}

/** Maps `(zoom, descentProgress)` onto the single extended `HeightScale` range `[1..21]`. */
export function scaleValueFromCamera(zoom: number, descentProgress: number): number {
  const p = clamp(descentProgress, 0, 1);
  if (p > 0) {
    return SCALE_DESCENT_START + p * (SCALE_SURFACE_MAX - SCALE_DESCENT_START);
  }
  return clamp(zoom, SCALE_MIN, SCALE_DESCENT_START);
}

/** Inverse of `scaleValueFromCamera`: turns a slider value `[1..21]` into `{ zoom, pitch, descentProgress }`. */
export function cameraFromScaleValue(value: number): {
  readonly zoom: number;
  readonly pitch: number;
  readonly descentProgress: number;
} {
  const v = clamp(value, SCALE_MIN, SCALE_SURFACE_MAX);
  if (v <= SCALE_DESCENT_START) {
    return { zoom: v, pitch: 0, descentProgress: 0 };
  }
  const descentProgress = clamp((v - SCALE_DESCENT_START) / (SCALE_SURFACE_MAX - SCALE_DESCENT_START), 0, 1);
  return {
    zoom: SCALE_DESCENT_START + (DESCENT_ZOOM - SCALE_DESCENT_START) * descentProgress,
    pitch: DESCENT_PITCH_DEG * descentProgress,
    descentProgress,
  };
}

/**
 * Physical camera altitude in metres displayed by `HeightScale`:
 * identical to `cameraHeightM` when looking straight down (`pitch = 0, descentProgress = 0`),
 * foreshortened by `cos(pitch)` as the camera tilts, and settling cleanly onto `14 m` (`EYE_HEIGHT_M`)
 * on the horizon sea (`descentProgress = 1`).
 */
export function effectiveAltitudeM(
  zoom: number,
  lat: number,
  viewPx: number,
  fovDeg: number,
  pitchDeg = 0,
  descentProgress = 0,
): number {
  const p = clamp(descentProgress, 0, 1);
  if (p >= 1) return EYE_HEIGHT_M;
  const raw = cameraHeightM(zoom, lat, viewPx, fovDeg) * Math.cos((clamp(pitchDeg, 0, 89) * Math.PI) / 180);
  const tilted = Math.max(EYE_HEIGHT_M, raw);
  if (p <= CROSSFADE_START) return tilted;
  const blend = smooth01((p - CROSSFADE_START) / (1 - CROSSFADE_START));
  return tilted + (EYE_HEIGHT_M - tilted) * blend;
}

export interface DescentSnapshot {
  readonly progress: number;
  readonly active: boolean;
  readonly moving: boolean;
  readonly seaPoint: { readonly lon: number; readonly lat: number } | null;
  readonly camera: StopCamera | null;
}

/**
 * Frame-driven descent & ascent controller.
 * - `descend(origin, seaPoint, timeMs, durationMs)` flies `progress` from `0` (or current) to `1`.
 * - `rise(durationMs)` reverses `progress` from `1` (or current mid-flight value!) back to `0`
 *   along the exact same `origin <-> surface` path.
 * - `durationMs <= 0` (`prefers-reduced-motion: reduce`) switches directly with zero intermediate frames.
 */
export function createDescentController(
  onUpdate: (snapshot: DescentSnapshot) => void,
  frame: (step: (nowMs: number) => void) => number,
  cancel: (id: number) => void,
) {
  let frameId: number | null = null;
  let origin: StopCamera | null = null;
  let surface: StopCamera | null = null;
  let seaPoint: { readonly lon: number; readonly lat: number } | null = null;
  let progress = 0;

  const stopTimer = () => {
    if (frameId !== null) {
      cancel(frameId);
      frameId = null;
    }
  };

  const emit = (moving: boolean) => {
    const cam = origin && surface ? descentCameraAt(origin, surface, progress) : null;
    onUpdate({
      progress,
      active: progress > 0 && seaPoint !== null,
      moving,
      seaPoint: progress > 0 ? seaPoint : null,
      camera: cam,
    });
  };

  const animateTo = (goal: 0 | 1, durationMs: number) => {
    stopTimer();
    if (!origin || !surface) return;
    const fromProgress = progress;
    const distance = Math.abs(goal - fromProgress);
    if (durationMs <= 0 || distance < 1e-4) {
      progress = goal;
      emit(false);
      if (goal === 0) {
        origin = null;
        surface = null;
        seaPoint = null;
      }
      return;
    }
    const scaledDuration = Math.max(1, durationMs * distance);
    let startMs: number | null = null;
    const tick = (nowMs: number) => {
      startMs ??= nowMs;
      const u = clamp((nowMs - startMs) / scaledDuration, 0, 1);
      progress = fromProgress + (goal - fromProgress) * u;
      if (u < 1) {
        emit(true);
        frameId = frame(tick);
      } else {
        frameId = null;
        progress = goal;
        emit(false);
        if (goal === 0) {
          origin = null;
          surface = null;
          seaPoint = null;
        }
      }
    };
    frameId = frame(tick);
  };

  return {
    getProgress: () => progress,
    isActive: () => progress > 0 && seaPoint !== null,
    descend(
      currentCamera: StopCamera,
      point: { readonly lon: number; readonly lat: number },
      timeMs: number | null,
      durationMs = DESCENT_MS,
    ) {
      stopTimer();
      // Preserve the elevated origin when redirecting from one sea point to another, or capture the current view.
      origin = progress > 0 && origin ? origin : currentCamera;
      seaPoint = { lon: wrapLon(point.lon), lat: clamp(point.lat, -85, 85) };
      surface = descentTargetCamera(origin, seaPoint, timeMs);
      if (progress >= 1 && durationMs <= 0) {
        progress = 1;
        emit(false);
        return;
      }
      // When switching directly to a new sea point while already on the water, start from 0 if not mid-descent.
      if (progress >= 1) progress = 0;
      animateTo(1, durationMs);
    },
    rise(durationMs = DESCENT_MS) {
      if (!origin || !surface || progress <= 0) {
        stopTimer();
        progress = 0;
        origin = null;
        surface = null;
        seaPoint = null;
        return;
      }
      animateTo(0, durationMs);
    },
    /** Direct scrubbing via `HeightScale` (`17.5..21`) without creating a second control. */
    scrub(
      nextProgress: number,
      fallbackCamera: StopCamera,
      point: { readonly lon: number; readonly lat: number },
      timeMs: number | null,
    ) {
      stopTimer();
      const clamped = clamp(nextProgress, 0, 1);
      if (clamped <= 0) {
        progress = 0;
        origin = null;
        surface = null;
        seaPoint = null;
        onUpdate({ progress: 0, active: false, moving: false, seaPoint: null, camera: null });
        return;
      }
      if (!origin || !surface || !seaPoint) {
        origin = { ...fallbackCamera, zoom: Math.min(fallbackCamera.zoom, SCALE_DESCENT_START), pitch: 0 };
        seaPoint = { lon: wrapLon(point.lon), lat: clamp(point.lat, -85, 85) };
        surface = descentTargetCamera(origin, seaPoint, timeMs);
      }
      progress = clamped;
      emit(false);
    },
    cancel() {
      stopTimer();
      if (progress > 0 || seaPoint !== null) {
        progress = 0;
        origin = null;
        surface = null;
        seaPoint = null;
        onUpdate({ progress: 0, active: false, moving: false, seaPoint: null, camera: null });
      }
    },
    dispose() {
      stopTimer();
    },
  };
}
