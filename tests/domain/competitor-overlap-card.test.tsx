import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../src/i18n';
import { CompetitorOverlapCard } from '../../src/views/FleetStudio/CompetitorOverlapCard';
import type { CompetitorOverlapReply } from '../../src/contracts/companyApi';

describe('CompetitorOverlapCard (prompt 26.4 / 22.2)', () => {
  it('shows the real N-day early window and competitor reason without inventing 90 days', async () => {
    const reply: CompetitorOverlapReply = {
      ok: true,
      companyId: 'cmp_alpha',
      windowDays: 12,
      targetWindowDays: 90,
      early: true,
      totalCompanyCalls: 8,
      competitors: [
        {
          companyId: 'cmp_beta',
          legalName: 'Beta Feribot İşletmesi',
          shortCode: 'BETA',
          overlapPct: 75,
          matchedCompanyCalls: 6,
          sharedCells: 2,
          sharedPorts: 2,
          sharedWeeks: 4,
          typeGroups: ['roro'],
          reason: 'Aynı 2 limanda, Ro-Ro, son 12 günde 4 ortak hafta',
        },
      ],
    };

    render(
      <I18nProvider initialLocale="tr">
        <CompetitorOverlapCard
          companyId="cmp_alpha"
          shipCount={3}
          loadOverlap={async () => reply}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('competitor-overlap-row-cmp_beta')).toBeTruthy();
    });

    expect(screen.getByTestId('competitor-overlap-early')).toBeTruthy();
    expect(screen.getByTestId('competitor-overlap-window').textContent).toContain('son 12 günlük kayda göre');
    expect(screen.getByTestId('competitor-overlap-row-cmp_beta').textContent).toContain(
      'Aynı 2 limanda, Ro-Ro, son 12 günde 4 ortak hafta'
    );
  });
});
