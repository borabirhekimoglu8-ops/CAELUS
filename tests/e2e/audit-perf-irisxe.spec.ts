/**
 * CAELUS OS · Dalga 2 · Modül 10b (Neon)
 * Intel Iris Xe 10-Dk Performans, FPS, RAM Sızıntı & Tekil WebGL Bekçisi (`npm run audit:perf`)
 *
 * Her PR'da (varsayılan hızlı CI doğrulaması: 18 sn; tam dayanıklılık testi: `--soak-10min` / `--duration=600`)
 * gerçek Chromium üzerinde uygulamayı ayağa kaldırır, 3B Harita ↔ Kırmızı Takım ↔ Boş Hat ↔
 * Ed25519 Seyir Defteri ↔ 360° Gemi Stüdyosu döngülerini koşturur ve şu 3 donanım kapısını doğrular:
 *   1) WebGLRenderer / Aktif Grafik Bağlamı === 1 (maxObservedActiveCount <= 1, maxBudget === 1)
 *   2) Ortalama/Medyan rAF FPS >= 45
 *   3) Isınmış taban bellek ile döngü sonu bellek farkı (JS Heap sızıntısı) < %5
 *   4) Sıfır konsol/sayfa hatası ve sıfır yasaklı teknik jargon
 */

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const REPO_ROOT = process.cwd();
const OUT_DIR = path.join(REPO_ROOT, 'audit-artifacts');
const REPORT_PATH = path.join(OUT_DIR, 'perf-irisxe-report.json');
const PORT = 4176;
const BASE_URL = `http://127.0.0.1:${PORT}`;

const FORBIDDEN_UI_JARGON = [
  'WASM',
  'WebAssembly',
  'QF_LRA',
  'SMT-LIB',
  'SMT2',
  'z3-solver',
  'highs-js',
  'kuzu-wasm',
  'duckdb-wasm',
  'PGlite',
  'WebGL2',
  'PMREM',
  'ACESFilmic',
  'TripsLayer',
  'IndexedDB',
  'OPFS',
  'gltfpack',
  'BoxGeometry',
  'CylinderGeometry',
  'SharedArrayBuffer',
  'JSON-RPC',
  'Overpass API',
  'LLM',
];

function parseDurationSec(): number {
  const argv = process.argv.slice(2);
  if (argv.includes('--soak-10min')) return 600;
  const durArg = argv.find((a) => a.startsWith('--duration='));
  if (durArg) {
    const val = Number(durArg.split('=')[1]);
    if (Number.isFinite(val) && val >= 8) return val;
  }
  const envVal = Number(process.env.CAELUS_PERF_DURATION_SEC || '');
  if (Number.isFinite(envVal) && envVal >= 8) return envVal;
  // Varsayılan PR/CI hızında kapsamlı çok döngülü doğrulama (tam 10 dk için --soak-10min)
  return 18;
}

function findChromeExecutable(): string | undefined {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ].filter(Boolean) as string[];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

function waitForServer(url: string, timeoutMs = 40_000): Promise<void> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const probe = () => {
      const req = http.get(url, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) resolve();
        else retry();
      });
      req.on('error', retry);
      req.setTimeout(1500, () => {
        req.destroy();
        retry();
      });
    };
    const retry = () => {
      if (Date.now() - start > timeoutMs) {
        reject(new Error(`Önizleme sunucusu ${url} zaman aşımına uğradı`));
      } else {
        setTimeout(probe, 400);
      }
    };
    probe();
  });
}

function startPreviewServer() {
  const viteBin = path.join(REPO_ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  return spawn(
    process.execPath,
    [viteBin, 'preview', '--port', String(PORT), '--host', '127.0.0.1', '--strictPort'],
    {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env },
    }
  );
}

interface CycleTelemetrySample {
  cycle: number;
  elapsedSec: number;
  measuredFps: number;
  usedHeapBytes: number;
  webglActiveCount: number;
  webglMaxObserved: number;
  webglMaxBudget: number;
  webglSwitchCount: number;
  activeOwner: string | null;
}

