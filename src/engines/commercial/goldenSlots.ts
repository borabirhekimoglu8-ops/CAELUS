/**
 * Altın slot matrisi: saat dilimi × rakip.
 * Saf TypeScript, deterministik.
 *
 * ÖNEMLİ — veri dürüstlüğü:
 *  - Rakiplerin gerçek kalkış saatleri elimizde YOK. Elimizde yalnızca haftalık sefer sayısı,
 *    süre ve bilet fiyatları var (`AEGEAN_COMPETITORS_2026`). Bu yüzden matristeki "rakip kalkışı var"
 *    bilgisi bir REFERANS MODELDİR: rakip, günlük sefer sayısı kadar pencereyi talebin en yoğun
 *    pencerelerinden başlayarak doldurur. Gözlenmiş bir tarife değildir ve düşük güven puanı taşır.
 *  - Saat pencereleri ve talep payları (DEMAND_BANDS) CAELUS varsayımıdır: günübirlik ada
 *    yolculuğunda sabah çıkış ve akşam dönüş yoğunluğu sektör pratiğine dayalı kabul;
 *    resmi bir saat-talep istatistiği değildir.
 *  - Fiyat farkı ise gerçek tarife verisinden gelir (rakip tek yön yetişkin bileti).
 */
import { clamp, finiteOr } from './mathUtil';
import { pickLocaleText } from '../../i18n/activeLocale';

export const GOLDEN_REFERENCE_SOURCE_TR =
  'CAELUS reference model: demand-window assumption + competitor fare table (2026). Not observed departure times.';

export interface DemandBand {
  id: string;
  labelTr: string;
  startMin: number;
  endMin: number;
  /** Günlük talebin bu pencereye düşen payı (toplam 1). Varsayım. */
  demandShare: number;
}

export const DEMAND_BANDS: readonly DemandBand[] = [
  {
    id: 'b0630',
    get labelTr() {
      return pickLocaleText({ tr: 'Erken sabah', en: 'Early morning' });
    },
    startMin: 390,
    endMin: 510,
    demandShare: 0.14,
  },
  {
    id: 'b0830',
    get labelTr() {
      return pickLocaleText({ tr: 'Sabah çıkış', en: 'Morning outbound' });
    },
    startMin: 510,
    endMin: 630,
    demandShare: 0.24,
  },
  {
    id: 'b1030',
    get labelTr() {
      return pickLocaleText({ tr: 'Öğle öncesi', en: 'Late morning' });
    },
    startMin: 630,
    endMin: 750,
    demandShare: 0.1,
  },
  {
    id: 'b1230',
    get labelTr() {
      return pickLocaleText({ tr: 'Öğle', en: 'Midday' });
    },
    startMin: 750,
    endMin: 870,
    demandShare: 0.07,
  },
  {
    id: 'b1430',
    get labelTr() {
      return pickLocaleText({ tr: 'Öğleden sonra', en: 'Afternoon' });
    },
    startMin: 870,
    endMin: 990,
    demandShare: 0.09,
  },
  {
    id: 'b1630',
    get labelTr() {
      return pickLocaleText({ tr: 'Akşam dönüş', en: 'Evening return' });
    },
    startMin: 990,
    endMin: 1110,
    demandShare: 0.22,
  },
  {
    id: 'b1830',
    get labelTr() {
      return pickLocaleText({ tr: 'Akşam', en: 'Evening' });
    },
    startMin: 1110,
    endMin: 1230,
    demandShare: 0.1,
  },
  {
    id: 'b2030',
    get labelTr() {
      return pickLocaleText({ tr: 'Gece', en: 'Night' });
    },
    startMin: 1230,
    endMin: 1350,
    demandShare: 0.04,
  },
];

/** Bu paydan büyük ya da eşit talep payı taşıyan pencere "altın" sayılır. */
export const GOLDEN_SHARE_THRESHOLD = 0.14;

