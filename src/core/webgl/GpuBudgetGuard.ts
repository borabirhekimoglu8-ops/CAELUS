export const IRIS_XE_TARGET_MIN_FPS = 45;
export const IRIS_XE_MAX_DRAW_CALLS = 120;
export const IRIS_XE_MAX_GLB_BYTES = 3 * 1024 * 1024;

export interface GpuFrameSample {
  fps: number;
  drawCalls: number;
  triangles?: number;
}

export interface GpuBudgetEvaluation {
  fpsCompliant: boolean;
  drawCallsCompliant: boolean;
  withinAllBudgets: boolean;
  recommendedParticleScale: number; // 0.25 .. 1.0
}

/**
 * Intel Iris Xe iGPU Kare Hızı (>= 45 FPS) ve Çizim Çağrısı (< 120 drawCalls) Bütçe Denetçisi.
 */
export class GpuBudgetGuard {
  private recentFps: number[] = [];
  private lastDrawCalls = 0;

  public recordFrame(sample: GpuFrameSample): GpuBudgetEvaluation {
    this.lastDrawCalls = Math.max(0, Math.round(sample.drawCalls));
    this.recentFps.push(Math.max(1, sample.fps));
    if (this.recentFps.length > 30) {
      this.recentFps.shift();
    }
    return this.evaluate();
  }

  public evaluate(): GpuBudgetEvaluation {
    const avgFps =
      this.recentFps.length > 0
        ? this.recentFps.reduce((a, b) => a + b, 0) / this.recentFps.length
        : 60;

    const fpsCompliant = avgFps >= IRIS_XE_TARGET_MIN_FPS;
    const drawCallsCompliant = this.lastDrawCalls < IRIS_XE_MAX_DRAW_CALLS;

    let recommendedParticleScale = 1.0;
    if (avgFps < 35 || this.lastDrawCalls >= IRIS_XE_MAX_DRAW_CALLS) {
      recommendedParticleScale = 0.35;
    } else if (avgFps < IRIS_XE_TARGET_MIN_FPS || this.lastDrawCalls > 95) {
      recommendedParticleScale = 0.65;
    }

    return {
      fpsCompliant,
      drawCallsCompliant,
      withinAllBudgets: fpsCompliant && drawCallsCompliant,
      recommendedParticleScale,
    };
  }

  public getLastDrawCalls(): number {
    return this.lastDrawCalls;
  }
}

export const gpuBudgetGuard = new GpuBudgetGuard();
