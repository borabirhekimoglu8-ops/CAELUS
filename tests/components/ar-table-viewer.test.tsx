import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/i18n';
import { ArTableViewer } from '../../src/components/ar/ArTableViewer';

afterEach(() => cleanup());

describe('ArTableViewer (Prompt 27 B.7)', () => {
  it('says there is no WebXR and that 3D drawing could not start, without crashing, where neither exists', async () => {
    const onClose = vi.fn();
    render(
      <I18nProvider initialLocale="en">
        <ArTableViewer glbBuffer={new ArrayBuffer(8)} loaMeters={126} vesselName="EGE KARA" onClose={onClose} />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getByTestId('ar-table-support').textContent).toContain('no WebXR'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/WebGL|could not be opened/));
    expect(screen.queryByTestId('ar-table-start')).toBeNull();
    screen.getByTestId('ar-table-close').click();
    expect(onClose).toHaveBeenCalled();
  });
});
