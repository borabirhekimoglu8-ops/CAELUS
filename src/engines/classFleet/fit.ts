import type { MaritimePort } from '../../data/portsRegistry';
import { getActiveIntlLocale, pickLocaleText } from '../../i18n/activeLocale';

/**
 * Gemi–Liman uyum matrisi (saf TypeScript, deterministik).
 *
 *  LOA marjı      = Limanın azami LOA'sı − Gemi LOA'sı
 *  Derinlik marjı = Liman azami derinliği − Gemi çekimi (draft) − Gerekli emniyet payı (UKC)
 *  Sonuç          : Uyumsuz (marj < 0)  |  Sınırda (LOA marjı < 5 m ya da derinlik marjı < 0,5 m)  |  Uyumlu
 *
 * Liman değerleri sicildeki "azami" sınırlardır; rıhtım/iskele bazında ayrıntı için liman kılavuzuna bakın.
 */

export const FIT_THRESHOLDS = {
  /** LOA marjı bu değerin altındaysa "Sınırda". */
  loaTightMeters: 5,
  /** Derinlik marjı bu değerin altındaysa "Sınırda". */
  depthTightMeters: 0.5,
  /** Gerekli emniyet payı (UKC) varsayılanları — motorla aynı kural: HSC 1,2 m, diğerleri 1,6 m. */
  ukcHscMeters: 1.2,
  ukcOtherMeters: 1.6,
} as const;

export type FitVerdict = 'ok' | 'marginal' | 'incompatible' | 'unverified';

export const FIT_VERDICT_LABEL_TR: Record<FitVerdict, string> = {
  get ok() {
    return pickLocaleText({ tr: 'Uyumlu', en: 'Compatible', el: 'Συμβατό', fr: 'Compatible' });
  },
  get marginal() {
    return pickLocaleText({ tr: 'Sınırda', en: 'Marginal', el: 'Οριακό', fr: 'Limite' });
  },
  get incompatible() {
    return pickLocaleText({ tr: 'Uyumsuz', en: 'Incompatible', el: 'Μη συμβατό', fr: 'Incompatible' });
  },
  get unverified() {
    return pickLocaleText({
      tr: 'Gemi Özellikleri Eksik / Değerlendirilemez',
      en: 'Vessel Particulars Missing / Unverified',
      el: 'Ελλιπή στοιχεία πλοίου / Μη επαληθευμένο',
      fr: 'Caractéristiques navire manquantes / Non vérifié',
    });
  },
};

export interface FitShip {
  loaMeters: number;
  draftMeters: number;
  /** Gerekli emniyet payı (UKC, metre). */
  requiredUkcMeters: number;
}

export interface FitRow {
  port: Pick<MaritimePort, 'unlocode' | 'name' | 'country' | 'maxLoaMeters' | 'maxDepthMeters'>;
  /** Limanın azami LOA'sı − Gemi LOA'sı (2 ondalık). */
  loaMarginMeters: number;
  /** Liman derinliği − çekim − UKC (2 ondalık). */
  depthMarginMeters: number;
  verdict: FitVerdict;
  reasonTr: string;
}

export const round2 = (n: number): number => Math.round(n * 100) / 100;

export function defaultRequiredUkc(hullType: string | undefined): number {
  return hullType === 'catamaran_hsc' ? FIT_THRESHOLDS.ukcHscMeters : FIT_THRESHOLDS.ukcOtherMeters;
}

export function classifyFit(loaMargin: number, depthMargin: number): FitVerdict {
  if (loaMargin < 0 || depthMargin < 0) return 'incompatible';
  if (loaMargin < FIT_THRESHOLDS.loaTightMeters || depthMargin < FIT_THRESHOLDS.depthTightMeters) {
    return 'marginal';
  }
  return 'ok';
}

const m = (n: number) =>
  n.toLocaleString(getActiveIntlLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 2 });

