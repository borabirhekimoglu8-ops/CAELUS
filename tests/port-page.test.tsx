import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../src/i18n';
import { SeferWorkspaceHeader } from '../src/components/objects/SeferWorkspaceHeader';
import { PortPage } from '../src/screens/port/PortPage';
import { parseAgents, parseRequirements, parseSea } from '../src/screens/port/portLive';
import { LOADING, type PortLive } from '../src/screens/port/usePortLive';

const PORT = { unlocode: 'NLRTM', name: 'Rotterdam', country: 'NL', lat: 51.95, lon: 4.13 };
const SILENT: PortLive = { ships: null, sea: null, entry: null, agents: null, activity: null, straits: null, warnings: null };
const show = (live: PortLive, port: typeof PORT | null = PORT, shipImo: string | null = null, onChoose = vi.fn()) => {
  render(
    <I18nProvider initialLocale="en">
      <PortPage port={port} live={live} shipImo={shipImo} focus={null} onChoose={onChoose} />
    </I18nProvider>
  );
  return onChoose;
};

afterEach(cleanup);

describe('port page', () => {
  it('says unknown for every source that did not answer, and never "no warnings" or zero', () => {
    show(SILENT);
    expect(screen.getByTestId('port-headline')).toHaveTextContent('The ships off this port are not known right now.');
    for (const id of ['ships', 'wave', 'wind', 'warnings']) expect(screen.getByTestId(`port-number-${id}`)).toHaveTextContent('—');
    expect(screen.getByTestId('port-warnings-card')).toHaveTextContent('Unknown');
    expect(screen.getByTestId('port-warnings-card')).not.toHaveTextContent('No active');
    expect(screen.getByTestId('port-agents-card')).toHaveTextContent('Unknown');
  });

  it('says it is loading, not unknown, before the sources answer', () => {
    show(LOADING);
    expect(screen.getByTestId('port-headline')).toHaveTextContent('Reading the sources…');
  });

  it('counts papers only for a chosen ship', () => {
    const port = { authority: null, pscRegime: null };
    show({ ...SILENT, entry: parseRequirements({ ok: true, port, summary: null, requirements: [] }) });
    expect(screen.queryByTestId('port-number-papers')).toBeNull();
    cleanup();
    show({ ...SILENT, entry: parseRequirements({ ok: true, port, summary: { required: 7, conditional: 2 }, requirements: [{ id: 'a', title: { en: 'Tonnage Certificate' }, status: 'required' }] }) }, PORT, '9839430');
    expect(screen.getByTestId('port-number-papers')).toHaveTextContent('7');
    expect(screen.getByTestId('port-entry-req-card')).toHaveTextContent('Tonnage Certificate');
  });

  it('shows the first records and the rest after one press', () => {
    const entities = Array.from({ length: 9 }, (_, i) => ({ id: `e${i}`, kind: 'agent', name: `Agency ${i}`, verdict: { verified: false }, evidence: [] }));
    show({ ...SILENT, agents: parseAgents({ ok: true, entities }) });
    const card = within(screen.getByTestId('port-agents-card'));
    expect(card.queryByText('Agency 8')).toBeNull();
    fireEvent.click(card.getByText('All 9 records'));
    expect(card.getByText('Agency 8')).toBeTruthy();
  });

  it('draws the sea curve with its highest hour', () => {
    const hourly = [1, 1.4, 2.2, 1.1].map((waveHeightM, i) => ({ timeUtc: `2026-12-22T0${i}:00:00Z`, waveHeightM, windKn: 10 }));
    show({ ...SILENT, sea: parseSea({ ok: true, current: { waveHeightM: 1, windKn: 9 }, hourly }) });
    expect(screen.getByTestId('port-sea-curve')).toHaveTextContent('2.2 m');
  });

  it('assumes no port and asks for one', () => {
    const onChoose = show(LOADING, null);
    expect(screen.queryByTestId('port-warnings-card')).toBeNull();
    fireEvent.change(screen.getByTestId('canonical-port-selector'), { target: { value: 'SGSIN' } });
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ unlocode: 'SGSIN' }));
  });

  it('keeps the port, voyage and start tabs, and hands a chosen port to the voyage', () => {
    const onDest = vi.fn();
    render(
      <I18nProvider initialLocale="en">
        <SeferWorkspaceHeader seaPage onSelectDestinationPort={onDest} />
      </I18nProvider>
    );
    fireEvent.change(screen.getByTestId('canonical-port-selector'), { target: { value: 'SGSIN' } });
    expect(onDest).toHaveBeenCalledWith(expect.objectContaining({ unlocode: 'SGSIN' }));
    expect(screen.getByTestId('canonical-port-page')).toHaveAttribute('data-port-unlocode', 'SGSIN');
    fireEvent.click(screen.getByTestId('sefer-tab-voyage'));
    expect(screen.getByTestId('canonical-voyage-page')).toBeTruthy();
    fireEvent.click(screen.getByTestId('sefer-tab-wizard'));
    expect(screen.getByTestId('sefer-baslat-wizard')).toBeTruthy();
  });
});
