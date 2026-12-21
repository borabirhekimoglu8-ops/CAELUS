/**
 * The one MapLibre map and its lifetime: WebGL lease and budget, creation, pixel ratio, resize,
 * context loss and teardown. Scene content stays with the caller, which hands back its own GPU
 * objects in `releaseScene`, while the map still exists.
 */
import maplibregl from 'maplibre-gl';
import { registerCaelusPmtilesProtocol } from '../map/pmtilesProtocol';
import { attachWebGLContextLossGuard } from '../core/webgl/ContextLossGuard';
import { singleWebGLContext } from '../core/webgl/singleWebGLRegistry';
import { webglBudgetGuard } from '../webgl/webglBudgetGuard';
import { clampDpr } from '../webgl/dprCap';
import { createFrameGovernor, subscribeQuality } from '../webgl/renderQuality';

export interface WorldMapHooks {
  /** Called at teardown before the map is removed. */
  releaseScene: () => void;
  /** The pixel ratio may have changed: apply it to renderers that share the map's canvas. */
  onPixelRatio: (ratio: number) => void;
  /** The WebGL context came back after a loss. */
  onContextRestored: () => void;
}

export interface WorldMapHost {
  /** `null` where there is no WebGL at all (jsdom). */
  readonly map: maplibregl.Map | null;
  isDisposed: () => boolean;
  /** Safe to call more than once. */
  release: () => void;
}

export type WorldMapOptions = Omit<maplibregl.MapOptions, 'container' | 'pixelRatio'>;

export function mountWorldMap(container: HTMLElement, options: () => WorldMapOptions, hooks: WorldMapHooks): WorldMapHost {
  let disposed = false;
  let map: maplibregl.Map | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let unsubscribeQuality: (() => void) | null = null;
  let lossGuard: { detach: () => void } | null = null;
  const contextLease = singleWebGLContext.handover('maplibre-scene');

  const release = webglBudgetGuard.acquire('maplibre-deck', () => {
    disposed = true;
    resizeObserver?.disconnect();
    resizeObserver = null;
    unsubscribeQuality?.();
    unsubscribeQuality = null;
    lossGuard?.detach();
    lossGuard = null;

    hooks.releaseScene();

    if (map) {
      try {
        const gl = map.getCanvas()?.getContext('webgl2') || map.getCanvas()?.getContext('webgl');
        map.remove();
        gl?.getExtension('WEBGL_lose_context')?.loseContext();
      } catch {
        // safe map cleanup
      }
      map = null;
    }
    contextLease.release();
  });

  const host = (instance: maplibregl.Map | null): WorldMapHost => ({
    map: instance,
    isDisposed: () => disposed,
    release,
  });

  registerCaelusPmtilesProtocol(maplibregl as any);
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '')) return host(null);

  const created = new maplibregl.Map({ ...options(), container, pixelRatio: clampDpr() });
  map = created;

  // Frame governor: when real frames stay slow the pixel ratio steps down instead of the page stuttering.
  const frameGovernor = createFrameGovernor();
  created.on('render', () => frameGovernor.frame(performance.now()));
  unsubscribeQuality = subscribeQuality(() => {
    try {
      created.setPixelRatio(clampDpr());
      hooks.onPixelRatio(clampDpr());
      created.triggerRepaint();
    } catch {
      // map may be tearing down
    }
  });
  if (import.meta.env.DEV && typeof window !== 'undefined') {
    // Dev-only handle for visual verification scripts (Playwright): never shipped in production builds
    (window as any).__caelusMap = created;
  }

  created.on('resize', () => hooks.onPixelRatio(clampDpr()));

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      if (disposed) return;
      try {
        created.resize();
      } catch {
        // safe resize guard during teardown
      }
    });
    resizeObserver.observe(container);
  }

  try {
    const canvas = created.getCanvas();
    if (canvas) {
      lossGuard = attachWebGLContextLossGuard(canvas, {
        ownerId: 'maplibre-scene',
        onRestoreScene: () => {
          if (disposed) return;
          hooks.onPixelRatio(clampDpr());
          hooks.onContextRestored();
          created.triggerRepaint();
        },
      });
    }
  } catch {
    // safe headless context guard
  }

  return host(created);
}