export function fitReasonTr(loaMargin: number, depthMargin: number, verdict: FitVerdict): string {
  const parts: string[] = [];
  if (loaMargin < 0) {
    parts.push(
      pickLocaleText({
        tr: `Gemi limanın izin verdiği azami boydan ${m(-loaMargin)} m uzun`,
        en: `Vessel exceeds port maximum LOA by ${m(-loaMargin)} m`,
      })
    );
  } else if (loaMargin < FIT_THRESHOLDS.loaTightMeters) {
    parts.push(
      pickLocaleText({
        tr: `LOA marjı yalnızca ${m(loaMargin)} m (eşik ${FIT_THRESHOLDS.loaTightMeters} m)`,
        en: `LOA margin is only ${m(loaMargin)} m (threshold ${FIT_THRESHOLDS.loaTightMeters} m)`,
      })
    );
  }
  if (depthMargin < 0) {
    parts.push(
      pickLocaleText({
        tr: `derinlik emniyet payına göre ${m(-depthMargin)} m yetersiz`,
        en: `depth is ${m(-depthMargin)} m short of required UKC`,
      })
    );
  } else if (depthMargin < FIT_THRESHOLDS.depthTightMeters) {
    parts.push(
      pickLocaleText({
        tr: `derinlik marjı yalnızca ${m(depthMargin)} m (eşik ${m(FIT_THRESHOLDS.depthTightMeters)} m)`,
        en: `depth margin is only ${m(depthMargin)} m (threshold ${m(FIT_THRESHOLDS.depthTightMeters)} m)`,
      })
    );
  }
  if (verdict === 'ok') {
    return pickLocaleText({
      tr: 'Boy ve derinlik marjları eşiklerin üzerinde.',
      en: 'LOA and depth margins are above thresholds.',
    });
  }
  const text = parts.join('; ');
  return text.charAt(0).toLocaleUpperCase(getActiveIntlLocale()) + text.slice(1) + '.';
}

export function evaluatePortFit(
  ship: FitShip,
  port: FitRow['port']
): FitRow {
  if (
    !Number.isFinite(ship.loaMeters) ||
    !Number.isFinite(ship.draftMeters) ||
    ship.loaMeters <= 0 ||
    ship.draftMeters <= 0
  ) {
    return {
      port,
      loaMarginMeters: 0,
      depthMarginMeters: 0,
      verdict: 'unverified',
      reasonTr: pickLocaleText({
        tr: 'Gemi boyu (LOA) veya su çekimi (draft) eksik olduğundan liman uyumu değerlendirilemez.',
        en: 'Vessel LOA or draft is missing; port compatibility cannot be evaluated.',
      }),
    };
  }
  if (port.maxLoaMeters === null || port.maxDepthMeters === null) {
    return {
      port,
      loaMarginMeters: 0,
      depthMarginMeters: 0,
      verdict: 'unverified',
      reasonTr: pickLocaleText({
        tr: 'Limanın derinliği veya boy sınırı bilinmediğinden uyum değerlendirilemez.',
        en: 'Port depth or length limit is unknown; compatibility cannot be evaluated.',
      }),
    };
  }
  const loaMarginMeters = round2(port.maxLoaMeters - ship.loaMeters);
  const depthMarginMeters = round2(port.maxDepthMeters - ship.draftMeters - ship.requiredUkcMeters);
  const verdict = classifyFit(loaMarginMeters, depthMarginMeters);
  return {
    port,
    loaMarginMeters,
    depthMarginMeters,
    verdict,
    reasonTr: fitReasonTr(loaMarginMeters, depthMarginMeters, verdict),
  };
}

const VERDICT_RANK: Record<FitVerdict, number> = {
  incompatible: 0,
  marginal: 1,
  ok: 2,
  unverified: 3,
};

/**
 * Tüm limanlar için matris. Sıralama: rota limanları (kalkış, varış) en üstte; sonra
 * Uyumsuz → Sınırda → Uyumlu, aynı sonuçta liman adına göre (tr-TR).
 */
export function buildFitMatrix(
  ship: FitShip,
  ports: readonly FitRow['port'][],
  routeCodes: readonly (string | undefined | null)[] = []
): FitRow[] {
  const route = routeCodes.filter((c): c is string => !!c);
  const rank = (code: string) => {
    const i = route.indexOf(code);
    return i === -1 ? Number.POSITIVE_INFINITY : i;
  };
  return ports
    .map((p) => evaluatePortFit(ship, p))
    .sort((a, b) => {
      const ra = rank(a.port.unlocode);
      const rb = rank(b.port.unlocode);
      if (ra !== rb) return ra - rb;
      const dv = VERDICT_RANK[a.verdict] - VERDICT_RANK[b.verdict];
      if (dv !== 0) return dv;
      return a.port.name.localeCompare(b.port.name, getActiveIntlLocale());
    });
}

export function fitCounts(rows: readonly FitRow[]): Record<FitVerdict, number> {
  const out: Record<FitVerdict, number> = {
    ok: 0,
    marginal: 0,
    incompatible: 0,
    unverified: 0,
  };
  for (const r of rows) out[r.verdict] += 1;
  return out;
}
