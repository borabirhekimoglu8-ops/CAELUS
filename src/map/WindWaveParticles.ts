import { LineLayer } from '@deck.gl/layers';
import { gpuBudgetGuard } from '../core/webgl/GpuBudgetGuard';

export interface WindWaveParticlesOptions {
  bbox: [number, number, number, number];
  windSpeedKnots: number;
  windFromDirectionDeg: number;
  phaseSec: number;
  nightMode?: boolean;
}

/**
 * Intel Iris Xe dostu hafif GPU Rüzgâr & Dalga Parçacık Akış Katmanı:
 * `GpuBudgetGuard` kare bütçesine göre parçacık yoğunluğunu dinamik ölçekler (1 draw call).
 */
export function buildWindWaveParticles(opts: WindWaveParticlesOptions): any {
  const [minLon, minLat, maxLon, maxLat] = opts.bbox;
  const spanLon = Math.max(0.8, Math.min(95, maxLon - minLon + 3.0));
  const spanLat = Math.max(0.6, Math.min(55, maxLat - minLat + 2.4));
  const cLon = (minLon + maxLon) * 0.5;
  const cLat = (minLat + maxLat) * 0.5;

  const scale = gpuBudgetGuard.evaluate().recommendedParticleScale;
  const cols = Math.max(6, Math.round(14 * scale));
  const rows = Math.max(4, Math.round(9 * scale));

  const flowRad = (((opts.windFromDirectionDeg + 180) % 360) * Math.PI) / 180;
  const speedNorm = Math.max(0.25, Math.min(2.5, opts.windSpeedKnots / 15));
  const streakLenDeg = Math.max(0.05, Math.min(1.6, spanLon * 0.032 * speedNorm));
  const dx = Math.sin(flowRad) * streakLenDeg;
  const dy = Math.cos(flowRad) * streakLenDeg * 0.78;

  const streaks: Array<{ from: [number, number]; to: [number, number]; alpha: number }> = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const seed = (r * 29 + c * 13) % 23;
      const cyc = (opts.phaseSec * 0.36 * speedNorm + seed / 23) % 1.0;
      const baseLon = cLon - spanLon * 0.5 + ((c + 0.5) / cols) * spanLon;
      const baseLat = cLat - spanLat * 0.5 + ((r + 0.5) / rows) * spanLat;
      const x0 = baseLon + dx * (cyc - 0.5) * 2.2;
      const y0 = baseLat + dy * (cyc - 0.5) * 2.2;
      const alpha = Math.round(Math.sin(cyc * Math.PI) * 165);
      streaks.push({
        from: [x0, y0],
        to: [x0 + dx, y0 + dy],
        alpha,
      });
    }
  }

  return new LineLayer({
    id: 'iris-xe-wind-wave-particles',
    data: streaks,
    getSourcePosition: (d: any) => d.from,
    getTargetPosition: (d: any) => d.to,
    getColor: (d: any) =>
      opts.nightMode ? [224, 118, 62, d.alpha] : [132, 198, 245, d.alpha],
    getWidth: 1.7,
    widthUnits: 'pixels',
  });
}
