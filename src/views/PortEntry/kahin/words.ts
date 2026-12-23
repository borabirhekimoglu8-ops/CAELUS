/**
 * What Kâhin says. Every sentence is put together from the program's answer and the user's own numbers;
 * a number that isn't known is said to be unknown.
 */
import type { KahinAnswer } from '../../../rattle/kahin';
import { ar } from './lang/ar';
import { de } from './lang/de';
import { el } from './lang/el';
import { es } from './lang/es';
import { hr } from './lang/hr';
import { it } from './lang/it';
import { nb } from './lang/nb';
import { pl } from './lang/pl';
import { ru } from './lang/ru';
import { uk } from './lang/uk';
import { zh } from './lang/zh';
import { en } from './lang/en';
import { fr } from './lang/fr';
import { tr } from './lang/tr';
import type { KahinText } from './text';

export const KAHIN_TEXT = { tr, en, el, fr, es, de, it, pl, nb, hr, ru, uk, zh, ar } satisfies Record<string, KahinText>;
export type Lang = keyof typeof KAHIN_TEXT;

export const isKahinLang = (code: string): code is Lang => Object.hasOwn(KAHIN_TEXT, code);

export const FIELDS = ['opens', 'closes', 'stay', 'draft', 'margin', 'depth', 'waveLimit'] as const;
export type Field = (typeof FIELDS)[number];

export interface Situation {
  answer: KahinAnswer;
  /** Formatted arrival, or null when it isn't known. */
  arrival: string | null;
  waveKnown: boolean;
  certificateCount: number;
  /** Whether every certificate has its expiry date. */
  certificatesDated: boolean;
  /** The certificate that ends first. */
  certificate: string | null;
  /** The field that was answered last, and whether it was left unknown. */
  last: { field: Field; skipped: boolean } | null;
  /** The field to ask for, or null when all are done. */
  next: Field | null;
}

export function spokenDuration(total: number, lang: Lang): string {
  const units = ['day', 'hour', 'minute'];
  const { locale } = KAHIN_TEXT[lang];
  return [Math.floor(total / 1440), Math.floor((total % 1440) / 60), total % 60]
    .map((n, i) => (n === 0 ? '' : new Intl.NumberFormat(locale, { style: 'unit', unit: units[i], unitDisplay: 'long' }).format(n)))
    .filter(Boolean)
    .join(' ');
}

export function metres(cm: number, lang: Lang): string {
  return `${(cm / 100).toLocaleString(KAHIN_TEXT[lang].locale, { minimumFractionDigits: 2 })} m`;
}

function reaction(s: Situation, lang: Lang): string {
  if (!s.last) return '';
  const { field, skipped } = s.last;
  const { say } = KAHIN_TEXT[lang];
  const a = s.answer;
  if (skipped) return say.noted;
  const time = (n: number) => spokenDuration(n, lang);
  if (field === 'closes' && a.windowDelayMin !== null) return a.windowDelayMin === 0 ? say.missBerth : say.lateBerth(time(a.windowDelayMin));
  if (field === 'stay') {
    if (s.certificateCount === 0) return say.noCertificate;
    if (!s.certificatesDated) return say.undated;
    if (a.certificateDelayMin === 0) return say.certEnds(String(s.certificate));
    if (a.certificateDelayMin !== null) return say.certLate(time(a.certificateDelayMin), String(s.certificate));
  }
  if (field === 'depth' && a.waterLossCm !== null) return a.waterLossCm === 0 ? say.depthShort : say.waterFalls(metres(a.waterLossCm, lang));
  if (field === 'waveLimit') {
    if (!s.waveKnown) return say.waveUnknown;
    if (a.waveRiseCm === 0) return say.waveAbove;
    if (a.waveRiseCm !== null) return say.waveRises(metres(a.waveRiseCm, lang));
  }
  return say.allRight;
}

function verdict(s: Situation, lang: Lang): string {
  const { say } = KAHIN_TEXT[lang];
  const { leastDelayMin: n, leastDelayRule: rule, delayRulesKnown } = s.answer;
  if (n === null) return say.cannotSay;
  const window = rule === 'window';
  const partly = delayRulesKnown === 1 ? ` ${say.oneRule}` : '';
  const certificate = String(s.certificate);
  if (n === 0) return (window ? say.failsAtBerth : say.failsAtCertificate(certificate)) + partly;
  const time = spokenDuration(n, lang);
  return (window ? say.breaksAtBerth(time) : say.breaksAtCertificate(time, certificate)) + partly;
}

export function whatToSay(s: Situation, lang: Lang): string {
  const { say, ask } = KAHIN_TEXT[lang];
  const first = s.last ? reaction(s, lang) : s.arrival ? say.arrives(s.arrival) : say.arrivalUnknown;
  return `${first} ${s.next ? ask[s.next] : verdict(s, lang)}`;
}
/** Whether a rule is broken already. */
export function anyBroken(a: KahinAnswer): boolean {
  return [a.windowDelayMin, a.certificateDelayMin, a.waterLossCm, a.waveRiseCm].includes(0);
}
