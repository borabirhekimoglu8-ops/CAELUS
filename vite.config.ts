import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { handleInsuranceScoreRequest } from './src/domain/compliance/insurance-actuarial';
import { resolveAndCacheVesselPhoto } from './src/server/imoPhotoHarvester';

function parseUnlocodeCoordToken(tok: string, isLat: boolean): number | null {
  const minLen = isLat ? 5 : 6;
  if (!tok || tok.length < minLen) return null;
  const hemi = tok[tok.length - 1];
  const degDigits = isLat ? 2 : 3;
  const deg = Number(tok.slice(0, degDigits));
  const min = Number(tok.slice(degDigits, tok.length - 1));
  if (!Number.isFinite(deg) || !Number.isFinite(min)) return null;
  const val = deg + min / 60;
  if (hemi === 'N' || hemi === 'E') return Number(val.toFixed(4));
  if (hemi === 'S' || hemi === 'W') return Number((-val).toFixed(4));
  return null;
}

function parseUnlocodeCoords(raw: string): { lat: number; lon: number } | null {
  if (!raw) return null;
  const parts = raw.trim().split(/\s+/);
  if (parts.length < 2) return null;
  const lat = parseUnlocodeCoordToken(parts[0], true);
  const lon = parseUnlocodeCoordToken(parts[1], false);
  if (lat === null || lon === null) return null;
  return { lat, lon };
}

