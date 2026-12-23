import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { I18nProvider } from '../src/i18n';
import {
  evaluateTrustEvidence,
  formatStaleDisclosure,
  evaluateCertificateRingState,
  resolveFlagPaletteStrip,
} from '../src/domain/trust/trustModel';
import type { ShipCertificate } from '../src/domain/portEntry/certificateTracker';
import { parseCoreDeterministicIntent } from '../src/domain/coreBar/coreQueryRouter';
import { VERIFIED_MARITIME_PORTS } from '../src/data/portsRegistry';
import { TrustDot } from '../src/components/ui/TrustDot';
import { SkeletonCard } from '../src/components/ui/SkeletonCard';
import { AskCoreContextButton } from '../src/components/ui/AskCoreContextButton';
import { SeferWorkspaceHeader } from '../src/components/objects/SeferWorkspaceHeader';
import { loadVoyages } from '../src/voyage/voyageStore';

function makeCert(expiresOn: string): ShipCertificate {
  return {
    id: `cert-${expiresOn}`,
    imo: '9074729',
    kind: 'iopp',
    customTitle: null,
    number: 'IOPP-2026',
    issuedBy: 'DNV',
    issuedOn: '2021-12-15',
    expiresOn,
    createdAtUtc: '2026-12-15T00:00:00Z',
  };
}

