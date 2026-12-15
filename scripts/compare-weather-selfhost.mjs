#!/usr/bin/env node
/**
 * CAELUS Track 0 — Dev-Only 48 h Side-by-Side Comparison Script across 20 Global Points (5 Continents).
 *
 * NOTE: This script lives strictly in `scripts/` (dev/verification only, never bundled or imported by
 * `functions/` or `src/`). Compares CAELUS self-hosted Open-Meteo (`--selfhost-origin`) or fallback tiles
 * (`--tile-file public/data/weather_fallback_tiles.json`) against reference Open-Meteo over 48 hours.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_TILES = path.join(REPO_ROOT, 'public', 'data', 'weather_fallback_tiles.json');

function parseArgs(argv) {
  let selfhostOrigin = null;
  let tileFile = DEFAULT_TILES;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--selfhost-origin' && argv[i + 1]) selfhostOrigin = argv[++i].replace(/\/+$/, '');
    else if (argv[i] === '--tile-file' && argv[i + 1]) tileFile = path.resolve(argv[++i]);
  }
  return { selfhostOrigin, tileFile };
}

async function fetchJson(url) {
  const resp = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!resp.ok) return null;
  return resp.json();
}

function meanAbsError(aTimes, aVals, bTimes, bVals) {
  if (!Array.isArray(aTimes) || !Array.isArray(bTimes) || !Array.isArray(aVals) || !Array.isArray(bVals)) {
    return { n: 0, mae: null, maxDiff: null };
  }
  const bMap = new Map();
  for (let i = 0; i < bTimes.length; i++) {
    if (typeof bVals[i] === 'number' && Number.isFinite(bVals[i])) {
      bMap.set(String(bTimes[i]).slice(0, 13), bVals[i]);
    }
  }
  let n = 0;
  let sum = 0;
  let maxDiff = 0;
  for (let i = 0; i < Math.min(48, aTimes.length); i++) {
    const vA = aVals[i];
    const vB = bMap.get(String(aTimes[i]).slice(0, 13));
    if (typeof vA === 'number' && Number.isFinite(vA) && typeof vB === 'number' && Number.isFinite(vB)) {
      const diff = Math.abs(vA - vB);
      sum += diff;
      if (diff > maxDiff) maxDiff = diff;
      n += 1;
    }
  }
  return { n, mae: n > 0 ? Number((sum / n).toFixed(2)) : null, maxDiff: n > 0 ? Number(maxDiff.toFixed(2)) : null };
}

async function main() {
  const { selfhostOrigin, tileFile } = parseArgs(process.argv.slice(2));
  const pack = JSON.parse(fs.readFileSync(tileFile, 'utf8'));
  const targetNodes = (pack.nodes ?? []).slice(0, 20);

  const rows = [];
  for (const node of targetNodes) {
    const ll = `latitude=${node.lat.toFixed(4)}&longitude=${node.lon.toFixed(4)}`;
    const refWx = await fetchJson(
      `https://api.open-meteo.com/v1/forecast?${ll}&hourly=wind_speed_10m,temperature_2m&forecast_days=2&timezone=GMT&wind_speed_unit=kn`
    );
    const refMar = await fetchJson(
      `https://marine-api.open-meteo.com/v1/marine?${ll}&hourly=wave_height&forecast_days=2&timezone=GMT&cell_selection=sea`
    );

    const candWx = selfhostOrigin
      ? await fetchJson(`${selfhostOrigin}/v1/forecast?${ll}&hourly=wind_speed_10m,temperature_2m&forecast_days=2&timezone=GMT&wind_speed_unit=kn`)
      : node.weather;
    const candMar = selfhostOrigin
      ? await fetchJson(`${selfhostOrigin}/v1/marine?${ll}&hourly=wave_height&forecast_days=2&timezone=GMT&cell_selection=sea`)
      : node.marine;

    const windErr = meanAbsError(candWx?.hourly?.time, candWx?.hourly?.wind_speed_10m, refWx?.hourly?.time, refWx?.hourly?.wind_speed_10m);
    const tempErr = meanAbsError(candWx?.hourly?.time, candWx?.hourly?.temperature_2m, refWx?.hourly?.time, refWx?.hourly?.temperature_2m);
    const waveErr = meanAbsError(candMar?.hourly?.time, candMar?.hourly?.wave_height, refMar?.hourly?.time, refMar?.hourly?.wave_height);

    rows.push({
      id: node.id,
      continent: node.continent,
      label: node.label,
      hours: windErr.n,
      windMaeKn: windErr.mae,
      tempMaeC: tempErr.mae,
      waveMaeM: waveErr.mae,
    });
  }

  process.stdout.write('| Point | Continent | Hours | Wind MAE (kn) | Air Temp MAE (°C) | Wave Hs MAE (m) |\n');
  process.stdout.write('|---|---|---:|---:|---:|---:|\n');
  for (const r of rows) {
    process.stdout.write(
      `| ${r.id} (${r.label}) | ${r.continent} | ${r.hours} | ${r.windMaeKn ?? 'n/a'} | ${r.tempMaeC ?? 'n/a'} | ${r.waveMaeM ?? 'n/a'} |\n`
    );
  }
}

main().catch((err) => {
  process.stderr.write(`[compare-weather-selfhost] ERROR: ${err?.message || err}\n`);
  process.exit(1);
});
