import type { CalcEvidence, Provenance, ProvenanceKind } from './types';

/**
 * Tazelik ve güven hesabı — tek yerde, deterministik ve açıklanabilir.
 *
 * Güven = kaynak güvenilirliği − yaşlanma cezası (tür başına dakika başı kayıp), 0–100 aralığı.
 * "Canlı" etiketi yalnızca gerçek canlı akış zaman damgası taşıyan kayıtlara verilir;
 * hesaplanan ya da referans tablo kayıtları "Hesap", önbellek kayıtları "Önbellek" etiketi alır.
 */

export const KIND_LABEL_TR: Record<ProvenanceKind, string> = {
  live: 'Canlı',
  cache: 'Önbellek',
  model: 'Hesap',
};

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
  if (!Number.isFinite(minutes)) return 'zaman damgası yok';
  if (minutes < 1) return 'az önce';
  if (minutes < 60) return `${minutes} dk önce`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} sa önce`;
  return `${Math.floor(hours / 24)} gün önce`;
}

export function computeConfidence(p: Provenance, now: Date): number {
  const age = ageMinutes(p.asOfIso, now);
  if (!Number.isFinite(age)) return 0;
  const raw = p.reliability - age * DECAY_PER_MINUTE[p.kind];
  return Math.max(0, Math.min(100, Math.round(raw)));
}

/** "Canlı · 3 dk önce · 94/100 Güven" */
export function formatFreshnessTr(p: Provenance, now: Date): string {
  const age = ageMinutes(p.asOfIso, now);
  return `${KIND_LABEL_TR[p.kind]} · ${formatAgeTr(age)} · ${computeConfidence(p, now)}/100 Güven`;
}

export function freshnessEvidence(p: Provenance, now: Date): CalcEvidence {
  const age = ageMinutes(p.asOfIso, now);
  const decay = DECAY_PER_MINUTE[p.kind];
  const conf = computeConfidence(p, now);
  return {
    titleTr: 'Güven puanı nasıl hesaplandı?',
    formulaTr: 'Güven = Kaynak güvenilirliği − (Yaş [dk] × Dakika başı kayıp)',
    inputs: [
      { labelTr: 'Kaynak', value: p.sourceTr },
      { labelTr: 'Kayıt türü', value: KIND_LABEL_TR[p.kind] },
      { labelTr: 'Kaynak güvenilirliği', value: p.reliability, unit: '/100' },
      { labelTr: 'Yaş', value: Number.isFinite(age) ? age : 'bilinmiyor', unit: 'dk' },
      { labelTr: 'Dakika başı kayıp', value: decay, unit: 'puan' },
    ],
    resultLabelTr: 'Güven',
    resultValue: `${conf}/100`,
    basisTr: `Zaman damgası: ${p.asOfIso}`,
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