describe('Task 11 PR 3 — TrustDot, Stale Disclosure, Certificate Ring, Çekirdek Bar Router & Sefer Wizard', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('evaluates TrustDot states (green, amber, grey) and stale disclosure (> 30 min)', () => {
    const nowMs = Date.parse('2026-12-15T12:00:00Z');
    const freshIso = '2026-12-15T11:50:00Z';
    const staleIso = '2026-12-15T11:10:00Z';

    const green = evaluateTrustEvidence(
      {
        sourceLabel: 'Open-Meteo Marine',
        observedUtc: freshIso,
        method: 'ECMWF model',
        officialSource: true,
        sourceCount: 1,
      },
      nowMs
    );
    expect(green.level).toBe('green');
    expect(green.fresh).toBe(true);
    expect(green.ageMinutes).toBe(10);

    const amberStale = evaluateTrustEvidence(
      {
        sourceLabel: 'AIS Feed',
        observedUtc: staleIso,
        method: 'Live AIS',
        officialSource: true,
        sourceCount: 2,
      },
      nowMs
    );
    expect(amberStale.level).toBe('amber');
    expect(amberStale.fresh).toBe(false);
    expect(amberStale.ageMinutes).toBe(50);

    const trDisclosure = formatStaleDisclosure('tr', staleIso, nowMs);
    const enDisclosure = formatStaleDisclosure('en', staleIso, nowMs);
    expect(trDisclosure).toContain('son veri 11:10');
    expect(trDisclosure).toContain('50 dk önce');
    expect(enDisclosure).toContain('last data 11:10');
    expect(enDisclosure).toContain('50 min ago');

    const grey = evaluateTrustEvidence(
      {
        sourceLabel: 'AIS Feed',
        observedUtc: null,
        method: 'Live AIS',
        sourceCount: 0,
        officialSource: false,
        isUnknown: true,
      },
      nowMs
    );
    expect(grey.level).toBe('grey');
  });

  it('evaluates single certificate ring states (grey, green, amber, red) and flag palette strips', () => {
    const today = '2026-12-15';
    expect(evaluateCertificateRingState([], today).color).toBe('grey');
    expect(evaluateCertificateRingState([makeCert('2027-06-01')], today).color).toBe('green');
    expect(evaluateCertificateRingState([makeCert('2027-01-05')], today).color).toBe('amber');
    expect(evaluateCertificateRingState([makeCert('2026-12-01')], today).color).toBe('red');

    expect(resolveFlagPaletteStrip('TR')).toHaveLength(3);
    expect(resolveFlagPaletteStrip('GR')).toHaveLength(3);
    expect(resolveFlagPaletteStrip(null)).toHaveLength(3);
  });

  it('routes top-center Çekirdek bar operational queries deterministically with 0 AI neurons', () => {
    const fleet = [{ imo: '9074729', name: 'M/V PELICAN STAR' }];

    const shipCert = parseCoreDeterministicIntent('Pelican sertifika', VERIFIED_MARITIME_PORTS, fleet);
    expect(shipCert.kind).toBe('open_ship');
    expect(shipCert.costNeurons).toBe(0);
    if (shipCert.kind === 'open_ship') {
      expect(shipCert.imo).toBe('9074729');
      expect(shipCert.focus).toBe('certificates');
    }

    const shipImoTwin = parseCoreDeterministicIntent('9074729 twin', VERIFIED_MARITIME_PORTS, fleet);
    expect(shipImoTwin.kind).toBe('open_ship');
    expect(shipImoTwin.costNeurons).toBe(0);
    if (shipImoTwin.kind === 'open_ship') {
      expect(shipImoTwin.imo).toBe('9074729');
      expect(shipImoTwin.focus).toBe('twin');
    }

    const portEntry = parseCoreDeterministicIntent('Piraeus entry', VERIFIED_MARITIME_PORTS, fleet);
    expect(portEntry.kind).toBe('open_port');
    expect(portEntry.costNeurons).toBe(0);
    if (portEntry.kind === 'open_port') {
      expect(portEntry.unlocode).toBe('GRPIR');
      expect(portEntry.focus).toBe('entry');
    }

    const portWeather = parseCoreDeterministicIntent('Mersin hava yarın', VERIFIED_MARITIME_PORTS, fleet);
    expect(portWeather.kind).toBe('open_port');
    expect(portWeather.costNeurons).toBe(0);
    if (portWeather.kind === 'open_port') {
      expect(portWeather.unlocode).toBe('TRMER');
      expect(portWeather.focus).toBe('weather_tomorrow');
    }

    const startVoyage = parseCoreDeterministicIntent('sefer başlat', VERIFIED_MARITIME_PORTS, fleet);
    expect(startVoyage.kind).toBe('open_sefer_wizard');
    expect(startVoyage.costNeurons).toBe(0);

    const openQ = parseCoreDeterministicIntent(
      'How should we optimize bunker hedging for Q2?',
      VERIFIED_MARITIME_PORTS,
      fleet
    );
    expect(openQ.kind).toBe('ask_core_context');
  });

  it('renders TrustDot evidence popover on click, inline stale disclosure, SkeletonCard, and AskCoreContextButton', () => {
    const staleIso = new Date(Date.now() - 45 * 60_000).toISOString();
    const onAskCore = vi.fn();

    render(
      <I18nProvider initialLocale="en">
        <div>
          <TrustDot
            evidence={{
              sourceLabel: 'CAELUS Weather',
              sourceUrl: '/api/v1/sea-state',
              observedUtc: staleIso,
              method: 'ECMWF + GFS',
              confidencePct: 84,
              officialSource: true,
              sourceCount: 1,
            }}
          />
          <SkeletonCard lines={2} />
          <AskCoreContextButton
            context={{ screenId: 'port_page', portUnlocode: 'GRPIR', portName: 'Piraeus' }}
            onAskCore={onAskCore}
          />
        </div>
      </I18nProvider>
    );

    expect(screen.getByTestId('stale-data-disclosure')).toBeTruthy();
    expect(screen.getByTestId('caelus-skeleton-card')).toBeTruthy();

    fireEvent.click(screen.getByTestId('trust-dot'));
    const evidence = screen.getByTestId('trust-dot-evidence');
    expect(evidence.textContent).toContain('CAELUS Weather');
    expect(evidence.textContent).toContain('ECMWF + GFS');
    expect(evidence.textContent).toContain('84%');

    fireEvent.click(screen.getByTestId('ask-core-context-btn'));
    expect(onAskCore).toHaveBeenCalledWith({
      screenId: 'port_page',
      portUnlocode: 'GRPIR',
      portName: 'Piraeus',
    });
  });

  it('steps through the 5-step Sefer Başlat wizard and saves a real voyage', () => {
    const onSelectOriginPort = vi.fn();
    const onSelectDestinationPort = vi.fn();

    render(
      <I18nProvider initialLocale="en">
        <SeferWorkspaceHeader
          defaultTab="wizard"
          fleetVessels={[{ imo: '9074729', name: 'M/V TEST CARRIER' }]}
          onSelectOriginPort={onSelectOriginPort}
          onSelectDestinationPort={onSelectDestinationPort}
        />
      </I18nProvider>
    );

    expect(screen.getByTestId('sefer-baslat-wizard')).toBeTruthy();
    fireEvent.change(screen.getByTestId('wizard-imo-input'), { target: { value: '9074729' } });

    // Step 1 -> 2 -> 3 -> 4 -> 5
    for (let step = 0; step < 4; step++) {
      fireEvent.click(screen.getByTestId('wizard-next-btn'));
      if (step === 0) {
        // No port is assumed for the user.
        expect((screen.getByTestId('wizard-origin-select') as HTMLSelectElement).value).toBe('');
        expect((screen.getByTestId('wizard-dest-select') as HTMLSelectElement).value).toBe('');
        fireEvent.change(screen.getByTestId('wizard-origin-select'), { target: { value: 'NLRTM' } });
        fireEvent.change(screen.getByTestId('wizard-dest-select'), { target: { value: 'SGSIN' } });
      }
    }

    fireEvent.click(screen.getByTestId('wizard-launch-btn'));

    expect(screen.getByTestId('canonical-voyage-page')).toBeTruthy();
    expect(screen.getByTestId('sefer-wizard-saved-banner')).toBeTruthy();
    expect(onSelectOriginPort).toHaveBeenCalled();
    expect(onSelectDestinationPort).toHaveBeenCalled();
    expect(loadVoyages(window.localStorage).length).toBeGreaterThanOrEqual(1);
  });
});
