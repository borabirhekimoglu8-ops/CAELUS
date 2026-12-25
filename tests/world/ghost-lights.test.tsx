import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setActiveLocale } from '../../src/i18n/activeLocale';
import { DEFAULT_CAELUS_FLAGS, readBrowserFeatureFlags } from '../../src/domain/flags/featureFlags';
import {
  formatUtcStamp,
  GHOST_LIGHT_LABEL,
  parseGhostLightPack,
  SENTINEL1_RESEARCH_BASELINE,
  type GhostLightFeed,
} from '../../src/world/data/ghostLights';
import { ghostLightFeatures, ghostLightPalette } from '../../src/world/layers/ghostLights';
import { GhostLightPanel } from '../../src/world/ui/GhostLightPanel';

const BANNED_ACCUSATION_RE = /\b(dark\s*ship|dark\s*vessel|karanlık\s*gemi|illegal|yasa\s*dışı|smuggl|kaçak|suspect|şüpheli|asistan|assistant)\b/i;

afterEach(() => {
  cleanup();
  setActiveLocale('en');
});

describe('Phase 10 — Sentinel-1 Ghost Lights contract & honesty', () => {
  it('enables sentinel1_ghost_lights by default with a URL/KV kill-switch', () => {
    expect(DEFAULT_CAELUS_FLAGS.sentinel1_ghost_lights).toBe(true);
    expect(readBrowserFeatureFlags('?flags=-sentinel1_ghost_lights').sentinel1_ghost_lights).toBe(false);
  });

  it('uses strictly non-accusatory labels across TR, EN, EL, FR', () => {
    expect(GHOST_LIGHT_LABEL.tr).toBe('denizde parlak cisim');
    expect(GHOST_LIGHT_LABEL.en).toBe('bright object at sea');
    for (const val of Object.values(GHOST_LIGHT_LABEL)) {
      expect(val.trim().length).toBeGreaterThan(0);
      expect(val).not.toMatch(BANNED_ACCUSATION_RE);
    }
  });

  it('parses a raw s1_cfar.py GeoJSON FeatureCollection and excludes pass-time AIS-matched objects', () => {
    const raw = {
      type: 'FeatureCollection',
      properties: {
        area: 'marmara_istanbul',
        scene: 'S1A_IW_GRDH_1SDV_20261218T155800',
        scene_utc: '2026-12-18T15:58:00Z',
        credit: 'Contains modified Copernicus Sentinel data 2026',
      },
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [28.91234, 40.88123] },
          properties: { size_px_20m: 8, peak_dn: 420, ais_matched: false },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [28.95, 40.91] },
          properties: { size_px_20m: 12, peak_dn: 510, ais_matched: true },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [999, 40.9] },
          properties: { size_px_20m: 4, peak_dn: 300, ais_matched: false },
        },
      ],
    };

    const parsed = parseGhostLightPack(raw);
    expect(parsed.status).toBe('ok');
    if (parsed.status !== 'ok') return;
    expect(parsed.scenes).toHaveLength(1);
    expect(parsed.scenes[0]!.sceneUtc).toBe('2026-12-18T15:58:00.000Z');
    expect(parsed.scenes[0]!.aisChecked).toBe(true);
    expect(parsed.detections).toHaveLength(1);
    expect(parsed.detections[0]).toMatchObject({
      area: 'marmara_istanbul',
      sceneId: 'S1A_IW_GRDH_1SDV_20261218T155800',
      lon: 28.91234,
      lat: 40.88123,
      sizePx20m: 8,
      peakDn: 420,
      aisMatchState: 'unmatched',
    });

    const fc = ghostLightFeatures(parsed.detections);
    expect(fc.features).toHaveLength(1);
    expect(fc.features[0]!.geometry).toEqual({ type: 'Point', coordinates: [28.91234, 40.88123] });
  });

  it('rejects undated scenes and returns an honest no_image state without inventing detections', () => {
    expect(parseGhostLightPack(null)).toEqual({ status: 'no_image', reason: null });
    expect(parseGhostLightPack({ status: 'no_image', reason: 'no IW GRD scene in the last 14 days' })).toEqual({
      status: 'no_image',
      reason: 'no IW GRD scene in the last 14 days',
    });
    expect(
      parseGhostLightPack({
        type: 'FeatureCollection',
        properties: { scene: 'S1A_TEST' },
        features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [28.9, 40.8] }, properties: {} }],
      })
    ).toEqual({ status: 'no_image', reason: null });
  });

  it('keeps bridge ghost-light palette strictly red-only for night vision', () => {
    const bridge = ghostLightPalette('bridge');
    expect(bridge.coreColor).toBe('#ff6a4d');
    expect(bridge.haloColor).toBe('#e86246');
    const day = ghostLightPalette('day');
    expect(day.strokeColor).toBe('#0a1f30');
  });

  it('records honest measured vs unverified false-alarm metrics from docs/research/sentinel1-dark-vessels.md', () => {
    expect(SENTINEL1_RESEARCH_BASELINE).toHaveLength(3);
    const istanbul = SENTINEL1_RESEARCH_BASELINE.find((r) => r.areaId === 'marmara_istanbul');
    expect(istanbul?.aisRecallPct).toBe(73.3);
    expect(istanbul?.objectsKept).toBe(381);
    for (const row of SENTINEL1_RESEARCH_BASELINE) {
      expect(row.handCheckedFalseAlarmPct).toBeNull();
      expect(row.handCheckedSamples).toBe(0);
      expect(row.handCheckTargetSamples).toBe(50);
    }
  });

  it('renders honest non-live notice, exact UTC timestamp, keyboard list, and false-alarm table with zero banned wording (TR & EN)', () => {
    const feed: GhostLightFeed = {
      status: 'ok',
      attribution: 'Contains modified Copernicus Sentinel data 2026',
      fetchedAtUtc: '2026-12-18T16:10:00Z',
      scenes: [
        {
          area: 'marmara_istanbul',
          sceneId: 'S1A_IW_GRDH_1SDV_20261218T155800',
          sceneUtc: '2026-12-18T15:58:00Z',
          detectionCount: 1,
          aisChecked: true,
          credit: 'Contains modified Copernicus Sentinel data 2026',
        },
      ],
      detections: [
        {
          id: 'S1A_IW_GRDH_1SDV_20261218T155800:0',
          area: 'marmara_istanbul',
          sceneId: 'S1A_IW_GRDH_1SDV_20261218T155800',
          sceneUtc: '2026-12-18T15:58:00Z',
          lon: 28.91234,
          lat: 40.88123,
          sizePx20m: 8,
          peakDn: 420,
          aisMatchState: 'unmatched',
          credit: 'Contains modified Copernicus Sentinel data 2026',
        },
      ],
    };

    const onPick = vi.fn();
    setActiveLocale('tr');
    const { container, rerender } = render(
      <GhostLightPanel feed={feed} selected={null} onPick={onPick} onClearSelected={vi.fn()} />
    );

    expect(screen.getByTestId('world-stage-ghost-not-live')).toHaveTextContent(/Canlı takip değildir/i);
    expect(screen.getByTestId('world-stage-ghost-coastal-note')).toHaveTextContent(/10m/i);
    expect(screen.getByTestId('world-stage-ghost-utc')).toHaveTextContent(formatUtcStamp('2026-12-18T15:58:00Z'));
    expect(container.textContent).toContain('denizde parlak cisim');
    expect(container.textContent).not.toMatch(BANNED_ACCUSATION_RE);

    fireEvent.click(screen.getByTestId('world-stage-ghost-list').querySelector('summary')!);
    fireEvent.click(screen.getByTestId('world-stage-ghost-item'));
    expect(onPick).toHaveBeenCalledWith(feed.detections[0]);

    fireEvent.click(screen.getByTestId('world-stage-ghost-review').querySelector('summary')!);
    expect(screen.getByTestId('world-stage-ghost-false-alarm-table')).toHaveTextContent('73.3%');
    expect(screen.getByTestId('world-stage-ghost-false-alarm-table')).toHaveTextContent('ölçülmedi (0/50)');
    expect(container.textContent).not.toMatch(BANNED_ACCUSATION_RE);

    setActiveLocale('en');
    rerender(<GhostLightPanel feed={{ status: 'no_image', reason: null }} selected={null} onPick={onPick} onClearSelected={vi.fn()} />);
    expect(screen.getByTestId('world-stage-ghost-no-image')).toHaveTextContent(/No Sentinel-1 radar image/i);
    expect(container.textContent).not.toMatch(BANNED_ACCUSATION_RE);
  });
});
