import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/i18n';
import { CaptainVoiceMode } from '../../src/components/bridge/CaptainVoiceMode';
import type { BridgeNightTelemetrySnapshot } from '../../src/components/bridge/BridgeNightModeView';

const T: BridgeNightTelemetrySnapshot = {
  vesselName: 'EGE KARA', vesselImo: '9074729', corridorLabel: null, distanceLabel: null, speedLabel: null, courseDeg: null,
  windLabel: '18 kn NE', waveLabel: null, visibilityLabel: null, ukcMarginLabel: null, nextPortLabel: null,
  clockLabel: '22:14', clockZoneLabel: 'UTC', weatherObservedLabel: null, weatherSourceLabel: null, activeAlertCount: 0, topAlertHeadline: null,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
});

describe('CaptainVoiceMode (Prompt 27 B.4)', () => {
  it('says the browser has no recognition and still answers tapped questions', () => {
    render(
      <I18nProvider initialLocale="en">
        <CaptainVoiceMode telemetry={T} />
      </I18nProvider>
    );
    expect(screen.getByTestId('captain-voice-offline-state').textContent).toContain('no speech recognition');
    expect(screen.queryByTestId('captain-voice-toggle')).toBeNull();
    fireEvent.click(screen.getByTestId('captain-voice-cmd-wave'));
    expect(screen.getByTestId('captain-voice-answer').textContent).toBe('Wave is unknown.');
  });

  it('answers a spoken command and stops on "stop"', async () => {
    const instances: any[] = [];
    class FakeRec {
      lang = '';
      continuous = false;
      interimResults = true;
      onresult: any = null;
      onend: any = null;
      onerror: any = null;
      start = vi.fn();
      stop = vi.fn();
      constructor() {
        instances.push(this);
      }
    }
    (window as unknown as Record<string, unknown>).webkitSpeechRecognition = FakeRec;
    render(
      <I18nProvider initialLocale="tr">
        <CaptainVoiceMode telemetry={T} />
      </I18nProvider>
    );
    expect(screen.getByTestId('captain-voice-offline-state').textContent).toContain('internet');
    fireEvent.click(screen.getByTestId('captain-voice-toggle'));
    const instance = instances[0];
    expect(instance.lang).toBe('tr-TR');
    expect(instance.continuous).toBe(true);
    act(() => instance.onresult({ results: [[{ transcript: 'rüzgârı söyle' }]] }));
    expect(screen.getByTestId('captain-voice-answer').textContent).toBe('Rüzgâr: 18 kn NE.');
    act(() => instance.onresult({ results: [[{ transcript: 'dur' }]] }));
    expect(instance.stop).toHaveBeenCalled();
  });

  it('asks the browser about on-device recognition only after the user starts listening', async () => {
    const instances: Array<{ processLocally?: boolean }> = [];
    const available = vi.fn(async () => 'available');
    class FakeRec {
      static available = available;
      processLocally?: boolean;
      start = vi.fn();
      stop = vi.fn();
      constructor() {
        instances.push(this);
      }
    }
    (window as unknown as Record<string, unknown>).webkitSpeechRecognition = FakeRec;
    render(
      <I18nProvider initialLocale="en">
        <CaptainVoiceMode telemetry={T} />
      </I18nProvider>
    );
    expect(available).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByTestId('captain-voice-toggle'));
    });
    expect(available).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('captain-voice-offline-state').textContent).toContain('runs on this device');
    expect(instances[0].processLocally).toBe(true);
  });
});
