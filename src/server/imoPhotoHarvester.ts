/**
 * CAELUS OS — Autonomous Multi-Registry IMO Vessel Photo Harvester & Anti-Junk Gate
 *
 * Resolution priority (strictly non-Wikimedia / non-Wikidata):
 *   1. VesselFinder (`vesselfinder.com` -> `static.vesselfinder.net/ship-photo/<imo>-...`)
 *   2. ShipSpotting (`shipspotting.com/photos/gallery?imo=<imo>`)
 *   3. MarineTraffic (`photos.marinetraffic.com/ais/showphoto.aspx?imo=<imo>`)
 *   4. MyShipTracking (`myshiptracking.com/vessels/imo-<imo>`)
 *
 * Anti-Junk Gate (`sharp`):
 *   - Rejects Wikimedia / Wikipedia / Wikidata domains unconditionally
 *   - Rejects placeholder/icon/avatar/logo/flag/map URLs
 *   - Requires raster image (`jpeg` | `png` | `webp` | `avif`), width >= 640, height >= 360
 *   - Requires landscape hull aspect ratio `1.15 <= width / height <= 3.2`
 *   - Requires real photographic entropy >= 3.2 and channel stdev >= 14
 *   - Transcodes to clean `.webp`, seals SHA-256, writes `public/assets/ships/IMO_<imo>.webp`,
 *     and updates `src/data/shipPhotoCredits.json`
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dns from 'node:dns';
import http from 'node:http';
import http2 from 'node:http2';
import https from 'node:https';
import zlib from 'node:zlib';
import sharp from 'sharp';

export type MaritimePhotoRegistry =
  | 'VesselFinder'
  | 'ShipSpotting'
  | 'MarineTraffic'
  | 'MyShipTracking';

export const FORBIDDEN_PHOTO_HOST_PATTERNS: readonly RegExp[] = [
  /(^|\.)wikimedia\.org$/i,
  /(^|\.)wikipedia\.org$/i,
  /(^|\.)wikidata\.org$/i,
];

const JUNK_URL_PATTERNS: readonly RegExp[] = [
  /no[-_]?photo/i,
  /no[-_]?image/i,
  /cool[-_]?ship/i,
  /placeholder/i,
  /default[-_]?ship/i,
  /missing[-_]?ship/i,
  /avatar/i,
  /favicon/i,
  /\/logo/i,
  /\/icon/i,
  /\/flags?\//i,
  /\/maps?\//i,
  /sprite/i,
  /blank\.(png|jpg|jpeg|webp|gif)/i,
];

const WAF_HTML_PATTERNS: readonly RegExp[] = [
  /cf-browser-verification/i,
  /cdn-cgi\/challenge-platform/i,
  /<title>\s*Just a moment\.\.\.\s*<\/title>/i,
  /Attention Required!\s*\|\s*Cloudflare/i,
  /_Incapsula_Resource/i,
  /Access Denied/i,
];

export function isWafChallengeHtml(html: string): boolean {
  if (!html) return true;
  const sample = html.slice(0, 6000);
  return WAF_HTML_PATTERNS.some((rx) => rx.test(sample));
}

const ALLOWED_RASTER_FORMATS = new Set(['jpeg', 'jpg', 'png', 'webp', 'avif']);

export interface AntiJunkValidationResult {
  readonly passed: boolean;
  readonly reason: string | null;
  readonly width: number;
  readonly height: number;
  readonly aspectRatio: number;
  readonly entropy: number;
  readonly maxStdev: number;
  readonly webpBuffer: Buffer | null;
  readonly sha256: string | null;
}

export interface HarvestedShipPhotoResult {
  readonly ok: boolean;
  readonly status: 'cached' | 'harvested' | 'offline' | 'not_found' | 'invalid_imo';
  readonly imo: string;
  readonly localUrl: string | null;
  readonly sha256: string | null;
  readonly width: number | null;
  readonly height: number | null;
  readonly sourceRegistry: MaritimePhotoRegistry | string | null;
  readonly sourceUrl: string | null;
  readonly reason: string | null;
}

export interface ShipPhotoCreditRecord {
  localUrl: string;
  sourceTitle: string;
  sourceRegistry: string;
  sourceUrl: string;
  imageUrl?: string;
  width: number;
  height: number;
  aspectRatio: number;
  sha256: string;
  verifiedAtUtc: string;
  license: string;
}

const inFlightByImo = new Map<string, Promise<HarvestedShipPhotoResult>>();

export function validateImoCheckDigitStrict(imo: string): boolean {
  const clean = imo.replace(/^IMO\s*/i, '').trim();
  if (!/^\d{7}$/.test(clean)) return false;
  const d = clean.split('').map(Number);
  const sum = d[0] * 7 + d[1] * 6 + d[2] * 5 + d[3] * 4 + d[4] * 3 + d[5] * 2;
  return sum % 10 === d[6];
}

