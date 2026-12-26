import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { RouteFlatFallback } from '../src/components/route/RouteFlatFallback';
import type { ComputedSeaRoute } from '../src/routing/maritimeSeaRouter';

afterEach(cleanup);

const route = {
  pathCoords: [[26.98, 37.76], [24.6, 38.9], [22.95, 39.35]],
  origin: { name: 'Samos (Vathy)', breakwaterExit: [26.98, 37.76] },
  destination: { name: 'Volos', breakwaterExit: [22.95, 39.35] },
} as unknown as ComputedSeaRoute;

describe('the flat drawing that stands in for the 3D chart', () => {
  it('says when it is on screen and when it is gone, and offers another try', () => {
    const onShown = vi.fn();
    const onRetry = vi.fn();
    const { unmount } = render(<RouteFlatFallback route={route} onRetry={onRetry} onShown={onShown} />);
    expect(onShown).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByTestId('route-flat-retry'));
    expect(onRetry).toHaveBeenCalledOnce();
    unmount();
    expect(onShown).toHaveBeenLastCalledWith(false);
  });

  it('writes each port towards the middle, so a name at the edge stays inside', () => {
    render(<RouteFlatFallback route={route} onRetry={() => undefined} />);
    expect(screen.getByText('Samos (Vathy)').getAttribute('text-anchor')).toBe('end');
    expect(screen.getByText('Volos').getAttribute('text-anchor')).toBe('start');
  });
});

describe('the top bar', () => {
  it('brings its own colours, so it is readable on a page that no other screen came before', () => {
    expect(readFileSync('src/components/frame/frame.css', 'utf8')).toContain("@import '../../styles/sea-palette.css';");
  });

  it('leaves the sea dark where it cannot be drawn, as the words over it are light then', () => {
    expect(readFileSync('src/sea/horizon-sea.css', 'utf8')).toMatch(/\.horizon-sea \{[^}]*background: #040b14;/);
  });
});
