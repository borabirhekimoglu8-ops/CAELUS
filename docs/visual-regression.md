# Visual regression (Prompt 25.1)

Every PR to `main` runs `.github/workflows/visual-regression.yml`:

1. It builds `main` and takes screenshots of the top-level screens (home, fleet, agencies, manifests, executive, world monitor, market, vault, Çekirdek) at 1440, 1024, 768 and 390 px wide.
2. It builds the PR and takes the same screenshots.
3. If more than 1% of the pixels of a screen differ, the job turns red and the diff images are uploaded as the `visual-regression-diff` artifact.

Live data is stubbed (every `/api/*` call answers "no data") and the clock is fixed, so the comparison is about design: layout, type, colours and empty states. Map and 3D canvases are masked.

## Approving an intended change

When a PR changes the design on purpose, the owner adds the label `visual-change-approved` to the PR. The job then still produces the screenshots and the diff artifact for review, but does not fail.

## Run locally

```
npm run build
CAELUS_VISUAL_SNAPSHOT_DIR=/tmp/caelus-visual npx playwright test -c playwright.visual.config.ts --update-snapshots   # on main
CAELUS_VISUAL_SNAPSHOT_DIR=/tmp/caelus-visual npx playwright test -c playwright.visual.config.ts                      # on your branch
```
