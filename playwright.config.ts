import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, defineConfig } from "@playwright/test";

/**
 * Resolves standard Playwright Chromium without any `channel: "chrome"` host dependency.
 * On CI (after `npx playwright install --with-deps chromium`), `chromium.executablePath()`
 * exists and is used directly. On air-gapped workstations where an adjacent `ms-playwright`
 * Chromium revision is cached locally, discovers that Playwright Chromium binary cleanly.
 */
function resolvePlaywrightChromiumExecutable(): string | undefined {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    const envBin = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
    if (fs.existsSync(envBin)) return envBin;
  }
  try {
    const defaultBin = chromium.executablePath();
    if (defaultBin && fs.existsSync(defaultBin)) {
      return undefined;
    }
  } catch {
    // Fall through to local ms-playwright cache discovery
  }

  const cacheRoots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    process.platform === "win32"
      ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "ms-playwright")
      : process.platform === "darwin"
        ? path.join(os.homedir(), "Library", "Caches", "ms-playwright")
        : path.join(os.homedir(), ".cache", "ms-playwright"),
  ].filter(Boolean) as string[];

  const relCandidates = [
    ["chrome-win64", "chrome.exe"],
    ["chrome-win", "chrome.exe"],
    ["chrome-linux64", "chrome"],
    ["chrome-linux", "chrome"],
    ["chrome-mac-arm64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"],
    ["chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"],
  ];

  for (const root of cacheRoots) {
    if (!fs.existsSync(root)) continue;
    const dirs = fs
      .readdirSync(root)
      .filter((d) => /^chromium-\d+$/.test(d))
      .sort()
      .reverse();
    for (const dir of dirs) {
      for (const rel of relCandidates) {
        const bin = path.join(root, dir, ...rel);
        if (fs.existsSync(bin)) return bin;
      }
    }
  }
  return undefined;
}

const loopbackBypassEntries = ["127.0.0.1", "localhost", "::1"];
const existingNoProxy = (process.env.NO_PROXY || process.env.no_proxy || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const mergedNoProxy = Array.from(new Set([...existingNoProxy, ...loopbackBypassEntries])).join(",");
process.env.NO_PROXY = mergedNoProxy;
process.env.no_proxy = mergedNoProxy;

const fallbackExecutablePath = resolvePlaywrightChromiumExecutable();

export default defineConfig({
  testDir: "./tests/e2e",
  testIgnore: ["**/audit-perf-irisxe.spec.ts"],
  workers: 1,
  timeout: 60_000,
  retries: 0,
  use: {
    baseURL: "http://127.0.0.1:4173",
    viewport: { width: 1280, height: 720 },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    launchOptions: {
      ...(fallbackExecutablePath ? { executablePath: fallbackExecutablePath } : {}),
      args: [
        "--enable-webgl",
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--ignore-gpu-blocklist",
        "--proxy-bypass-list=<-loopback>,127.0.0.1,localhost",
      ],
    },
  },
  webServer: {
    command: "node scripts/serve-cloudflare-pages.mjs --host 127.0.0.1 --port 4173 --build-if-missing",
    port: 4173,
    reuseExistingServer: false,
    timeout: 90_000,
  },
});