export function isForbiddenPhotoUrl(rawUrl: string): boolean {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return true;
  try {
    const parsed = new URL(rawUrl);
    if (FORBIDDEN_PHOTO_HOST_PATTERNS.some((rx) => rx.test(parsed.hostname))) {
      return true;
    }
    const full = `${parsed.hostname}${parsed.pathname}${parsed.search}`;
    if (JUNK_URL_PATTERNS.some((rx) => rx.test(full))) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

export function extractRegistryImageCandidates(
  registry: MaritimePhotoRegistry,
  imo: string,
  html: string
): string[] {
  const candidates: string[] = [];
  const pushUnique = (url: string) => {
    const clean = url.replace(/&amp;/g, '&').trim();
    if (!clean || isForbiddenPhotoUrl(clean)) return;
    if (!candidates.includes(clean)) candidates.push(clean);
  };

  if (registry === 'VesselFinder') {
    const vfStatic = html.match(
      new RegExp(`https?:\\/\\/static\\.vesselfinder\\.net\\/ship-photo\\/${imo}[^"'\\s<>)]+`, 'gi')
    );
    if (vfStatic) vfStatic.forEach(pushUnique);
    const ogMatch = html.match(/property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
    if (ogMatch?.[1] && ogMatch[1].includes(imo)) pushUnique(ogMatch[1]);
  } else if (registry === 'ShipSpotting') {
    const ssDirect = html.match(
      /https?:\/\/(?:www\.)?shipspotting\.com\/photos\/(?:big|middle)\/[^"'\s<>)]+\.(?:jpg|jpeg|webp|png)(?:\?[^"'\s<>)]*)?/gi
    );
    if (ssDirect) ssDirect.forEach(pushUnique);
    const ssRel = html.match(
      /\/photos\/(?:big|middle)\/[^"'\s<>)]+\.(?:jpg|jpeg|webp|png)(?:\?[^"'\s<>)]*)?/gi
    );
    if (ssRel) ssRel.forEach((rel) => pushUnique(`https://www.shipspotting.com${rel}`));
  } else if (registry === 'MyShipTracking') {
    const mstMatches = html.match(
      /https?:\/\/(?:www\.)?myshiptracking\.com\/requests\/images\/[^"'\s<>)]+/gi
    );
    if (mstMatches) mstMatches.forEach(pushUnique);
    const ogMatch = html.match(/property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
    if (ogMatch?.[1]) pushUnique(ogMatch[1]);
  } else if (registry === 'MarineTraffic') {
    pushUnique(`https://photos.marinetraffic.com/ais/showphoto.aspx?imo=${imo}`);
  }

  return candidates;
}

/**
 * Anti-Junk Gate: Decodes image buffer with `sharp`, verifies resolution, aspect ratio,
 * photographic entropy & color variance, transcodes to clean `.webp`, and computes SHA-256.
 */
export async function validateImageBufferAntiJunk(
  rawBuffer: Buffer,
  candidateUrl: string
): Promise<AntiJunkValidationResult> {
  if (isForbiddenPhotoUrl(candidateUrl)) {
    return {
      passed: false,
      reason: 'FORBIDDEN_OR_JUNK_URL',
      width: 0,
      height: 0,
      aspectRatio: 0,
      entropy: 0,
      maxStdev: 0,
      webpBuffer: null,
      sha256: null,
    };
  }
  if (!rawBuffer || rawBuffer.byteLength < 8_000) {
    return {
      passed: false,
      reason: 'BUFFER_TOO_SMALL',
      width: 0,
      height: 0,
      aspectRatio: 0,
      entropy: 0,
      maxStdev: 0,
      webpBuffer: null,
      sha256: null,
    };
  }

  try {
    const img = sharp(rawBuffer, { failOn: 'error' });
    const meta = await img.metadata();
    const fmt = String(meta.format || '').toLowerCase();
    if (!ALLOWED_RASTER_FORMATS.has(fmt)) {
      return {
        passed: false,
        reason: `UNSUPPORTED_FORMAT_${fmt || 'UNKNOWN'}`,
        width: meta.width ?? 0,
        height: meta.height ?? 0,
        aspectRatio: 0,
        entropy: 0,
        maxStdev: 0,
        webpBuffer: null,
        sha256: null,
      };
    }

    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    if (width < 640 || height < 360) {
      return {
        passed: false,
        reason: `LOW_RESOLUTION_${width}x${height}`,
        width,
        height,
        aspectRatio: height > 0 ? Number((width / height).toFixed(3)) : 0,
        entropy: 0,
        maxStdev: 0,
        webpBuffer: null,
        sha256: null,
      };
    }

    const aspectRatio = Number((width / height).toFixed(3));
    if (aspectRatio < 1.15 || aspectRatio > 3.2) {
      return {
        passed: false,
        reason: `INVALID_ASPECT_RATIO_${aspectRatio}`,
        width,
        height,
        aspectRatio,
        entropy: 0,
        maxStdev: 0,
        webpBuffer: null,
        sha256: null,
      };
    }

    const stats = await sharp(rawBuffer).stats();
    const entropy = Number((stats.entropy ?? 0).toFixed(3));
    const maxStdev = Number(
      Math.max(0, ...(stats.channels || []).map((c) => Number(c.stdev || 0))).toFixed(2)
    );
    if (entropy < 3.2 || maxStdev < 14) {
      return {
        passed: false,
        reason: `LOW_ENTROPY_PLACEHOLDER_${entropy}_${maxStdev}`,
        width,
        height,
        aspectRatio,
        entropy,
        maxStdev,
        webpBuffer: null,
        sha256: null,
      };
    }

    const webpBuffer = await sharp(rawBuffer)
      .rotate()
      .resize({ width: Math.min(width, 1280), withoutEnlargement: true })
      .webp({ quality: 84 })
      .toBuffer();
    const outMeta = await sharp(webpBuffer).metadata();
    const finalW = outMeta.width ?? width;
    const finalH = outMeta.height ?? height;
    const sha256 = crypto.createHash('sha256').update(webpBuffer).digest('hex');

    return {
      passed: true,
      reason: null,
      width: finalW,
      height: finalH,
      aspectRatio: Number((finalW / Math.max(1, finalH)).toFixed(3)),
      entropy,
      maxStdev,
      webpBuffer,
      sha256,
    };
  } catch (err) {
    return {
      passed: false,
      reason: `DECODE_ERROR_${err instanceof Error ? err.message.slice(0, 48) : 'UNKNOWN'}`,
      width: 0,
      height: 0,
      aspectRatio: 0,
      entropy: 0,
      maxStdev: 0,
      webpBuffer: null,
      sha256: null,
    };
  }
}

interface BinaryHttpResponse {
  status: number;
  url: string;
  contentType: string;
  buffer: Buffer;
}

function requestBinaryIpv4(
  targetUrl: string,
  accept: string,
  referer: string | undefined,
  timeoutMs: number,
  redirectsLeft = 4
): Promise<BinaryHttpResponse | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: BinaryHttpResponse | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      resolve(val);
    };

    let parsed: URL;
    try {
      parsed = new URL(targetUrl);
    } catch {
      resolve(null);
      return;
    }
    const client = parsed.protocol === 'http:' ? http : https;
    const headers: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: accept,
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept-Encoding': 'gzip, deflate, br',
      Connection: 'close',
    };
    if (referer) {
      headers.Referer = referer;
    }

    const req = client.get(
      parsed,
      {
        family: 4,
        timeout: timeoutMs,
        headers,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const loc = res.headers.location;
        if (status >= 300 && status < 400 && loc && redirectsLeft > 0) {
          res.resume();
          const nextUrl = new URL(loc, parsed).toString();
          clearTimeout(hardTimer);
          settled = true;
          resolve(requestBinaryIpv4(nextUrl, accept, referer, timeoutMs, redirectsLeft - 1));
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          finish(null);
          return;
        }

        const enc = String(res.headers['content-encoding'] || '').toLowerCase();
        const stream: NodeJS.ReadableStream =
          enc === 'gzip'
            ? res.pipe(zlib.createGunzip())
            : enc === 'deflate'
              ? res.pipe(zlib.createInflate())
              : enc === 'br'
                ? res.pipe(zlib.createBrotliDecompress())
                : res;

        const chunks: Buffer[] = [];
        let total = 0;
        const MAX_BYTES = 8 * 1024 * 1024;
        stream.on('data', (chunk: Buffer) => {
          total += chunk.byteLength;
          if (total <= MAX_BYTES) {
            chunks.push(chunk);
          } else {
            req.destroy();
          }
        });
        stream.on('end', () => {
          finish({
            status,
            url: parsed.toString(),
            contentType: String(res.headers['content-type'] || '').toLowerCase(),
            buffer: Buffer.concat(chunks),
          });
        });
        stream.on('error', () => finish(null));
      }
    );

    const hardTimer = setTimeout(() => {
      req.destroy();
      finish(null);
    }, timeoutMs);

    req.on('timeout', () => {
      req.destroy();
      finish(null);
    });
    req.on('error', () => finish(null));
  });
}

function requestBinaryHttp2Ipv4(
  targetUrl: string,
  accept: string,
  referer: string | undefined,
  timeoutMs: number,
  redirectsLeft = 4
): Promise<BinaryHttpResponse | null> {
  return new Promise((resolve) => {
    let parsed: URL;
    try {
      parsed = new URL(targetUrl);
    } catch {
      resolve(null);
      return;
    }
    if (parsed.protocol !== 'https:') {
      resolve(null);
      return;
    }

    let settled = false;
    let client: http2.ClientHttp2Session | null = null;
    const finish = (val: BinaryHttpResponse | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      try {
        client?.destroy();
      } catch {
        // ignore close error
      }
      resolve(val);
    };

    const hardTimer = setTimeout(() => finish(null), timeoutMs);

    try {
      client = http2.connect(parsed.origin, {
        lookup: (hostname, options, cb) =>
          dns.lookup(hostname, { ...options, family: 4, all: false }, cb),
      });
    } catch {
      finish(null);
      return;
    }

    client.on('error', () => finish(null));
    client.on('goaway', () => finish(null));

    const reqHeaders: http2.OutgoingHttpHeaders = {
      ':method': 'GET',
      ':path': `${parsed.pathname}${parsed.search}`,
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      accept,
      'accept-language': 'en-US,en;q=0.9',
      'accept-encoding': 'gzip, deflate, br',
    };
    if (referer) {
      reqHeaders.referer = referer;
    }

    const req = client.request(reqHeaders);
    req.on('error', () => finish(null));

    req.on('response', (headers) => {
      const status = Number(headers[':status'] ?? 0);
      const loc = typeof headers.location === 'string' ? headers.location : undefined;
      if (status >= 300 && status < 400 && loc && redirectsLeft > 0) {
        const nextUrl = new URL(loc, parsed).toString();
        clearTimeout(hardTimer);
        settled = true;
        try {
          client?.destroy();
        } catch {
          // ignore
        }
        resolve(requestBinaryHttp2Ipv4(nextUrl, accept, referer, timeoutMs, redirectsLeft - 1));
        return;
      }
      if (status < 200 || status >= 300) {
        finish(null);
        return;
      }

      const enc = String(headers['content-encoding'] || '').toLowerCase();
      const stream: NodeJS.ReadableStream =
        enc === 'gzip'
          ? req.pipe(zlib.createGunzip())
          : enc === 'deflate'
            ? req.pipe(zlib.createInflate())
            : enc === 'br'
              ? req.pipe(zlib.createBrotliDecompress())
              : req;

      const chunks: Buffer[] = [];
      let total = 0;
      const MAX_BYTES = 8 * 1024 * 1024;
      stream.on('data', (chunk: Buffer) => {
        total += chunk.byteLength;
        if (total <= MAX_BYTES) {
          chunks.push(chunk);
        } else {
          finish(null);
        }
      });
      stream.on('end', () => {
        finish({
          status,
          url: parsed.toString(),
          contentType: String(headers['content-type'] || '').toLowerCase(),
          buffer: Buffer.concat(chunks),
        });
      });
      stream.on('error', () => finish(null));
    });

    req.end();
  });
}

async function fetchWithTimeout(
  url: string,
  accept: string,
  timeoutMs = 3000,
  referer?: string
): Promise<BinaryHttpResponse | null> {
  const h2 = await requestBinaryHttp2Ipv4(url, accept, referer, timeoutMs);
  if (h2) return h2;
  return requestBinaryIpv4(url, accept, referer, Math.min(timeoutMs, 2200));
}

/**
 * Headless Chromium fallback (Playwright) for public non-Wikimedia maritime registries
 * when raw Node HTTP sockets are dropped/stalled. Immediately skips any WAF/CAPTCHA page.
 */
async function harvestViaHeadlessChromium(
  cleanImo: string,
  registrySteps: ReadonlyArray<{
    registry: MaritimePhotoRegistry;
    pageUrl: string;
    directImage?: boolean;
  }>
): Promise<{
  registry: MaritimePhotoRegistry;
  pageUrl: string;
  finalUrl: string;
  gate: AntiJunkValidationResult;
} | null> {
  let browser: any = null;
  try {
    const pw = await import('playwright-core');
    browser = await pw.chromium.launch({
      channel: 'chrome',
      headless: true,
      args: ['--disable-gpu', '--no-sandbox'],
    });
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      locale: 'en-US',
    });
    const page = await context.newPage();
    await page.route('**/*', (route: any) => {
      const rt = route.request().resourceType();
      if (rt === 'stylesheet' || rt === 'font' || rt === 'media') {
        return route.abort();
      }
      return route.continue();
    });

    for (const step of registrySteps) {
      try {
        if (step.directImage) {
          const imgResp = await context.request.get(step.pageUrl, { timeout: 6000 });
          if (!imgResp.ok()) continue;
          const finalUrl = imgResp.url() || step.pageUrl;
          if (isForbiddenPhotoUrl(finalUrl)) continue;
          const ct = String(imgResp.headers()['content-type'] || '').toLowerCase();
          if (ct && !ct.startsWith('image/')) continue;
          const rawBuf = Buffer.from(await imgResp.body());
          const gate = await validateImageBufferAntiJunk(rawBuf, finalUrl);
          if (gate.passed && gate.webpBuffer && gate.sha256) {
            return { registry: step.registry, pageUrl: step.pageUrl, finalUrl, gate };
          }
          continue;
        }

        const resp = await page.goto(step.pageUrl, {
          waitUntil: 'domcontentloaded',
          timeout: 8000,
        });
        if (!resp || resp.status() >= 400) continue;
        const html = await page.content();
        if (isWafChallengeHtml(html)) continue;

        const candidates = extractRegistryImageCandidates(step.registry, cleanImo, html);
        for (const candidateUrl of candidates.slice(0, 3)) {
          if (isForbiddenPhotoUrl(candidateUrl)) continue;
          const imgResp = await context.request.get(candidateUrl, {
            timeout: 7000,
            headers: { Referer: step.pageUrl },
          });
          if (!imgResp.ok()) continue;
          const finalUrl = imgResp.url() || candidateUrl;
          if (isForbiddenPhotoUrl(finalUrl)) continue;
          const ct = String(imgResp.headers()['content-type'] || '').toLowerCase();
          if (ct && !ct.startsWith('image/')) continue;
          const rawBuf = Buffer.from(await imgResp.body());
          const gate = await validateImageBufferAntiJunk(rawBuf, finalUrl);
          if (gate.passed && gate.webpBuffer && gate.sha256) {
            return { registry: step.registry, pageUrl: step.pageUrl, finalUrl, gate };
          }
        }
      } catch {
        // Move cleanly to next public registry
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}

function readShipPhotoCreditsFile(creditsPath: string): Record<string, ShipPhotoCreditRecord> {
  try {
    if (!fs.existsSync(creditsPath)) return {};
    return JSON.parse(fs.readFileSync(creditsPath, 'utf-8')) as Record<string, ShipPhotoCreditRecord>;
  } catch {
    return {};
  }
}

function writeShipPhotoCreditsAtomic(
  creditsPath: string,
  credits: Record<string, ShipPhotoCreditRecord>
): void {
  const tmpPath = `${creditsPath}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(credits, null, 2)}\n`, 'utf-8');
  fs.renameSync(tmpPath, creditsPath);
}

/**
 * Checks local vault (`public/assets/ships/IMO_<imo>.webp`) and, if missing and online,
 * autonomously harvests and validates a real ship photo across non-Wikimedia maritime registries.
 */
export async function resolveAndCacheVesselPhoto(options: {
  imo: string;
  repoRoot: string;
  offline?: boolean;
  vesselName?: string;
}): Promise<HarvestedShipPhotoResult> {
  const cleanImo = options.imo.replace(/^IMO\s*/i, '').replace(/\D/g, '');
  if (!validateImoCheckDigitStrict(cleanImo)) {
    return {
      ok: false,
      status: 'invalid_imo',
      imo: cleanImo,
      localUrl: null,
      sha256: null,
      width: null,
      height: null,
      sourceRegistry: null,
      sourceUrl: null,
      reason: 'INVALID_IMO_CHECK_DIGIT',
    };
  }

  const shipsDir = path.join(options.repoRoot, 'public', 'assets', 'ships');
  const creditsPath = path.join(options.repoRoot, 'src', 'data', 'shipPhotoCredits.json');
  const filePath = path.join(shipsDir, `IMO_${cleanImo}.webp`);
  const localUrl = `/assets/ships/IMO_${cleanImo}.webp`;

  // 1. Local vault hit (zero external calls)
  if (fs.existsSync(filePath)) {
    try {
      const existingBuf = fs.readFileSync(filePath);
      if (existingBuf.byteLength >= 4096) {
        const credits = readShipPhotoCreditsFile(creditsPath);
        const rec = credits[cleanImo];
        const sha256 =
          rec?.sha256 || crypto.createHash('sha256').update(existingBuf).digest('hex');
        return {
          ok: true,
          status: 'cached',
          imo: cleanImo,
          localUrl,
          sha256,
          width: rec?.width ?? null,
          height: rec?.height ?? null,
          sourceRegistry: rec?.sourceRegistry ?? 'LocalVault',
          sourceUrl: rec?.sourceUrl ?? null,
          reason: null,
        };
      }
    } catch {
      // fall through to re-resolve
    }
  }

  // 2. Respect Air-Gap / Offline mode strictly (zero outbound connections)
  if (options.offline || process.env.CAELUS_AIRGAP_STRICT === '1') {
    return {
      ok: false,
      status: 'offline',
      imo: cleanImo,
      localUrl: null,
      sha256: null,
      width: null,
      height: null,
      sourceRegistry: null,
      sourceUrl: null,
      reason: 'OFFLINE_OR_AIRGAP',
    };
  }

  // 3. Deduplicate concurrent harvests for the same IMO
  const existingTask = inFlightByImo.get(cleanImo);
  if (existingTask) return existingTask;

  const task = (async (): Promise<HarvestedShipPhotoResult> => {
    const registrySteps: Array<{
      registry: MaritimePhotoRegistry;
      pageUrl: string;
      directImage?: boolean;
    }> = [
      {
        registry: 'VesselFinder',
        pageUrl: `https://www.vesselfinder.com/vessels/details/${cleanImo}`,
      },
      {
        registry: 'ShipSpotting',
        pageUrl: `https://www.shipspotting.com/photos/gallery?imo=${cleanImo}`,
      },
      {
        registry: 'MarineTraffic',
        pageUrl: `https://photos.marinetraffic.com/ais/showphoto.aspx?imo=${cleanImo}`,
        directImage: true,
      },
      {
        registry: 'MyShipTracking',
        pageUrl: `https://www.myshiptracking.com/vessels/imo-${cleanImo}`,
      },
    ];

    const persistVerifiedPhoto = (
      registry: MaritimePhotoRegistry,
      pageUrl: string,
      finalUrl: string,
      gate: AntiJunkValidationResult
    ): HarvestedShipPhotoResult => {
      fs.mkdirSync(shipsDir, { recursive: true });
      const tmpImg = `${filePath}.tmp`;
      fs.writeFileSync(tmpImg, gate.webpBuffer!);
      fs.renameSync(tmpImg, filePath);

      const credits = readShipPhotoCreditsFile(creditsPath);
      credits[cleanImo] = {
        localUrl,
        sourceTitle: options.vesselName
          ? `${options.vesselName} (IMO ${cleanImo})`
          : `IMO ${cleanImo}`,
        sourceRegistry: registry,
        sourceUrl: pageUrl,
        imageUrl: finalUrl,
        width: gate.width,
        height: gate.height,
        aspectRatio: gate.aspectRatio,
        sha256: gate.sha256!,
        verifiedAtUtc: new Date().toISOString(),
        license: `${registry} Registry Reference`,
      };
      try {
        writeShipPhotoCreditsAtomic(creditsPath, credits);
      } catch {
        // Image is safely written to vault even if credits JSON is read-only
      }

      return {
        ok: true,
        status: 'harvested',
        imo: cleanImo,
        localUrl: `${localUrl}?v=${gate.sha256!.slice(0, 8)}`,
        sha256: gate.sha256!,
        width: gate.width,
        height: gate.height,
        sourceRegistry: registry,
        sourceUrl: pageUrl,
        reason: null,
      };
    };

    // Fast path: race public non-Wikimedia maritime registries concurrently over IPv4 HTTP/2
    // so the very first verified photo passes Anti-Junk and returns in < 1.5s.
    let firstFastHit: {
      registry: MaritimePhotoRegistry;
      pageUrl: string;
      finalUrl: string;
      gate: AntiJunkValidationResult;
    } | null = null;
    try {
      firstFastHit = await Promise.any(
        registrySteps.map(async (step) => {
          let imageCandidates: string[] = [];
          if (step.directImage) {
            imageCandidates = [step.pageUrl];
          } else {
            const htmlResp = await fetchWithTimeout(
              step.pageUrl,
              'text/html,application/xhtml+xml',
              3200
            );
            if (!htmlResp) throw new Error('NO_HTML');
            const html = htmlResp.buffer.toString('utf8');
            if (isWafChallengeHtml(html)) throw new Error('WAF_SKIP');
            imageCandidates = extractRegistryImageCandidates(step.registry, cleanImo, html);
          }

          for (const candidateUrl of imageCandidates.slice(0, 2)) {
            if (isForbiddenPhotoUrl(candidateUrl)) continue;
            const imgResp = await fetchWithTimeout(
              candidateUrl,
              'image/webp,image/jpeg,image/png,*/*;q=0.8',
              4500,
              step.pageUrl
            );
            if (!imgResp) continue;
            const finalUrl = imgResp.url || candidateUrl;
            if (isForbiddenPhotoUrl(finalUrl)) continue;

            const ct = imgResp.contentType;
            if (ct && !ct.startsWith('image/')) continue;

            const rawBuf = imgResp.buffer;
            const gate = await validateImageBufferAntiJunk(rawBuf, finalUrl);
            if (!gate.passed || !gate.webpBuffer || !gate.sha256) continue;

            return { registry: step.registry, pageUrl: step.pageUrl, finalUrl, gate };
          }
          throw new Error('NO_CANDIDATE');
        })
      );
    } catch {
      firstFastHit = null;
    }
    if (firstFastHit) {
      return persistVerifiedPhoto(
        firstFastHit.registry,
        firstFastHit.pageUrl,
        firstFastHit.finalUrl,
        firstFastHit.gate
      );
    }

    // Fallback: Headless Chromium (Playwright) for TLS/browser-verified public maritime registries
    const browserHit = await harvestViaHeadlessChromium(cleanImo, registrySteps);
    if (browserHit) {
      return persistVerifiedPhoto(
        browserHit.registry,
        browserHit.pageUrl,
        browserHit.finalUrl,
        browserHit.gate
      );
    }

    return {
      ok: false,
      status: 'not_found',
      imo: cleanImo,
      localUrl: null,
      sha256: null,
      width: null,
      height: null,
      sourceRegistry: null,
      sourceUrl: null,
      reason: 'NO_VERIFIED_PHOTO_PASSED_ANTI_JUNK_GATE',
    };
  })();

  inFlightByImo.set(cleanImo, task);
  try {
    return await task;
  } finally {
    inFlightByImo.delete(cleanImo);
  }
}
