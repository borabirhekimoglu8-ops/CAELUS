import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Volume2 } from 'lucide-react';
import { useI18n, type CaelusLocale } from '../../i18n';
import type { BridgeNightTelemetrySnapshot } from './BridgeNightModeView';
import {
  answerCaptainCommand,
  matchCaptainCommand,
  SPEECH_LANG,
  type CaptainVoiceCommand,
} from '../../domain/voice/captainVoice';

/** The parts of the Web Speech API this component uses (Chrome still names it webkitSpeechRecognition). */
interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally?: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  start: () => void;
  stop: () => void;
}
interface RecognitionCtor {
  new (): RecognitionLike;
  available?: (opts: { langs: string[]; processLocally: boolean }) => Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>;
}

export type OfflineState = 'on_device' | 'downloadable' | 'needs_network' | 'unknown' | 'no_recognition';

interface VoiceUiCopy {
  readonly listen: string;
  readonly stopListening: string;
  readonly listening: string;
  readonly heard: string;
  readonly noRecognition: string;
  readonly offline: Record<Exclude<OfflineState, 'no_recognition'>, string>;
  readonly offlineNow: string;
  readonly tapHint: string;
  readonly commands: Record<Exclude<CaptainVoiceCommand, 'stop'>, string>;
  readonly error: string;
}

