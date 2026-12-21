import path from "node:path";
import { defineConfig } from "@playwright/test";

/**
 * Prompt 25.1: visual regression. The workflow `.github/workflows/visual-regression.yml` first runs
 * this suite against a build of `main` with `--update-snapshots` (into CAELUS_VISUAL_SNAPSHOT_DIR),
 * then against the PR build without it, so every PR is compared with `main`. A design break turns
 * the job red; an intended change is approved by the owner (see docs/visual-regression.md).
 */
const snapshotDir = process.env.CAELUS_VISUAL_SNAPSHOT_DIR || path.join("audit-artifacts", "visual-baseline");
const distDir = process.env.CAELUS_VISUAL_DIST || "dist";
const port = Number(process.env.CAELUS_VISUAL_PORT || 4174);

export default defineConfig({
  testDir: "./tests/visual",
  testMatch: "**/*.visual.ts",
  workers: 1,
  timeout: 60_000,
  retries: 0,
  snapshotPathTemplate: `${snapshotDir}/{arg}-{projectName}{ext}`,
  expect: {
    // Screens with WebGL render slowly on CI's software GPU; a stable screenshot needs two equal frames.
    timeout: 30_000,
    toHaveScreenshot: {
      // Small anti-aliasing differences pass; a moved panel, a lost colour or broken layout does not.
      maxDiffPixelRatio: 0.01,
      animations: "disabled",
      caret: "hide",
      scale: "css",
    },
  },
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    // The app has a reduced-motion mode (prompt 21.K3) with a still view: compare that.
    reducedMotion: "reduce",
    screenshot: "only-on-failure",
    // No WebGL: the globe and 3D scenes are masked anyway, and software WebGL on CI keeps the page
    // busy enough that a screenshot can take longer than the timeout. The app shows its no-WebGL view.
    launchOptions: {
      args: ["--disable-3d-apis", "--disable-webgl", "--proxy-bypass-list=<-loopback>,127.0.0.1,localhost"],
    },
  },
  projects: [
    { name: "1440", use: { viewport: { width: 1440, height: 900 } } },
    { name: "1024", use: { viewport: { width: 1024, height: 768 } } },
    { name: "768", use: { viewport: { width: 768, height: 1024 }, hasTouch: true } },
    { name: "390", use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: {
    command: `node scripts/serve-cloudflare-pages.mjs --host 127.0.0.1 --port ${port} --dir ${distDir}`,
    port,
    reuseExistingServer: false,
    timeout: 90_000,
  },
});
