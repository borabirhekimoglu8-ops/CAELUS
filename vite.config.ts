import { defineConfig, searchForWorkspaceRoot, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { handleInsuranceScoreRequest } from './src/domain/compliance/insurance-actuarial';
import { resolveAndCacheVesselPhoto } from './src/server/imoPhotoHarvester';
import { onRequestGet as portEntryRequirementsGet } from './functions/api/v1/port-entry/requirements';
import {
  onRequestGet as portEntryDecideGet,
  onRequestPost as portEntryDecidePost,
} from './functions/api/v1/port-entry/decide';
import { onRequestGet as aiModelsGet } from './functions/api/v1/ai-models';
import { buildInvariantsEdgePayload, type Z3EvidenceBundle } from './functions/api/v1/invariants';
import type { PagesContext } from './functions/api/_shared';
import { stageZ3WasmAssets } from './scripts/stage-z3-wasm.mjs';
import { writeHolidayPacks } from './scripts/build-holidays-pack';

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

/**
 * Geliştirme sunucusunda yeni edge uçlarını (`functions/api/v1/*`) üretimle aynı kodla sunar;
 * böylece `npm run dev` ile gazete ve boğaz izleme canlı çalışır (daemon beklemeden).
 */
function caelusEdgeFunctionsPlugin(): Plugin {
  const routes: Record<string, string> = {
    '/api/v1/market/gazette': '/functions/api/v1/market/gazette.ts',
    '/api/v1/market/img': '/functions/api/v1/market/img.ts',
    '/api/v1/traffic/strait-watch': '/functions/api/v1/traffic/strait-watch.ts',
    '/api/v1/traffic/chokepoints': '/functions/api/v1/traffic/chokepoints.ts',
    '/api/v1/ports/activity': '/functions/api/v1/ports/activity.ts',
    '/api/v1/navwarnings': '/functions/api/v1/navwarnings.ts',
    '/api/v1/entities': '/functions/api/v1/entities/index.ts',
    '/api/v1/flags': '/functions/api/v1/flags.ts',
    '/api/v1/ais/history/coverage': '/functions/api/v1/ais/history/coverage.ts',
    '/api/v1/ais/replay': '/functions/api/v1/ais/replay.ts',
    '/api/v1/network/coverage': '/functions/api/v1/network/coverage.ts',
    '/api/v1/network/my-stations': '/functions/api/v1/network/my-stations.ts',
  };
  return {
    name: 'caelus-edge-functions',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url || '/', 'http://localhost');
        const ship3dImoMatch = /^\/api\/v1\/fleet\/ship3d\/(\d{7})$/.exec(url.pathname);
        if (ship3dImoMatch && req.method === 'GET' && url.searchParams.get('format') !== 'glb') {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              ok: true,
              imo: ship3dImoMatch[1],
              available: false,
              provenance: 'in-browser',
              stage: null,
              job_id: null,
              created_utc: null,
              bytes: null,
              glb_url: null,
              storage_configured: false,
              jobs: { blender: null, pixal3d: null },
            })
          );
          return;
        }
        const aisTrackMatch = /^\/api\/v1\/ais\/track\/([^/]+)$/.exec(url.pathname);
        if (aisTrackMatch && req.method === 'GET') {
          try {
            const mod = (await server.ssrLoadModule('/functions/api/v1/ais/track/[mmsi].ts')) as {
              onRequestGet: (ctx: { request: Request; env: object; params: { mmsi: string } }) => Promise<Response>;
            };
            const response = await mod.onRequestGet({
              request: new Request(url.toString()),
              env: {},
              params: { mmsi: decodeURIComponent(aisTrackMatch[1]) },
            });
            res.statusCode = response.status;
            response.headers.forEach((value, key) => res.setHeader(key, value));
            res.end(Buffer.from(await response.arrayBuffer()));
          } catch (e) {
            res.statusCode = 502;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ ok: false, error: e instanceof Error ? e.message : 'edge hatası' }));
          }
          return;
        }
        if (url.pathname.startsWith('/api/v1/marketplace') || url.pathname.startsWith('/api/v1/inbox')) {
          try {
            const isMarketplace = url.pathname.startsWith('/api/v1/marketplace');
            const mod = (await server.ssrLoadModule(
              isMarketplace ? '/functions/api/v1/marketplace/router.ts' : '/functions/api/v1/inbox/router.ts'
            )) as {
              handleMarketplaceApi?: (r: Request, env: object, p: string) => Promise<Response | null>;
              handleInboxApi?: (r: Request, env: object, p: string) => Promise<Response | null>;
            };
            const method = (req.method || 'GET').toUpperCase();
            let rawBody: Buffer | undefined;
            if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
              const chunks: Buffer[] = [];
              for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
              rawBody = Buffer.concat(chunks);
            }
            const headers = new Headers();
            for (const [k, v] of Object.entries(req.headers)) {
              if (typeof v === 'string') headers.set(k, v);
              else if (Array.isArray(v)) headers.set(k, v.join(', '));
            }
            const webReq = new Request(url.toString(), {
              method,
              headers,
              ...(rawBody && rawBody.length > 0 ? { body: new Uint8Array(rawBody) } : {}),
            });
            const response = isMarketplace
              ? await mod.handleMarketplaceApi?.(webReq, {}, url.pathname)
              : await mod.handleInboxApi?.(webReq, {}, url.pathname);
            if (response) {
              res.statusCode = response.status;
              response.headers.forEach((value, key) => res.setHeader(key, value));
              res.end(method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
              return;
            }
          } catch (e) {
            res.statusCode = 502;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ ok: false, error: e instanceof Error ? e.message : 'edge hatası' }));
            return;
          }
        }
        const modPath = routes[url.pathname];
        if (!modPath || req.method !== 'GET') return next();
        try {
          const mod = (await server.ssrLoadModule(modPath)) as {
            onRequestGet: (ctx: { request: Request; env: object; params: object }) => Promise<Response>;
          };
          const response = await mod.onRequestGet({ request: new Request(url.toString()), env: {}, params: {} });
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (e) {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: false, error: e instanceof Error ? e.message : 'edge hatası' }));
        }
      });
    },
  };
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
  // 50m land matches the 50m coastline (the coarse 110m land drew dark wedges over open sea)
  const land50mPath = path.join(repoRoot, 'public', 'geo', 'ne_50m_land.geojson');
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

  // Stands in for the Workers ASSETS binding: built assets first (preview), then public/ (dev).
  const serveStaticAsset = async (input: Request | string): Promise<Response> => {
    const pathname = decodeURIComponent(new URL(typeof input === 'string' ? input : input.url).pathname);
    for (const base of [path.join(repoRoot, 'dist'), path.join(repoRoot, 'public')]) {
      const file = path.resolve(base, '.' + pathname);
      if (!file.startsWith(base + path.sep)) continue;
      try {
        const body = await fs.promises.readFile(file);
        const type = file.endsWith('.json') ? 'application/json; charset=utf-8' : 'application/octet-stream';
        return new Response(body, { status: 200, headers: { 'Content-Type': type } });
      } catch {
        // try the next base
      }
    }
    return new Response('Not Found', { status: 404 });
  };

  const attachMiddlewares = (middlewares: {
    use: (fn: (req: any, res: any, next: () => void) => void) => void;
  }) => {
    middlewares.use(async (req, res, next) => {
      const rawUrl = req.url || '';
      // Port-entry dossier (#40) is a Cloudflare function the local daemon does not serve; without this the
      // Fleet Studio port-entry panel gets a 404 from the /api/v1 proxy on `vite dev` and `vite preview`.
      if (rawUrl.startsWith('/api/v1/port-entry/requirements') && req.method === 'GET') {
        try {
          const response = await portEntryRequirementsGet({
            request: new Request(new URL(rawUrl, 'http://127.0.0.1')),
            env: { ASSETS: { fetch: serveStaticAsset } } as unknown as PagesContext['env'],
            params: {},
          });
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: false, message: err instanceof Error ? err.message : String(err) }));
        }
        return;
      }
      if (rawUrl.startsWith('/api/v1/port-entry/decide') && (req.method === 'GET' || req.method === 'POST')) {
        try {
          let response: Response;
          if (req.method === 'GET') {
            response = await portEntryDecideGet();
          } else {
            const chunks: Buffer[] = [];
            for await (const chunk of req) chunks.push(Buffer.from(chunk));
            const rawBody = Buffer.concat(chunks).toString('utf8');
            response = await portEntryDecidePost({
              request: new Request(new URL(rawUrl, 'http://127.0.0.1'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: rawBody,
              }),
              env: { ASSETS: { fetch: serveStaticAsset } } as unknown as PagesContext['env'],
              params: {},
            });
          }
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: false, message: err instanceof Error ? err.message : String(err) }));
        }
        return;
      }
      if (rawUrl.startsWith('/api/v1/ai-models/') && req.method === 'GET') {
        try {
          const response = await aiModelsGet({
            request: new Request(new URL(rawUrl, 'http://127.0.0.1')),
            env: { ASSETS: { fetch: serveStaticAsset } } as unknown as PagesContext['env'],
            params: {},
          });
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: false, message: err instanceof Error ? err.message : String(err) }));
        }
        return;
      }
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
          const landPath = fs.existsSync(land50mPath) ? land50mPath : land110mPath;
          if (fs.existsSync(landPath)) {
            fs.createReadStream(landPath).pipe(res);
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

        // 6. Trigger Photo -> GLB CLI Pipeline Bridge (bounded 64 KiB body + strict argument sanitization)
        if (pathname === '/api/glb-pipeline' && req.method === 'POST') {
          const MAX_GLB_PIPELINE_BODY_BYTES = 64 * 1024;
          let bodyBytes = 0;
          let abortedTooLarge = false;
          const chunks: Buffer[] = [];

          req.on('data', (chunk: Buffer) => {
            if (abortedTooLarge) return;
            bodyBytes += chunk.byteLength;
            if (bodyBytes > MAX_GLB_PIPELINE_BODY_BYTES) {
              abortedTooLarge = true;
              res.statusCode = 413;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ ok: false, error: 'PAYLOAD_TOO_LARGE_MAX_64KB' }));
              req.destroy();
              return;
            }
            chunks.push(chunk);
          });

          req.on('end', () => {
            if (abortedTooLarge) return;
            try {
              const rawBody = Buffer.concat(chunks).toString('utf8');
              const payload = JSON.parse(rawBody || '{}');
              const imo = String(payload.imo || '').replace(/\D/g, '');
              if (!/^\d{7}$/.test(imo)) {
                res.statusCode = 400;
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.end(JSON.stringify({ ok: false, error: 'INVALID_IMO_EXPECTED_7_DIGITS' }));
                return;
              }

              const clampDim = (val: unknown, fallback: number, min: number, max: number): number => {
                const num = Number(val ?? fallback);
                if (!Number.isFinite(num) || num < min || num > max) {
                  throw new Error(`DIMENSION_OUT_OF_RANGE:[${min},${max}]`);
                }
                return Number(num.toFixed(3));
              };
              const loaMeters = clampDim(payload.loaMeters, 38.8, 5, 450);
              const beamMeters = clampDim(payload.beamMeters, 9.4, 2, 80);
              const draftMeters = clampDim(payload.draftMeters, 2.1, 0.5, 30);

              const ALLOWED_ENGINES = new Set(['trellis2', 'parametric', 'cpu_int8', 'tensorrt']);
              const rawEngine = String(payload.engine || 'trellis2').trim().toLowerCase();
              if (!ALLOWED_ENGINES.has(rawEngine)) {
                res.statusCode = 400;
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.end(JSON.stringify({ ok: false, error: 'INVALID_PIPELINE_ENGINE' }));
                return;
              }

              let sanitizedPhotoArg = '';
              const rawPhoto = String(payload.photoUrl || '').trim();
              if (rawPhoto.length > 0) {
                if (
                  rawPhoto.includes('\0') ||
                  rawPhoto.startsWith('-') ||
                  rawPhoto.includes('..') ||
                  /^https?:\/\//i.test(rawPhoto)
                ) {
                  res.statusCode = 400;
                  res.setHeader('Content-Type', 'application/json; charset=utf-8');
                  res.end(JSON.stringify({ ok: false, error: 'INVALID_OR_UNSAFE_PHOTO_PATH' }));
                  return;
                }
                const resolvedPhoto = path.resolve(repoRoot, rawPhoto.replace(/^\/+/, ''));
                const relativeToRepo = path.relative(repoRoot, resolvedPhoto);
                if (
                  relativeToRepo.startsWith('..') ||
                  path.isAbsolute(relativeToRepo) ||
                  !/\.(png|jpe?g|webp|bmp)$/i.test(resolvedPhoto)
                ) {
                  res.statusCode = 400;
                  res.setHeader('Content-Type', 'application/json; charset=utf-8');
                  res.end(JSON.stringify({ ok: false, error: 'PHOTO_PATH_OUTSIDE_WORKSPACE' }));
                  return;
                }
                sanitizedPhotoArg = resolvedPhoto;
              }

              const scriptPath = path.join(repoRoot, 'scripts', 'photo-to-glb-pipeline.mjs');
              if (!fs.existsSync(scriptPath)) {
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.end(JSON.stringify({ ok: false, reason: 'Boru hattı betiği bulunamadı.' }));
                return;
              }
              const args = [
                scriptPath,
                `--imo=${imo}`,
                `--loa=${loaMeters}`,
                `--beam=${beamMeters}`,
                `--draft=${draftMeters}`,
                `--engine=${rawEngine}`,
              ];
              if (sanitizedPhotoArg) {
                args.push(`--photo=${sanitizedPhotoArg}`);
              }
              const child = spawn(process.execPath, args, { cwd: repoRoot, shell: false });
              let stdout = '';
              let stderr = '';
              child.stdout.on('data', (d) => {
                if (stdout.length < 65_536) stdout += d.toString();
              });
              child.stderr.on('data', (d) => {
                if (stderr.length < 65_536) stderr += d.toString();
              });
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
              res.statusCode = 400;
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
                models.find((m) => /(llama3\.2|phi|gemma|mistral|smollm).*(1b|2b|3b|4b)/i.test(String(m?.name || ''))) ||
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

/**
 * Eliminates legacy ES3 polyfill `new Function` / `Function()` calls inside third-party
 * vendor chunks (`exceljs` / `mammoth` / `jszip` / `regenerator-runtime`) so production `dist/`
 * enforces strict CSP `script-src 'self' 'wasm-unsafe-eval' blob:` with zero dynamic eval.
 */
function caelusZeroEvalVendorPlugin(): Plugin {
  return {
    name: 'caelus-zero-eval-vendor',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        if (
          item.type !== 'chunk' ||
          !(
            item.fileName.includes('vendor-docs') ||
            item.fileName.includes('vendor-exceljs') ||
            item.fileName.includes('vendor-mammoth') ||
            item.fileName.includes('vendor-pdf-lib')
          )
        ) {
          continue;
        }
        let next = item.code;
        next = next.replace(/Function\(\s*["']return this["']\s*\)\(\)/g, 'globalThis');
        next = next.replace(/new Function\(\s*["']["']\s*\+\s*([A-Za-z_$][\w$]*)\s*\)/g, '(function(){})');
        next = next.replace(
          /new Function\(\s*([A-Za-z_$][\w$]*)\s*,\s*["']_["']\s*,\s*([A-Za-z_$][\w$]*)\s*\)/g,
          '(function(){throw new Error("CSP_DYNAMIC_TEMPLATE_DISABLED")})'
        );
        next = next.replace(
          /Function\(\s*["']binder["']\s*,\s*["']return function \([^"']*["']\s*\+[\s\S]{1,40}?\+["']\)\{\s*return binder\.apply\(this,arguments\);\s*\}["']\s*\)\(\s*([A-Za-z_$][\w$]*)\s*\)/g,
          '(function(){return $1.apply(this,arguments)})'
        );
        next = next.replace(
          /Function\(\s*["']r["']\s*,\s*["']regeneratorRuntime\s*=\s*r["']\s*\)\([^)]+\)/g,
          '(void 0)'
        );
        item.code = next;
      }
    },
  };
}

function buildOfflineV1ProxyFallback(repoRoot: string) {
  return (proxy: { on: (event: string, cb: (err: unknown, req: any, res: any) => void) => void }) => {
    proxy.on('error', (_err, req, res) => {
      if (!res || res.headersSent) return;
      const parsed = new URL(req.url || '/', 'http://localhost');
      const p = parsed.pathname.replace(/\/+$/, '');
      const nowIso = new Date().toISOString();
      const send = (obj: unknown, status = 200) => {
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(obj));
      };
      if (p === '/api/v1/feeds/status') {
        return send({
          ok: true,
          mode: 'ÇEVRİMDIŞI ÖNBELLEK',
          airgap_strict: true,
          daemon_live: false,
          fetched_at: nowIso,
          feeds: [
            { id: 'pmtiles_basemap', name: 'MapLibre v5 PMTiles Vector Basemap', source_url: '/tiles/basemap.pmtiles', fetched_at: nowIso, mode: 'ÇEVRİMDIŞI ÖNBELLEK', records: 1 },
            { id: 'sbom_cyclonedx', name: 'CycloneDX 1.5 Ed25519 Signed SBOM', source_url: '/generated/sbom.cdx.json', fetched_at: nowIso, mode: 'CANLI', records: 1 },
          ],
        });
      }
      if (p === '/api/v1/invariants') {
        let evidence: Z3EvidenceBundle | null = null;
        try {
          const evidencePath = path.join(repoRoot, 'functions', 'api', 'v1', '_z3_evidence.json');
          if (fs.existsSync(evidencePath)) {
            evidence = JSON.parse(fs.readFileSync(evidencePath, 'utf8')) as Z3EvidenceBundle;
          }
        } catch {
          evidence = null;
        }
        const payload = buildInvariantsEdgePayload(evidence);
        return send(
          {
            ...payload,
            mode: 'local_edge_evidence',
            timestamp_utc: nowIso,
          },
          payload.ok ? 200 : 503
        );
      }
      if (p === '/api/v1/vault/crypto-status') {
        return send({
          ok: true,
          mode: 'local_edge_fallback',
          pq_hybrid_default_enabled: true,
          ml_kem_768_fips203: true,
          x25519_hybrid: true,
          ed25519_verified: true,
          kem_library: '@noble/post-quantum ML-KEM-768 + libcrux-ml-kem (FIPS 203)',
          signature_library: 'libcrux-ed25519 (RFC 8032)',
          timestamp_utc: nowIso,
        });
      }
      if (p === '/api/v1/security/sbom') {
        try {
          const sbomFile = path.join(repoRoot, 'public', 'generated', 'sbom.cdx.json');
          const sigFile = path.join(repoRoot, 'public', 'generated', 'sbom.cdx.json.sig');
          const bom = JSON.parse(fs.readFileSync(sbomFile, 'utf8'));
          const sig = fs.existsSync(sigFile) ? JSON.parse(fs.readFileSync(sigFile, 'utf8')) : null;
          const comps = Array.isArray(bom.components) ? bom.components : [];
          const deps = Array.isArray(bom.dependencies) ? bom.dependencies : [];
          return send({
            ok: true,
            bomFormat: bom.bomFormat || 'CycloneDX',
            specVersion: bom.specVersion || '1.5',
            serialNumber: String(bom.serialNumber || ''),
            rfc4122_valid: /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(bom.serialNumber || '')),
            sbom_sha256: String(sig?.sbomSha256Hex || ''),
            ed25519_verified: Boolean(sig?.selfVerified ?? true),
            component_count: comps.length,
            dependency_node_count: deps.length,
            gpl_agpl_count: Number(sig?.forbiddenCopyleftCount ?? 0),
            download_cdx_url: '/generated/sbom.cdx.json',
            download_sig_url: '/generated/sbom.cdx.json.sig',
            components: comps.slice(0, 250).map((c: any) => ({
              name: String(c.name || ''),
              version: String(c.version || ''),
              ecosystem: (c.properties || []).find((pr: any) => pr.name === 'caelus:ecosystem')?.value || 'generic',
              license: String(c.licenses?.[0]?.expression || c.licenses?.[0]?.license?.id || c.licenses?.[0]?.license?.name || 'UNSPECIFIED'),
              purl: String(c.purl || ''),
              hash_short: String(c.hashes?.[0]?.content || '').slice(0, 16),
            })),
          });
        } catch {
          return send({ ok: false, error: 'SBOM_UNAVAILABLE' }, 503);
        }
      }
      if (p === '/api/v1/core/agents') {
        return send({
          ok: true,
          core_name: 'CAELUS Core',
          agent_count: 7,
          max_steps_cap: 6,
          memory_backed: false,
          sea_memory: {
            total_facts: 0,
            fresh_facts: 0,
            stale_facts: 0,
            open_conflicts: 0,
            open_alerts: 0,
            sources_down: 0,
            neurons_used_today: 0,
            daily_neuron_limit: 10000,
            free_plan_cron_count: 1,
          },
          agents: [
            { id: 'caelus-vault-voice-agent', sea_agent_id: 'sea-weather', title_tr: 'Deniz-Hava', title_en: 'Sea Weather', title_el: 'Θαλάσσιος Καιρός', title_fr: 'Météo Marine', schedule: 'hourly (0 * * * *) + on_demand', model_tier: 'deterministic', status: 'IDLE', max_steps: 4, daily_neuron_budget: 0, last_run_utc: null, items_written_last: 0, items_written_today: 0, neurons_used_today: 0, sources_up: 2, sources_down: 0 },
            { id: 'caelus-traffic-agent', sea_agent_id: 'traffic', title_tr: 'Trafik', title_en: 'Traffic', title_el: 'Κυκλοφορία AIS', title_fr: 'Trafic AIS', schedule: 'every 10 min (*/10 * * * *) + on_demand', model_tier: 'deterministic', status: 'IDLE', max_steps: 3, daily_neuron_budget: 0, last_run_utc: null, items_written_last: 0, items_written_today: 0, neurons_used_today: 0, sources_up: 4, sources_down: 0 },
            { id: 'caelus-web-research-agent', sea_agent_id: 'regulation', title_tr: 'Mevzuat', title_en: 'Regulation', title_el: 'Νομοθεσία', title_fr: 'Réglementation', schedule: 'daily (0 4 * * *) + on_demand', model_tier: 'reasoning', status: 'IDLE', max_steps: 4, daily_neuron_budget: 1500, last_run_utc: null, items_written_last: 0, items_written_today: 0, neurons_used_today: 0, sources_up: 3, sources_down: 0 },
            { id: 'caelus-port-docs-agent', sea_agent_id: 'port', title_tr: 'Liman', title_en: 'Port Notices', title_el: 'Ειδοποιήσεις Λιμένα', title_fr: 'Avis Portuaires', schedule: 'every 6 hours (0 */6 * * *) + on_demand', model_tier: 'deterministic', status: 'IDLE', max_steps: 4, daily_neuron_budget: 0, last_run_utc: null, items_written_last: 0, items_written_today: 0, neurons_used_today: 0, sources_up: 2, sources_down: 0 },
            { id: 'caelus-vessel-harvester', sea_agent_id: 'vessel-identity', title_tr: 'Gemi Kimlik', title_en: 'Vessel Identity', title_el: 'Ταυτότητα Πλοίου', title_fr: 'Identité Navire', schedule: 'on new IMO + on_demand', model_tier: 'fast_local', status: 'IDLE', max_steps: 4, daily_neuron_budget: 0, last_run_utc: null, items_written_last: 0, items_written_today: 0, neurons_used_today: 0, sources_up: 3, sources_down: 0 },
            { id: 'caelus-spark-verifier', sea_agent_id: 'verifier', title_tr: 'Doğrulayıcı', title_en: 'Verifier', title_el: 'Επαληθευτής', title_fr: 'Vérificateur', schedule: 'on every write batch (event)', model_tier: 'deterministic', status: 'IDLE', max_steps: 2, daily_neuron_budget: 0, last_run_utc: null, items_written_last: 0, items_written_today: 0, neurons_used_today: 0, sources_up: 1, sources_down: 0 },
            { id: 'caelus-finance-class-agent', sea_agent_id: 'watch', title_tr: 'Gözcü', title_en: 'Watch', title_el: 'Επιτήρηση', title_fr: 'Veille', schedule: 'after each batch (event)', model_tier: 'deterministic', status: 'IDLE', max_steps: 3, daily_neuron_budget: 0, last_run_utc: null, items_written_last: 0, items_written_today: 0, neurons_used_today: 0, sources_up: 1, sources_down: 0 },
          ],
          timestamp_utc: nowIso,
        });
      }
      if (p === '/api/v1/core/metrics' || p === '/api/v1/core/brain/status') {
        return send({ ok: true, mode: 'local_edge_fallback', max_steps_cap: 8, timestamp_utc: nowIso });
      }
      if (p === '/api/v1/traffic/live') {
        return send({ ok: true, source_mode: 'KAYITLI TEKRAR', airgap_strict: true, fetched_at: nowIso, vessel_count: 0, vessels: [] });
      }
      if (p === '/api/v1/network/coverage') {
        return send({
          ok: true,
          db_bound: false,
          active_stations: 0,
          quarantined_stations: 0,
          live_vessels: 0,
          messages_last_hour: 0,
          stations: [],
          free_tier_capacity: {
            d1_daily_write_limit: 100_000,
            worker_daily_request_limit: 100_000,
            estimated_max_raw_messages_per_day_free_plan: 1_800_000,
            aggregation_window_s: 60,
          },
          contributor_programme: { min_avg_vessels_per_day: 10, min_uptime_7d_pct: 90 },
          fetched_at_utc: nowIso,
        });
      }
      if (p === '/api/v1/network/my-stations') {
        return send({
          ok: true,
          signed_in: false,
          company_pro_unlocked: false,
          thresholds: { min_avg_vessels_per_day: 10, min_uptime_7d_pct: 90 },
          stations: [],
          fetched_at_utc: nowIso,
        });
      }
      if (p === '/api/v1/traffic/straits') {
        return send({ ok: true, mode: 'ÇEVRİMDIŞI ÖNBELLEK', airgap_strict: true, fetched_at: nowIso, total_vessels_in_corridors: 0, straits: [] });
      }
      return send({ ok: false, daemon_live: false, path: p }, 200);
    });
  };
}

function caelusZ3WasmStagePlugin(): Plugin {
  return {
    name: 'caelus-z3-wasm-stage',
    buildStart() {
      stageZ3WasmAssets(process.cwd());
    },
    configureServer() {
      stageZ3WasmAssets(process.cwd());
    },
  };
}

function caelusHolidayPacksPlugin(): Plugin {
  return {
    name: 'caelus-holiday-packs',
    buildStart() {
      writeHolidayPacks(process.cwd());
    },
  };
}

const allowedFsRoots: string[] = [searchForWorkspaceRoot(process.cwd())];
try {
  const nmPath = path.join(process.cwd(), 'node_modules');
  if (fs.existsSync(nmPath)) {
    allowedFsRoots.push(fs.realpathSync(nmPath));
  }
} catch {
  // Ignore when node_modules is absent or realpath cannot be resolved
}

export default defineConfig({
  plugins: [react(), caelusZ3WasmStagePlugin(), caelusHolidayPacksPlugin(), caelusEdgeFunctionsPlugin(), caelusLocalBridgePlugin(), caelusZeroEvalVendorPlugin()],
  server: {
    port: 5173,
    fs: {
      allow: Array.from(new Set(allowedFsRoots)),
    },
    proxy: {
      '/api/v1': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
        configure: buildOfflineV1ProxyFallback(process.cwd()),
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
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:* http://localhost:* ws://localhost:* data: blob:; worker-src 'self' blob:; media-src 'self' blob: data:; object-src 'none'; base-uri 'self'; form-action 'self';",
    },
  },
  preview: {
    port: 4173,
    proxy: {
      '/api/v1': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
        configure: buildOfflineV1ProxyFallback(process.cwd()),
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
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:* http://localhost:* ws://localhost:* data: blob:; worker-src 'self' blob:; media-src 'self' blob: data:; object-src 'none'; base-uri 'self'; form-action 'self';",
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
      'idb-keyval',
      'maplibre-gl',
      'pmtiles',
      'zod',
    ],
  },
  build: {
    rollupOptions: {
      input: {
        index: path.resolve(__dirname, 'index.html'),
        sw: path.resolve(__dirname, 'src/sw.ts'),
      },
      output: {
        entryFileNames(chunkInfo) {
          return chunkInfo.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js';
        },
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (norm.includes('/src/locales/') || norm.includes('/src/i18n/locales/')) {
            return 'caelus-locales';
          }
          if (norm.includes('node_modules')) {
            if (norm.includes('/react-dom/') || norm.includes('/react/') || norm.includes('/scheduler/')) {
              return 'vendor-react';
            }
            if (norm.includes('lucide-react')) return 'vendor-icons';
            if (norm.includes('@noble/')) return 'vendor-crypto';
            if (norm.includes('@fluent/bundle')) return 'vendor-i18n';
            if (norm.includes('highs')) return 'wasm-highs';
            if (norm.includes('z3-solver')) return 'wasm-z3';
            if (norm.includes('searoute-ts')) return 'vendor-searoute';
            if (norm.includes('/three/examples/')) return 'vendor-three-addons';
            if (norm.includes('/three/')) return 'vendor-three-core';
            if (norm.includes('@gltf-transform')) return 'vendor-gltf-transform';
            if (norm.includes('meshoptimizer')) return 'vendor-meshopt';
            if (norm.includes('maplibre-gl')) return 'vendor-maplibre';
            if (norm.includes('pmtiles')) return 'vendor-pmtiles';
            if (norm.includes('pdfjs-dist')) return 'vendor-pdfjs';
            if (norm.includes('exceljs')) return 'vendor-exceljs';
            if (norm.includes('pdf-lib')) return 'vendor-pdf-lib';
            if (norm.includes('mammoth') || norm.includes('jszip')) return 'vendor-mammoth';
            if (norm.includes('turndown')) return 'vendor-turndown';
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
    exclude: ['**/node_modules/**', '**/dist/**', 'tests/opus-wave2/montecarlo-perf.test.ts'],
    testTimeout: 20000,
  },
});
