import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StageGuard } from '../src/world/ui/StageGuard';

const NoWebGl = (): never => {
  throw new Error('Failed to initialize WebGL');
};

describe('the world stage in a browser that cannot draw it', () => {
  beforeEach(() => {
    window.location.hash = '';
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.location.hash = '';
  });

  it('opens the app from the site address instead of staying blank', async () => {
    render(<StageGuard landing><NoWebGl /></StageGuard>);
    await waitFor(() => expect(window.location.hash).toBe('#/home'));
  });

  it('says so, and offers the way home, where the world itself was asked for', () => {
    window.location.hash = '#/world';
    render(<StageGuard landing={false}><NoWebGl /></StageGuard>);
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(window.location.hash).toBe('#/world');
  });

  it('leaves a stage that draws alone', () => {
    render(<StageGuard landing><p>planet</p></StageGuard>);
    expect(screen.getByText('planet')).toBeTruthy();
    expect(window.location.hash).toBe('');
  });
});
