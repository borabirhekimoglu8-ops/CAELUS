import { caelusEventBus } from '../../contracts/events';

export interface ContextLossGuardOptions {
  ownerId: string;
  maxRecoveryTimeoutMs?: number;
  onRestoreScene: () => void | Promise<void>;
}

export interface ContextLossGuardHandle {
  detach: () => void;
  simulateContextLossAndRestore: () => Promise<{ recovered: boolean; recoveryMs: number }>;
  getLastRecoveryMs: () => number | null;
}

/**
 * `webglcontextlost` olayını yakalayıp varsayılan tarayıcı çökmesini önler (`preventDefault`)
 * ve <= 2000 ms hedef bütçe içinde sahne durumunu kayıpsız geri yükler.
 */
export function attachWebGLContextLossGuard(
  canvas: HTMLCanvasElement,
  options: ContextLossGuardOptions
): ContextLossGuardHandle {
  const maxTimeoutMs = options.maxRecoveryTimeoutMs ?? 2000;
  let lostTimestampMs: number | null = null;
  let lastRecoveryMs: number | null = null;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let recovering = false;

  const runRecovery = async () => {
    if (recovering) return { recovered: true, recoveryMs: lastRecoveryMs ?? 0 };
    recovering = true;
    const tStart = lostTimestampMs ?? performance.now();
    try {
      await options.onRestoreScene();
      const elapsed = Math.max(0, Number((performance.now() - tStart).toFixed(2)));
      lastRecoveryMs = elapsed;
      lostTimestampMs = null;
      caelusEventBus.publish('webgl:context-recovered', {
        ownerId: options.ownerId,
        recoveryMs: elapsed,
      });
      return { recovered: elapsed <= maxTimeoutMs, recoveryMs: elapsed };
    } finally {
      recovering = false;
    }
  };

  const onContextLost = (ev: Event) => {
    ev.preventDefault();
    lostTimestampMs = performance.now();
    if (fallbackTimer) clearTimeout(fallbackTimer);
    // Tarayıcı `webglcontextrestored` geciktirirse <= 2 sn içinde otomatik kurtarma başlat
    fallbackTimer = setTimeout(() => {
      void runRecovery();
    }, Math.min(350, maxTimeoutMs * 0.5));
  };

  const onContextRestored = () => {
    if (fallbackTimer) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    void runRecovery();
  };

  canvas.addEventListener('webglcontextlost', onContextLost, false);
  canvas.addEventListener('webglcontextrestored', onContextRestored, false);

  return {
    detach: () => {
      if (fallbackTimer) clearTimeout(fallbackTimer);
      canvas.removeEventListener('webglcontextlost', onContextLost, false);
      canvas.removeEventListener('webglcontextrestored', onContextRestored, false);
    },
    simulateContextLossAndRestore: async () => {
      lostTimestampMs = performance.now();
      const lostEvt = new Event('webglcontextlost', { cancelable: true });
      canvas.dispatchEvent(lostEvt);
      if (fallbackTimer) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      return runRecovery();
    },
    getLastRecoveryMs: () => lastRecoveryMs,
  };
}
