import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { askKahin, KAHIN_PROGRAM_SHA256, kahinInput, runKahin, toBytes, type KahinPlan } from '../../src/rattle/kahin';
import { runX64 } from '../../src/rattle/x64';

const FILE = path.resolve('public/rattle/kahin.elf');
const program = new Uint8Array(readFileSync(FILE));
const U = 0xffffffff;
/** 300 calls. AnTT checks the proved definitions against the same answers (verification/rattle-kahin). */
const cases = JSON.parse(readFileSync('verification/rattle-kahin/cases.json', 'utf8')) as Array<{ input: number[]; output: number[] }>;
const words = (input: number[]) => {
  const w = new Uint32Array(44).fill(U);
  w.set(input);
  return w;
};

const at = (iso: string) => Date.parse(iso);
const PLAN: KahinPlan = {
  etaMs: at('2027-01-10T08:00:00Z'),
  windowOpensMs: at('2027-01-10T06:00:00Z'),
  windowClosesMs: at('2027-01-10T20:00:00Z'),
  stayHours: 24,
  draftM: 9.4,
  marginM: 1.1,
  depthM: 11,
  waveM: 1.2,
  waveLimitM: 2,
  certificateEndsMs: [at('2027-03-01T23:59:00Z'), at('2027-01-11T10:00:00Z')],
};

describe('the Kâhin program', () => {
  it('is the file that the app expects', () => {
    expect(createHash('sha256').update(program).digest('hex')).toBe(KAHIN_PROGRAM_SHA256);
  });

  it('gives the expected answers in the interpreter', () => {
    expect(cases).toHaveLength(300);
    for (const c of cases) expect(runKahin(program, words(c.input))).toEqual(c.output);
  });

  it.runIf(process.platform === 'linux' && process.arch === 'x64')('gives the same answers on the processor itself', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'kahin-'));
    try {
      const file = path.join(dir, 'kahin');
      copyFileSync(FILE, file);
      chmodSync(file, 0o755);
      for (const c of cases) {
        const run = spawnSync(file, { input: toBytes(words(c.input)) });
        expect(run.status).toBe(0);
        expect([...run.stdout]).toEqual([...toBytes(Uint32Array.from(c.output))]);
      }
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it.each([
    ['a short input', 1, toBytes(words(cases[0].input)).subarray(0, 100)],
    ['another magic number', 2, toBytes(words([1, ...cases[0].input.slice(1)]))],
    ['another version', 2, toBytes(words([cases[0].input[0], 1, ...cases[0].input.slice(2)]))],
    ['too many certificates', 3, toBytes(words([...cases[0].input.slice(0, 11), 33]))],
    ['a number that is too large', 5, toBytes(words([...cases[0].input.slice(0, 2), 0x80000000, ...cases[0].input.slice(3)]))],
  ])('refuses %s', (_name, code, input) => {
    expect(runX64(program, input)).toMatchObject({ exitCode: code, output: new Uint8Array() });
  });
});

describe('askKahin', () => {
  it('answers a whole plan', () => {
    expect(askKahin(program, PLAN)).toEqual({
      leastDelayMin: 121,
      leastDelayRule: 'certificate',
      delayRulesKnown: 2,
      windowDelayMin: 721,
      certificateDelayMin: 121,
      certificateStayMin: 121,
      waterLossCm: 51,
      waveRiseCm: 81,
      firstCertificate: 1,
    });
  });

  it('leaves a rule unknown when one of its numbers is', () => {
    const answer = askKahin(program, { ...PLAN, windowClosesMs: null, depthM: null, waveM: null, certificateEndsMs: [PLAN.certificateEndsMs[0], null] });
    expect(answer).toMatchObject({ leastDelayMin: null, leastDelayRule: null, delayRulesKnown: 0, windowDelayMin: null, certificateDelayMin: null, waterLossCm: null, waveRiseCm: null, firstCertificate: null });
  });

  it('never rounds a plan to the safe side', () => {
    const w = kahinInput({ ...PLAN, etaMs: 60_001, windowOpensMs: 60_001, windowClosesMs: 119_999, stayHours: 1.001, draftM: 9.401, marginM: 1.1, depthM: 11.009, waveM: 1.201, waveLimitM: 2.009, certificateEndsMs: [119_999] });
    expect(Array.from(w.subarray(2, 13))).toEqual([2, 2, 1, 61, 941, 110, 1100, 121, 200, 1, 1]);
  });

  it('refuses numbers and lists that do not fit', () => {
    expect(() => askKahin(program, { ...PLAN, draftM: -1 })).toThrow(RangeError);
    expect(() => askKahin(program, { ...PLAN, depthM: 1e9 })).toThrow(RangeError);
    expect(() => askKahin(program, { ...PLAN, stayHours: NaN })).toThrow(RangeError);
    expect(() => askKahin(program, { ...PLAN, certificateEndsMs: Array(33).fill(0) })).toThrow(RangeError);
  });
});
