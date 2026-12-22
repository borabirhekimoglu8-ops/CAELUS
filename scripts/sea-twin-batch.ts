/**
 * Sea twin hourly batch (Task 13, Track A1). Run by .github/workflows/sea-twin-hourly.yml.
 *
 * 1. Reads the keyless Open Waters AIS snapshot for each area's observe box (<= 10° x 10°).
 * 2. Scores waiting projections against the new fixes (src/domain/seaTwin/accuracy.ts).
 * 3. Stores this run's fixes inside the predict boxes as new origins.
 * 4. Writes the per-ship state (origins; kept in the Actions cache and a 1-day workflow artifact, not in the Release) and
 *    the public accuracy summary (counts and error quantiles only, no per-ship data).
 * 5. Writes the daily error histograms (counts only) as their own public file. The Actions cache can
 *    be evicted at any time; the next run merges this file back, so scored days are not lost with it.
 *
 * It writes nothing to D1 and uses no paid storage.
 *
 * Usage: npx tsx scripts/sea-twin-batch.ts --state /tmp/st/state.json.gz \
 *   --accuracy-out /tmp/st/sea_twin_accuracy.json --summary-out /tmp/st/summary.md \
 *   --daily-in /tmp/st/published_daily.json --daily-out /tmp/st/sea_twin_daily.json
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createOpenWatersProvider } from '../functions/api/v1/ais/_providers/openwaters';
import { routeAisPositions } from '../functions/api/v1/ais/_providers/router';
import { TokenBucket } from '../functions/api/v1/ais/_providers/types';
import { SEA_TWIN_AREAS, type SeaTwinAreaId } from '../src/domain/seaTwin/areas';
import { meanSpeedFactors } from '../src/domain/seaTwin/seaSpeed';
import {
  addOrigins,
  buildAccuracy,
  emptySeaTwinState,
  mergeDaily,
  pruneState,
  scoreOrigins,
  type Observation,
  type SeaTwinState,
} from '../src/domain/seaTwin/accuracy';
import type { PortPoint, ProjectionContext } from '../src/domain/seaTwin/project';
import { buildQueueSummary, emptyQueueState, runQueue } from '../src/domain/seaTwin/queue';
import {
  buildCongestionSummary,
  congestionPorts,
  emptyCongestionState,
  runCongestion,
  type CongestionPort,
} from '../src/domain/seaTwin/congestion';
import {
  WINDOW_POINTS,
  buildWindowsSummary,
  emptyWindowsState,
  parseSeaStateResponse,
  runWindows,
  type WindowsInput,
} from '../src/domain/seaTwin/windows';
import { PORT_TWINS, buildPortTwinSnapshot, type PortTwinFix } from '../src/domain/seaTwin/portTwin';
import { SeaRouter, type MarnetGraphData, type SeaRoute } from '../src/domain/voyage/seaRoute';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const statePath = arg('state', '/tmp/sea-twin/state.json.gz');
const accuracyOut = arg('accuracy-out', '/tmp/sea-twin/sea_twin_accuracy.json');
const summaryOut = arg('summary-out', '/tmp/sea-twin/summary.md');
const dailyIn = arg('daily-in', '/tmp/sea-twin/published_daily.json');
const dailyOut = arg('daily-out', '/tmp/sea-twin/sea_twin_daily.json');
const queueOut = arg('queue-out', '/tmp/sea-twin/sea_twin_queue.json');
const congestionOut = arg('congestion-out', '/tmp/sea-twin/sea_twin_congestion.json');
const windowsOut = arg('windows-out', '/tmp/sea-twin/sea_twin_windows.json');
/** Directory for the port twin ship files (port_twin_<unlocode>_ships.json). */
const portTwinDir = arg('port-twin-dir', '/tmp/sea-twin');
/** CAELUS's own sea-state service (Track 0). */
const seaStateBase = arg('sea-state-base', process.env.CAELUS_SEA_STATE_BASE || 'https://app.caelusmaritime.dev');

/** Reads CAELUS's own sea-state forecast at each area's approach point. */
async function readWindowInputs(): Promise<{ inputs: WindowsInput[]; failed: string[] }> {
  const inputs: WindowsInput[] = [];
  const failed: string[] = [];
  for (const area of SEA_TWIN_AREAS) {
    const pt = WINDOW_POINTS[area.id];
    const url = `${seaStateBase}/api/v1/sea-state?lat=${pt.lat}&lon=${pt.lon}&hours=50`;
    try {
      const resp = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'CAELUS-Maritime sea-twin-batch' },
        signal: AbortSignal.timeout(20_000),
      });
      const parsed = resp.ok ? parseSeaStateResponse(await resp.json()) : null;
      if (parsed) inputs.push({ area: area.id, ...parsed });
      else failed.push(`${area.id} (HTTP ${resp.status})`);
    } catch (e) {
      failed.push(`${area.id} (${String(e).slice(0, 80)})`);
    }
  }
  return { inputs, failed };
}

