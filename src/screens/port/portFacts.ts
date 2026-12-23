/** The sentence on the port page and the shape of its sea curve: fixed rules over the data shown. */
import type { CaelusLocale } from '../../i18n';
import { dayLater, type PortSea } from './portLive';

export type SeaTrend = 'rising' | 'falling' | 'steady';

/** A change smaller than this is not worth a sentence, metres. */
const SAME_WAVE_M = 0.2;

export function seaTrend(sea: PortSea | null): SeaTrend | null {
  const now = sea?.now.waveM ?? null;
  const later = dayLater(sea)?.waveM ?? null;
  if (now === null || later === null) return null;
  const change = later - now;
  return Math.abs(change) < SAME_WAVE_M ? 'steady' : change > 0 ? 'rising' : 'falling';
}

export interface HeadlineFacts {
  readonly ships: { readonly moving: number; readonly waiting: number; readonly unknownSpeed: number } | null;
  readonly trend: SeaTrend | null;
}

interface Words {
  readonly unknown: string;
  readonly none: string;
  readonly ships: (moving: number, waiting: number, unknownSpeed: number) => string;
  readonly trend: Readonly<Record<SeaTrend, string>>;
}

const join = (parts: readonly string[]) => {
  const said = parts.filter(Boolean).join(', ');
  return `${said.charAt(0).toUpperCase()}${said.slice(1)}.`;
};

const WORDS: Record<CaelusLocale, Words> = {
  tr: {
    unknown: 'Limanın önündeki gemiler şu an bilinmiyor.',
    none: 'Limanın önünde konum bildiren gemi yok.',
    ships: (m, w, u) => join([m ? `${m} gemi yürüyor` : 'yürüyen gemi yok', w ? `${w} gemi duruyor` : 'duran gemi yok', u ? `${u} geminin hızı bilinmiyor` : '']),
    trend: { rising: 'Deniz kabarıyor.', falling: 'Deniz sakinleşiyor.', steady: 'Deniz yarın da böyle.' },
  },
  en: {
    unknown: 'The ships off this port are not known right now.',
    none: 'No ship off this port reports a position.',
    ships: (m, w, u) => join([m ? `${m} ${m === 1 ? 'ship' : 'ships'} under way` : 'no ship under way', w ? `${w} waiting` : 'none waiting', u ? `${u} with unknown speed` : '']),
    trend: { rising: 'The sea is building.', falling: 'The sea is easing.', steady: 'The sea stays the same tomorrow.' },
  },
  el: {
    unknown: 'Τα πλοία μπροστά στο λιμάνι δεν είναι γνωστά αυτή τη στιγμή.',
    none: 'Κανένα πλοίο μπροστά στο λιμάνι δεν δίνει θέση.',
    ships: (m, w, u) => join([m ? `${m} ${m === 1 ? 'πλοίο' : 'πλοία'} εν πλω` : 'κανένα πλοίο εν πλω', w ? `${w} σε αναμονή` : 'κανένα σε αναμονή', u ? `${u} με άγνωστη ταχύτητα` : '']),
    trend: { rising: 'Η θάλασσα δυναμώνει.', falling: 'Η θάλασσα πέφτει.', steady: 'Η θάλασσα μένει ίδια αύριο.' },
  },
  fr: {
    unknown: 'Les navires devant ce port ne sont pas connus pour le moment.',
    none: 'Aucun navire devant ce port ne donne sa position.',
    ships: (m, w, u) => join([m ? `${m} ${m === 1 ? 'navire' : 'navires'} en route` : 'aucun navire en route', w ? `${w} à l’arrêt` : 'aucun à l’arrêt', u ? `${u} à vitesse inconnue` : '']),
    trend: { rising: 'La mer se forme.', falling: 'La mer se calme.', steady: 'La mer reste la même demain.' },
  },
};

export function portHeadline(locale: CaelusLocale, { ships, trend }: HeadlineFacts): string {
  const w = WORDS[locale] ?? WORDS.en;
  const total = ships ? ships.moving + ships.waiting + ships.unknownSpeed : 0;
  // A few ships of unknown speed among hundreds belong to the numbers below, not to the sentence.
  const first = !ships ? w.unknown : total === 0 ? w.none : w.ships(ships.moving, ships.waiting, ships.unknownSpeed * 10 >= total ? ships.unknownSpeed : 0);
  return trend ? `${first} ${w.trend[trend]}` : first;
}

export interface CurvePoint {
  readonly i: number;
  readonly x: number;
  readonly y: number;
}

/** The curve in pieces: an hour without a value leaves a gap instead of a guessed line. */
export function curvePoints(values: ReadonlyArray<number | null>, width: number, height: number): CurvePoint[][] {
  const top = Math.max(1, ...values.map((v) => v ?? 0)) * 1.15;
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  const pieces: CurvePoint[][] = [];
  let piece: CurvePoint[] = [];
  values.forEach((v, i) => {
    if (v === null) {
      if (piece.length) pieces.push(piece);
      piece = [];
    } else piece.push({ i, x: i * step, y: height - (v / top) * height });
  });
  if (piece.length) pieces.push(piece);
  return pieces;
}
