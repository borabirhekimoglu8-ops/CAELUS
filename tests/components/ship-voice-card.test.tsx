import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { I18nProvider } from '../../src/i18n';
import { ShipVoiceCard } from '../../src/components/fleet/ShipVoiceCard';

afterEach(() => cleanup());
const now = () => new Date('2026-12-21T12:00:00Z');

describe('ShipVoiceCard (Prompt 27 B.1)', () => {
  it('says plainly when there is nothing to say', async () => {
    render(
      <I18nProvider initialLocale="en">
        <ShipVoiceCard loadCertificates={() => []} loadLastFix={async () => null} now={now} />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getByTestId('ship-voice-card').textContent).toContain('Nothing to say'));
  });

  it('still shows certificate lines when the AIS request fails', async () => {
    render(
      <I18nProvider initialLocale="en">
        <ShipVoiceCard
          loadCertificates={() => [
            { id: 'a', imo: '9074729', kind: 'other', customTitle: null, number: null, issuedBy: null, issuedOn: null, expiresOn: '2026-12-31', createdAtUtc: '2026-12-01T00:00:00Z' },
          ]}
          loadLastFix={async () => Promise.reject(new Error('offline'))}
          now={now}
        />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getAllByTestId('ship-voice-line')).toHaveLength(1));
    expect(screen.getByTestId('ship-voice-line').textContent).toContain('expires in 10 days, on 2026-12-31');
  });
});
