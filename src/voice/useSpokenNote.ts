/** One spoken note, written down by the first engine that can: this computer's, the browser's own model, or the browser's speech recognition. */
import { useState } from 'react';
import { useCarbonDaemonStore } from '../modules/carbonDaemonStore';
import { useI18n } from '../i18n';
import {
  captureLiveMicrophonePcm16k,
  getActiveVoiceEngineDisplayLabel,
  processOfflineVoicePcm16k,
  resolveCurrentVoicePipelineStatus,
} from './whisperWorkerBridge';

interface Recognition {
  lang: string;
  interimResults: boolean;
  onresult: (ev: { results?: ArrayLike<ArrayLike<{ transcript?: string }>> }) => void;
  onerror: () => void;
  onend: () => void;
  start: () => void;
}

type Outcome = { readonly heard: true; readonly signalDb: number | null } | { readonly heard: false };

export function useSpokenNote(onNote: (words: string) => Promise<void>, onOutcome: (outcome: Outcome) => void) {
  const { locale, speechLang } = useI18n();
  useCarbonDaemonStore();
  const [recording, setRecording] = useState(false);
  const status = resolveCurrentVoicePipelineStatus();

  const listen = async () => {
    if (recording) {
      setRecording(false);
      return;
    }
    if (status.daemonConnected || status.browserWasmLoaded) {
      setRecording(true);
      const pcm = await captureLiveMicrophonePcm16k(2200);
      setRecording(false);
      if (pcm && pcm.length > 0) {
        const res = await processOfflineVoicePcm16k({ samples: pcm, lang: locale });
        if (res.transcript?.trim()) {
          await onNote(res.transcript.trim());
          onOutcome({ heard: true, signalDb: res.estimatedSnrDb ?? null });
          return;
        }
      }
    }
    const w = window as unknown as Record<string, unknown>;
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (typeof Rec === 'function') {
      try {
        const rec = new (Rec as new () => Recognition)();
        rec.lang = speechLang;
        rec.interimResults = false;
        rec.onresult = async (ev) => {
          const words = ev?.results?.[0]?.[0]?.transcript?.trim();
          setRecording(false);
          if (!words) return;
          await onNote(words);
          onOutcome({ heard: true, signalDb: null });
        };
        rec.onerror = () => setRecording(false);
        rec.onend = () => setRecording(false);
        setRecording(true);
        rec.start();
        return;
      } catch {
        setRecording(false);
      }
    }
    onOutcome({ heard: false });
  };

  return { recording, listen, engine: status.activeEngine, engineLabel: getActiveVoiceEngineDisplayLabel(status.activeEngine, locale) };
}
