import type { Field } from './words';

/** Everything Kâhin writes and says in one language. */
export interface KahinText {
  /** For numbers, dates and the device voice. */
  locale: string;
  copy: Record<
    'title' | 'tell' | 'skip' | 'again' | 'soundOn' | 'soundOff' | 'listen' | 'voiceProblem' | 'noVoice' | 'keelMark' | 'bedMark' | 'all' | 'notYet' | 'opens' | 'closes' | 'stay' | 'draft' | 'margin' | 'depth' | 'waveLimit' | 'loading' | 'failed' | 'badInput' | 'tooMany' | 'unknown' | 'needs' | 'least' | 'byWindow' | 'partly' | 'window' | 'certDelay' | 'certStay' | 'water' | 'wave' | 'already' | 'eta' | 'waveNow' | 'certs' | 'noCerts' | 'noDate' | 'days' | 'hours' | 'minutes' | 'fEta' | 'fOpens' | 'fCloses' | 'fStay' | 'fCerts' | 'fDraft' | 'fMargin' | 'fDepth' | 'fWave' | 'fWaveLimit' | 'why' | 'how' | 'limits' | 'program' | 'other' | Field,
    string
  >;
  ask: Record<Field, string>;
  say: {
    arrives: (a: string) => string;
    arrivalUnknown: string;
    noted: string;
    missBerth: string;
    lateBerth: (t: string) => string;
    noCertificate: string;
    undated: string;
    certEnds: (c: string) => string;
    certLate: (t: string, c: string) => string;
    depthShort: string;
    waterFalls: (m: string) => string;
    waveUnknown: string;
    waveAbove: string;
    waveRises: (m: string) => string;
    allRight: string;
    cannotSay: string;
    oneRule: string;
    failsAtBerth: string;
    failsAtCertificate: (c: string) => string;
    breaksAtBerth: (t: string) => string;
    breaksAtCertificate: (t: string, c: string) => string;
  };
}
