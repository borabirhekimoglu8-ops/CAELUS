import { describe, expect, it, beforeEach } from 'vitest';
import {
  createFrameGovernor,
  effectiveDprCap,
  getQualityLevel,
  resetRenderQualityForTests,
  subscribeQuality,
} from '../src/webgl/renderQuality';
import { clampDpr } from '../src/three/neonGlbManager';
import { keepIfSame } from '../src/services/usePolling';
import { localizeStraitText, straitDisplayName, straitTreatyLabel } from '../src/services/marketIntel';
import { recordStraitTrend } from '../src/services/straitTrend';

beforeEach(() => {
  resetRenderQualityForTests();
  localStorage.clear();
});

describe('render quality governor', () => {
  it('keeps the explicit 2x ceiling and honours the device default', () => {
    expect(clampDpr(3)).toBe(2);
    expect(clampDpr(1.5)).toBe(1.5);
    expect(effectiveDprCap()).toBe(2);
  });

  it('steps down only after a full window of slow back-to-back frames', () => {
    const levels: number[] = [];
    subscribeQuality((l) => levels.push(l));
    const g = createFrameGovernor();
    let t = 1000;
    for (let i = 0; i < 39; i += 1) g.frame((t += 80));
    expect(getQualityLevel()).toBe(0);
    for (let i = 0; i < 6; i += 1) g.frame((t += 80));
    expect(getQualityLevel()).toBe(1);
    expect(levels).toEqual([1]);
    expect(effectiveDprCap()).toBeLessThanOrEqual(1.25);
  });

  it('ignores idle gaps and fast frames', () => {
    const g = createFrameGovernor();
    let t = 0;
    for (let i = 0; i < 200; i += 1) g.frame((t += 16));
    for (let i = 0; i < 200; i += 1) g.frame((t += 900));
    expect(getQualityLevel()).toBe(0);
  });
});

describe('polling helpers', () => {
  it('keeps the previous object when a refresh brings nothing new', () => {
    const a = { data: { generated_at: 'x', n: 1 }, fromCache: false, asOf: 't1', error: null };
    const b = { data: { generated_at: 'x', n: 1 }, fromCache: false, asOf: 't2', error: null };
    expect(keepIfSame(a, b)).toBe(a);
    const c = { data: { generated_at: 'y', n: 2 }, fromCache: false, asOf: 't3', error: null };
    expect(keepIfSame(a, c)).toBe(c);
    expect(keepIfSame(null, c)).toBe(c);
  });
});

describe('strait text localisation', () => {
  it('translates source labels and keeps Turkish untouched', () => {
    expect(localizeStraitText('Karadeniz yönü', 'en')).toBe('Black Sea-bound');
    expect(localizeStraitText('45 gemi demirde bekliyor', 'fr')).toBe('45 navires en attente au mouillage');
    expect(localizeStraitText('Rüzgâr 24 kn', 'el')).toBe('Άνεμος 24 kn');
    expect(localizeStraitText('Marmara demirleme', 'tr')).toBe('Marmara demirleme');
    expect(straitDisplayName({ id: 'istanbul', name: 'İstanbul Boğazı' }, 'fr')).toBe('Bosphore');
    expect(straitTreatyLabel({ treaty: 'Montrö Boğazlar Sözleşmesi (1936)' }, 'en')).toContain('Montreux');
  });
});

describe('strait trend store', () => {
  const payload = (at: string, transit: number, queue: number) =>
    ({
      fetched_at: at,
      straits: [{ id: 'istanbul', coverage: 'strait', in_transit: transit, queue_total: queue }],
    }) as never;

  it('stores each real reading once and never invents points', () => {
    recordStraitTrend(payload('2026-12-12T10:00:00Z', 3, 40));
    recordStraitTrend(payload('2026-12-12T10:00:00Z', 3, 40));
    const store = recordStraitTrend(payload('2026-12-12T10:05:00Z', 5, 42));
    expect(store.istanbul).toHaveLength(2);
    expect(store.istanbul[1]).toMatchObject({ transit: 5, queue: 42 });
  });
});
