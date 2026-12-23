/**
 * Kâhin: the smallest upset that breaks a port call.
 *
 * The rules are written in Rattle (`verification/rattle-kahin/rt/kahin/main.rt`) and only there. This
 * module turns a plan into the program's 44 input words, runs the compiled program (`x64.ts`) and reads
 * its 15 output words. It holds no copy of the rules: if the program can't run, there is no answer.
 */
import { runX64 } from './x64';

export const KAHIN_PROGRAM_URL = '/rattle/kahin.elf';
/** SHA-256 of `public/rattle/kahin.elf`. `verification/rattle-kahin/build.sh` prints it. */
export const KAHIN_PROGRAM_SHA256 = '9f1156c4ef2b781de1ade04daacd0635469693fb470a2875cbaa29b033d3cbec';
export const KAHIN_MAX_CERTIFICATES = 32;

const MAGIC = 0x4b414832;
const VERSION = 2;
const UNKNOWN = 0xffffffff;
const INPUT_WORDS = 44;
const OUTPUT_WORDS = 15;
const LIMIT = 0x80000000;

/** Times are milliseconds since 1970 (UTC), lengths are metres, and null is unknown. */
export interface KahinPlan {
  etaMs: number | null;
  windowOpensMs: number | null;
  windowClosesMs: number | null;
  stayHours: number | null;
  draftM: number | null;
  marginM: number | null;
  depthM: number | null;
  waveM: number | null;
  waveLimitM: number | null;
  /** The last instant at which each certificate is valid. */
  certificateEndsMs: Array<number | null>;
}

export interface KahinAnswer {
  /** The least delay of arrival, in minutes, that breaks a rule whose numbers are known. 0: broken already. */
  leastDelayMin: number | null;
  leastDelayRule: 'window' | 'certificate' | null;
  /** Whether both delay rules, one of them or none could be answered. */
  delayRulesKnown: 0 | 1 | 2;
  windowDelayMin: number | null;
  certificateDelayMin: number | null;
  /** The least extra stay, in minutes, that outlasts a certificate. */
  certificateStayMin: number | null;
  /** The least loss of water depth, in centimetres, that breaks the margin under the keel. */
  waterLossCm: number | null;
  /** The least rise of the waves, in centimetres, above the limit. */
  waveRiseCm: number | null;
  /** Index in `certificateEndsMs` of the certificate that ends first. */
  firstCertificate: number | null;
}

/** `scaled` as a whole number, rounded to the unsafe side. What binary fractions add (110.00000000000001) is dropped. */
function whole(scaled: number | null, round: 'up' | 'down', name: string): number {
  if (scaled === null) return UNKNOWN;
  const nearest = Math.round(scaled);
  const n = Math.abs(scaled - nearest) < 1e-6 ? nearest : round === 'up' ? Math.ceil(scaled) : Math.floor(scaled);
  if (!(n >= 0 && n < LIMIT)) throw new RangeError(`${name} is out of range`);
  return n;
}

const minutes = (ms: number | null) => (ms === null ? null : ms / 60_000);
const times = (n: number | null, by: number) => (n === null ? null : n * by);

/** The program's input. A number that isn't whole is rounded so that the plan never looks safer than it is. */
export function kahinInput(plan: KahinPlan): Uint32Array {
  const certs = plan.certificateEndsMs;
  if (certs.length > KAHIN_MAX_CERTIFICATES) throw new RangeError('more than 32 certificates');
  const words = new Uint32Array(INPUT_WORDS).fill(UNKNOWN);
  words.set([
    MAGIC,
    VERSION,
    whole(minutes(plan.etaMs), 'up', 'arrival'),
    whole(minutes(plan.windowOpensMs), 'up', 'window opening'),
    whole(minutes(plan.windowClosesMs), 'down', 'window closing'),
    whole(times(plan.stayHours, 60), 'up', 'stay'),
    whole(times(plan.draftM, 100), 'up', 'draft'),
    whole(times(plan.marginM, 100), 'up', 'margin'),
    whole(times(plan.depthM, 100), 'down', 'depth'),
    whole(times(plan.waveM, 100), 'up', 'wave'),
    whole(times(plan.waveLimitM, 100), 'down', 'wave limit'),
    certs.length,
    ...certs.map((ms) => whole(minutes(ms), 'down', 'certificate')),
  ]);
  return words;
}

export function toBytes(words: Uint32Array): Uint8Array {
  const bytes = new Uint8Array(words.length * 4);
  const view = new DataView(bytes.buffer);
  words.forEach((w, i) => view.setUint32(i * 4, w, true));
  return bytes;
}

/** Runs the program on its input words and returns its output words. */
export function runKahin(program: Uint8Array, input: Uint32Array): number[] {
  const { exitCode, output } = runX64(program, toBytes(input));
  if (exitCode !== 0 || output.length !== OUTPUT_WORDS * 4) throw new Error(`the Kâhin program refused its input (${exitCode})`);
  const view = new DataView(output.buffer, output.byteOffset, output.byteLength);
  return Array.from({ length: OUTPUT_WORDS }, (_, i) => view.getUint32(i * 4, true));
}

export function askKahin(program: Uint8Array, plan: KahinPlan): KahinAnswer {
  const input = kahinInput(plan);
  const out = runKahin(program, input);
  const [magic, known, least, rule, window, certificate, stay, water, wave, place, , eta, stayEcho, count, version] = out;
  // The program repeats part of its input, so an answer can't be taken for another plan's.
  if (magic !== MAGIC || version !== VERSION || eta !== input[2] || stayEcho !== input[5] || count !== input[11] || known > 2 || rule > 2)
    throw new Error('the Kâhin program gave an answer that does not match its input');
  const n = (word: number) => (word === UNKNOWN ? null : word);
  return {
    leastDelayMin: n(least),
    leastDelayRule: rule === 1 ? 'window' : rule === 2 ? 'certificate' : null,
    delayRulesKnown: known as 0 | 1 | 2,
    windowDelayMin: n(window),
    certificateDelayMin: n(certificate),
    certificateStayMin: n(stay),
    waterLossCm: n(water),
    waveRiseCm: n(wave),
    firstCertificate: n(place),
  };
}

let loading: Promise<Uint8Array> | null = null;

/** Fetches the program once and refuses any file but the one that the tests have checked. */
export function loadKahinProgram(): Promise<Uint8Array> {
  loading ??= (async () => {
    const response = await fetch(KAHIN_PROGRAM_URL);
    if (!response.ok) throw new Error(`the Kâhin program could not be loaded (${response.status})`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const sha = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
    if (sha !== KAHIN_PROGRAM_SHA256) throw new Error('the Kâhin program is not the expected file');
    return bytes;
  })();
  loading.catch(() => {
    loading = null;
  });
  return loading;
}
