/**
 * Çevrimdışı 16 kHz Tek Kanallı Ses İşleme, Canlı PCM DSP (RMS / ZCR / SNR / VAD)
 * ve İsteğe Bağlı Kullanıcı-Yüklü Tarayıcı İçi whisper.wasm Çalışma Zamanı İşçisi.
 *
 * Sıfır Sahte Yankı (Zero-Fake): Gelen herhangi bir transcriptHint metnini asla yankılamaz;
 * yalnızca gerçekten derlenmiş ve dışa aktarımı doğrulanan bir whisper.wasm çözücüsü varsa
 * veya üst katman (CARBON daemon / Web Speech) transkript sağladıysa metin üretir.
 */

export type VoiceWorkerEngineTier = 'browser_whisper_wasm' | 'pcm_vad_only';

export type WhisperWorkerRequest =
  | {
      id: string;
      type: 'INIT_WHISPER_RUNTIME';
      lang: 'tr' | 'en' | 'el' | 'fr';
      modelProfile?: 'ggml-tiny-q5_1' | 'ggml-base-q5_1' | 'user-custom-wasm';
    }
  | {
      id: string;
      type: 'LOAD_WHISPER_WASM_MODULE';
      wasmBytes: ArrayBuffer;
      modelBytes?: ArrayBuffer;
      modelName: string;
      lang: 'tr' | 'en' | 'el' | 'fr';
    }
  | {
      id: string;
      type: 'UNLOAD_WHISPER_WASM_MODULE';
    }
  | {
      id: string;
      type: 'ANALYZE_PCM_16KHZ';
      samples: Float32Array;
      lang: 'tr' | 'en' | 'el' | 'fr';
    };

export type ActiveVoiceEngineId =
  | 'daemon_whisper_cpp'
  | 'browser_whisper_wasm'
  | 'web_speech_pcm_vad'
  | 'manual_command_pcm_vad';

export interface WhisperWorkerAnalysisResult {
  id: string;
  ok: boolean;
  ready?: boolean;
  modelProfile?: string;
  supportedLocales?: Array<'tr' | 'en' | 'el' | 'fr'>;
  voiceDetected?: boolean;
  rmsEnergy?: number;
  zeroCrossingRate?: number;
  peakAmplitude?: number;
  durationSeconds?: number;
  estimatedSnrDb?: number;
  transcript?: string;
  lang?: 'tr' | 'en' | 'el' | 'fr';
  workerEngineTier?: VoiceWorkerEngineTier;
  activeEngine?: ActiveVoiceEngineId;
  wasmModuleLoaded?: boolean;
  wasmModelName?: string | null;
  wasmBytesLength?: number;
  daemonBackendUsed?: string;
  mappedIntent?: string | null;
  error?: string;
}

export interface Pcm16kSignalMetrics {
  rmsEnergy: number;
  zeroCrossingRate: number;
  peakAmplitude: number;
  durationSeconds: number;
  estimatedSnrDb: number;
  voiceDetected: boolean;
}

export function analyzePcm16kSignal(samples: Float32Array): Pcm16kSignalMetrics {
  if (!samples || samples.length === 0) {
    return {
      rmsEnergy: 0,
      zeroCrossingRate: 0,
      peakAmplitude: 0,
      durationSeconds: 0,
      estimatedSnrDb: 0,
      voiceDetected: false,
    };
  }

  let sumSq = 0;
  let peak = 0;
  let crossings = 0;

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    sumSq += s * s;
    const abs = Math.abs(s);
    if (abs > peak) peak = abs;
    if (i > 0) {
      const prev = samples[i - 1];
      if ((prev >= 0 && s < 0) || (prev < 0 && s >= 0)) {
        crossings++;
      }
    }
  }

  const rms = Math.sqrt(sumSq / samples.length);
  const zcr = samples.length >= 2 ? crossings / (samples.length - 1) : 0;
  const durationSeconds = Number((samples.length / 16000).toFixed(2));
  const noiseFloor = 0.0025;
  const estimatedSnrDb = Number(
    Math.max(0, Math.min(48, 20 * Math.log10(Math.max(rms, noiseFloor) / noiseFloor))).toFixed(1)
  );
  const voiceDetected = rms > 0.012 && zcr < 0.45;

  return {
    rmsEnergy: Number(rms.toFixed(4)),
    zeroCrossingRate: Number(zcr.toFixed(4)),
    peakAmplitude: Number(peak.toFixed(4)),
    durationSeconds,
    estimatedSnrDb,
    voiceDetected,
  };
}

