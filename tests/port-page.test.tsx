import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../src/i18n';
import { SeferWorkspaceHeader } from '../src/components/objects/SeferWorkspaceHeader';
import { PortPage } from '../src/screens/port/PortPage';
import { parseAgents, parseRequirements, parseSea } from '../src/screens/port/portLive';
import type { Office } from '../src/domain/agents/officeRules';
import { parseWorking } from '../src/screens/port/portAgents';
import { LOADING, type PortLive } from '../src/screens/port/usePortLive';

const PORT = { unlocode: 'NLRTM', name: 'Rotterdam', country: 'NL', lat: 51.95, lon: 4.13 };
const SILENT: PortLive = { ships: null, sea: null, entry: null, agents: null, working: null, offices: null, mapped: null, places: null, nearby: null, openSea: null, activity: null, straits: null, warnings: null };
const show = (live: PortLive, port: typeof PORT | null = PORT, shipImo: string | null = null, onChoose = vi.fn()) => {
  render(
    <I18nProvider initialLocale="en">
      <PortPage port={port} live={live} shipImo={shipImo} focus={null} onChoose={onChoose} />
    </I18nProvider>
  );
  return onChoose;
};

Element.prototype.scrollIntoView ??= vi.fn();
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
    fireEvent.click(card.getByTestId('agent-view-records'));
    expect(card.queryByText('Agency 8')).toBeNull();
    fireEvent.click(card.getByText('All 9 records'));
    expect(card.getByText('Agency 8')).toBeTruthy();
  });

  it('lists working agents with their ships and firms, and small offices with a phone and a date', () => {
    const working = parseWorking({
      ok: true,
      sources: [{ id: 'PORT_LINEUP_EXTRACTOR', ok: true, has_config: true }],
      lineup_calls: ['ELBMOON', 'AAVA', 'ISTRIA', 'VALA'].map((vesselName) => ({ agentName: 'C & C Port Agency', operatorName: 'Nordic Lines', vesselName })),
    });
    const office: Office = { id: 'o', name: 'Kleine Cargadoor', role: 'agent', lat: 51.96, lon: 4.14, tel: '+31 10 000', seen: '2026-12-07', unsure: true };
    show({ ...SILENT, working, offices: { release: '2026-12-16.0', offices: [office] } });
    const card = within(screen.getByTestId('port-agents-card'));
    expect(screen.getByTestId('port-number-agents')).toHaveTextContent('1');
    expect(card.getAllByTestId('agent-row')).toHaveLength(1);
    expect(card.getByTestId('agent-row')).toHaveTextContent('4 ships');
    expect(card.getByTestId('agent-row')).toHaveTextContent('Works for: Nordic Lines');
    fireEvent.change(card.getByTestId('agent-search'), { target: { value: 'cargadoor' } });
    const row = card.getByTestId('agent-row');
    expect(row).toHaveTextContent('one weak listing');
    expect(within(row).getByText('+31 10 000')).toHaveAttribute('href', 'tel:+3110000');
    fireEvent.click(within(row).getByText('Show on the map'));
    expect(screen.getByTestId('port-agent-line')).toHaveTextContent('Kleine Cargadoor');
  });

  it('names the port that publishes the ship list and links its licence', () => {
    const working = parseWorking({
      ok: true,
      sources: [{ id: 'PORT_LINEUP_EXTRACTOR', ok: true, has_config: true, name: 'Port de Barcelona Open Data', page_url: 'https://port.example/list', licence: 'CC BY-SA 4.0', licence_url: 'https://creativecommons.org/licenses/by-sa/4.0/' }],
      lineup_calls: [{ agentName: 'ALFASHIP MARITIME SERVICES SL', operatorName: null, vesselName: 'SHIP ONE' }],
    });
    show({ ...SILENT, working });
    const card = within(screen.getByTestId('port-agents-card'));
    expect(card.getByText('Port de Barcelona Open Data')).toHaveAttribute('href', 'https://port.example/list');
    expect(card.getByText('CC BY-SA 4.0')).toHaveAttribute('href', 'https://creativecommons.org/licenses/by-sa/4.0/');
  });

  it('does not guess who works with whom when the port publishes no ship list', () => {
    const working = parseWorking({ ok: true, sources: [{ id: 'PORT_LINEUP_EXTRACTOR', ok: false, has_config: false }] });
    show({ ...SILENT, working, offices: { release: '2026-12-16.0', offices: [] }, mapped: [] });
    expect(screen.getByTestId('port-agents-card')).toHaveTextContent('does not publish which agent handles which ship');
    expect(screen.getByTestId('port-number-agents')).toHaveTextContent('—');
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

  it('gives every facility on the coast its nearest agent, and never calls it the facility\'s own', () => {
    const office = (id: string, name: string, lat: number): Office => ({ id, name, role: 'agent', lat, lon: 4.1, tel: '+31 10 111' }) as Office;
    const nearby = [office('far', 'Far Agency', 53), office('near', 'Near Agency', 51.9)].map((o) => ({ ...o, nm: 0 }));
    const places = [
      { name: 'Stenaterminal', kind: 'terminal' as const, lat: 51.97, lon: 4.12, nm: 1.2 },
      { name: 'Kleine Steiger', kind: 'pier' as const, lat: 51.9, lon: 4.1, nm: 3 },
    ];
    show({ ...SILENT, places, nearby });
    const card = within(screen.getByTestId('port-coast-card'));
    expect(screen.getByTestId('port-number-places')).toHaveTextContent('2');
    expect(card.getAllByTestId('coast-row')).toHaveLength(2);
    for (const row of card.getAllByTestId('coast-row')) expect(row).toHaveTextContent('Near Agency');
    expect(screen.getByTestId('port-coast-card')).toHaveTextContent('does not mean that the agent works for the facility');
    fireEvent.click(card.getByTestId('coast-kind-pier'));
    expect(card.getAllByTestId('coast-row')).toHaveLength(1);
    fireEvent.change(card.getByTestId('coast-search'), { target: { value: 'stena' } });
    fireEvent.click(card.getByRole('button', { name: 'Show Stenaterminal on the map' }));
    expect(screen.getByTestId('port-place-card')).toHaveTextContent('Stenaterminal');
    fireEvent.click(within(screen.getByTestId('port-place-card')).getByRole('button', { name: /close/i }));
    expect(screen.queryByTestId('port-place-card')).toBeNull();
  });

  it('falls back to the open sea for the wave height, and says how far away that is', () => {
    show({ ...SILENT, openSea: { heightM: 0.8, nm: 104.8, source: 'NOAA GFS-Wave' } });
    expect(screen.getByTestId('port-number-wave')).toHaveTextContent('0.8 m');
    expect(screen.getByTestId('port-number-wave')).toHaveTextContent('open sea, 105 nm away');
  });
});
