#!/usr/bin/env node
/**
 * Prompt 18.9: before → after bundle size for a pull request.
 *
 *   node scripts/bundle-size-report.mjs <main-dist> <pr-dist>
 *
 * Prints a Markdown table (entry script gzip, all JS gzip, all CSS gzip, whole dist) and
 * the chunks that grew or shrank the most. Chunks are matched by name without the content
 * hash, so `vendor-three-AbC123.js` on main and `vendor-three-XyZ789.js` on the PR are one
 * row. It only reports; the 250 KB entry budget stays in caelus-ci.yml.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export function chunkKey(file) {
  // name-<8 char Vite hash>.ext → name.ext
  return file.replace(/-[A-Za-z0-9_-]{8}(?=\.(?:js|css|mjs)$)/, '');
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

export function measureDist(dir) {
  const files = walk(dir);
  const chunks = new Map();
  let totalBytes = 0;
  let jsGzip = 0;
  let cssGzip = 0;
  for (const f of files) {
    const buf = fs.readFileSync(f);
    totalBytes += buf.length;
    const ext = path.extname(f);
    if (ext !== '.js' && ext !== '.mjs' && ext !== '.css') continue;
    const gz = zlib.gzipSync(buf).length;
    if (ext === '.css') cssGzip += gz;
    else jsGzip += gz;
    const key = chunkKey(path.relative(dir, f).split(path.sep).join('/'));
    chunks.set(key, (chunks.get(key) ?? 0) + gz);
  }
  let entryGzip = null;
  const indexPath = path.join(dir, 'index.html');
  if (fs.existsSync(indexPath)) {
    const m = fs.readFileSync(indexPath, 'utf8').match(/<script[^>]+type="module"[^>]+src="\/([^"]+)"/);
    if (m && fs.existsSync(path.join(dir, m[1]))) entryGzip = zlib.gzipSync(fs.readFileSync(path.join(dir, m[1]))).length;
  }
  return { entryGzip, jsGzip, cssGzip, totalBytes, chunks };
}

const kb = (n) => (n == null ? '—' : `${(n / 1024).toFixed(1)} KB`);
function delta(a, b) {
  if (a == null || b == null) return '—';
  const d = b - a;
  const pct = a > 0 ? ` (${d >= 0 ? '+' : ''}${((d / a) * 100).toFixed(1)}%)` : '';
  return `${d >= 0 ? '+' : ''}${(d / 1024).toFixed(1)} KB${pct}`;
}

export function renderReport(base, pr, topN = 8) {
  const rows = [
    ['Entry script (gzip)', base.entryGzip, pr.entryGzip],
    ['All JS (gzip)', base.jsGzip, pr.jsGzip],
    ['All CSS (gzip)', base.cssGzip, pr.cssGzip],
    ['Whole dist (raw)', base.totalBytes, pr.totalBytes],
  ];
  const lines = ['### Bundle size (main → this PR)', '', '| | main | PR | change |', '|---|---:|---:|---:|'];
  for (const [label, a, b] of rows) lines.push(`| ${label} | ${kb(a)} | ${kb(b)} | ${delta(a, b)} |`);
  const keys = new Set([...base.chunks.keys(), ...pr.chunks.keys()]);
  const changes = [...keys]
    .map((k) => ({ k, a: base.chunks.get(k) ?? 0, b: pr.chunks.get(k) ?? 0 }))
    .filter((c) => Math.abs(c.b - c.a) >= 512)
    .sort((x, y) => Math.abs(y.b - y.a) - Math.abs(x.b - x.a))
    .slice(0, topN);
  lines.push('');
  if (changes.length === 0) {
    lines.push('No chunk changed by 0.5 KB gzip or more.');
  } else {
    lines.push('Largest chunk changes (gzip):', '', '| chunk | main | PR | change |', '|---|---:|---:|---:|');
    for (const c of changes) {
      const change = !c.a ? 'new' : !c.b ? 'removed' : delta(c.a, c.b);
      lines.push(`| \`${c.k}\` | ${c.a ? kb(c.a) : '—'} | ${c.b ? kb(c.b) : '—'} | ${change} |`);
    }
  }
  return lines.join('\n') + '\n';
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const [baseDir, prDir] = process.argv.slice(2);
  if (!baseDir || !prDir) {
    console.error('usage: node scripts/bundle-size-report.mjs <main-dist> <pr-dist>');
    process.exit(2);
  }
  const report = renderReport(measureDist(baseDir), measureDist(prDir));
  process.stdout.write(report);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n${report}`);
}