const UI: Record<CaelusLocale, VoiceUiCopy> = {
  tr: {
    listen: 'Dinlemeyi aç',
    stopListening: 'Dinlemeyi kapat',
    listening: 'Dinliyor. "Durum", "rüzgâr", "dalga", "uyarı", "liman", "saat" deyin; kapatmak için "dur".',
    heard: 'Duyulan',
    noRecognition: 'Bu tarayıcıda ses tanıma yok. Aşağıdaki düğmeler cevabı sesli okur.',
    offline: {
      on_device: 'Ses tanıma bu cihazda çalışıyor; internet gerekmez.',
      downloadable: 'Bu dil için cihaz üzerinde tanıma indirilebilir; şu an internet gerekir.',
      needs_network: 'Ses tanıma bu tarayıcıda internet gerektirir.',
      unknown: 'Tarayıcı ses tanımayı kendi sunucusunda yapabilir; internet yoksa çalışmayabilir.',
    },
    offlineNow: 'Şu an internet yok; ses tanıma çalışmayabilir. Düğmeler ve sesli okuma çalışır.',
    tapHint: 'Dokunarak sor',
    commands: { status: 'Durum', wind: 'Rüzgâr', wave: 'Dalga', visibility: 'Görüş', alerts: 'Uyarılar', next_port: 'Liman', time: 'Saat', ukc: 'Omurga altı' },
    error: 'Ses tanıma durdu',
  },
  en: {
    listen: 'Start listening',
    stopListening: 'Stop listening',
    listening: 'Listening. Say "status", "wind", "wave", "alerts", "port" or "time"; say "stop" to end.',
    heard: 'Heard',
    noRecognition: 'This browser has no speech recognition. The buttons below read the answer aloud.',
    offline: {
      on_device: 'Speech recognition runs on this device; no internet needed.',
      downloadable: 'On-device recognition can be downloaded for this language; for now it needs the internet.',
      needs_network: 'Speech recognition in this browser needs the internet.',
      unknown: 'The browser may recognise speech on its own server; it may not work without the internet.',
    },
    offlineNow: 'There is no internet now; speech recognition may not work. The buttons and read-aloud still work.',
    tapHint: 'Tap to ask',
    commands: { status: 'Status', wind: 'Wind', wave: 'Wave', visibility: 'Visibility', alerts: 'Alerts', next_port: 'Port', time: 'Time', ukc: 'Keel' },
    error: 'Speech recognition stopped',
  },
  el: {
    listen: 'Έναρξη ακρόασης',
    stopListening: 'Διακοπή ακρόασης',
    listening: 'Ακούω. Πείτε «κατάσταση», «άνεμος», «κύμα», «λιμάνι» ή «ώρα»· «σταμάτα» για τέλος.',
    heard: 'Ακούστηκε',
    noRecognition: 'Αυτό το πρόγραμμα περιήγησης δεν έχει αναγνώριση ομιλίας. Τα κουμπιά διαβάζουν την απάντηση.',
    offline: {
      on_device: 'Η αναγνώριση ομιλίας τρέχει σε αυτή τη συσκευή· δεν χρειάζεται διαδίκτυο.',
      downloadable: 'Η αναγνώριση στη συσκευή μπορεί να ληφθεί για αυτή τη γλώσσα· προς το παρόν χρειάζεται διαδίκτυο.',
      needs_network: 'Η αναγνώριση ομιλίας χρειάζεται διαδίκτυο σε αυτό το πρόγραμμα.',
      unknown: 'Το πρόγραμμα ίσως αναγνωρίζει ομιλία στον διακομιστή του· χωρίς διαδίκτυο ίσως δεν λειτουργεί.',
    },
    offlineNow: 'Δεν υπάρχει διαδίκτυο τώρα· η αναγνώριση ίσως δεν λειτουργεί. Τα κουμπιά λειτουργούν.',
    tapHint: 'Πατήστε για ερώτηση',
    commands: { status: 'Κατάσταση', wind: 'Άνεμος', wave: 'Κύμα', visibility: 'Ορατότητα', alerts: 'Ειδοποιήσεις', next_port: 'Λιμάνι', time: 'Ώρα', ukc: 'Τρόπιδα' },
    error: 'Η αναγνώριση ομιλίας σταμάτησε',
  },
  fr: {
    listen: "Démarrer l'écoute",
    stopListening: "Arrêter l'écoute",
    listening: "À l'écoute. Dites « état », « vent », « vague », « port » ou « heure » ; « stop » pour arrêter.",
    heard: 'Entendu',
    noRecognition: "Ce navigateur n'a pas de reconnaissance vocale. Les boutons lisent la réponse à voix haute.",
    offline: {
      on_device: "La reconnaissance vocale tourne sur cet appareil ; pas besoin d'internet.",
      downloadable: "La reconnaissance sur l'appareil peut être téléchargée pour cette langue ; pour l'instant il faut internet.",
      needs_network: 'La reconnaissance vocale de ce navigateur a besoin d’internet.',
      unknown: "Le navigateur peut reconnaître la voix sur son serveur ; sans internet cela peut ne pas marcher.",
    },
    offlineNow: "Pas d'internet en ce moment ; la reconnaissance peut ne pas marcher. Les boutons fonctionnent.",
    tapHint: 'Toucher pour demander',
    commands: { status: 'État', wind: 'Vent', wave: 'Vague', visibility: 'Visibilité', alerts: 'Alertes', next_port: 'Port', time: 'Heure', ukc: 'Pied de pilote' },
    error: 'La reconnaissance vocale s’est arrêtée',
  },
};

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function speak(text: string, lang: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
}

export interface CaptainVoiceModeProps {
  readonly telemetry: BridgeNightTelemetrySnapshot;
}

