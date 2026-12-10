import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearModelIssues,
  describeError,
  getModelIssues,
  isNotFoundError,
  latestModelIssueId,
  reportModelIssue,
  subscribeModelIssues,
} from '../../src/three/modelLoadDiagnostics';
import { loadImoVesselGlbFromVault } from '../../src/three/glbVault';

afterEach(() => {
  clearModelIssues();
  vi.unstubAllGlobals();
});

describe('3D model load diagnostics', () => {
  it('records issues, scopes them by id/imo and notifies subscribers', () => {
    const seen: string[] = [];
    const off = subscribeModelIssues((i) => seen.push(i.message));
    const before = latestModelIssueId();
    reportModelIssue({ stage: 'class-glb', imo: '9876543', message: 'class model missing' });
    reportModelIssue({ stage: 'decode', subjectKey: 'ais:1', message: 'bad glb', error: new TypeError('boom') });
    off();
    reportModelIssue({ stage: 'render', message: 'after unsubscribe' });

    expect(seen).toEqual(['class model missing', 'bad glb']);
    expect(getModelIssues({ imo: '9876543' })).toHaveLength(1);
    const decode = getModelIssues({ subjectKey: 'ais:1' })[0];
    expect(decode.detail).toBe('TypeError: boom');
    expect(getModelIssues({ sinceId: before })).toHaveLength(3);
  });

  it('treats OPFS/IDB NotFoundError as a cache miss, not a failure', () => {
    expect(isNotFoundError({ name: 'NotFoundError', message: 'x' })).toBe(true);
    expect(isNotFoundError(new Error('quota'))).toBe(false);
    expect(describeError({ name: 'QuotaExceededError', message: 'full' })).toBe('QuotaExceededError: full');
  });

  it('reports why the vault could not produce a GLB instead of failing silently', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).startsWith('/api/glb-vault-status/')) throw new TypeError('Failed to fetch');
        // SPA fallback: the static host answers a missing model with index.html
        return new Response('<!doctype html>', { status: 200, headers: { 'content-type': 'text/html' } });
      })
    );
    const vessel = {
      imo: '9999998',
      name: 'TEST',
      hullType: 'BULK_CARRIER',
      loaMeters: 180,
      beamMeters: 30,
      draftMeters: 10,
    } as never;
    await loadImoVesselGlbFromVault('9999998', vessel).catch(() => null);

    const stages = getModelIssues({ imo: '9999998' }).map((i) => `${i.stage}:${i.message}`);
    expect(stages.some((s) => s.startsWith('backend-vault:backend vault unreachable'))).toBe(true);
    expect(stages.some((s) => s.startsWith('class-glb:') && s.includes('HTML page'))).toBe(true);
  });
});
