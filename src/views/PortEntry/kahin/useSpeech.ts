import { useEffect, useRef, useState, type RefObject } from 'react';
import { calmMotion } from './KahinFace';

const LETTERS_PER_SECOND = 17;

/** A voice of the device itself. Others send the text to a server, and Kâhin sends nothing anywhere. */
function useDeviceVoice(locale: string): SpeechSynthesisVoice | null {
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>(null);
  useEffect(() => {
    if (typeof speechSynthesis === 'undefined') return;
    const pick = () => {
      const own = speechSynthesis.getVoices().filter((v) => v.localService && v.lang.replace('_', '-').startsWith(locale.slice(0, 2)));
      setVoice(own.find((v) => v.lang.replace('_', '-') === locale) ?? own[0] ?? null);
    };
    pick();
    speechSynthesis.addEventListener?.('voiceschanged', pick);
    return () => speechSynthesis.removeEventListener?.('voiceschanged', pick);
  }, [locale]);
  return voice;
}

/**
 * Says `text` letter by letter, and aloud when `aloud` is on. Returns how many letters are said, the one
 * being said (for the lips) and whether this device has a voice of its own for the language.
 */
export function useSpeech(text: string, locale: string, aloud: boolean): { said: number; letter: RefObject<string | null>; hasVoice: boolean } {
  const voice = useDeviceVoice(locale);
  const letter = useRef<string | null>(null);
  const [said, setSaid] = useState(0);

  useEffect(() => {
    if (!text) return;
    if (calmMotion()) setSaid(text.length);
    else setSaid(0);
    let at = 0;
    let last = performance.now();
    let pause = 0;
    const speaker = aloud && voice ? new SpeechSynthesisUtterance(text) : null;
    let speaking = speaker !== null;
    if (speaker && voice) {
      speaker.voice = voice;
      speaker.lang = voice.lang;
      speaker.onboundary = (e) => {
        at = Math.max(at, e.charIndex);
      };
      speaker.onend = speaker.onerror = () => {
        speaking = false;
      };
      speechSynthesis.cancel();
      speechSynthesis.speak(speaker);
    }
    const timer = setInterval(() => {
      const t = performance.now();
      const dt = t - last;
      last = t;
      if (pause > 0) pause -= dt;
      else {
        const before = Math.floor(at);
        at = Math.min(text.length, at + (dt / 1000) * LETTERS_PER_SECOND);
        if (Math.floor(at) > before && /[.?!:]/.test(text[before] ?? '') && !speaking) pause = 260;
      }
      const done = at >= text.length;
      letter.current = done || pause > 0 ? null : text[Math.floor(at)];
      if (!calmMotion()) setSaid(Math.floor(at));
      if (done && !speaking) clearInterval(timer);
    }, 40);
    return () => {
      clearInterval(timer);
      letter.current = null;
      if (speaker) speechSynthesis.cancel();
    };
  }, [text, aloud, voice]);

  return { said, letter, hasVoice: voice !== null };
}
