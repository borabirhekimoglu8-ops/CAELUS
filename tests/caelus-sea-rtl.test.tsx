import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CaelusSea } from '../src/components/caelus/CaelusSea';
import { I18nProvider } from '../src/i18n';

const now = `${new Date().toISOString().slice(0, 13)}:00:00Z`;
const grid = {
  status: 'ok',
  attribution: 'NOAA GFS-Wave',
  data: { version: 1, generated_utc: now, model: 'GFS-Wave', step_deg: 2.5, lat_min: 60, lon_min: -10, nlat: 1, nlon: 1, steps: [{ valid_utc: now, wave_height_m: [3.2] }] },
};

const show = async (locale: 'ar' | 'tr') => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(grid))));
  render(
    <I18nProvider initialLocale={locale}>
      <CaelusSea />
    </I18nProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('caelus-sea-wave').textContent).toContain('60°N 10°W'));
  return {
    wave: screen.getByTestId('caelus-sea-wave').textContent!,
    from: screen.getByTestId('caelus-sea-from'),
  };
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the sea lines in a right-to-left language', () => {
  it('sets the position, the source and the date apart in Arabic', async () => {
    const { wave, from } = await show('ar');
    await waitFor(() => expect(screen.getByTestId('caelus-sea-wave').textContent).toContain('\u206660°N 10°W\u2069'));
    expect(wave).toContain('60°N 10°W');
    const [source, date] = from.querySelectorAll('bdi');
    expect(source).toHaveAttribute('dir', 'ltr');
    expect(source.textContent).toBe('NOAA GFS-Wave');
    expect(date?.textContent).toBeTruthy();
  });

  it('leaves the Turkish line as it was', async () => {
    const { wave } = await show('tr');
    expect(wave).not.toMatch(/[\u2066\u2069]/);
  });
});
