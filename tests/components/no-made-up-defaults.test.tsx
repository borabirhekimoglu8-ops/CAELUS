import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CanonicalShipPageCard } from '../../src/components/objects/CanonicalShipPageCard';
import { lookupWpiPort } from '../../src/domain/ports/wpiIndex';
import { OBJECTS_COPY_BY_LOCALE } from '../../src/domain/objects/objectsCopy';
import { I18nProvider } from '../../src/i18n';

const copy = OBJECTS_COPY_BY_LOCALE.en;
const ship = {
  imo: '9074729',
  name: 'Diamond A',
  flagIso2: 'PW',
  shipType: 'CARGO_TANKER',
  loaMeters: 159.9,
  beamMeters: 24.6,
  draftMeters: 9.1,
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('screens do not fill gaps with values of their own', () => {
  it('names no next port when none is chosen, and does not call entry allowed without berth facts', () => {
    const { container } = render(
      <I18nProvider initialLocale="en">
        <CanonicalShipPageCard ship={ship} />
      </I18nProvider>,
    );
    expect(container.textContent).not.toContain('GRPIR');
    expect(container.textContent).toContain(copy.shipReadinessUnknown);
    expect(container.textContent).not.toContain(copy.shipReadinessAllowed);
  });

  it('shows the port the user chose', () => {
    render(
      <I18nProvider initialLocale="en">
        <CanonicalShipPageCard ship={ship} destinationUnlocode="SGSIN" destinationName="Singapore" />
      </I18nProvider>,
    );
    expect(screen.getByText(/^Singapore · /)).toBeInTheDocument();
  });

  it('treats a World Port Index tide of 0 as not given', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json({ editionDate: '2026', sourceUrl: '', ports: { FRBOD: { tideRangeM: 0 }, KRINC: { tideRangeM: 2.7 } } }),
    );
    expect((await lookupWpiPort('FRBOD'))?.record.tideRangeM).toBeNull();
    expect((await lookupWpiPort('KRINC'))?.record.tideRangeM).toBe(2.7);
  });
});