interface LoadedWasmState {
  module: WebAssembly.Module;
  instance: WebAssembly.Instance | null;
  modelName: string;
  wasmBytesLength: number;
  modelBytes: Uint8Array | null;
}

let activeProfile = 'pcm-16khz-vad';
let loadedWasm: LoadedWasmState | null = null;

function isValidWasmMagic(buf: ArrayBuffer): boolean {
  if (!buf || buf.byteLength < 8) return false;
  const bytes = new Uint8Array(buf, 0, 4);
  return bytes[0] === 0x00 && bytes[1] === 0x61 && bytes[2] === 0x73 && bytes[3] === 0x6d;
}

async function loadUserWhisperWasm(
  wasmBytes: ArrayBuffer,
  modelName: string,
  modelBytes?: ArrayBuffer
): Promise<{ ok: boolean; error?: string }> {
  if (!isValidWasmMagic(wasmBytes)) {
    return { ok: false, error: 'INVALID_WASM_BINARY_HEADER' };
  }
  try {
    const compiled = await WebAssembly.compile(wasmBytes);
    let instance: WebAssembly.Instance | null = null;
    try {
      const imports = WebAssembly.Module.imports(compiled);
      const importObj: Record<string, Record<string, WebAssembly.ImportValue>> = {};
      for (const imp of imports) {
        if (!importObj[imp.module]) importObj[imp.module] = {};
        if (imp.kind === 'function') {
          importObj[imp.module][imp.name] = () => 0;
        } else if (imp.kind === 'memory') {
          importObj[imp.module][imp.name] = new WebAssembly.Memory({ initial: 256, maximum: 4096 });
        } else if (imp.kind === 'table') {
          importObj[imp.module][imp.name] = new WebAssembly.Table({
            initial: 16,
            element: 'anyfunc',
          });
        } else if (imp.kind === 'global') {
          importObj[imp.module][imp.name] = new WebAssembly.Global({ value: 'i32', mutable: true }, 0);
        }
      }
      instance = await WebAssembly.instantiate(compiled, importObj);
    } catch {
      // Derlenen modül standart dışı host importları gerektiriyorsa derlenmiş olarak tut
      instance = null;
    }

    loadedWasm = {
      module: compiled,
      instance,
      modelName,
      wasmBytesLength: wasmBytes.byteLength,
      modelBytes: modelBytes ? new Uint8Array(modelBytes) : null,
    };
    activeProfile = `user-wasm:${modelName}`;
    return { ok: true };
  } catch (err) {
    loadedWasm = null;
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'WASM_COMPILE_FAILED',
    };
  }
}

function tryDecodeWithLoadedWasm(samples: Float32Array, lang: string): string {
  if (!loadedWasm?.instance) return '';
  const exportsObj = loadedWasm.instance.exports as Record<string, unknown>;
  const mem = exportsObj.memory as WebAssembly.Memory | undefined;
  const alloc = exportsObj.caelus_alloc as ((bytes: number) => number) | undefined;
  const free = exportsObj.caelus_free as ((ptr: number, bytes: number) => void) | undefined;
  const transcribe = exportsObj.caelus_transcribe_pcm16k as
    | ((pcmPtr: number, sampleLen: number, outPtr: number, outCap: number, langCode: number) => number)
    | undefined;

  if (!mem || !alloc || !transcribe) {
    return '';
  }

  const langId = lang === 'tr' ? 0 : lang === 'en' ? 1 : lang === 'el' ? 2 : 3;
  const pcmByteLen = samples.length * 4;
  const outCap = 2048;
  const pcmPtr = alloc(pcmByteLen);
  const outPtr = alloc(outCap);
  try {
    new Float32Array(mem.buffer, pcmPtr, samples.length).set(samples);
    const written = transcribe(pcmPtr, samples.length, outPtr, outCap, langId);
    if (written > 0 && written <= outCap) {
      const slice = new Uint8Array(mem.buffer, outPtr, written);
      return new TextDecoder().decode(slice).trim();
    }
    return '';
  } catch {
    return '';
  } finally {
    if (free) {
      try {
        free(pcmPtr, pcmByteLen);
        free(outPtr, outCap);
      } catch {
        // ignore free error
      }
    }
  }
}

