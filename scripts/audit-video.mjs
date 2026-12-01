import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';

const REPO_ROOT = process.cwd();
const OUT_ROOT = path.join(REPO_ROOT, 'audit-artifacts');
const SCREENSHOT_DIR = path.join(OUT_ROOT, 'screenshots');
const VIDEO_DIR = path.join(OUT_ROOT, 'video');
const REPORT_PATH = path.join(OUT_ROOT, 'audit-report.json');
const PORT = Number(process.env.CAELUS_AUDIT_PORT || 4179);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const FULL_3MIN = process.argv.includes('--full-3min') || process.env.CAELUS_DEMO_3MIN === '1';
const PACE_MS = FULL_3MIN ? 7500 : 1200;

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

function findExecutable(candidates) {
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

function locateChromiumExecutable() {
  const localAppData = process.env.LOCALAPPDATA || '';
  const msPlaywrightDir = path.join(localAppData, 'ms-playwright');
  const candidates = [];

  if (fs.existsSync(msPlaywrightDir)) {
    for (const entry of fs.readdirSync(msPlaywrightDir)) {
      if (entry.startsWith('chromium-') && !entry.includes('headless')) {
        candidates.push(path.join(msPlaywrightDir, entry, 'chrome-win64', 'chrome.exe'));
        candidates.push(path.join(msPlaywrightDir, entry, 'chrome-win', 'chrome.exe'));
        candidates.push(path.join(msPlaywrightDir, entry, 'chrome-linux', 'chrome'));
      }
    }
  }

  candidates.push(
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome'
  );

  return findExecutable(candidates);
}

function locateFullFfmpegExecutable() {
  try {
    const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
    const res = execFileSync(cmd, ['ffmpeg'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .trim()
      .split(/\r?\n/)[0];
    if (res && fs.existsSync(res)) return res;
  } catch {
    // Sistem PATH üzerinde tam ffmpeg yoksa Playwright .webm videosu doğrudan teslim edilir
  }
  return null;
}

function waitForServer(url, timeoutMs = 25000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      http
        .get(url, (res) => {
          res.resume();
          if (res.statusCode && res.statusCode < 500) {
            resolve();
          } else if (Date.now() - started > timeoutMs) {
            reject(new Error(`Server responded with ${res.statusCode}`));
          } else {
            setTimeout(attempt, 350);
          }
        })
        .on('error', () => {
          if (Date.now() - started > timeoutMs) {
            reject(new Error(`Timed out waiting for ${url}`));
          } else {
            setTimeout(attempt, 350);
          }
        });
    };
    attempt();
  });
}

function startVitePreviewServer() {
  const distIndex = path.join(REPO_ROOT, 'dist', 'index.html');
  const viteBin = path.join(REPO_ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!fs.existsSync(distIndex) || process.argv.includes('--rebuild')) {
    console.log('[CAELUS AUDIT] Building production bundle (dist/)...');
    execFileSync(process.execPath, [viteBin, 'build'], {
      cwd: REPO_ROOT,
      stdio: 'inherit',
    });
  }
  const child = spawn(
    process.execPath,
    [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
    {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, FORCE_COLOR: '0' },
    }
  );
  let logs = '';
  child.stdout.on('data', (d) => (logs += d.toString()));
  child.stderr.on('data', (d) => (logs += d.toString()));
  return { child, getLogs: () => logs };
}

async function auditLayoutAndJargon(page, sceneName) {
  return page.evaluate(
    ({ forbidden, scene }) => {
      const text = document.body?.innerText || '';
      const jargonHits = [];
      for (const term of forbidden) {
        const esc = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (new RegExp(`\\b${esc}\\b`, 'i').test(text)) {
          jargonHits.push(term);
        }
      }

      const selectors = [
        'home-top-header',
        'left-56px-rail',
        'passage-single-drawer',
        'passage-topright-cluster',
        'voyage-4d-ukc-strip',
        'voice-assistant-panel',
        'floating-assistant-trigger',
        'watchlist-alert-card',
        'universal-ingest-progress',
      ];

      const rects = [];
      for (const testId of selectors) {
        const el = document.querySelector(`[data-testid="${testId}"]`);
        if (!el) continue;
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
          continue;
        }
        const r = el.getBoundingClientRect();
        if (r.width > 1 && r.height > 1) {
          rects.push({
            id: testId,
            left: Math.round(r.left),
            top: Math.round(r.top),
            right: Math.round(r.right),
            bottom: Math.round(r.bottom),
            width: Math.round(r.width),
            height: Math.round(r.height),
          });
        }
      }

      const overlaps = [];
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i];
          const b = rects[j];
          // Floating voice assistant opens intentionally above progress/trigger; ignore mutual containment
          if (
            (a.id === 'voice-assistant-panel' && b.id === 'universal-ingest-progress') ||
            (b.id === 'voice-assistant-panel' && a.id === 'universal-ingest-progress')
          ) {
            continue;
          }
          const ox = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
          const oy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
          if (ox > 4 && oy > 4) {
            overlaps.push({
              scene,
              panelA: a.id,
              panelB: b.id,
              overlapPx: { w: ox, h: oy },
            });
          }
        }
      }

      const horizontalOverflowPx = Math.max(
        0,
        document.documentElement.scrollWidth - window.innerWidth
      );

      return {
        scene,
        jargonHits,
        overlaps,
        horizontalOverflowPx,
        visiblePanels: rects.map((r) => r.id),
      };
    },
    { forbidden: FORBIDDEN_UI_JARGON, scene: sceneName }
  );
}

