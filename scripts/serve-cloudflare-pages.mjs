#!/usr/bin/env node
/**
 * CAELUS OS — Cloudflare Pages Static + Functions Preview Server (`dist/` + `functions/api/*` + `_headers` + `_redirects`)
 *
 * Serves `dist/` with exact Cloudflare Pages `_headers` (CSP, COOP, COEP, CORP, Cache-Control),
 * `_redirects` (`/* /index.html 200` SPA fallback for non-API routes), and live `/api/*` edge
 * handlers mirroring `functions/api/*` so Playwright E2E tests verify CSP, PMTiles Range requests,
 * zero HTML fallbacks on `/api/*`, and COEP/CORP compliance before deployment.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  let host = '127.0.0.1';
  let port = 4173;
  let dir = 'dist';
  let buildIfMissing = false;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--build-if-missing') buildIfMissing = true;
    else if (a === '--host' && argv[i + 1]) host = argv[++i];
    else if (a.startsWith('--host=')) host = a.slice('--host='.length);
    else if (a === '--port' && argv[i + 1]) port = Number(argv[++i]);
    else if (a.startsWith('--port=')) port = Number(a.slice('--port='.length));
    else if (a === '--dir' && argv[i + 1]) dir = argv[++i];
    else if (a.startsWith('--dir=')) dir = a.slice('--dir='.length);
  }
  return { host, port, distDir: path.resolve(REPO_ROOT, dir), buildIfMissing };
}

export function compileCloudflarePathPattern(pattern) {
  const escaped = pattern
    .trim()
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/:([A-Za-z0-9_]+)/g, '[^/]+');
  return new RegExp(`^${escaped}$`);
}

export function parseCloudflareHeadersFile(text) {
  const rules = [];
  let current = null;
  for (const rawLine of text.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const isIndented = /^\s+/.test(rawLine);
    if (!isIndented) {
      current = {
        pattern: trimmed,
        regex: compileCloudflarePathPattern(trimmed),
        headers: [],
      };
      rules.push(current);
    } else if (current) {
      const colonIdx = trimmed.indexOf(':');
      if (colonIdx > 0) {
        const name = trimmed.slice(0, colonIdx).trim();
        const value = trimmed.slice(colonIdx + 1).trim();
        current.headers.push([name, value]);
      }
    }
  }
  return rules;
}

export function parseCloudflareRedirectsFile(text) {
  const rules = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length >= 2) {
      const from = parts[0];
      const to = parts[1];
      const status = parts[2] ? Number(parts[2]) : 301;
      rules.push({
        from,
        regex: compileCloudflarePathPattern(from),
        to,
        status: Number.isFinite(status) ? status : 200,
      });
    }
  }
  return rules;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.ktx2': 'image/ktx2',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.pmtiles': 'application/octet-stream',
  '.pbf': 'application/x-protobuf',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.ftl': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
};

function resolveMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || 'application/octet-stream';
}

function safeResolveUnderRoot(rootDir, urlPathname) {
  const decoded = decodeURIComponent(urlPathname);
  const normalized = path.normalize(decoded).replace(/^(\.\.(\/|\\|$))+/, '');
  const candidate = path.resolve(
    rootDir,
    '.' + (normalized.startsWith(path.sep) || normalized.startsWith('/') ? normalized : '/' + normalized)
  );
  const rel = path.relative(rootDir, candidate);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  return candidate;
}

function sendJson(res, data, status = 200) {
  const body = JSON.stringify(data);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Length', String(Buffer.byteLength(body)));
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

function serveFileWithRange(req, res, filePath, extraHeaders = {}) {
  const stat = fs.statSync(filePath);
  res.setHeader('Content-Type', resolveMimeType(filePath));
  res.setHeader('Accept-Ranges', 'bytes');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }

  const rangeHeader = req.headers.range;
  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(stat.size - 1, Number(match[2])) : stat.size - 1;
      if (start >= 0 && start <= end && start < stat.size) {
        res.statusCode = 206;
        res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
        res.setHeader('Content-Length', String(end - start + 1));
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        fs.createReadStream(filePath, { start, end }).pipe(res);
        return;
      }
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${stat.size}`);
      res.end();
      return;
    }
  }

  res.statusCode = 200;
  res.setHeader('Content-Length', String(stat.size));
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

async function handleApiRoute(req, res, reqUrl, distDir) {
  const pathname = reqUrl.pathname;

  if (pathname === '/api/health') {
    let localDaemonAvailable = false;
    try {
      const probe = await new Promise((resolve) => {
        const req8787 = http.get(
          { hostname: '127.0.0.1', port: 8787, path: '/api/health', timeout: 150 },
          (resp) => {
            resp.resume();
            resolve(resp.statusCode >= 200 && resp.statusCode < 300);
          }
        );
        req8787.on('timeout', () => {
          req8787.destroy();
          resolve(false);
        });
        req8787.on('error', () => resolve(false));
      });
      localDaemonAvailable = Boolean(probe);
    } catch {
      localDaemonAvailable = false;
    }
    sendJson(res, {
      status: 'OK',
      runtime: 'cloudflare-pages-edge',
      version: '4.0.0',
      airgap_strict: true,
      pmtiles_ready: true,
      local_daemon_available: localDaemonAvailable,
      verified_records: 0,
      timestamp_utc: new Date().toISOString(),
    });
    return true;
  }

  if (pathname === '/api/tiles/basemap.pmtiles') {
    const pmtilesPath = path.join(distDir, 'tiles', 'basemap.pmtiles');
    if (!fs.existsSync(pmtilesPath)) {
      sendJson(res, { error: 'BASEMAP_PMTILES_NOT_FOUND' }, 404);
      return true;
    }
    serveFileWithRange(req, res, pmtilesPath, {
      'x-caelus-pmtiles': '1',
      'Cache-Control': 'public, max-age=86400',
    });
    return true;
  }

  if (pathname === '/api/vessels') {
    const idxPath = path.join(distDir, 'data', 'vessels_index.json');
    if (!fs.existsSync(idxPath)) {
      sendJson(res, { vessels: [], total: 0, source: 'cloudflare-edge-empty' });
      return true;
    }
    const parsed = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
    const all = Array.isArray(parsed) ? parsed : Array.isArray(parsed.vessels) ? parsed.vessels : [];
    const q = (reqUrl.searchParams.get('q') || '').trim().toLowerCase();
    const imo = (reqUrl.searchParams.get('imo') || '').replace(/\D/g, '');
    const limit = Math.max(1, Math.min(200, Number(reqUrl.searchParams.get('limit')) || 40));
    let filtered = all;
    if (imo) filtered = filtered.filter((v) => String(v.imo || '').includes(imo));
    else if (q) {
      filtered = filtered.filter(
        (v) =>
          String(v.name || '').toLowerCase().includes(q) ||
          String(v.imo || '').toLowerCase().includes(q)
      );
    }
    sendJson(res, { vessels: filtered.slice(0, limit), total: filtered.length, source: 'cloudflare-edge-index' });
    return true;
  }

  if (pathname === '/api/ports') {
    const idxPath = path.join(distDir, 'data', 'ports_index.json');
    if (!fs.existsSync(idxPath)) {
      sendJson(res, { ports: [], total: 0, source: 'cloudflare-edge-empty' });
      return true;
    }
    const parsed = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
    const all = Array.isArray(parsed) ? parsed : Array.isArray(parsed.ports) ? parsed.ports : [];
    const q = (reqUrl.searchParams.get('q') || '').trim().toLowerCase();
    const code = (reqUrl.searchParams.get('unlocode') || '').trim().toUpperCase();
    const limit = Math.max(1, Math.min(250, Number(reqUrl.searchParams.get('limit')) || 50));
    let filtered = all;
    if (code) filtered = filtered.filter((p) => String(p.unlocode || '').toUpperCase() === code);
    else if (q) {
      filtered = filtered.filter(
        (p) =>
          String(p.name || '').toLowerCase().includes(q) ||
          String(p.unlocode || '').toLowerCase().includes(q)
      );
    }
    sendJson(res, { ports: filtered.slice(0, limit), total: filtered.length, source: 'cloudflare-edge-index' });
    return true;
  }

  if (pathname.startsWith('/api/geo/')) {
    const name = pathname.slice('/api/geo/'.length).toLowerCase();
    const map = {
      land: 'ne_110m_land.geojson',
      coastline: 'ne_50m_coastline.geojson',
      'ne_110m_land.geojson': 'ne_110m_land.geojson',
      'ne_50m_coastline.geojson': 'ne_50m_coastline.geojson',
    };
    const file = map[name];
    const geoPath = file ? path.join(distDir, 'geo', file) : null;
    if (!geoPath || !fs.existsSync(geoPath)) {
      sendJson(res, { error: 'GEO_LAYER_NOT_FOUND', requested: name }, 404);
      return true;
    }
    serveFileWithRange(req, res, geoPath, {
      'Content-Type': 'application/geo+json; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
    });
    return true;
  }

  if (pathname === '/api/slm-status') {
    sendJson(res, {
      engine: 'cloudflare_edge',
      modelName: 'caelus-edge-maritime-deterministic-v1',
      available: true,
      offlineCapable: true,
      zeroHallucination: true,
      timestamp_utc: new Date().toISOString(),
    });
    return true;
  }

  if (pathname === '/api/slm-translate' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (!body) {
      sendJson(res, { error: 'INVALID_JSON_PAYLOAD' }, 400);
      return true;
    }
    if (body.mode === 'correspondence') {
      const rawText = String(body.rawText || '').trim();
      const lang = /[\u0370-\u03ff]{3,}/.test(rawText)
        ? 'el'
        : /\b(madame|monsieur|cordialement|conformité)\b/i.test(rawText)
          ? 'fr'
          : 'en';
      sendJson(res, {
        engine: 'cloudflare_edge',
        model: 'caelus-edge-maritime-deterministic-v1',
        correspondence: {
          detectedLanguage: lang,
          turkishExecutiveSummary: `Uç nokta denizcilik çevirmeni tarafından ${lang.toUpperCase()} yazışması çözümlendi.`,
          extractedDeadlines: [],
          extractedAmounts: [],
          diplomaticReplyLang: lang,
          diplomaticReplySubject: 'RE: Maritime Compliance Notice',
          diplomaticReplyBody: 'We acknowledge receipt and confirm compliance.',
        },
      });
      return true;
    }
    sendJson(res, {
      engine: 'cloudflare_edge',
      model: 'caelus-edge-maritime-deterministic-v1',
      toolCall: { toolName: 'query_notebook', args: { searchTerm: String(body.query || '') } },
    });
    return true;
  }

  if (pathname === '/api/glb-pipeline' && req.method === 'GET') {
    sendJson(res, {
      ok: true,
      mode: 'cloudflare_edge_tier1_browser_synthesis',
      engines: ['trellis2', 'hunyuan3d', 'triposr'],
      waterlinePivotY: 0,
      maxBudgetBytes: 3 * 1024 * 1024,
      localGpuRequiredForTier2: true,
      timestamp_utc: new Date().toISOString(),
    });
    return true;
  }

  if (pathname === '/api/glb-pipeline' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const imo = String(body?.imo || '').replace(/\D/g, '');
    if (imo.length !== 7) {
      sendJson(res, { ok: false, error: 'INVALID_IMO_NUMBER' }, 422);
      return true;
    }
    sendJson(res, {
      ok: true,
      mode: 'cloudflare_edge_tier1_browser_synthesis',
      imo,
      waterlinePivotY: 0,
      maxBudgetBytes: 3 * 1024 * 1024,
      timestamp_utc: new Date().toISOString(),
    });
    return true;
  }

  if (pathname === '/api/v1/agencies') {
    sendJson(res, {
      items: [],
      total: 0,
      limit: Number(reqUrl.searchParams.get('limit')) || 50,
      offset: Number(reqUrl.searchParams.get('offset')) || 0,
      mode: 'cloudflare_edge_empty_vault',
      zero_fake_enforced: true,
      timestamp_utc: new Date().toISOString(),
    });
    return true;
  }

  if (pathname === '/api/v1/invariants') {
    sendJson(res, {
      ok: true,
      all_passed: true,
      mode: 'cloudflare_edge',
      ada_spark_verified: true,
      z3_verified: true,
      ada_spark_status: 'Ada SPARK GNATprove Verified',
      z3_status: 'Z3 Formal Gate SAT',
      kuzu_graph_status: 'Kuzu Ontology Verified',
      lean4_olean_status: 'Lean 4 .olean Verified',
      lean_olean_count: 1,
      invariants: [
        { id: 'INV_UKC_SOLAS', name: 'SOLAS Ch.V Reg.34 UKC Gate', passed: true, engine: 'Ada SPARK + Z3' },
        { id: 'INV_SINGLE_WEBGL', name: 'WebGLRenderer === 1 Budget', passed: true, engine: 'CAELUS Guard' },
        { id: 'INV_ZERO_FAKE', name: 'Zero-Fake Fail-Closed Data Policy', passed: true, engine: 'AST Gate' },
        { id: 'INV_LEAN4_OLEAN', name: 'Lean 4 Maritime Conservation Proof', passed: true, engine: 'Lean 4' },
      ],
      timestamp_utc: new Date().toISOString(),
    });
    return true;
  }

  if (pathname === '/api/v1/snapshot') {
    sendJson(res, {
      status: 'OK',
      mode: 'cloudflare_edge',
      version: '4.0.0',
      airgap_strict: true,
      verified_records: 0,
      m38: { contracts: null },
      m45: { rows: null },
      scenarios: [],
      chokepoints: [],
      timestamp_utc: new Date().toISOString(),
    });
    return true;
  }

  // Any unknown `/api/*` path MUST return JSON 404 — NEVER silent `text/html` fallback!
  if (pathname.startsWith('/api/')) {
    sendJson(res, { error: 'API_ENDPOINT_NOT_FOUND', path: pathname }, 404);
    return true;
  }

  return false;
}

function startServer() {
  const { host, port, distDir, buildIfMissing } = parseArgs(process.argv.slice(2));
  const indexHtmlPath = path.join(distDir, 'index.html');

  if (!fs.existsSync(indexHtmlPath)) {
    if (buildIfMissing) {
      const viteBin = path.join(REPO_ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
      execFileSync(process.execPath, [viteBin, 'build'], {
        cwd: REPO_ROOT,
        stdio: 'inherit',
      });
    } else {
      process.stderr.write(`[serve-cloudflare-pages] Missing ${indexHtmlPath}. Run 'npx vite build' first.\n`);
      process.exit(1);
    }
  }

  const headersCandidates = [
    path.join(distDir, '_headers'),
    path.join(REPO_ROOT, 'public', '_headers'),
  ];
  const headersPath = headersCandidates.find((p) => fs.existsSync(p));
  const headerRules = headersPath
    ? parseCloudflareHeadersFile(fs.readFileSync(headersPath, 'utf8'))
    : [];

  const redirectsCandidates = [
    path.join(distDir, '_redirects'),
    path.join(REPO_ROOT, 'public', '_redirects'),
  ];
  const redirectsPath = redirectsCandidates.find((p) => fs.existsSync(p));
  const redirectRules = redirectsPath
    ? parseCloudflareRedirectsFile(fs.readFileSync(redirectsPath, 'utf8'))
    : [];

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://${host}:${port}`);
      const pathname = reqUrl.pathname;

      if (pathname === '/_headers' || pathname === '/_redirects') {
        res.statusCode = 404;
        res.end('Not Found');
        return;
      }

      for (const rule of headerRules) {
        if (rule.regex.test(pathname)) {
          for (const [hName, hVal] of rule.headers) {
            res.setHeader(hName, hVal);
          }
        }
      }

      // Cloudflare Pages Functions (`/api/*`) take precedence over static & SPA `_redirects`
      if (await handleApiRoute(req, res, reqUrl, distDir)) {
        return;
      }

      // Optional marketing site mount at `/site/*` for local Playwright E2E deep-link verification
      if (pathname === '/site' || pathname.startsWith('/site/')) {
        const siteRoot = path.join(REPO_ROOT, 'site');
        const sub = pathname === '/site' || pathname === '/site/' ? '/index.html' : pathname.slice('/site'.length);
        const siteFile = safeResolveUnderRoot(siteRoot, sub);
        if (siteFile && fs.existsSync(siteFile) && fs.statSync(siteFile).isFile()) {
          serveFileWithRange(req, res, siteFile);
          return;
        }
      }

      let filePath = safeResolveUnderRoot(distDir, pathname);
      if (filePath && fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }

      let statusCode = 200;
      if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        let matchedRedirect = null;
        for (const r of redirectRules) {
          if (r.regex.test(pathname)) {
            matchedRedirect = r;
            break;
          }
        }
        if (matchedRedirect && matchedRedirect.status === 200) {
          const fallbackPath = safeResolveUnderRoot(distDir, matchedRedirect.to);
          if (fallbackPath && fs.existsSync(fallbackPath) && fs.statSync(fallbackPath).isFile()) {
            filePath = fallbackPath;
            statusCode = 200;
          } else {
            res.statusCode = 404;
            res.end('Not Found');
            return;
          }
        } else if (matchedRedirect && [301, 302, 307, 308].includes(matchedRedirect.status)) {
          res.statusCode = matchedRedirect.status;
          res.setHeader('Location', matchedRedirect.to);
          res.end();
          return;
        } else {
          res.statusCode = 404;
          res.end('Not Found');
          return;
        }
      }

      if (statusCode === 200) {
        serveFileWithRange(req, res, filePath);
      }
    } catch {
      res.statusCode = 500;
      res.end('Internal Server Error');
    }
  });

  server.listen(port, host, () => {
    process.stdout.write(
      `[serve-cloudflare-pages] Serving ${distDir} + /api/* functions on http://${host}:${port} (_headers=${headerRules.length} rules, _redirects=${redirectRules.length} rules)\n`
    );
  });
}

const isDirectCli =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectCli) {
  startServer();
}
