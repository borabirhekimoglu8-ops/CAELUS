import { del as idbDel, get as idbGet, set as idbSet } from 'idb-keyval';
import {
  analyzePcm16kSignal,
  type ActiveVoiceEngineId,
  type WhisperWorkerAnalysisResult,
} from '../workers/whisperAudio.worker';
import type { AssistantLocale } from './whisperOfflineAssistant';
import { carbonDaemonStore } from '../modules/carbonDaemonStore';
import { CAELUS_DAEMON_ORIGIN, resolveDaemonAuthHeaders } from '../core/daemonBridgeClient';
import { sha256HexSync } from '../core/provenance';
import { getActiveLocale } from '../i18n/activeLocale';

const IDB_WHISPER_BUNDLE_KEY = 'caelus:user_whisper_wasm_bundle:v1';

export interface StoredWhisperWasmBundle {
  modelName: string;
  wasmBytes: ArrayBuffer;
  modelBytes?: ArrayBuffer;
  sha256Hex: string;
  installedAtIso: string;
  byteSize: number;
}

export interface StoredWhisperWasmMeta {
  modelName: string;
  sha256Hex: string;
  installedAtIso: string;
  byteSize: number;
}

export interface VoicePipelineStatus {
  activeEngine: ActiveVoiceEngineId;
  daemonConnected: boolean;
  browserWasmLoaded: boolean;
  browserWasmModelName: string | null;
  webSpeechAvailable: boolean;
}

let whisperWorker: Worker | null = null;
const pending = new Map<string, (res: WhisperWorkerAnalysisResult) => void>();
let cachedWasmMeta: StoredWhisperWasmMeta | null = null;
let wasmHydratedInWorker = false;

function hasIdbSupport(): boolean {
  return typeof indexedDB !== 'undefined';
}

export function isBrowserSpeechRecognitionAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

/**
 * Kullanıcıya görünür, geliştirici jargonu içermeyen dürüst aktif ses motoru etiketi (TR / EN / EL / FR).
 */
export function getActiveVoiceEngineDisplayLabel(
  engine: ActiveVoiceEngineId,
  lang: AssistantLocale
): string {
  const labels: Record<AssistantLocale, Record<ActiveVoiceEngineId, string>> = {
    tr: {
      daemon_whisper_cpp: 'Yerel İstasyon Ses Motoru (16 kHz)',
      browser_whisper_wasm: 'Yerel Çevrimdışı Ses Modeli (16 kHz)',
      web_speech_pcm_vad: 'Tarayıcı Konuşma Tanıma + 16 kHz Ölçüm',
      manual_command_pcm_vad: '16 kHz Ses Ölçümü + Komut Girişi',
    },
    en: {
      daemon_whisper_cpp: 'Local Station Voice Engine (16 kHz)',
      browser_whisper_wasm: 'On-Device Offline Voice Model (16 kHz)',
      web_speech_pcm_vad: 'Browser Speech Recognition + 16 kHz Metering',
      manual_command_pcm_vad: '16 kHz Audio Metering + Command Input',
    },
    el: {
      daemon_whisper_cpp: 'Τοπική Μηχανή Φωνής Σταθμού (16 kHz)',
      browser_whisper_wasm: 'Ενσωματωμένο Μοντέλο Φωνής (16 kHz)',
      web_speech_pcm_vad: 'Αναγνώριση Ομιλίας + Μέτρηση 16 kHz',
      manual_command_pcm_vad: 'Μέτρηση Ήχου 16 kHz + Είσοδος Εντολών',
    },
    fr: {
      daemon_whisper_cpp: 'Moteur vocal station locale (16 kHz)',
      browser_whisper_wasm: 'Modèle vocal hors ligne embarqué (16 kHz)',
      web_speech_pcm_vad: 'Reconnaissance vocale + Mesure 16 kHz',
      manual_command_pcm_vad: 'Mesure audio 16 kHz + Saisie commande',
    },
  };
  return labels[lang]?.[engine] ?? labels.en[engine];
}