function splitCsvRow(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQ = !inQ;
      }
    } else if (ch === ',' && !inQ) {
      out.push(cur.trim());
      cur = '';
    } else if (ch !== '\r' && ch !== '\n') {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function validateImoCheckDigit(imo: string): boolean {
  if (!/^\d{7}$/.test(imo)) return false;
  const digits = imo.split('').map(Number);
  const sum =
    digits[0] * 7 +
    digits[1] * 6 +
    digits[2] * 5 +
    digits[3] * 4 +
    digits[4] * 3 +
    digits[5] * 2;
  return sum % 10 === digits[6];
}

function caelusLocalBridgePlugin(): Plugin {
  const repoRoot = process.cwd();
  const unlocodePath = path.join(repoRoot, 'data', 'offline_cache', 'un-locode.csv');
  const wikidataVesselsPath = path.join(repoRoot, 'data', 'offline_cache', 'wikidata_vessels.tsv');
  const digitrafficVesselsPath = path.join(repoRoot, 'data', 'offline_cache', 'digitraffic_vessels.json');
  const shipsPublicDir = path.join(repoRoot, 'public', 'assets', 'ships');
  const shipCreditsPath = path.join(repoRoot, 'src', 'data', 'shipPhotoCredits.json');
  const coast50mPath = path.join(repoRoot, 'data', 'offline_cache', 'geo', 'ne_50m_coastline.geojson');
  const land110mPath = path.join(repoRoot, 'data', 'offline_cache', 'geo', 'ne_110m_land.geojson');
  const glbVaultDir = path.join(repoRoot, 'data', 'glb_vault');

  interface DigitrafficEnrichment {
    loaMeters: number | null;
    beamMeters: number | null;
    draftMeters: number | null;
    shipType: number | null;
    mmsi: string | null;
    callsign: string | null;
    name: string | null;
  }

  let digitrafficMapCache: Map<string, DigitrafficEnrichment> | null = null;
  const getDigitrafficMap = (): Map<string, DigitrafficEnrichment> => {
    if (digitrafficMapCache) return digitrafficMapCache;
    const map = new Map<string, DigitrafficEnrichment>();
    try {
      if (fs.existsSync(digitrafficVesselsPath)) {
        const parsed = JSON.parse(fs.readFileSync(digitrafficVesselsPath, 'utf8'));
        if (Array.isArray(parsed)) {
          for (const row of parsed) {
            const imoStr = String(row?.imo || '').replace(/\D/g, '');
            if (!validateImoCheckDigit(imoStr)) continue;
            const refA = Number(row?.referencePointA || 0);
            const refB = Number(row?.referencePointB || 0);
            const refC = Number(row?.referencePointC || 0);
            const refD = Number(row?.referencePointD || 0);
            const loa = refA + refB > 5 ? Number((refA + refB).toFixed(1)) : null;
            const beam = refC + refD > 2 ? Number((refC + refD).toFixed(1)) : null;
            const draughtRaw = Number(row?.draught || 0);
            const draft = draughtRaw > 0 ? Number((draughtRaw / 10).toFixed(2)) : null;
            const shipType = typeof row?.shipType === 'number' && row.shipType > 0 ? row.shipType : null;
            map.set(imoStr, {
              loaMeters: loa,
              beamMeters: beam,
              draftMeters: draft,
              shipType,
              mmsi: row?.mmsi ? String(row.mmsi) : null,
              callsign: row?.callSign ? String(row.callSign).trim() : null,
              name: row?.name ? String(row.name).trim() : null,
            });
          }
        }
      }
    } catch {
      // Read-only enrichment unavailable
    }
    digitrafficMapCache = map;
    return map;
  };

  const readCachedPhotoCredits = (): Record<
    string,
    { localUrl?: string; sha256?: string; sourceRegistry?: string; sourceTitle?: string }
  > => {
    try {
      if (fs.existsSync(shipCreditsPath)) {
        return JSON.parse(fs.readFileSync(shipCreditsPath, 'utf8'));
      }
    } catch {
      // ignore
    }
    return {};
  };

  const attachMiddlewares = (middlewares: {
    use: (fn: (req: any, res: any, next: () => void) => void) => void;
  }) => {
    middlewares.use(async (req, res, next) => {
      const rawUrl = req.url || '';
      if (
        !rawUrl.startsWith('/api/') ||
        rawUrl.startsWith('/api/v1') ||
        rawUrl.startsWith('/api/fleet') ||
        rawUrl.startsWith('/api/lakehouse')
      ) {
        return next();
      }
      const parsed = new URL(rawUrl, 'http://localhost');
      const pathname = parsed.pathname;

      try {
        // 1. Streaming UN/LOCODE Seaport Search (116k+ official entries)
        if (pathname === '/api/ports' && req.method === 'GET') {
          const q = (parsed.searchParams.get('q') || '').trim().toLowerCase();
          const limit = Math.min(40, Math.max(1, Number(parsed.searchParams.get('limit') || '20')));
          const results: Array<{
            unlocode: string;
            name: string;
            country: string;
            lat: number;
            lon: number;
            functionCode: string;
          }> = [];

          if (q.length >= 2 && fs.existsSync(unlocodePath)) {
            const rl = readline.createInterface({
              input: fs.createReadStream(unlocodePath, { encoding: 'utf8' }),
              crlfDelay: Infinity,
            });
            let first = true;
            for await (const line of rl) {
              if (first) {
                first = false;
                continue;
              }
              const cols = splitCsvRow(line);
              if (cols.length < 11) continue;
              const country = cols[1];
              const loc = cols[2];
              const name = cols[3];
              const nameAscii = cols[4];
              const fn = cols[7];
              if (!loc || !fn.includes('1')) continue; // Function '1' = Maritime Port
              const code = `${country}${loc}`;
              if (
                code.toLowerCase().includes(q) ||
                name.toLowerCase().includes(q) ||
                nameAscii.toLowerCase().includes(q)
              ) {
                const coords = parseUnlocodeCoords(cols[10]);
                if (coords) {
                  results.push({
                    unlocode: code,
                    name: name || nameAscii,
                    country,
                    lat: coords.lat,
                    lon: coords.lon,
                    functionCode: fn,
                  });
                  if (results.length >= limit) {
                    rl.close();
                    break;
                  }
                }
              }
            }
          }
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ports: results }));
          return;
        }

        // 2. Streaming Real IMO Registry Search from wikidata_vessels.tsv (102k+ real IMO ships)
        //    + read-only AIS particulars enrichment from digitraffic_vessels.json & local photo vault check
        if (pathname === '/api/vessels' && req.method === 'GET') {
          const q = (parsed.searchParams.get('q') || '').trim().toLowerCase();
          const limit = Math.min(30, Math.max(1, Number(parsed.searchParams.get('limit') || '15')));
          const digitrafficMap = getDigitrafficMap();
          const photoCreditsMap = readCachedPhotoCredits();
          const vessels: Array<{
            imo: string;
            name: string;
            flag: string;
            mmsi: string;
            callsign: string;
            shipType: number | null;
            loaMeters: number | null;
            beamMeters: number | null;
            draftMeters: number | null;
            photoUrl: string | null;
            photoSha256: string | null;
            photoRegistry: string | null;
          }> = [];

          const attachPhotoAndEnrich = (base: {
            imo: string;
            name: string;
            flag: string;
            mmsi: string;
            callsign: string;
          }) => {
            const ais = digitrafficMap.get(base.imo);
            const photoFileExists = fs.existsSync(path.join(shipsPublicDir, `IMO_${base.imo}.webp`));
            const credit = photoCreditsMap[base.imo];
            return {
              imo: base.imo,
              name: base.name || ais?.name || `IMO ${base.imo}`,
              flag: base.flag || '—',
              mmsi: base.mmsi || ais?.mmsi || '',
              callsign: base.callsign || ais?.callsign || '',
              shipType: ais?.shipType ?? null,
              loaMeters: ais?.loaMeters ?? null,
              beamMeters: ais?.beamMeters ?? null,
              draftMeters: ais?.draftMeters ?? null,
              photoUrl: photoFileExists ? `/assets/ships/IMO_${base.imo}.webp` : null,
              photoSha256: photoFileExists ? credit?.sha256 ?? null : null,
              photoRegistry: photoFileExists ? credit?.sourceRegistry ?? 'LocalVault' : null,
            };
          };

          if (q.length >= 2) {
            const seen = new Set<string>();

            // First check verified Digitraffic AIS vessels (real LOA/Beam/Draft when available)
            for (const [imo, ais] of digitrafficMap.entries()) {
              if (vessels.length >= limit) break;
              const nameMatch = (ais.name || '').toLowerCase().includes(q);
              const mmsiMatch = (ais.mmsi || '').includes(q);
              if (imo.includes(q) || nameMatch || mmsiMatch) {
                seen.add(imo);
                vessels.push(
                  attachPhotoAndEnrich({
                    imo,
                    name: ais.name || `IMO ${imo}`,
                    flag: '—',
                    mmsi: ais.mmsi || '',
                    callsign: ais.callsign || '',
                  })
                );
              }
            }

            // Stream 102k+ real global IMO records from wikidata_vessels.tsv (read-only)
            if (vessels.length < limit && fs.existsSync(wikidataVesselsPath)) {
              const rl = readline.createInterface({
                input: fs.createReadStream(wikidataVesselsPath, { encoding: 'utf8' }),
                crlfDelay: Infinity,
              });
              let first = true;
              for await (const line of rl) {
                if (first) {
                  first = false;
                  continue;
                }
                const parts = line.split('\t');
                if (parts.length < 4) continue;
                const imo = (parts[1] || '').replace(/"/g, '').trim();
                if (!validateImoCheckDigit(imo) || seen.has(imo)) continue;
                const rawLabel = (parts[2] || '').replace(/^"|"@en$/g, '').replace(/"/g, '').trim();
                if (!rawLabel || rawLabel.startsWith('IMO ')) continue;
                const flag = (parts[3] || '').replace(/"/g, '').trim() || '—';
                const mmsi = (parts[4] || '').replace(/"/g, '').trim();
                const callsign = (parts[5] || '').replace(/"/g, '').trim();
                if (imo.includes(q) || rawLabel.toLowerCase().includes(q) || mmsi.includes(q)) {
                  seen.add(imo);
                  vessels.push(attachPhotoAndEnrich({ imo, name: rawLabel, flag, mmsi, callsign }));
                  if (vessels.length >= limit) {
                    rl.close();
                    break;
                  }
                }
              }
            }
          }
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ vessels }));
          return;
        }

        // 2b. Autonomous Multi-Registry IMO Photo Resolver + Anti-Junk Gate
        //     GET /api/vessel-photo/:imo  |  POST /api/vessel-photo/:imo/resolve
        const vesselPhotoMatch = pathname.match(/^\/api\/vessel-photo\/(\d{7})(?:\/(resolve))?$/);
        if (vesselPhotoMatch && (req.method === 'GET' || req.method === 'POST')) {
          const imo = vesselPhotoMatch[1];
          let offline = parsed.searchParams.get('offline') === '1';
          let vesselName = parsed.searchParams.get('name') || '';
          if (req.method === 'POST') {
            const rawBody = await new Promise<string>((resolve) => {
              let acc = '';
              req.on('data', (chunk: Buffer) => {
                if (acc.length < 8192) acc += chunk.toString('utf8');
              });
              req.on('end', () => resolve(acc));
            });
            try {
              const body = JSON.parse(rawBody || '{}');
              if (typeof body?.offline === 'boolean') offline = body.offline;
              if (typeof body?.vesselName === 'string') vesselName = body.vesselName;
            } catch {
              // ignore malformed body
            }
          }
          const result = await resolveAndCacheVesselPhoto({
            imo,
            repoRoot,
            offline,
            vesselName,
          });
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(result));
          return;
        }

        // 3. Offline GeoJSON Coastline, Land Polygons & Compiled Reference Seeds (JSON/Parquet)
        if (pathname.startsWith('/api/seeds/') && req.method === 'GET') {
          const seedFile = path.basename(pathname);
          const seedPath = path.join(repoRoot, 'data', 'seeds', seedFile);
          if (fs.existsSync(seedPath) && /\.(json|parquet)$/i.test(seedFile)) {
            res.setHeader(
              'Content-Type',
              seedFile.endsWith('.parquet')
                ? 'application/vnd.apache.parquet'
                : 'application/json; charset=utf-8'
            );
            fs.createReadStream(seedPath).pipe(res);
          } else {
            res.statusCode = 404;
            res.end(JSON.stringify({ ok: false, error: 'Referans veri paketi bulunamadı.' }));
          }
          return;
        }
        if (pathname === '/api/geo/land' && req.method === 'GET') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          if (fs.existsSync(land110mPath)) {
            fs.createReadStream(land110mPath).pipe(res);
          } else {
            res.end(JSON.stringify({ type: 'FeatureCollection', features: [] }));
          }
          return;
        }
        if (pathname === '/api/geo/coastline' && req.method === 'GET') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          if (fs.existsSync(coast50mPath)) {
            fs.createReadStream(coast50mPath).pipe(res);
          } else {
            res.end(JSON.stringify({ type: 'FeatureCollection', features: [] }));
          }
          return;
        }

        // 3b. Local Offline PMTiles Archive Range-Request Streaming (public/tiles/*.pmtiles)
        if (pathname.startsWith('/api/tiles/') && (req.method === 'GET' || req.method === 'HEAD')) {
          const tileFile = path.basename(pathname);
          const tilePath = path.join(repoRoot, 'public', 'tiles', tileFile);
          if (fs.existsSync(tilePath) && /\.pmtiles$/i.test(tileFile)) {
            const stat = fs.statSync(tilePath);
            res.setHeader('Accept-Ranges', 'bytes');
            res.setHeader('Content-Type', 'application/octet-stream');
            res.setHeader('X-Caelus-Pmtiles', '1');
            if (req.method === 'HEAD') {
              res.setHeader('Content-Length', String(stat.size));
              res.statusCode = 200;
              res.end();
              return;
            }
            const rangeHeader = String(req.headers?.range || '');
            const match = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader);
            if (match) {
              const start = Number(match[1]);
              const end = match[2] ? Math.min(stat.size - 1, Number(match[2])) : stat.size - 1;
              res.statusCode = 206;
              res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
              res.setHeader('Content-Length', String(end - start + 1));
              fs.createReadStream(tilePath, { start, end }).pipe(res);
            } else {
              res.statusCode = 200;
              res.setHeader('Content-Length', String(stat.size));
              fs.createReadStream(tilePath).pipe(res);
            }
          } else {
            res.statusCode = 204;
            res.setHeader('X-Caelus-Pmtiles', '0');
            res.end();
          }
          return;
        }
        // 4. Zero-404 Local GLB Vault Status & Binary Streaming
        if (pathname.startsWith('/api/glb-vault-status/') && req.method === 'GET') {
          const imo = pathname.split('/').pop()?.replace(/\D/g, '') || '';
          const filePath = path.join(glbVaultDir, `IMO_${imo}.glb`);
          const exists = imo.length === 7 && fs.existsSync(filePath);
          const sizeBytes = exists ? fs.statSync(filePath).size : 0;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              imo,
              exists,
              sizeBytes,
              url: exists ? `/api/glb-vault/${imo}` : null,
            })
          );
          return;
        }
        if (pathname.startsWith('/api/glb-vault/') && req.method === 'GET') {
          const imo = pathname.split('/').pop()?.replace(/\D/g, '') || '';
          const filePath = path.join(glbVaultDir, `IMO_${imo}.glb`);
          if (imo.length === 7 && fs.existsSync(filePath)) {
            res.setHeader('Content-Type', 'model/gltf-binary');
            fs.createReadStream(filePath).pipe(res);
          } else {
            res.statusCode = 204;
            res.end();
          }
          return;
        }

        // Dalga 2 · Aktüeryal P&I / Hull Risk Skoru (çevrimdışı, deterministik)
        if (pathname === '/api/insurance/score') {
          let body = '';
          let tooLarge = false;
          req.on('data', (chunk: Buffer) => {
            if (body.length + chunk.length > 64 * 1024) {
              tooLarge = true;
              return;
            }
            body += chunk.toString('utf8');
          });
          req.on('end', () => {
            const out = tooLarge
              ? { status: 413, body: { ok: false, error: 'Gövde 64 KB sınırını aşıyor' } }
              : handleInsuranceScoreRequest(String(req.method || 'GET'), body);
            res.statusCode = out.status;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify(out.body));
          });
          return;
        }

        // 5. Firecrawl Local & Overpass OSM Live Proxy Bridge (Zero CORS / Zero Console Error)
        if (pathname === '/api/firecrawl-status' && req.method === 'GET') {
          let firecrawlOnline = false;
          try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 900);
            const r = await fetch('http://127.0.0.1:3002/', { signal: ctrl.signal });
            clearTimeout(timer);
            firecrawlOnline = r.ok || r.status < 500;
          } catch {
            firecrawlOnline = false;
          }
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ firecrawlOnline, endpoint: 'http://127.0.0.1:3002' }));
          return;
        }

        // 6. Trigger Photo -> GLB CLI Pipeline Bridge
        if (pathname === '/api/glb-pipeline' && req.method === 'POST') {
          let body = '';
          req.on('data', (chunk: Buffer) => {
            body += chunk.toString('utf8');
          });
          req.on('end', () => {
            try {
              const payload = JSON.parse(body || '{}');
              const imo = String(payload.imo || '').replace(/\D/g, '');
              const loaMeters = Number(payload.loaMeters || 38.8);
              const beamMeters = Number(payload.beamMeters || 9.4);
              const draftMeters = Number(payload.draftMeters || 2.1);
              const engine = String(payload.engine || 'trellis2');
              const photoPath = String(payload.photoUrl || '');

              const scriptPath = path.join(repoRoot, 'scripts', 'photo-to-glb-pipeline.mjs');
              if (!fs.existsSync(scriptPath)) {
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.end(JSON.stringify({ ok: false, reason: 'Boru hattı betiği bulunamadı.' }));
                return;
              }
              const child = spawn(
                process.execPath,
                [
                  scriptPath,
                  `--imo=${imo}`,
                  `--loa=${loaMeters}`,
                  `--beam=${beamMeters}`,
                  `--draft=${draftMeters}`,
                  `--engine=${engine}`,
                  `--photo=${photoPath}`,
                ],
                { cwd: repoRoot }
              );
              let stdout = '';
              let stderr = '';
              child.stdout.on('data', (d) => (stdout += d.toString()));
              child.stderr.on('data', (d) => (stderr += d.toString()));
              child.on('close', (code) => {
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.end(
                  JSON.stringify({
                    ok: code === 0,
                    code,
                    output: stdout.trim(),
                    error: stderr.trim(),
                  })
                );
              });
            } catch (err: any) {
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ ok: false, error: String(err?.message || err) }));
            }
          });
          return;
        }

        // 7. Local Offline SLM Tool-Calling Translator Bridge (Ollama 127.0.0.1:11434 / llama.cpp 127.0.0.1:8080)
        // Strictly translates free TR/EN/EL queries into JSON tool calls; NEVER invents numbers or rules.
        if (pathname === '/api/slm-status' && req.method === 'GET') {
          let engine: 'ollama' | 'llamacpp' | 'deterministic_fallback' = 'deterministic_fallback';
          let modelName: string | null = null;
          try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 450);
            const r = await fetch('http://127.0.0.1:11434/api/tags', { signal: ctrl.signal });
            clearTimeout(timer);
            if (r.ok) {
              const js: any = await r.json();
              const models: any[] = js?.models || [];
              const smallModel =
                models.find((m) => /(qwen|llama3\.2|phi|gemma|mistral|smollm).*(1b|2b|3b|4b)/i.test(String(m?.name || ''))) ||
                models[0];
              if (smallModel?.name) {
                engine = 'ollama';
                modelName = String(smallModel.name);
              }
            }
          } catch {
            // Try local llama.cpp server
            try {
              const ctrl = new AbortController();
              const timer = setTimeout(() => ctrl.abort(), 350);
              const r = await fetch('http://127.0.0.1:8080/health', { signal: ctrl.signal });
              clearTimeout(timer);
              if (r.ok) {
                engine = 'llamacpp';
                modelName = 'local-llamacpp-slm';
              }
            } catch {
              engine = 'deterministic_fallback';
            }
          }
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: true, engine, modelName }));
          return;
        }

        if (pathname === '/api/slm-translate' && req.method === 'POST') {
          let body = '';
          req.on('data', (chunk: Buffer) => {
            body += chunk.toString('utf8');
          });
          req.on('end', async () => {
            try {
              const payload = JSON.parse(body || '{}');
              const query = String(payload.query || '').trim();
              const model = String(payload.model || '').trim();
              const engine = String(payload.engine || 'ollama');
              const contextSummary = String(payload.contextSummary || '');

              if (!query || (engine !== 'ollama' && engine !== 'llamacpp')) {
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.end(JSON.stringify({ ok: false, fallback: true }));
                return;
              }

              const systemPrompt =
                'You are a strict maritime tool-call translator. Output ONLY valid minified JSON: {"toolName":"<name>","args":{...}}. ' +
                'Allowed toolName values: open_route, set_vessel_speed, show_class_maintenance, select_vessel, executive_audio_briefing_90s, ' +
                'record_deck_log, query_safety_ukc, query_speed_schedule, query_breakeven_finance, query_visa_border, query_notebook, ' +
                'query_watchlist, toggle_offline_mode, switch_view_mode. NEVER invent numbers or facts outside user input. Context: ' +
                contextSummary;

              const ctrl = new AbortController();
              const timer = setTimeout(() => ctrl.abort(), 1400);

              if (engine === 'ollama' && model) {
                const r = await fetch('http://127.0.0.1:11434/api/chat', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  signal: ctrl.signal,
                  body: JSON.stringify({
                    model,
                    stream: false,
                    format: 'json',
                    options: { temperature: 0, num_predict: 120 },
                    messages: [
                      { role: 'system', content: systemPrompt },
                      { role: 'user', content: query },
                    ],
                  }),
                });
                clearTimeout(timer);
                if (r.ok) {
                  const data: any = await r.json();
                  const content = String(data?.message?.content || '').trim();
                  const parsedTool = JSON.parse(content);
                  res.setHeader('Content-Type', 'application/json; charset=utf-8');
                  res.end(JSON.stringify({ ok: true, engine: 'ollama_slm', model, toolCall: parsedTool }));
                  return;
                }
              } else if (engine === 'llamacpp') {
                const r = await fetch('http://127.0.0.1:8080/v1/chat/completions', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  signal: ctrl.signal,
                  body: JSON.stringify({
                    temperature: 0,
                    max_tokens: 120,
                    messages: [
                      { role: 'system', content: systemPrompt },
                      { role: 'user', content: query },
                    ],
                  }),
                });
                clearTimeout(timer);
                if (r.ok) {
                  const data: any = await r.json();
                  const content = String(data?.choices?.[0]?.message?.content || '').trim();
                  const jsonMatch = content.match(/\{[\s\S]*\}/);
                  if (jsonMatch) {
                    const parsedTool = JSON.parse(jsonMatch[0]);
                    res.setHeader('Content-Type', 'application/json; charset=utf-8');
                    res.end(JSON.stringify({ ok: true, engine: 'llamacpp_slm', model: 'llamacpp', toolCall: parsedTool }));
                    return;
                  }
                }
              }
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ ok: false, fallback: true }));
            } catch {
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ ok: false, fallback: true }));
            }
          });
          return;
        }

        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ ok: true }));
      } catch (err: any) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ ok: false, message: String(err?.message || err) }));
      }
    });
  };

  return {
    name: 'caelus-local-bridge',
    configureServer(server) {
      attachMiddlewares(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddlewares(server.middlewares);
    },
  };
}