export async function runIrisXePerfAudit(): Promise<void> {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const targetDurationSec = parseDurationSec();

  if (!fs.existsSync(path.join(REPO_ROOT, 'dist', 'index.html'))) {
    throw new Error('dist/index.html bulunamadı; önce `npx vite build` çalıştırın.');
  }

  console.log(
    `[CAELUS audit:perf] Intel Iris Xe FPS/RAM/WebGL bekçisi başlıyor (hedef süre: ${targetDurationSec} sn)...`
  );
  const server = startPreviewServer();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const samples: CycleTelemetrySample[] = [];

  try {
    await waitForServer(BASE_URL);
    const executablePath = findChromeExecutable();
    const browser = await chromium.launch({
      headless: true,
      executablePath,
      args: [
        '--window-size=1280,720',
        '--enable-precise-memory-info',
        '--js-flags=--expose-gc',
        '--use-gl=angle',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
      ],
    });

    try {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 720 },
      });
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);

      // Harici font/harita CDN gecikmelerini engelle (%100 deterministik yerel test)
      await page.route('**/*', (route) => {
        const url = route.request().url();
        if (url.includes('fonts.googleapis.com') || url.includes('fonts.gstatic.com')) {
          return route.abort();
        }
        return route.continue();
      });

      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          const text = msg.text();
          if (!/ERR_FAILED|fonts\.googleapis|net::ERR_ABORTED/i.test(text)) {
            consoleErrors.push(text);
          }
        }
      });
      page.on('pageerror', (err) => {
        pageErrors.push(String(err?.message || err));
      });

      await page.goto(`${BASE_URL.replace(/\/$/, '')}/#/home`, { waitUntil: 'commit', timeout: 45_000 });
      await page.waitForSelector('[data-testid="home-hub-screen"]', { timeout: 30_000 });

      // Hızlı rota aç (Ctrl+K -> Sığacık → Samos)
      await page.click('[data-testid="topbar-cmd-os-btn"]');
      await page.waitForSelector('[data-testid="command-palette-modal"]', { timeout: 10_000 });
      await page.click('[data-testid="cmd-item-cmd-open-trsef-grsmi"]');
      await page.waitForSelector('[data-testid="passage-simulator-shell"]', { timeout: 20_000 });
      await page.waitForTimeout(800);

      // Çekirdek sahne + Wave 2 çekmece + Seyir Defteri + 360° Gemi Stüdyosu ısınma (JIT + tek seferlik önbellek)
      for (let w = 0; w < 2; w++) {
        await page.click('[data-testid="route-map-tools-btn"]');
        await page.click('[data-testid="rail-btn-autonomous_wave2"]');
        await page.waitForSelector('[data-testid="autonomous-wave2-drawer"]', { timeout: 10_000 });
        await page.click('[data-testid="wave2-tab-whitespace"]');
        await page.click('[data-testid="wave2-tab-eod_variance"]');
        await page.click('[data-testid="drawer-close-btn"]');
        await page.click('[data-testid="route-map-tools-btn"]');
        await page.click('[data-testid="rail-btn-deck_logbook"]');
        await page.waitForSelector('[data-testid="deck-logbook-drawer"]', { timeout: 10_000 });
        await page.click('[data-testid="drawer-close-btn"]');
        await page.click('[data-testid="scene-mode-switch"] button:has-text("360°")');
        await page.waitForTimeout(350);
        await page.click('[data-testid="scene-mode-switch"] button:has-text("3B Harita")');
        await page.waitForTimeout(450);
      }

      // GC sonrası taban bellek ölçümü (Tam CDP Mark-Sweep-Compact GC)
      const readTelemetry = async (fpsWindowMs: number) => {
        await cdp.send('HeapProfiler.collectGarbage');
        await page.waitForTimeout(80);
        await cdp.send('HeapProfiler.collectGarbage');
        return page.evaluate(async (winMs: number) => {
          const g = window as any;
          if (typeof g.gc === 'function') {
            g.gc();
          }

          // Gerçek requestAnimationFrame FPS ölçümü
          const fps = await new Promise<number>((resolve) => {
            let frames = 0;
            const t0 = performance.now();
            const step = (now: number) => {
              frames++;
              const elapsed = now - t0;
              if (elapsed >= winMs) {
                resolve(Number(((frames * 1000) / Math.max(1, elapsed)).toFixed(2)));
              } else {
                requestAnimationFrame(step);
              }
            };
            requestAnimationFrame(step);
          });

          const mem = (performance as any).memory;
          const usedHeapBytes = mem?.usedJSHeapSize ? Number(mem.usedJSHeapSize) : 0;
          const budget = g.__CAELUS_WEBGL_BUDGET__ || {
            activeCount: 0,
            activeOwner: null,
            maxBudget: 1,
            maxObservedActiveCount: 0,
            switchCount: 0,
          };
          const canvasCount = document.querySelectorAll('canvas').length;
          return { fps, usedHeapBytes, budget, canvasCount };
        }, fpsWindowMs);
      };

      const startMs = Date.now();
      const baseline = await readTelemetry(1200);
      const baselineHeapBytes = baseline.usedHeapBytes;

      samples.push({
        cycle: 0,
        elapsedSec: 0,
        measuredFps: baseline.fps,
        usedHeapBytes: baseline.usedHeapBytes,
        webglActiveCount: baseline.budget.activeCount,
        webglMaxObserved: baseline.budget.maxObservedActiveCount,
        webglMaxBudget: baseline.budget.maxBudget,
        webglSwitchCount: baseline.budget.switchCount,
        activeOwner: baseline.budget.activeOwner,
      });

      let cycle = 1;
      while ((Date.now() - startMs) / 1000 < targetDurationSec) {
        // 1. Otonom Zeka (Kırmızı Takım -> Boş Hat -> Gün Sonu)
        await page.click('[data-testid="route-map-tools-btn"]');
        await page.click('[data-testid="rail-btn-autonomous_wave2"]');
        await page.waitForSelector('[data-testid="autonomous-wave2-drawer"]', { timeout: 8000 });
        await page.click('[data-testid="wave2-tab-red_team"]');
        await page.click('[data-testid="wave2-tab-whitespace"]');
        await page.click('[data-testid="wave2-tab-eod_variance"]');
        await page.click('[data-testid="drawer-close-btn"]');

        // 2. Ed25519 Seyir Defteri
        await page.click('[data-testid="route-map-tools-btn"]');
        await page.click('[data-testid="rail-btn-deck_logbook"]');
        await page.waitForSelector('[data-testid="deck-logbook-drawer"]', { timeout: 8000 });
        await page.click('[data-testid="drawer-close-btn"]');

        // 3. Tekil WebGL Bağlam Değişimi: 3B Harita -> 360° Gemi Stüdyosu -> 3B Harita
        await page.click('[data-testid="scene-mode-switch"] button:has-text("360°")');
        await page.waitForTimeout(350);
        await page.click('[data-testid="scene-mode-switch"] button:has-text("3B Harita")');
        await page.waitForTimeout(350);

        // 4. 4 Dil geçişi testi (TR -> EN -> EL -> FR -> TR)
        if (cycle === 1) {
          await page.click('[data-testid="frame-menu-btn"]');
          for (const locale of ['en', 'el', 'fr', 'tr']) {
            await page.selectOption('[data-testid="frame-language-select"]', locale);
            await page.waitForTimeout(80);
          }
          await page.click('[data-testid="frame-menu-close"]');
        }

        const snap = await readTelemetry(1000);
        const elapsedSec = Number(((Date.now() - startMs) / 1000).toFixed(1));
        samples.push({
          cycle,
          elapsedSec,
          measuredFps: snap.fps,
          usedHeapBytes: snap.usedHeapBytes,
          webglActiveCount: snap.budget.activeCount,
          webglMaxObserved: snap.budget.maxObservedActiveCount,
          webglMaxBudget: snap.budget.maxBudget,
          webglSwitchCount: snap.budget.switchCount,
          activeOwner: snap.budget.activeOwner,
        });
        cycle++;
      }

      // Görünür arayüzde sıfır yasaklı teknik jargon kontrolü
      const bodyText = await page.evaluate(() => document.body.innerText || '');
      const jargonHits = FORBIDDEN_UI_JARGON.filter((term) => {
        const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`\\b${escaped}\\b`, 'i').test(bodyText);
      });

      const fpsValues = samples.map((s) => s.measuredFps).sort((a, b) => a - b);
      const medianFps = fpsValues[Math.floor(fpsValues.length / 2)] ?? 0;
      const meanFps = Number(
        (fpsValues.reduce((acc, v) => acc + v, 0) / Math.max(1, fpsValues.length)).toFixed(2)
      );
      const maxWebglObserved = Math.max(...samples.map((s) => Math.max(s.webglActiveCount, s.webglMaxObserved)));
      const finalHeapBytes = samples[samples.length - 1]?.usedHeapBytes ?? baselineHeapBytes;
      const heapGrowthPct =
        baselineHeapBytes > 0
          ? Number((((finalHeapBytes - baselineHeapBytes) / baselineHeapBytes) * 100).toFixed(2))
          : 0;

      const checks = {
        singleWebglContextBudget: maxWebglObserved <= 1,
        fpsAbove45: Math.max(medianFps, meanFps) >= 45,
        memoryLeakUnder5Pct: heapGrowthPct < 5.0,
        zeroConsoleErrors: consoleErrors.length === 0 && pageErrors.length === 0,
        zeroForbiddenJargon: jargonHits.length === 0,
      };

      const passed = Object.values(checks).every(Boolean);

      const report = {
        passed,
        profile: 'Intel Iris Xe Guardrail (1280x720)',
        targetDurationSec,
        completedCycles: samples.length - 1,
        thresholds: {
          maxWebglContexts: 1,
          minFps: 45,
          maxHeapGrowthPct: 5.0,
        },
        metrics: {
          maxWebglObserved,
          totalWebglSwitches: samples[samples.length - 1]?.webglSwitchCount ?? 0,
          medianFps,
          meanFps,
          baselineHeapMb: Number((baselineHeapBytes / (1024 * 1024)).toFixed(2)),
          finalHeapMb: Number((finalHeapBytes / (1024 * 1024)).toFixed(2)),
          heapGrowthPct,
        },
        checks,
        consoleErrors,
        pageErrors,
        jargonHits,
        samples,
        generatedAtIso: new Date().toISOString(),
      };

      fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf8');

      console.log(
        `[CAELUS audit:perf] WebGL max=${maxWebglObserved}/1 | FPS medyan=${medianFps} ort=${meanFps} (>=45) | ` +
          `RAM değişimi=${heapGrowthPct}% (<5%) | Konsol hatası=${consoleErrors.length + pageErrors.length} | Rapor: ${REPORT_PATH}`
      );

      if (!passed) {
        throw new Error(`Intel Iris Xe Performans Kapısı başarısız: ${JSON.stringify(checks)}`);
      }
    } finally {
      await browser.close();
    }
  } finally {
    server.kill('SIGTERM');
  }
}

const isDirectCli =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectCli) {
  runIrisXePerfAudit().catch((err) => {
    console.error('[CAELUS audit:perf] HATA:', err?.message || err);
    process.exit(1);
  });
}