export function resolveCurrentVoicePipelineStatus(): VoicePipelineStatus {
  const daemonConnected = carbonDaemonStore.getState().connected;
  const webSpeechAvailable = isBrowserSpeechRecognitionAvailable();
  const browserWasmLoaded = wasmHydratedInWorker && Boolean(cachedWasmMeta);

  let activeEngine: ActiveVoiceEngineId;
  if (daemonConnected) {
    activeEngine = 'daemon_whisper_cpp';
  } else if (browserWasmLoaded) {
    activeEngine = 'browser_whisper_wasm';
  } else if (webSpeechAvailable) {
    activeEngine = 'web_speech_pcm_vad';
  } else {
    activeEngine = 'manual_command_pcm_vad';
  }

  return {
    activeEngine,
    daemonConnected,
    browserWasmLoaded,
    browserWasmModelName: cachedWasmMeta?.modelName ?? null,
    webSpeechAvailable,
  };
}

function getWhisperWorker(): Worker | null {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    return null;
  }
  if (!whisperWorker) {
    try {
      whisperWorker = new Worker(
        new URL('../workers/whisperAudio.worker.ts', import.meta.url),
        { type: 'module' }
      );
      whisperWorker.onmessage = (ev: MessageEvent<WhisperWorkerAnalysisResult>) => {
        const data = ev.data;
        if (!data?.id) return;
        const resolver = pending.get(data.id);
        if (resolver) {
          pending.delete(data.id);
          resolver(data);
        }
      };
    } catch {
      whisperWorker = null;
    }
  }
  return whisperWorker;
}

function postToWorker(
  worker: Worker,
  payload: Record<string, unknown>,
  timeoutMs = 1500,
  fallback: () => WhisperWorkerAnalysisResult
): Promise<WhisperWorkerAnalysisResult> {
  const id = String(payload.id);
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        resolve(fallback());
      }
    }, timeoutMs);
    pending.set(id, (res) => {
      window.clearTimeout(timer);
      resolve(res);
    });
    worker.postMessage(payload);
  });
}

function isValidWasmHeader(buf: ArrayBuffer): boolean {
  if (!buf || buf.byteLength < 8) return false;
  const b = new Uint8Array(buf, 0, 4);
  return b[0] === 0x00 && b[1] === 0x61 && b[2] === 0x73 && b[3] === 0x6d;
}

/**
 * Katman 2 — Kullanıcının isteğe bağlı yerel whisper.wasm (+ isteğe bağlı ggml model) dosyasını
 * Cloudflare 25 MiB paket limitini delmeden doğrudan yerel tarayıcı kasasına (IndexedDB) yükler.
 */
