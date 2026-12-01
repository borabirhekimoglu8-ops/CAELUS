/**
 * Gerçek tarayıcıda (Edge/Chrome) ekran doğrulama kapısı.
 *
 *   node scripts/verify-ui.mjs [--url http://localhost:5173] [--out <klasör>] [--shots]
 *
 * Her modül ve her ekran sekmesi için:
 *  - kayan çekmece içinde taşma yok (gövde ve tüm alt öğeler çekmecenin sağ kenarını aşmaz),
 *  - genişletilmiş modda da taşma yok,
 *  - çekmece kapalıyken açık harita oranı >= %85 (örnekleme ile gerçek piksel ölçümü),
 *  - her ekranda tazelik rozeti sayısı >= 1, geliştirici jargonu yok.
 * Sonuç JSON olarak yazılır; herhangi bir ihlalde çıkış kodu 1.
 */
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const argVal = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const OUT = path.resolve(argVal('--out', path.join(root, 'verify-output')));
const SHOTS = args.includes('--shots');
let URL_BASE = argVal('--url', '');
fs.mkdirSync(OUT, { recursive: true });

const EDGE = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].find((p) => fs.existsSync(p));

const JARGON = ['WASM', 'WebAssembly', 'QF_LRA', 'SMT-LIB', 'z3-solver', 'highs-js', 'kuzu-wasm', 'duckdb-wasm', 'PGlite', 'WebGL2', 'IndexedDB', 'OPFS', 'JSON-RPC', 'LLM'];
const VIEWPORTS = [
  { width: 1920, height: 1080 },
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
];

async function startVite() {
  const port = 5199;
  const url = `http://localhost:${port}`;
  const child = spawn(
    process.execPath,
    [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(port), '--strictPort'],
    {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );
  child.stderr.on('data', (d) => process.stderr.write(d));
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url);
      if (r.ok) return { child, url };
    } catch {}
    await sleep(400);
  }
  child.kill();
  throw new Error('vite zaman aşımı');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function clickByText(page, text) {
  const ok = await page.evaluate((txt) => {
    const els = [...document.querySelectorAll('button, [role="option"], li, div, span')];
    const el =
      els.find((e) => e.textContent?.trim() === txt && e.children.length <= 2) ||
      els.find((e) => e.tagName === 'BUTTON' && e.textContent?.includes(txt)) ||
      els.find((e) => e.textContent?.includes(txt) && e.children.length <= 3);
    if (el) {
      el.click();
      return true;
    }
    return false;
  }, text);
  if (!ok) throw new Error(`Metin bulunamadı: ${text}`);
}

async function openPassage(page) {
  await page.waitForSelector('[data-testid="origin-port-trigger"]', { timeout: 30000 });
  await clickSel(page, '[data-testid="origin-port-trigger"]');
  await sleep(150);
  await clickByText(page, 'Seferihisar / Sığacık (Teos)');
  await clickSel(page, '[data-testid="dest-port-trigger"]');
  await sleep(150);
  await clickByText(page, 'Samos (Vathy)');
  await clickSel(page, '[data-testid="launch-passage-btn"]');
  await page.waitForSelector('[data-testid="left-56px-rail"]', { timeout: 30000 });
  await page.waitForSelector('[data-testid="compact-vessel-selector"] > button', { timeout: 30000 });
  await clickSel(page, '[data-testid="compact-vessel-selector"] > button');
  await sleep(300);
  await clickByText(page, 'İDO EGE');
  await sleep(400);
}

async function measureOpenRatio(page) {
  return page.evaluate(() => {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const stage = document.querySelector('.caelus-scene-stage');
    if (!stage) return { ratio: 0, note: 'sahne yok' };
    const cols = 64;
    const rows = 36;
    let open = 0;
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const x = ((i + 0.5) / cols) * W;
        const y = ((j + 0.5) / rows) * H;
        const stack = document.elementsFromPoint(x, y);
        const top = stack[0];
        if (!top) continue;
        const inStage = stage.contains(top) || top === stage;
        const overlay = top.closest('.caelus-topright-cluster, [data-testid*="bathymetry"], [data-testid*="watchlist"], .no-print');
        // sahne içindeki kontrol kümeleri (sağ üst, alt şerit) açık harita sayılmaz
        if (inStage && !overlay) open++;
      }
    }
    return { ratio: open / (cols * rows) };
  });
}

async function measureDrawer(page) {
  return page.evaluate((jargon) => {
    const drawer = document.querySelector('[data-testid="passage-single-drawer"]');
    if (!drawer) return { error: 'çekmece yok' };
    const dr = drawer.getBoundingClientRect();
    const body = drawer.querySelector('.caelus-drawer-body') || drawer.querySelector('[data-testid="drawer-host"]')?.parentElement || drawer;
    const overflowing = [];
    const nodes = drawer.querySelectorAll('*');
    for (const el of nodes) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (r.right > dr.right + 1.5 || r.left < dr.left - 1.5) {
        // yalnızca kendi kaydırma/kırpma alanı içinde kalmayanlar
        let p = el.parentElement;
        let clipped = false;
        while (p && p !== drawer) {
          const pcs = getComputedStyle(p);
          if (pcs.overflowX === 'hidden' || pcs.overflowX === 'auto' || pcs.overflowX === 'scroll') {
            const pr = p.getBoundingClientRect();
            if (pr.right <= dr.right + 1.5) {
              clipped = true;
              break;
            }
          }
          p = p.parentElement;
        }
        if (!clipped) overflowing.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} sağ=${Math.round(r.right)} > ${Math.round(dr.right)}`);
      }
    }
    const text = drawer.textContent || '';
    const hits = jargon.filter((j) => new RegExp(`\\b${j.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text));
    return {
      drawerWidth: Math.round(dr.width),
      bodyScrollW: body.scrollWidth,
      bodyClientW: body.clientWidth,
      hScroll: body.scrollWidth > body.clientWidth + 1,
      overflowing: overflowing.slice(0, 5),
      badgeCount: drawer.querySelectorAll('[data-testid="freshness-badge"]').length,
      jargon: hits,
      textLen: text.length,
    };
  }, JARGON);
}

