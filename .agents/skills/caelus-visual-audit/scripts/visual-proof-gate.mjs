#!/usr/bin/env node
/**
 * CAELUS Locked Visual Proof & DOM Geometry Gate
 *
 * Mechanically prevents "CSS-only repaint", overlapping text, clipped headers,
 * missing photography, leftover rounded AI pills, banned AI copy, and hardcoded
 * static demo metrics across desktop/laptop/tablet viewports.
 *
 * Usage:
 *   node .agents/skills/caelus-visual-audit/scripts/visual-proof-gate.mjs --url http://localhost:5173
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(name);
  if (idx !== -1 && args[idx + 1]) return args[idx + 1];
  return fallback;
}
const hasFlag = (name) => args.includes(name);

const targetUrl = getArg('--url', 'http://localhost:5173');
const outDir = path.resolve(process.cwd(), getArg('--out', 'audit-artifacts/visual-proof'));
const allowOfflineDaemon = hasFlag('--allow-offline-daemon');
const requirePhotos = !hasFlag('--no-photo-check');

const VIEWPORTS = [
  { name: 'desktop-1440x900', width: 1440, height: 900 },
  { name: 'laptop-1024x768', width: 1024, height: 768 },
  { name: 'tablet-768x900', width: 768, height: 900 },
];

const BANNED_PHRASES = [
  'komuta alanı',
  'egemen komuta',
  'egemen platform',
  'yeni nesil',
  'operasyon resmi',
  'taktik',
  'asistan',
  'devrimsel',
  'sinerji',
];

const HARDCODED_STATIC_PATTERNS = [
  '16,6 kn',
  'su 21,4 °c',
  'görüş 10,0 nm',
  'orta kuvvette deniz: planlanan tarife hızında düzenli sefer koşulları',
];

async function findExecutablePath() {
  const envPath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (envPath && fs.existsSync(envPath)) return envPath;
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

fs.mkdirSync(outDir, { recursive: true });

const executablePath = await findExecutablePath();
const browser = await chromium.launch({
  headless: true,
  ...(executablePath ? { executablePath } : {}),
});

const allFailures = [];
const report = {
  url: targetUrl,
  timestamp: new Date().toISOString(),
  allowOfflineDaemon,
  viewports: {},
};

try {
  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];
    const failedRequests = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (allowOfflineDaemon && (txt.includes('127.0.0.1:8787') || txt.includes('ERR_CONNECTION_REFUSED'))) {
          return;
        }
        consoleErrors.push(txt);
      }
    });
    page.on('pageerror', (err) => pageErrors.push(String(err)));
    page.on('requestfailed', (req) => {
      const u = req.url();
      if (allowOfflineDaemon && u.includes('127.0.0.1:8787')) return;
      failedRequests.push(`${req.method()} ${u} (${req.failure()?.errorText || 'failed'})`);
    });

    await page.goto(targetUrl, { waitUntil: 'networkidle', timeout: 30000 }).catch(async () => {
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    });
    await page.waitForTimeout(1500);

    const screenshotPath = path.join(outDir, `${vp.name}.png`);
    await page.screenshot({ path: screenshotPath, fullPage: false });

    const audit = await page.evaluate(
      ({ bannedPhrases, staticPatterns, requirePhotosFlag }) => {
        const vw = window.innerWidth;
        const docScrollW = document.documentElement.scrollWidth;
        const horizontalOverflowPx = Math.max(0, docScrollW - vw);

        const isVisible = (el) => {
          const st = window.getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width > 1 && r.height > 1;
        };

        // 1. Header / top-bar clipping check
        const clippedHeaderItems = [];
        const topEls = Array.from(document.querySelectorAll('header *, [role="banner"] *, nav *, button, a, span, div')).filter((el) => {
          if (!isVisible(el)) return false;
          const r = el.getBoundingClientRect();
          return r.top >= -2 && r.bottom <= 84 && el.children.length === 0 && (el.textContent || '').trim().length > 0;
        });
        for (const el of topEls) {
          const r = el.getBoundingClientRect();
          const txt = (el.textContent || '').trim().slice(0, 40);
          if (r.right > vw + 2) {
            clippedHeaderItems.push({ text: txt, reason: `right-edge-overflow (${Math.round(r.right)} > ${vw})` });
          } else if (el.scrollWidth > el.clientWidth + 3 && window.getComputedStyle(el).overflow !== 'visible') {
            clippedHeaderItems.push({ text: txt, reason: `text-clipped (scrollW=${el.scrollWidth} > clientW=${el.clientWidth})` });
          }
        }

        // 2. Text / label / button collision (overlap) check
        const overlaps = [];
        const textNodes = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          const val = (node.nodeValue || '').trim();
          if (!val || val.length < 2) continue;
          const parent = node.parentElement;
          if (!parent || !isVisible(parent)) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          const rect = range.getBoundingClientRect();
          if (rect.width < 4 || rect.height < 6) continue;
          if (rect.bottom < 0 || rect.top > window.innerHeight * 2) continue;
          textNodes.push({ text: val.slice(0, 40), rect, el: parent });
        }
        for (let i = 0; i < textNodes.length; i++) {
          for (let j = i + 1; j < textNodes.length; j++) {
            const a = textNodes[i];
            const b = textNodes[j];
            if (a.el === b.el) continue;
            const xOverlap = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
            const yOverlap = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
            if (xOverlap > 6 && yOverlap > 5) {
              overlaps.push({
                a: a.text,
                b: b.text,
                xOverlap: Math.round(xOverlap),
                yOverlap: Math.round(yOverlap),
              });
              if (overlaps.length >= 15) break;
            }
          }
          if (overlaps.length >= 15) break;
        }

        // 3. Images & real photography presence
        const imgs = Array.from(document.querySelectorAll('img')).filter(isVisible);
        const brokenImages = imgs
          .filter((img) => !img.complete || img.naturalWidth === 0)
          .map((img) => img.getAttribute('src') || img.alt || 'unknown');
        const largeRealPhotos = imgs.filter((img) => {
          const r = img.getBoundingClientRect();
          return img.complete && img.naturalWidth >= 400 && r.width >= 200 && r.height >= 120;
        }).length;
        const bgPhotoCount = Array.from(document.querySelectorAll('section, div, main, header')).filter((el) => {
          if (!isVisible(el)) return false;
          const bg = window.getComputedStyle(el).backgroundImage || '';
          const r = el.getBoundingClientRect();
          return bg.includes('url(') && !bg.includes('data:image/svg+xml') && r.width >= 240 && r.height >= 120;
        }).length;

        // 4. Rounded pill / non-0px border-radius violations on primary controls/cards
        const roundedViolations = [];
        const controls = Array.from(document.querySelectorAll('button, input, select, [role="button"], .card, section > div')).filter(isVisible);
        for (const el of controls) {
          const r = el.getBoundingClientRect();
          if (r.width < 28 || r.height < 20) continue;
          const br = parseFloat(window.getComputedStyle(el).borderTopLeftRadius || '0');
          if (br > 2.5) {
            roundedViolations.push({
              tag: el.tagName.toLowerCase(),
              text: (el.textContent || '').trim().slice(0, 30),
              radiusPx: Math.round(br),
            });
            if (roundedViolations.length >= 10) break;
          }
        }

        // 5. Banned AI copy & hardcoded static demo strings
        const bodyTextLower = (document.body.innerText || '').toLowerCase();
        const bannedHits = bannedPhrases.filter((p) => bodyTextLower.includes(p));
        const staticHits = staticPatterns.filter((p) => bodyTextLower.includes(p));

        return {
          title: document.title,
          horizontalOverflowPx,
          clippedHeaderItems,
          overlaps,
          brokenImages,
          realPhotoCount: largeRealPhotos + bgPhotoCount,
          requirePhotosFailed: requirePhotosFlag && largeRealPhotos + bgPhotoCount === 0,
          roundedViolations,
          bannedHits,
          staticHits,
        };
      },
      { bannedPhrases: BANNED_PHRASES, staticPatterns: HARDCODED_STATIC_PATTERNS, requirePhotosFlag: requirePhotos },
    );

    const vpFailures = [];
    if (consoleErrors.length) vpFailures.push(`consoleErrors=${consoleErrors.length}`);
    if (pageErrors.length) vpFailures.push(`pageErrors=${pageErrors.length}`);
    if (failedRequests.length) vpFailures.push(`failedRequests=${failedRequests.length}`);
    if (audit.horizontalOverflowPx > 2) vpFailures.push(`horizontalOverflow=${audit.horizontalOverflowPx}px`);
    if (audit.clippedHeaderItems.length) vpFailures.push(`clippedHeaderItems=${audit.clippedHeaderItems.length}`);
    if (audit.overlaps.length) vpFailures.push(`textOverlaps=${audit.overlaps.length}`);
    if (audit.brokenImages.length) vpFailures.push(`brokenImages=${audit.brokenImages.length}`);
    if (audit.requirePhotosFailed) vpFailures.push('missingRealPhotography=true');
    if (audit.roundedViolations.length) vpFailures.push(`nonZeroBorderRadius=${audit.roundedViolations.length}`);
    if (audit.bannedHits.length) vpFailures.push(`bannedPhrases=[${audit.bannedHits.join(', ')}]`);
    if (audit.staticHits.length) vpFailures.push(`hardcodedStaticData=[${audit.staticHits.join(', ')}]`);

    report.viewports[vp.name] = {
      screenshot: screenshotPath,
      passed: vpFailures.length === 0,
      failures: vpFailures,
      consoleErrors,
      pageErrors,
      failedRequests,
      ...audit,
    };
    if (vpFailures.length) {
      allFailures.push(`${vp.name}: ${vpFailures.join(' | ')}`);
    }

    await context.close();
  }
} finally {
  await browser.close();
}

const reportPath = path.join(outDir, 'visual-proof-report.json');
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');

console.log(`Visual proof report: ${reportPath}`);
for (const [vpName, data] of Object.entries(report.viewports)) {
  console.log(`\n[${data.passed ? 'PASS' : 'FAIL'}] ${vpName} -> ${data.screenshot}`);
  if (!data.passed) {
    console.log(`  Failures: ${data.failures.join(' | ')}`);
    if (data.overlaps.length) console.log('  Sample overlaps:', JSON.stringify(data.overlaps.slice(0, 4)));
    if (data.clippedHeaderItems.length) console.log('  Clipped header:', JSON.stringify(data.clippedHeaderItems.slice(0, 4)));
    if (data.roundedViolations.length) console.log('  Rounded > 2px:', JSON.stringify(data.roundedViolations.slice(0, 4)));
    if (data.staticHits.length) console.log('  Static demo strings:', JSON.stringify(data.staticHits));
  }
}

if (allFailures.length > 0) {
  console.error(`\nVISUAL PROOF GATE FAILED (${allFailures.length} viewport(s) failed). Fix all layout/photo/static-data issues and re-run.`);
  process.exit(1);
}
console.log('\nVISUAL PROOF GATE PASSED ON ALL VIEWPORTS.');