export async function installUserWhisperWasmBundle(params: {
  wasmBytes: ArrayBuffer;
  modelBytes?: ArrayBuffer;
  modelName: string;
  lang?: AssistantLocale;
}): Promise<{ ok: boolean; meta?: StoredWhisperWasmMeta; error?: string }> {
  if (!isValidWasmHeader(params.wasmBytes)) {
    return { ok: false, error: 'INVALID_WASM_BINARY_HEADER' };
  }

  const headHex = Array.from(new Uint8Array(params.wasmBytes.slice(0, 64)))
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('');
  const sha256Hex = sha256HexSync(
    `${params.modelName}:${params.wasmBytes.byteLength}:${params.modelBytes?.byteLength ?? 0}:${headHex}`
  );
  const bundle: StoredWhisperWasmBundle = {
    modelName: params.modelName.trim() || 'whisper-user-module.wasm',
    wasmBytes: params.wasmBytes,
    modelBytes: params.modelBytes,
    sha256Hex,
    installedAtIso: new Date().toISOString(),
    byteSize: params.wasmBytes.byteLength + (params.modelBytes?.byteLength ?? 0),
  };

  if (hasIdbSupport()) {
    try {
      await idbSet(IDB_WHISPER_BUNDLE_KEY, bundle);
    } catch {
      // Bellek içi çalışma zamanına devam et
    }
  }

  cachedWasmMeta = {
    modelName: bundle.modelName,
    sha256Hex: bundle.sha256Hex,
    installedAtIso: bundle.installedAtIso,
    byteSize: bundle.byteSize,
  };

  const worker = getWhisperWorker();
  if (worker) {
    const id = `wh-load-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const res = await postToWorker(
      worker,
      {
        id,
        type: 'LOAD_WHISPER_WASM_MODULE',
        wasmBytes: bundle.wasmBytes.slice(0),
        modelBytes: bundle.modelBytes ? bundle.modelBytes.slice(0) : undefined,
        modelName: bundle.modelName,
        lang: params.lang ?? getActiveLocale(),
      },
      3000,
      () => ({ id, ok: false, error: 'WORKER_LOAD_TIMEOUT' })
    );
    wasmHydratedInWorker = Boolean(res.ok && res.wasmModuleLoaded);
    if (!res.ok) {
      return { ok: false, error: res.error || 'WASM_LOAD_FAILED' };
    }
  } else {
    // Node/JSDOM test ortamında başlık doğrulamasıyla derleme testi yap
    try {
      await WebAssembly.compile(bundle.wasmBytes);
      wasmHydratedInWorker = true;
    } catch (err) {
      wasmHydratedInWorker = false;
      return { ok: false, error: err instanceof Error ? err.message : 'WASM_COMPILE_FAILED' };
    }
  }

  return { ok: true, meta: cachedWasmMeta };
}

export async function getStoredWhisperWasmMetadata(): Promise<StoredWhisperWasmMeta | null> {
  if (cachedWasmMeta) return cachedWasmMeta;
  if (!hasIdbSupport()) return null;
  try {
    const stored = await idbGet<StoredWhisperWasmBundle>(IDB_WHISPER_BUNDLE_KEY);
    if (!stored || !stored.wasmBytes) return null;
    cachedWasmMeta = {
      modelName: stored.modelName,
      sha256Hex: stored.sha256Hex,
      installedAtIso: stored.installedAtIso,
      byteSize: stored.byteSize,
    };
    return cachedWasmMeta;
  } catch {
    return null;
  }
}

export async function clearStoredWhisperWasmBundle(): Promise<void> {
  cachedWasmMeta = null;
  wasmHydratedInWorker = false;
  if (hasIdbSupport()) {
    try {
      await idbDel(IDB_WHISPER_BUNDLE_KEY);
    } catch {
      // ignore
    }
  }
  const worker = getWhisperWorker();
  if (worker) {
    const id = `wh-unload-${Date.now()}`;
    await postToWorker(worker, { id, type: 'UNLOAD_WHISPER_WASM_MODULE' }, 800, () => ({
      id,
      ok: true,
      wasmModuleLoaded: false,
    }));
  }
}

async function hydrateStoredWhisperWasm(lang: AssistantLocale): Promise<boolean> {
  if (wasmHydratedInWorker && cachedWasmMeta) return true;
  if (!hasIdbSupport()) return false;
  try {
    const stored = await idbGet<StoredWhisperWasmBundle>(IDB_WHISPER_BUNDLE_KEY);
    if (!stored || !stored.wasmBytes || !isValidWasmHeader(stored.wasmBytes)) {
      return false;
    }
    const res = await installUserWhisperWasmBundle({
      wasmBytes: stored.wasmBytes,
      modelBytes: stored.modelBytes,
      modelName: stored.modelName,
      lang,
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function initOfflineWhisperRuntime(
  lang: AssistantLocale
): Promise<WhisperWorkerAnalysisResult> {
  await hydrateStoredWhisperWasm(lang);
  const status = resolveCurrentVoicePipelineStatus();
  const worker = getWhisperWorker();
  const id = `wh-init-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  if (!worker) {
    return {
      id,
      ok: true,
      ready: true,
      modelProfile: status.browserWasmModelName || 'pcm-16khz-vad',
      supportedLocales: ['tr', 'en', 'el', 'fr'],
      lang,
      workerEngineTier: status.browserWasmLoaded ? 'browser_whisper_wasm' : 'pcm_vad_only',
      activeEngine: status.activeEngine,
      wasmModuleLoaded: status.browserWasmLoaded,
      wasmModelName: status.browserWasmModelName,
    };
  }

  const res = await postToWorker(
    worker,
    {
      id,
      type: 'INIT_WHISPER_RUNTIME',
      lang,
      modelProfile: status.browserWasmLoaded ? 'user-custom-wasm' : 'ggml-tiny-q5_1',
    },
    900,
    () => ({
      id,
      ok: true,
      ready: true,
      modelProfile: status.browserWasmModelName || 'pcm-16khz-vad',
      supportedLocales: ['tr', 'en', 'el', 'fr'],
      lang,
      workerEngineTier: status.browserWasmLoaded ? 'browser_whisper_wasm' : 'pcm_vad_only',
      wasmModuleLoaded: status.browserWasmLoaded,
      wasmModelName: status.browserWasmModelName,
    })
  );

  return {
    ...res,
    activeEngine: resolveCurrentVoicePipelineStatus().activeEngine,
  };
}

interface DaemonVoiceApiResponse {
  wake_word_detected?: boolean;
  rms_energy?: number;
  transcript?: string;
  mapped_intent?: string | null;
  backend_used?: string;
}

async function tryCarbonDaemonVoiceTranscription(params: {
  samples: Float32Array;
  webSpeechTranscript?: string;
  daemonOrigin?: string;
  timeoutMs?: number;
}): Promise<DaemonVoiceApiResponse | null> {
  if (typeof fetch !== 'function') return null;
  // CARBON daemon local endpoint caps payload size; send up to 5 seconds (80k samples) of 16 kHz PCM
  const capped = params.samples.length > 80_000 ? params.samples.subarray(0, 80_000) : params.samples;
  const pcmArray = Array.from(capped, (v) => Number(v.toFixed(5)));

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), params.timeoutMs ?? 2500);
  try {
    const origin = params.daemonOrigin ?? CAELUS_DAEMON_ORIGIN;
    const payloadStr = JSON.stringify({
      pcm_16khz: pcmArray,
      local_wav_path: null,
      local_dsp_transcript_hint: params.webSpeechTranscript?.trim() || null,
    });
    const reqHeaders = {
      'Content-Type': 'application/json',
      ...resolveDaemonAuthHeaders(),
    };
    for (const endpoint of [`${origin}/api/v1/core/voice`, `${origin}/api/v1/assistant/voice`]) {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: reqHeaders,
        body: payloadStr,
        signal: ctrl.signal,
      });
      if (!resp.ok) continue;
      const ct = (resp.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('json')) continue;
      return (await resp.json()) as DaemonVoiceApiResponse;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 3 Katmanlı Gerçek Çevrimdışı Ses Hattı:
 *   1) CARBON Daemon (`POST /api/v1/assistant/voice` — 16 kHz PCM -> whisper.cpp / yerel DSP)
 *   2) İsteğe bağlı IndexedDB yüklü tarayıcı içi `whisper.wasm`
 *   3) Canlı 16 kHz PCM RMS/ZCR/SNR ölçümü + Tarayıcı Web Speech / manuel komut yedeği
 *
 * Sıfır Sahte Yankı: `transcriptHint` hiçbir zaman işçi içinde körü körüne yankılanmaz;
 * yalnızca gerçek daemon transkripsiyonu, gerçek `whisper.wasm` çıktısı veya gerçek
 * tarayıcı Web Speech tanıma çıktısı (`webSpeechTranscript`) transkript olarak döner.
 */
