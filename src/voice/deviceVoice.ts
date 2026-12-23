/**
 * The device's own speaking voice, shared by everything in the app that talks.
 *
 * Safari, and so every browser on an iPhone, drops `speak()` without an error until the page has called it
 * once inside a tap (WebKit's `SpeechSynthesis::speak`). A pointer event doesn't count as a tap there, only
 * `touchend` and `click` do. So the first tap anywhere says a silent word, and Kâhin can speak later by itself.
 */

const TAPS = ['touchend', 'click', 'keydown'] as const;

let ready = false;

/** Call once when the app starts. */
export function readyVoiceOnFirstTap(): void {
  if (ready || typeof window === 'undefined' || typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') return;
  ready = true;
  onTap(() => {
    if (speechSynthesis.speaking || speechSynthesis.pending) return;
    const silent = new SpeechSynthesisUtterance(' ');
    silent.volume = 0;
    speechSynthesis.speak(silent);
  });
}

/** Runs `act` inside the next tap or key press, once. Returns a way to call it off. */
export function onTap(act: () => void): () => void {
  const off = () => TAPS.forEach((name) => window.removeEventListener(name, run, true));
  const run = () => {
    off();
    act();
  };
  TAPS.forEach((name) => window.addEventListener(name, run, true));
  return off;
}

/** The best voice on the device for a language, or null. Others send the text to a server, so they aren't used. */
export function deviceVoice(locale: string): SpeechSynthesisVoice | null {
  const tag = (v: SpeechSynthesisVoice) => v.lang.replace('_', '-');
  const score = (v: SpeechSynthesisVoice) => (/premium|enhanced|natural|geliştirilmiş/i.test(v.name) ? 2 : 0) + (tag(v) === locale ? 1 : 0);
  const own = speechSynthesis.getVoices().filter((v) => v.localService && tag(v).startsWith(locale.slice(0, 2)));
  own.sort((a, b) => score(b) - score(a));
  return own[0] ?? null;
}

/**
 * An iPhone hides a downloaded "enhanced" voice from the list above, so naming a listed voice always gets the
 * basic one. Left unnamed, Safari speaks with the voice chosen for the language in the phone's settings.
 * `audioSession` is how Safari is told apart; its voices are all on the device.
 */
export function leaveVoiceToPhone(): boolean {
  return 'audioSession' in navigator;
}

type AudioSession = { type: string };
/** Without `playback` an iPhone whose ring switch is off plays nothing; with it, the microphone is refused. */
export function audioSession(type: 'playback' | 'auto'): void {
  const session = (navigator as { audioSession?: AudioSession }).audioSession;
  if (session) session.type = type;
}
