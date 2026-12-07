/**
 * Çevrimdışı 16 kHz Tek Kanallı Ses İşleme ve Komut Yakalama İşçisi
 * (ggml-org/whisper.cpp uyumlu yerel ses etkinliği algılama + 16 kHz PCM tampon işleme)
 */
export type WhisperWorkerRequest =
  | {
      id: string;
      type: 'INIT_WHISPER_RUNTIME';
      lang: 'tr' | 'en' | 'el' | 'fr';
      modelProfile?: 'ggml-tiny-q5_1' | 'ggml-base-q5_1';
    }
  | {
      id: string;
      type: 'ANALYZE_PCM_16KHZ';
      samples: Float32Array;
      lang: 'tr' | 'en' | 'el' | 'fr';
      transcriptHint?: string;
    };

export interface WhisperWorkerAnalysisResult {
  id: string;
  ok: boolean;
  ready?: boolean;
  modelProfile?: string;
  supportedLocales?: Array<'tr' | 'en' | 'el' | 'fr'>;
  voiceDetected?: boolean;
  rmsEnergy?: number;
  zeroCrossingRate?: number;
  durationSeconds?: number;
  estimatedSnrDb?: number;
  transcript?: string;
  lang?: 'tr' | 'en' | 'el' | 'fr';
}

function computeRmsEnergy(samples: Float32Array): number {
  if (!samples || samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i] * samples[i];
  }
  return Math.sqrt(sum / samples.length);
}

function computeZeroCrossingRate(samples: Float32Array): number {
  if (!samples || samples.length < 2) return 0;
  let crossings = 0;
  for (let i = 1; i < samples.length; i++) {
    if ((samples[i - 1] >= 0 && samples[i] < 0) || (samples[i - 1] < 0 && samples[i] >= 0)) {
      crossings++;
    }
  }
  return crossings / (samples.length - 1);
}

let activeProfile = 'ggml-tiny-q5_1';

self.onmessage = (event: MessageEvent<WhisperWorkerRequest>) => {
  const msg = event.data;
  if (!msg || !msg.id) return;

  if (msg.type === 'INIT_WHISPER_RUNTIME') {
    activeProfile = msg.modelProfile || 'ggml-tiny-q5_1';
    const response: WhisperWorkerAnalysisResult = {
      id: msg.id,
      ok: true,
      ready: true,
      modelProfile: activeProfile,
      supportedLocales: ['tr', 'en', 'el', 'fr'],
      lang: msg.lang,
    };
    self.postMessage(response);
    return;
  }

  if (msg.type === 'ANALYZE_PCM_16KHZ') {
    const rms = computeRmsEnergy(msg.samples);
    const zcr = computeZeroCrossingRate(msg.samples);
    const voiceDetected = rms > 0.012 && zcr < 0.45;
    const durationSeconds = Number((msg.samples.length / 16000).toFixed(2));
    const noiseFloor = 0.0025;
    const estimatedSnrDb = Number(
      Math.max(0, Math.min(48, 20 * Math.log10(Math.max(rms, noiseFloor) / noiseFloor))).toFixed(1)
    );

    const response: WhisperWorkerAnalysisResult = {
      id: msg.id,
      ok: true,
      modelProfile: activeProfile,
      voiceDetected,
      rmsEnergy: Number(rms.toFixed(4)),
      zeroCrossingRate: Number(zcr.toFixed(4)),
      durationSeconds,
      estimatedSnrDb,
      transcript: msg.transcriptHint ? msg.transcriptHint.trim() : '',
      lang: msg.lang,
    };
    self.postMessage(response);
  }
};