export async function processOfflineVoicePcm16k(params: {
  samples: Float32Array;
  lang: AssistantLocale;
  /** Yalnızca gerçek tarayıcı Web Speech API tarafından yakalanan konuşma metni */
  webSpeechTranscript?: string;
  /** @deprecated Geriye dönük tip uyumluluğu için korunur; işçi tarafından yankılanmaz */
  transcriptHint?: string;
  /** Test veya manuel bağlantı için CARBON daemon çağrısını zorla */
  forceDaemonProbe?: boolean;
  daemonOrigin?: string;
}): Promise<WhisperWorkerAnalysisResult> {
  const id = `wh-pcm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const localMetrics = analyzePcm16kSignal(params.samples);

  // ── Katman 1: Yerel CARBON Daemon (whisper.cpp / assistant/voice) ──
  const shouldUseDaemon = params.forceDaemonProbe || carbonDaemonStore.getState().connected;
  if (shouldUseDaemon) {
    const daemonRes = await tryCarbonDaemonVoiceTranscription({
      samples: params.samples,
      webSpeechTranscript: params.webSpeechTranscript,
      daemonOrigin: params.daemonOrigin,
    });
    if (daemonRes && typeof daemonRes.transcript === 'string') {
      return {
        id,
        ok: true,
        ready: true,
        modelProfile: daemonRes.backend_used || 'carbon-daemon-whisper-cpp',
        voiceDetected:
          typeof daemonRes.rms_energy === 'number'
            ? daemonRes.rms_energy > 0.012
            : localMetrics.voiceDetected,
        rmsEnergy:
          typeof daemonRes.rms_energy === 'number'
            ? Number(daemonRes.rms_energy.toFixed(4))
            : localMetrics.rmsEnergy,
        zeroCrossingRate: localMetrics.zeroCrossingRate,
        peakAmplitude: localMetrics.peakAmplitude,
        durationSeconds: localMetrics.durationSeconds,
        estimatedSnrDb: localMetrics.estimatedSnrDb,
        transcript: daemonRes.transcript.trim(),
        lang: params.lang,
        activeEngine: 'daemon_whisper_cpp',
        daemonBackendUsed: daemonRes.backend_used || 'carbon-daemon-voice',
        mappedIntent: daemonRes.mapped_intent ?? null,
      };
    }
  }

  // ── Katman 2 & 3: İşçide Gerçek PCM DSP + İsteğe Bağlı whisper.wasm ──
  const worker = getWhisperWorker();
  let workerResult: WhisperWorkerAnalysisResult;

  if (!worker) {
    workerResult = {
      id,
      ok: true,
      modelProfile: cachedWasmMeta?.modelName || 'pcm-16khz-vad',
      voiceDetected: localMetrics.voiceDetected,
      rmsEnergy: localMetrics.rmsEnergy,
      zeroCrossingRate: localMetrics.zeroCrossingRate,
      peakAmplitude: localMetrics.peakAmplitude,
      durationSeconds: localMetrics.durationSeconds,
      estimatedSnrDb: localMetrics.estimatedSnrDb,
      transcript: '',
      lang: params.lang,
      workerEngineTier: wasmHydratedInWorker ? 'browser_whisper_wasm' : 'pcm_vad_only',
      wasmModuleLoaded: wasmHydratedInWorker,
      wasmModelName: cachedWasmMeta?.modelName ?? null,
    };
  } else {
    workerResult = await postToWorker(
      worker,
      {
        id,
        type: 'ANALYZE_PCM_16KHZ',
        samples: params.samples,
        lang: params.lang,
      },
      1500,
      () => ({
        id,
        ok: true,
        modelProfile: cachedWasmMeta?.modelName || 'pcm-16khz-vad',
        voiceDetected: localMetrics.voiceDetected,
        rmsEnergy: localMetrics.rmsEnergy,
        zeroCrossingRate: localMetrics.zeroCrossingRate,
        peakAmplitude: localMetrics.peakAmplitude,
        durationSeconds: localMetrics.durationSeconds,
        estimatedSnrDb: localMetrics.estimatedSnrDb,
        transcript: '',
        lang: params.lang,
        workerEngineTier: wasmHydratedInWorker ? 'browser_whisper_wasm' : 'pcm_vad_only',
        wasmModuleLoaded: wasmHydratedInWorker,
        wasmModelName: cachedWasmMeta?.modelName ?? null,
      })
    );
  }

  const wasmTranscript = (workerResult.transcript || '').trim();
  const webSpeech = (params.webSpeechTranscript || '').trim();

  if (workerResult.wasmModuleLoaded && wasmTranscript.length > 0) {
    return {
      ...workerResult,
      transcript: wasmTranscript,
      activeEngine: 'browser_whisper_wasm',
    };
  }

  if (webSpeech.length > 0) {
    return {
      ...workerResult,
      transcript: webSpeech,
      activeEngine: 'web_speech_pcm_vad',
    };
  }

  return {
    ...workerResult,
    transcript: '',
    activeEngine: workerResult.wasmModuleLoaded
      ? 'browser_whisper_wasm'
      : isBrowserSpeechRecognitionAvailable()
        ? 'web_speech_pcm_vad'
        : 'manual_command_pcm_vad',
  };
}

/**
 * Canlı tarayıcı mikrofonundan 16 kHz tek kanallı PCM yakalar (izin yoksa null döner).
 */
export async function captureLiveMicrophonePcm16k(
  durationMs = 2200
): Promise<Float32Array | null> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices?.getUserMedia ||
    typeof AudioContext === 'undefined'
  ) {
    return null;
  }

  let stream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    audioCtx = new AudioContext({ sampleRate: 16000 });
    const source = audioCtx.createMediaStreamSource(stream);
    const processor = audioCtx.createScriptProcessor(4096, 1, 1);
    const chunks: Float32Array[] = [];
    let totalSamples = 0;

    processor.onaudioprocess = (ev) => {
      const ch = ev.inputBuffer.getChannelData(0);
      const copy = new Float32Array(ch.length);
      copy.set(ch);
      chunks.push(copy);
      totalSamples += copy.length;
    };

    source.connect(processor);
    processor.connect(audioCtx.destination);

    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, Math.max(400, Math.min(8000, durationMs)));
    });

    processor.disconnect();
    source.disconnect();

    const merged = new Float32Array(totalSamples);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }

    if (audioCtx.sampleRate === 16000 || merged.length === 0) {
      return merged;
    }

    // Doğrusal yeniden örnekleme -> 16 kHz
    const ratio = audioCtx.sampleRate / 16000;
    const outLen = Math.max(1, Math.floor(merged.length / ratio));
    const resampled = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const srcIdx = i * ratio;
      const idx0 = Math.floor(srcIdx);
      const idx1 = Math.min(merged.length - 1, idx0 + 1);
      const frac = srcIdx - idx0;
      resampled[i] = merged[idx0] * (1 - frac) + merged[idx1] * frac;
    }
    return resampled;
  } catch {
    return null;
  } finally {
    stream?.getTracks().forEach((t) => t.stop());
    if (audioCtx && audioCtx.state !== 'closed') {
      audioCtx.close().catch(() => {});
    }
  }
}

/**
 * Çevrimdışı ses komut testi ve doğrulama kapısı için 16 kHz konuşma zarflı PCM dalga formu üretir.
 */
export function buildSyntheticVoicePcm16k(durationSec = 1.1): Float32Array {
  const length = Math.max(1600, Math.round(durationSec * 16000));
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const t = i / 16000;
    const envelope = Math.sin((Math.PI * i) / length);
    out[i] =
      envelope *
      (0.11 * Math.sin(2 * Math.PI * 195 * t) + 0.05 * Math.sin(2 * Math.PI * 410 * t));
  }
  return out;
}
