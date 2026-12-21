import { describe, expect, it, vi } from 'vitest';
import { mountLayers, type WorldLayer } from '../../src/world/layers/layer';
import { createQualityLadder, FAST_WINDOWS, QUALITY_STEPS, WINDOW, type QualityLadder } from '../../src/world/layers/quality';
import { createWorldClock } from '../../src/world/time/worldTime';

const CAMERA = { lon: 0, lat: 0, zoom: 2, pitch: 0, bearing: 0 };

/** Draws whole windows of frames `gapMs` apart, starting each after a pause. */
function driver(ladder: QualityLadder) {
  let now = 0;
  return (gapMs: number, windows = 1) => {
    for (let w = 0; w < windows; w++) {
      now += 10_000;
      for (let i = 0; i <= WINDOW; i++) ladder.frame((now += i === 0 ? 0 : gapMs));
    }
  };
}

describe('quality ladder', () => {
  it('drops wave detail before pixel ratio and stops at the bottom', () => {
    const ladder = createQualityLadder();
    const draw = driver(ladder);
    const seen = [ladder.step()];
    ladder.subscribe((step) => seen.push(step));
    draw(50, 10);
    expect(seen).toEqual([...QUALITY_STEPS]);
    expect(seen[1]).toEqual({ waveDetail: 'reduced', dprCap: seen[0]!.dprCap });
  });

  it('holds its step for frame times between the two thresholds', () => {
    const ladder = createQualityLadder();
    const draw = driver(ladder);
    draw(50);
    draw(28, 40);
    expect(ladder.index()).toBe(1);
  });

  it('climbs only after a long fast run, and waits twice as long after a failed climb', () => {
    const ladder = createQualityLadder();
    const draw = driver(ladder);
    draw(50);
    draw(16, FAST_WINDOWS - 1);
    expect(ladder.index()).toBe(1);
    draw(16);
    expect(ladder.index()).toBe(0);
    draw(50);
    draw(16, FAST_WINDOWS * 2 - 1);
    expect(ladder.index()).toBe(1);
    draw(16);
    expect(ladder.index()).toBe(0);
  });

  it('does not count pauses as slow frames', () => {
    const ladder = createQualityLadder();
    for (let i = 0; i < WINDOW * 4; i++) ladder.frame(i * 1_000);
    expect(ladder.index()).toBe(0);
  });
});

describe('layer stack', () => {
  const layer = (id: string, log: string[], failOn?: 'mount' | 'update'): WorldLayer<string> => ({
    id,
    mount: (host) => {
      log.push(`${id} mount ${host}`);
      if (failOn === 'mount') throw new Error('mount');
    },
    update: () => {
      log.push(`${id} update`);
      if (failOn === 'update') throw new Error('update');
    },
    setQuality: (step) => log.push(`${id} quality ${step.waveDetail}`),
    dispose: () => log.push(`${id} dispose`),
  });
  const time = createWorldClock(() => 0).get();

  it('mounts and updates bottom up, disposes top down, and only once', () => {
    const log: string[] = [];
    const stack = mountLayers('map', [layer('sea', log), layer('ships', log)], QUALITY_STEPS[0]!, () => {});
    stack.update(time, CAMERA);
    stack.dispose();
    stack.dispose();
    stack.update(time, CAMERA);
    expect(log).toEqual([
      'sea mount map', 'sea quality full', 'ships mount map', 'ships quality full',
      'sea update', 'ships update', 'ships dispose', 'sea dispose',
    ]);
  });

  it('leaves out a layer that throws, reports it, and keeps the rest', () => {
    const log: string[] = [];
    const onFailure = vi.fn();
    const stack = mountLayers(
      'map',
      [layer('broken', log, 'mount'), layer('flaky', log, 'update'), layer('ships', log)],
      QUALITY_STEPS[0]!,
      onFailure
    );
    stack.update(time, CAMERA);
    log.length = 0;
    stack.update(time, CAMERA);
    expect(log).toEqual(['ships update']);
    expect(onFailure.mock.calls.map((c) => c[0])).toEqual(['broken', 'flaky']);
  });
});
