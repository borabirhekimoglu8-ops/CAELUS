// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorldClock } from '../../src/world/time/worldTime';
import { TimeLever } from '../../src/world/ui/TimeLever';

const HOUR = 3_600_000;

describe('world clock', () => {
  it('starts live at the anchor and moves both ways', () => {
    const clock = createWorldClock(() => 1_000 * HOUR);
    expect(clock.get()).toEqual({ anchorMs: 1_000 * HOUR, offsetH: 0, atMs: 1_000 * HOUR, mode: 'live' });
    clock.setOffsetH(-5);
    expect(clock.get()).toMatchObject({ offsetH: -5, atMs: 995 * HOUR, mode: 'past' });
    clock.setOffsetH(24);
    expect(clock.get()).toMatchObject({ offsetH: 24, atMs: 1_024 * HOUR, mode: 'future' });
  });

  it('keeps the anchor while the lever moves and takes a new one on going live', () => {
    let t = 10 * HOUR;
    const clock = createWorldClock(() => t);
    t = 12 * HOUR;
    clock.setOffsetH(-1);
    expect(clock.get().atMs).toBe(9 * HOUR);
    expect(clock.now()).toBe(12 * HOUR);
    clock.goLive();
    expect(clock.get()).toMatchObject({ anchorMs: 12 * HOUR, offsetH: 0, mode: 'live' });
  });

  it('tells listeners only about real changes, and keeps the snapshot otherwise', () => {
    const clock = createWorldClock(() => 0);
    const listener = vi.fn();
    const stop = clock.subscribe(listener);
    const first = clock.get();
    clock.setOffsetH(0);
    clock.setOffsetH(-0);
    clock.setOffsetH(Number.NaN);
    clock.goLive();
    expect(listener).not.toHaveBeenCalled();
    expect(clock.get()).toBe(first);
    clock.setOffsetH(6);
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    clock.setOffsetH(1);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('time lever', () => {
  afterEach(cleanup);

  const props = {
    offsetH: 0,
    minOffsetH: -48,
    maxOffsetH: 24,
    format: (h: number) => (h === 0 ? 'now' : `${h} h`),
    ariaLabel: 'Time',
    valueTestId: 'value',
    sliderTestId: 'slider',
  };

  it('shows both ends and the position, and reports the raw value', () => {
    const onMove = vi.fn();
    render(<TimeLever {...props} onMove={onMove} />);
    expect(screen.getByTestId('value').textContent).toBe('now');
    expect(screen.getByText('-48 h')).toBeTruthy();
    expect(screen.getByText('24 h')).toBeTruthy();
    fireEvent.change(screen.getByTestId('slider'), { target: { value: '-12' } });
    expect(onMove).toHaveBeenCalledWith(-12);
  });

  it('cannot be moved with no history and no measured horizon', () => {
    render(<TimeLever {...props} minOffsetH={0} maxOffsetH={0} onMove={() => {}} />);
    expect((screen.getByTestId('slider') as HTMLInputElement).disabled).toBe(true);
  });
});
