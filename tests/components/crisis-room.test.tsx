import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/i18n';
import { CrisisRoomPanel } from '../../src/components/crisis/CrisisRoomDrawer';

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

describe('CrisisRoomPanel (Prompt 27 B.3)', () => {
  it('opens an incident, marks ships, finds nearest ports and logs the timeline without contacting anyone', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const loadPorts = vi.fn(async () => [
      { unlocode: 'GRSMI', name: 'Samos', country: 'GR', lat: 37.75, lon: 26.98, functionCode: '1-------' },
    ]);
    render(
      <I18nProvider initialLocale="en">
        <CrisisRoomPanel fleet={[{ imo: '9074729', name: 'EGE KARA' }]} loadPorts={loadPorts} now={() => new Date('2026-12-21T18:00:00Z')} />
      </I18nProvider>
    );
    fireEvent.change(screen.getByTestId('crisis-new-title'), { target: { value: 'Engine failure off Samos' } });
    fireEvent.click(screen.getByTestId('crisis-open'));
    fireEvent.click(screen.getByTestId('crisis-ship-9074729'));
    fireEvent.change(screen.getByTestId('crisis-lat'), { target: { value: '37.76' } });
    fireEvent.change(screen.getByTestId('crisis-lon'), { target: { value: '27.0' } });
    fireEvent.click(screen.getByTestId('crisis-set-position'));
    await waitFor(() => expect(screen.getByTestId('crisis-nearest-ports').textContent).toContain('Samos (GRSMI, GR)'));
    fireEvent.change(screen.getByTestId('crisis-contact-name'), { target: { value: 'DPA' } });
    fireEvent.change(screen.getByTestId('crisis-contact-phone'), { target: { value: '+90 532 000 00 00' } });
    fireEvent.click(screen.getByTestId('crisis-add-contact'));
    expect(screen.getByTestId('crisis-contact').querySelector('a')?.getAttribute('href')).toBe('tel:+905320000000');
    fireEvent.change(screen.getByTestId('crisis-entry-input'), { target: { value: 'Tug requested by master.' } });
    fireEvent.click(screen.getByTestId('crisis-add-entry'));
    expect(screen.getAllByTestId('crisis-timeline-entry')[0].textContent).toContain('Tug requested by master.');
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
