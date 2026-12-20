import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { WithCaelus, buildTestContext } from '../helpers/caelusTestContext';
import { LaytimeDeskView } from '../../src/ui/operations/LaytimeDemurrageDesk';

// Prompt 23.4: the desk counts demurrage up to the current minute for a vessel still working.
describe('laytime desk live counter', () => {
  it('hides the completion field and shows the running figure while the vessel is still working', () => {
    render(
      <WithCaelus ctx={buildTestContext()}>
        <LaytimeDeskView />
      </WithCaelus>
    );
    expect(screen.getByTestId('laytime-completion')).toBeInTheDocument();
    expect(screen.queryByTestId('laytime-live-counter')).toBeNull();

    fireEvent.click(screen.getByTestId('laytime-ongoing'));

    expect(screen.queryByTestId('laytime-completion')).toBeNull();
    const counter = screen.getByTestId('laytime-live-counter');
    // The sample SOF starts on 16 Nov 2026, so by the test clock (1 Dec 2026) laytime has run out.
    expect(counter.textContent).toMatch(/\$[\d,.]+/);
    expect(counter.textContent).not.toMatch(/NaN|undefined/);
  });
});
