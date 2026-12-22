/**
 * Navigational Warnings 3-hour pack builder & runner diagnostic probe (Prompt 32, N2).
 *
 * Usage:
 *   npx tsx scripts/build-navwarnings-pack.ts --out /tmp/world-data/navwarnings.json [--probe-only]
 *
 * Probes every configured navigational warning source with full per-source diagnostics (HTTP
 * status, duration_ms, error_class, reason, count) and prints a Markdown summary table.
 * Writes the pack atomically ONLY when at least one source succeeds — when all sources fail,
 * nothing is written so any previously published `world-data-latest/navwarnings.json` stays intact
 * and ages into `stale: true`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  computeNavWarningsCompleteness,
  computeNavWarningsObservedUtc,
  type NavWarningCompleteness,
  type NavWarningSourceStatus,
  type NavWarningsPack,
} from '../src/domain/navwarnings/parser';
import {
  NAVWARNING_SOURCES,
  probeNavWarningSource,
} from '../functions/api/v1/navwarnings';

export interface BuildNavWarningsPackOptions {
  fetchFn?: typeof fetch;
  nowFn?: () => number;
  timeoutMs?: number;
}

export interface BuildNavWarningsPackResult {
  wroteFile: boolean;
  completeness: NavWarningCompleteness;
  sources: NavWarningSourceStatus[];
  pack: NavWarningsPack | null;
  warningCount: number;
  withGeometryCount: number;
  withoutGeometryCount: number;
}

function argValue(name: string, fallback: string): string {
  const idx = process.argv.indexOf(`--${name}`);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

export async function buildNavWarningsPack(
  options: BuildNavWarningsPackOptions = {}
): Promise<BuildNavWarningsPackResult> {
  const fetchFn = options.fetchFn ?? fetch;
  const nowFn = options.nowFn ?? (() => Date.now());
  const timeoutMs = options.timeoutMs ?? 15_000;

  const probeResults = await Promise.all(
    NAVWARNING_SOURCES.map((desc) => probeNavWarningSource(desc, fetchFn, timeoutMs, nowFn))
  );

  const sources = probeResults.map((r) => r.status);
  const completeness = computeNavWarningsCompleteness(sources);
  const fetchedUtc = new Date(nowFn()).toISOString();

  if (completeness === 'unknown') {
    return {
      wroteFile: false,
      completeness,
      sources,
      pack: null,
      warningCount: 0,
      withGeometryCount: 0,
      withoutGeometryCount: 0,
    };
  }

  // Deduplicate across working sources, preserving warnings with `geometry: null`
  const merged = new Map<string, (typeof probeResults)[number]['items'][number]>();
  for (const res of probeResults) {
    for (const item of res.items) {
      const key = `${item.navarea}:${item.number}`.toUpperCase();
      if (!merged.has(key)) merged.set(key, item);
    }
  }
  const warnings = Array.from(merged.values()).sort((a, b) => {
    const ta = a.issuedUtc ? Date.parse(a.issuedUtc) : 0;
    const tb = b.issuedUtc ? Date.parse(b.issuedUtc) : 0;
    return tb - ta || a.number.localeCompare(b.number);
  });

  const withGeometryCount = warnings.filter((w) => w.geometry !== null).length;
  const pack: NavWarningsPack = {
    schema_version: 1,
    fetched_utc: fetchedUtc,
    observed_utc: computeNavWarningsObservedUtc(warnings),
    completeness,
    sources,
    warnings,
  };

  return {
    wroteFile: false,
    completeness,
    sources,
    pack,
    warningCount: warnings.length,
    withGeometryCount,
    withoutGeometryCount: warnings.length - withGeometryCount,
  };
}

/** Writes the pack atomically only when at least one source succeeded; leaves old file intact otherwise. */
export async function runNavWarningsPackCli(
  outPath: string,
  options: BuildNavWarningsPackOptions = {}
): Promise<BuildNavWarningsPackResult> {
  const result = await buildNavWarningsPack(options);
  if (!result.pack) {
    return { ...result, wroteFile: false };
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const tmpPath = `${outPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(result.pack));
  fs.renameSync(tmpPath, outPath);
  return { ...result, wroteFile: true };
}

export function formatNavWarningsSummaryMarkdown(
  result: BuildNavWarningsPackResult,
  outPath: string,
  bytes: number | null
): string {
  const rows = result.sources.map(
    (s) =>
      `| \`${s.id}\` | ${s.http_status ?? 'n/a'} | ${s.duration_ms ?? 'n/a'} ms | \`${s.status}\` | \`${s.error_class ?? 'none'}\` | \`${s.reason ?? 'ok'}\` | ${s.count ?? 'null'} |`
  );
  const sampleLines =
    result.pack && result.pack.warnings.length > 0
      ? result.pack.warnings
          .slice(0, 3)
          .map(
            (w) =>
              `  - \`${w.number}\` (${w.navarea}, issued \`${w.issuedUtc ?? 'null'}\`, geometry: \`${w.geometry ? w.geometry.type : 'null'}\`)`
          )
      : [];

  return [
    '### Navigational Warnings Probe & Pack Summary',
    `- **Completeness:** \`${result.completeness}\``,
    `- **Pack written:** ${result.wroteFile ? `yes (\`${outPath}\`, ${bytes ?? 0} bytes, ${result.warningCount} warnings: ${result.withGeometryCount} mapped, ${result.withoutGeometryCount} geometry:null)` : 'no (previous published pack stays untouched)'}`,
    '',
    '| Source | HTTP | Duration | Status | Error Class | Reason | Count |',
    '|---|---:|---:|---|---|---|---:|',
    ...rows,
    ...(sampleLines.length > 0 ? ['', '**Sample warnings:**', ...sampleLines] : []),
    '',
  ].join('\n');
}

async function main(): Promise<void> {
  const outPath = argValue('out', '/tmp/world-data/navwarnings.json');
  const probeOnly = process.argv.includes('--probe-only');
  const result = await runNavWarningsPackCli(outPath);
  const bytes = result.wroteFile && fs.existsSync(outPath) ? fs.statSync(outPath).size : null;
  process.stdout.write(formatNavWarningsSummaryMarkdown(result, outPath, bytes));
  if (!result.wroteFile && !probeOnly) {
    process.stderr.write(
      `::warning::All navigational warning sources failed (${result.sources.map((s) => `${s.id}:${s.reason}`).join(', ')}); previous world-data-latest/navwarnings.json stays live.\n`
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    process.stderr.write(`build-navwarnings-pack failed: ${String(err)}\n`);
    process.exit(1);
  });
}