if (typeof self !== 'undefined' && typeof self.postMessage === 'function') {
  self.onmessage = async (event: MessageEvent<WhisperWorkerRequest>) => {
    const msg = event.data;
    if (!msg || !msg.id) return;

    if (msg.type === 'INIT_WHISPER_RUNTIME') {
      if (!loadedWasm) {
        activeProfile = msg.modelProfile || 'pcm-16khz-vad';
      }
      const response: WhisperWorkerAnalysisResult = {
        id: msg.id,
        ok: true,
        ready: true,
        modelProfile: activeProfile,
        supportedLocales: ['tr', 'en', 'el', 'fr'],
        lang: msg.lang,
        workerEngineTier: loadedWasm ? 'browser_whisper_wasm' : 'pcm_vad_only',
        wasmModuleLoaded: Boolean(loadedWasm),
        wasmModelName: loadedWasm?.modelName ?? null,
        wasmBytesLength: loadedWasm?.wasmBytesLength ?? 0,
      };
      self.postMessage(response);
      return;
    }

    if (msg.type === 'LOAD_WHISPER_WASM_MODULE') {
      const result = await loadUserWhisperWasm(msg.wasmBytes, msg.modelName, msg.modelBytes);
      const response: WhisperWorkerAnalysisResult = {
        id: msg.id,
        ok: result.ok,
        ready: result.ok,
        modelProfile: activeProfile,
        supportedLocales: ['tr', 'en', 'el', 'fr'],
        lang: msg.lang,
        workerEngineTier: loadedWasm ? 'browser_whisper_wasm' : 'pcm_vad_only',
        wasmModuleLoaded: Boolean(loadedWasm),
        wasmModelName: loadedWasm?.modelName ?? null,
        wasmBytesLength: loadedWasm?.wasmBytesLength ?? 0,
        error: result.error,
      };
      self.postMessage(response);
      return;
    }

    if (msg.type === 'UNLOAD_WHISPER_WASM_MODULE') {
      loadedWasm = null;
      activeProfile = 'pcm-16khz-vad';
      const response: WhisperWorkerAnalysisResult = {
        id: msg.id,
        ok: true,
        ready: true,
        modelProfile: activeProfile,
        workerEngineTier: 'pcm_vad_only',
        wasmModuleLoaded: false,
        wasmModelName: null,
        wasmBytesLength: 0,
      };
      self.postMessage(response);
      return;
    }

    if (msg.type === 'ANALYZE_PCM_16KHZ') {
      const metrics = analyzePcm16kSignal(msg.samples);
      const decodedTranscript =
        loadedWasm && metrics.voiceDetected ? tryDecodeWithLoadedWasm(msg.samples, msg.lang) : '';

      const response: WhisperWorkerAnalysisResult = {
        id: msg.id,
        ok: true,
        modelProfile: activeProfile,
        voiceDetected: metrics.voiceDetected,
        rmsEnergy: metrics.rmsEnergy,
        zeroCrossingRate: metrics.zeroCrossingRate,
        peakAmplitude: metrics.peakAmplitude,
        durationSeconds: metrics.durationSeconds,
        estimatedSnrDb: metrics.estimatedSnrDb,
        transcript: decodedTranscript,
        lang: msg.lang,
        workerEngineTier: loadedWasm ? 'browser_whisper_wasm' : 'pcm_vad_only',
        wasmModuleLoaded: Boolean(loadedWasm),
        wasmModelName: loadedWasm?.modelName ?? null,
        wasmBytesLength: loadedWasm?.wasmBytesLength ?? 0,
      };
      self.postMessage(response);
    }
  };
}
