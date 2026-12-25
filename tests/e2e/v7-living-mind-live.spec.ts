import { test, expect } from '@playwright/test';

const BASE_URL = process.env.CAELUS_E2E_URL || 'http://127.0.0.1:4173';
const DAEMON_URL = process.env.CAELUS_DAEMON_URL || 'http://127.0.0.1:8787';

test.describe('CAELUS Core v7 — Live Daemon Living Mind E2E (BLIND-01..06)', () => {
  test('verifies live SSE, all 6 cognitive subsystems, 1-bit tamper HTTP 403, and zero Turkish leak in EN', async ({
    page,
    request,
  }) => {
    const statusProbe = await request.get(`${DAEMON_URL}/api/v1/core/v7/status`);
    expect(statusProbe.ok()).toBeTruthy();
    const statusJson = await statusProbe.json();
    expect(statusJson.ok).toBe(true);
    expect(statusJson.status.immutable_kernel_intact).toBe(true);

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        // Deliberate 1-bit tamper test triggers expected HTTP 403 from /api/v1/core/v7/plans/execute
        if (txt.includes('403') && txt.includes('Forbidden')) return;
        consoleErrors.push(txt);
      }
    });
    page.on('pageerror', (err) => pageErrors.push(String(err)));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE_URL.replace(/\/$/, '')}/#/home`, { waitUntil: 'networkidle' });

    // 0. Home v7 Living Mind Strip navigates directly to CAELUS Core v7 Observatory (inside the home disclosure)
    await page.getByTestId('home-more-toggle').click();
    const homeStrip = page.getByTestId('v7-home-living-mind-strip');
    await expect(homeStrip).toBeVisible({ timeout: 10000 });
    await page.getByTestId('v7-home-open-living-mind-btn').click();

    const hub = page.getByTestId('v7-living-mind-hub');
    await expect(hub).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('v7-sse-status-badge')).toContainText('SSE LIVE', { timeout: 10000 });
    await expect(page.getByTestId('v7-metric-kernel-lock')).toContainText('BYTE-LOCKED INTACT');
    await expect(page.getByTestId('v7-onnx-slot-status')).toContainText('No Trained Weights Staged');

    // Capture live visual proof screenshot of v7 Living Mind Observatory
    await page.screenshot({ path: 'audit-artifacts/visual-proof/v7-living-mind-1440x900.png', fullPage: false });

    // 1. BLIND-01: Live Zero-Prompt Anomaly & Spoofing Perception
    await page.getByTestId('v7-run-perceive-probe-btn').click();
    await expect(page.getByTestId('v7-zero-prompt-badge')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('v7-sanction-hit-badge')).toContainText('OPENSANCTIONS MATCH', { timeout: 15000 });
    await expect(page.getByTestId('v7-bayesian-hypotheses-box')).toContainText('1.000000');

    // Verify zero Turkish characters in English Living Mind UI
    const hubTextEn = (await hub.innerText()) || '';
    expect(hubTextEn).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);

    // 2. BLIND-02: DARPA L2M 100-Observation Fouling Drift Continual Calibration
    await page.getByTestId('v7-subtab-learning').click();
    await page.getByTestId('v7-run-learn-batch-btn').click();
    await expect(page.getByTestId('v7-rmse-chart')).toBeVisible({ timeout: 20000 });
    const ratioText = (await page.getByTestId('v7-learn-rmse-ratio').innerText()).replace('x', '');
    expect(parseFloat(ratioText)).toBeLessThanOrEqual(0.4);

    // 3. BLIND-03: HJI + Clarabel CBF-SOCP Adversarial COLREG + Shoaling Shield
    await page.getByTestId('v7-subtab-shield').click();
    await page.getByTestId('v7-run-shield-btn').click();
    await expect(page.getByTestId('v7-hji-chart')).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId('v7-shield-collisions')).toHaveText('0');
    await expect(page.getByTestId('v7-shield-groundings')).toHaveText('0');

    // 4. BLIND-04: 5-Vessel Counterfactual Fleet Cascade & CVaR-95
    await page.getByTestId('v7-subtab-fleet').click();
    await page.getByTestId('v7-run-fleet-cascade-btn').click();
    await expect(page.getByTestId('v7-fleet-metrics-grid')).toBeVisible({ timeout: 15000 });
    const selCvar = Number((await page.getByTestId('v7-fleet-selected-cvar').innerText()).replace(/[^0-9.]/g, ''));
    const greedyCvar = Number((await page.getByTestId('v7-fleet-greedy-cvar').innerText()).replace(/[^0-9.]/g, ''));
    expect(selCvar).toBeLessThan(greedyCvar);

    // 5. BLIND-05: Locked Wasmtime Strategy Evolution (Reject Unsafe B, Promote Verified A)
    await page.getByTestId('v7-subtab-evolution').click();
    await page.getByTestId('v7-run-evolve-btn').click();
    await expect(page.getByTestId('v7-verdict-candidate-B-greedy-unsafe-overload')).toContainText('VETOED', { timeout: 25000 });
    await expect(page.getByTestId('v7-verdict-candidate-A-verified-jit-squat-optimal')).toContainText('PROMOTED');

    // 6. BLIND-06: Certified Plan Issuance, Clean HTTP 200, and 1-Bit Tamper HTTP 403 + 22 Sources
    await page.getByTestId('v7-subtab-plans').click();
    await page.getByTestId('v7-issue-plan-btn').click();
    await expect(page.getByTestId('v7-active-plan-card')).toBeVisible({ timeout: 15000 });

    await page.getByTestId('v7-execute-clean-plan-btn').click();
    await expect(page.getByTestId('v7-gate-log-clean')).toContainText('HTTP 200', { timeout: 10000 });

    await page.getByTestId('v7-tamper-sig-btn').click();
    await expect(page.getByTestId('v7-gate-log-signature')).toContainText('HTTP 403', { timeout: 10000 });
    await expect(page.getByTestId('v7-gate-log-signature')).toContainText('PLAN_CERTIFICATION_FAILED');

    await page.getByTestId('v7-tamper-kem-btn').click();
    await expect(page.getByTestId('v7-gate-log-mlkem')).toContainText('HTTP 403', { timeout: 10000 });

    await page.getByTestId('v7-tamper-payload-btn').click();
    await expect(page.getByTestId('v7-gate-log-payload')).toContainText('HTTP 403', { timeout: 10000 });

    await expect(page.getByTestId('v7-sources-catalog-section')).toContainText('All (22)');

    // Also verify the agent dispatch console below remains intact (Zero Deletion Rule).
    // Prompt 19: agents that never ran are folded under "Not run yet"; open it first.
    const neverRun = page.getByTestId('core-agents-never-run');
    if (await neverRun.count()) await neverRun.locator('summary').click();
    await expect(page.getByTestId('core-agent-chip-caelus-spark-verifier')).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