export function formatClock(min: number): string {
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function bandRangeTr(b: DemandBand): string {
  return `${formatClock(b.startMin)}–${formatClock(b.endMin)}`;
}

export interface CompetitorInput {
  operatorName: string;
  oneWayAdultEur: number;
  weeklyFrequency: number;
  durationMinutes?: number;
}

export type MatchLevel = 'exact' | 'near' | 'fallback' | 'none';

export interface MatrixCell {
  present: boolean;
  /** Bizim fiyat − rakip fiyat (€). Pozitif: biz pahalıyız. */
  priceDeltaEur: number;
}

export interface BandRow {
  band: DemandBand;
  golden: boolean;
  cells: MatrixCell[];
  presentCount: number;
  pressure: number;
  demandIndex: number;
  priceEdge: number;
  score: number;
  free: boolean;
}

export interface GoldenRecommendation {
  band: BandRow;
  rank: number;
  reasonsTr: string[];
}

export interface GoldenSlotResult {
  ourFareEur: number;
  matchLevel: MatchLevel;
  /** 0–100; referans modelin güveni (gözlenmiş saat olmadığı için düşük). */
  reliability: number;
  competitors: CompetitorInput[];
  bands: BandRow[];
  recommendations: GoldenRecommendation[];
  freeGoldenCount: number;
  goldenCount: number;
}

export const GOLDEN_RELIABILITY: Readonly<Record<MatchLevel, number>> = {
  exact: 45,
  near: 38,
  fallback: 30,
  none: 20,
};

export const SCORE_WEIGHTS = { demand: 0.55, openness: 0.3, price: 0.15 } as const;

/** Rakibin günlük sefer sayısı kadar pencereyi en yoğun pencerelerden başlayarak doldurması. */
export function competitorBandIds(c: CompetitorInput): Set<string> {
  const weekly = Math.max(0, finiteOr(c.weeklyFrequency, 0));
  const perDay = weekly > 0 ? Math.ceil(weekly / 7) : 0;
  const ordered = [...DEMAND_BANDS].sort((a, b) => b.demandShare - a.demandShare || a.startMin - b.startMin);
  return new Set(ordered.slice(0, Math.min(perDay, DEMAND_BANDS.length)).map((b) => b.id));
}

export function computeGoldenSlots(params: {
  ourFareEur: number;
  competitors: readonly CompetitorInput[];
  matchLevel: MatchLevel;
}): GoldenSlotResult {
  const ours = Math.max(0, finiteOr(params.ourFareEur, 0));
  const comps = params.competitors.slice(0, 4);
  const level: MatchLevel = comps.length === 0 ? 'none' : params.matchLevel;
  const placement = comps.map((c) => competitorBandIds(c));
  const maxShare = Math.max(...DEMAND_BANDS.map((b) => b.demandShare));

  const bands: BandRow[] = DEMAND_BANDS.map((band) => {
    const cells: MatrixCell[] = comps.map((c, i) => ({
      present: placement[i].has(band.id),
      priceDeltaEur: ours - Math.max(0, finiteOr(c.oneWayAdultEur, 0)),
    }));
    const presentCells = cells.filter((x) => x.present);
    const presentCount = presentCells.length;
    const pressure = comps.length > 0 ? presentCount / comps.length : 0;
    const demandIndex = band.demandShare / maxShare;
    let priceEdge = 0.5;
    if (presentCount > 0 && ours > 0) {
      const edgeAvg =
        presentCells.reduce((a, x) => a + (-x.priceDeltaEur) / ours, 0) / presentCount;
      priceEdge = clamp(0.5 + clamp(edgeAvg, -0.2, 0.2) * 2.5, 0, 1);
    }
    const score = Math.round(
      100 *
        (SCORE_WEIGHTS.demand * demandIndex +
          SCORE_WEIGHTS.openness * (1 - pressure) +
          SCORE_WEIGHTS.price * priceEdge)
    );
    const golden = band.demandShare >= GOLDEN_SHARE_THRESHOLD;
    return {
      band,
      golden,
      cells,
      presentCount,
      pressure,
      demandIndex,
      priceEdge,
      score,
      free: presentCount === 0,
    };
  });

  const goldenRows = bands
    .filter((b) => b.golden)
    .sort((a, b) => Number(b.free) - Number(a.free) || b.score - a.score || a.band.startMin - b.band.startMin);

  const recommendations: GoldenRecommendation[] = goldenRows.map((row, i) => {
    const names = comps.filter((_, idx) => row.cells[idx].present).map((c) => c.operatorName);
    const sharePct = Math.round(row.band.demandShare * 100);
    const reasons: string[] = [
      pickLocaleText({
        tr: `Talep payı %${sharePct} (günün en yoğun pencerelerinden biri).`,
        en: `Demand share ${sharePct}% (one of the busiest departure windows of the day).`,
      }),
      row.free
        ? pickLocaleText({
            tr: 'Modele göre bu pencerede rakip kalkışı yok.',
            en: 'Per model, no competitor departure in this window.',
          })
        : pickLocaleText({
            tr: `Modele göre ${names.join(', ')} bu pencerede kalkıyor olabilir.`,
            en: `Per model, ${names.join(', ')} may depart in this window.`,
          }),
    ];
    if (row.presentCount > 0) {
      const avg =
        row.cells.filter((c) => c.present).reduce((a, c) => a + c.priceDeltaEur, 0) / row.presentCount;
      reasons.push(
        avg > 0
          ? pickLocaleText({
              tr: `Rakibe göre ortalama ${Math.round(avg)} € pahalıyız; fiyat avantajı yok.`,
              en: `Averaging ${Math.round(avg)} € above competitors; no fare advantage.`,
            })
          : avg < 0
            ? pickLocaleText({
                tr: `Rakibe göre ortalama ${Math.round(-avg)} € ucuzuz; fiyat avantajı var.`,
                en: `Averaging ${Math.round(-avg)} € below competitors; fare advantage.`,
              })
            : pickLocaleText({
                tr: 'Rakiple aynı fiyattayız.',
                en: 'Priced at parity with competitors.',
              })
      );
    }
    return { band: row, rank: i + 1, reasonsTr: reasons };
  });

  return {
    ourFareEur: ours,
    matchLevel: level,
    reliability: GOLDEN_RELIABILITY[level],
    competitors: comps.map((c) => ({ ...c })),
    bands,
    recommendations,
    freeGoldenCount: goldenRows.filter((r) => r.free).length,
    goldenCount: goldenRows.length,
  };
}
