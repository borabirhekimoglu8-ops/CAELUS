#!/usr/bin/env node
/**
 * CAELUS OS — Cloudflare Pages Static Preview Server (`dist/` + `_headers` + `_redirects`)
 *
 * Serves `dist/` with exact Cloudflare Pages `_headers` (CSP, COOP, COEP, CORP, Cache-Control)
 * and `_redirects` (`/* /index.html 200` SPA fallback) semantics so Playwright E2E tests catch
 * any CSP, Worker/WASM/KTX2 `EvalError`, or COEP/CORP asset regression before deployment.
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

/**
 * Converts a Cloudflare Pages `_headers` / `_redirects` path pattern (e.g. `/*`, `/assets/*`, `/*.wasm`)
 * into a RegExp matching URL pathnames.
 */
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
  const candidate = path.resolve(rootDir, '.' + (normalized.startsWith(path.sep) || normalized.startsWith('/') ? normalized : '/' + normalized));
  const rel = path.relative(rootDir, candidate);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  return candidate;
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

  const server = http.createServer((req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://${host}:${port}`);
      const pathname = reqUrl.pathname;

      // Block direct access to Cloudflare meta files `_headers` & `_redirects` (matches Cloudflare Pages behavior)
      if (pathname === '/_headers' || pathname === '/_redirects') {
        res.statusCode = 404;
        res.end('Not Found');
        return;
      }

      // Apply matching Cloudflare `_headers` rules in declaration order
      for (const rule of headerRules) {
        if (rule.regex.test(pathname)) {
          for (const [hName, hVal] of rule.headers) {
            res.setHeader(hName, hVal);
          }
        }
      }

      let filePath = safeResolveUnderRoot(distDir, pathname);
      if (filePath && fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }

      let statusCode = 200;
      if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        // Evaluate Cloudflare `_redirects` rules (e.g. `/* /index.html 200`)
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

      const stat = fs.statSync(filePath);
      res.setHeader('Content-Type', resolveMimeType(filePath));
      res.setHeader('Accept-Ranges', 'bytes');

      const rangeHeader = req.headers.range;
      if (rangeHeader && statusCode === 200) {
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
        }
      }

      res.statusCode = statusCode;
      res.setHeader('Content-Length', String(stat.size));
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(filePath).pipe(res);
    } catch {
      res.statusCode = 500;
      res.end('Internal Server Error');
    }
  });

  server.listen(port, host, () => {
    process.stdout.write(
      `[serve-cloudflare-pages] Serving ${distDir} on http://${host}:${port} (_headers=${headerRules.length} rules, _redirects=${redirectRules.length} rules)\n`
    );
  });
}

const isDirectCli =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectCli) {
  startServer();
}
