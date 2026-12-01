import { MapboxOverlay } from '@deck.gl/mapbox';
import { gpuBudgetGuard, IRIS_XE_MAX_DRAW_CALLS } from '../core/webgl/GpuBudgetGuard';

export interface ManagedDeckOverlay {
  overlay: MapboxOverlay;
  updateLayers: (layers: any[], measuredFps?: number) => {
    layerCount: number;
    withinBudget: boolean;
  };
  dispose: () => void;
}

/**
 * MapLibre GL JS ile aynı tekil WebGL bağlamını paylaşan (`interleaved: true`)
 * ve Intel Iris Xe `< 120 drawCalls` sınırını denetleyen deck.gl katman yöneticisi.
 */
export function createSharedDeckOverlay(): ManagedDeckOverlay {
  const overlay = new MapboxOverlay({
    interleaved: true,
    layers: [],
  });

  return {
    overlay,
    updateLayers: (layers: any[], measuredFps = 60) => {
      const cleanLayers = layers.filter(Boolean).slice(0, IRIS_XE_MAX_DRAW_CALLS - 1);
      overlay.setProps({ layers: cleanLayers });
      const evalRes = gpuBudgetGuard.recordFrame({
        fps: measuredFps,
        drawCalls: cleanLayers.length,
      });
      return {
        layerCount: cleanLayers.length,
        withinBudget: evalRes.withinAllBudgets,
      };
    },
    dispose: () => {
      overlay.finalize();
    },
  };
}
