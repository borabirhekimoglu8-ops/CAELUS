/**
 * One uninterrupted move of the one camera (tek dünya Phase 1.6), along `cameraBetween`, so that
 * going back retraces the way there.
 */
import { cameraBetween, type StopCamera } from './camera/stops';

export interface FlightHost {
  read(): StopCamera;
  write(camera: StopCamera): void;
}

export const FLIGHT_MS = 6000;

export function createFlights(host: FlightHost, frame: (step: (nowMs: number) => void) => number, cancel: (id: number) => void) {
  let id: number | null = null;
  const stop = () => {
    if (id !== null) cancel(id);
    id = null;
  };
  return {
    stop,
    /** `durationMs` 0 moves at once (reduced motion). A new flight starts where the camera is. */
    fly(to: StopCamera, durationMs = FLIGHT_MS) {
      stop();
      if (durationMs <= 0) return host.write(to);
      const from = host.read();
      let start: number | null = null;
      const step = (now: number) => {
        start ??= now;
        const t = Math.min(1, (now - start) / durationMs);
        host.write(cameraBetween(from, to, t));
        id = t < 1 ? frame(step) : null;
      };
      id = frame(step);
    },
  };
}