export default defineConfig({
  plugins: [react(), caelusLocalBridgePlugin()],
  server: {
    port: 5173,
    proxy: {
      '/api/v1': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
      '/api/fleet': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
      '/api/lakehouse': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
      '/mcp': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval' 'unsafe-inline' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:* http://localhost:* ws://localhost:* data: blob:; worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self';",
    },
  },
  preview: {
    port: 4173,
    proxy: {
      '/api/v1': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
      '/api/fleet': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
      '/api/lakehouse': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
      '/mcp': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:* http://localhost:* ws://localhost:* data: blob:; worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self';",
    },
  },
  optimizeDeps: {
    entries: ['index.html'],
    include: [
      'three',
      'three/examples/jsm/controls/OrbitControls.js',
      'three/examples/jsm/loaders/GLTFLoader.js',
      'three/examples/jsm/exporters/GLTFExporter.js',
      'three/examples/jsm/environments/RoomEnvironment.js',
      'three/examples/jsm/utils/BufferGeometryUtils.js',
      'meshoptimizer',
      '@gltf-transform/core',
      '@gltf-transform/extensions',
      '@gltf-transform/functions',
      'idb-keyval',
      'maplibre-gl',
      'pmtiles',
      'zod',
    ],
    exclude: ['z3-solver', '@duckdb/duckdb-wasm'],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('z3-solver')) return 'wasm-z3';
            if (id.includes('@duckdb/duckdb-wasm')) return 'wasm-duckdb';
            if (id.includes('highs')) return 'wasm-highs';
            if (id.includes('searoute-ts')) return 'vendor-searoute';
            if (id.includes('three') || id.includes('@gltf-transform') || id.includes('meshoptimizer')) {
              return 'vendor-three-gltf';
            }
            if (id.includes('maplibre-gl') || id.includes('@deck.gl') || id.includes('pmtiles')) {
              return 'vendor-map-deck';
            }
            if (id.includes('exceljs') || id.includes('xlsx') || id.includes('pdf-lib') || id.includes('mammoth')) {
              return 'vendor-docs';
            }
          }
          return undefined;
        },
      },
    },
  },
  worker: {
    format: 'es',
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}', 'tests/zero-fake.spec.ts'],
    testTimeout: 20000,
  },
});