/** Merges the last published daily histograms into the state. Returns how many days it took. */
function mergePublishedDaily(state: SeaTwinState): number {
  if (!existsSync(dailyIn)) return 0;
  try {
    const parsed = JSON.parse(readFileSync(dailyIn, 'utf8')) as {
      version?: number;
      daily?: unknown;
      queueDaily?: unknown;
      congestionDaily?: unknown;
      windowsDaily?: unknown;
    };
    if (parsed.version !== 1) return 0;
    state.queue ??= emptyQueueState();
    state.congestion ??= emptyCongestionState();
    state.windows ??= emptyWindowsState();
    return (
      mergeDaily((state.daily ??= {}), parsed.daily) +
      mergeDaily(state.queue.daily, parsed.queueDaily) +
      mergeDaily(state.congestion.daily, parsed.congestionDaily) +
      mergeDaily(state.windows.daily, parsed.windowsDaily)
    );
  } catch (e) {
    console.error(`published daily history unreadable, not merged: ${String(e)}`);
    return 0;
  }
}

function loadState(): SeaTwinState {
  if (!existsSync(statePath)) return emptySeaTwinState();
  try {
    const parsed = JSON.parse(gunzipSync(readFileSync(statePath)).toString('utf8')) as SeaTwinState;
    return parsed.version === 1 ? parsed : emptySeaTwinState();
  } catch (e) {
    console.error(`state unreadable, starting empty: ${String(e)}`);
    return emptySeaTwinState();
  }
}

function buildContext(): ProjectionContext & { congestionPorts: CongestionPort[] } {
  const graph = JSON.parse(readFileSync(new URL('../src/domain/voyage/marnetGraph.json', import.meta.url), 'utf8')) as MarnetGraphData;
  const router = new SeaRouter(graph);
  const portsFile = JSON.parse(readFileSync(new URL('../public/data/ports_index.json', import.meta.url), 'utf8')) as {
    ports: Array<{ unlocode: string; name?: string; lat: number; lon: number; functionCode?: string }>;
  };
  const ports = new Map<string, PortPoint>();
  for (const p of portsFile.ports) {
    if (Number.isFinite(p.lat) && Number.isFinite(p.lon)) ports.set(p.unlocode, { unlocode: p.unlocode, lat: p.lat, lon: p.lon });
  }
  const memo = new Map<string, SeaRoute | null>();
  return {
    congestionPorts: congestionPorts(portsFile.ports.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon))),
    portByLocode: (code) => ports.get(code),
    route: (from, to) => {
      const key = `${from.lat},${from.lon}>${to.lat},${to.lon}`;
      if (!memo.has(key)) memo.set(key, router.route(from, to));
      return memo.get(key) ?? null;
    },
  };
}