/** Prompt 27 (Part B.4, idea 24.6): hands-free questions on the bridge night screen. */
export const CaptainVoiceMode: React.FC<CaptainVoiceModeProps> = ({ telemetry }) => {
  const { locale } = useI18n();
  const ui = UI[locale] ?? UI.en;
  const lang = SPEECH_LANG[locale] ?? 'en-GB';
  const Ctor = recognitionCtor();
  const [offlineState, setOfflineState] = useState<OfflineState>(Ctor ? 'unknown' : 'no_recognition');
  const [online, setOnline] = useState<boolean>(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState<string | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<RecognitionLike | null>(null);
  const wantListening = useRef(false);
  const telemetryRef = useRef(telemetry);
  telemetryRef.current = telemetry;

  // Asked only once the user starts listening: in some Chromium builds this call ends the whole page
  // (seen in Chromium 159, 22 Dec 2026), and opening the bridge night screen must never do that.
  useEffect(() => {
    if (!listening || !Ctor?.available) return;
    let cancelled = false;
    void Ctor.available({ langs: [lang], processLocally: true })
      .then((r) => {
        if (cancelled) return;
        setOfflineState(r === 'available' ? 'on_device' : r === 'unavailable' ? 'needs_network' : 'downloadable');
        // Takes effect when the session restarts after a pause.
        if (r === 'available' && recRef.current) recRef.current.processLocally = true;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [Ctor, lang, listening]);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  const respond = useCallback(
    (cmd: CaptainVoiceCommand | null) => {
      const text = answerCaptainCommand(cmd, telemetryRef.current, locale);
      setAnswer(text);
      speak(text, lang);
    },
    [lang, locale]
  );

  const stop = useCallback(() => {
    wantListening.current = false;
    setListening(false);
    recRef.current?.stop();
  }, []);

  const start = useCallback(() => {
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = false;
    if (offlineState === 'on_device') rec.processLocally = true;
    rec.onresult = (ev) => {
      const last = ev.results[ev.results.length - 1];
      const text = last?.[0]?.transcript ?? '';
      setHeard(text);
      const cmd = matchCaptainCommand(text);
      respond(cmd);
      if (cmd === 'stop') stop();
    };
    rec.onerror = (ev) => {
      setError(`${ui.error}${ev.error ? ` (${ev.error})` : ''}`);
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed' || ev.error === 'network') wantListening.current = false;
    };
    rec.onend = () => {
      // Hands-free: the browser ends a session after a pause; start again while the user wants it.
      if (wantListening.current) {
        try {
          rec.start();
        } catch {
          wantListening.current = false;
          setListening(false);
        }
      } else setListening(false);
    };
    recRef.current = rec;
    wantListening.current = true;
    setError(null);
    setListening(true);
    try {
      rec.start();
    } catch {
      wantListening.current = false;
      setListening(false);
      setError(ui.error);
    }
  }, [Ctor, lang, offlineState, respond, stop, ui.error]);

  useEffect(() => () => stop(), [stop]);

  const touchCommands = Object.keys(ui.commands) as Array<Exclude<CaptainVoiceCommand, 'stop'>>;

  return (
    <div data-testid="captain-voice-mode" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <p data-testid="captain-voice-offline-state" style={{ margin: 0, fontSize: '13px' }}>
        {offlineState === 'no_recognition' ? ui.noRecognition : ui.offline[offlineState]}
        {!online && offlineState !== 'on_device' ? ` ${ui.offlineNow}` : ''}
      </p>
      {Ctor && (
        <button
          type="button"
          data-testid="captain-voice-toggle"
          className="caelus-bridge-touch-btn"
          aria-pressed={listening}
          onClick={() => (listening ? stop() : start())}
          style={{ minHeight: '56px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
        >
          {listening ? <MicOff size={18} /> : <Mic size={18} />}
          {listening ? ui.stopListening : ui.listen}
        </button>
      )}
      {listening && <span style={{ fontSize: '12px' }}>{ui.listening}</span>}
      <div role="group" aria-label={ui.tapHint} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: '6px' }}>
        {touchCommands.map((cmd) => (
          <button
            key={cmd}
            type="button"
            data-testid={`captain-voice-cmd-${cmd}`}
            className="caelus-bridge-touch-btn"
            onClick={() => respond(cmd)}
            style={{ minHeight: '56px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
          >
            <Volume2 size={14} />
            {ui.commands[cmd]}
          </button>
        ))}
      </div>
      {heard && <span data-testid="captain-voice-heard" style={{ fontSize: '12px' }}>{`${ui.heard}: ${heard}`}</span>}
      {answer && (
        <p data-testid="captain-voice-answer" aria-live="polite" style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>
          {answer}
        </p>
      )}
      {error && (
        <span role="alert" style={{ fontSize: '12px' }}>
          {error}
        </span>
      )}
    </div>
  );
};
