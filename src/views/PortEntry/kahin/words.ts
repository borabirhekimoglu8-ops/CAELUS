/**
 * What Kâhin says. Every sentence is put together from the program's answer and the user's own numbers;
 * a number that isn't known is said to be unknown.
 */
import type { KahinAnswer } from '../../../rattle/kahin';

export type Lang = 'tr' | 'en';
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
  const units = lang === 'tr' ? ['gün', 'saat', 'dakika'] : ['day', 'hour', 'minute'];
  return [Math.floor(total / 1440), Math.floor((total % 1440) / 60), total % 60]
    .map((n, i) => (n === 0 ? '' : `${n.toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB')} ${units[i]}${lang === 'en' && n > 1 ? 's' : ''}`))
    .filter(Boolean)
    .join(' ');
}

export function metres(cm: number, lang: Lang): string {
  return `${(cm / 100).toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB', { minimumFractionDigits: 2 })} m`;
}

const ASK: Record<Lang, Record<Field, string>> = {
  tr: {
    opens: 'Rıhtım size ne zaman açılıyor?',
    closes: 'Peki ne zaman kapanıyor?',
    stay: 'Limanda kaç saat kalacaksınız?',
    draft: 'Geminin su çekimi kaç metre?',
    margin: 'Omurganın altında kaç metre pay istiyorsunuz?',
    depth: 'Rıhtımda su kaç metre derin?',
    waveLimit: 'En çok kaç metre dalgada yanaşırsınız?',
  },
  en: {
    opens: 'When does the berth open for you?',
    closes: 'And when does it close?',
    stay: 'How many hours will you stay?',
    draft: 'What is the ship’s draught, in metres?',
    margin: 'How many metres do you want under the keel?',
    depth: 'How deep is the water at the berth?',
    waveLimit: 'What is the highest wave you would berth in?',
  },
};

function reaction(s: Situation, lang: Lang): string {
  if (!s.last) return '';
  const { field, skipped } = s.last;
  const tr = lang === 'tr';
  const a = s.answer;
  if (skipped) return tr ? 'Olur, bilinmiyor diye not ettim.' : 'Fine, I have noted it as unknown.';
  const time = (n: number) => spokenDuration(n, lang);
  if (field === 'closes' && a.windowDelayMin !== null) {
    if (a.windowDelayMin === 0) return tr ? 'Bu varışla rıhtıma yetişemiyorsunuz.' : 'With this arrival you miss the berth.';
    return tr ? `${time(a.windowDelayMin)} gecikirseniz rıhtımı kaçırırsınız.` : `If you are ${time(a.windowDelayMin)} late, you miss the berth.`;
  }
  if (field === 'stay') {
    if (s.certificateCount === 0) return tr ? 'Belge girmediğiniz için belgeler hakkında bir şey söyleyemem.' : 'You have entered no certificate, so I can say nothing about them.';
    if (!s.certificatesDated) return tr ? 'Bir belgenin bitiş tarihi eksik, o yüzden belgeleri hesaba katamadım.' : 'A certificate has no expiry date, so I could not count them.';
    if (a.certificateDelayMin === 0) return tr ? `Siz limandan çıkmadan bitiyor: ${s.certificate}.` : `This ends before you leave port: ${s.certificate}.`;
    if (a.certificateDelayMin !== null)
      return tr ? `${time(a.certificateDelayMin)} gecikirseniz limandayken bir belgeniz biter: ${s.certificate}.` : `If you are ${time(a.certificateDelayMin)} late, a certificate ends while you are in port: ${s.certificate}.`;
  }
  if (field === 'depth' && a.waterLossCm !== null) {
    if (a.waterLossCm === 0) return tr ? 'Bu derinlik istediğiniz paya yetmiyor.' : 'That depth does not give the clearance you want.';
    return tr ? `Su ${metres(a.waterLossCm, lang)} alçalırsa omurga payınız bozulur.` : `If the water falls ${metres(a.waterLossCm, lang)}, you lose your clearance.`;
  }
  if (field === 'waveLimit') {
    if (!s.waveKnown) return tr ? 'Varıştaki dalgayı bilmiyorum, bunu hesaplayamadım.' : 'I do not know the waves on arrival, so I could not work that out.';
    if (a.waveRiseCm === 0) return tr ? 'Beklenen dalga şimdiden sınırınızın üstünde.' : 'The waves expected are above your limit already.';
    if (a.waveRiseCm !== null) return tr ? `Dalga ${metres(a.waveRiseCm, lang)} yükselirse sınırınızı aşar.` : `If the waves rise ${metres(a.waveRiseCm, lang)}, they pass your limit.`;
  }
  return tr ? 'Tamam.' : 'All right.';
}

function verdict(s: Situation, lang: Lang): string {
  const tr = lang === 'tr';
  const { leastDelayMin: n, leastDelayRule: rule, delayRulesKnown } = s.answer;
  if (n === null) return tr ? 'Elimdeki bilgiyle ne kadar gecikebileceğinizi söyleyemem.' : 'With what I have, I cannot say how late you can be.';
  const window = rule === 'window';
  const partly = delayRulesKnown === 1 ? (tr ? ' Yalnız bir gecikme kuralını görebildim, diğeri daha önce bozulabilir.' : ' I could check only one delay rule; the other may break sooner.') : '';
  if (n === 0)
    return (tr
      ? `Bu plan gecikme olmadan da tutmuyor: ${window ? 'rıhtım siz varmadan kapanıyor.' : `limandan çıkmadan bir belge bitiyor (${s.certificate}).`}`
      : `This plan fails even without a delay: ${window ? 'the berth closes before you arrive.' : `a certificate ends before you leave port (${s.certificate}).`}`) + partly;
  const time = spokenDuration(n, lang);
  return (tr
    ? `Sözün özü: ${time} gecikirseniz plan bozulur, çünkü ${window ? 'rıhtım kapanır.' : `limandayken bir belge biter (${s.certificate}).`}`
    : `In short: ${time} late and the plan breaks, because ${window ? 'the berth closes.' : `a certificate ends while you are in port (${s.certificate}).`}`) + partly;
}

export function whatToSay(s: Situation, lang: Lang): string {
  const tr = lang === 'tr';
  const first = s.last
    ? reaction(s, lang)
    : s.arrival
      ? tr ? `Merhaba, ben Kâhin. Geminiz ${s.arrival} gibi varıyor.` : `Hello, I am Kâhin. Your ship arrives around ${s.arrival}.`
      : tr ? 'Merhaba, ben Kâhin. Geminin ne zaman varacağını henüz bilmiyorum.' : 'Hello, I am Kâhin. I do not know yet when the ship arrives.';
  return `${first} ${s.next ? ASK[lang][s.next] : verdict(s, lang)}`;
}

/** Whether a rule is broken already. */
export function anyBroken(a: KahinAnswer): boolean {
  return [a.windowDelayMin, a.certificateDelayMin, a.waterLossCm, a.waveRiseCm].includes(0);
}
