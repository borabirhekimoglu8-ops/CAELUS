import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CaelusBrandMark } from '../src/components/CaelusBrandMark';
import { PortholeEmblem } from '../src/components/brand/PortholeEmblem';
import { I18nProvider } from '../src/i18n';
import {
  crescentSignedDistance,
  extractSacredEmblem,
  loadSacredEmblem,
  openingPoseAt,
  portholeLightFromSun,
  portholePalette,
  resetSacredEmblemCacheForTests,
  ridgeHalfThickness,
  sampleCubicPath,
} from '../src/sea/emblem';

const SACRED_SVG_PATH = path.resolve(process.cwd(), 'public', 'brand', 'caelus-logo.svg');
const SACRED_SHA256 = 'fa306955bd197c650ff1a8714579b8866f62b961c21b9998db68f629b378c416';

afterEach(() => {
  cleanup();
  resetSacredEmblemCacheForTests();
  document.documentElement.removeAttribute('data-lighting');
  document.documentElement.removeAttribute('data-bridge-night');
});

describe('porthole emblem (K2)', () => {
  it('reads all three crescent paths, gradients, and 12 compass ticks from the byte-identical caelus-logo.svg', () => {
    const raw = fs.readFileSync(SACRED_SVG_PATH);
    expect(crypto.createHash('sha256').update(raw).digest('hex')).toBe(SACRED_SHA256);

    const parsed = extractSacredEmblem(raw.toString('utf8'));
    expect(parsed).not.toBeNull();
    expect(parsed!.viewBox).toEqual([0, 0, 256, 256]);
    expect(parsed!.crescents).toHaveLength(3);
    expect(parsed!.crescents[0].stops[0].color).toBe('#2279CA');
    expect(parsed!.crescents[1].stops[1].color).toBe('#C4A66F');
    expect(parsed!.crescents[2].stops[0].color).toBe('#FCF3DC');
    expect(parsed!.ticks).toHaveLength(12);
    expect(parsed!.ticks.filter((t) => t.cardinal)).toHaveLength(4);
    expect(parsed!.ticks.filter((t) => !t.cardinal)).toHaveLength(8);
  });

  it('computes signed distances and ridge thickness across the three crescents, and rejects malformed SVG input', () => {
    const svgText = fs.readFileSync(SACRED_SVG_PATH, 'utf8');
    const parsed = extractSacredEmblem(svgText)!;
    const outerRing = sampleCubicPath(parsed.crescents[0].d, 24);
    const middleRing = sampleCubicPath(parsed.crescents[1].d, 24);
    const innerRing = sampleCubicPath(parsed.crescents[2].d, 24);

    // Inside the outer sapphire crescent spine (x=48, y=128) -> negative signed distance and raised ridge.
    const dInsideOuter = crescentSignedDistance(outerRing, 48, 128);
    expect(dInsideOuter).toBeLessThan(-4);
    expect(ridgeHalfThickness(dInsideOuter)).toBeGreaterThan(4.5);

    // Dead-centre under the inner crescent arch (x=132, y=150) -> outside all three crescents (> 0).
    expect(crescentSignedDistance(outerRing, 132, 150)).toBeGreaterThan(0);
    expect(crescentSignedDistance(middleRing, 132, 150)).toBeGreaterThan(0);
    expect(crescentSignedDistance(innerRing, 132, 150)).toBeGreaterThan(0);
    expect(ridgeHalfThickness(3.5)).toBe(0);

    // Fail-closed on empty, non-SVG, missing gradients, or truncated paths.
    expect(extractSacredEmblem('')).toBeNull();
    expect(extractSacredEmblem('<svg viewBox="0 0 256 256"><path d="M 0 0 Z"/></svg>')).toBeNull();
    expect(
      extractSacredEmblem(
        '<svg viewBox="0 0 0 256"><path d="M 1 1 C 2 2, 3 3, 4 4 Z" fill="url(#missing)"/></svg>'
      )
    ).toBeNull();
    expect(sampleCubicPath('invalid')).toEqual([]);
  });

  it('loads the SVG once through an injected fetcher and returns null cleanly when offline or HTTP 404', async () => {
    const svgText = fs.readFileSync(SACRED_SVG_PATH, 'utf8');
    const okFetch = async () => new Response(svgText, { status: 200 });
    const ok = await loadSacredEmblem('/brand/caelus-logo.svg', okFetch as typeof fetch);
    expect(ok?.crescents).toHaveLength(3);

    const notFoundFetch = async () => new Response('Not found', { status: 404 });
    expect(await loadSacredEmblem('/brand/caelus-logo.svg', notFoundFetch as typeof fetch)).toBeNull();

    const offlineFetch = async () => {
      throw new Error('Network down');
    };
    expect(await loadSacredEmblem('/brand/caelus-logo.svg', offlineFetch as typeof fetch)).toBeNull();
  });

  it('adapts porthole light to day/dusk/night/bridge with zero blue channel in bridge night-vision mode', () => {
    expect(portholeLightFromSun(0.35, false)).toBe('day');
    expect(portholeLightFromSun(0.02, false)).toBe('dusk');
    expect(portholeLightFromSun(-0.25, false)).toBe('night');
    expect(portholeLightFromSun(0.45, true)).toBe('bridge');

    const bridge = portholePalette('bridge');
    for (const [key, hex] of Object.entries(bridge)) {
      if (key === 'mode') continue;
      expect(hex, `bridge ${key} must be #RRGGBB with BB=00`).toMatch(/^#[0-9A-F]{4}00$/i);
    }
  });

  it('holds the opening horizon pose completely still under prefers-reduced-motion and rises smoothly otherwise', () => {
    expect(openingPoseAt(0, true)).toEqual({
      risePx: 0,
      yawDeg: 0,
      scale: 1,
      reflectionOpacity: 0.55,
    });
    const start = openingPoseAt(0, false);
    const mid = openingPoseAt(0.5, false);
    const end = openingPoseAt(1, false);
    expect(start.risePx).toBeGreaterThan(mid.risePx);
    expect(mid.risePx).toBeGreaterThan(end.risePx);
    expect(end.risePx).toBe(0);
    expect(end.yawDeg).toBeCloseTo(0, 6);
    expect(end.scale).toBeCloseTo(1, 6);
  });

  it('renders PortholeEmblem with zero canvas elements, tracks DOM lighting, and preserves report + ECDIS SVG variants', async () => {
    document.documentElement.setAttribute('data-lighting', 'day');
    const { container } = render(
      <I18nProvider initialLocale="tr">
        <PortholeEmblem size={34} imgTestId="test-porthole-img" />
        <CaelusBrandMark variant="report" />
        <CaelusBrandMark variant="rail" lightingMode="night" />
      </I18nProvider>
    );

    expect(container.querySelectorAll('canvas')).toHaveLength(0);
    const porthole = screen.getByTestId('caelus-porthole-emblem');
    expect(porthole.getAttribute('data-porthole-mode')).toBe('day');
    expect(screen.getByTestId('test-porthole-img').getAttribute('src')).toBe('/brand/caelus-logo.svg');

    await act(async () => {
      document.documentElement.setAttribute('data-bridge-night', 'true');
      await Promise.resolve();
    });
    expect(porthole.getAttribute('data-porthole-mode')).toBe('bridge');

    // Report letterhead keeps the flat original SVG (no porthole overlay).
    const reportBrand = screen.getByTestId('caelus-report-brand');
    expect(reportBrand.querySelector('.caelus-porthole-layer')).toBeNull();
    expect(reportBrand.querySelector('img')?.getAttribute('src')).toBe('/brand/caelus-logo.svg');

    // Explicit ECDIS lightingMode keeps its dedicated ECDIS SVG variant untouched.
    const railEcdis = screen.getByTestId('caelus-rail-brand');
    expect(railEcdis.querySelector('.caelus-porthole-layer')).toBeNull();
    expect(railEcdis.querySelector('img')?.getAttribute('src')).toBe('/brand/caelus-logo-night.svg');
  });
});
