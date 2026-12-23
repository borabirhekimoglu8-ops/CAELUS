import { audioSession } from './deviceVoice';

export interface Listening {
  stop(): void;
}

interface Recognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onerror: (e: { error: string }) => void;
  onend: () => void;
  start(): void;
  stop(): void;
}

/** Listens for one question with the browser's own speech recognition. Null where the browser has none. */
export function listen(lang: string, on: { onText: (text: string) => void; onEnd: () => void; onError: (code: string) => void }): Listening | null {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  const Kind = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Kind) return null;
  const ears = new Kind();
  ears.lang = lang;
  ears.interimResults = false;
  ears.maxAlternatives = 1;
  ears.onresult = (e) => {
    const text = e.results[0]?.[0]?.transcript.trim();
    if (text) on.onText(text);
  };
  ears.onerror = (e) => {
    if (e.error !== 'aborted') on.onError(e.error);
  };
  ears.onend = () => {
    audioSession('playback');
    on.onEnd();
  };
  // CAELUS falls silent, so that it doesn't hear itself.
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  audioSession('auto');
  ears.start();
  return { stop: () => ears.stop() };
}