async function pause(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  fs.rmSync(SCREENSHOT_DIR, { recursive: true, force: true });
  fs.rmSync(VIDEO_DIR, { recursive: true, force: true });
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  fs.mkdirSync(VIDEO_DIR, { recursive: true });

  const executablePath = locateChromiumExecutable();
  if (!executablePath) {
    throw new Error('Playwright Chromium / Chrome binary not found on this machine.');
  }

  console.log(`[CAELUS AUDIT] Starting local Vite preview server on ${BASE_URL}...`);
  const server = startVitePreviewServer();

  const consoleErrors = [];
  const pageErrors = [];
  const sceneAudits = [];
  const checks = {
    voiceCommands: false,
    cmdKPalette: false,
    universalDropIngestor: false,
    offlineAirplaneMode: false,
    signedDeckLogbook: false,
    multilingualCorrespondence: false,
    watchlistAlerts: false,
    wave2AutonomousHub: false,
    i18nFourLocales: false,
    guidedDemoHud: false,
    zeroConsoleErrors: false,
    zeroPanelOverlaps: false,
    zeroForbiddenJargon: false,
  };

  let browser = null;
  let recordedWebmPath = null;
  let finalWebmPath = null;
  let finalMp4Path = null;

  try {
    await waitForServer(BASE_URL);
    console.log(`[CAELUS AUDIT] Server ready. Launching 1280x720 Chromium (${path.basename(executablePath)})...`);

    browser = await chromium.launch({
      headless: true,
      executablePath,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--window-size=1280,720',
      ],
    });

    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      recordVideo: {
        dir: VIDEO_DIR,
        size: { width: 1280, height: 720 },
      },
    });

    const page = await context.newPage();

    // Çevrimdışı/yavaş harici font CDN gecikmesini önle (sıfır ağ tıkanması)
    await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => {
      route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    });

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(String(err?.message || err));
    });

    const captureScene = async (fileName, label) => {
      await pause(Math.round(PACE_MS * 0.45));
      const audit = await auditLayoutAndJargon(page, label);
      sceneAudits.push(audit);
      const dest = path.join(SCREENSHOT_DIR, fileName);
      await page.screenshot({ path: dest });
      console.log(
        `[SCENE] ${fileName} | panels=${audit.visiblePanels.length} | overlaps=${audit.overlaps.length} | jargon=${audit.jargonHits.length}`
      );
      await pause(Math.round(PACE_MS * 0.55));
    };

    // =========================================================================
    // SCENE 1: Ana Merkez (Home Hub), Boğaz İzleme & Kurumsal Hafıza (GBrain)
    // =========================================================================
    await page.goto(BASE_URL, { waitUntil: 'commit', timeout: 45000 });
    await page.waitForSelector('[data-testid="home-hub-screen"]', { timeout: 45000 });
    await captureScene('01-home-hub.png', 'Home Hub');

    await page.getByText('Küresel Boğaz ve Deniz İzleme').click();
    await page.waitForSelector('[data-testid="worldmonitor-tab"]');
    await pause(Math.round(PACE_MS * 0.5));

    await page.getByText('Kurumsal Hafıza ve Belgeler').click();
    await page.waitForSelector('[data-testid="gbrain-corporate-tab"]');
    await pause(Math.round(PACE_MS * 0.5));

    await page.getByText('Küresel Hat Planlama').click();
    await page.waitForSelector('[data-testid="origin-port-trigger"]');

    // =========================================================================
    // SCENE 2: Tek Komut Paleti (Ctrl+K / Cmd+K) ile Yıldırım Hızında Rota Açma
    // =========================================================================
    await page.keyboard.press('Control+k');
    await page.waitForSelector('[data-testid="command-palette-modal"]');
    await page.fill('[data-testid="command-palette-input"]', 'Samos');
    await pause(300);
    await captureScene('02-cmdk-palette.png', 'Cmd+K Command Palette');

    await page.click('[data-testid="cmd-item-cmd-open-trsef-grsmi"]');
    await page.waitForSelector('[data-testid="passage-simulator-shell"]');
    checks.cmdKPalette = true;

    // =========================================================================
    // SCENE 3: 3B Harita Sahnesi, IMO Gemi Seçimi (İDO EGE) ve Rota Emniyeti
    // =========================================================================
    await page.getByText('Gemi Seçin (IMO Sicilli)').click();
    await page.getByText('İDO EGE').click();
    await page.waitForSelector('[data-testid="voyage-4d-ukc-strip"]');
    await captureScene('03-passage-3d-map.png', '3D Map & 4D UKC Strip');

    // =========================================================================
    // SCENE 4: Çift Beyinli Sesli Asistan — Hız Değiştir, Klas Maliyeti, 90sn Brifing
    // =========================================================================
    await page.click('[data-testid="floating-assistant-trigger"]');
    await page.waitForSelector('[data-testid="voice-assistant-panel"]');

    // Sesli/yazılı komut 1: Hızı 24 knot yap
    await page.fill('[data-testid="assistant-text-input"]', 'Hızı 24 knot yap');
    await page.click('[data-testid="assistant-send-btn"]');
    await page.waitForSelector('[data-testid="active-speed-override-pill"]');
    const speedPillText = await page.textContent('[data-testid="active-speed-override-pill"]');
    if (!speedPillText?.includes('24 kn')) {
      throw new Error(`Expected speed override pill to show 24 kn, got: ${speedPillText}`);
    }

    // Sesli/yazılı komut 2: Klas maliyetini ekrana getir
    await page.fill('[data-testid="assistant-text-input"]', 'DNV klas maliyetini göster');
    await page.click('[data-testid="assistant-send-btn"]');
    await page.waitForSelector('[data-testid="passage-single-drawer"]');

    // Sesli/yazılı komut 3: 90 saniyelik yönetici brifingi oku
    await page.fill('[data-testid="assistant-text-input"]', '90 saniyelik yönetici brifingini oku');
    await page.click('[data-testid="assistant-send-btn"]');
    await pause(450);
    const messagesText = await page.textContent('[data-testid="assistant-messages"]');
    if (!messagesText?.includes('90 saniyelik karar brifingi')) {
      throw new Error('Expected 90-second executive briefing inside assistant messages');
    }
    checks.voiceCommands = true;
    await captureScene('04-voice-assistant.png', 'Dual-Brain Voice Assistant & Class Cost');

    // Asistanı küçült
    await page.click('[data-testid="assistant-close-btn"]');

    // =========================================================================
    // SCENE 5: Çevrimdışı Sesli Seyir & Olay Defteri (SHA-256 İmzalı JSON)
    // =========================================================================
    await page.click('[data-testid="rail-btn-deck_logbook"]');
    await page.waitForSelector('[data-testid="deck-logbook-drawer"]');
    await page.fill(
      '[data-testid="logbook-note-input"]',
      '08:42 rıhtım 3 palamar verildi, rüzgar 22 kt KD'
    );
    await page.click('[data-testid="logbook-submit-btn"]');
    await pause(300);
    const logCount = await page.locator('[data-testid="deck-logbook-entry"]').count();
    if (logCount < 2) {
      throw new Error(`Expected >= 2 signed deck logbook entries, got ${logCount}`);
    }
    checks.signedDeckLogbook = true;
    await captureScene('05-deck-logbook.png', 'Offline Signed Voice Deck Logbook');

    // =========================================================================
    // SCENE 6: Sürükle-Bırak Evrensel Belge Yutucu & Çok Dilli Yazışma Çevirmeni
    // =========================================================================
    await page.evaluate(() => {
      const greekNotice =
        'From: portmaster@samos-port.gr\n' +
        'Subject: Επείγουσα Ειδοποίηση Θέσης Πρυμνοδέτησης (Βαθύ Σάμου)\n\n' +
        'Αξιότιμοι κύριοι, απαιτείται υποβολή e-Manifest 48 ώρες πριν τον κατάπλου λόγω βιομετρικού ελέγχου Schengen. Τέλος ελλιμενισμού 490 EUR.';
      const dt = new DataTransfer();
      dt.items.add(new File([greekNotice], 'samos_port_notice.eml', { type: 'message/rfc822' }));
      window.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    });

    await page.waitForSelector('[data-testid="universal-ingest-progress"]');
    await page.waitForSelector('[data-testid="ingest-open-result-btn"]');
    checks.universalDropIngestor = true;

    await page.click('[data-testid="ingest-open-result-btn"]');
    await page.waitForSelector('[data-testid="correspondence-translator-drawer"]');
    await page.waitForSelector('[data-testid="correspondence-result-card"]');
    const corrText = await page.textContent('[data-testid="correspondence-result-card"]');
    if (!corrText?.includes('Türkçe Yönetici Özeti') || !corrText?.includes('Diplomatik Yanıt Taslağı')) {
      throw new Error('Correspondence translator did not render Turkish summary + diplomatic reply');
    }
    checks.multilingualCorrespondence = true;
    await captureScene('06-drop-ingestor-correspondence.png', 'Universal Drop Ingestor & Multilingual Correspondence');

    // =========================================================================
    // SCENE 7: Proaktif Watchlist Anomali Kartı & 4 KPI Yönetici Fizibilite Raporu
    // =========================================================================
    await page.click('[data-testid="rail-btn-executive_report"]');
    await page.waitForSelector('[data-testid="executive-4-kpi-grid"]');
    await page.click('[data-testid="rail-btn-watchlist"]');
    await page.waitForSelector('[data-testid="watchlist-alert-card"]');
    checks.watchlistAlerts = true;
    await captureScene('07-watchlist-executive-report.png', 'Proactive Watchlist & 4-KPI Executive Report');

    await page.click('[data-testid="watchlist-dismiss-btn"]');
    await page.click('[data-testid="drawer-close-btn"]');

    // =========================================================================
    // SCENE 8: Canlı Çevrimdışı / Uçak Modu Testi & 360° Gemi Stüdyosu
    // =========================================================================
    await page.click('[data-testid="offline-mode-toggle"]');
    await pause(250);
    const offlineVerification = await page.evaluate(async () => {
      const flag = document.documentElement.getAttribute('data-offline-mode');
      const r = await window.fetch('https://api.open-meteo.com/v1/forecast?latitude=38&longitude=27');
      const data = await r.json();
      return { flag, status: r.status, offlineBlocked: Boolean(data?.offlineBlocked) };
    });
    if (offlineVerification.flag !== 'true' || !offlineVerification.offlineBlocked) {
      throw new Error(`Offline mode check failed: ${JSON.stringify(offlineVerification)}`);
    }
    checks.offlineAirplaneMode = true;

    await page.getByText('360° Gemi').click();
    await page.waitForSelector('text=Teknik Genel Yerleşim Planı');
    await captureScene('08-offline-mode-360-studio.png', 'Offline Airplane Mode & 360 Vessel Studio');

    // =========================================================================
    // SCENE 9: Dalga 2 — Kırmızı Takım (5 Karşı-Argüman), Boş Hat Keşfi, 4 Dil i18n & Jüri Demosu
    // =========================================================================
    await page.click('[data-testid="scene-mode-switch"] button:has-text("3B Harita")');
    await pause(300);
    await page.click('[data-testid="rail-btn-autonomous_wave2"]');
    await page.waitForSelector('[data-testid="autonomous-wave2-drawer"]');
    const rtCount = await page.locator('[data-testid="red-team-counter-arg"]').count();
    if (rtCount !== 5) {
      throw new Error(`Expected 5 Red Team counter-arguments, got ${rtCount}`);
    }
    await captureScene('09-wave2-red-team.png', 'Wave 2 Red Team 5 Counter-Arguments');

    await page.click('[data-testid="wave2-tab-whitespace"]');
    await page.waitForSelector('[data-testid="whitespace-corridor-card"]');
    const wsCount = await page.locator('[data-testid="whitespace-corridor-card"]').count();
    if (wsCount < 3) {
      throw new Error(`Expected >= 3 White-Space corridor recommendations, got ${wsCount}`);
    }
    checks.wave2AutonomousHub = true;

    // 4 Dil (TR -> EN -> EL -> FR -> TR) canlı geçiş doğrulaması
    const seenLocales = [];
    for (let i = 0; i < 4; i++) {
      await page.click('[data-testid="locale-switcher-btn"]');
      await pause(120);
      const langAttr = await page.evaluate(() => document.documentElement.lang);
      seenLocales.push(langAttr);
    }
    if (!['en', 'el', 'fr', 'tr'].every((l) => seenLocales.includes(l))) {
      throw new Error(`4-language switch failed: ${JSON.stringify(seenLocales)}`);
    }
    checks.i18nFourLocales = true;

    // 3-Dk Sinematik Jüri Sunumu HUD doğrulaması
    await page.click('[data-testid="drawer-close-btn"]');
    await page.click('[data-testid="rail-btn-guided-demo"]');
    await page.waitForSelector('[data-testid="guided-demo-hud"]');
    checks.guidedDemoHud = true;
    await captureScene('10-wave2-guided-jury-demo.png', 'Wave 2 3-Min Guided Cinematic Jury Demo');
    await page.click('[data-testid="guided-demo-stop-btn"]');

    const videoObj = page.video();
    await context.close();
    if (videoObj) {
      recordedWebmPath = await videoObj.path();
    }
    await browser.close();
    browser = null;

    if (recordedWebmPath && fs.existsSync(recordedWebmPath)) {
      finalWebmPath = path.join(VIDEO_DIR, 'caelus-diana-lloyds-demo-1280x720.webm');
      fs.copyFileSync(recordedWebmPath, finalWebmPath);
      try {
        fs.unlinkSync(recordedWebmPath);
      } catch {
        // Orijinal geçici kayıt temizliği
      }

      const ffmpegBin = locateFullFfmpegExecutable();
      if (ffmpegBin) {
        try {
          const mp4Candidate = path.join(VIDEO_DIR, 'caelus-diana-lloyds-demo-1280x720.mp4');
          execFileSync(
            ffmpegBin,
            [
              '-y',
              '-i',
              finalWebmPath,
              '-c:v',
              'libx264',
              '-pix_fmt',
              'yuv420p',
              '-movflags',
              '+faststart',
              '-vf',
              'scale=1280:720',
              mp4Candidate,
            ],
            { stdio: 'pipe' }
          );
          finalMp4Path = mp4Candidate;
        } catch {
          finalMp4Path = null;
        }
      }
    }

    const totalOverlaps = sceneAudits.reduce((sum, s) => sum + s.overlaps.length, 0);
    const totalJargonHits = sceneAudits.reduce((sum, s) => sum + s.jargonHits.length, 0);
    checks.zeroConsoleErrors = consoleErrors.length === 0 && pageErrors.length === 0;
    checks.zeroPanelOverlaps = totalOverlaps === 0;
    checks.zeroForbiddenJargon = totalJargonHits === 0;

    const report = {
      generatedAtIso: new Date().toISOString(),
      viewport: '1280x720',
      mode: FULL_3MIN ? 'full-3min-demo' : 'standard-audit',
      checks,
      consoleErrors,
      pageErrors,
      sceneAudits,
      artifacts: {
        screenshotsDir: SCREENSHOT_DIR,
        videoWebm: finalWebmPath,
        videoMp4: finalMp4Path,
      },
    };
    fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf8');

    const failedChecks = Object.entries(checks)
      .filter(([, ok]) => !ok)
      .map(([k]) => k);

    console.log('\n================ CAELUS PLAYWRIGHT AUDIT SUMMARY ================');
    for (const [k, ok] of Object.entries(checks)) {
      console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${k}`);
    }
    console.log(`  Screenshots : ${SCREENSHOT_DIR} (${sceneAudits.length} PNGs)`);
    console.log(`  Video WEBM  : ${finalWebmPath || 'none'}`);
    console.log(`  Video MP4   : ${finalMp4Path || 'none (ffmpeg not found)'}`);
    console.log(`  Report JSON : ${REPORT_PATH}`);
    console.log('=================================================================\n');

    if (failedChecks.length > 0) {
      if (consoleErrors.length > 0) console.error('Console errors:', consoleErrors);
      if (pageErrors.length > 0) console.error('Page errors:', pageErrors);
      if (totalOverlaps > 0) {
        console.error(
          'Panel overlaps:',
          sceneAudits.filter((s) => s.overlaps.length > 0).map((s) => s.overlaps)
        );
      }
      if (totalJargonHits > 0) {
        console.error(
          'Jargon hits:',
          sceneAudits.filter((s) => s.jargonHits.length > 0)
        );
      }
      process.exitCode = 1;
    }
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch {
        // Sessiz kapatma
      }
    }
    try {
      server.child.kill();
    } catch {
      // Sessiz kapatma
    }
  }
}

main().catch((err) => {
  console.error('[CAELUS AUDIT] Fatal error:', err);
  process.exit(1);
});