async function main(): Promise<void> {
  const nowMs = Date.now();
  const state = loadState();
  const mergedDays = mergePublishedDaily(state);
  const ctx = buildContext();
  const provider = createOpenWatersProvider({
    maxVessels: 20_000,
    tokenBucket: new TokenBucket(SEA_TWIN_AREAS.length + 1, 1),
    userAgent: 'CAELUS-Maritime sea-twin-batch (+https://github.com/borabirhekimoglu8-ops/CAELUS)',
  });

  const observations = new Map<string, Observation>();
  /** Newest fix per ship with its AIS type and length, for the port twins. */
  const twinFixes = new Map<string, PortTwinFix>();
  const perArea: string[] = [];
  for (const area of SEA_TWIN_AREAS) {
    const [minLat, minLon, maxLat, maxLon] = area.observeBox;
    const res = await routeAisPositions({ bbox: { minLat, minLon, maxLat, maxLon } }, { providers: [provider], timeoutMs: 30_000 });
    let live = 0;
    for (const p of res.positions) {
      const tMs = Date.parse(p.reportedAtUtc);
      if (!Number.isFinite(tMs) || p.estimated) continue;
      if (p.freshness === 'live') live += 1;
      const prev = observations.get(p.mmsi);
      const prevTwin = twinFixes.get(p.mmsi);
      if (!prevTwin || tMs > prevTwin.tMs) {
        twinFixes.set(p.mmsi, {
          lat: p.lat,
          lon: p.lon,
          sogKn: p.sogKn,
          cogDeg: p.cogDeg,
          headingDeg: p.headingDeg,
          navStatus: p.navStatus,
          shipType: p.shipType,
          lengthM: p.lengthM ?? null,
          imo: p.imo ?? null,
          tMs,
        });
      }
      if (!prev || tMs > prev.tMs) {
        observations.set(p.mmsi, {
          mmsi: p.mmsi,
          lat: p.lat,
          lon: p.lon,
          sogKn: p.sogKn,
          cogDeg: p.cogDeg,
          navStatus: p.navStatus,
          destination: p.destination ?? null,
          tMs,
        });
      }
    }
    perArea.push(`| ${area.id} | ${res.positions.length} | ${live} | ${res.droppedExpiredCount} |`);
    await new Promise((r) => setTimeout(r, 1100));
  }

  const queue = runQueue((state.queue ??= emptyQueueState()), observations.values(), nowMs);
  const windowRead = await readWindowInputs();
  const windowsScored = runWindows((state.windows ??= emptyWindowsState()), windowRead.inputs, nowMs);
  const congestion = runCongestion((state.congestion ??= emptyCongestionState()), observations.values(), nowMs, ctx.congestionPorts, ctx);
  const scored = scoreOrigins(state, observations, nowMs, ctx);
  // Sea-state speed factors per area from this run's forecast, for the challenger only.
  const seaFactors: Partial<Record<SeaTwinAreaId, Array<number | null>>> = {};
  for (const w of windowRead.inputs) seaFactors[w.area] = meanSpeedFactors(w.current, w.hourly, nowMs);
  const added = addOrigins(state, observations.values(), seaFactors);
  pruneState(state, nowMs);
  state.runs += 1;
  state.firstRunAtUtc ??= new Date(nowMs).toISOString();
  state.lastRunAtUtc = new Date(nowMs).toISOString();

  writeFileSync(statePath, gzipSync(JSON.stringify(state)));
  const accuracy = buildAccuracy(state, nowMs);
  writeFileSync(accuracyOut, JSON.stringify(accuracy, null, 1));
  writeFileSync(
    dailyOut,
    JSON.stringify({
      version: 1,
      generatedAtUtc: accuracy.generatedAtUtc,
      daily: state.daily ?? {},
      queueDaily: state.queue?.daily ?? {},
      congestionDaily: state.congestion?.daily ?? {},
      windowsDaily: state.windows?.daily ?? {},
    })
  );
  const queueSummary = buildQueueSummary(state.queue, nowMs);
  writeFileSync(queueOut, JSON.stringify(queueSummary, null, 1));
  const congestionSummary = buildCongestionSummary(state.congestion, nowMs, ctx.congestionPorts);
  writeFileSync(congestionOut, JSON.stringify(congestionSummary, null, 1));
  const windowsSummary = buildWindowsSummary(state.windows, nowMs);
  writeFileSync(windowsOut, JSON.stringify(windowsSummary, null, 1));
  const twinLines: string[] = [];
  for (const def of PORT_TWINS) {
    const snap = buildPortTwinSnapshot(def, twinFixes.values(), nowMs);
    writeFileSync(`${portTwinDir}/port_twin_${def.unlocode.toLowerCase()}_ships.json`, JSON.stringify(snap));
    const typed = snap.ships.filter((x) => !x.lengthFromType).length;
    twinLines.push(
      `Port twin ${def.unlocode}: ${snap.ships.length} ships (AIS length on ${typed}, valid IMO on ${snap.ships.filter((x) => x.imo).length}), ${Object.entries(snap.counts).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(', ')}.`
    );
  }

  const shown = accuracy.buckets.filter((b) => b.method === 'all' && b.n > 0);
  const lines = [
    `## Sea twin batch ${state.lastRunAtUtc}`,
    '',
    `Run ${state.runs} since ${state.firstRunAtUtc}. Scored this run: ${scored}. New origins: ${added}. Waiting origins: ${state.origins.length}.`,
    `UTC days with scored samples: ${accuracy.daysScored ?? 0}. Day-buckets taken from the published history this run: ${mergedDays}.`,
    '',
    '| Area | AIS fixes in observe box | Of them live (<= 15 min) | Dropped as expired (> 6 h) |',
    '|---|---|---|---|',
    ...perArea,
    '',
    '| Area | Horizon (h) | Scored | p50 miss (nm) | p90 miss (nm) | Stays-put baseline p50 (nm) |',
    '|---|---|---|---|---|---|',
    ...(shown.length
      ? shown.map((b) => `| ${b.area} | ${b.horizonH} | ${b.n} | ${b.p50Nm} | ${b.p90Nm} | ${b.baselineP50Nm} |`)
      : ['| (nothing scored yet) | | | | | |']),
    '',
  ];
  lines.push(
    `Queue (ships at anchor or below 0.5 kn, not moored, fixes <= 2 h old). Counts scored this run: ${queue.scoredCounts}. Waits completed: ${queue.completedWaits}. Wait forecasts scored: ${queue.scoredWaits}.`,
    '',
    '| Area | Waiting now | Waits done (7 d) | Median wait (h) | Measured horizons |',
    '|---|---|---|---|---|',
    ...queueSummary.areas.map(
      (a) => `| ${a.area} | ${a.latestCount ?? ''} | ${a.waits.n7d} | ${a.waits.p50H ?? ''} | ${a.measured.map((m) => `${m.horizonH} h ${m.method}`).join(', ')} |`
    ),
    '',
    `Port congestion (ships naming the port in AIS). Ports in the predict boxes: ${ctx.congestionPorts.length}. Arrivals seen this run: ${congestion.arrivals}. Forecasts made: ${congestion.forecasts}. Windows scored: ${congestion.scored}.`,
    '',
    '| Port | Area | Forecast next 24 h | Arrivals last 24 h | Scored windows | Model p50 / p90 | Same-as-last-24 h p50 / p90 |',
    '|---|---|---|---|---|---|---|',
    ...congestionSummary.ports
      .slice(0, 15)
      .map(
        (p) =>
          `| ${p.unlocode} ${p.name} | ${p.area} | ${p.forecastNext24h ?? ''} | ${p.arrivalsLast24h} | ${p.n} | ${p.p50Ships ?? ''} / ${p.p90Ships ?? ''} | ${p.baselineP50Ships ?? ''} / ${p.baselineP90Ships ?? ''} |`
      ),
    ''
  );
  lines.push(...twinLines, '');
  lines.push(
    'Challenger: dead reckoning with sea-state speed factor (Kwon-type loss, src/domain/seaTwin/seaSpeed.ts), scored on the same ships as plain dead reckoning; not shown on the map.',
    `Areas with a factor this run: ${Object.entries(seaFactors).filter(([, f]) => f?.some((x) => x !== null)).map(([a, f]) => `${a} [${f!.map((x) => x ?? '-').join(', ')}]`).join('; ') || 'none'}.`,
    '',
    '| Area | Horizon (h) | Scored | Challenger p50 / p90 (nm) | Plain DR p50 / p90 (nm) | Challenger closer |',
    '|---|---|---|---|---|---|',
    ...((accuracy.challengers ?? []).length
      ? accuracy.challengers!.map(
          (c) => `| ${c.area} | ${c.horizonH} | ${c.n} | ${c.p50Nm} / ${c.p90Nm} | ${c.plainP50Nm} / ${c.plainP90Nm} | ${c.closerShare === null ? '' : `${Math.round(c.closerShare * 100)} %`} |`
        )
      : ['| (nothing scored yet) | | | | | |']),
    ''
  );
  lines.push(
    `Weather windows (wave <= ${windowsSummary.limits.waveHeightM} m and wind <= ${windowsSummary.limits.windKn} kn, CAELUS sea-state service at ${seaStateBase}). Areas read: ${windowRead.inputs.length}/${SEA_TWIN_AREAS.length}${windowRead.failed.length ? ` (failed: ${windowRead.failed.join(', ')})` : ''}. Forecasts scored this run: ${windowsScored}.`,
    '',
    '| Area | Now | Wave (m) | Wind (kn) | Next change | Scored 6/24/48 h |',
    '|---|---|---|---|---|---|',
    ...windowsSummary.areas.map((a) => {
      const next = a.changes[1];
      return `| ${a.area} | ${a.currentState} | ${a.current?.waveHeightM ?? ''} | ${a.current?.windKn ?? ''} | ${next ? `${next.state} in ${next.hoursAhead} h` : ''} | ${a.horizons.map((h) => h.n).join(' / ')} |`;
    }),
    ''
  );
  writeFileSync(summaryOut, lines.join('\n'));
  console.log(lines.join('\n'));
  if (observations.size === 0) {
    console.error('No AIS fixes came back from Open Waters for any area.');
    process.exitCode = 2;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
