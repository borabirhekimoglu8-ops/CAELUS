import { describe, expect, it } from 'vitest';
import { answerCaptainCommand, matchCaptainCommand } from '../../src/domain/voice/captainVoice';
import type { BridgeNightTelemetrySnapshot } from '../../src/components/bridge/BridgeNightModeView';

const T: BridgeNightTelemetrySnapshot = {
  vesselName: 'EGE KARA',
  vesselImo: '9074729',
  corridorLabel: null,
  distanceLabel: null,
  speedLabel: null,
  courseDeg: null,
  windLabel: '18 kn NE',
  waveLabel: null,
  visibilityLabel: null,
  ukcMarginLabel: null,
  nextPortLabel: 'Pendik',
  clockLabel: '22:14',
  clockZoneLabel: 'İstanbul',
  weatherObservedLabel: '21:50',
  weatherSourceLabel: 'met.no',
  activeAlertCount: 0,
  topAlertHeadline: null,
};

describe('Prompt 27 B.4 (24.6): captain voice mode', () => {
  it('matches spoken words in four languages, with Turkish suffixes, and keeps "dur" apart from "durum"', () => {
    expect(matchCaptainCommand('Durum nedir?')).toBe('status');
    expect(matchCaptainCommand('dur')).toBe('stop');
    expect(matchCaptainCommand('rüzgârı söyle')).toBe('wind');
    expect(matchCaptainCommand('sıradaki limana ne kadar')).toBe('next_port');
    expect(matchCaptainCommand('What is the wind')).toBe('wind');
    expect(matchCaptainCommand('ορατότητα')).toBe('visibility');
    expect(matchCaptainCommand('quelle heure')).toBe('time');
    expect(matchCaptainCommand('merhaba')).toBeNull();
    expect(matchCaptainCommand('')).toBeNull();
  });

  it('answers only from the telemetry and says unknown values are unknown', () => {
    expect(answerCaptainCommand('wind', T, 'en')).toBe('Wind: 18 kn NE.');
    expect(answerCaptainCommand('wave', T, 'en')).toBe('Wave is unknown.');
    expect(answerCaptainCommand('wave', T, 'tr')).toBe('Dalga bilinmiyor.');
    expect(answerCaptainCommand('alerts', T, 'en')).toBe('No active alerts.');
    expect(answerCaptainCommand('status', T, 'en')).toBe('Ship EGE KARA. Wind: 18 kn NE. Wave is unknown. No active alerts. Weather observed 21:50, source met.no.');
    expect(answerCaptainCommand(null, T, 'en')).toContain('I did not catch that');
  });
});