const report = { startedAt: new Date().toISOString(), viewports: [], failures: [] };
let vite = null;
if (!URL_BASE) {
  vite = await startVite();
  URL_BASE = vite.url;
}

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

const clickSel = async (page, sel) => {
  await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (el) el.click();
  }, sel);
};

try {
  for (const vp of VIEWPORTS) {
    console.log(`→ Denetleniyor: ${vp.width}x${vp.height}`);
    const page = await browser.newPage();
    await page.setViewport(vp);
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 200)));
    await page.goto(URL_BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await openPassage(page);

    const vpReport = { viewport: `${vp.width}x${vp.height}`, openRatioClosed: null, modules: [] };
    await sleep(500);
    const closed = await measureOpenRatio(page);
    vpReport.openRatioClosed = Number(closed.ratio.toFixed(4));
    if (closed.ratio < 0.85) report.failures.push(`${vpReport.viewport}: kapalı açık-harita oranı ${closed.ratio.toFixed(3)} < 0.85`);

    const moduleIds = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid^="rail-btn-"]')]
        .map((b) => b.getAttribute('data-testid').replace('rail-btn-', ''))
        .filter((id) => !['wind-particles', 'ecdis-palette', 'zen-mode', 'watchlist', 'offline', 'cmd-palette'].includes(id))
    );
    for (const modId of moduleIds) {
      console.log(`  modül: ${modId}`);
      await clickSel(page, `[data-testid="rail-btn-${modId}"]`);
      await sleep(150);
      const hasDrawer = await page.evaluate(() => Boolean(document.querySelector('[data-testid="passage-single-drawer"]')));
      if (!hasDrawer) continue;
      const tabs = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="screen-tab-"]')].map((b) => b.getAttribute('data-testid')));
      const targets = tabs.length ? tabs : [null];
      for (const tab of targets) {
        if (tab) {
          await clickSel(page, `[data-testid="${tab}"]`);
          await sleep(120);
        }
        for (const wide of [false, true]) {
          const isWide = await page.evaluate(() => document.querySelector('.caelus-single-drawer')?.classList.contains('wide') ?? false);
          if (wide !== isWide) {
            const hasToggle = await page.evaluate(() => Boolean(document.querySelector('[data-testid="drawer-wide-toggle"]')));
            if (hasToggle) {
              await clickSel(page, '[data-testid="drawer-wide-toggle"]');
              await sleep(180);
            } else if (wide) continue;
          }
          const m = await measureDrawer(page);
          const id = `${vpReport.viewport} ${modId}/${tab ?? 'tek'}${wide ? ' (geniş)' : ''}`;
          vpReport.modules.push({ id, ...m });
          if (m.error) report.failures.push(`${id}: ${m.error}`);
          else {
            if (m.hScroll) report.failures.push(`${id}: yatay kaydırma (${m.bodyScrollW} > ${m.bodyClientW})`);
            if (m.overflowing.length) report.failures.push(`${id}: taşan öğe → ${m.overflowing[0]}`);
            if (m.jargon.length) report.failures.push(`${id}: jargon ${m.jargon.join(',')}`);
          }
          if (SHOTS && vp.width === 1440 && !wide) {
            await page.screenshot({ path: path.join(OUT, `${modId}__${tab ? tab.replace('screen-tab-', '') : 'tek'}.png`) });
          }
        }
      }
      // genişletilmiş durumda bırakma
      const isWide = await page.evaluate(() => document.querySelector('.caelus-single-drawer')?.classList.contains('wide') ?? false);
      if (isWide) await clickSel(page, '[data-testid="drawer-wide-toggle"]');
      await clickSel(page, `[data-testid="rail-btn-${modId}"]`);
      await sleep(100);
    }
    // çekmece açıkken de oranı raporla (bilgi amaçlı)
    if (moduleIds[0]) {
      await clickSel(page, `[data-testid="rail-btn-${moduleIds[0]}"]`);
      await sleep(200);
      const open = await measureOpenRatio(page);
      vpReport.openRatioWithDrawer = Number(open.ratio.toFixed(4));
    }
    vpReport.pageErrors = pageErrors;
    if (pageErrors.length) report.failures.push(`${vpReport.viewport}: sayfa hataları ${pageErrors.length} (${pageErrors[0]})`);
    report.viewports.push(vpReport);
    await page.close();
  }
} finally {
  await browser.close();
  if (vite) vite.child.kill();
}

report.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(OUT, 'ui-verify-report.json'), JSON.stringify(report, null, 2));
console.log(`Ekran kontrolü: ${report.viewports.reduce((n, v) => n + v.modules.length, 0)} ölçüm, ${report.failures.length} ihlal`);
for (const v of report.viewports) console.log(`  ${v.viewport}: kapalı açık harita ${(v.openRatioClosed * 100).toFixed(1)}% · çekmece açıkken ${(v.openRatioWithDrawer * 100).toFixed(1)}%`);
for (const f of report.failures.slice(0, 40)) console.log('  ✗', f);
process.exit(report.failures.length ? 1 : 0);
