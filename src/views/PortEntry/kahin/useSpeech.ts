import { useEffect, useRef, useState, type RefObject } from 'react';
import { calmMotion } from './KahinSea';
import { createSeaSound, type SeaSound } from './seaSound';

const LETTERS_PER_SECOND = 14;

/**
 * A voice of the device itself, null when it has none for the language, undefined while that isn't known.
 * Other voices send the text to a server, and Kâhin sends nothing anywhere.
 */
function useDeviceVoice(locale: string): SpeechSynthesisVoice | null | undefined {
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>();
  useEffect(() => {
    if (typeof speechSynthesis === 'undefined') {
      setVoice(null);
      return;
    }
    const pick = (last: boolean) => {
      const all = speechSynthesis.getVoices();
      const tag = (v: SpeechSynthesisVoice) => v.lang.replace('_', '-');
      const score = (v: SpeechSynthesisVoice) => (/premium|enhanced|natural|geliştirilmiş/i.test(v.name) ? 2 : 0) + (tag(v) === locale ? 1 : 0);
      const own = all.filter((v) => v.localService && tag(v).startsWith(locale.slice(0, 2)));
      own.sort((a, b) => score(b) - score(a));
      if (own[0] || all.length > 0 || last) setVoice(own[0] ?? null);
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
    const wake = () => {
      if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    };
    const hidden = () => void (document.hidden ? ctx.suspend() : ctx.resume()).catch(() => {});
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
      document.removeEventListener('visibilitychange', hidden);
      sound.current?.close();
      sound.current = null;
    };
  }, [aloud]);
  return sound;
}

/**
 * Says `text` letter by letter, and aloud when `aloud` is on. Returns how many letters are said, the one
 * being said (it moves the sea) and whether the device has a voice for the language (undefined: not known yet).
 */
export function useSpeech(text: string, locale: string, aloud: boolean): { said: number; letter: RefObject<string | null>; hasVoice: boolean | undefined } {
  const voice = useDeviceVoice(locale);
  const sound = useSeaSound(aloud);
  const letter = useRef<string | null>(null);
  const [said, setSaid] = useState(0);

  useEffect(() => {
    if (!text) return;
    setSaid(calmMotion() ? text.length : 0);
    let at = 0;
    let last = performance.now();
    let pause = 0;
    const speaker = aloud && voice ? new SpeechSynthesisUtterance(text) : null;
    let speaking = false;
    let begun = false;
    let wait: ReturnType<typeof setTimeout> | undefined;
    const speak = () => {
      if (!speaker || begun) return;
      speechSynthesis.cancel();
      speechSynthesis.speak(speaker);
    };
    if (speaker && voice) {
      speaker.voice = voice;
      speaker.lang = voice.lang;
      speaker.rate = 0.95;
      speaker.pitch = 0.8;
      speaker.onstart = () => {
        begun = speaking = true;
        at = 0;
      };
      speaker.onboundary = (e) => {
        at = Math.max(at, e.charIndex);
      };
      speaker.onend = speaker.onerror = () => {
        speaking = false;
      };
      // A short wait, so that Kâhin doesn't start over at each key while a number is typed.
      wait = setTimeout(speak, 300);
      // iPhones let a page speak only from a touch the first time.
      window.addEventListener('pointerup', speak);
    }
    const timer = setInterval(() => {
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
      sound.current?.swell(!done || speaking);
      sound.current?.letter(letter.current?.toLocaleLowerCase('tr') ?? null, speaking);
      if (!calmMotion()) setSaid(Math.floor(at));
      if (done && !speaking && (begun || !speaker)) clearInterval(timer);
    }, 40);
    return () => {
      clearInterval(timer);
      clearTimeout(wait);
      window.removeEventListener('pointerup', speak);
      letter.current = null;
      sound.current?.letter(null, false);
      sound.current?.swell(false);
      if (speaker) speechSynthesis.cancel();
    };
  }, [text, aloud, voice, sound]);

  return { said, letter, hasVoice: voice === undefined ? undefined : voice !== null };
}
