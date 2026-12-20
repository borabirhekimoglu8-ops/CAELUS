import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM script without types
import { chunkKey, measureDist, renderReport } from '../../scripts/bundle-size-report.mjs';

// Prompt 18.9: each PR shows its bundle size next to main's.
function makeDist(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'caelus-dist-'));
  for (const [rel, body] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
  }
  return dir;
}

describe('bundle size report', () => {
  it('matches chunks across builds by name without the content hash', () => {
    expect(chunkKey('assets/vendor-three-AbC12345.js')).toBe('assets/vendor-three.js');
    expect(chunkKey('assets/index-Zz_9-xY8.css')).toBe('assets/index.css');
  });

  it('reports the entry, totals and the chunks that changed', () => {
    const noisy = (n: number) => Array.from({ length: n }, (_, i) => `const v${i}=${(i * 7919) % 104729};`).join('\n');
    const base = makeDist({
      'index.html': '<script type="module" crossorigin src="/assets/index-AAAAAAAA.js"></script>',
      'assets/index-AAAAAAAA.js': noisy(200),
      'assets/map-BBBBBBBB.js': noisy(100),
    });
    const pr = makeDist({
      'index.html': '<script type="module" crossorigin src="/assets/index-CCCCCCCC.js"></script>',
      'assets/index-CCCCCCCC.js': noisy(200),
      'assets/map-DDDDDDDD.js': noisy(3000),
      'assets/pdf-EEEEEEEE.js': noisy(1500),
    });
    const a = measureDist(base);
    const b = measureDist(pr);
    expect(a.entryGzip).toBeGreaterThan(0);
    expect(b.entryGzip).toBe(a.entryGzip);
    const report = renderReport(a, b);
    expect(report).toContain('### Bundle size (main → this PR)');
    expect(report).toContain('| Entry script (gzip) |');
    expect(report).toMatch(/`assets\/map\.js` \| [\d.]+ KB \| [\d.]+ KB \| \+/);
    expect(report).toMatch(/`assets\/pdf\.js` \| — \| [\d.]+ KB \| new \|/);
  });

  it('says so when nothing changed', () => {
    const files = { 'index.html': '<script type="module" src="/assets/index-AAAAAAAA.js"></script>', 'assets/index-AAAAAAAA.js': 'x' };
    const report = renderReport(measureDist(makeDist(files)), measureDist(makeDist(files)));
    expect(report).toContain('No chunk changed by 0.5 KB gzip or more.');
  });
});
