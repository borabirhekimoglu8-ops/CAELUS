import type { CalcEvidence, Provenance, ProvenanceKind } from './types';
import { pickLocaleText } from '../i18n/activeLocale';

/**
 * Tazelik ve güven hesabı — tek yerde, deterministik ve açıklanabilir.
 *
 * Güven = kaynak güvenilirliği − yaşlanma cezası (tür başına dakika başı kayıp), 0–100 aralığı.
 * "Canlı" etiketi yalnızca gerçek canlı akış zaman damgası taşıyan kayıtlara verilir;
 * hesaplanan ya da referans tablo kayıtları "Hesap", önbellek kayıtları "Önbellek" etiketi alır.
 */

export const KIND_LABEL_TR: Record<ProvenanceKind, string> = {
  live: 'Live',
  cache: 'Cache',
  model: 'Model',
};

export function getKindLabel(kind: ProvenanceKind): string {
  if (kind === 'live') return pickLocaleText({ tr: 'Canlı', en: 'Live', el: 'Ζωντανά', fr: 'Direct' });
  if (kind === 'cache') return pickLocaleText({ tr: 'Önbellek', en: 'Cache', el: 'Μνήμη', fr: 'Cache' });
  return pickLocaleText({ tr: 'Hesap', en: 'Model', el: 'Μοντέλο', fr: 'Calcul' });
}

/** Dakika başına güven kaybı. */
export const DECAY_PER_MINUTE: Record<ProvenanceKind, number> = {
  live: 0.35,
  cache: 0.08,
  model: 0.02,
};

export function ageMinutes(asOfIso: string, now: Date): number {
  const t = Date.parse(asOfIso);
  if (!Number.isFinite(t)) return Number.POSITIVE_INFINITY;
  return Math.max(0, Math.floor((now.getTime() - t) / 60000));
}

export function formatAgeTr(minutes: number): string {
  if (!Number.isFinite(minutes)) return pickLocaleText({ tr: 'zaman damgası yok', en: 'no timestamp' });
  if (minutes < 1) return pickLocaleText({ tr: 'az önce', en: 'just now' });
  if (minutes < 60) return pickLocaleText({ tr: `${minutes} dk önce`, en: `${minutes}m ago` });
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return pickLocaleText({ tr: `${hours} sa önce`, en: `${hours}h ago` });
  const days = Math.floor(hours / 24);
  return pickLocaleText({ tr: `${days} gün önce`, en: `${days}d ago` });
}

export function computeConfidence(p: Provenance, now: Date): number {
  const age = ageMinutes(p.asOfIso, now);
  if (!Number.isFinite(age)) return 0;
  const raw = p.reliability - age * DECAY_PER_MINUTE[p.kind];
  return Math.max(0, Math.min(100, Math.round(raw)));
}

/** "Live · 3m ago · 94/100 Confidence" */
export function formatFreshnessTr(p: Provenance, now: Date): string {
  const age = ageMinutes(p.asOfIso, now);
  const confWord = pickLocaleText({ tr: 'Güven', en: 'Confidence', el: 'Εμπιστοσύνη', fr: 'Confiance' });
  return `${getKindLabel(p.kind)} · ${formatAgeTr(age)} · ${computeConfidence(p, now)}/100 ${confWord}`;
}

export function freshnessEvidence(p: Provenance, now: Date): CalcEvidence {
  const age = ageMinutes(p.asOfIso, now);
  const decay = DECAY_PER_MINUTE[p.kind];
  const conf = computeConfidence(p, now);
  return {
    titleTr: pickLocaleText({
      tr: 'Güven puanı nasıl hesaplandı?',
      en: 'How was the confidence score computed?',
    }),
    formulaTr: pickLocaleText({
      tr: 'Güven = Kaynak güvenilirliği − (Yaş [dk] × Dakika başı kayıp)',
      en: 'Confidence = Source reliability − (Age [min] × Decay per minute)',
    }),
    inputs: [
      { labelTr: pickLocaleText({ tr: 'Kaynak', en: 'Source' }), value: p.sourceTr },
      { labelTr: pickLocaleText({ tr: 'Kayıt türü', en: 'Record type' }), value: getKindLabel(p.kind) },
      { labelTr: pickLocaleText({ tr: 'Kaynak güvenilirliği', en: 'Source reliability' }), value: p.reliability, unit: '/100' },
      {
        labelTr: pickLocaleText({ tr: 'Yaş', en: 'Age' }),
        value: Number.isFinite(age) ? age : pickLocaleText({ tr: 'bilinmiyor', en: 'unknown' }),
        unit: pickLocaleText({ tr: 'dk', en: 'min' }),
      },
      {
        labelTr: pickLocaleText({ tr: 'Dakika başı kayıp', en: 'Decay per minute' }),
        value: decay,
        unit: pickLocaleText({ tr: 'puan', en: 'pts' }),
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Güven', en: 'Confidence' }),
    resultValue: `${conf}/100`,
    basisTr: pickLocaleText({
      tr: `Zaman damgası: ${p.asOfIso}`,
      en: `Timestamp: ${p.asOfIso}`,
    }),
  };
}

/** Hesaplanan kayıtlar için kısayol: girdiler şimdi değişti → asOf = now. */
export function modelProvenance(
  sourceTr: string,
  now: Date,
  reliability = 88,
  minutesAgo = 0
): Provenance {
  return {
    kind: 'model',
    sourceTr,
    asOfIso: new Date(now.getTime() - minutesAgo * 60000).toISOString(),
    reliability,
  };
}
