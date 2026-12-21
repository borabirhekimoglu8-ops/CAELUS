import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

// @ts-expect-error plain ESM script without types
import { THRESHOLDS, renderSummary, summaryRows } from '../../scripts/lighthouse-summary.mjs';

describe('Prompt 25.2: Lighthouse CI', () => {
  it('asserts the agreed starting thresholds on the median run', () => {
    const rc = JSON.parse(fs.readFileSync('lighthouserc.json', 'utf8'));
    const a = rc.ci.assert.assertions;
    expect(a['categories:performance']).toEqual(['error', { minScore: 0.7, aggregationMethod: 'median-run' }]);
    expect(a['categories:accessibility']).toEqual(['error', { minScore: 0.9, aggregationMethod: 'median-run' }]);
    expect(THRESHOLDS).toEqual({ performance: 70, accessibility: 90 });
    expect(rc.ci.collect.numberOfRuns).toBe(3);
  });

  it('summarises only the representative runs and marks scores below the thresholds', () => {
    const rows = summaryRows([
      { url: 'http://localhost:9000/', isRepresentativeRun: true, summary: { performance: 0.814, accessibility: 0.95 } },
      { url: 'http://localhost:9000/', isRepresentativeRun: false, summary: { performance: 0.2, accessibility: 0.2 } },
      { url: 'http://localhost:9000/#/fleet', isRepresentativeRun: true, summary: { performance: 0.66, accessibility: 0.9 } },
    ]);
    expect(rows).toEqual([
      { url: 'http://localhost:9000/', performance: 81, accessibility: 95 },
      { url: 'http://localhost:9000/#/fleet', performance: 66, accessibility: 90 },
    ]);
    const md = renderSummary(rows);
    expect(md).toContain('| `/` | 81 | 95 |');
    expect(md).toContain('| `/#/fleet` | 66 (below 70) | 90 |');
  });

  it('runs in its own workflow on every PR to main', () => {
    const wf = fs.readFileSync('.github/workflows/lighthouse.yml', 'utf8');
    expect(wf).toContain('npx lhci autorun');
    expect(wf).toContain('node scripts/lighthouse-summary.mjs');
  });
});
