/**
 * The one interface every world layer is written to (tek dünya Phase 1.5), and the stack that
 * runs them: mounted and updated bottom to top, disposed top to bottom.
 */
import type { StopCamera } from '../camera/stops';
import type { WorldTime } from '../time/worldTime';
import type { QualityStep } from './quality';

export interface WorldLayer<Host> {
  readonly id: string;
  mount(host: Host): void;
  /** Called when the time or the camera changed. A layer keeps no clock of its own. */
  update(time: WorldTime, camera: StopCamera): void;
  setQuality(step: QualityStep): void;
  /** Frees everything `mount` and later calls made. */
  dispose(): void;
}

export interface LayerStack<Host> {
  update(time: WorldTime, camera: StopCamera): void;
  setQuality(step: QualityStep): void;
  dispose(): void;
}

/**
 * A layer that throws is disposed and left out; the rest of the world keeps drawing, and the
 * failure is reported so that the screen can say what is missing.
 */
export function mountLayers<Host>(
  host: Host,
  layers: readonly WorldLayer<Host>[],
  quality: QualityStep,
  onFailure: (id: string, error: unknown) => void
): LayerStack<Host> {
  const live: WorldLayer<Host>[] = [];

  const release = (layer: WorldLayer<Host>) => {
    try {
      layer.dispose();
    } catch (error) {
      onFailure(layer.id, error);
    }
  };

  const attempt = (layer: WorldLayer<Host>, action: () => void): boolean => {
    try {
      action();
      return true;
    } catch (error) {
      onFailure(layer.id, error);
      release(layer);
      return false;
    }
  };

  const each = (action: (layer: WorldLayer<Host>) => void) => {
    for (const layer of [...live]) {
      if (!attempt(layer, () => action(layer))) live.splice(live.indexOf(layer), 1);
    }
  };

  for (const layer of layers) {
    const mounted = attempt(layer, () => {
      layer.mount(host);
      layer.setQuality(quality);
    });
    if (mounted) live.push(layer);
  }

  return {
    update: (time, camera) => each((layer) => layer.update(time, camera)),
    setQuality: (step) => each((layer) => layer.setQuality(step)),
    dispose() {
      for (const layer of live.splice(0).reverse()) release(layer);
    },
  };
}
