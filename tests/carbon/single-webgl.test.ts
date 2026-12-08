import { describe, it, expect } from 'vitest';
import { render, fireEvent, screen, waitFor } from '@testing-library/react';
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import {
  SingleWebGLContextRegistry,
  SingleWebGLViolationError,
} from '../../src/core/webgl/SingleWebGLContext';
import { attachWebGLContextLossGuard } from '../../src/core/webgl/ContextLossGuard';
import {
  GpuBudgetGuard,
  IRIS_XE_MAX_DRAW_CALLS,
  IRIS_XE_TARGET_MIN_FPS,
} from '../../src/core/webgl/GpuBudgetGuard';
import {
  AppShell,
  computeAppShellOpenSceneRatio,
} from '../../src/ui/layout/AppShell';
import { PhotoFallbackCard } from '../../src/studio3d/PhotoFallbackCard';
import { caelusEventBus } from '../../src/contracts/events';
import { findForbiddenJargon } from '../../src/utils/jargonGuard';

describe('CARBON GATE 1 — SingleWebGLContext (WebGLRenderer === 1), ContextLossGuard (<2s), Iris Xe Bütçesi & AppShell', () => {
  it('1. WebGLRenderer === 1: Aktif bağlam varken ikinci renderer çağrısı SingleWebGLViolationError fırlatır', () => {
    const reg = new SingleWebGLContextRegistry();
    expect(reg.getStatus().activeRendererCount).toBe(0);

    const lease1 = reg.acquireStrict('maplibre-primary');
    expect(reg.getStatus().activeRendererCount).toBe(1);
    expect(reg.getStatus().activeOwnerId).toBe('maplibre-primary');

    expect(() => reg.acquireStrict('rogue-second-webgl')).toThrow(SingleWebGLViolationError);
    expect(reg.getStatus().activeRendererCount).toBe(1);

    let firstReleased = false;
    reg.releaseAll();
    const leaseA = reg.acquireStrict('maplibre-a', () => {
      firstReleased = true;
    });
    expect(leaseA.ownerId).toBe('maplibre-a');

    const leaseB = reg.handover('studio-3d');
    expect(firstReleased).toBe(true);
    expect(reg.getStatus().activeRendererCount).toBe(1);
    expect(reg.getStatus().activeOwnerId).toBe('studio-3d');

    lease1.release();
    leaseB.release();
    expect(reg.getStatus().activeRendererCount).toBe(0);
  });

  it('2. webglcontextlost olayı yakalanır ve <= 2000 ms içinde kayıpsız geri yüklenir', async () => {
    const canvas = document.createElement('canvas');
    let restoredCount = 0;
    let busRecoveryMs: number | null = null;

    const unsub = caelusEventBus.subscribe('webgl:context-recovered', (ev) => {
      busRecoveryMs = ev.recoveryMs;
    });

    const guard = attachWebGLContextLossGuard(canvas, {
      ownerId: 'test-iris-xe-canvas',
      maxRecoveryTimeoutMs: 2000,
      onRestoreScene: async () => {
        restoredCount += 1;
      },
    });

    const res = await guard.simulateContextLossAndRestore();
    expect(res.recovered).toBe(true);
    expect(res.recoveryMs).toBeLessThan(2000);
    expect(restoredCount).toBe(1);
    expect(busRecoveryMs).not.toBeNull();

    guard.detach();
    unsub();
  });

  it('3. Intel Iris Xe GpuBudgetGuard >= 45 FPS ve drawCalls < 120 kuralını denetler', () => {
    const budget = new GpuBudgetGuard();
    const healthy = budget.recordFrame({ fps: 58, drawCalls: 44 });
    expect(healthy.fpsCompliant).toBe(true);
    expect(healthy.drawCallsCompliant).toBe(true);
    expect(healthy.withinAllBudgets).toBe(true);
    expect(IRIS_XE_TARGET_MIN_FPS).toBe(45);
    expect(IRIS_XE_MAX_DRAW_CALLS).toBe(120);

    const overloaded = budget.recordFrame({ fps: 28, drawCalls: 135 });
    expect(overloaded.drawCallsCompliant).toBe(false);
    expect(overloaded.recommendedParticleScale).toBeLessThan(1.0);
  });

  it('4. AppShell >= %85 açık sahne, Space Zen Modu (%100), sıfır varsayılan gemi, sıfır jargon ve 127.0.0.1:8787 bekleme durumunu doğrular', async () => {
    expect(computeAppShellOpenSceneRatio(1920, 1080, false, false)).toBeGreaterThanOrEqual(0.85);
    expect(computeAppShellOpenSceneRatio(1920, 1080, false, true)).toBe(1.0);

    const { container } = render(
      React.createElement(AppShell, {
        route: null,
        selectedVessel: null,
        onSelectVessel: () => {},
        localSyncEndpoint: 'http://127.0.0.1:59999', // Kapalı yerel port testi
        renderSceneStage: () =>
          React.createElement(PhotoFallbackCard, { vessel: null }),
      })
    );

    expect(screen.getByTestId('carbon-56px-rail')).toBeInTheDocument();
    expect(screen.getByText('Select Vessel (IMO Registry)')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('local-sync-status-badge').textContent).toContain(
        'Awaiting Local Service'
      );
    });
    expect(findForbiddenJargon(container.textContent || '')).toEqual([]);

    // Space -> Zen Modu
    fireEvent.keyDown(window, { code: 'Space' });
    expect(screen.queryByTestId('carbon-56px-rail')).toBeNull();
    fireEvent.keyDown(window, { code: 'Space' });
    expect(screen.getByTestId('carbon-56px-rail')).toBeInTheDocument();

    // İzole Carbon dosyalarında BoxGeometry ve CylinderGeometry sıfırdır
    for (const relDir of ['src/core/webgl', 'src/map', 'src/studio3d', 'src/ui/layout']) {
      const absDir = path.resolve(process.cwd(), relDir);
      for (const f of fs.readdirSync(absDir)) {
        if (!/\.(ts|tsx)$/.test(f)) continue;
        const src = fs.readFileSync(path.join(absDir, f), 'utf8');
        expect(src).not.toMatch(/\bBoxGeometry\b/);
        expect(src).not.toMatch(/\bCylinderGeometry\b/);
      }
    }
  });
});
