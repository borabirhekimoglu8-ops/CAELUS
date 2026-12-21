#!/usr/bin/env node
/**
 * Prompt 25.2 / 18.9: writes the Lighthouse scores of the representative runs (lhci upload
 * --target=filesystem) as a Markdown table, for the PR's run summary.
 *
 *   node scripts/lighthouse-summary.mjs [.lighthouseci/reports]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const THRESHOLDS = { performance: 70, accessibility: 90 };

/** Rows of { url, performance, accessibility } from an lhci filesystem manifest. */
export function summaryRows(manifest) {
  return manifest
    .filter((entry) => entry.isRepresentativeRun)
    .map((entry) => ({
      url: entry.url,
      performance: Math.round((entry.summary?.performance ?? 0) * 100),
      accessibility: Math.round((entry.summary?.accessibility ?? 0) * 100),
    }));
}

export function renderSummary(rows) {
  const mark = (score, min) => (score >= min ? `${score}` : `${score} (below ${min})`);
  const lines = [
    '### Lighthouse (median of 3 runs, desktop)',
    '',
    `Thresholds: performance ≥ ${THRESHOLDS.performance}, accessibility ≥ ${THRESHOLDS.accessibility}.`,
    '',
    '| Page | Performance | Accessibility |',
    '|---|---|---|',
    ...rows.map(
      (r) =>
        `| \`${new URL(r.url).pathname}${new URL(r.url).hash}\` | ${mark(r.performance, THRESHOLDS.performance)} | ${mark(r.accessibility, THRESHOLDS.accessibility)} |`
    ),
  ];
  return `${lines.join('\n')}\n`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] || '.lighthouseci/reports';
  const file = path.join(dir, 'manifest.json');
  if (!fs.existsSync(file)) {
    console.log('### Lighthouse\n\nNo report was written (the run failed before scoring).');
    process.exit(0);
  }
  process.stdout.write(renderSummary(summaryRows(JSON.parse(fs.readFileSync(file, 'utf8')))));
}
