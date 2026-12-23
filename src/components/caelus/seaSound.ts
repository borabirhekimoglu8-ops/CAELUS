import { soundOf } from './sea';

/**
 * The sound of the sea under the words of CAELUS, made here from noise, with no recording and no download. Each
 * letter opens the noise at the two pitches (formants) that make a mouth say it, so the water whispers along.
 */
const FORMANTS: Record<string, [number, number]> = {
  a: [750, 1300], e: [530, 1850], ı: [370, 1450], i: [300, 2250], o: [480, 900], ö: [430, 1550], u: [330, 800], ü: [300, 1750],
};
const HISS = /[sşzcçjfh]/;

export interface SeaSound {
  letter(letter: string | null, soft: boolean): void;
  /** Lets the sea come up, or go quiet. */
  swell(on: boolean): void;
  close(): void;
}

export function createSeaSound(ctx: BaseAudioContext, close: () => void = () => {}): SeaSound {
  const seconds = 5;
  const noise = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource();
  source.buffer = noise;
  source.loop = true;

  const out = ctx.createGain();
  out.gain.value = 0;
  out.connect(ctx.destination);
  const filter = (type: BiquadFilterType, frequency: number, q: number, level: number) => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = level;
    source.connect(f).connect(g).connect(out);
    return { f, g };
  };
  // The sea itself: a deep roll and a thin wash, each coming and going at its own pace.
  const roll = filter('lowpass', 210, 0.4, 0.2);
  const wash = filter('bandpass', 900, 0.5, 0.03);
  const pace = (hertz: number, depth: number, onto: AudioParam) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = hertz;
    g.gain.value = depth;
    o.connect(g).connect(onto);
    o.start();
  };
  pace(0.13, 0.09, roll.g.gain);
  pace(0.19, 0.018, wash.g.gain);
  const [low, high, hiss] = [filter('bandpass', 500, 7, 0), filter('bandpass', 1500, 9, 0), filter('highpass', 4200, 0.5, 0)];
  source.start();

  return {
    letter(spoken, soft) {
      const letter = spoken && soundOf(spoken);
      const t = ctx.currentTime;
      const formants = letter ? FORMANTS[letter] : undefined;
      const level = soft ? 0.35 : 1;
      if (formants) {
        low.f.frequency.setTargetAtTime(formants[0], t, 0.025);
        high.f.frequency.setTargetAtTime(formants[1], t, 0.025);
      }
      const open = formants ? 1 : letter && /\p{L}/u.test(letter) ? 0.25 : 0;
      low.g.gain.setTargetAtTime(0.9 * level * open, t, 0.03);
      high.g.gain.setTargetAtTime(0.6 * level * open, t, 0.03);
      hiss.g.gain.setTargetAtTime(letter && HISS.test(letter) ? 0.05 * level : 0, t, 0.02);
    },
    swell(on) {
      out.gain.setTargetAtTime(on ? 1.6 : 0, ctx.currentTime, on ? 0.5 : 1.4);
    },
    close() {
      source.stop();
      close();
    },
  };
}
