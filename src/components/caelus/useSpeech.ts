import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { audioSession, deviceVoice, leaveVoiceToPhone, onTap } from '../../voice/deviceVoice';
import { calmMotion } from './SeaCanvas';
import { createSeaSound, type SeaSound } from './seaSound';

const LETTERS_PER_SECOND = 14;
/** One choice for the whole app: CAELUS speaks aloud unless the user has turned the voice off. */
const VOICE_KEY = 'caelus.kahin.voice.v1';

export function useVoiceChoice(): [boolean, () => void] {
  const [aloud, setAloud] = useState(() => localStorage.getItem(VOICE_KEY) !== 'off');
  const toggle = () => {
    localStorage.setItem(VOICE_KEY, aloud ? 'off' : 'on');
    setAloud(!aloud);
  };
  return [aloud, toggle];
}

/**
 * A voice of the device itself, null when it has none for the language, undefined while that isn't known.
 * Other voices send the text to a server, and CAELUS sends nothing anywhere.
 */
function useDeviceVoice(locale: string): SpeechSynthesisVoice | null | undefined {
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>();
  useEffect(() => {
    if (typeof speechSynthesis === 'undefined') {
      setVoice(null);
      return;
    }
    const pick = (last: boolean) => {
      const own = deviceVoice(locale);
      if (own || last || speechSynthesis.getVoices().length > 0) setVoice(own);
    };
    const changed = () => pick(true);
    pick(false);
    speechSynthesis.addEventListener?.('voiceschanged', changed);
    const wait = setTimeout(changed, 2000);
    return () => {
      clearTimeout(wait);
      speechSynthesis.removeEventListener?.('voiceschanged', changed);
    };
  }, [locale]);
  return voice;
}

/** The sea's sound, made on first use. Browsers keep it silent until the user has touched the page. */
function useSeaSound(aloud: boolean): RefObject<SeaSound | null> {
  const sound = useRef<SeaSound | null>(null);
  useEffect(() => {
    if (!aloud || typeof AudioContext === 'undefined') return;
    const ctx = new AudioContext();
    sound.current = createSeaSound(ctx, () => void ctx.close());
    audioSession('playback');
    const wake = () => {
      if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    };
    const hidden = () => void (document.hidden ? ctx.suspend() : ctx.resume()).catch(() => {});
    // A tap may also be needed again: an iPhone stops the sound for a call or when it is locked.
    window.addEventListener('touchend', wake);
    window.addEventListener('click', wake);
    window.addEventListener('keydown', wake);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('touchend', wake);
      window.removeEventListener('click', wake);
      window.removeEventListener('keydown', wake);
      document.removeEventListener('visibilitychange', hidden);
      sound.current?.close();
      sound.current = null;
    };
  }, [aloud]);
  return sound;
}

export interface Speech {
  /** How many letters are said. */
  said: number;
  /** The letter being said; it moves the sea. */
  letter: RefObject<string | null>;
  /** Whether the device has a voice for the language; undefined while that isn't known. */
  hasVoice: boolean | undefined;
  /** Says the text again from the start. Called in a tap, it also starts a voice the browser held back. */
  again: () => void;
  /** Why the device couldn't speak, in the browser's own word, or null. */
  problem: string | null;
}

/**
 * Says `text` letter by letter, and aloud when `aloud` is on. With `hold`, nothing is heard until `again` is
 * called; the letters still run.
 */
export function useSpeech(text: string, locale: string, aloud: boolean, hold = false): Speech {
  const voice = useDeviceVoice(locale);
  // Mixed under a voice, the made sea sound crackles and doubles it, so it plays only where there is none.
  const sound = useSeaSound(aloud && voice === null);
  const letter = useRef<string | null>(null);
  const restart = useRef<() => void>(() => {});
  const again = useCallback(() => restart.current(), []);
  const [said, setSaid] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!text) return;
    let at = 0;
    let last = performance.now();
    let pause = 0;
    let speaking = false;
    let held = hold;
    let speaker: SpeechSynthesisUtterance | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;

    const speak = () => {
      if (!aloud || !voice || held) return;
      const next = new SpeechSynthesisUtterance(text);
      speaker = next;
      if (!leaveVoiceToPhone()) next.voice = voice;
      next.lang = voice.lang;
      next.rate = 1;
      next.onstart = () => {
        if (speaker !== next) return;
        speaking = true;
        heldBack();
        setProblem(null);
        begin();
      };
      next.onboundary = (e) => {
        if (speaker === next) at = Math.max(at, e.charIndex);
      };
      next.onend = () => {
        if (speaker === next) speaking = false;
      };
      next.onerror = (e) => {
        if (speaker !== next) return;
        speaking = false;
        if (e.error !== 'canceled' && e.error !== 'interrupted') setProblem(e.error);
      };
      // Heard with an iPhone's silent switch on, like a video.
      audioSession('playback');
      // Safari can lose words that follow a needless cancel().
      if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
      speechSynthesis.speak(next);
    };

    const tick = () => {
      const t = performance.now();
      const dt = t - last;
      last = t;
      if (pause > 0) pause -= dt;
      else {
        const before = Math.floor(at);
        at = Math.min(text.length, at + (dt / 1000) * LETTERS_PER_SECOND);
        if (Math.floor(at) > before && /[.?!:]/.test(text[before] ?? '') && !speaking) pause = 300;
      }
      const done = at >= text.length;
      letter.current = done || pause > 0 ? null : text[Math.floor(at)];
      sound.current?.swell(!held && (!done || speaking));
      sound.current?.letter(held ? null : (letter.current?.toLocaleLowerCase('tr') ?? null));
      if (!calmMotion()) setSaid(Math.floor(at));
      if (done && !speaking) clearInterval(timer);
    };
    const begin = () => {
      at = pause = 0;
      last = performance.now();
      setSaid(calmMotion() ? text.length : 0);
      clearInterval(timer);
      timer = setInterval(tick, 40);
    };

    begin();
    // A short wait, so that CAELUS doesn't start over at each key while a number is typed. If the browser
    // holds the voice back until a tap, the next tap starts it.
    const wait = setTimeout(speak, 300);
    const heldBack = aloud && voice && !hold ? onTap(() => !speaking && speak()) : () => {};
    restart.current = () => {
      clearTimeout(wait);
      heldBack();
      held = false;
      begin();
      speak();
    };
    return () => {
      clearInterval(timer);
      clearTimeout(wait);
      heldBack();
      restart.current = () => {};
      letter.current = null;
      sound.current?.letter(null);
      sound.current?.swell(false);
      if (speaker) speechSynthesis.cancel();
      speaker = null;
    };
  }, [text, aloud, voice, sound, hold]);

  return { said, letter, hasVoice: voice === undefined ? undefined : voice !== null, again, problem };
}
